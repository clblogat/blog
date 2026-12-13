# Notes for coding agents

This repository is a personal blog published to GitHub Pages.

- `posts/*.md`: one Markdown file per post, with front matter (`title`, `date`, optional `tags`, `description`, `cover`, `cover_alt`, `draft`). The file name `2026-12-13-my-post.md` becomes `/posts/my-post/`.
- `pages/*.md`: standalone pages such as About. `about.md` becomes `/about/`.
- `images/`: pictures, referenced from Markdown as `images/name.jpg`.
- `blog.json`: title, description, intro, author, avatar, icon, language, search, nav, links.
- `theme.html`: **the only file that controls the design.** Change the look here and nowhere else.
- `.github/blog/`: the builder (Node). Normally no need to touch it. Build locally: `npm ci --prefix .github/blog && node .github/blog/build.mjs` → `_site/`.

## The theme contract

This is the comment at the top of `theme.html`:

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

Rules of thumb:
- Keep the structure of `theme.html`: header comment → optional `<link>` → `<style>` (Quick settings `:root` block first) → templates.
- Never write `<html>`, `<head>` or `<body>`; the builder adds them together with SEO tags, the feed and search.
- After changing the theme, run the build and check that it reports no theme problems.
