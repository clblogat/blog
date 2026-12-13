import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSite, resolveSiteAddress } from '../core/site.js';
import { renderPage } from '../core/render.js';
import { parseTheme } from '../core/theme.js';
import { parseFrontMatter } from '../core/frontmatter.js';
import { describeLink } from '../core/icons.js';
import { MINIMAL_THEME } from '../core/spec-text.js';

const post = (path, front, body = 'Some text.') => ({ path, source: `---\n${front}\n---\n\n${body}\n` });
const now = new Date('2026-12-13T12:00:00Z');

function sample(extra = {}) {
  return buildSite({
    config: { title: 'Test blog', language: 'en', links: ['https://github.com/me', 'me@example.com', 'https://hachyderm.io/@me'] },
    posts: [
      post('posts/2026-12-01-first.md', 'title: First\ntags: [Ideas, café]'),
      post('posts/2026-12-05-second.md', 'title: Second\ntags: [ideas]\ncover: images/a.jpg', 'See [the first](2026-12-01-first.md) and ![x](images/b.png).'),
      post('posts/2025-06-01-old.md', 'title: Old one'),
      post('posts/2026-12-10-draft.md', 'title: Draft\ndraft: true   # not yet'),
    ],
    pages: [post('pages/about.md', 'title: About')],
    siteUrl: 'https://me.github.io/blog/',
    now,
    ...extra,
  });
}

test('site address from repository, user site, CNAME and blog.json', () => {
  assert.deepEqual(resolveSiteAddress({ repository: 'Mara/blog' }), { siteUrl: 'https://mara.github.io/blog/', basePath: '/blog/' });
  assert.deepEqual(resolveSiteAddress({ repository: 'mara/mara.github.io' }), { siteUrl: 'https://mara.github.io/', basePath: '/' });
  assert.deepEqual(resolveSiteAddress({ repository: 'mara/blog', cname: 'mara.blog\n' }), { siteUrl: 'https://mara.blog/', basePath: '/' });
  assert.deepEqual(resolveSiteAddress({ configUrl: 'example.com/notes', repository: 'mara/blog' }), { siteUrl: 'https://example.com/notes/', basePath: '/notes/' });
});

test('posts: order, drafts, dates, slugs, neighbours', () => {
  const site = sample();
  assert.deepEqual(site.posts.map((p) => p.title), ['Second', 'First', 'Old one']);
  const [second, first, old] = site.posts;
  assert.equal(second.url, '/blog/posts/second/');
  assert.equal(second.date, 'December 5, 2026');
  assert.equal(second.date_iso, '2026-12-05');
  assert.equal(second.newer, false);
  assert.deepEqual(second.older, { title: 'First', url: '/blog/posts/first/' });
  assert.deepEqual(old.newer, { title: 'First', url: '/blog/posts/first/' });
  assert.equal(first.reading_time, 1);
});

test('relative image and post links are rewritten', () => {
  const second = sample().posts[0];
  assert.equal(second.cover, '/blog/images/a.jpg');
  assert.match(second.content, /href="\/blog\/posts\/first\/"/);
  assert.match(second.content, /<img src="\/blog\/images\/b.png" alt="x" loading="lazy">/);
});

test('tags are merged case-insensitively and get pages', () => {
  const site = sample();
  assert.deepEqual(site.tags, [
    { name: 'Ideas', url: '/blog/tags/ideas/', count: 2 },
    { name: 'café', url: '/blog/tags/cafe/', count: 1 },
  ]);
  const tagRoute = site.routes.find((r) => r.kind === 'tag' && r.url === '/blog/tags/ideas/');
  assert.equal(tagRoute.path, 'tags/ideas/index.html');
  assert.deepEqual(tagRoute.context.posts.map((p) => p.title), ['Second', 'First']);
});

test('every context sets every key, so nothing falls through', () => {
  for (const route of sample().routes) {
    for (const key of ['blog', 'search', 'title', 'url', 'date', 'cover', 'tags', 'content', 'newer', 'older', 'posts', 'years', 'tag', 'is_home']) {
      assert.ok(key in route.context, `${route.kind} ${route.url} is missing ${key}`);
    }
  }
});

test('nav comes from pages and marks the current page', () => {
  const about = sample().routes.find((r) => r.kind === 'page');
  assert.deepEqual(about.context.blog.nav, [{ label: 'About', url: '/blog/about/', current: true }]);
  const home = sample().routes.find((r) => r.kind === 'home');
  assert.equal(home.context.blog.nav[0].current, false);
});

test('links: platform detection and icons', () => {
  const [github, email, mastodon] = sample().routes[0].context.blog.links;
  assert.equal(github.platform, 'github');
  assert.equal(email.url, 'mailto:me@example.com');
  assert.equal(mastodon.platform, 'mastodon');
  assert.match(mastodon.icon, /^<svg class="icon icon-mastodon"/);
  assert.equal(describeLink({ label: 'Shop', url: 'https://shop.example' }).platform, 'website');
});

test('search off: no search box', () => {
  const site = sample({ config: { search: false } });
  assert.equal(site.routes[0].context.search, '');
});

test('render: shell, fallbacks and search script only where needed', () => {
  const site = sample();
  const theme = parseTheme(`${MINIMAL_THEME}<template id="layout">{{{search}}}{{{body}}}</template>`);
  const tagRoute = site.routes.find((r) => r.kind === 'tag');
  const html = renderPage(theme, tagRoute, site, { searchScriptUrl: '/blog/search.js' });
  assert.match(html, /^<!doctype html>\n<html lang="en">/);
  assert.match(html, /<body class="is-tag">/);
  assert.match(html, /<script src="\/blog\/search.js" defer><\/script>/);
  assert.match(html, /<title>#Ideas · Test blog<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/me.github.io\/blog\/tags\/ideas\/">/);
  // tag falls back to home; not-found has a built-in message
  assert.match(html, /<h1>Test blog<\/h1>/);
  const notFound = renderPage(theme, site.routes.find((r) => r.kind === 'not-found'), site, {});
  assert.match(notFound, /Page not found/);
  assert.match(notFound, /<meta name="robots" content="noindex">/);

  const noSearch = renderPage(parseTheme(MINIMAL_THEME), site.routes[0], site, { searchScriptUrl: '/blog/search.js' });
  assert.doesNotMatch(noSearch, /search\.js/);
});

test('front matter: quotes, lists, comments, booleans', () => {
  const { data, body } = parseFrontMatter('---\ntitle: "A: quoted # title"\ntags:\n  - one\n  - two\ndraft: false # comment\n---\nHello');
  assert.deepEqual(data, { title: 'A: quoted # title', tags: ['one', 'two'], draft: false });
  assert.equal(body, 'Hello');
});

test('front matter round trip', async () => {
  const { stringifyFrontMatter } = await import('../core/frontmatter.js');
  const data = { title: 'Notes: part 2 # draft', date: '2026-12-13', tags: ['one', 'two, three'], description: '', draft: true, order: 3 };
  const text = stringifyFrontMatter(data, '\n\nHello');
  assert.equal(text, '---\ntitle: "Notes: part 2 # draft"\ndate: 2026-12-13\ntags: [one, "two, three"]\ndraft: true\norder: 3\n---\n\nHello');
  const back = parseFrontMatter(text);
  assert.equal(back.data.title, 'Notes: part 2 # draft');
  assert.equal(back.data.draft, true);
  assert.equal(back.body, '\nHello');
});
