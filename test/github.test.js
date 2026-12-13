import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startFakeGitHub } from '../scripts/fake-github.mjs';
import { createApi, base64ToText, dataUrlToBase64 } from '../app/github/api.js';
import { GitHubRepo, createBlog, findBlogs, nameAvailable, BLOG_TOPIC } from '../app/github/repo.js';
import { handle } from '../worker/token-exchange.js';

const starter = JSON.parse(readFileSync(new URL('../app/starter-files.json', import.meta.url), 'utf8'));
const allFiles = { ...starter.files, ...starter.builder };
const until = async (check, ms = 8000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

let fake;
let api;
before(async () => {
  fake = await startFakeGitHub({ port: 0, build: false, runDelayMs: 60, quiet: true });
  api = createApi({ baseUrl: `${fake.url}/api`, token: fake.issueToken() });
});
after(() => fake.close());

// ---- The token exchange ----------------------------------------------------------------------

test('token exchange: only the app’s own address may use it', async () => {
  const env = { GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: 'https://app.example' };
  const call = (origin, init = {}) => handle(new Request('https://login.example/token', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{"code":"abc"}', ...init }), env, async () => {
    throw new Error('must not reach GitHub');
  });
  assert.equal((await call('https://evil.example')).status, 403);
  const preflight = await handle(new Request('https://login.example/token', { method: 'OPTIONS', headers: { Origin: 'https://app.example' } }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://app.example');
});

test('token exchange: adds the secret, passes the code and PKCE verifier, returns only the token', async () => {
  const env = { GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: 'https://app.example' };
  let sent;
  const github = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ access_token: 'gho_x', scope: 'public_repo,workflow', token_type: 'bearer', refresh_token: 'never-forwarded' }));
  };
  const verifier = 'v'.repeat(50);
  const response = await handle(new Request('https://login.example/token', { method: 'POST', headers: { Origin: 'https://app.example' }, body: JSON.stringify({ code: 'abc123', code_verifier: verifier }) }), env, github);
  assert.equal(sent.url, 'https://github.com/login/oauth/access_token');
  assert.deepEqual(sent.body, { client_id: 'id', client_secret: 'secret', code: 'abc123', code_verifier: verifier });
  assert.deepEqual(await response.json(), { access_token: 'gho_x', scope: 'public_repo,workflow', token_type: 'bearer' });

  const bad = await handle(new Request('https://login.example/token', { method: 'POST', headers: { Origin: 'https://app.example' }, body: JSON.stringify({ code: 'a b <c>' }) }), env, github);
  assert.equal(bad.status, 400);
});

// ---- Creating a blog -------------------------------------------------------------------------

test('creating a blog: repository, topic, Pages, all files in one commit, then published', async () => {
  const repo = await createBlog({ api, login: 'robin-demo', name: 'blog', description: 'Test', files: allFiles, pollMs: 20 });
  const stored = fake.state.repos.get('robin-demo/blog');
  assert.deepEqual(stored.topics, [BLOG_TOPIC]);
  assert.equal(stored.pages.build_type, 'workflow');
  assert.ok(repo.tree.has('.github/workflows/build.yml'));
  assert.ok(repo.tree.has('.github/blog/build.mjs'));
  assert.ok(repo.tree.has('posts/2026-12-10-hello-out-loud.md'));
  assert.ok(!repo.tree.has('README.md') || repo.read('README.md') === starter.files['README.md'], 'GitHub’s placeholder README is replaced');
  assert.equal(repo.read('blog.json'), starter.files['blog.json']);
  assert.equal((await repo.history()).length, 2, 'the initial commit plus one commit with everything');
  assert.equal(repo.siteUrl, `${fake.url}/pages/robin-demo/blog/`);
  await until(() => repo.status === 'live' && repo.publishedAt);
  repo.close();
});

test('the blog can be found again, and names are checked', async () => {
  const blogs = await findBlogs(api);
  assert.deepEqual(blogs.map((b) => b.name), ['blog']);
  assert.equal(await nameAvailable(api, 'robin-demo', 'blog'), false);
  assert.equal(await nameAvailable(api, 'robin-demo', 'garden'), true);
});

test('a name that belongs to another repository is refused with a clear message', async () => {
  await api.post('/user/repos', { name: 'homework', auto_init: true });
  await assert.rejects(createBlog({ api, login: 'robin-demo', name: 'homework', files: allFiles }), /already have a repository called “homework”/);
});

// ---- Opening and saving ------------------------------------------------------------------------

test('opening reads the text files; saving makes one commit with text, a picture and a deletion', async () => {
  const repo = await GitHubRepo.open(api, 'robin-demo', 'blog', { pollMs: 20 });
  assert.equal(repo.read('posts/2026-11-28-a-short-note.md'), starter.files['posts/2026-11-28-a-short-note.md']);
  assert.equal(repo.read('.github/blog/build.mjs'), null, 'the builder is listed, not downloaded');
  assert.ok(repo.list('.github/blog').length > 5);

  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const before = (await repo.history()).length;
  await repo.commit({
    'posts/2026-12-13-tomatoes.md': '---\ntitle: Tomatoes\n---\n\nRed at last. Ünïcödé too.\n',
    'images/pixel.png': pixel,
    'posts/2026-11-28-a-short-note.md': null,
  }, 'Publish “Tomatoes”');
  assert.equal((await repo.history()).length, before + 1);
  assert.equal(repo.read('posts/2026-12-13-tomatoes.md'), '---\ntitle: Tomatoes\n---\n\nRed at last. Ünïcödé too.\n');
  assert.equal(repo.read('posts/2026-11-28-a-short-note.md'), null);
  assert.equal(repo.imageSource('images/pixel.png'), pixel, 'a picture added in this session is shown from memory');
  const blob = await api.get(`/repos/robin-demo/blog/git/blobs/${repo.tree.get('images/pixel.png')}`);
  assert.equal(blob.content.replace(/\n/g, ''), dataUrlToBase64(pixel), 'the picture is stored as real bytes');

  const fresh = await GitHubRepo.open(api, 'robin-demo', 'blog');
  assert.equal(fresh.read('posts/2026-12-13-tomatoes.md'), repo.read('posts/2026-12-13-tomatoes.md'));
  assert.match(fresh.imageSource('images/pixel.png'), /\/pages\/robin-demo\/blog\/images\/pixel\.png$/, 'from another device, photos come from the published blog');
  fresh.close();
  await until(() => repo.status === 'live');
  repo.close();
});

test('two devices: a save on top of an older version keeps both changes', async () => {
  const laptop = await GitHubRepo.open(api, 'robin-demo', 'blog');
  const phone = await GitHubRepo.open(api, 'robin-demo', 'blog');
  await laptop.commit({ 'pages/now.md': '---\ntitle: Now\n---\n\nFrom the laptop.\n' }, 'Update “Now”');
  await phone.commit({ 'pages/about.md': '---\ntitle: About\n---\n\nFrom the phone.\n' }, 'Update “About”');
  assert.match(phone.read('pages/now.md'), /From the laptop/, 'the phone sees the laptop’s change after saving');
  const check = await GitHubRepo.open(api, 'robin-demo', 'blog');
  assert.match(check.read('pages/now.md'), /From the laptop/);
  assert.match(check.read('pages/about.md'), /From the phone/);
  for (const r of [laptop, phone, check]) r.close();
});

test('without the workflow permission, changing the publishing setup asks for it', async () => {
  const limited = createApi({ baseUrl: `${fake.url}/api`, token: fake.issueToken(['public_repo']) });
  const repo = await GitHubRepo.open(limited, 'robin-demo', 'blog');
  await assert.rejects(repo.commit({ '.github/workflows/build.yml': 'name: changed\n' }, 'Change workflow'), (error) => error.name === 'NeedsPermission' && error.scope === 'workflow');
  await repo.commit({ 'pages/now.md': '---\ntitle: Now\n---\n\nPosts still work.\n' }, 'Update “Now”');
  repo.close();
});

test('own domain: set through the Pages settings, and the address follows', async () => {
  const repo = await GitHubRepo.open(api, 'robin-demo', 'blog');
  await repo.setDomain('blog.example.com');
  assert.equal(repo.siteUrl, 'https://blog.example.com/');
  await repo.setDomain('');
  assert.equal(repo.siteUrl, `${fake.url}/pages/robin-demo/blog/`);
  repo.close();
});

test('base64 from GitHub (with line breaks) decodes to text', () => {
  assert.equal(base64ToText(Buffer.from('Grüße 💭').toString('base64').replace(/(.{4})/g, '$1\n')), 'Grüße 💭');
});

// ---- Extra permission for Pages, and a real build ----------------------------------------------

test('if GitHub needs the "repo" permission for Pages, setup stops, and continues after it was granted', async () => {
  const strict = await startFakeGitHub({ port: 0, pagesNeedsRepo: true, build: true, runDelayMs: 50, quiet: true });
  try {
    const narrow = createApi({ baseUrl: `${strict.url}/api`, token: strict.issueToken(['public_repo', 'workflow']) });
    const steps = [];
    await assert.rejects(
      createBlog({ api: narrow, login: 'robin-demo', name: 'garden', files: allFiles, onStep: (s) => steps.push(s) }),
      (error) => error.name === 'NeedsPermission' && error.scope === 'repo',
    );
    assert.deepEqual(steps, ['repo', 'pages']);

    const wide = createApi({ baseUrl: `${strict.url}/api`, token: strict.issueToken(['public_repo', 'workflow', 'repo']) });
    const repo = await createBlog({ api: wide, login: 'robin-demo', name: 'garden', files: allFiles, pollMs: 50 });
    assert.equal(strict.state.repos.size, 1, 'the repository from the first try is reused');

    // The fake Actions run uses the blog's own committed builder.
    await until(() => repo.status !== 'publishing', 20000);
    assert.equal(repo.status, 'live', strict.state.runs.at(-1)?.log);
    const home = await (await fetch(repo.siteUrl)).text();
    assert.match(home, /Thinking Out Loud/);
    assert.match(home, new RegExp(`<link rel="canonical" href="${repo.siteUrl}">`));
    assert.equal((await fetch(`${repo.siteUrl}search.json`)).status, 200);
    repo.close();
  } finally {
    await strict.close();
  }
});
