// Posts and pages: the lists, and the editor with a live preview in the blog's own design.
//
// A post is one Markdown file: posts/2026-12-13-my-title.md (the date and the address come
// from the file name). A page is pages/about.md. Pressing Publish makes one commit with the
// file and any new pictures; the GitHub Action then rebuilds the blog.

import { app, go, showError } from '../main.js';
import { buildFromRepo, renderRoute } from '../render.js';
import { PreviewFrame } from '../frame.js';
import { parseFrontMatter, stringifyFrontMatter } from '../../core/frontmatter.js';
import { esc, icon, toast, confirmDialog, today, pickImage, freePath, slugify } from '../ui.js';

const KINDS = {
  post: { folder: 'posts', list: '#/posts', one: 'post', many: 'Posts', New: 'New post' },
  page: { folder: 'pages', list: '#/pages', one: 'page', many: 'Pages', New: 'New page' },
};

// ---- Lists ------------------------------------------------------------------------------

export function listScreen(el, kind) {
  const k = KINDS[kind];
  const repo = app.repo;
  const built = buildFromRepo(repo, { includeDrafts: true });
  const items = kind === 'post' ? built.site.posts : built.site.pages;
  const isDraft = (item) => parseFrontMatter(repo.read(item._file) || '').data.draft === true;

  const intro = kind === 'post'
    ? 'Everything you have written, newest first.'
    : 'Pages are for things that don’t change much, like “About” or “Now”. They appear in your blog’s menu.';

  el.innerHTML = `
    <div class="content">
      <div class="content-head">
        <div><h1>${k.many}</h1><p>${intro}</p></div>
        <a class="button primary" href="#/write/${kind}">${icon('posts', 16)} ${k.New}</a>
      </div>
      ${items.length ? `<div class="item-list">${items.map((item) => `
        <a class="item" href="#/edit/${item._file}">
          <span class="item-title">${esc(item.title)} ${isDraft(item) ? '<span class="badge draft">Draft</span>' : ''}</span>
          <span class="item-meta">${kind === 'post' ? esc(item.date) : `Menu position ${item._order === 100 ? '–' : item._order}`}</span>
          <span class="item-excerpt">${esc(item.excerpt || '')}</span>
          ${kind === 'post' && item.tags.length ? `<span class="item-tags">${item.tags.map((t) => `<span class="badge">${esc(t.name)}</span>`).join('')}</span>` : ''}
        </a>`).join('')}</div>`
      : `<div class="card empty-state"><p>No ${k.many.toLowerCase()} yet.</p><a class="button primary" href="#/write/${kind}">Write your first ${k.one}</a></div>`}
    </div>`;
}

// ---- Editor ------------------------------------------------------------------------------

export function editorScreen(el, { kind, path }) {
  const repo = app.repo;
  if (path) kind = path.startsWith('pages/') ? 'page' : 'post';
  const k = KINDS[kind];
  const existing = path ? repo.read(path) : null;
  if (path && existing == null) {
    el.innerHTML = `<div class="content"><div class="card empty-state"><p>This ${k.one} doesn't exist anymore.</p><a class="button" href="${k.list}">Back to ${k.many.toLowerCase()}</a></div></div>`;
    return;
  }

  const { data, body } = parseFrontMatter(existing ?? '');
  const datePrefix = path?.match(/\/(\d{4}-\d{2}-\d{2})-/)?.[1];
  const state = {
    title: data.title ?? '',
    body: existing == null ? '' : body.replace(/^\n/, ''),
    date: String(data.date ?? datePrefix ?? today()).slice(0, 10),
    tags: Array.isArray(data.tags) ? data.tags.join(', ') : String(data.tags ?? ''),
    description: data.description ?? '',
    cover: data.cover ?? '',
    cover_alt: data.cover_alt ?? '',
    draft: data.draft === true,
    order: data.order ?? '',
  };
  const uploads = {}; // new pictures, committed together with the post
  const snapshot = () => JSON.stringify([state, Object.keys(uploads)]);
  let saved = snapshot();
  const wasPublished = existing != null && data.draft !== true;
  app.guard = () => snapshot() !== saved;

  el.innerHTML = `
    <div class="editor">
      <div class="editor-write">
        <div class="editor-bar">
          <a class="button quiet small" href="${k.list}">${icon('back', 16)} ${k.many}</a>
          <span class="save-state"></span>
          <span class="spacer"></span>
          <button class="button small only-narrow" type="button" id="toggle-preview">Preview</button>
          ${existing != null ? `<button class="button quiet small danger" type="button" id="delete">Delete</button>` : ''}
          <button class="button primary small" type="button" id="save"></button>
        </div>
        <div class="editor-scroll">
          <textarea class="title-input" id="title" placeholder="Title" aria-label="Title" rows="1"></textarea>
          <div class="address-line" id="address"></div>
          <details class="post-details">
            <summary>Details <span class="summary-values" id="summary"></span></summary>
            <div class="details-grid">
              ${kind === 'post' ? `
                <label class="field"><span>Date</span><input type="date" id="date"></label>
                <label class="field"><span>Tags</span><input id="tags" placeholder="e.g. walking, notes"><small>Separate with commas</small></label>`
              : `
                <label class="field"><span>Position in the menu</span><input type="number" id="order" min="0" placeholder="e.g. 1"><small>Lower numbers come first</small></label>
                <div></div>`}
              <div class="field wide"><span>Cover picture</span>
                <div class="cover-picker"><img id="cover-img" alt="" hidden><button class="button small" type="button" id="cover-pick">${icon('image', 15)} Choose picture</button><button class="button quiet small" type="button" id="cover-remove" hidden>Remove</button></div>
              </div>
              <label class="field wide" id="cover-alt-field" hidden><span>Describe the cover picture</span><input id="cover_alt" placeholder="For people who can't see it, e.g. “A foggy forest path”"></label>
              <label class="field wide"><span>Short description</span><input id="description" placeholder="Optional"><small>Shown by search engines and when someone shares the link. If empty, the first lines are used.</small></label>
              <label class="check wide"><input type="checkbox" id="draft"><span><strong>Draft</strong>: saved in your files, but not shown on your blog yet.</span></label>
            </div>
          </details>
          <div class="toolbar" role="toolbar" aria-label="Formatting">
            <button type="button" data-do="heading" class="tb-heading" title="Heading">H</button>
            <button type="button" data-do="bold" class="tb-bold" title="Bold (⌘B)">B</button>
            <button type="button" data-do="italic" class="tb-italic" title="Italic (⌘I)">I</button>
            <button type="button" data-do="link" title="Link">${icon('link', 16)}</button>
            <button type="button" data-do="image" title="Picture">${icon('image', 16)} Picture</button>
            <button type="button" data-do="quote" title="Quote">${icon('quote', 15)}</button>
            <button type="button" data-do="list" title="List">${icon('list', 16)}</button>
          </div>
          <textarea class="body-input" id="body" placeholder="Start writing…" aria-label="Text"></textarea>
          <div class="markdown-help">Plain text with a few signs: <code>## Heading</code> · <code>**bold**</code> · <code>_italic_</code> · <code>[link](https://…)</code> · <code>- list</code> · <code>&gt; quote</code>. Empty line = new paragraph.</div>
        </div>
      </div>
      <div class="preview-pane">
        <div class="preview-bar">
          <strong>Preview</strong><span class="url" id="preview-url"></span>
          <span class="spacer"></span>
          <span class="segmented" role="group" aria-label="Preview width">
            <button type="button" data-width="390px" aria-pressed="false" title="Phone">${icon('phone', 15)}</button>
            <button type="button" data-width="" aria-pressed="true" title="Desktop">${icon('desktop', 15)}</button>
          </span>
        </div>
        <div class="frame-stack" id="frames"></div>
      </div>
    </div>`;

  const $ = (selector) => el.querySelector(selector);
  const fields = ['title', 'date', 'tags', 'description', 'cover_alt', 'order'].filter((name) => $(`#${name}`));
  for (const name of fields) $(`#${name}`).value = state[name];
  $('#body').value = state.body;
  $('#draft').checked = state.draft;
  const textarea = $('#body');

  const frame = new PreviewFrame($('#frames'), {
    title: 'Preview of this page in your blog’s design',
    onNavigate: (href) => { if (/^(https?:|mailto:)/.test(href)) window.open(href, '_blank', 'noopener'); },
  });

  // The file this post will be saved as.
  const targetPath = () => {
    if (path) return path;
    const slug = slugify(state.title) || 'untitled';
    const wanted = kind === 'post' ? `posts/${state.date}-${slug}.md` : `pages/${slug}.md`;
    return freePath(wanted, (p) => repo.paths().includes(p));
  };

  const fileContent = () => {
    const extra = Object.fromEntries(Object.entries(data).filter(([key]) => !['title', 'date', 'tags', 'description', 'cover', 'cover_alt', 'draft', 'order'].includes(key)));
    const fm = kind === 'post'
      ? { title: state.title, date: state.date, tags: state.tags.split(',').map((t) => t.trim()).filter(Boolean), description: state.description, cover: state.cover, cover_alt: state.cover_alt, draft: state.draft, ...extra }
      : { title: state.title, ...(state.order !== '' ? { order: Number(state.order) } : {}), description: state.description, cover: state.cover, cover_alt: state.cover_alt, draft: state.draft, ...extra };
    return stringifyFrontMatter(fm, state.body.endsWith('\n') ? state.body : `${state.body}\n`);
  };

  let firstRender = true;
  const renderPreview = () => {
    const file = targetPath();
    const built = buildFromRepo(repo, { overrides: { [file]: fileContent(), ...uploads }, includeDrafts: true });
    const route = built.site.routes.find((r) => r.context._file === file) || built.site.routes.find((r) => r.kind === 'not-found');
    frame.show(renderRoute(built, repo.read('theme.html'), route, app.defaultTheme), { keepScroll: !firstRender });
    firstRender = false;
    const address = new URL(route.url, repo.siteUrl).href.replace(/^https?:\/\//, '');
    $('#preview-url').textContent = address;
    $('#address').textContent = path ? address : `Will be published at ${address}`;
  };

  const updateChrome = () => {
    const dirty = app.guard();
    $('#save').textContent = saving ? 'Saving…' : state.draft ? 'Save draft' : wasPublished ? 'Publish changes' : 'Publish';
    $('#save').disabled = saving || (!dirty && existing != null);
    $('.save-state').textContent = dirty ? 'Not saved yet' : existing != null ? (state.draft ? 'Draft · saved' : 'Published') : '';
    const summary = kind === 'post'
      ? [new Date(`${state.date}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), state.tags, state.cover && 'cover picture', state.draft && 'Draft']
      : [state.order !== '' && `menu position ${state.order}`, state.cover && 'cover picture', state.draft && 'Draft'];
    $('#summary').textContent = summary.filter(Boolean).join(' · ');
    const coverSrc = state.cover && imageSource(state.cover);
    $('#cover-img').hidden = !coverSrc;
    if (coverSrc) $('#cover-img').src = coverSrc;
    $('#cover-remove').hidden = !state.cover;
    $('#cover-alt-field').hidden = !state.cover;
  };

  const imageSource = (file) => {
    const content = uploads[file];
    if (content == null) return repo.imageSource(file);
    return content.startsWith('data:') ? content : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`;
  };

  let timer;
  const changed = () => {
    updateChrome();
    clearTimeout(timer);
    timer = setTimeout(renderPreview, 250);
  };

  // Title and text grow with their content, so the whole column scrolls as one page.
  const grow = (area) => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; };
  const growAll = () => { grow($('#title')); grow(textarea); };
  $('#title').addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); textarea.focus(); } });
  for (const name of fields) $(`#${name}`).addEventListener('input', (event) => { state[name] = event.target.value.replace(/\n/g, ' '); if (name === 'title') grow(event.target); changed(); });
  textarea.addEventListener('input', () => { state.body = textarea.value; grow(textarea); changed(); });
  const resizeObserver = new ResizeObserver(growAll);
  resizeObserver.observe($('.editor-scroll'));
  $('#draft').addEventListener('change', (event) => { state.draft = event.target.checked; changed(); });

  const addPicture = async () => {
    const picture = await pickImage();
    if (!picture) return null;
    const file = freePath(`images/${picture.name}`, (p) => repo.paths().includes(p) || p in uploads);
    uploads[file] = picture.content;
    return file;
  };
  $('#cover-pick').addEventListener('click', async () => {
    const file = await addPicture();
    if (!file) return;
    state.cover = file;
    changed();
    $('#cover_alt').focus();
  });
  $('#cover-remove').addEventListener('click', () => { state.cover = ''; state.cover_alt = ''; $('#cover_alt').value = ''; changed(); });

  // ---- Formatting buttons

  const insert = (text, selectFrom, selectTo) => {
    textarea.focus();
    const start = textarea.selectionStart;
    if (!document.execCommand('insertText', false, text)) textarea.setRangeText(text, start, textarea.selectionEnd, 'end');
    if (selectFrom != null) textarea.setSelectionRange(start + selectFrom, start + selectTo);
    state.body = textarea.value;
    grow(textarea);
    changed();
  };
  const selected = () => textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
  const wrap = (mark, placeholder) => {
    const text = selected() || placeholder;
    insert(`${mark}${text}${mark}`, mark.length, mark.length + text.length);
  };
  const prefixLines = (prefix) => {
    const value = textarea.value;
    const start = value.lastIndexOf('\n', textarea.selectionStart - 1) + 1;
    let end = value.indexOf('\n', textarea.selectionEnd);
    if (end === -1) end = value.length;
    textarea.setSelectionRange(start, end);
    const lines = value.slice(start, end).split('\n').map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : prefix + line.replace(/^(#+ |> |- )/, '')));
    insert(lines.join('\n'));
  };
  const actions = {
    heading: () => prefixLines('## '),
    bold: () => wrap('**', 'bold text'),
    italic: () => wrap('_', 'italic text'),
    quote: () => prefixLines('> '),
    list: () => prefixLines('- '),
    link: () => {
      const text = selected() || 'link text';
      insert(`[${text}](https://)`, text.length + 3, text.length + 11);
    },
    image: async () => {
      const file = await addPicture();
      if (!file) return;
      const before = textarea.value.slice(0, textarea.selectionStart);
      const gap = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      insert(`${gap}![Describe the picture](${file})\n\n`, gap.length + 2, gap.length + 22);
      toast('Picture added. Replace “Describe the picture” with a short description.');
    },
  };
  for (const button of el.querySelectorAll('[data-do]')) button.addEventListener('click', () => actions[button.dataset.do]());

  // ---- Saving

  let saving = false;
  const save = async () => {
    if (saving) return;
    if (!state.title.trim()) {
      toast(`Give your ${k.one} a title first.`);
      $('#title').focus();
      return;
    }
    const file = targetPath();
    const verb = state.draft ? 'Save draft' : wasPublished ? 'Update' : 'Publish';
    saving = true;
    $('#save').disabled = true;
    $('#save').textContent = 'Saving…';
    try {
      await repo.commit({ [file]: fileContent(), ...uploads }, `${verb} “${state.title.trim()}”`);
    } catch (error) {
      saving = false;
      updateChrome();
      showError(error);
      return;
    }
    saving = false;
    saved = snapshot();
    app.guard = null;
    toast(state.draft ? 'Draft saved. It is not shown on your blog.' : 'Published. Your blog shows it in about a minute.');
    if (!path || file !== path) go(`#/edit/${file}`);
    else updateChrome();
  };
  $('#save').addEventListener('click', save);
  $('#delete')?.addEventListener('click', async () => {
    const ok = await confirmDialog(`Delete “${state.title || 'this ' + k.one}”? It disappears from your blog. An old copy stays in your blog's history on GitHub.`, { confirm: 'Delete', danger: true });
    if (!ok) return;
    try {
      await repo.commit({ [path]: null }, `Delete “${state.title}”`);
    } catch (error) {
      showError(error);
      return;
    }
    app.guard = null;
    toast(`Deleted. Your blog updates in about a minute.`);
    go(k.list);
  });

  const onKey = (event) => {
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key === 's') { event.preventDefault(); save(); }
    if (event.target === textarea && key === 'b') { event.preventDefault(); actions.bold(); }
    if (event.target === textarea && key === 'i') { event.preventDefault(); actions.italic(); }
  };
  document.addEventListener('keydown', onKey);

  for (const button of el.querySelectorAll('.segmented button')) {
    button.addEventListener('click', () => {
      frame.setWidth(button.dataset.width);
      for (const b of el.querySelectorAll('.segmented button')) b.setAttribute('aria-pressed', String(b === button));
    });
  }
  $('#toggle-preview').addEventListener('click', (event) => {
    const editor = el.querySelector('.editor');
    editor.classList.toggle('show-preview');
    event.target.textContent = editor.classList.contains('show-preview') ? 'Write' : 'Preview';
    if (editor.classList.contains('show-preview')) $('.preview-pane .preview-bar').prepend($('#toggle-preview'));
    else $('.editor-bar .spacer').after($('#toggle-preview'));
  });

  updateChrome();
  renderPreview();
  growAll();
  if (!path) $('#title').focus();

  return () => {
    resizeObserver.disconnect();
    document.removeEventListener('keydown', onKey);
    clearTimeout(timer);
    frame.destroy();
  };
}
