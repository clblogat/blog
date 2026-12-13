// Design: the whole look of the blog is one file, theme.html. This screen changes it in
// three ways: Quick changes (colors, fonts), another starter design, or a file the person's
// own AI wrote. Nothing is saved until "Save design"; then theme.html is committed.

import { app, showError } from '../main.js';
import { buildFromRepo, renderRoute, routeFor } from '../render.js';
import { PreviewFrame, thumbnail } from '../frame.js';
import { validateTheme, readSettings, updateSetting, cleanThemeSource } from '../../core/theme.js';
import { buildPrompt, problemsForAI } from '../../core/prompt.js';
import { esc, icon, toast } from '../ui.js';

const FONT_STACKS = {
  'System sans-serif': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  'System serif': 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif',
  'Classic serif': 'Georgia, "Times New Roman", serif',
  Humanist: 'Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif',
  Rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT", Calibri, sans-serif',
  Monospace: 'ui-monospace, "SF Mono", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace',
};
const KINDS = [['home', 'Home'], ['post', 'Post'], ['page', 'Page'], ['tag', 'Tag'], ['not-found', '404']];

export function designScreen(el) {
  const repo = app.repo;
  let saved = repo.read('theme.html') || app.defaultTheme;
  let working = saved;
  let checked = false; // show the check box (after pasting or uploading)
  let url = null;
  let kind = 'home';
  app.guard = () => working !== saved;

  el.innerHTML = `
    <div class="design">
      <div class="preview-pane">
        <div class="preview-bar">
          <span class="segmented" role="group" aria-label="Page to preview" id="kinds">${KINDS.map(([id, label]) => `<button type="button" data-kind="${id}">${label}</button>`).join('')}</span>
          <span class="url" id="preview-url"></span>
          <span class="spacer"></span>
          <span class="segmented" role="group" aria-label="Preview width" id="widths">
            <button type="button" data-width="390px" aria-pressed="false" title="Phone">${icon('phone', 15)}</button>
            <button type="button" data-width="" aria-pressed="true" title="Desktop">${icon('desktop', 15)}</button>
          </span>
        </div>
        <div class="frame-stack" id="frames"></div>
      </div>
      <aside class="design-panel">
        <div class="unsaved-bar" id="unsaved" hidden>
          <span>Not saved yet</span>
          <button class="button quiet small" type="button" id="discard">Discard</button>
          <button class="button primary small" type="button" id="save">Save design</button>
        </div>
        <section>
          <h2>Quick changes</h2>
          <p>The colors, fonts and sizes your design lets you change.</p>
          <div class="settings-list" id="settings"></div>
        </section>
        <section>
          <h2>Switch to another design</h2>
          <p>Your posts stay exactly the same. Only the look changes.</p>
          <div class="theme-cards mini-themes">${app.THEMES.map((t) => `
            <button type="button" class="theme-card" data-theme="${t.id}"><div class="thumb"></div><div class="label"><strong>${t.name}</strong><span>${t.about}</span></div></button>`).join('')}</div>
        </section>
        <section>
          <h2>${icon('sparkle', 16)} Make your own with an AI</h2>
          <p>Use any AI chat you like. Out Loud has no AI inside: your AI writes your design file, and you paste it here.</p>
          <div class="ai-steps">
            <div class="ai-step">
              <strong>1. Describe what you want</strong>
              <textarea id="wish" rows="3" placeholder="I want it to feel like… (e.g. a cozy handwritten notebook, warm colors)"></textarea>
              <div class="radio-row">
                <label><input type="radio" name="mode" value="change" checked> Change my design</label>
                <label><input type="radio" name="mode" value="new"> Start fresh</label>
              </div>
              <button class="button" type="button" id="copy-prompt">Copy instructions for your AI</button>
              <small class="hint">Paste them into your AI chat. You can also attach a screenshot of a website you like.</small>
            </div>
            <div class="ai-step">
              <strong>2. Paste your AI's answer</strong>
              <textarea class="code" id="paste" placeholder="Paste the whole answer. Extra text around the code is fine."></textarea>
              <button class="button" type="button" id="try">Show it on my blog</button>
            </div>
            <div class="ai-step" id="check" hidden>
              <strong>3. Check</strong>
              <div class="problems" id="problems"></div>
              <div class="link-row"><button type="button" id="copy-problems">Copy the problems for your AI</button></div>
            </div>
          </div>
        </section>
        <section>
          <h2>The design file</h2>
          <p>Your whole design is one file in your blog: <code>theme.html</code>. You can keep a copy, or use one someone made for you.</p>
          <div class="link-row"><button type="button" id="download">Download theme.html</button><button type="button" id="upload">Upload a design file</button></div>
        </section>
      </aside>
    </div>`;

  const $ = (selector) => el.querySelector(selector);
  const frame = new PreviewFrame($('#frames'), {
    title: 'Preview of your blog with this design',
    onNavigate: (href) => {
      if (/^(https?:|mailto:)/.test(href) && !href.startsWith(repo.siteUrl)) return window.open(href, '_blank', 'noopener');
      const route = routeFor(buildFromRepo(repo), new URL(href, repo.siteUrl).pathname);
      url = route.url;
      kind = route.kind;
      render(false);
    },
  });

  const currentRoute = (built) => {
    const routes = built.site.routes;
    if (url) {
      const found = routes.find((r) => r.url === url);
      if (found) return found;
    }
    const preferred = kind === 'post' && routes.find((r) => r.kind === 'post' && r.url.endsWith('/formatting-test/'));
    return preferred || routes.find((r) => r.kind === kind) || routes.find((r) => r.kind === 'home');
  };

  function render(keepScroll = true) {
    const built = buildFromRepo(repo);
    const route = currentRoute(built);
    kind = route.kind;
    frame.show(renderRoute(built, working, route, app.defaultTheme), { keepScroll });
    $('#preview-url').textContent = route.url;
    for (const b of el.querySelectorAll('#kinds button')) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    for (const card of el.querySelectorAll('.theme-card')) card.setAttribute('aria-pressed', String(app.themes[card.dataset.theme] === working));
    const result = validateTheme(working, { search: built.site.config.search !== false });
    $('#unsaved').hidden = working === saved;
    $('#save').disabled = !result.ok;
    $('#save').title = result.ok ? '' : 'Fix the problems first (see “Check”)';
    showProblems(result);
    showSettings();
  }

  function showProblems(result) {
    const list = [...result.errors, ...result.warnings];
    $('#check').hidden = !checked && result.ok;
    $('#problems').innerHTML = !list.length
      ? '<div class="problem ok"><strong>All good</strong>This design has no problems. Look at a few pages, then save it.</div>'
      : list.map((p) => `<div class="problem ${p.level}"><strong>${p.level === 'error' ? 'Needs fixing' : 'Worth checking'}</strong>${esc(p.message)}</div>`).join('')
        + (result.ok ? '' : '<div class="problem error">Until this is fixed, the preview shows the standard design, and you can’t save it. Copy the problems into your AI chat: it will send a corrected file.</div>');
    $('#copy-problems').parentElement.hidden = !list.length;
    $('#copy-problems').onclick = () => copy(problemsForAI(result), 'Copied. Paste it into your AI chat.');
  }

  function showSettings() {
    const settings = readSettings(working);
    const box = $('#settings');
    if (!settings.length) {
      box.innerHTML = '<p class="hint">This design has no quick changes. Ask your AI to add a “Quick settings” block.</p>';
      return;
    }
    box.replaceChildren(...settings.map((setting) => {
      const row = document.createElement('label');
      row.className = 'setting';
      row.innerHTML = `<span>${esc(setting.label)}</span>`;
      let input;
      if (setting.type === 'color') {
        input = Object.assign(document.createElement('input'), { type: 'color', value: expandHex(setting.value) });
      } else if (setting.type === 'font') {
        input = document.createElement('select');
        const known = Object.values(FONT_STACKS).includes(setting.value);
        if (!known) input.append(new Option('Design’s own font', setting.value, true, true));
        for (const [label, value] of Object.entries(FONT_STACKS)) input.append(new Option(label, value, false, value === setting.value));
      } else {
        input = Object.assign(document.createElement('input'), { type: 'text', value: setting.value });
      }
      input.addEventListener(setting.type === 'color' ? 'input' : 'change', () => {
        working = updateSetting(working, setting.name, input.value);
        clearTimeout(showSettings.timer);
        showSettings.timer = setTimeout(() => render(), setting.type === 'color' ? 120 : 0);
      });
      row.append(input);
      return row;
    }));
  }

  // Theme cards show the person's own blog in each starter design.
  const built = buildFromRepo(repo);
  const home = built.site.routes.find((r) => r.kind === 'home');
  for (const card of el.querySelectorAll('.theme-card')) {
    thumbnail(card.querySelector('.thumb'), renderRoute(built, app.themes[card.dataset.theme], home, app.defaultTheme));
    card.addEventListener('click', () => {
      working = app.themes[card.dataset.theme];
      checked = false;
      render();
    });
  }

  for (const b of el.querySelectorAll('#kinds button')) {
    b.addEventListener('click', () => { kind = b.dataset.kind; url = null; render(false); });
  }
  for (const b of el.querySelectorAll('#widths button')) {
    b.addEventListener('click', () => {
      frame.setWidth(b.dataset.width);
      for (const other of el.querySelectorAll('#widths button')) other.setAttribute('aria-pressed', String(other === b));
    });
  }

  $('#save').addEventListener('click', async () => {
    $('#save').disabled = true;
    $('#save').textContent = 'Saving…';
    try {
      await repo.commit({ 'theme.html': working }, 'Change the design');
    } catch (error) {
      $('#save').textContent = 'Save design';
      $('#save').disabled = false;
      return showError(error);
    }
    $('#save').textContent = 'Save design';
    saved = working;
    checked = false;
    render();
    toast('Design saved. Your blog shows it in about a minute.');
  });
  $('#discard').addEventListener('click', () => { working = saved; checked = false; render(); });

  $('#copy-prompt').addEventListener('click', () => {
    const mode = el.querySelector('input[name=mode]:checked').value;
    const prompt = buildPrompt({ mode, theme: mode === 'change' ? working : app.themes.paper, wish: $('#wish').value });
    copy(prompt, 'Instructions copied. Paste them into your AI chat.');
  });
  const useSource = (source) => {
    if (!source.trim()) return toast('Paste your AI’s answer first.');
    working = cleanThemeSource(source);
    checked = true;
    url = null;
    render(false);
    $('#check').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  $('#try').addEventListener('click', () => useSource($('#paste').value));
  $('#upload').addEventListener('click', () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.html,text/html' });
    input.addEventListener('change', async () => input.files[0] && useSource(await input.files[0].text()));
    input.click();
  });
  $('#download').addEventListener('click', () => {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([working], { type: 'text/html' })), download: 'theme.html' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  render(false);
  return () => frame.destroy();
}

function expandHex(value) {
  return /^#[0-9a-f]{3}$/i.test(value) ? `#${[...value.slice(1)].map((c) => c + c).join('')}` : value.slice(0, 7);
}

export async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  toast(message);
}
