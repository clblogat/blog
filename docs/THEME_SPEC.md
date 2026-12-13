# Theme spec (`theme.html`)

This document is the source of truth for the theme contract. The header comment at the top of every theme, the copy-prompt for chat AIs and the starter repo's `AGENTS.md` are generated from it (`npm run sync`).

**The idea in one sentence:** the builder owns the frame (the `<html>` and `<head>` tags, SEO, feeds, search, URLs), and the theme owns the look (CSS plus what goes inside `<body>`). A broken theme can never lose posts or break publishing.

---

## 1. File anatomy

A theme is one HTML file with a fixed order:

```html
<!-- THEME FILE … (header comment, see §9) -->

<link rel="stylesheet" href="https://fonts.bunny.net/css?family=inter:400,700">  <!-- optional -->

<style>
  :root {                       /* Quick settings (§5) */
    --background: #fdfcf8;      /* Background */
    --accent: #b5532c;          /* Links and highlights */
  }
  /* … all other CSS … */
</style>

<template id="layout">…{{{body}}}…</template>
<template id="home">…</template>
<template id="post">…{{{content}}}…</template>
<template id="page">…</template>
<template id="tag">…</template>
<template id="not-found">…</template>
```

- **Everything outside `<template>` goes into `<head>`**: `<style>`, `<link>`, `<script>`, `<meta name="theme-color">`. Top-level comments are removed from the output.
- Templates are [Mustache](https://mustache.github.io/mustache.5.html). Four forms are all you need:

| Write | Meaning |
|---|---|
| `{{name}}` | insert text (HTML-escaped) |
| `{{{name}}}` | insert HTML, only for `content`, `body`, `intro`, `icon`, `search` |
| `{{#list}} … {{/list}}` | repeat for each item in a list, or show only if `name` is set |
| `{{^name}} … {{/name}}` | show only if `name` is empty or missing |

## 2. Templates

| id | Required | Used for | If missing |
|---|---|---|---|
| `layout` | no | the frame around every page (header, menu, footer); must contain `{{{body}}}` | each page is shown without a frame |
| `home` | **yes** | the front page `/` | – |
| `post` | **yes** | each post, `/posts/<slug>/`; must contain `{{{content}}}` | – |
| `page` | no | standalone pages from `pages/*.md` (About, Now, Projects) | `post` |
| `tag` | no | `/tags/<tag>/`: all posts with one tag | `home` (with `tag` set) |
| `not-found` | no | `404.html` | a built-in one-line message inside `layout` |

The builder also puts a class on `<body>` (`is-home`, `is-post`, `is-page`, `is-tag` or `is-not-found`), so CSS can tell pages apart.

## 3. Variables (the complete list)

### Everywhere

| Name | Example | Notes |
|---|---|---|
| `blog.title` | `Mara's Notebook` | |
| `blog.description` | `Thinking out loud about cities and bikes.` | one sentence, also used for SEO |
| `blog.author` | `Mara Lindqvist` | |
| `blog.avatar` | `/images/avatar.svg` | photo URL, may be empty |
| `blog.url` | `/` | link to the home page |
| `blog.feed_url` | `/feed.xml` | RSS feed |
| `blog.year` | `2026` | current year, for the footer |
| `{{{blog.intro}}}` | `<p>Hi, I'm Mara…</p>` | short intro written by the author, as HTML; may be empty |
| `{{{search}}}` | | ready-made search box (§6); empty if search is switched off |
| `blog.nav` | list | menu: `label`, `url`, `current` (true on that page) |
| `blog.links` | list | social links: `label`, `url`, `platform` (`github`, `mastodon`, `email`, …), `{{{icon}}}` (inline SVG with `class="icon"`) |
| `blog.tags` | list | every tag: `name`, `url`, `count` |
| `is_home` `is_post` `is_page` `is_tag` `is_not_found` | `true` | true on that kind of page |

### A post

The same fields everywhere: inside `{{#posts}} … {{/posts}}`, and directly in the `post` template.

| Name | Example | Notes |
|---|---|---|
| `title` | `Why I bike in winter` | |
| `url` | `/posts/why-i-bike-in-winter/` | |
| `date` | `December 13, 2026` | formatted in the blog's language (German: `13. Dezember 2026`) |
| `date_iso` | `2026-12-13` | for `<time datetime="{{date_iso}}">` |
| `excerpt` | `The first snow is…` | plain text, about 160 characters |
| `reading_time` | `4` | minutes |
| `cover` | `/images/snow.jpg` | image URL, may be empty |
| `cover_alt` | `A bike in the snow` | |
| `tags` | list | `name`, `url`, `count` |
| `{{{content}}}` | | the post as HTML (§4) |
| `newer` / `older` | `{title, url}` | neighbouring posts, **post page only**; empty at the ends |

### Home and tag pages

| Name | Notes |
|---|---|
| `posts` | list of posts, newest first (tag pages: only that tag) |
| `years` | list of `year` + `posts`, for archive-style lists |
| `tag` | tag pages only: `name`, `url`, `count` |

### A page (About, Now, …)

`title`, `url`, `cover`, `cover_alt`, `{{{content}}}`.

### Layout

`{{{body}}}` is the rendered page. Every value of that page also works in the layout, so a header can show `{{title}}` on post pages.

## 4. Content HTML

`{{{content}}}` is plain semantic HTML made from Markdown:

`h2 h3 h4 p a strong em del ul ol li blockquote img pre code table thead tbody tr th td hr`

Code blocks are `<pre><code class="language-js">`. Images get `loading="lazy"`. Wrap the content in one element (convention: `<div class="content">`) and style those tags inside it. The starter post *Formatting test* uses every element, so a preview always shows all of them.

## 5. Quick settings

The first `:root { }` block inside `<style>` holds the design tokens. Every variable followed by a `/* Label */` comment shows up as a control in the blog app:

- a hex color (`#b5532c`) becomes a color picker
- a variable whose name starts with `--font` becomes a font list
- anything else becomes a text field

Changing a control only rewrites that one value. Dark mode overrides the same variables in `@media (prefers-color-scheme: dark) { :root { … } }`. If the block is missing, the app simply shows no controls.

**Fonts:** use system font stacks, or [Bunny Fonts](https://fonts.bunny.net), a privacy-friendly drop-in for Google Fonts (Google Fonts has GDPR problems in the EU).

## 6. Search

The theme never writes search code. It places `{{{search}}}` (usually in `layout`), and the builder fills in this component:

```html
<form class="search" role="search">
  <input class="search-input" type="search" placeholder="Search…" aria-label="Search this blog">
  <ol class="search-results" aria-live="polite">
    <!-- filled while typing: -->
    <li class="search-result"><a href="…">Post title</a> <time>December 13, 2026</time></li>
    <li class="search-empty">No posts found</li>
  </ol>
</form>
```

- The builder writes `search.json` (title, URL, date, tags, excerpt and plain text of every post). The script loads it the first time someone focuses the box.
- Matching: every typed word must appear (ignoring case and accents) in the title, tags or text. Title matches rank first. At most 10 results.
- Keyboard: `/` focuses the box, Escape clears it, the arrow keys move through the results.
- Style `.search`, `.search-input`, `.search-results`, `.search-result`, `.search-empty`. An empty result list is hidden automatically.
- The blog owner can switch search off (`"search": false` in `blog.json`). Then `{{{search}}}` is empty and no index is built.

## 7. What the builder does (the theme doesn't have to)

- The document shell: doctype, `<html lang>`, charset, viewport, `<title>`, meta description, canonical URL, Open Graph and Twitter cards (with the cover image), the RSS link and the favicon.
- A tiny safety style sheet (the theme's CSS can override it): images never overflow, the scrollbar space is always reserved so pages don't shift sideways between short and long pages, and moving between pages crossfades instead of flashing (unless the reader prefers reduced motion).
- `width` and `height` on every `<img>` from `images/`, read from the files themselves, so the space is reserved before a picture loads and the text doesn't jump.
- A `color-scheme` hint when the theme has a dark mode (or is dark), so a dark page never flashes white while loading.
- `feed.xml`, `sitemap.xml`, `robots.txt`, `404.html`, `search.json`, `CNAME`.
- Complete URLs, including the base path of GitHub project sites (`/my-blog/…`). Relative image and link paths in Markdown are rewritten, and links to other posts' `.md` files become links to those posts.
- If `theme.html` has an error, the builder uses the newest earlier version from git history that passes, or else the built-in default theme. Publishing never fails because of a theme.

## 8. Validation

The blog app and the builder share one validator. Every message has a sentence for the person and an exact fix that can be pasted into an AI.

**Errors** (the theme is not used):
- no `home` or no `post` template
- the `post` template doesn't contain `{{{content}}}`
- `{{content}}` or `{{body}}` with two braces (posts would show HTML code instead of text)
- `layout` without `{{{body}}}`
- a Mustache syntax error, e.g. a `{{#posts}}` that is never closed

**Warnings** (the theme is used):
- a variable that doesn't exist, with the closest real name (`{{post_title}}` → `{{title}}`)
- `{{icon}}`, `{{intro}}` or `{{search}}` with two braces
- search is on but the theme has no `{{{search}}}`
- an unknown template id
- `<html>`, `<head>` or `<body>` tags (they are ignored)
- no Quick settings block
- an external `<script src>` (it will run on the blog)
- a file larger than 200 KB

The validator is forgiving: it removes a surrounding Markdown code fence (```` ```html ````) that comes along when the file is copied out of a chat.

## 9. The header comment

Every theme starts with this comment. It is the whole contract in 60 lines, so any AI or coding agent that opens the file knows the rules without reading anything else. `npm run sync` writes it into every theme.

<!-- BEGIN THEME HEADER -->
```text
THEME FILE: this one file controls how the whole blog looks.
Posts and settings live in other files, so nothing here can lose them.

HOW IT WORKS
  Everything outside the <template> tags (<link>, <style>, <script>) goes
  into the <head> of every page. The blog builder writes <html>, <head>,
  page titles, link previews, the RSS feed and the search engine itself.
  Templates only describe what goes inside <body>, in Mustache:
    {{name}}               insert text
    {{{name}}}             insert HTML (only content, body, intro, icon, search)
    {{#list}} ... {{/list}}  repeat for each item, or show only if set
    {{^name}} ... {{/name}}  show only if empty or missing

TEMPLATES (keep this order)
  layout     optional  frame around every page; must contain {{{body}}}
  home       REQUIRED  the front page
  post       REQUIRED  one blog post; must contain {{{content}}}
  page       optional  pages like About (if missing, post is used)
  tag        optional  all posts with one tag (if missing, home is used)
  not-found  optional  the "page not found" page
  <body> gets class is-home, is-post, is-page, is-tag or is-not-found.

AVAILABLE EVERYWHERE
  blog.title  blog.description  blog.author  blog.year (current year)
  blog.url (home page)  blog.feed_url (RSS)  blog.avatar (photo, may be empty)
  {{{blog.intro}}}  short intro by the author, as HTML (may be empty)
  {{{search}}}      ready-made search box (empty if switched off); style
                    .search .search-input .search-results .search-result .search-empty
  blog.nav    list of: label url current      (current = true on that page)
  blog.links  list of: label url platform {{{icon}}}   (icon = SVG, class "icon")
  blog.tags   list of: name url count
  is_home  is_post  is_page  is_tag  is_not_found   (true on that kind of page)

A POST (inside {{#posts}}...{{/posts}}, and directly in the post template)
  title  url  date ("December 13, 2026")  date_iso ("2026-12-13")
  excerpt (plain text)  reading_time (minutes)  cover (image URL, may be empty)
  cover_alt  {{{content}}}  tags (list of: name url count)
  newer, older (post page only: title url of the neighbouring posts, may be empty)

HOME AND TAG PAGES
  posts   list of posts, newest first
  years   list of: year posts     (for archive-style lists)
  tag     tag pages only: name url count

A PAGE (About etc.)   title  url  cover  cover_alt  {{{content}}}
LAYOUT                {{{body}}} = the page; all values of that page work too

STYLING THE POST TEXT
  {{{content}}} is plain HTML from Markdown: h2 h3 h4 p a strong em ul ol li
  blockquote img pre code table th td hr. Wrap it in <div class="content">
  and style those tags inside .content.

QUICK SETTINGS
  The first :root { } block in <style> holds the theme's colors and fonts.
  Each variable with a /* Label */ comment becomes a control in the blog app.

RULES
  - Keep this comment, the Quick settings block, {{{content}}} and {{{body}}}.
  - URLs are ready to use: write href="{{url}}", never build URLs yourself.
  - No <html>, <head> or <body> tags: the builder adds them.
  - Fonts: system fonts, or fonts.bunny.net (privacy-friendly).
  - Must work on phones. Dark mode: @media (prefers-color-scheme: dark).
```
<!-- END THEME HEADER -->

## 10. The smallest valid theme

```html
<style>body { font: 18px/1.6 Georgia, serif; max-width: 36rem; margin: 3rem auto; padding: 0 1rem; }</style>
<template id="home">
  <h1>{{blog.title}}</h1>
  {{#posts}}<p><a href="{{url}}">{{title}}</a> · {{date}}</p>{{/posts}}
</template>
<template id="post">
  <a href="{{blog.url}}">← {{blog.title}}</a>
  <h1>{{title}}</h1>
  {{{content}}}
</template>
```

## 11. Shared class names (a convention, not a rule)

The starter themes use the same class names wherever their structure matches, so an AI restyling one of them mostly edits CSS:

`site-header` `site-title` `site-nav` `site-main` `site-footer` `intro` `avatar` `links` `icon` `post-list` `post-item` `post-card` `post` `post-header` `post-meta` `post-cover` `content` `post-tags` `post-nav` `tag-header` `not-found` `search…`

## 12. Mustache pitfalls the builder already avoids

- **Falling through:** inside `{{#posts}}`, a name a post doesn't have would be looked up on the page around it. The builder always sets every field (empty string, empty list or `false`), so this never happens.
- **No logic:** there is no `if date > …`, no counting, no formatting. Everything a theme could want is precomputed.

## 13. The user's repo

```
posts/2026-12-13-why-i-bike-in-winter.md   → /posts/why-i-bike-in-winter/
pages/about.md                             → /about/
images/…                                   copied as-is
theme.html
blog.json
.github/workflows/build.yml                runs the builder on every push
.github/blog/                              the builder (plain Node, owned by the user)
```

Front matter (only `title` is needed; `date` also comes from the file name):

```yaml
---
title: Why I bike in winter
date: 2026-12-13
tags: [bikes, winter]
description: Optional custom excerpt.
cover: images/snow.jpg
cover_alt: A bike in the snow
draft: true          # not published
---
```

`blog.json`:

```json
{
  "title": "Mara's Notebook",
  "description": "Thinking out loud about cities and bikes.",
  "intro": "Hi, I'm **Mara**. I write about the city I live in.",
  "author": "Mara Lindqvist",
  "avatar": "images/avatar.svg",
  "icon": "🚲",
  "language": "en",
  "search": true,
  "nav": [{ "label": "About", "url": "/about/" }],
  "links": ["https://mastodon.social/@mara", "https://github.com/mara", "mailto:mara@example.com"]
}
```

`links` can be plain URLs: the builder recognizes the platform and picks the icon. An item can also be `{ "label": "My shop", "url": "https://…" }`. Optional: `"url"` sets the site address by hand (normally it comes from the repository name or the `CNAME` file).
