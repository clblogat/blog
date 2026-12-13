// A fake GitHub on localhost, for trying and testing the GitHub integration without a real
// account. It imitates the parts of GitHub that Out Loud uses:
//   - the login page and the code → token step (through the real worker/token-exchange.js)
//   - the REST API: user, repositories, topics, Git data (blobs, trees, commits, refs),
//     GitHub Pages, Actions runs, commit history
//   - Actions: after each push, the blog's OWN builder (from the pushed files) runs and the
//     result is served like GitHub Pages, at /pages/<owner>/<repo>/
// It also serves the app with a config that points to itself.
//
// Run:  node scripts/fake-github.mjs [port]      then open http://localhost:4400/app/
// Options (environment): FAKE_PAGES_NEEDS_REPO=1  Pages API refuses tokens without the "repo"
//                        scope, to try the extra-permission flow.
// Everything is kept in memory; restarting gives a fresh, empty GitHub.

import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, mkdtemp, mkdir, writeFile, symlink, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join, dirname, extname, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { handle as tokenExchange } from '../worker/token-exchange.js';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_ID = 'fake-client-id';
const CLIENT_SECRET = 'fake-client-secret';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

/**
 * @param {object} [options]
 * @param {number} [options.port]            0 = any free port
 * @param {{login: string, name: string}} [options.user]
 * @param {boolean} [options.pagesNeedsRepo] Pages API needs the "repo" scope
 * @param {boolean} [options.build]          run the real builder for each push (else: instant success)
 * @param {number} [options.runDelayMs]      how long a fake Actions run waits before working
 * @param {boolean} [options.quiet]
 */
export async function startFakeGitHub({ port = 4400, user = { login: 'robin-demo', name: 'Robin Weber' }, pagesNeedsRepo = false, build = true, runDelayMs = 1500, quiet = false } = {}) {
  const state = {
    user,
    tokens: new Map(), // token → { login, scopes }
    codes: new Map(), // code → { scopes, challenge, redirectUri }
    objects: new Map(), // sha → { type, ... }
    repos: new Map(), // "owner/name" → repo
    runs: [],
    sites: new Map(), // "owner/name" → folder with the built site
    nextRun: 1,
    requests: [], // "METHOD /path" of every API call, for tests
  };
  const server = createServer((req, res) => handle(req, res).catch((error) => {
    if (!quiet) console.error(error);
    send(res, 500, { message: String(error.message || error) });
  }));
  await new Promise((resolve) => server.listen(port, resolve));
  const origin = `http://localhost:${server.address().port}`;
  const log = (...args) => { if (!quiet) console.log('[fake github]', ...args); };

  // ---- Git objects ---------------------------------------------------------------------

  const sha1 = (data) => createHash('sha1').update(data).digest('hex');
  const putBlob = (buffer) => {
    const sha = sha1(Buffer.concat([Buffer.from(`blob ${buffer.length}\0`), buffer]));
    state.objects.set(sha, { type: 'blob', content: buffer });
    return sha;
  };
  const putTree = (entries) => {
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    const sha = sha1(`tree ${JSON.stringify(sorted)}`);
    state.objects.set(sha, { type: 'tree', entries: sorted });
    return sha;
  };
  const putCommit = (tree, parents, message) => {
    const commit = { type: 'commit', tree, parents, message, date: new Date().toISOString() };
    const sha = sha1(`commit ${JSON.stringify(commit)} ${randomBytes(4).toString('hex')}`);
    state.objects.set(sha, commit);
    return sha;
  };
  /** path → { mode, sha } for every file below a tree. */
  const flatten = (treeSha, prefix = '', out = new Map()) => {
    for (const entry of state.objects.get(treeSha)?.entries || []) {
      const path = prefix + entry.name;
      if (entry.type === 'tree') flatten(entry.sha, `${path}/`, out);
      else out.set(path, { mode: entry.mode, sha: entry.sha });
    }
    return out;
  };
  const buildTree = (flat) => {
    const root = { files: new Map(), dirs: new Map() };
    for (const [path, entry] of flat) {
      const parts = path.split('/');
      let node = root;
      for (const dir of parts.slice(0, -1)) {
        if (!node.dirs.has(dir)) node.dirs.set(dir, { files: new Map(), dirs: new Map() });
        node = node.dirs.get(dir);
      }
      node.files.set(parts.at(-1), entry);
    }
    const write = (node) => putTree([
      ...[...node.files].map(([name, e]) => ({ name, mode: e.mode, type: 'blob', sha: e.sha })),
      ...[...node.dirs].map(([name, child]) => ({ name, mode: '040000', type: 'tree', sha: write(child) })),
    ]);
    return write(root);
  };
  const isAncestor = (ancestor, sha) => {
    const seen = new Set();
    const queue = [sha];
    while (queue.length) {
      const current = queue.shift();
      if (current === ancestor) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      queue.push(...(state.objects.get(current)?.parents || []));
    }
    return false;
  };

  // ---- Repositories --------------------------------------------------------------------

  const repoJson = (repo) => ({
    id: repo.id, name: repo.name, full_name: `${repo.owner}/${repo.name}`, private: false,
    owner: { login: repo.owner }, html_url: `${origin}/fake/${repo.owner}/${repo.name}`, description: repo.description,
    default_branch: repo.branch, topics: repo.topics, pushed_at: repo.pushedAt, updated_at: repo.pushedAt, homepage: '',
  });
  const pagesJson = (repo) => repo.pages && ({
    url: `${origin}/api/repos/${repo.owner}/${repo.name}/pages`, status: 'built', cname: repo.pages.cname || null,
    build_type: repo.pages.build_type, html_url: repo.pages.cname ? `https://${repo.pages.cname}/` : `${origin}/pages/${repo.owner}/${repo.name}/`,
  });

  // ---- Fake Actions --------------------------------------------------------------------

  function startRun(repo, sha) {
    const flat = flatten(state.objects.get(sha).tree);
    if (!flat.has('.github/workflows/build.yml')) return;
    for (const run of state.runs) {
      if (run.repo === repo && run.status !== 'completed') Object.assign(run, { status: 'completed', conclusion: 'cancelled', updated_at: new Date().toISOString() });
    }
    const id = state.nextRun++;
    const run = {
      id, repo, name: 'Publish blog', path: '.github/workflows/build.yml', head_sha: sha, head_branch: repo.branch,
      status: 'queued', conclusion: null, html_url: `${origin}/fake/runs/${id}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), log: '',
    };
    state.runs.push(run);
    setTimeout(async () => {
      if (run.status === 'completed') return;
      run.status = 'in_progress';
      run.updated_at = new Date().toISOString();
      let ok = true;
      if (build) {
        try {
          const folder = await mkdtemp(join(tmpdir(), `outloud-${repo.name}-`));
          for (const [path, entry] of flat) {
            await mkdir(dirname(join(folder, 'src', path)), { recursive: true });
            await writeFile(join(folder, 'src', path), state.objects.get(entry.sha).content);
          }
          // The pushed builder needs its two packages; borrow the starter's installed copies.
          await symlink(join(projectRoot, 'starter/.github/blog/node_modules'), join(folder, 'src/.github/blog/node_modules'), 'dir').catch(() => {});
          const url = pagesJson(repo)?.html_url || `${origin}/pages/${repo.owner}/${repo.name}/`;
          run.log = await new Promise((resolve) => {
            execFile(process.execPath, [join(folder, 'src/.github/blog/build.mjs'), '--root', join(folder, 'src'), '--out', join(folder, 'site'), '--base-url', url],
              { env: { ...process.env, GITHUB_REPOSITORY: `${repo.owner}/${repo.name}`, GITHUB_STEP_SUMMARY: '' } },
              (error, stdout, stderr) => { if (error) ok = false; resolve(`${stdout}${stderr}`); });
          });
          if (ok) state.sites.set(`${repo.owner}/${repo.name}`, join(folder, 'site'));
        } catch (error) {
          ok = false;
          run.log += String(error);
        }
      } else {
        await new Promise((resolve) => setTimeout(resolve, runDelayMs));
      }
      if (ok && !repo.pages) {
        ok = false;
        run.log += '\nDeploy failed: GitHub Pages is not switched on for this repository.';
      }
      if (run.status === 'completed') return; // cancelled by a newer push
      Object.assign(run, { status: 'completed', conclusion: ok ? 'success' : 'failure', updated_at: new Date().toISOString() });
      log(`run ${id} for ${repo.owner}/${repo.name}: ${run.conclusion}`);
    }, runDelayMs);
  }

  // ---- HTTP ------------------------------------------------------------------------------

  async function handle(req, res) {
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (req.method === 'OPTIONS') return send(res, 204, null, cors());
    if (path === '/') return redirect(res, '/app/');
    if (path === '/app/config.js') return sendText(res, 200, appConfig(), 'text/javascript; charset=utf-8');
    if (path === '/token') return token(req, res);
    if (path === '/login/oauth/authorize') return authorizePage(res, url);
    if (path === '/login/oauth/authorize/confirm' && req.method === 'POST') return authorizeConfirm(req, res);
    if (path === '/login/oauth/access_token' && req.method === 'POST') return accessToken(req, res);
    if (path.startsWith('/api/')) return api(req, res, url);
    if (path.startsWith('/pages/')) return pages(res, path);
    if (path.startsWith('/fake/runs/')) {
      const run = state.runs.find((r) => r.id === Number(path.split('/').pop()));
      return sendText(res, run ? 200 : 404, run ? `<h1>Fake Actions run ${run.id}: ${run.status} ${run.conclusion || ''}</h1><pre>${escapeHtml(run.log)}</pre>` : 'No such run', 'text/html; charset=utf-8');
    }
    if (path.startsWith('/fake/')) return sendText(res, 200, `<h1>Fake GitHub</h1><p>This would be the repository page on github.com: ${escapeHtml(path.slice(6))}</p>`, 'text/html; charset=utf-8');
    return staticFile(res, path);
  }

  function appConfig() {
    return `// Served by scripts/fake-github.mjs: the app talks to the local fake GitHub.
export const config = {
  github: {
    clientId: '${CLIENT_ID}',
    tokenUrl: '${origin}/token',
    authorizeUrl: '${origin}/login/oauth/authorize',
    apiUrl: '${origin}/api',
    scopes: ['public_repo', 'workflow'],
  },
  pollMs: 1500,
};
`;
  }

  async function token(req, res) {
    const body = req.method === 'POST' ? await readBody(req) : undefined;
    const request = new Request(`${origin}/token`, { method: req.method, headers: { 'Content-Type': 'application/json', Origin: req.headers.origin || origin }, body });
    const env = { GITHUB_CLIENT_ID: CLIENT_ID, GITHUB_CLIENT_SECRET: CLIENT_SECRET, ALLOWED_ORIGINS: origin, GITHUB_TOKEN_URL: `${origin}/login/oauth/access_token` };
    const response = await tokenExchange(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  }

  function authorizePage(res, url) {
    const p = url.searchParams;
    if (p.get('client_id') !== CLIENT_ID) return sendText(res, 400, 'Unknown client_id', 'text/plain');
    const scopes = (p.get('scope') || '').split(/[\s,]+/).filter(Boolean);
    const field = (name) => `<input type="hidden" name="${name}" value="${escapeHtml(p.get(name) || '')}">`;
    sendText(res, 200, `<!doctype html><meta name="viewport" content="width=device-width"><title>Authorize Out Loud · Fake GitHub</title>
<style>body{font:15px/1.5 system-ui;background:#f6f8fa;display:grid;place-items:center;min-height:90vh;margin:0}form{background:#fff;border:1px solid #d0d7de;border-radius:12px;padding:2rem;max-width:26rem}h1{font-size:1.3rem}li{margin:.3rem 0}button{font:inherit;padding:.5rem 1rem;border-radius:6px;border:1px solid #d0d7de;cursor:pointer}.go{background:#1f883d;color:#fff;border-color:#1f883d}.fake{color:#9a6700;font-size:.85rem}</style>
<form method="post" action="/login/oauth/authorize/confirm">
<p class="fake">Fake GitHub for local testing</p>
<h1>Authorize Out Loud</h1>
<p>Signed in as <strong>@${escapeHtml(state.user.login)}</strong>. Out Loud wants to:</p>
<ul>${scopes.map((s) => `<li>${escapeHtml({ public_repo: 'Read and write your public repositories', workflow: 'Update GitHub Action workflow files', repo: 'Full control of your repositories (incl. settings like GitHub Pages)' }[s] || s)}</li>`).join('')}</ul>
${field('redirect_uri')}${field('state')}${field('code_challenge')}${field('scope')}
<p><button class="go" name="answer" value="yes">Authorize</button> <button name="answer" value="no">Cancel</button></p>
</form>`, 'text/html; charset=utf-8');
  }

  async function authorizeConfirm(req, res) {
    const form = new URLSearchParams(await readBody(req));
    const target = new URL(form.get('redirect_uri'));
    if (form.get('answer') !== 'yes') {
      target.searchParams.set('error', 'access_denied');
      target.searchParams.set('state', form.get('state'));
      return redirect(res, target.href);
    }
    const code = randomBytes(10).toString('hex');
    state.codes.set(code, { scopes: (form.get('scope') || '').split(/[\s,]+/).filter(Boolean), challenge: form.get('code_challenge'), redirectUri: form.get('redirect_uri') });
    target.searchParams.set('code', code);
    target.searchParams.set('state', form.get('state'));
    redirect(res, target.href);
  }

  async function accessToken(req, res) {
    const body = JSON.parse(await readBody(req) || '{}');
    const grant = state.codes.get(body.code);
    state.codes.delete(body.code);
    if (body.client_id !== CLIENT_ID || body.client_secret !== CLIENT_SECRET) return send(res, 200, { error: 'incorrect_client_credentials' });
    if (!grant) return send(res, 200, { error: 'bad_verification_code' });
    if (grant.challenge) {
      const expected = createHash('sha256').update(String(body.code_verifier || '')).digest('base64url');
      if (expected !== grant.challenge) return send(res, 200, { error: 'bad_verification_code', error_description: 'PKCE verification failed' });
    }
    const accessToken = `fake_${randomBytes(16).toString('hex')}`;
    state.tokens.set(accessToken, { login: state.user.login, scopes: grant.scopes });
    send(res, 200, { access_token: accessToken, scope: grant.scopes.join(','), token_type: 'bearer' });
  }

  async function pages(res, path) {
    const [, , owner, name, ...rest] = path.split('/');
    const folder = state.sites.get(`${owner}/${name}`);
    if (!folder) return sendText(res, 404, '<h1>404</h1><p>There isn’t a GitHub Pages site here (yet).</p>', 'text/html; charset=utf-8');
    let file = normalize(rest.map(decodeURIComponent).join('/')).replace(/^(\.\.[/\\])+/, '');
    if (!file || file.endsWith('/') || file === '.') file = join(file, 'index.html');
    else if (!extname(file)) file = join(file, 'index.html');
    try {
      const data = await readFile(join(folder, file));
      return sendText(res, 200, data, TYPES[extname(file)] || 'application/octet-stream');
    } catch {
      const notFound = await readFile(join(folder, '404.html')).catch(() => 'Not found');
      return sendText(res, 404, notFound, 'text/html; charset=utf-8');
    }
  }

  async function staticFile(res, path) {
    const file = normalize(join(projectRoot, decodeURIComponent(path)));
    if (!file.startsWith(projectRoot) || /node_modules|\/\.git\//.test(file)) return sendText(res, 404, 'Not found', 'text/plain');
    try {
      const info = await stat(file);
      const target = info.isDirectory() ? join(file, 'index.html') : file;
      return sendText(res, 200, await readFile(target), TYPES[extname(target)] || 'application/octet-stream', { 'Cache-Control': 'no-store' });
    } catch {
      return sendText(res, 404, 'Not found', 'text/plain');
    }
  }

  // ---- The REST API ------------------------------------------------------------------------

  async function api(req, res, url) {
    const path = url.pathname.slice(4); // without "/api"
    state.requests.push(`${req.method} ${path}${url.search}`);
    const auth = (req.headers.authorization || '').replace(/^(Bearer|token)\s+/i, '');
    const session = state.tokens.get(auth);
    if (!session) return send(res, 401, { message: 'Bad credentials' }, cors());
    const headers = { ...cors(), 'X-OAuth-Scopes': session.scopes.join(', ') };
    const has = (...scopes) => scopes.some((s) => session.scopes.includes(s));
    const reply = (status, body, extra = {}) => send(res, status, body, { ...headers, ...extra });
    const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? JSON.parse(await readBody(req) || '{}') : null;
    const m = (pattern) => path.match(pattern);
    let match;

    if (req.method === 'GET' && path === '/user') {
      return reply(200, { login: state.user.login, name: state.user.name, avatar_url: '', html_url: `${origin}/fake/${state.user.login}` });
    }
    if (req.method === 'GET' && path === '/user/repos') {
      const list = [...state.repos.values()].filter((r) => r.owner === session.login).sort((a, b) => b.pushedAt.localeCompare(a.pushedAt));
      return reply(200, list.map(repoJson));
    }
    if (req.method === 'POST' && path === '/user/repos') {
      if (!has('public_repo', 'repo')) return reply(404, { message: 'Not Found' });
      const name = String(body.name || '');
      if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) return reply(422, { message: 'Repository creation failed.', errors: [{ message: 'name is invalid' }] });
      const key = `${session.login}/${name}`;
      if ([...state.repos.keys()].some((k) => k.toLowerCase() === key.toLowerCase())) {
        return reply(422, { message: 'Repository creation failed.', errors: [{ message: 'name already exists on this account' }] });
      }
      const repo = { id: state.repos.size + 1, owner: session.login, name, description: body.description || '', branch: 'main', topics: [], ref: null, pages: null, pushedAt: new Date().toISOString() };
      if (body.auto_init) repo.ref = putCommit(buildTree(new Map([['README.md', { mode: '100644', sha: putBlob(Buffer.from(`# ${name}\n`)) }]])), [], 'Initial commit');
      state.repos.set(key, repo);
      log(`created ${key}`);
      return reply(201, repoJson(repo));
    }

    if (!(match = m(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/))) return reply(404, { message: 'Not Found' });
    const [, owner, name, rest = ''] = match;
    const repo = state.repos.get(`${decodeURIComponent(owner)}/${decodeURIComponent(name)}`);
    if (!repo) return reply(404, { message: 'Not Found' });
    const canWrite = repo.owner === session.login && has('public_repo', 'repo');

    if (req.method === 'GET' && rest === '') return reply(200, repoJson(repo));
    if (req.method === 'PUT' && rest === '/topics') {
      if (!canWrite) return reply(404, { message: 'Not Found' });
      repo.topics = body.names || [];
      return reply(200, { names: repo.topics });
    }

    // Git data
    if (req.method === 'GET' && (match = rest.match(/^\/git\/ref\/heads\/(.+)$/))) {
      if (decodeURIComponent(match[1]) !== repo.branch) return reply(404, { message: 'Not Found' });
      if (!repo.ref) return reply(409, { message: 'Git Repository is empty.' });
      return reply(200, { ref: `refs/heads/${repo.branch}`, object: { sha: repo.ref, type: 'commit' } });
    }
    if (req.method === 'GET' && (match = rest.match(/^\/git\/commits\/([0-9a-f]{40})$/))) {
      const commit = state.objects.get(match[1]);
      if (commit?.type !== 'commit') return reply(404, { message: 'Not Found' });
      return reply(200, { sha: match[1], tree: { sha: commit.tree }, parents: commit.parents.map((sha) => ({ sha })), message: commit.message });
    }
    if (req.method === 'GET' && (match = rest.match(/^\/git\/trees\/([0-9a-f]{40})$/))) {
      if (state.objects.get(match[1])?.type !== 'tree') return reply(404, { message: 'Not Found' });
      const entries = [];
      const walk = (sha, prefix) => {
        for (const e of state.objects.get(sha).entries) {
          entries.push({ path: prefix + e.name, mode: e.mode, type: e.type, sha: e.sha, ...(e.type === 'blob' ? { size: state.objects.get(e.sha).content.length } : {}) });
          if (e.type === 'tree' && url.searchParams.get('recursive')) walk(e.sha, `${prefix}${e.name}/`);
        }
      };
      walk(match[1], '');
      return reply(200, { sha: match[1], tree: entries, truncated: false });
    }
    if (req.method === 'GET' && (match = rest.match(/^\/git\/blobs\/([0-9a-f]{40})$/))) {
      const blob = state.objects.get(match[1]);
      if (blob?.type !== 'blob') return reply(404, { message: 'Not Found' });
      return reply(200, { sha: match[1], size: blob.content.length, encoding: 'base64', content: blob.content.toString('base64').replace(/.{60}/g, '$&\n') });
    }
    if (!canWrite && req.method !== 'GET') return reply(404, { message: 'Not Found' });
    if (req.method === 'POST' && rest === '/git/blobs') {
      if (!repo.ref) return reply(409, { message: 'Git Repository is empty.' });
      const buffer = Buffer.from(String(body.content || ''), body.encoding === 'base64' ? 'base64' : 'utf8');
      return reply(201, { sha: putBlob(buffer) });
    }
    if (req.method === 'POST' && rest === '/git/trees') {
      if (!repo.ref) return reply(409, { message: 'Git Repository is empty.' });
      if (body.base_tree && state.objects.get(body.base_tree)?.type !== 'tree') return reply(422, { message: 'Invalid tree info' });
      const flat = body.base_tree ? flatten(body.base_tree) : new Map();
      for (const entry of body.tree || []) {
        if (entry.sha === null && entry.content == null) {
          flat.delete(entry.path);
          for (const key of [...flat.keys()]) if (key.startsWith(`${entry.path}/`)) flat.delete(key);
        } else if (entry.content != null) {
          flat.set(entry.path, { mode: entry.mode || '100644', sha: putBlob(Buffer.from(String(entry.content), 'utf8')) });
        } else if (state.objects.get(entry.sha)?.type === 'blob') {
          flat.set(entry.path, { mode: entry.mode || '100644', sha: entry.sha });
        } else {
          return reply(422, { message: `Invalid tree info: ${entry.path}` });
        }
      }
      const sha = buildTree(flat);
      return reply(201, { sha, tree: state.objects.get(sha).entries.map((e) => ({ path: e.name, mode: e.mode, type: e.type, sha: e.sha })), truncated: false });
    }
    if (req.method === 'POST' && rest === '/git/commits') {
      if (state.objects.get(body.tree)?.type !== 'tree') return reply(422, { message: 'Tree SHA does not exist' });
      if ((body.parents || []).some((p) => state.objects.get(p)?.type !== 'commit')) return reply(422, { message: 'Parent SHA does not exist' });
      const sha = putCommit(body.tree, body.parents || [], String(body.message || ''));
      return reply(201, { sha, tree: { sha: body.tree }, parents: (body.parents || []).map((p) => ({ sha: p })), message: body.message });
    }
    if (req.method === 'PATCH' && (match = rest.match(/^\/git\/refs\/heads\/(.+)$/))) {
      if (decodeURIComponent(match[1]) !== repo.branch) return reply(422, { message: 'Reference does not exist' });
      const commit = state.objects.get(body.sha);
      if (commit?.type !== 'commit') return reply(422, { message: 'Object does not exist' });
      if (repo.ref && !body.force && !isAncestor(repo.ref, body.sha)) return reply(422, { message: 'Update is not a fast forward' });
      const before = repo.ref ? flatten(state.objects.get(repo.ref).tree) : new Map();
      const after = flatten(commit.tree);
      const workflows = new Set([...before.keys(), ...after.keys()].filter((p) => p.startsWith('.github/workflows/') && before.get(p)?.sha !== after.get(p)?.sha));
      if (workflows.size && !has('workflow')) {
        return reply(422, { message: `refusing to allow an OAuth App to create or update workflow \`${[...workflows][0]}\` without \`workflow\` scope` });
      }
      repo.ref = body.sha;
      repo.pushedAt = new Date().toISOString();
      startRun(repo, body.sha);
      return reply(200, { ref: `refs/heads/${repo.branch}`, object: { sha: body.sha, type: 'commit' } });
    }
    if (req.method === 'GET' && rest === '/commits') {
      const list = [];
      let sha = repo.ref;
      const limit = Number(url.searchParams.get('per_page') || 30);
      while (sha && list.length < limit) {
        const c = state.objects.get(sha);
        list.push({ sha, html_url: `${origin}/fake/${repo.owner}/${repo.name}/commit/${sha}`, commit: { message: c.message, author: { date: c.date }, committer: { date: c.date } } });
        sha = c.parents[0];
      }
      return reply(200, list);
    }

    // GitHub Pages
    const pagesAllowed = pagesNeedsRepo ? has('repo') : has('public_repo', 'repo');
    if (rest === '/pages') {
      if (req.method === 'GET') return repo.pages ? reply(200, pagesJson(repo)) : reply(404, { message: 'Not Found' });
      if (!pagesAllowed) return reply(404, { message: 'Not Found' }, { 'X-Accepted-OAuth-Scopes': 'repo' });
      if (req.method === 'POST') {
        if (repo.pages) return reply(409, { message: 'GitHub Pages is already enabled.' });
        repo.pages = { build_type: body.build_type || 'legacy', cname: null };
        return reply(201, pagesJson(repo));
      }
      if (req.method === 'PUT') {
        if (!repo.pages) return reply(404, { message: 'Not Found' });
        if ('cname' in body) repo.pages.cname = body.cname || null;
        if (body.build_type) repo.pages.build_type = body.build_type;
        return send(res, 204, null, headers);
      }
    }

    // Actions
    if (req.method === 'GET' && rest === '/actions/runs') {
      const sha = url.searchParams.get('head_sha');
      const branch = url.searchParams.get('branch');
      const runs = state.runs.filter((r) => r.repo === repo && (!sha || r.head_sha === sha) && (!branch || r.head_branch === branch)).reverse()
        .slice(0, Number(url.searchParams.get('per_page') || 30))
        .map(({ repo: _repo, log: _log, ...run }) => run);
      return reply(200, { total_count: runs.length, workflow_runs: runs });
    }

    return reply(404, { message: 'Not Found' });
  }

  return {
    url: origin,
    state,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
    /** Pretends the person signed in; returns a token with these scopes (for tests). */
    issueToken(scopes = ['public_repo', 'workflow']) {
      const t = `fake_${randomBytes(16).toString('hex')}`;
      state.tokens.set(t, { login: state.user.login, scopes });
      return t;
    },
  };
}

function cors() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-GitHub-Api-Version, Accept',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Expose-Headers': 'X-OAuth-Scopes, X-Accepted-OAuth-Scopes, X-RateLimit-Remaining',
  };
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...(body != null ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), 'Cache-Control': 'no-store', ...headers });
  res.end(body != null ? JSON.stringify(body) : undefined);
}

function sendText(res, status, body, type, headers = {}) {
  res.writeHead(status, { 'Content-Type': type, ...headers });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Run directly: node scripts/fake-github.mjs [port]
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fake = await startFakeGitHub({ port: Number(process.argv[2]) || 4400, pagesNeedsRepo: process.env.FAKE_PAGES_NEEDS_REPO === '1' });
  console.log(`Fake GitHub running. Open ${fake.url}/app/`);
}
