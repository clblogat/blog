# GitHub setup (once, by whoever runs Out Loud)

People who use Out Loud set up nothing. They click **Continue with GitHub**, allow Out Loud, name their blog and pick a look. The app then:
1. creates a public repository in their account
2. switches on GitHub Pages
3. commits the blog's files and the builder
4. follows the first publish

The only thing they need is a GitHub account, and they can create one on GitHub's login page along the way.

For that to work, **you** set up three things once. All of them are free.

| Piece | What it is | Where it runs |
|---|---|---|
| The app | Static files: `app/`, `core/`, `vendor/`, `themes/` | GitHub Pages of this repository (`.github/workflows/deploy-app.yml`) |
| An OAuth App | Registers "Out Loud" with GitHub, so people can allow it | Your GitHub account settings |
| The token exchange | `worker/token-exchange.js`, about 70 lines | Cloudflare Workers, free plan |

Why the token exchange exists: after someone allows Out Loud, GitHub sends back a one-time code. Turning that code into an access token needs the OAuth App's **client secret**, and GitHub's endpoint for it doesn't accept requests from browser pages. So this tiny function keeps the secret and makes that one request. It stores nothing and logs nothing, and it only answers the app's own address. Everything else, including every save, goes straight from the person's browser to `api.github.com`.

## 1. Host the app

1. Push this repository to GitHub, e.g. as `outloud`.
2. In the repository: **Settings → Pages → Source: GitHub Actions**.
3. The workflow `deploy-app.yml` runs on every push to `main`. It runs the tests and publishes the app.
4. Note the app's address, e.g. `https://YOUR-NAME.github.io/outloud/app/`. That is the **app URL** below.

## 2. Register the OAuth App

1. Go to **github.com → Settings → Developer settings → OAuth Apps → New OAuth App** (<https://github.com/settings/applications/new>).
2. Fill in:
   - Application name: `Out Loud` (people see this when they allow it)
   - Homepage URL: the app URL
   - Authorization callback URL: **the app URL, exactly** (e.g. `https://YOUR-NAME.github.io/outloud/app/`)
   - Leave "Enable Device Flow" unchecked.
3. Copy the **Client ID**. Click **Generate a new client secret** and copy it too. It's shown only once; keep it out of this repository.

## 3. Deploy the token exchange

You need a free Cloudflare account.

1. In `worker/wrangler.toml`, set:
   - `GITHUB_CLIENT_ID`: the Client ID
   - `ALLOWED_ORIGINS`: the app's origin, without a path, e.g. `https://YOUR-NAME.github.io`
2. Deploy it, run from the `worker/` folder:
   ```bash
   npx wrangler login
   ```
   ```bash
   npx wrangler deploy
   ```
   ```bash
   npx wrangler secret put GITHUB_CLIENT_SECRET
   ```
   The last command asks for the client secret; paste it there.
3. Note the worker's address, e.g. `https://outloud-login.YOUR-ACCOUNT.workers.dev`. The **token URL** is that address plus `/token`.

## 4. Connect the app

In `app/config.js`, set `clientId` (the Client ID) and `tokenUrl` (the token URL), then push. **Continue with GitHub** is now switched on. Until both are set, only the demo works.

## 5. Check it once with a real account

Use a spare GitHub account if you have one. Sign in, create a blog, write a post, change the design, set and remove an own domain.

**What the first real run settles.** Everything has been tested against the local fake GitHub (below), not yet against github.com. Two things depend on how GitHub behaves today:
- **Pages permission.** GitHub's docs say switching on Pages needs the broad `repo` permission. The app first tries with the narrower `public_repo`. If GitHub refuses, the app explains this, sends the person to GitHub once more for the extra permission, and setup continues where it stopped. If `repo` always turns out to be needed, add it to `scopes` in `app/config.js` to skip that extra step.
- **Workflow permission.** Committing `.github/workflows/build.yml` needs `workflow`, which is requested at sign-in.

## What people allow, and where their login lives

| Permission (scope) | Why |
|---|---|
| `public_repo` | Create the blog's repository and save files to it |
| `workflow` | Add (and later update) the GitHub Action that publishes the blog |
| `repo` (only if GitHub insists) | Switch on GitHub Pages and set an own domain |

- **Where the token lives.** It stays in the person's browser (`localStorage`). Out Loud has no server that sees it, and the token exchange forwards it once without keeping it.
- **Sign-out.** Signing out in the app forgets the token. To take back access completely, people go to **GitHub → Settings → Applications**; the app links there under **Your files**.
- **Previews can't reach the token.** They run in a sandboxed frame with its own origin, so a design's JavaScript can't read it.

## Costs and limits (all free)

- **GitHub Pages and Actions:** free for public repositories. That's why blogs are public, and the app says so.
- **GitHub API:** 5,000 requests per hour per person, far more than writing a blog needs. Unchanged files are cached in the browser by their Git hash.
- **Cloudflare Workers:** free plan, 100,000 requests a day. Only sign-ins use it.

## Trying it locally without any account

```bash
npm run dev:github
```

Then open <http://localhost:4400/app/>. This starts `scripts/fake-github.mjs`, a fake GitHub with:
- a login page, and the code-to-token step through the real `worker/token-exchange.js`
- repositories and Git commits
- GitHub Pages
- Actions runs that execute the blog's own committed builder and serve the result at `/pages/<owner>/<repo>/`

It keeps everything in memory. To try the "one more permission" step, start it with `FAKE_PAGES_NEEDS_REPO=1`.

`test/github.test.js` runs the same fake for the automated tests.
