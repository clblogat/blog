// Reads and checks a theme.html file. Shared by the blog app (browser) and the builder (Node).
//
// parseTheme(source)            → { head, templates, settings, … }
// validateTheme(source, opts)   → { ok, errors, warnings, theme }
// readSettings / updateSetting  → the "Quick settings" in the first :root { } block

import Mustache from 'mustache';
import { editDistance } from './util.js';

export const TEMPLATE_IDS = ['layout', 'home', 'post', 'page', 'tag', 'not-found'];
const MAX_SIZE = 200 * 1024;

// ---------------------------------------------------------------------------
// The variable model (keep in sync with docs/THEME_SPEC.md §3)

const POST_FIELDS = ['title', 'url', 'date', 'date_iso', 'excerpt', 'reading_time', 'cover', 'cover_alt', 'tags', 'content', 'newer', 'older'];
const TAG_FIELDS = ['name', 'url', 'count'];
const BLOG_FIELDS = ['title', 'description', 'author', 'avatar', 'url', 'feed_url', 'year', 'intro', 'nav', 'links', 'tags'];

const GLOBAL_NAMES = new Set([
  '.', 'blog', ...BLOG_FIELDS.map((f) => `blog.${f}`),
  'search', 'body', 'is_home', 'is_post', 'is_page', 'is_tag', 'is_not_found',
  'posts', 'years', 'tag', 'tag.name', 'tag.url', 'tag.count',
  ...POST_FIELDS, 'newer.title', 'newer.url', 'older.title', 'older.url',
]);

/** Extra names that are valid inside a section, by section name. */
const SECTION_FIELDS = {
  posts: POST_FIELDS,
  years: ['year', 'posts'],
  'blog.nav': ['label', 'url', 'current'],
  nav: ['label', 'url', 'current'],
  'blog.links': ['label', 'url', 'platform', 'icon'],
  links: ['label', 'url', 'platform', 'icon'],
  'blog.tags': TAG_FIELDS,
  tags: TAG_FIELDS,
  tag: TAG_FIELDS,
  newer: ['title', 'url'],
  older: ['title', 'url'],
  blog: BLOG_FIELDS,
};

/** Names that hold HTML and must use three braces. */
const HTML_NAMES = { content: 'error', body: 'error', 'blog.intro': 'warning', intro: 'warning', icon: 'warning', search: 'warning' };

/** Habits from other blog engines (Jekyll, Hugo, WordPress) mapped to our names. */
const ALIASES = {
  home_url: 'blog.url', site_url: 'blog.url', base_url: 'blog.url', root_url: 'blog.url',
  summary: 'excerpt', description: 'excerpt', image: 'cover', featured_image: 'cover', thumbnail: 'cover',
  categories: 'tags', category: 'tags', body: 'content', html: 'content', text: 'content',
  link: 'url', permalink: 'url', href: 'url', published: 'date', pubdate: 'date', date_formatted: 'date',
  next: 'older', previous: 'newer', prev: 'newer', next_post: 'older', previous_post: 'newer',
  reading_minutes: 'reading_time', read_time: 'reading_time', readtime: 'reading_time',
  feed: 'blog.feed_url', rss: 'blog.feed_url', rss_url: 'blog.feed_url', menu: 'blog.nav', navigation: 'blog.nav',
  social: 'blog.links', socials: 'blog.links', social_links: 'blog.links', all_tags: 'blog.tags',
  author_name: 'blog.author', photo: 'blog.avatar', logo: 'blog.avatar', search_box: 'search', searchbar: 'search',
};

const TEMPLATE_HINTS = {
  home: 'the front page',
  post: 'a single post',
  layout: 'the frame around every page',
  page: 'pages like About',
  tag: 'the list of posts with one tag',
  'not-found': 'the "page not found" page',
};

// ---------------------------------------------------------------------------
// Parsing

/** Removes a surrounding ```html … ``` fence that comes along when copying out of a chat. */
export function cleanThemeSource(source) {
  let text = String(source ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
  const fence = text.match(/^```[\w-]*[ \t]*\n([\s\S]*?)\n```\s*$/);
  if (fence) text = fence[1].trim();
  return text;
}

/** Replaces HTML comments with spaces of the same length, so positions stay valid. */
function maskComments(text) {
  return text.replace(/<!--[\s\S]*?(?:-->|$)/g, (c) => c.replace(/[^\n]/g, ' '));
}

export function parseTheme(source) {
  const text = cleanThemeSource(source);
  const masked = maskComments(text);

  const templates = {};
  const order = [];
  const duplicates = [];
  const templateRe = /<template\b([^>]*)>([\s\S]*?)<\/template\s*>/gi;
  let outside = masked.replace(templateRe, (whole, attrs, inner) => {
    const id = (attrs.match(/\bid\s*=\s*["']?([^"'\s>]+)/i) || [])[1] || '';
    if (id in templates) duplicates.push(id);
    templates[id] = inner.trim();
    order.push(id);
    return '';
  });

  // The builder writes the document shell itself, so these are dropped from the head.
  const documentTags = [];
  outside = outside
    .replace(/<!doctype[^>]*>|<\/?(?:html|head|body)\b[^>]*>/gi, (tag) => {
      documentTags.push(tag);
      return '';
    })
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+charset[^>]*>/gi, '')
    .replace(/<meta\s+name\s*=\s*["']?viewport[^>]*>/gi, '');

  const head = outside
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { source: text, head, templates, order, duplicates, documentTags, settings: readSettings(text) };
}

// ---------------------------------------------------------------------------
// Quick settings

function findRootBlock(text) {
  const masked = maskComments(text);
  const style = /<style\b[^>]*>/i.exec(masked);
  if (!style) return null;
  const styleStart = style.index + style[0].length;
  const styleEnd = masked.indexOf('</style', styleStart);
  const css = masked.slice(styleStart, styleEnd === -1 ? undefined : styleEnd);
  const root = /:root\s*\{([^}]*)\}/.exec(css);
  if (!root) return null;
  const start = styleStart + root.index + root[0].indexOf('{') + 1;
  return { start, end: start + root[1].length };
}

/** The labelled variables of the first :root { } block: [{ name, value, label, type }]. */
export function readSettings(source) {
  const text = cleanThemeSource(source);
  const block = findRootBlock(text);
  if (!block) return [];
  const css = text.slice(block.start, block.end);
  const settings = [];
  const re = /(--[\w-]+)\s*:\s*([^;]+?)\s*;[ \t]*\/\*\s*(.+?)\s*\*\//g;
  for (const [, name, value, label] of css.matchAll(re)) {
    const type = /^#[0-9a-f]{3,8}$/i.test(value) ? 'color' : name.startsWith('--font') ? 'font' : 'text';
    settings.push({ name, value, label, type });
  }
  return settings;
}

/** Returns the theme source with one Quick setting changed. Nothing else is touched. */
export function updateSetting(source, name, value) {
  const text = cleanThemeSource(source);
  const block = findRootBlock(text);
  if (!block) return text;
  const css = text.slice(block.start, block.end);
  const escaped = name.replace(/[-\\^$*+?.()|[\]{}]/g, '\\$&');
  const updated = css.replace(new RegExp(`(${escaped}\\s*:\\s*)([^;]+?)(\\s*;)`), (m, a, old, c) => a + value + c);
  return text.slice(0, block.start) + updated + text.slice(block.end);
}

// ---------------------------------------------------------------------------
// Validation

/**
 * @param {string} source  the theme file
 * @param {{ search?: boolean }} options  search: whether the blog has search switched on
 * @returns {{ ok: boolean, errors: Problem[], warnings: Problem[], theme: object }}
 *   Problem = { level, code, message (for the person), fix (for the AI), template? }
 */
export function validateTheme(source, { search = true } = {}) {
  const problems = [];
  const add = (level, code, message, fix, template) => problems.push({ level, code, message, fix, ...(template ? { template } : {}) });
  const theme = parseTheme(source);
  const t = theme.templates;

  if (!theme.source) {
    add('error', 'empty', 'The theme file is empty.', 'Write a complete theme.html with <template id="home"> and <template id="post">.');
    return finish(problems, theme);
  }
  if (!('home' in t)) {
    add('error', 'no-home', 'Your theme has no home page.', 'Add <template id="home"> … </template> that lists the posts with {{#posts}} … {{/posts}}.');
  }
  if (!('post' in t)) {
    add('error', 'no-post', 'Your theme has no post page.', 'Add <template id="post"> … </template> that shows {{title}} and {{{content}}}.');
  }

  for (const id of theme.order) {
    if (id === '') {
      add('warning', 'template-without-id', 'One <template> has no id, so it is never used.', `Give it one of these ids: ${TEMPLATE_IDS.join(', ')}.`);
    } else if (!TEMPLATE_IDS.includes(id)) {
      const near = closest(id, TEMPLATE_IDS);
      add('warning', 'unknown-template', `The template "${id}" is never used.`, near ? `Rename it to <template id="${near}">.` : `Use one of these ids: ${TEMPLATE_IDS.join(', ')}.`, id);
    }
  }
  for (const id of new Set(theme.duplicates)) {
    add('warning', 'duplicate-template', `There are two templates with id "${id}". Only the last one is used.`, `Keep only one <template id="${id}">.`, id);
  }

  const usedNames = new Set();
  for (const id of TEMPLATE_IDS) {
    if (!(id in t)) continue;
    let tokens;
    try {
      tokens = Mustache.parse(t[id]);
    } catch (error) {
      problems.push(syntaxProblem(error, id));
      continue;
    }
    const variables = collectVariables(tokens);
    for (const v of variables) usedNames.add(v.name);

    for (const v of variables) {
      if (v.type === '>') {
        add('warning', 'partial', `The "${id}" template uses {{> ${v.name}}}, which isn't supported.`, 'Put shared parts like header and footer in <template id="layout"> instead.', id);
        continue;
      }
      if (v.type === 'name' && HTML_NAMES[v.name]) {
        const level = HTML_NAMES[v.name];
        add(level, `escaped-${v.name.replace('blog.', '')}`,
          `In the "${id}" template, {{${v.name}}} has two braces, so it would show HTML code instead of ${v.name === 'search' ? 'a search box' : v.name === 'icon' ? 'an icon' : 'text'}.`,
          `Use three braces: {{{${v.name}}}}.`, id);
        continue;
      }
      if (!isKnown(v)) {
        const suggestion = suggest(v);
        add('warning', 'unknown-variable',
          `In the "${id}" template, {{${v.name}}} doesn't exist, so it will be empty.`,
          suggestion ? `Did you mean {{${suggestion}}}? See the list of variables in the comment at the top of the theme.` : 'Use only the variables listed in the comment at the top of the theme.', id);
      }
    }

    if (id === 'post' && !variables.some((v) => v.name === 'content')) {
      add('error', 'no-content', 'Your post page doesn\'t show the text of the post.', 'Add {{{content}}} (three braces) to <template id="post">.', 'post');
    }
    if (id === 'layout' && !variables.some((v) => v.name === 'body')) {
      add('error', 'no-body', 'Your layout has no place for the page itself, so every page would be empty.', 'Add {{{body}}} (three braces) to <template id="layout">, between the header and the footer.', 'layout');
    }
  }

  if (search && !usedNames.has('search')) {
    add('warning', 'no-search', 'Your theme has no search bar.', 'Put {{{search}}} (three braces) in <template id="layout">, for example in the header.');
  }
  if (theme.documentTags.length) {
    add('warning', 'document-tags', 'Your theme has its own <html>, <head> or <body> tags. They are ignored, because the builder adds them.', 'Remove the <!DOCTYPE>, <html>, <head> and <body> tags. Keep <style> and the <template> elements.');
  }
  if (!theme.settings.length) {
    add('warning', 'no-settings', 'Your theme has no Quick settings, so the app can\'t offer simple color and font controls.', 'Start the <style> block with :root { --background: #ffffff; /* Background */ --text: #222222; /* Text */ --accent: #0055cc; /* Links */ } and use these variables in the CSS.');
  }
  if (/<script\b[^>]*\bsrc\s*=/i.test(maskComments(theme.source))) {
    add('warning', 'external-script', 'Your theme loads a script from another website. It will run on your blog.', 'Only keep external scripts you trust.');
  }
  if (new TextEncoder().encode(theme.source).length > MAX_SIZE) {
    add('warning', 'too-large', 'Your theme file is larger than 200 KB, which makes the blog slower.', 'Remove embedded images or fonts and unused CSS.');
  }

  return finish(problems, theme);
}

function finish(problems, theme) {
  const errors = problems.filter((p) => p.level === 'error');
  const warnings = problems.filter((p) => p.level === 'warning');
  return { ok: errors.length === 0, errors, warnings, theme };
}

/** Walks Mustache tokens: [{ name, type, stack }] where stack lists the open sections. */
function collectVariables(tokens, stack = [], out = []) {
  for (const token of tokens) {
    const [type, name] = token;
    if (type === 'name' || type === '&' || type === '>') {
      out.push({ name, type, stack });
    } else if (type === '#' || type === '^') {
      out.push({ name, type, stack });
      // An inverted section ({{^x}}) doesn't change the context, a normal one does.
      collectVariables(token[4], type === '#' ? [...stack, name] : stack, out);
    }
  }
  return out;
}

function allowedNames(stack) {
  const names = new Set(GLOBAL_NAMES);
  for (const section of stack) {
    for (const field of SECTION_FIELDS[section] || []) names.add(field);
  }
  return names;
}

function isKnown({ name, stack }) {
  return allowedNames(stack).has(name);
}

function suggest({ name, stack }) {
  const allowed = allowedNames(stack);
  let base = name
    .replace(/^(site|blog)[._]/, 'blog.')
    .replace(/^(post|page|article|entry|item)[._]/, '');
  if (base.startsWith('blog.') && ALIASES[base.slice(5)]) base = ALIASES[base.slice(5)];
  if (ALIASES[base]) base = ALIASES[base];
  if (allowed.has(base)) return base;
  if (allowed.has(`blog.${base}`)) return `blog.${base}`;
  return closest(base, [...allowed].filter((n) => n !== '.'));
}

function closest(word, candidates) {
  let best = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const d = editDistance(word, candidate);
    if (d < bestDistance) [best, bestDistance] = [candidate, d];
  }
  return bestDistance <= Math.max(2, Math.floor(word.length * 0.4)) ? best : null;
}

function syntaxProblem(error, id) {
  const message = String(error.message);
  let match;
  if ((match = message.match(/Unclosed section "([^"]+)"/))) {
    return { level: 'error', code: 'unclosed-section', template: id,
      message: `In the "${id}" template, {{#${match[1]}}} is opened but never closed.`,
      fix: `Add {{/${match[1]}}} after the part that should repeat, and check that it is spelled exactly like the opening tag.` };
  }
  if ((match = message.match(/Unopened section "([^"]+)"/))) {
    return { level: 'error', code: 'unopened-section', template: id,
      message: `In the "${id}" template, {{/${match[1]}}} closes something that was never opened.`,
      fix: `Remove {{/${match[1]}}}, or add {{#${match[1]}}} before it.` };
  }
  if (/Unclosed tag/.test(message)) {
    return { level: 'error', code: 'unclosed-tag', template: id,
      message: `In the "${id}" template, a {{ is never closed.`,
      fix: 'Check that every {{ ends with }} and every {{{ ends with }}}.' };
  }
  return { level: 'error', code: 'syntax', template: id,
    message: `The "${id}" template (${TEMPLATE_HINTS[id]}) has a Mustache error: ${message}.`,
    fix: 'Check the {{ }} tags in this template.' };
}
