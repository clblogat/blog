// The person's blog as a GitHub repository. Same interface as DemoRepo (app/repo.js):
//   owner, name, siteUrl, files, read(path), list(folder), paths(), imageSource(path)
//   commit(changes, message), history(), status / publishedAt / runUrl, onChange(listener)
//
// Saving: all changed files become ONE commit, made with Git's data API:
//   (pictures → blobs) → tree on top of the current one → commit → move the branch.
// Publishing: that commit starts the blog's GitHub Action; its run is watched for the status.

import { GitHubError, base64ToText, dataUrlToBase64 } from './api.js';
import { cacheGet, cacheSet } from './cache.js';

/** Every blog made with Out Loud carries this topic, so the app can find it again on any device. */
export const BLOG_TOPIC = 'outloud-blog';

/** Files the app reads as text. Everything else (photos) is only listed. The builder isn't read. */
const TEXT_FILE = /(\.(md|markdown|json|html?|txt|ya?ml|svg|css)$)|(^|\/)(CNAME|\.gitignore)$/i;

/** Thrown when GitHub refuses because the login lacks a permission (an OAuth "scope"). */
export class NeedsPermission extends Error {
  constructor(scope, message) {
    super(message);
    this.name = 'NeedsPermission';
    this.scope = scope;
  }
}

const seg = (text) => encodeURIComponent(text);
const branchPath = (branch) => branch.split('/').map(seg).join('/');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class GitHubRepo {
  /**
   * @param {object} options
   * @param {object} options.api    from createApi()
   * @param {object} options.info   GitHub's repository object
   * @param {number} [options.pollMs]  how often to check the publishing status
   */
  constructor({ api, info, pollMs = 5000 }) {
    this.kind = 'github';
    this.api = api;
    this.pollMs = pollMs;
    this.owner = info.owner.login;
    this.name = info.name;
    this.branch = info.default_branch || 'main';
    this.htmlUrl = info.html_url;
    this.files = {}; // path → text, for the files the app reads
    this.tree = new Map(); // path → blob SHA, for every file
    this.images = new Map(); // path → data URL, for pictures added in this session
    this.pages = null; // GitHub Pages settings, once switched on
    this.status = 'live';
    this.publishedAt = null;
    this.runUrl = null;
    this.listeners = new Set();
  }

  /** Opens an existing blog: reads its files, its address and its publishing status. */
  static async open(api, owner, name, options = {}) {
    const info = await api.get(`/repos/${seg(owner)}/${seg(name)}`);
    const repo = new GitHubRepo({ api, info, ...options });
    await repo.load();
    await repo.loadPages();
    repo.checkStatus();
    return repo;
  }

  get base() {
    return `/repos/${seg(this.owner)}/${seg(this.name)}`;
  }

  /** The blog's web address, as GitHub Pages reports it (own domain included). */
  get siteUrl() {
    const url = this.pages?.html_url;
    if (url) return url.endsWith('/') ? url : `${url}/`;
    const owner = this.owner.toLowerCase();
    if (this.name.toLowerCase() === `${owner}.github.io`) return `https://${owner}.github.io/`;
    return `https://${owner}.github.io/${this.name}/`;
  }

  // ---- Reading -------------------------------------------------------------------------

  async load() {
    const head = await this.headSha();
    const commit = await this.api.get(`${this.base}/git/commits/${head}`);
    this.head = head;
    await this.loadTree(commit.tree.sha);
  }

  /** Lists all files of a tree and reads the text files that changed since last time. */
  async loadTree(treeSha, known = {}) {
    const tree = await this.api.get(`${this.base}/git/trees/${treeSha}?recursive=1`);
    if (tree.truncated) console.warn('GitHub shortened the file list; some files may be missing.');
    const previous = this.tree;
    this.treeSha = treeSha;
    this.tree = new Map(tree.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]));
    const files = {};
    const wanted = [...this.tree].filter(([path]) => TEXT_FILE.test(path) && !path.startsWith('.github/blog/'));
    await pool(wanted, 6, async ([path, sha]) => {
      if (path in known) {
        files[path] = known[path];
        cacheSet(sha, known[path]);
      } else if (previous.get(path) === sha && path in this.files) {
        files[path] = this.files[path];
      } else {
        files[path] = await this.blobText(sha);
      }
    });
    this.files = files;
  }

  async blobText(sha) {
    const cached = await cacheGet(sha);
    if (typeof cached === 'string') return cached;
    const blob = await this.api.get(`${this.base}/git/blobs/${sha}`);
    const text = base64ToText(blob.content);
    cacheSet(sha, text);
    return text;
  }

  async headSha() {
    const ref = await this.api.get(`${this.base}/git/ref/heads/${branchPath(this.branch)}`);
    return ref.object.sha;
  }

  read(path) {
    return this.files[path] ?? null;
  }

  paths() {
    return [...this.tree.keys()].sort();
  }

  list(folder) {
    return this.paths().filter((path) => path.startsWith(`${folder}/`));
  }

  /**
   * Where a picture can be shown from. Pictures added in this session are in memory;
   * drawings (SVG) are text and already loaded; photos come from the published blog.
   */
  imageSource(path) {
    if (this.images.has(path)) return this.images.get(path);
    const text = this.files[path];
    if (text != null && /\.svg$/i.test(path)) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    if (!this.tree.has(path)) return '';
    return new URL(path.split('/').map(seg).join('/'), this.siteUrl).href;
  }

  // ---- Saving ------------------------------------------------------------------------

  /**
   * One commit with all changes. changes = { path: text | data URL | null (delete) }.
   * If the blog was changed elsewhere in the meantime (another device), the changes are
   * applied on top of that version instead.
   * @param {object} [options]
   * @param {boolean} [options.replace]  the commit contains ALL files (used when creating the blog)
   */
  async commit(changes, message, { replace = false } = {}) {
    const entries = [];
    const text = {};
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) {
        if (this.tree.has(path)) entries.push({ path, mode: '100644', type: 'blob', sha: null });
      } else if (String(content).startsWith('data:')) {
        const blob = await this.api.post(`${this.base}/git/blobs`, { content: dataUrlToBase64(content), encoding: 'base64' });
        entries.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
        this.images.set(path, content);
      } else {
        entries.push({ path, mode: '100644', type: 'blob', content: String(content) });
        text[path] = String(content);
      }
    }
    if (!entries.length) return;

    let commit;
    let tree;
    for (let attempt = 0; ; attempt++) {
      tree = await this.api.post(`${this.base}/git/trees`, replace ? { tree: entries } : { base_tree: this.treeSha, tree: entries });
      commit = await this.api.post(`${this.base}/git/commits`, { message, tree: tree.sha, parents: [this.head] });
      try {
        await this.api.patch(`${this.base}/git/refs/heads/${branchPath(this.branch)}`, { sha: commit.sha, force: false });
        break;
      } catch (error) {
        if (error.status === 422 && /fast.?forward/i.test(error.message) && attempt < 3) {
          // Someone saved in between (another tab or device): build on top of their version.
          await this.refreshHead();
          continue;
        }
        throw explainSaveError(error);
      }
    }
    this.head = commit.sha;
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) this.images.delete(path);
    }
    await this.loadTree(tree.sha, text);
    this.emit();
    this.watch(commit.sha);
    return commit.sha;
  }

  async refreshHead() {
    this.head = await this.headSha();
    const commit = await this.api.get(`${this.base}/git/commits/${this.head}`);
    this.treeSha = commit.tree.sha;
  }

  /** The latest saved versions, newest first. */
  async history(limit = 15) {
    const commits = await this.api.get(`${this.base}/commits?sha=${seg(this.branch)}&per_page=${limit}`);
    return commits.map((c) => ({
      message: c.commit.message.split('\n')[0],
      time: Date.parse(c.commit.committer?.date || c.commit.author?.date),
      url: c.html_url,
    }));
  }

  // ---- GitHub Pages ------------------------------------------------------------------------

  async loadPages() {
    try {
      this.pages = await this.api.get(`${this.base}/pages`);
    } catch (error) {
      if (error.status !== 404) throw error;
      this.pages = null;
    }
    this.emit();
  }

  /** Own domain: with publishing through Actions, GitHub reads it from the Pages settings. */
  async setDomain(domain) {
    try {
      await this.api.put(`${this.base}/pages`, { cname: domain || null });
    } catch (error) {
      if (error.status === 403 || error.status === 404) throw new NeedsPermission('repo', 'GitHub needs one more permission to change your web address.');
      throw error;
    }
    await this.loadPages();
  }

  // ---- Publishing status ----------------------------------------------------------------

  /** Follows the GitHub Action run for one commit until it is done. */
  watch(sha) {
    const token = Symbol('watch');
    this.watching = token;
    clearTimeout(this.timer);
    this.status = 'publishing';
    this.runUrl = null;
    this.emit();
    const started = Date.now();
    const tick = async () => {
      if (this.watching !== token || this.closed) return;
      try {
        const data = await this.api.get(`${this.base}/actions/runs?head_sha=${seg(sha)}&per_page=10`);
        const run = pickRun(data.workflow_runs);
        if (run?.status === 'completed') return this.finish(run);
        if (!run && Date.now() - started > 5 * 60_000) {
          this.status = 'failed';
          this.runUrl = `${this.htmlUrl}/actions`;
          return this.emit();
        }
      } catch {
        // A network hiccup: just try again.
      }
      this.timer = setTimeout(tick, this.pollMs);
    };
    this.timer = setTimeout(tick, Math.min(this.pollMs, 2500));
  }

  /** On opening: what happened to the latest change? */
  async checkStatus() {
    try {
      const data = await this.api.get(`${this.base}/actions/runs?branch=${seg(this.branch)}&per_page=5`);
      const run = pickRun(data.workflow_runs);
      if (!run) return;
      if (run.status === 'completed') this.finish(run);
      else this.watch(run.head_sha);
    } catch {
      // Status is a nice-to-have; the blog works without it.
    }
  }

  finish(run) {
    if (run.conclusion === 'success') {
      this.status = 'live';
      this.publishedAt = Date.parse(run.updated_at);
      this.runUrl = run.html_url;
    } else if (run.conclusion === 'cancelled' || run.conclusion === 'skipped') {
      this.status = 'live'; // a newer change took over
    } else {
      this.status = 'failed';
      this.runUrl = run.html_url;
    }
    this.emit();
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this);
  }
}

// ---- Creating and finding blogs -------------------------------------------------------------

/**
 * Creates a blog from the starter files. Every step can run again safely: if GitHub asks for
 * an extra permission halfway, the app signs in again and calls this once more.
 * @param {object} options
 * @param {(step: 'repo'|'pages'|'files'|'publish') => void} [options.onStep]
 */
export async function createBlog({ api, login, name, description = '', files, onStep = () => {}, pollMs }) {
  onStep('repo');
  let info = null;
  try {
    info = await api.get(`/repos/${seg(login)}/${seg(name)}`);
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  if (info && !(info.topics || []).includes(BLOG_TOPIC)) {
    throw new GitHubError(`You already have a repository called “${name}”. Please choose another name.`);
  }
  if (!info) {
    try {
      info = await api.post('/user/repos', {
        name, description, private: false, auto_init: true, has_issues: false, has_projects: false, has_wiki: false,
      });
    } catch (error) {
      if (error.status === 422) throw new GitHubError(`You already have a repository called “${name}”. Please choose another name.`, error);
      throw error;
    }
  }
  try {
    await api.put(`/repos/${seg(login)}/${seg(name)}/topics`, { names: [...new Set([...(info.topics || []), BLOG_TOPIC])] });
  } catch {
    // Only used to find the blog again later; not worth stopping for.
  }

  onStep('pages');
  await enablePages(api, login, name);

  onStep('files');
  const repo = new GitHubRepo({ api, info, pollMs });
  await retry(() => repo.load()); // a brand-new repository can take a moment to be ready
  if (!repo.tree.has('.github/blog/build.mjs')) {
    await repo.commit(files, 'Create blog with Out Loud', { replace: true });
  }
  await repo.loadPages();
  onStep('publish');
  if (repo.status !== 'publishing') repo.checkStatus();
  return repo;
}

async function enablePages(api, owner, name) {
  const base = `/repos/${seg(owner)}/${seg(name)}`;
  try {
    await api.post(`${base}/pages`, { build_type: 'workflow' });
  } catch (error) {
    if (error.status === 409) {
      // Already switched on: make sure it publishes through the Action.
      await api.put(`${base}/pages`, { build_type: 'workflow' }).catch(() => {});
      return;
    }
    if (error.status === 403 || error.status === 404) {
      throw new NeedsPermission('repo', 'GitHub needs one more permission to switch on your website.');
    }
    throw error;
  }
}

/** The person's blogs made with Out Loud, most recently changed first. */
export async function findBlogs(api) {
  const repos = await api.get('/user/repos?affiliation=owner&sort=pushed&per_page=100');
  return repos
    .filter((r) => (r.topics || []).includes(BLOG_TOPIC))
    .map((r) => ({ owner: r.owner.login, name: r.name, description: r.description || '', url: r.html_url, pushed: Date.parse(r.pushed_at || r.updated_at) }));
}

/** true if the person has no repository with this name yet. */
export async function nameAvailable(api, login, name) {
  try {
    await api.get(`/repos/${seg(login)}/${seg(name)}`);
    return false;
  } catch (error) {
    if (error.status === 404) return true;
    throw error;
  }
}

function pickRun(runs = []) {
  return runs.find((run) => /(^|\/)build\.ya?ml$/.test(run.path || '')) || runs.find((run) => run.name === 'Publish blog') || null;
}

function explainSaveError(error) {
  if (/workflow/i.test(error.message) && [403, 404, 422].includes(error.status)) {
    return new NeedsPermission('workflow', 'GitHub needs permission to update the publishing setup of your blog.');
  }
  if (error.status === 404 || error.status === 403) {
    return new GitHubError('GitHub didn’t let Out Loud save to this blog. Maybe it was renamed, or your login no longer has access.', error);
  }
  return error;
}

async function retry(fn, times = 8, delay = 1000) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i >= times || ![404, 409].includes(error.status)) throw error;
      await wait(delay);
    }
  }
}

async function pool(items, size, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  });
  await Promise.all(workers);
}
