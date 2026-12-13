#!/usr/bin/env node
// The blog builder. GitHub Actions runs it on every push (see ../workflows/build.yml).
// It reads blog.json, theme.html, posts/ and pages/ and writes the finished site to _site/.
//
// Run it yourself:   npm ci --prefix .github/blog && node .github/blog/build.mjs
// Options:           --out <folder>   --theme <file>   --base-url <url>   --drafts

import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, cpSync, rmSync, appendFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { parseTheme, validateTheme } from './core/theme.js';
import { buildSite, resolveSiteAddress } from './core/site.js';
import { renderPage } from './core/render.js';
import { buildSearchIndex, SEARCH_SCRIPT } from './core/search.js';
import { imageSize } from './core/images.js';
import { escapeHtml } from './core/util.js';

const here = dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const root = resolve(args.root || join(here, '..', '..'));
const out = args.out ? resolve(args.out) : join(root, '_site');
const notes = []; // shown at the end and in the GitHub job summary

// ---- 1. Read the blog -------------------------------------------------------

let config = {};
if (existsSync(join(root, 'blog.json'))) {
  try {
    config = JSON.parse(readFileSync(join(root, 'blog.json'), 'utf8'));
  } catch (error) {
    notes.push({ level: 'warning', message: `blog.json can't be read (${error.message}), so default settings are used.`, fix: 'Check blog.json for a missing comma or quote.' });
  }
}
const readFolder = (folder) => existsSync(join(root, folder))
  ? readdirSync(join(root, folder)).filter((f) => /\.(md|markdown)$/i.test(f)).sort()
    .map((f) => ({ path: `${folder}/${f}`, source: readFileSync(join(root, folder, f), 'utf8') }))
  : [];
const postFiles = readFolder('posts');
const pageFiles = readFolder('pages');
const searchOn = config.search !== false;

// ---- 2. Pick the theme ---------------------------------------------------------

const themePath = args.theme ? resolve(args.theme) : join(root, 'theme.html');
const defaultTheme = readFileSync(join(here, 'core', 'default-theme.html'), 'utf8');
let themeSource = existsSync(themePath) ? readFileSync(themePath, 'utf8') : '';
let themeUsed = args.theme ? String(args.theme) : 'theme.html';

const check = validateTheme(themeSource, { search: searchOn });
notes.push(...check.errors, ...check.warnings.map((w) => ({ ...w })));
if (!check.ok) {
  const previous = args.theme ? null : lastGoodTheme();
  if (previous) {
    themeSource = previous.source;
    themeUsed = `theme.html from commit ${previous.sha.slice(0, 7)} (the last version without errors)`;
  } else {
    themeSource = defaultTheme;
    themeUsed = 'the built-in default theme';
  }
}

// ---- 3. Build the pages ----------------------------------------------------------

const cname = existsSync(join(root, 'CNAME')) ? readFileSync(join(root, 'CNAME'), 'utf8') : '';
const { siteUrl } = resolveSiteAddress({ configUrl: args['base-url'] || config.url, cname, repository: process.env.GITHUB_REPOSITORY });
const site = buildSite({ config, posts: postFiles, pages: pageFiles, siteUrl, includeDrafts: Boolean(args.drafts) });
notes.push(...site.problems);

const options = { searchScriptUrl: `${site.basePath}search.js`, imageSizes: readImageSizes() };
let pages;
try {
  pages = renderAll(parseTheme(themeSource));
} catch (error) {
  notes.push({ level: 'error', message: `The theme couldn't be rendered (${error.message}).`, fix: 'Check the {{ }} tags in theme.html.' });
  themeUsed = 'the built-in default theme';
  pages = renderAll(parseTheme(defaultTheme));
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const { path, html } of pages) write(path, html);

for (const folder of ['images', 'files']) {
  if (existsSync(join(root, folder))) cpSync(join(root, folder), join(out, folder), { recursive: true });
}
if (cname.trim()) write('CNAME', `${cname.trim()}\n`);
write('.nojekyll', '');
write('feed.xml', feed());
write('sitemap.xml', sitemap());
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site.siteUrl}sitemap.xml\n`);
if (searchOn) {
  write('search.json', JSON.stringify(buildSearchIndex(site.posts)));
  write('search.js', SEARCH_SCRIPT);
}

report();

// ---------------------------------------------------------------------------------

function renderAll(theme) {
  return site.routes.map((route) => ({ path: route.path, html: renderPage(theme, route, site, options) }));
}

function write(path, text) {
  const file = join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Pixel sizes of everything in images/ (by URL), so pages can reserve space for pictures. */
function readImageSizes() {
  const sizes = {};
  const folder = join(root, 'images');
  if (!existsSync(folder)) return sizes;
  for (const file of readdirSync(folder, { recursive: true })) {
    const path = String(file).split('\\').join('/');
    if (!/\.(png|jpe?g|gif|webp|svg)$/i.test(path)) continue;
    const size = imageSize(readFileSync(join(folder, path)));
    if (size) sizes[`${site.basePath}images/${path}`] = size;
  }
  return sizes;
}

/** Walks back through the git history of theme.html and returns the newest version without errors. */
function lastGoodTheme() {
  try {
    const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const commits = git('log', '--format=%H', '-n', '50', '--', 'theme.html').split('\n').filter(Boolean);
    for (const sha of commits) {
      const source = git('show', `${sha}:theme.html`);
      if (validateTheme(source, { search: searchOn }).ok) return { sha, source };
    }
  } catch {
    // Not a git checkout, or git is missing: fall back to the default theme.
  }
  return null;
}

function feed() {
  const absolutize = (html) => html.replace(/(\s(?:src|href)=")(\/[^"]*)"/g, (m, attr, path) => `${attr}${new URL(path, site.siteUrl).href}"`);
  const cdata = (html) => `<![CDATA[${html.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
  const items = site.posts.slice(0, 20).map((post) => {
    const url = new URL(post.url, site.siteUrl).href;
    return `    <item>
      <title>${escapeHtml(post.title)}</title>
      <link>${escapeHtml(url)}</link>
      <guid isPermaLink="true">${escapeHtml(url)}</guid>
      <pubDate>${new Date(post._time).toUTCString()}</pubDate>
      <description>${escapeHtml(post.excerpt)}</description>
      <content:encoded>${cdata(absolutize(post.content))}</content:encoded>
${post.tags.map((t) => `      <category>${escapeHtml(t.name)}</category>`).join('\n')}
    </item>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escapeHtml(site.config.title)}</title>
    <link>${escapeHtml(site.siteUrl)}</link>
    <description>${escapeHtml(site.config.description)}</description>
    <language>${escapeHtml(site.config.language)}</language>
    <atom:link href="${escapeHtml(site.feedUrl)}" rel="self" type="application/rss+xml"/>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>
`;
}

function sitemap() {
  const urls = site.routes
    .filter((route) => route.kind !== 'not-found')
    .map((route) => {
      const lastmod = route.kind === 'post' ? `<lastmod>${route.context.date_iso}</lastmod>` : '';
      return `  <url><loc>${escapeHtml(route.meta.url)}</loc>${lastmod}</url>`;
    });
  return `<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

function report() {
  const errors = notes.filter((n) => n.level === 'error');
  const warnings = notes.filter((n) => n.level === 'warning');
  const fallback = !check.ok;
  const counts = `${site.posts.length} posts, ${site.pages.length} pages, ${site.tags.length} tags`;

  console.log(`\nBuilt ${counts} → ${out}`);
  console.log(`Address: ${site.siteUrl}`);
  console.log(`Theme: ${themeUsed}`);
  for (const n of notes) console.log(`${n.level === 'error' ? '✖' : '⚠'} ${n.message}\n    Fix: ${n.fix}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    const heading = fallback ? '## ⚠️ Your blog was published, but your new theme has a problem' : '## ✅ Your blog was published';
    const lines = [
      heading,
      '',
      `${counts}: ${site.siteUrl}`,
      '',
      fallback ? `Your blog still uses ${themeUsed}, until theme.html is fixed.` : '',
      ...(errors.length ? ['', '### Problems', ...errors.map((n) => `- ${n.message}  \n  *Fix:* ${n.fix}`)] : []),
      ...(warnings.length ? ['', '### Things to check', ...warnings.map((n) => `- ${n.message}  \n  *Fix:* ${n.fix}`)] : []),
      '',
    ];
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
  }
}

function parseArgs(list) {
  const result = {};
  for (let i = 0; i < list.length; i++) {
    const match = list[i].match(/^--([\w-]+)(?:=(.*))?$/);
    if (!match) continue;
    if (match[2] !== undefined) result[match[1]] = match[2];
    else if (list[i + 1] && !list[i + 1].startsWith('--')) result[match[1]] = list[++i];
    else result[match[1]] = true;
  }
  return result;
}
