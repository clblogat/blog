// Renders one page: picks the template (with fallbacks), fills it with Mustache,
// wraps it in the layout and then in the document shell the builder owns.

import Mustache from 'mustache';
import { escapeHtml } from './util.js';
import { strings, SEARCH_SCRIPT } from './search.js';
import { addImageSizes } from './images.js';

// Mustache's default escaping also turns "/" into "&#x2F;", which makes URLs hard to read.
Mustache.escape = escapeHtml;

/** Used when an optional template is missing. */
const FALLBACK = { page: 'post', tag: 'home' };

/**
 * Keeps a theme from making the blog unusable or jumpy. The theme's CSS comes later and can override it.
 * - scrollbar-gutter: pages with and without a scrollbar have the same width, so the layout doesn't
 *   shift sideways when going from a short page to a long one.
 * - images never overflow the screen, and keep their shape when width/height attributes are set.
 * - @view-transition: going from page to page crossfades instead of flashing (unless the reader
 *   asked for less motion).
 */
const SAFETY_CSS = [
  'html{scrollbar-gutter:stable}',
  'img,video{max-width:100%;height:auto}',
  '.search-results:empty{display:none}',
  '@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}',
].join('');

/**
 * @param {object} theme  result of parseTheme()
 * @param {object} route  one entry of buildSite().routes
 * @param {object} site   result of buildSite()
 * @param {object} [options]
 * @param {string} [options.searchScriptUrl]  URL of search.js (the builder writes it as a file)
 * @param {string} [options.searchIndexJson]  inline the index instead of loading search.json (preview)
 * @param {Object<string, {width: number, height: number}>} [options.imageSizes]  by image URL
 * @returns {string} a complete HTML document
 */
export function renderPage(theme, route, site, options = {}) {
  const body = addImageSizes(renderBody(theme, route, site), options.imageSizes);
  const hasSearch = body.includes('data-search-index=');
  return [
    '<!doctype html>',
    `<html lang="${escapeHtml(site.config.language)}">`,
    '<head>',
    headTags(route, site),
    colorSchemeTag(theme.head),
    `<style>${SAFETY_CSS}</style>`,
    hasSearch ? searchTags(options) : '',
    theme.head,
    '</head>',
    `<body class="is-${route.kind}">`,
    body,
    '</body>',
    '</html>',
    '',
  ].filter((part) => part !== '').join('\n');
}

/** Only the inside of <body>: the page template, wrapped in the layout. */
export function renderBody(theme, route, site) {
  const t = theme.templates;
  let template = t[route.kind] ?? t[FALLBACK[route.kind]];
  if (template == null && route.kind === 'not-found') {
    const s = strings(site.config.language);
    template = `<h1>${escapeHtml(s.notFound)}</h1><p>${escapeHtml(s.notFoundText)} <a href="{{blog.url}}">${escapeHtml(s.home)}</a></p>`;
  }
  const page = Mustache.render(template ?? '', route.context);
  return t.layout != null ? Mustache.render(t.layout, { ...route.context, body: page }) : page;
}

function headTags(route, site) {
  const { meta } = route;
  const tag = (html) => `  ${html}`;
  const lines = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(meta.title)}</title>`,
    meta.description && `<meta name="description" content="${escapeHtml(meta.description)}">`,
    meta.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${escapeHtml(meta.url)}">`,
    `<meta property="og:type" content="${meta.type}">`,
    `<meta property="og:site_name" content="${escapeHtml(site.config.title)}">`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}">`,
    meta.description && `<meta property="og:description" content="${escapeHtml(meta.description)}">`,
    !meta.noindex && `<meta property="og:url" content="${escapeHtml(meta.url)}">`,
    meta.image && `<meta property="og:image" content="${escapeHtml(meta.image)}">`,
    meta.published && `<meta property="article:published_time" content="${meta.published}">`,
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}">`,
    site.config.author && `<meta name="author" content="${escapeHtml(site.config.author)}">`,
    `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(site.config.title)}" href="${escapeHtml(site.feedUrl)}">`,
    `<link rel="icon" href="${escapeHtml(site.favicon)}">`,
    '<meta name="generator" content="Out Loud">',
  ];
  return lines.filter(Boolean).map(tag).join('\n');
}

/**
 * Tells the browser early whether the theme is light, dark or both, so it doesn't paint a white
 * page (and white form fields) for a moment before a dark theme's colors apply.
 */
function colorSchemeTag(head) {
  if (/color-scheme\s*:\s*dark\s*[;}]/i.test(head)) return '  <meta name="color-scheme" content="dark">';
  if (/prefers-color-scheme\s*:\s*dark/i.test(head)) return '  <meta name="color-scheme" content="light dark">';
  return '';
}

function searchTags({ searchScriptUrl, searchIndexJson }) {
  if (searchIndexJson !== undefined) {
    // Inline (theme preview): "<" is escaped so the JSON can't close the <script> tag.
    const json = searchIndexJson.replace(/</g, '\\u003c');
    const script = SEARCH_SCRIPT.replace(/<\/script/gi, '<\\/script');
    return `<script type="application/json" id="search-index">${json}</script>\n<script>${script}</script>`;
  }
  return `<script src="${escapeHtml(searchScriptUrl)}" defer></script>`;
}
