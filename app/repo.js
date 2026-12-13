// Where the blog's files live, in demo mode: kept in this browser (localStorage), with
// publishing simulated. Nothing leaves the browser.
//
// GitHubRepo (app/github/repo.js) has the same interface, so every screen works with both:
//   kind, owner, name, siteUrl, htmlUrl
//   files, read(path), list(folder), paths(), imageSource(path)
//   commit(changes, message) → Promise      changes = { path: content, otherPath: null (= delete) }
//   history() → Promise<[{ message, time, url }]>
//   status ('live' | 'publishing' | 'failed'), publishedAt, runUrl, onChange(listener), close()

const KEY = 'outloud-demo-v1';
const PUBLISH_SECONDS = 2.5; // a real GitHub Actions run takes about a minute

export class DemoRepo {
  /** The demo blog saved in this browser, or null. */
  static load() {
    const raw = localStorage.getItem(KEY);
    return raw ? new DemoRepo(JSON.parse(raw)) : null;
  }

  /** "Copies the template": creates the repository with the starter files. */
  static create({ owner, name, files }) {
    const repo = new DemoRepo({ owner, name, files, commits: [], publishedAt: null });
    repo.commit({}, 'Create blog from the starter template');
    return repo;
  }

  static reset() {
    localStorage.removeItem(KEY);
  }

  constructor(data) {
    this.kind = 'demo';
    this.htmlUrl = null;
    this.runUrl = null;
    this.data = data;
    this.status = 'live';
    this.listeners = new Set();
  }

  get owner() { return this.data.owner; }
  get name() { return this.data.name; }
  get files() { return this.data.files; }
  get commits() { return this.data.commits; }
  get publishedAt() { return this.data.publishedAt; }
  /** The blog's address: the own domain from the CNAME file, else owner.github.io/name/. */
  get siteUrl() {
    const domain = (this.data.files.CNAME || '').trim();
    if (domain) return `https://${domain}/`;
    if (this.name.toLowerCase() === `${this.owner.toLowerCase()}.github.io`) return `https://${this.name.toLowerCase()}/`;
    return `https://${this.owner.toLowerCase()}.github.io/${this.name}/`;
  }

  read(path) {
    return this.data.files[path] ?? null;
  }

  paths() {
    return Object.keys(this.data.files).sort();
  }

  /** Paths directly or deeper inside a folder, sorted. */
  list(folder) {
    return this.paths().filter((path) => path.startsWith(`${folder}/`));
  }

  /** A picture as something an <img> can show. */
  imageSource(path) {
    const content = this.data.files[path];
    if (!content) return '';
    return content.startsWith('data:') ? content : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`;
  }

  async history() {
    return [...this.data.commits].reverse().slice(0, 15).map((c) => ({ message: c.message, time: c.time, url: null }));
  }

  close() {
    clearTimeout(this.timer);
  }

  /** One commit with any number of changed files. Every commit publishes the blog. */
  async commit(changes, message) {
    const files = { ...this.data.files };
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) delete files[path];
      else files[path] = content;
    }
    const previous = this.data.files;
    this.data.files = files;
    this.data.commits.push({ message, time: Date.now(), paths: Object.keys(changes) });
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      this.data.files = previous;
      this.data.commits.pop();
      throw new Error('The demo keeps your blog in this browser, and its storage is full. Try a smaller picture.');
    }
    this.publish();
  }

  /** Simulates the GitHub Action that builds and publishes the site after every commit. */
  publish() {
    this.status = 'publishing';
    this.emit();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.status = 'live';
      this.data.publishedAt = Date.now();
      localStorage.setItem(KEY, JSON.stringify(this.data));
      this.emit();
    }, PUBLISH_SECONDS * 1000);
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this);
  }
}
