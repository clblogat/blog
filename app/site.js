// The reader's view: the blog as visitors see it at its web address.
// In the real product this is simply the GitHub Pages site. In the demo it is rendered here
// from the files kept in this browser, and it updates when a change has been "published".

import { DemoRepo } from './repo.js';
import { buildFromRepo, renderRoute, routeFor } from './render.js';
import { PreviewFrame } from './frame.js';

const defaultTheme = await (await fetch('../core/default-theme.html')).text();
const bar = document.getElementById('bar');
document.getElementById('hide').onclick = () => bar.remove();

let repo = DemoRepo.load();
let shownAt = repo?.publishedAt;

if (!repo) {
  document.getElementById('frames').innerHTML = '<div class="empty-state"><p>There is no demo blog in this browser yet.</p><a class="button primary" href="./index.html#/new">Create one</a></div>';
} else {
  const frame = new PreviewFrame(document.getElementById('frames'), {
    title: 'Your blog',
    onNavigate: (href) => {
      const site = repo.siteUrl;
      if (/^mailto:/.test(href) || (/^https?:/.test(href) && !href.startsWith(site))) return window.open(href, '_blank', 'noopener');
      const path = new URL(href, site).pathname;
      if (location.hash.slice(1) === path) render(false);
      else location.hash = path;
    },
  });

  const render = (keepScroll) => {
    const built = buildFromRepo(repo);
    const basePath = new URL(repo.siteUrl).pathname;
    const path = location.hash.slice(1) || basePath;
    const route = routeFor(built, path);
    const html = renderRoute(built, repo.read('theme.html') || defaultTheme, route, defaultTheme);
    frame.show(html, { keepScroll });
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || 'Your blog';
    document.title = new DOMParser().parseFromString(title, 'text/html').documentElement.textContent;
    document.getElementById('address').textContent = new URL(path, repo.siteUrl).href.replace(/^https:\/\//, '');
  };

  window.addEventListener('hashchange', () => render(false));

  // A change was published in the app (another tab): show it, like a reader reloading the page.
  window.addEventListener('storage', () => {
    const next = DemoRepo.load();
    if (!next) return location.reload();
    const publishing = next.commits.length && next.commits.at(-1).time > (next.publishedAt || 0);
    bar.classList.toggle('publishing', Boolean(publishing));
    document.getElementById('note').textContent = publishing ? 'Your changes are being published…' : 'What your readers see';
    if (next.publishedAt !== shownAt) {
      repo = next;
      shownAt = next.publishedAt;
      render(true);
    }
  });

  render(false);
}
