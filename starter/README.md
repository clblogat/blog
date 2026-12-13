# My blog

This repository is your blog. Every change you save here is published automatically to GitHub Pages within a minute or two.

## Writing

- **A new post:** add a file to `posts/`, named like `2026-12-13-my-first-post.md`. Start it with:

  ```
  ---
  title: My first post
  tags: [thoughts]
  ---
  ```

  Then write below it in Markdown. Add `draft: true` to keep a post unpublished.
- **Pictures:** put them in `images/` and use `![What the picture shows](images/photo.jpg)`.
- **Pages** like About: files in `pages/`. They appear in the menu automatically.
- **Settings** (title, intro, your links, search on or off): `blog.json`.

## Design

The whole look of the blog is in **one file: `theme.html`**. You can:

- change the colors and fonts at the top of the file (the `:root { … }` block), or
- ask any chat AI (ChatGPT, Claude, Gemini…) to design a new one: give it `theme.html` and describe what you want. The comment at the top of the file explains everything the AI needs to know.

If a new theme has a mistake, your blog keeps the last working design, and the problem is explained under **Actions** → the latest run.

## First-time setup

In **Settings → Pages**, set **Source** to **GitHub Actions**. That's all.

Your blog is plain files that belong to you. It keeps working without any other service.
