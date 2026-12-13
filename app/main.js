// Out Loud app: the start page, signing in, the setup, and the frame around every screen.
//
// Everything runs in the browser. The blog's files live in a repository: the person's own
// GitHub repository (app/github/repo.js), or, in demo mode, this browser (app/repo.js).
// Previews are rendered on the spot from those files with the same code the GitHub Action
// uses, and never stored anywhere.

import { config } from './config.js';
import { DemoRepo } from './repo.js';
import { createApi } from './github/api.js';
import { savedSession, signIn, finishSignIn, signOut } from './github/auth.js';
import { GitHubRepo, createBlog, findBlogs, nameAvailable } from './github/repo.js';
import { buildFromRepo, renderRoute } from './render.js';
import { thumbnail } from './frame.js';
import { esc, icon, confirmDialog, timeAgo, toast } from './ui.js';
import { listScreen, editorScreen } from './screens/writing.js';
import { designScreen } from './screens/design.js';
import { settingsScreen } from './screens/settings.js';
import { filesScreen } from './screens/files.js';

const THEMES = [
  { id: 'paper', name: 'Paper', about: 'Calm and bookish. For essays and longer reads.' },
  { id: 'notebook', name: 'Notebook', about: 'Grid paper and a sidebar. For short notes and links.' },
  { id: 'magazine', name: 'Magazine', about: 'Dark and bold, with big pictures. For visual posts.' },
];
const CURRENT_KEY = 'outloud-current'; // which blog this browser opens: { kind: 'demo' } or { kind: 'github', owner, name }

/** Shared by all screens. */
export const app = {
  repo: null,
  session: null, // the GitHub login: { token, scopes, login, name, avatar }
  api: null, // GitHub API client with the person's token
  githubReady: Boolean(config.github.clientId && config.github.tokenUrl),
  starter: await (await fetch('./starter-files.json')).json(),
  themes: Object.fromEntries(await Promise.all(THEMES.map(async (t) => [t.id, await (await fetch(`../themes/${t.id}.html`)).text()]))),
  defaultTheme: await (await fetch('../core/default-theme.html')).text(),
  THEMES,
  /** Set by a screen while it has unsaved changes: () => boolean. */
  guard: null,
};

const root = document.getElementById('app');
let cleanup = null;
let notice = ''; // a message for the start page (e.g. a failed login)

const apiFor = (token) => createApi({ baseUrl: config.github.apiUrl, token });

// ---- Starting up ----------------------------------------------------------------------------

async function boot() {
  let then = null;
  try {
    const result = await finishSignIn(config.github, apiFor);
    then = result?.then ?? null;
  } catch (error) {
    notice = error.message;
  }
  useSession(savedSession());

  const current = readCurrent();
  if (current?.kind === 'github' && app.session) {
    try {
      await openGitHubBlog(current.owner, current.name);
    } catch (error) {
      if (error.status === 401) {
        signOut();
        useSession(null);
      }
      localStorage.removeItem(CURRENT_KEY);
      notice = error.status === 404
        ? `The blog ${current.owner}/${current.name} wasn't found on GitHub anymore.`
        : error.message;
    }
  } else if (current?.kind !== 'github') {
    app.repo = DemoRepo.load();
  }

  // Continue with what the person was doing before going to GitHub.
  if (then?.type === 'start' && app.session && app.repo?.kind !== 'github') {
    history.replaceState(null, '', `${location.pathname}#/start`);
    lastHash = location.hash;
  }
  if (then?.type === 'setup' && app.session) return creating(then.setup);
  if (then?.type === 'domain' && app.repo?.kind === 'github') {
    try {
      await app.repo.setDomain(then.domain);
      toast('Your own domain is set.');
    } catch (error) {
      showError(error);
    }
  }
  route();
}

function useSession(session) {
  app.session = session;
  app.api = session ? apiFor(session.token) : null;
}

function readCurrent() {
  try {
    return JSON.parse(localStorage.getItem(CURRENT_KEY) || 'null');
  } catch {
    return null;
  }
}

function setRepo(repo, current) {
  if (app.repo && app.repo !== repo) app.repo.close?.();
  app.repo = repo;
  if (current) localStorage.setItem(CURRENT_KEY, JSON.stringify(current));
  else localStorage.removeItem(CURRENT_KEY);
}

async function openGitHubBlog(owner, name) {
  loading('Opening your blog…', 'Reading your posts from GitHub.');
  const repo = await GitHubRepo.open(app.api, owner, name, { pollMs: config.pollMs });
  setRepo(repo, { kind: 'github', owner, name });
}

function loading(title, text = '') {
  root.innerHTML = `<div class="page"><div class="creating"><h1>${esc(title)}</h1><p class="hint">${esc(text)}</p></div></div>`;
}

// ---- Routing ----------------------------------------------------------------------------

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  cleanup?.();
  cleanup = null;
  app.guard = null;

  if (!parts.length) return welcome();
  if (parts[0] === 'try') return setup({ demo: true });
  if (parts[0] === 'new') return app.session ? setup({ demo: false }) : go('#/');
  if (parts[0] === 'start') return app.session ? chooseBlog() : go('#/');
  if (!app.repo) return go('#/');

  const [section, ...rest] = parts;
  const screens = {
    posts: (el) => listScreen(el, 'post'),
    pages: (el) => listScreen(el, 'page'),
    write: (el) => editorScreen(el, { kind: rest[0] === 'page' ? 'page' : 'post' }),
    edit: (el) => editorScreen(el, { path: rest.join('/') }),
    design: designScreen,
    settings: settingsScreen,
    files: filesScreen,
  };
  const screen = screens[section];
  if (!screen) return go('#/posts');
  const nav = { posts: 'posts', pages: 'pages', write: rest[0] === 'page' ? 'pages' : 'posts', edit: rest[0] === 'pages' ? 'pages' : 'posts' }[section] || section;
  const main = shell(nav);
  main.className = ['write', 'edit', 'design'].includes(section) ? 'main flush' : 'main';
  main.replaceChildren();
  cleanup = screen(main) || null;
}

export function go(hash) {
  if (location.hash === hash || (hash === '#/' && !location.hash)) route();
  else location.hash = hash;
}

// Unsaved changes: ask before leaving the screen.
let lastHash = location.hash;
let reverting = false;
document.addEventListener('click', async (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || !app.guard?.() || event.defaultPrevented) return;
  event.preventDefault();
  if (await confirmDialog('You have changes that are not saved yet. Leave without saving?', { confirm: 'Leave', cancel: 'Stay', danger: true })) {
    app.guard = null;
    go(link.getAttribute('href'));
  }
}, true);
window.addEventListener('hashchange', () => {
  if (reverting) { reverting = false; return; }
  if (app.guard?.() && !window.confirm('You have changes that are not saved yet. Leave without saving?')) {
    reverting = true;
    location.hash = lastHash;
    return;
  }
  lastHash = location.hash;
  route();
});
window.addEventListener('beforeunload', (event) => {
  if (app.guard?.()) event.preventDefault();
});

// ---- Helpers for the screens ----------------------------------------------------------------

/** Where "View your blog" goes: the real address on GitHub, or the demo's reader view. */
export function blogLink(repo) {
  return repo.kind === 'github' ? repo.siteUrl : './site.html';
}

/**
 * Shows an error. If GitHub refused because a permission is missing, offers to ask for it
 * (the person goes to GitHub and comes right back; `then` says what to continue with).
 */
export async function showError(error, { then = null } = {}) {
  if (error?.name === 'NeedsPermission') {
    const ok = await confirmDialog(`${error.message} You'll go to GitHub to allow it and come right back.`, { confirm: 'Continue to GitHub' });
    if (ok) signIn(config.github, { scopes: [...new Set([...config.github.scopes, ...(app.session?.scopes || []), error.scope])], then });
    return;
  }
  if (error?.status === 401) {
    const ok = await confirmDialog('Your GitHub login has expired. Sign in again? (Anything not saved yet on this page will be lost.)', { confirm: 'Sign in again' });
    if (ok) signIn(config.github);
    return;
  }
  toast(error?.message || 'Something went wrong. Please try again.');
}

export function signOutAndGoHome() {
  signOut();
  useSession(null);
  setRepo(DemoRepo.load(), null);
  if (!app.repo) localStorage.removeItem(CURRENT_KEY);
  toast('You are signed out. Your blog stays online.');
  go('#/');
}

/** Called after the repository was replaced (demo reset). */
export function repoReplaced(repo) {
  setRepo(repo, repo ? { kind: repo.kind } : null);
}

// ---- The frame around the screens ---------------------------------------------------------

let unsubscribe = null;
let shellRepo = null;

function shell(current) {
  let main = root.querySelector('.shell .main');
  if (!main || shellRepo !== app.repo) {
    shellRepo = app.repo;
    const repo = app.repo;
    const foot = repo.kind === 'github'
      ? `<div class="sidebar-foot account">
           ${app.session?.avatar ? `<img src="${esc(app.session.avatar)}" alt="">` : ''}
           <div><strong>@${esc(app.session?.login || repo.owner)}</strong>
           <a href="${esc(repo.htmlUrl)}" target="_blank" rel="noopener">Files on GitHub</a> · <a href="#/start">Switch blog</a></div>
         </div>`
      : '<div class="sidebar-foot"><strong>Demo mode</strong>Your blog is kept in this browser. Nothing is uploaded.</div>';
    root.innerHTML = `
      <div class="shell">
        <header class="topbar">
          <a class="logo" href="#/"><span class="logo-mark">💭</span>Out Loud</a>
          <span class="blog-name"></span>
          <span class="spacer"></span>
          <span class="status" aria-live="polite"><span class="light"></span><span class="status-text"></span></span>
          <a class="button primary small" id="view-blog" target="_blank" rel="noopener">${icon('external', 15)} View your blog</a>
        </header>
        <nav class="sidebar" aria-label="Sections">
          <a href="#/posts" data-nav="posts" title="Posts">${icon('posts')} Posts <span class="count" data-count="posts"></span></a>
          <a href="#/pages" data-nav="pages" title="Pages">${icon('pages')} Pages <span class="count" data-count="pages"></span></a>
          <a href="#/design" data-nav="design" title="Design">${icon('design')} Design</a>
          <a href="#/settings" data-nav="settings" title="Settings">${icon('settings')} Settings</a>
          <a href="#/files" data-nav="files" title="Your files">${icon('files')} Your files</a>
          ${foot}
        </nav>
        <main class="main"></main>
      </div>`;
    main = root.querySelector('.main');
    unsubscribe?.();
    unsubscribe = repo.onChange(updateShell);
    clearInterval(shell.timer);
    shell.timer = setInterval(updateShell, 30000);
  }
  for (const link of root.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  updateShell();
  return main;
}

function updateShell() {
  const repo = app.repo;
  if (!repo || !root.querySelector('.shell')) return;
  let title = 'Your blog';
  try { title = JSON.parse(repo.read('blog.json')).title || title; } catch { /* keep default */ }
  root.querySelector('.blog-name').textContent = title;
  root.querySelector('#view-blog').href = blogLink(repo);
  root.querySelector('[data-count=posts]').textContent = repo.list('posts').filter((p) => p.endsWith('.md')).length;
  root.querySelector('[data-count=pages]').textContent = repo.list('pages').filter((p) => p.endsWith('.md')).length;
  const status = root.querySelector('.status');
  status.classList.toggle('publishing', repo.status === 'publishing');
  status.classList.toggle('failed', repo.status === 'failed');
  const text = status.querySelector('.status-text');
  if (repo.status === 'failed') {
    text.innerHTML = `Publishing failed · <a href="${esc(repo.runUrl || '#')}" target="_blank" rel="noopener">see why</a>`;
    status.title = 'Your files are saved, but GitHub couldn’t publish them. The link shows GitHub’s report.';
  } else if (repo.status === 'publishing') {
    text.textContent = 'Publishing your changes…';
    status.title = 'GitHub is building your blog. This takes about a minute.';
  } else {
    text.textContent = repo.publishedAt ? `Live · updated ${timeAgo(repo.publishedAt)}` : 'Live';
    status.title = `Your blog is online at ${repo.siteUrl}`;
  }
}

// ---- Start page ---------------------------------------------------------------------------

function welcome() {
  const repo = app.repo;
  let title = '';
  try { title = repo && JSON.parse(repo.read('blog.json')).title; } catch { /* ignore */ }
  const session = app.session;

  const onGitHub = repo?.kind === 'github';
  const demoButton = (primary) => (repo && !onGitHub
    ? `<a class="button ${primary ? 'primary' : ''} big" href="#/posts">Open the demo “${esc(title || 'blog')}”</a>`
    : `<a class="button ${primary ? 'primary' : ''} big" href="#/try">Try the demo</a>`);
  let actions;
  if (onGitHub) {
    actions = `<a class="button primary big" href="#/posts">Open “${esc(title || 'your blog')}”</a>
      <a class="button big" href="#/start">Your other blogs</a>`;
  } else if (session) {
    actions = `<a class="button primary big" href="#/start">Continue as @${esc(session.login)}</a>${demoButton(false)}`;
  } else if (app.githubReady) {
    actions = `<button class="button primary big" type="button" id="github">${icon('lock', 16)} Continue with GitHub</button>${demoButton(false)}`;
  } else {
    actions = `${demoButton(true)}<button class="button big" type="button" disabled title="Not set up on this server yet (see docs/GITHUB_SETUP.md)">${icon('lock', 16)} Continue with GitHub</button>`;
  }
  const note = app.githubReady
    ? 'You need a free GitHub account (you can create one on the way). Out Loud sets everything up in it for you.'
    : 'The demo runs entirely in this browser: no account, nothing is uploaded.';

  root.innerHTML = `
    <div class="page">
      <header class="page-top">
        <a class="logo" href="#/"><span class="logo-mark">💭</span>Out Loud</a>
        ${session ? `<span class="demo-pill">Signed in as @${esc(session.login)} · <button class="link-button" type="button" id="sign-out">Sign out</button></span>` : app.githubReady ? '' : '<span class="demo-pill">Prototype · demo mode</span>'}
      </header>
      ${notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : ''}
      <section class="hero">
        <h1>A blog that's really yours.</h1>
        <p class="lead">Write in plain text. Pick a look, or describe one to your own AI. It costs nothing, and it lives in your own GitHub account, so nobody can take it away.</p>
        <div class="hero-actions">${actions}</div>
        <p class="hero-note">${note}</p>
      </section>
      <section class="steps" aria-label="How it works">
        <div class="step"><span class="step-number">1</span><h3>Connect GitHub</h3><p>A free GitHub account stores your blog and puts it online. You never have to look at GitHub yourself.</p></div>
        <div class="step"><span class="step-number">2</span><h3>Name it, pick a look</h3><p>Start with one of three designs. Change colors and fonts with a few clicks, or let your AI make a new one.</p></div>
        <div class="step"><span class="step-number">3</span><h3>Write</h3><p>Press Publish and your blog updates. About a minute later it's online for everyone.</p></div>
      </section>
      <p class="promises"><span>Free, no ads, no paid plan</span><span>Your files, in your account</span><span>No AI inside. Bring your own if you like</span><span>Leave any time. Your blog keeps working</span></p>
    </div>`;
  notice = '';
  root.querySelector('#github')?.addEventListener('click', () => signIn(config.github, { then: { type: 'start' } }));
  root.querySelector('#sign-out')?.addEventListener('click', signOutAndGoHome);
}

/** After signing in: open one of the person's blogs, or create one. */
async function chooseBlog() {
  loading('Looking for your blogs…', `In the GitHub account @${app.session.login}.`);
  let blogs;
  try {
    blogs = await findBlogs(app.api);
  } catch (error) {
    notice = error.message;
    return go('#/');
  }
  if (!blogs.length) return go('#/new');
  root.innerHTML = `
    <div class="page">
      <header class="page-top"><a class="logo" href="#/"><span class="logo-mark">💭</span>Out Loud</a>
        <span class="demo-pill">Signed in as @${esc(app.session.login)}</span></header>
      <div class="wizard">
        <h1>Your blogs</h1>
        <p class="sub">Found in your GitHub account.</p>
        <div class="item-list">${blogs.map((b) => `
          <button type="button" class="item blog-choice" data-owner="${esc(b.owner)}" data-name="${esc(b.name)}">
            <span class="item-title">${esc(b.name)}</span>
            <span class="item-meta">changed ${timeAgo(b.pushed)}</span>
            <span class="item-excerpt">${esc(b.description || `${b.owner}/${b.name}`)}</span>
          </button>`).join('')}</div>
        <div class="wizard-actions"><a class="button quiet" href="#/">Back</a><a class="button primary" href="#/new">Create a new blog</a></div>
      </div>
    </div>`;
  for (const button of root.querySelectorAll('.blog-choice')) {
    button.addEventListener('click', async () => {
      try {
        await openGitHubBlog(button.dataset.owner, button.dataset.name);
        go('#/posts');
      } catch (error) {
        notice = error.message;
        go('#/');
      }
    });
  }
}

// ---- Setup ------------------------------------------------------------------------------

/** A repository name GitHub accepts. */
function repoSlug(text) {
  return String(text).toLowerCase().trim().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 100);
}

function addressOf(owner, name, bold = true) {
  const b = (text) => (bold ? `<b>${esc(text)}</b>` : esc(text));
  const user = (owner || 'your-name').toLowerCase();
  if (name === `${user}.github.io`) return `https://${b(user)}.github.io/`;
  return `https://${b(user)}.github.io/${b(name || 'blog')}/`;
}

function setup({ demo }) {
  const state = {
    step: 1, demo, title: '', name: demo ? '' : (app.session.name || ''), username: demo ? 'your-name' : app.session.login,
    repoName: 'blog', theme: 'paper', examples: true,
  };
  let available = null; // GitHub mode: is the name free?

  const draw = () => {
    root.innerHTML = `
      <div class="page">
        <header class="page-top">
          <a class="logo" href="#/"><span class="logo-mark">💭</span>Out Loud</a>
          <span class="demo-pill">${demo ? 'Demo · nothing is uploaded' : `Signed in as @${esc(state.username)}`}</span>
        </header>
        <div class="wizard">
          <div class="wizard-progress" aria-hidden="true">${[1, 2, 3].map((n) => `<span class="${n <= state.step ? 'done' : ''}"></span>`).join('')}</div>
          <div id="step"></div>
        </div>
      </div>`;
    const el = root.querySelector('#step');
    if (state.step === 1) stepName(el);
    if (state.step === 2) stepLook(el);
    if (state.step === 3) stepStart(el);
  };

  function stepName(el) {
    el.innerHTML = `
      <h1>Let's name your blog</h1>
      <p class="sub">You can change the title and your name later.</p>
      <form class="card form-grid" id="form">
        <label class="field"><span>Blog title</span><input name="title" required placeholder="e.g. Notes from the Garden" value="${esc(state.title)}"></label>
        <label class="field"><span>Your name</span><input name="name" required placeholder="Shown as the author" value="${esc(state.name)}"></label>
        <div class="field">
          <span>Web address</span>
          <div class="inline-fields">
            <label class="field"><small>Your GitHub username</small><input name="username" value="${esc(state.username)}" autocomplete="off" ${demo ? '' : 'readonly'}></label>
            <span class="sep">.github.io/</span>
            <label class="field"><small>Name of the blog</small><input name="repoName" value="${esc(state.repoName)}" autocomplete="off" spellcheck="false"></label>
          </div>
          <div class="address-preview" id="address">${addressOf(state.username, state.repoName)}</div>
          <small id="availability">${demo ? 'In the real app the username comes from your GitHub login.' : 'This is also the name of the folder (repository) in your GitHub account.'} You can connect your own domain later.</small>
        </div>
      </form>
      <div class="wizard-actions"><a class="button quiet" href="#/">Cancel</a><button class="button primary" form="form" id="next">Next: pick a look</button></div>`;
    const form = el.querySelector('#form');
    const hint = el.querySelector('#availability');
    let timer;
    const check = () => {
      if (demo) return;
      available = null;
      clearTimeout(timer);
      const name = state.repoName;
      timer = setTimeout(async () => {
        try {
          available = await nameAvailable(app.api, state.username, name);
        } catch {
          available = null;
        }
        if (name !== state.repoName) return;
        hint.className = available === false ? 'hint bad' : available ? 'hint good' : 'hint';
        hint.textContent = available === false
          ? `You already have a repository called “${name}”. Please choose another name.`
          : available ? `“${name}” is free.` : '';
      }, 350);
    };
    form.addEventListener('input', () => {
      state.title = form.title.value;
      state.name = form.name.value;
      if (demo) state.username = form.username.value.trim().replace(/[^a-z0-9-]/gi, '');
      state.repoName = repoSlug(form.repoName.value) || 'blog';
      el.querySelector('#address').innerHTML = addressOf(state.username, state.repoName);
      check();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (available === false) return form.repoName.focus();
      state.username ||= 'your-name';
      state.step = 2;
      draw();
    });
    check();
    form.title.focus();
  }

  function stepLook(el) {
    el.innerHTML = `
      <h1>Pick a look</h1>
      <p class="sub">This is your blog with example posts. Later you can change colors and fonts, or ask your AI for a completely new design.</p>
      <div class="theme-cards">${THEMES.map((t) => `
        <button type="button" class="theme-card" data-theme="${t.id}" aria-pressed="${t.id === state.theme}">
          <div class="thumb"></div>
          <div class="label"><strong>${t.name}</strong><span>${t.about}</span></div>
        </button>`).join('')}</div>
      <div class="wizard-actions"><button class="button quiet" type="button" id="back">Back</button><button class="button primary" type="button" id="next">Next</button></div>`;
    const preview = { files: starterFiles(state), siteUrl: addressOf(state.username, state.repoName, false) };
    const built = buildFromRepo(preview);
    const home = built.site.routes.find((r) => r.kind === 'home');
    for (const card of el.querySelectorAll('.theme-card')) {
      thumbnail(card.querySelector('.thumb'), renderRoute(built, app.themes[card.dataset.theme], home, app.defaultTheme), { width: 1280, height: 840 });
      card.addEventListener('click', () => {
        state.theme = card.dataset.theme;
        for (const c of el.querySelectorAll('.theme-card')) c.setAttribute('aria-pressed', String(c === card));
      });
    }
    el.querySelector('#back').onclick = () => { state.step = 1; draw(); };
    el.querySelector('#next').onclick = () => { state.step = 3; draw(); };
  }

  function stepStart(el) {
    const theme = THEMES.find((t) => t.id === state.theme);
    el.innerHTML = `
      <h1>Almost there</h1>
      <p class="sub">Here's what will be created.</p>
      <div class="card form-grid">
        <div><strong>${esc(state.title || 'Untitled blog')}</strong> by ${esc(state.name || 'you')}, in the ${theme.name} design</div>
        <div class="address-preview">${addressOf(state.username, state.repoName)}</div>
        ${demo ? '' : `<p class="hint">Out Loud creates a public repository <code>${esc(state.username)}/${esc(state.repoName)}</code> in your GitHub account, puts your blog's files in it and switches on GitHub Pages, which publishes it for free. It's all yours: you can see, change or delete it on GitHub at any time.</p>`}
        <label class="check"><input type="checkbox" id="examples" ${state.examples ? 'checked' : ''}>
          <span><strong>Start with example posts</strong><br><span class="hint">Six short posts show what your blog can look like. One of them explains how everything works. Delete them whenever you like.</span></span></label>
      </div>
      <div class="wizard-actions"><button class="button quiet" type="button" id="back">Back</button><button class="button primary big" type="button" id="create">Create my blog</button></div>`;
    el.querySelector('#examples').onchange = (event) => { state.examples = event.target.checked; };
    el.querySelector('#back').onclick = () => { state.step = 2; draw(); };
    el.querySelector('#create').onclick = async () => {
      if (demo && DemoRepo.load() && !(await confirmDialog('This replaces the demo blog you already have in this browser.', { confirm: 'Replace it', danger: true }))) return;
      if (demo) creatingDemo(state);
      else creating(state);
    };
  }

  draw();
}

/** The starter template, personalised with the answers from the setup. */
function starterFiles({ title, name, username, theme, examples }, { builder = false } = {}) {
  const files = { ...app.starter.files, ...(builder ? app.starter.builder : {}) };
  const first = (name || '').trim().split(/\s+/)[0] || 'there';
  files['theme.html'] = app.themes[theme];
  const config = JSON.parse(files['blog.json']);
  config.title = title || 'My blog';
  config.author = name || '';
  config.description = name ? `The blog of ${name}.` : '';
  config.intro = config.intro.replace('**Sam**', `**${first}**`);
  config.links = [`https://github.com/${username}`];
  files['blog.json'] = `${JSON.stringify(config, null, 2)}\n`;
  for (const path of Object.keys(files).filter((p) => p.endsWith('.md') && !p.startsWith('.github/'))) {
    files[path] = files[path].replaceAll('Sam Rivera', name || 'me').replaceAll("I'm Sam", `I'm ${first}`);
  }
  if (!examples) {
    for (const path of Object.keys(files)) {
      const keep = path.includes('hello-out-loud') || path === 'pages/about.md' || path === 'images/avatar.svg' || path === 'images/dawn.svg';
      if (/^(posts|pages|images)\//.test(path) && !keep) delete files[path];
    }
  }
  return files;
}

const SETUP_STEPS = (owner, name) => [
  ['repo', `Creating your repository “${owner}/${name}”`, 'POST /user/repos'],
  ['pages', 'Switching on GitHub Pages', `POST /repos/${owner}/${name}/pages`],
  ['files', 'Copying your posts, pages and design', 'one commit, Git data API'],
  ['publish', 'Publishing for the first time', 'GitHub Actions, about a minute'],
];

function creatingScreen(steps) {
  root.innerHTML = `
    <div class="page">
      <header class="page-top"><span class="logo"><span class="logo-mark">💭</span>Out Loud</span></header>
      <div class="creating">
        <h1>Setting up your blog…</h1>
        <ol>${steps.map(([id, text, api]) => `<li data-step="${id}"><span class="dot"></span>${esc(text)}<span class="api">${esc(api)}</span></li>`).join('')}</ol>
        <div class="done-box" hidden></div>
      </div>
    </div>`;
  const items = [...root.querySelectorAll('.creating li')];
  return {
    items,
    mark(id) {
      const index = items.findIndex((li) => li.dataset.step === id);
      items.forEach((li, i) => {
        if (i < index && !li.classList.contains('done')) {
          li.classList.remove('active');
          li.classList.add('done');
          li.querySelector('.dot').innerHTML = icon('check', 12);
        }
        if (i === index) li.classList.add('active');
      });
    },
    done(id) {
      const li = items.find((item) => item.dataset.step === id);
      li.classList.remove('active');
      li.classList.add('done');
      li.querySelector('.dot').innerHTML = icon('check', 12);
    },
    box: root.querySelector('.done-box'),
    heading: root.querySelector('.creating h1'),
  };
}

/** Creates the blog in the person's GitHub account. Safe to run again (after a permission request or an error). */
async function creating(state) {
  const owner = app.session.login;
  const name = state.repoName;
  const view = creatingScreen(SETUP_STEPS(owner, name));
  let repo;
  try {
    repo = await createBlog({
      api: app.api,
      login: owner,
      name,
      description: `${state.title || 'My blog'}, made with Out Loud`,
      files: starterFiles(state, { builder: true }),
      onStep: (step) => view.mark(step),
      pollMs: config.pollMs,
    });
  } catch (error) {
    view.items.forEach((li) => li.classList.remove('active'));
    view.heading.textContent = error.name === 'NeedsPermission' ? 'One more permission' : 'That didn’t work';
    view.box.hidden = false;
    if (error.name === 'NeedsPermission') {
      view.box.innerHTML = `
        <p>${esc(error.message)} It lets Out Loud change the settings of your repositories, which is how GitHub Pages is switched on. You'll come right back here, and setup continues where it stopped.</p>
        <div class="hero-actions"><button class="button primary big" type="button" id="allow">Continue to GitHub</button></div>`;
      view.box.querySelector('#allow').onclick = () => signIn(config.github, {
        scopes: [...new Set([...config.github.scopes, ...(app.session.scopes || []), error.scope])],
        then: { type: 'setup', setup: state },
      });
    } else {
      view.box.innerHTML = `
        <p class="notice">${esc(error.message)}</p>
        <div class="hero-actions"><button class="button primary" type="button" id="retry">Try again</button><a class="button" href="#/new">Back</a></div>
        <p class="hero-note">Trying again is safe: steps that already worked are skipped.</p>`;
      view.box.querySelector('#retry').onclick = () => creating(state);
    }
    return;
  }

  setRepo(repo, { kind: 'github', owner, name });
  view.heading.textContent = 'Your blog is almost online';
  view.box.hidden = false;
  view.box.innerHTML = `
    <p>GitHub is publishing it now. In about a minute, anyone can read it at</p>
    <div class="address-preview">${esc(repo.siteUrl)}</div>
    <div class="hero-actions">
      <a class="button primary big" href="#/write/post">Write your first post</a>
      <a class="button big" href="${esc(repo.siteUrl)}" target="_blank" rel="noopener" id="see">${icon('external', 16)} See your blog</a>
    </div>
    <p class="hero-note"><a href="#/posts">Go to your dashboard</a> · You don't have to wait here.</p>`;
  const follow = () => {
    if (!view.heading.isConnected) return stop();
    if (repo.status === 'live' && repo.publishedAt) {
      view.done('publish');
      view.heading.textContent = 'Your blog is online';
      view.box.querySelector('p').textContent = 'Anyone can read it now at';
      stop();
    } else if (repo.status === 'failed') {
      view.heading.textContent = 'Publishing didn’t work';
      view.box.querySelector('p').innerHTML = `Your blog's files are saved in your account, but GitHub couldn't publish them yet. <a href="${esc(repo.runUrl)}" target="_blank" rel="noopener">See GitHub's report</a>. Saving any change tries again.`;
      stop();
    }
  };
  const stop = repo.onChange(follow);
  follow();
}

async function creatingDemo(state) {
  const view = creatingScreen(SETUP_STEPS(state.username, state.repoName));
  for (const [id] of SETUP_STEPS(state.username, state.repoName)) {
    view.mark(id);
    await new Promise((resolve) => setTimeout(resolve, id === 'publish' ? 1100 : 650));
    if (id === 'repo') {
      DemoRepo.reset();
      setRepo(DemoRepo.create({ owner: state.username, name: state.repoName, files: starterFiles(state) }), { kind: 'demo' });
    }
  }
  view.done('publish');
  view.heading.textContent = 'Your blog is online';
  view.box.hidden = false;
  view.box.innerHTML = `
    <p>Anyone can read it at</p>
    <div class="address-preview">${esc(app.repo.siteUrl)}</div>
    <div class="hero-actions">
      <a class="button primary big" href="#/write/post">Write your first post</a>
      <a class="button big" href="./site.html" target="_blank" rel="noopener">${icon('external', 16)} See your blog</a>
    </div>
    <p class="hero-note"><a href="#/posts">Go to your dashboard</a></p>`;
}

boot();
