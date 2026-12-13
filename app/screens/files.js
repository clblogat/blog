// "Your files": shows what the blog really is. A folder of plain files in the person's own
// repository, split into what belongs to them and the small builder that Out Loud maintains,
// plus what is not stored anywhere (the built site and the previews).

import { app, go, repoReplaced, blogLink, signOutAndGoHome } from '../main.js';
import { DemoRepo } from '../repo.js';
import { esc, icon, timeAgo, confirmDialog, toast } from '../ui.js';

const YOURS = [
  { path: 'posts/', what: 'Your posts. One text file each; the date and the web address come from its name.' },
  { path: 'pages/', what: 'Pages like About or Now. They make up the menu.' },
  { path: 'images/', what: 'Pictures you added. Resized for the web before they are saved.' },
  { path: 'theme.html', what: 'Your design. The whole look of the blog, in one file.', open: '#/design' },
  { path: 'blog.json', what: 'Your settings: title, introduction, links, language.', open: '#/settings' },
  { path: 'CNAME', what: 'Your own domain.', open: '#/settings' },
  { path: 'README.md', what: 'A short guide for you, or for anyone who looks at your files.' },
  { path: 'AGENTS.md', what: 'Notes for AI coding tools, if you ever edit your blog with one.' },
];
const PLATFORM = [
  { path: '.github/workflows/build.yml', what: 'Tells GitHub: after every change, build the blog and put it online.' },
  { path: '.github/blog/', what: 'The builder. Turns your text and design into web pages, a feed, a sitemap and the search.' },
  { path: '.gitignore', what: 'Tells Git which temporary files to skip.' },
];

export function filesScreen(el) {
  const repo = app.repo;
  const onGitHub = repo.kind === 'github';
  const all = repo.paths();
  const inFolder = (folder) => all.filter((p) => p.startsWith(folder));
  const builder = onGitHub ? inFolder('.github/blog/') : app.starter.builderFiles;
  const githubUrl = (path) => `${repo.htmlUrl}/blob/${encodeURIComponent(repo.branch)}/${path.split('/').map(encodeURIComponent).join('/')}`;

  const openLink = (path) => {
    if (/^(posts|pages)\/.+\.md$/.test(path)) return `<a class="open" href="#/edit/${esc(path)}">Edit</a>`;
    if (onGitHub && repo.read(path) == null && !path.startsWith('images/')) return `<a class="open" href="${esc(githubUrl(path))}" target="_blank" rel="noopener">On GitHub</a>`;
    return `<button class="open link-button" type="button" data-view="${esc(path)}">View</button>`;
  };
  const row = ({ path, what, open }, managed = false) => {
    if (path.endsWith('/')) {
      const list = managed ? builder.filter((p) => p.startsWith(path)) : inFolder(path);
      return `
        <details class="folder">
          <summary class="tree-row"><span class="name">${esc(path)}</span><span class="what">${esc(what)}</span><span class="hint">${list.length} file${list.length === 1 ? '' : 's'}</span></summary>
          <div class="folder-files">${list.map((p) => `
            <div class="tree-row"><span class="name">${esc(p.slice(path.length))}</span><span class="what"></span>${managed ? (onGitHub ? openLink(p) : '<span class="hint">kept up to date for you</span>') : openLink(p)}</div>`).join('') || '<div class="tree-row"><span class="hint">Empty</span></div>'}</div>
        </details>`;
    }
    if (!all.includes(path)) return '';
    return `<div class="tree-row"><span class="name">${esc(path)}</span><span class="what">${esc(what)}</span>${open ? `<a class="open" href="${open}">Change</a>` : openLink(path)}</div>`;
  };

  const where = onGitHub
    ? `<a href="${esc(repo.htmlUrl)}" target="_blank" rel="noopener"><code>${esc(repo.owner)}/${esc(repo.name)}</code></a>`
    : `<code>${esc(repo.owner)}/${esc(repo.name)}</code>`;

  el.innerHTML = `
    <div class="content">
      <div class="content-head"><div>
        <h1>Your files</h1>
        <p>Your blog isn't stored by Out Loud. It is a folder of plain files in your own GitHub account: ${where}.</p>
      </div>${onGitHub ? `<a class="button" href="${esc(repo.htmlUrl)}" target="_blank" rel="noopener">${icon('external', 15)} Open on GitHub</a>` : ''}</div>

      <div class="explainer">
        <div class="card"><h3><span class="badge yours">Yours</span></h3><p>Posts, pages, pictures, your design and settings. Plain text you can open with any program and take anywhere.</p></div>
        <div class="card"><h3><span class="badge platform">Kept up to date by Out Loud</span></h3><p>A small builder inside your folder turns your files into a website after every change. You never need to touch it.</p></div>
        <div class="card"><h3><span class="badge">Not stored</span></h3><p>The finished website, which GitHub builds from your files. And the previews in this app, made in your browser and thrown away.</p></div>
      </div>

      <div class="tree">
        <div class="tree-head"><span class="badge yours">Yours</span><h2>What you write and choose</h2></div>
        ${YOURS.map((item) => row(item)).join('')}
      </div>

      <div class="tree">
        <div class="tree-head"><span class="badge platform">Out Loud</span><h2>The publishing machine</h2><p>Updated by Out Loud, so your blog keeps working</p></div>
        ${PLATFORM.map((item) => row(item, true)).join('')}
      </div>

      <div class="not-here">
        <strong>Not in your files:</strong> the finished website. After every change, GitHub runs the builder and puts the result online at
        <a href="${esc(blogLink(repo))}" target="_blank" rel="noopener"><code>${esc(repo.siteUrl)}</code></a> (about a minute later).
        If you ever stop using Out Loud, this keeps working: your files and the builder are already in your account.
      </div>
      <div class="not-here">
        <strong>Good to know:</strong> with a free GitHub account, the files of a blog are public, drafts included. Anyone who finds the folder can read them, so don't keep anything private in it.
      </div>

      <div class="tree">
        <div class="tree-head"><h2>Recent changes</h2><p>Every save is kept as a version on GitHub, so nothing is ever really lost</p></div>
        <div class="history"><ol id="history"><li><span class="hint">Loading…</span></li></ol></div>
      </div>

      ${onGitHub ? `
      <div class="tree">
        <div class="tree-head"><h2>Your login</h2></div>
        <div class="tree-row"><span class="name">Sign out</span><span class="what">Forgets your GitHub login in this browser. Your blog stays online.</span><button class="button small" type="button" id="sign-out">Sign out</button></div>
        <div class="tree-row"><span class="name">Remove access</span><span class="what">To take back Out Loud's access completely, use GitHub's settings.</span><a class="open" href="https://github.com/settings/applications" target="_blank" rel="noopener">GitHub settings</a></div>
      </div>` : `
      <div class="tree">
        <div class="tree-head"><h2>Demo</h2><p>Only in this prototype</p></div>
        <div class="tree-row"><span class="name">Reset the demo</span><span class="what">Deletes the demo blog from this browser, so you can start over.</span><button class="button small danger" type="button" id="reset">Reset</button></div>
      </div>`}
    </div>`;

  repo.history().then((history) => {
    const list = el.querySelector('#history');
    if (!list) return;
    list.innerHTML = history.map((c) => `<li><span>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.message)}</a>` : esc(c.message)}</span><span class="when">${timeAgo(c.time)}</span></li>`).join('')
      || '<li><span class="hint">No changes yet</span></li>';
  }).catch(() => {
    const list = el.querySelector('#history');
    if (list) list.innerHTML = '<li><span class="hint">The history couldn’t be loaded right now.</span></li>';
  });

  el.firstElementChild.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (button) viewFile(button.dataset.view);
  });
  el.querySelector('#sign-out')?.addEventListener('click', signOutAndGoHome);
  el.querySelector('#reset')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Delete the demo blog from this browser? This can’t be undone.', { confirm: 'Delete demo', danger: true }))) return;
    DemoRepo.reset();
    repoReplaced(null);
    toast('The demo was deleted.');
    go('#/');
  });
}

function viewFile(path) {
  const repo = app.repo;
  const isPicture = path.startsWith('images/');
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog file-view';
  dialog.innerHTML = `
    <h2 class="mono">${esc(path)}</h2>
    ${isPicture ? `<p><img src="${esc(repo.imageSource(path))}" alt="" style="max-width:100%;max-height:60vh;border-radius:8px"></p>` : `<pre>${esc(repo.read(path) ?? '')}</pre>`}
    <div class="dialog-actions"><button class="button" type="button">Close</button></div>`;
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
