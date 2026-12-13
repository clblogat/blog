// Turns the blog's files (blog.json, posts/*.md, pages/*.md) into the data the
// templates see (docs/THEME_SPEC.md §3) and the list of pages to render.
// Runs in the browser (theme preview) and in Node (the builder).

import { parseFrontMatter } from './frontmatter.js';
import { createMarkdown } from './markdown.js';
import { describeLink } from './icons.js';
import { searchBoxHtml, strings } from './search.js';
import { slugify, htmlToText, truncate } from './util.js';

const WORDS_PER_MINUTE = 220;
const RESERVED_SLUGS = new Set(['posts', 'tags', 'images', 'files', 'feed.xml', 'sitemap.xml', 'search.json', '404']);

/**
 * Where the blog lives. Order: blog.json "url" → CNAME file → GitHub repository → local.
 * @returns {{ siteUrl: string, basePath: string }}  siteUrl is absolute, both end with "/"
 */
export function resolveSiteAddress({ configUrl, cname, repository, fallback = 'http://localhost:4321/' } = {}) {
  let siteUrl = fallback;
  if (configUrl) siteUrl = configUrl;
  else if (cname && cname.trim()) siteUrl = `https://${cname.trim().split(/\s/)[0]}/`;
  else if (repository && repository.includes('/')) {
    const [owner, repo] = repository.split('/');
    const user = owner.toLowerCase();
    siteUrl = repo.toLowerCase() === `${user}.github.io` ? `https://${user}.github.io/` : `https://${user}.github.io/${repo}/`;
  }
  if (!/^[a-z]+:\/\//i.test(siteUrl)) siteUrl = `https://${siteUrl}`;
  if (!siteUrl.endsWith('/')) siteUrl += '/';
  return { siteUrl, basePath: new URL(siteUrl).pathname };
}

/**
 * @param {object} input
 * @param {object} input.config           parsed blog.json
 * @param {{path: string, source: string}[]} input.posts   posts/*.md
 * @param {{path: string, source: string}[]} input.pages   pages/*.md
 * @param {string} input.siteUrl          absolute URL of the blog, ends with "/"
 * @param {string} [input.basePath]       prefix for all links (defaults to the path of siteUrl)
 * @param {Date}   [input.now]
 * @param {boolean} [input.includeDrafts]
 */
export function buildSite({ config: rawConfig = {}, posts: postFiles = [], pages: pageFiles = [], siteUrl, basePath, now = new Date(), includeDrafts = false }) {
  const problems = [];
  const warn = (message, fix, file) => problems.push({ level: 'warning', message, fix, ...(file ? { file } : {}) });
  const config = normalizeConfig(rawConfig);
  basePath = basePath ?? new URL(siteUrl).pathname;
  const absolute = (url) => (url ? new URL(url, siteUrl).href : '');

  // Links to other posts' .md files are mapped to their URLs, so they get collected first.
  const sourceUrls = {};
  const postSlugs = new Set();

  const prepared = postFiles.map((file) => {
    const { data, body } = parseFrontMatter(file.source);
    const name = file.path.split('/').pop().replace(/\.(md|markdown)$/i, '');
    const prefix = name.match(/^(\d{4}-\d{2}-\d{2})-(.+)$/);
    let slug = slugify(data.slug || (prefix ? prefix[2] : name));
    if (postSlugs.has(slug)) {
      let n = 2;
      while (postSlugs.has(`${slug}-${n}`)) n++;
      warn(`Two posts would get the same address (/posts/${slug}/).`, `Rename one of the files; this one is published as /posts/${slug}-${n}/ for now.`, file.path);
      slug = `${slug}-${n}`;
    }
    postSlugs.add(slug);
    const url = `${basePath}posts/${slug}/`;
    sourceUrls[file.path] = url;
    return { file, data, body, name, prefix, slug, url };
  });

  const preparedPages = pageFiles.map((file) => {
    const { data, body } = parseFrontMatter(file.source);
    const name = file.path.split('/').pop().replace(/\.(md|markdown)$/i, '');
    const slug = slugify(data.slug || name);
    const url = `${basePath}${slug}/`;
    sourceUrls[file.path] = url;
    return { file, data, body, slug, url };
  });

  const rewriteUrl = (href) => {
    if (!href) return '';
    if (/^([a-z][a-z0-9+.-]*:|\/\/|#|\?)/i.test(href)) return href;
    if (href.startsWith(basePath) && basePath !== '/') return href;
    const [path, hash] = href.split('#');
    const clean = path.replace(/^(\.\.\/)+/, '').replace(/^\.?\//, '');
    const mapped = sourceUrls[clean] || sourceUrls[`posts/${clean}`] || sourceUrls[`pages/${clean}`];
    return (mapped || basePath + clean) + (hash !== undefined ? `#${hash}` : '');
  };
  const markdown = createMarkdown(rewriteUrl);

  const dateFormat = new Intl.DateTimeFormat(config.language, { dateStyle: 'long', timeZone: 'UTC' });
  const tagsBySlug = new Map();

  // ---- Posts -------------------------------------------------------------
  let posts = [];
  for (const p of prepared) {
    if (p.data.draft === true && !includeDrafts) continue;
    const date = parseDate(p.data.date ?? (p.prefix && p.prefix[1]));
    if (!date) {
      warn(`The post "${p.file.path}" has no date, so it is shown with today's date.`, 'Add a line like "date: 2026-12-13" to its front matter, or start the file name with the date.', p.file.path);
    }
    const when = date || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (!p.data.title) {
      warn(`The post "${p.file.path}" has no title.`, 'Add a line like "title: My first post" to its front matter.', p.file.path);
    }
    const content = markdown(p.body);
    const text = htmlToText(content);
    const firstParagraph = htmlToText((content.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '') || text;
    const tagNames = [...new Set(toList(p.data.tags).map((t) => String(t).trim()).filter(Boolean))];

    posts.push({
      title: String(p.data.title || titleFromSlug(p.slug)),
      url: p.url,
      date: dateFormat.format(when),
      date_iso: when.toISOString().slice(0, 10),
      excerpt: p.data.description ? String(p.data.description) : truncate(firstParagraph, 160),
      reading_time: Math.max(1, Math.round(text.split(/\s+/).filter(Boolean).length / WORDS_PER_MINUTE)),
      cover: p.data.cover || p.data.image ? rewriteUrl(String(p.data.cover || p.data.image)) : '',
      cover_alt: String(p.data.cover_alt || p.data.image_alt || ''),
      tags: tagNames.map((name) => {
        const slug = slugify(name);
        if (!tagsBySlug.has(slug)) tagsBySlug.set(slug, { name, url: `${basePath}tags/${slug}/`, count: 0, slug });
        const tag = tagsBySlug.get(slug);
        tag.count++;
        return tag;
      }),
      content,
      newer: false,
      older: false,
      // Not visible to templates (Mustache only sees what the theme asks for), used by the builder:
      _time: when.getTime(),
      _file: p.file.path,
    });
  }
  posts.sort((a, b) => b._time - a._time || b._file.localeCompare(a._file));

  const tags = [...tagsBySlug.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  // Post tags reference the shared tag objects; give templates plain copies with final counts.
  const tagView = (tag) => ({ name: tag.name, url: tag.url, count: tag.count });
  for (const post of posts) post.tags = post.tags.map(tagView);
  posts.forEach((post, i) => {
    post.newer = i > 0 ? { title: posts[i - 1].title, url: posts[i - 1].url } : false;
    post.older = i < posts.length - 1 ? { title: posts[i + 1].title, url: posts[i + 1].url } : false;
  });

  // ---- Pages -------------------------------------------------------------
  const pages = [];
  for (const p of preparedPages) {
    if (p.data.draft === true && !includeDrafts) continue;
    if (p.slug === 'index' || p.slug === 'home') {
      warn(`"${p.file.path}" can't replace the home page; the home page comes from the theme.`, 'Put a short intro into "intro" in blog.json instead, or rename the file.', p.file.path);
      continue;
    }
    if (RESERVED_SLUGS.has(p.slug)) {
      warn(`The page "${p.file.path}" uses an address the blog needs itself (/${p.slug}/).`, 'Rename the file, for example to about.md.', p.file.path);
      continue;
    }
    pages.push({
      title: String(p.data.title || titleFromSlug(p.slug)),
      url: p.url,
      cover: p.data.cover ? rewriteUrl(String(p.data.cover)) : '',
      cover_alt: String(p.data.cover_alt || ''),
      content: markdown(p.body),
      _order: Number(p.data.order ?? 100),
      _slug: p.slug,
      _file: p.file.path,
    });
  }
  pages.sort((a, b) => a._order - b._order || a.title.localeCompare(b.title));

  // ---- The blog object -----------------------------------------------------
  const navItems = (config.nav ?? pages.map((page) => ({ label: page.title, url: page.url, _resolved: true })))
    .map((item) => {
      if (typeof item === 'string') {
        const page = pages.find((pg) => pg._slug === slugify(item));
        return page ? { label: page.title, url: page.url } : { label: item, url: rewriteUrl(item) };
      }
      return { label: String(item.label || item.title || item.url), url: item._resolved ? item.url : rewriteUrl(String(item.url || '')) };
    });

  const s = strings(config.language);
  const blogBase = {
    title: config.title,
    description: config.description,
    author: config.author,
    avatar: config.avatar ? rewriteUrl(config.avatar) : '',
    url: basePath,
    feed_url: `${basePath}feed.xml`,
    year: String(now.getUTCFullYear()),
    intro: config.intro ? markdown(config.intro) : '',
    links: config.links.map(describeLink).filter((link) => link.url),
    tags: tags.map(tagView),
  };
  const search = config.search ? searchBoxHtml({ indexUrl: `${basePath}search.json`, language: config.language }) : '';

  const years = (list) => {
    const groups = [];
    for (const post of list) {
      const year = post.date_iso.slice(0, 4);
      if (!groups.length || groups[groups.length - 1].year !== year) groups.push({ year, posts: [] });
      groups[groups.length - 1].posts.push(post);
    }
    return groups;
  };

  // Every key is always set, so Mustache never falls through to an outer value.
  const context = (kind, url, fields) => ({
    blog: { ...blogBase, nav: navItems.map((item) => ({ ...item, current: samePath(item.url, url) })) },
    search,
    is_home: kind === 'home', is_post: kind === 'post', is_page: kind === 'page', is_tag: kind === 'tag', is_not_found: kind === 'not-found',
    title: '', url, date: '', date_iso: '', excerpt: '', reading_time: 0, cover: '', cover_alt: '',
    tags: [], content: '', newer: false, older: false, posts: [], years: [], tag: false,
    ...fields,
  });

  const routes = [];
  routes.push({
    kind: 'home', path: 'index.html', url: basePath,
    context: context('home', basePath, { posts, years: years(posts) }),
    meta: { title: config.title, description: config.description, type: 'website' },
  });
  for (const post of posts) {
    routes.push({
      kind: 'post', path: `${post.url.slice(basePath.length)}index.html`, url: post.url,
      context: context('post', post.url, post),
      meta: { title: `${post.title} · ${config.title}`, description: post.excerpt, image: post.cover, type: 'article', published: post.date_iso },
    });
  }
  for (const page of pages) {
    routes.push({
      kind: 'page', path: `${page.url.slice(basePath.length)}index.html`, url: page.url,
      context: context('page', page.url, page),
      meta: { title: `${page.title} · ${config.title}`, description: truncate(htmlToText(page.content), 160) || config.description, image: page.cover, type: 'website' },
    });
  }
  for (const tag of tags) {
    const tagged = posts.filter((post) => post.tags.some((t) => t.url === tag.url));
    routes.push({
      kind: 'tag', path: `tags/${tag.slug}/index.html`, url: tag.url,
      context: context('tag', tag.url, { posts: tagged, years: years(tagged), tag: tagView(tag) }),
      meta: { title: `#${tag.name} · ${config.title}`, description: config.description, type: 'website' },
    });
  }
  routes.push({
    kind: 'not-found', path: '404.html', url: `${basePath}404.html`,
    context: context('not-found', `${basePath}404.html`, {}),
    meta: { title: `${s.notFound} · ${config.title}`, description: config.description, type: 'website', noindex: true },
  });

  for (const route of routes) {
    route.meta.url = absolute(route.url);
    route.meta.image = absolute(route.meta.image);
  }

  return {
    config,
    siteUrl,
    basePath,
    posts,
    pages,
    tags: tags.map(tagView),
    routes,
    problems,
    favicon: faviconHref(config.icon, rewriteUrl),
    feedUrl: absolute(`${basePath}feed.xml`),
  };
}

// ---------------------------------------------------------------------------

function normalizeConfig(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  return {
    title: String(c.title || 'My blog'),
    description: String(c.description || ''),
    intro: String(c.intro || ''),
    author: String(c.author || ''),
    avatar: String(c.avatar || ''),
    icon: String(c.icon || '✍️'),
    language: String(c.language || 'en'),
    search: c.search !== false,
    nav: Array.isArray(c.nav) ? c.nav : undefined,
    links: Array.isArray(c.links) ? c.links : [],
    url: c.url ? String(c.url) : '',
  };
}

function parseDate(value) {
  if (!value) return null;
  const m = String(value).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return value.split(',');
  return [];
}

function titleFromSlug(slug) {
  const words = decodeURIComponent(slug).replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function samePath(a, b) {
  const norm = (u) => String(u).replace(/index\.html$/, '').replace(/\/?$/, '/');
  return Boolean(a) && norm(a) === norm(b);
}

function faviconHref(icon, rewriteUrl) {
  if (/\.(png|svg|ico|jpe?g|gif|webp)$/i.test(icon)) return rewriteUrl(icon);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${icon}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
