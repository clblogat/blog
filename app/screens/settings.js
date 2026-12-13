// Settings: everything in blog.json (title, intro, links, language, search…), plus an optional
// own domain (the CNAME file). Saving makes one commit.

import { app, showError, blogLink } from '../main.js';
import { describeLink } from '../../core/icons.js';
import { esc, toast, pickImage, freePath, icon } from '../ui.js';

const LANGUAGES = { en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', nl: 'Nederlands', pt: 'Português', sv: 'Svenska', pl: 'Polski' };

export function settingsScreen(el) {
  const repo = app.repo;
  let config = {};
  try { config = JSON.parse(repo.read('blog.json') || '{}'); } catch { /* start fresh */ }
  const linkText = (config.links || []).map((link) => (typeof link === 'string' ? link : link.url)).join('\n');
  const cname = (repo.read('CNAME') || '').trim();
  const uploads = {};

  el.innerHTML = `
    <div class="content">
      <div class="content-head"><div><h1>Settings</h1><p>About your blog and you. Changes are published when you save.</p></div></div>
      <form class="settings-form" id="form">
        <div class="card">
          <h2>Your blog</h2>
          <label class="field"><span>Title</span><input name="title" required></label>
          <label class="field"><span>One-line description</span><input name="description"><small>Shown by search engines and when someone shares your blog.</small></label>
          <label class="field"><span>Introduction</span><textarea name="intro" rows="3"></textarea><small>A few sentences on your home page. You can use <code>**bold**</code> and <code>[links](https://…)</code>.</small></label>
          <div class="two-cols">
            <label class="field"><span>Icon</span><input name="icon" maxlength="8"><small>An emoji, shown in the browser tab.</small></label>
            <label class="field"><span>Language</span><select name="language">${Object.entries(LANGUAGES).map(([code, name]) => `<option value="${code}">${name}</option>`).join('')}</select><small>For dates and the search box.</small></label>
          </div>
        </div>
        <div class="card">
          <h2>You</h2>
          <label class="field"><span>Your name</span><input name="author"></label>
          <div class="field"><span>Photo</span>
            <div class="avatar-row"><img id="avatar" alt=""><button class="button small" type="button" id="avatar-pick">${icon('image', 15)} Choose photo</button><button class="button quiet small" type="button" id="avatar-remove">Remove</button></div>
          </div>
          <label class="field"><span>Your links</span><textarea name="links" rows="4" placeholder="https://mastodon.social/@you&#10;you@example.com"></textarea>
            <small>One per line: profiles, a newsletter, your email. The right icon is picked for you.</small></label>
          <div class="link-preview" id="link-preview"></div>
        </div>
        <div class="card">
          <h2>Reading</h2>
          <label class="check"><input type="checkbox" name="search"><span><strong>Search box</strong><br><span class="hint">Lets readers search all your posts. Works without any outside service.</span></span></label>
          <p class="hint">The menu is made from your <a href="#/pages">pages</a>, in the order you give them.</p>
        </div>
        <div class="card">
          <h2>Web address</h2>
          <p>Your blog is at <a href="${esc(blogLink(repo))}" target="_blank" rel="noopener"><code>${esc(repo.siteUrl)}</code></a></p>
          <label class="field"><span>Your own domain (optional)</span><input name="domain" placeholder="e.g. blog.example.com"><small>If you own a domain, enter it here, then point it to GitHub at your domain provider (a CNAME record to <code>${esc(repo.owner.toLowerCase())}.github.io</code>). Leave empty if you don't have one.</small></label>
        </div>
        <div class="sticky-save"><span class="hint" id="state"></span><button class="button primary" id="save">Save settings</button></div>
      </form>
    </div>`;

  const form = el.querySelector('#form');
  form.title.value = config.title ?? '';
  form.description.value = config.description ?? '';
  form.intro.value = config.intro ?? '';
  form.icon.value = config.icon ?? '';
  form.language.value = LANGUAGES[config.language] ? config.language : 'en';
  form.author.value = config.author ?? '';
  form.links.value = linkText;
  form.search.checked = config.search !== false;
  form.domain.value = cname;
  let avatar = config.avatar ?? '';

  const collect = () => {
    const next = {
      ...config,
      title: form.title.value.trim(),
      description: form.description.value.trim(),
      intro: form.intro.value.trim(),
      author: form.author.value.trim(),
      avatar,
      icon: form.icon.value.trim(),
      language: form.language.value,
      search: form.search.checked,
      links: form.links.value.split('\n').map((line) => line.trim()).filter(Boolean),
    };
    return { blog: `${JSON.stringify(next, null, 2)}\n`, domain: form.domain.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '') };
  };
  const original = JSON.stringify(collect());
  let saved = original;
  app.guard = () => JSON.stringify(collect()) !== saved;

  const showAvatar = () => {
    const upload = uploads[avatar];
    const src = !avatar ? '' : upload == null ? repo.imageSource(avatar)
      : upload.startsWith('data:') ? upload : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(upload)}`;
    const img = el.querySelector('#avatar');
    img.src = src;
    img.style.visibility = src ? 'visible' : 'hidden';
    el.querySelector('#avatar-remove').hidden = !avatar;
  };
  const showLinks = () => {
    const links = form.links.value.split('\n').map((l) => l.trim()).filter(Boolean).map(describeLink);
    el.querySelector('#link-preview').innerHTML = links.map((l) => `<span class="link-chip">${l.icon}${esc(l.label)}</span>`).join('');
  };
  const update = () => {
    el.querySelector('#state').textContent = app.guard() ? 'Not saved yet' : '';
    showLinks();
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);

  el.querySelector('#avatar-pick').addEventListener('click', async () => {
    const picture = await pickImage();
    if (!picture) return;
    avatar = freePath(`images/${picture.name}`, (p) => repo.paths().includes(p) || p in uploads);
    uploads[avatar] = picture.content;
    showAvatar();
    update();
  });
  el.querySelector('#avatar-remove').addEventListener('click', () => { avatar = ''; showAvatar(); update(); });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = el.querySelector('#save');
    const { blog, domain } = collect();
    const changes = { 'blog.json': blog, ...Object.fromEntries(Object.entries(uploads).filter(([p]) => p === avatar)) };
    const domainChanged = domain !== cname;
    if (domainChanged) changes.CNAME = domain ? `${domain}\n` : null;
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      await repo.commit(changes, 'Update settings');
      // On GitHub, an own domain is a Pages setting too (the CNAME file tells the builder the address).
      if (domainChanged && repo.setDomain) await repo.setDomain(domain);
    } catch (error) {
      button.disabled = false;
      button.textContent = 'Save settings';
      return showError(error, { then: domainChanged ? { type: 'domain', domain } : null });
    }
    button.disabled = false;
    button.textContent = 'Save settings';
    saved = JSON.stringify(collect());
    update();
    toast('Settings saved. Your blog updates in about a minute.');
  });

  showAvatar();
  update();
}
