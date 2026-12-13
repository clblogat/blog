# Out Loud

Easy personal blogs on GitHub Pages: Markdown posts plus **one** `theme.html` that controls all appearance, designed so any chat AI can restyle it on the first try. No servers, no costs, and the blog keeps working if this project disappears.

This repository holds the theme system, the web app with its GitHub integration, and a demo mode. People who use Out Loud set up nothing: they sign in with GitHub, and the app creates and publishes the blog in their account. Running Out Loud needs a one-time setup by you, described in [`docs/GITHUB_SETUP.md`](docs/GITHUB_SETUP.md); until then only the demo works.

## What's here

| Folder | What it is |
|---|---|
| [`docs/THEME_SPEC.md`](docs/THEME_SPEC.md) | The theme contract. Source of truth for the header comment in every theme, the AI prompt and `AGENTS.md`. |
| [`core/`](core) | Shared code that runs in the browser and in Node: theme parsing and validation, the data model, rendering, search, icons, the AI prompt. |
| [`themes/`](themes) | Starter themes: **Paper** (essays, the default), **Notebook** (notes stream), **Magazine** (visual, dark). |
| [`starter/`](starter) | Becomes the user's blog repo (a GitHub template repository): sample posts, `blog.json`, `theme.html`, the GitHub Action and the builder. |
| [`app/`](app) | The web app: sign-in, setup, posts and pages with a live preview, design, settings, "Your files". `app/github/` talks to GitHub; `app/repo.js` is the demo storage; `site.html` is the demo's reader view. |
| [`worker/`](worker) | The token exchange for the GitHub login (the only server-side piece; Cloudflare Workers, free). |
| [`preview/`](preview) | Theme playground: try a theme on sample posts, see problems in plain language, change Quick settings, copy the prompt for your AI. |
| [`scripts/`](scripts) | `sync.mjs` keeps generated files in step; `serve.mjs` is a tiny local web server; `fake-github.mjs` is a local fake GitHub for trying and testing the integration. |
| [`vendor/`](vendor) | Browser copies of `marked` and `mustache`, made by `sync`. |
| [`test/`](test) | `node --test` suites for validation and the data model. |

## Try it

```bash
npm install
npm run sync      # after changing docs/, core/ or themes/
npm test
npm run preview      # then open http://localhost:4321/app/ (demo) or /preview/ (theme playground)
npm run dev:github   # the app against a local fake GitHub: http://localhost:4400/app/
```

Build the sample blog with any theme:

```bash
node starter/.github/blog/build.mjs --theme themes/notebook.html --out .out/site
node scripts/serve.mjs .out/site 4322
```

## How the pieces fit

1. The person writes Markdown in `posts/`. The GitHub Action runs `.github/blog/build.mjs` on every push.
2. The builder validates `theme.html`. If it has an error, the builder uses the newest version from git history that passes, or else the built-in default (Paper). Publishing never fails because of a theme.
3. The builder renders every page with the theme's templates and writes everything a broken theme could ruin itself: `<head>` with SEO and link previews, `feed.xml`, `sitemap.xml`, `search.json`, `404.html`.
4. To change the design, the person copies the prompt (playground or app) into their own chat AI, pastes the answer back, checks the preview and applies it.

## The app

Everything runs in the browser; there is no Out Loud server and no database. The only server-side piece is the tiny token exchange for the login.

- **Where the blog lives:** in the person's own public GitHub repository, created by the app from `starter/` (personalised, plus the builder). `app/github/repo.js` (`GitHubRepo`) reads and writes it through the GitHub API; `app/repo.js` (`DemoRepo`) has the same interface and keeps a demo blog in `localStorage`.
- **Login:** GitHub's OAuth web flow with PKCE and a state check (`app/github/auth.js`). The code-for-token step goes through `worker/token-exchange.js`, because it needs the client secret. The token stays in the browser.
- **Previews are never stored.** Every preview is rendered on the spot from the files with the same `core/` code the GitHub Action uses, shown in a sandboxed frame, and thrown away.
- **Saving = one commit.** Publish, Save design and Save settings each make one commit with all changed files, through Git's data API (blobs → tree → commit → move the branch). If the blog changed on another device in between, the save is applied on top of that version. The commit starts the blog's Action; the app follows the run and shows "Publishing…", "Live" or "Publishing failed" with GitHub's report.
- **Finding the blog again:** every blog carries the repository topic `outloud-blog`, so signing in on any device lists it.
- **What belongs to whom:** `posts/`, `pages/`, `images/`, `theme.html`, `blog.json`, `CNAME`, `README.md` and `AGENTS.md` are the person's. `.github/workflows/build.yml` and `.github/blog/` (the builder) are maintained by Out Loud. The built site is not in the repository at all.

Setup for running it for real: [`docs/GITHUB_SETUP.md`](docs/GITHUB_SETUP.md).
