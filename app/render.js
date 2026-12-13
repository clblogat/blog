// Builds the blog from the repository's files, in the browser, with the same core code the
// GitHub Action uses. Used for every preview in the app and for "View your blog".
// Nothing is stored: each preview is rendered on the spot and thrown away.

import { buildSite } from '../core/site.js';
import { parseTheme, validateTheme } from '../core/theme.js';
import { renderPage } from '../core/render.js';
import { buildSearchIndex } from '../core/search.js';
import { imageSize } from '../core/images.js';

const sizeCache = new Map();

/**
 * @param {object} repo
 * @param {object} [options]
 * @param {object} [options.overrides]      unsaved changes: { path: content | null }
 * @param {boolean} [options.includeDrafts] show drafts too (for previews of a draft)
 */
export function buildFromRepo(repo, { overrides = {}, includeDrafts = false } = {}) {
  const files = { ...repo.files };
  for (const [path, content] of Object.entries(overrides)) {
    if (content === null) delete files[path];
    else files[path] = content;
  }
  const markdown = (folder) => Object.keys(files)
    .filter((path) => path.startsWith(`${folder}/`) && /\.(md|markdown)$/i.test(path))
    .sort()
    .map((path) => ({ path, source: files[path] }));

  let config = {};
  try {
    config = JSON.parse(files['blog.json'] || '{}');
  } catch {
    // A broken blog.json shows the defaults, like the builder does.
  }
  const basePath = new URL(repo.siteUrl).pathname;
  const site = buildSite({ config, posts: markdown('posts'), pages: markdown('pages'), siteUrl: repo.siteUrl, basePath, includeDrafts });

  // The sandboxed preview can't fetch the app's own files, so pictures are given to it as
  // data URLs (new and drawn pictures) or as their published web address (photos on GitHub).
  const inline = {};
  const sizes = {};
  const allPaths = repo.paths ? repo.paths() : Object.keys(repo.files);
  const imagePaths = new Set([...allPaths, ...Object.keys(overrides)].filter((p) => p.startsWith('images/') && overrides[p] !== null));
  for (const path of imagePaths) {
    const url = `${basePath}${path}`;
    const own = overrides[path] ?? (repo.imageSource ? null : repo.files[path]);
    const source = own != null ? asSource(own) : repo.imageSource(path);
    if (!source) continue;
    inline[url] = source;
    if (!source.startsWith('data:')) continue;
    const key = `${path}:${source.length}`;
    if (!sizeCache.has(key)) sizeCache.set(key, imageSize(bytesOf(source)));
    if (sizeCache.get(key)) sizes[url] = sizeCache.get(key);
  }

  return { site, files, inline, sizes, searchIndexJson: JSON.stringify(buildSearchIndex(site.posts)) };
}

/**
 * The full HTML of one page. A theme with errors is not used (like in the builder):
 * the default theme is shown instead.
 */
export function renderRoute(built, themeSource, route, fallbackTheme) {
  const usable = validateTheme(themeSource, { search: built.site.config.search }).ok ? themeSource : fallbackTheme;
  let html;
  try {
    html = renderPage(parseTheme(usable), route, built.site, { searchIndexJson: built.searchIndexJson, imageSizes: built.sizes });
  } catch (error) {
    html = `<p style="font:16px system-ui;padding:2rem">This page couldn't be shown: ${error.message}</p>`;
  }
  return html.replace(/(src|href)="([^"]+)"/g, (m, attr, url) => (built.inline[url] ? `${attr}="${built.inline[url]}"` : m));
}

/** The route for a URL path, or the not-found page. */
export function routeFor(built, path) {
  const clean = path.replace(/index\.html$/, '');
  return built.site.routes.find((r) => r.url === clean) || built.site.routes.find((r) => r.kind === 'not-found');
}

function asSource(content) {
  return content.startsWith('data:') ? content : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`;
}

/** The first bytes of a data URL, enough to read the picture's size. */
function bytesOf(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.slice(0, comma).endsWith(';base64')) {
    let text = dataUrl.slice(comma + 1);
    try { text = decodeURIComponent(text); } catch { /* use as it is */ }
    return new TextEncoder().encode(text.slice(0, 4096));
  }
  const base64 = dataUrl.slice(comma + 1, comma + 1 + 65536);
  return Uint8Array.from(atob(base64.slice(0, base64.length - (base64.length % 4))), (c) => c.charCodeAt(0));
}
