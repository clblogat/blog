// Built-in search. The theme only places {{{search}}} and styles it; the builder
// provides the box, the index (search.json) and the small script below.

import { escapeHtml, htmlToText } from './util.js';

export const STRINGS = {
  en: { placeholder: 'Search…', label: 'Search this blog', empty: 'No posts found', notFound: 'Page not found', notFoundText: 'This page doesn\'t exist (anymore).', home: 'Go to the home page' },
  de: { placeholder: 'Suchen…', label: 'Diesen Blog durchsuchen', empty: 'Keine Beiträge gefunden', notFound: 'Seite nicht gefunden', notFoundText: 'Diese Seite gibt es nicht (mehr).', home: 'Zur Startseite' },
  fr: { placeholder: 'Rechercher…', label: 'Rechercher dans ce blog', empty: 'Aucun article trouvé', notFound: 'Page introuvable', notFoundText: 'Cette page n\'existe pas (ou plus).', home: 'Retour à l\'accueil' },
  es: { placeholder: 'Buscar…', label: 'Buscar en este blog', empty: 'No se encontraron entradas', notFound: 'Página no encontrada', notFoundText: 'Esta página no existe (o ya no existe).', home: 'Ir a la página principal' },
};

export function strings(language = 'en') {
  return STRINGS[String(language).slice(0, 2).toLowerCase()] || STRINGS.en;
}

/** The HTML that replaces {{{search}}}. */
export function searchBoxHtml({ indexUrl, language }) {
  const s = strings(language);
  return `<form class="search" role="search" data-search-index="${escapeHtml(indexUrl)}" data-empty="${escapeHtml(s.empty)}">`
    + `<input class="search-input" type="search" name="q" placeholder="${escapeHtml(s.placeholder)}" aria-label="${escapeHtml(s.label)}" autocomplete="off" spellcheck="false">`
    + '<ol class="search-results" aria-live="polite"></ol>'
    + '</form>';
}

/** search.json: one short record per post. Keys are short to keep the file small. */
export function buildSearchIndex(posts) {
  return posts.map((post) => ({
    t: post.title,
    u: post.url,
    d: post.date,
    g: post.tags.map((tag) => tag.name),
    e: post.excerpt,
    x: htmlToText(post.content),
  }));
}

/**
 * The browser script. Written as a normal function so it is easy to read and test;
 * SEARCH_SCRIPT below wraps it so it runs once the page has loaded.
 */
export function searchScript() {
  const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const forms = Array.from(document.querySelectorAll('form.search[data-search-index]'));
  if (!forms.length) return;

  let loading = null;
  function load(form) {
    if (!loading) {
      const inline = document.getElementById('search-index');
      const data = inline
        ? Promise.resolve(JSON.parse(inline.textContent))
        : fetch(form.dataset.searchIndex).then((r) => r.json());
      loading = data.then((posts) => posts.map((p) => ({
        ...p,
        title: fold(p.t),
        tags: fold(p.g.join(' ')),
        all: fold([p.t, p.g.join(' '), p.e, p.x].join(' ')),
      })));
    }
    return loading;
  }

  function search(index, query) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return index
      .filter((p) => words.every((w) => p.all.includes(w)))
      .map((p, order) => ({
        p,
        order,
        score: words.reduce((s, w) => s + (p.title.includes(w) ? 10 : 0) + (p.tags.includes(w) ? 5 : 0), 0),
      }))
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, 10)
      .map((r) => r.p);
  }

  for (const form of forms) {
    const input = form.querySelector('.search-input');
    const list = form.querySelector('.search-results');
    const links = () => Array.from(list.querySelectorAll('a'));

    const show = (results) => {
      list.replaceChildren();
      if (!input.value.trim()) return;
      if (!results.length) {
        const li = document.createElement('li');
        li.className = 'search-empty';
        li.textContent = form.dataset.empty;
        list.append(li);
        return;
      }
      for (const r of results) {
        const li = document.createElement('li');
        li.className = 'search-result';
        const a = document.createElement('a');
        a.href = r.u;
        a.textContent = r.t;
        const time = document.createElement('time');
        time.textContent = r.d;
        li.append(a, ' ', time);
        list.append(li);
      }
    };

    input.addEventListener('focus', () => load(form));
    input.addEventListener('input', () => load(form).then((index) => show(search(index, input.value))));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const first = links()[0];
      if (first) first.click();
    });
    form.addEventListener('keydown', (event) => {
      const all = links();
      const at = all.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        input.value = '';
        show([]);
        input.focus();
      } else if (event.key === 'ArrowDown' && all.length) {
        event.preventDefault();
        all[Math.min(at + 1, all.length - 1)].focus();
      } else if (event.key === 'ArrowUp' && at !== -1) {
        event.preventDefault();
        if (at === 0) input.focus();
        else all[at - 1].focus();
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const typing = target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName);
    if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      forms[0].querySelector('.search-input').focus();
    }
  });
}

export const SEARCH_SCRIPT = `/* Blog search, added by the builder. */
(function () {
  const run = ${searchScript.toString()};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
`;
