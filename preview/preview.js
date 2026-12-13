// Theme playground: renders a theme on the starter's sample posts, entirely in the browser.
// It uses the same core modules as the builder, so what you see here is what gets published.
// This is the seed of the blog app's theme screen.

import { parseTheme, validateTheme, updateSetting, cleanThemeSource } from '../core/theme.js';
import { buildSite } from '../core/site.js';
import { renderPage } from '../core/render.js';
import { buildSearchIndex } from '../core/search.js';
import { imageSize } from '../core/images.js';
import { buildPrompt, problemsForAI } from '../core/prompt.js';
import { escapeHtml } from '../core/util.js';

const $ = (selector) => document.querySelector(selector);
const FONT_STACKS = {
  'System sans-serif': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  'System serif': 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif',
  'Classic serif': 'Georgia, "Times New Roman", serif',
  Humanist: 'Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif',
  Rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT", Calibri, sans-serif',
  Monospace: 'ui-monospace, "SF Mono", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace',
};

// Runs inside the sandboxed preview. Links are reported to this page instead of being
// followed, the scroll position is reported so a re-render can keep it, and "ready" is sent
// once fonts and images are in, so the new frame is only shown when it is complete.
const frameScript = (scrollTop) => `<script>
(function () {
  document.addEventListener('click', function (event) {
    var a = event.target.closest && event.target.closest('a[href]');
    if (!a) return;
    event.preventDefault();
    parent.postMessage({ type: 'preview-navigate', href: a.getAttribute('href') }, '*');
  });
  var waiting = false;
  addEventListener('scroll', function () {
    if (waiting) return;
    waiting = true;
    setTimeout(function () { waiting = false; parent.postMessage({ type: 'preview-scroll', y: scrollY }, '*'); }, 100);
  });
  addEventListener('load', function () {
    scrollTo(0, ${scrollTop});
    var timeout = new Promise(function (resolve) { setTimeout(resolve, 600); });
    // Only pictures on screen matter; lazy ones further down won't load until scrolled to.
    var onScreen = Array.prototype.filter.call(document.images, function (img) {
      var box = img.getBoundingClientRect();
      return box.bottom > 0 && box.top < innerHeight;
    });
    var images = onScreen.map(function (img) { return img.decode ? img.decode().catch(function () {}) : null; });
    var complete = Promise.all([document.fonts.ready].concat(images));
    Promise.race([complete, timeout]).then(function () {
      scrollTo(0, ${scrollTop});
      setTimeout(function () { parent.postMessage({ type: 'preview-ready' }, '*'); }, 0);
    });
  });
})();
<\/script>`;

const state = { source: '', kind: 'home', url: null, starter: 'paper', themes: {}, width: '', scrollTop: 0, shownUrl: null };
const frames = { current: null, pending: null };
const sample = await (await fetch('./sample-content.json')).json();
const basePath = new URL('../starter/', location.href).pathname; // sample images live in starter/images
const site = buildSite({ ...sample, siteUrl: new URL(basePath, location.href).href, basePath });
const searchIndexJson = JSON.stringify(buildSearchIndex(site.posts));

for (const name of sample.themes) {
  state.themes[name] = await (await fetch(`../themes/${name}.html`)).text();
}

// The preview frame is sandboxed (a theme's scripts must not reach this page), and a
// sandboxed frame can't load files from localhost. So the sample images are inlined.
const inlineImages = {};
const imageSizes = {};
for (const name of sample.images) {
  const blob = await (await fetch(`${basePath}images/${name}`)).blob();
  const size = imageSize(new Uint8Array(await blob.arrayBuffer()));
  if (size) imageSizes[`${basePath}images/${name}`] = size;
  inlineImages[`${basePath}images/${name}`] = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}
const withInlineImages = (html) => html.replace(/(src|href)="([^"]+)"/g, (m, attr, url) => (inlineImages[url] ? `${attr}="${inlineImages[url]}"` : m));

// ---- Rendering -------------------------------------------------------------------------

function currentRoute() {
  if (state.url) {
    const route = site.routes.find((r) => r.url === state.url);
    if (route) return route;
  }
  const preferred = { post: '/posts/formatting-test/', page: '/about/' }[state.kind];
  return site.routes.find((r) => r.kind === state.kind && (!preferred || r.url.endsWith(preferred)))
    || site.routes.find((r) => r.kind === state.kind);
}

function render() {
  const result = validateTheme(state.source, { search: site.config.search });
  showProblems(result);
  showSettings();
  // Like the builder: a theme with errors is not used. Show the default theme instead.
  const theme = parseTheme(result.ok ? state.source : state.themes.paper);
  const route = currentRoute();
  let html;
  try {
    html = renderPage(theme, route, site, { searchIndexJson, imageSizes });
  } catch (error) {
    html = `<p style="font:16px sans-serif;padding:2rem">The theme couldn't be rendered: ${escapeHtml(error.message)}</p>`;
  }
  // Same page again (new theme or setting): keep the scroll position. Another page: start at the top.
  if (route.url !== state.shownUrl) state.scrollTop = 0;
  state.shownUrl = route.url;
  showInFrame(withInlineImages(html).replace('</body>', `${frameScript(state.scrollTop)}</body>`));
  for (const button of document.querySelectorAll('#pages button')) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === route.kind));
  }
}

/**
 * Loads the page into a new, invisible frame on top of the old one and swaps them only
 * when the new one is complete. Replacing a frame's content directly would show a blank
 * frame, missing images and fallback fonts for a moment.
 */
function showInFrame(html) {
  frames.pending?.remove();
  const frame = document.createElement('iframe');
  frame.title = 'Theme preview';
  frame.sandbox = 'allow-scripts allow-popups';
  frame.className = 'pending';
  frame.style.width = state.width;
  frame.srcdoc = html;
  $('#frame-wrap').append(frame);
  frames.pending = frame;
  setTimeout(() => reveal(frame), 2000); // never wait longer than this
}

function reveal(frame) {
  if (frames.pending !== frame) return;
  frame.classList.remove('pending');
  frames.current?.remove();
  frames.current = frame;
  frames.pending = null;
}

function showProblems(result) {
  const list = [...result.errors, ...result.warnings];
  const box = $('#problems');
  if (!list.length) {
    box.innerHTML = '<div class="problem ok"><strong>All good</strong><p>This theme has no problems.</p></div>';
  } else {
    const fallback = result.ok ? '' : '<div class="problem error"><p>Because of this, the preview shows the default theme. Your blog would keep its last working theme.</p></div>';
    box.innerHTML = list.map((p) => `
      <div class="problem ${p.level}">
        <strong>${p.level === 'error' ? 'Problem' : 'Check'}</strong>
        <p>${escapeHtml(p.message)}</p>
        <p class="fix">${escapeHtml(p.fix)}</p>
      </div>`).join('') + fallback;
  }
  const copy = $('#copy-problems');
  copy.hidden = !list.length;
  copy.onclick = () => copyText(problemsForAI(result), 'Problems copied. Paste them into your AI chat.');
}

function showSettings() {
  const { settings } = parseTheme(state.source);
  const box = $('#settings');
  if (!settings.length) {
    box.innerHTML = '<p class="empty">This theme has no Quick settings.</p>';
    return;
  }
  box.replaceChildren(...settings.map((setting) => {
    const row = document.createElement('label');
    row.className = 'setting';
    row.innerHTML = `<span>${escapeHtml(setting.label)}</span>`;
    let input;
    if (setting.type === 'color') {
      input = Object.assign(document.createElement('input'), { type: 'color', value: expandHex(setting.value) });
    } else if (setting.type === 'font') {
      input = document.createElement('select');
      const options = { 'Theme default': setting.value, ...FONT_STACKS };
      for (const [label, value] of Object.entries(options)) {
        input.append(new Option(label, value, false, value === setting.value));
      }
    } else {
      input = Object.assign(document.createElement('input'), { type: 'text', value: setting.value });
    }
    input.addEventListener('change', () => {
      state.source = updateSetting(state.source, setting.name, input.value);
      render();
    });
    row.append(input);
    return row;
  }));
}

function expandHex(value) {
  return /^#[0-9a-f]{3}$/i.test(value) ? `#${[...value.slice(1)].map((c) => c + c).join('')}` : value.slice(0, 7);
}

// ---- Choosing a theme ------------------------------------------------------------------

function useTheme(source, starter = null) {
  state.source = cleanThemeSource(source);
  state.starter = starter;
  for (const button of document.querySelectorAll('#starter-themes button')) {
    button.setAttribute('aria-pressed', String(button.dataset.theme === starter));
  }
  render();
}

for (const name of sample.themes) {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
  button.dataset.theme = name;
  button.addEventListener('click', () => useTheme(state.themes[name], name));
  $('#starter-themes').append(button);
}

async function useFile(file) {
  if (file) useTheme(await file.text());
}
$('#file').addEventListener('change', (event) => useFile(event.target.files[0]));
const drop = $('#drop');
drop.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (event) => {
  event.preventDefault();
  drop.classList.remove('over');
  useFile(event.dataTransfer.files[0]);
});
$('#apply-paste').addEventListener('click', () => useTheme($('#paste').value));

// ---- Navigation inside the preview ---------------------------------------------------------

for (const button of document.querySelectorAll('#pages button')) {
  button.addEventListener('click', () => {
    state.kind = button.dataset.kind;
    state.url = null;
    render();
  });
}
for (const button of document.querySelectorAll('.widths button')) {
  button.addEventListener('click', () => {
    state.width = button.dataset.width ? `${button.dataset.width}px` : '';
    for (const frame of $('#frame-wrap').children) frame.style.width = state.width;
    for (const b of document.querySelectorAll('.widths button')) b.setAttribute('aria-pressed', String(b === button));
  });
}
window.addEventListener('message', (event) => {
  const type = event.data?.type;
  if (type === 'preview-ready' && event.source === frames.pending?.contentWindow) {
    reveal(frames.pending);
    return;
  }
  if (event.source !== frames.current?.contentWindow) return;
  if (type === 'preview-scroll') {
    state.scrollTop = Number(event.data.y) || 0;
    return;
  }
  if (type !== 'preview-navigate') return;
  const href = event.data.href;
  if (/^(https?:|mailto:)/.test(href) && !href.startsWith(location.origin)) {
    window.open(href, '_blank', 'noopener');
    return;
  }
  const path = new URL(href, location.href).pathname;
  const route = site.routes.find((r) => r.url === path) || site.routes.find((r) => r.kind === 'not-found');
  state.kind = route.kind;
  state.url = route.url;
  render();
});

// ---- Prompt and download ---------------------------------------------------------------

$('#copy-prompt').addEventListener('click', () => {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const prompt = buildPrompt({ mode, theme: mode === 'change' ? state.source : state.themes.paper, wish: $('#wish').value });
  copyText(prompt, 'Prompt copied. Paste it into your AI chat.');
});
$('#download').addEventListener('click', () => {
  const link = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([state.source], { type: 'text/html' })),
    download: 'theme.html',
  });
  link.click();
  URL.revokeObjectURL(link.href);
});

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2200);
}

useTheme(state.themes.paper, 'paper');
