import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTheme, validateTheme, readSettings, updateSetting } from '../core/theme.js';
import { MINIMAL_THEME } from '../core/spec-text.js';

const codes = (result) => [...result.errors, ...result.warnings].map((p) => p.code);
const errorCodes = (result) => result.errors.map((p) => p.code);

test('the smallest theme from the spec is valid', () => {
  const result = validateTheme(MINIMAL_THEME, { search: false });
  assert.equal(result.ok, true);
  assert.deepEqual(errorCodes(result), []);
});

test('every starter theme is valid without warnings', () => {
  for (const name of ['paper', 'notebook', 'magazine']) {
    const result = validateTheme(readFileSync(new URL(`../themes/${name}.html`, import.meta.url), 'utf8'));
    assert.deepEqual(codes(result), [], `${name}: ${JSON.stringify([...result.errors, ...result.warnings], null, 2)}`);
  }
});

test('missing post template is an error in plain language', () => {
  const result = validateTheme('<template id="home">{{#posts}}{{title}}{{/posts}}</template>', { search: false });
  assert.equal(result.ok, false);
  assert.deepEqual(errorCodes(result), ['no-post']);
  assert.match(result.errors[0].message, /no post page/);
  assert.match(result.errors[0].fix, /<template id="post">/);
});

test('{{content}} with two braces is an error', () => {
  const theme = '<template id="home">x</template><template id="post">{{content}}</template>';
  const result = validateTheme(theme, { search: false });
  assert.deepEqual(errorCodes(result), ['escaped-content']);
  assert.match(result.errors[0].fix, /\{\{\{content\}\}\}/);
});

test('post template without content is an error', () => {
  const result = validateTheme('<template id="home">x</template><template id="post"><h1>{{title}}</h1></template>', { search: false });
  assert.deepEqual(errorCodes(result), ['no-content']);
});

test('an unclosed section names the section and the template', () => {
  const theme = '<template id="home">{{#posts}}<a href="{{url}}">{{title}}</a></template><template id="post">{{{content}}}</template>';
  const result = validateTheme(theme, { search: false });
  assert.deepEqual(errorCodes(result), ['unclosed-section']);
  assert.match(result.errors[0].message, /"home" template, \{\{#posts\}\} is opened but never closed/);
});

test('layout without {{{body}}} is an error', () => {
  const theme = `${MINIMAL_THEME}<template id="layout"><header>{{blog.title}}</header></template>`;
  assert.deepEqual(errorCodes(validateTheme(theme, { search: false })), ['no-body']);
});

test('unknown variables get a suggestion', () => {
  const theme = `<template id="home">{{site.title}} {{#posts}}{{post_title}} {{summary}}{{/posts}}</template>
    <template id="post">{{{content}}} {{titel}}</template>`;
  const result = validateTheme(theme, { search: false });
  const fixes = result.warnings.filter((w) => w.code === 'unknown-variable').map((w) => w.fix);
  assert.equal(result.ok, true);
  assert.match(fixes[0], /\{\{blog\.title\}\}/);
  assert.match(fixes[1], /\{\{title\}\}/);
  assert.match(fixes[2], /\{\{excerpt\}\}/);
  assert.match(fixes[3], /\{\{title\}\}/);
});

test('section fields are only known inside their section', () => {
  const inside = validateTheme('<template id="home">{{#blog.nav}}{{label}}{{/blog.nav}}</template><template id="post">{{{content}}}</template>', { search: false });
  assert.deepEqual(codes(inside).filter((c) => c === 'unknown-variable'), []);
  const outside = validateTheme('<template id="home">{{label}}</template><template id="post">{{{content}}}</template>', { search: false });
  assert.deepEqual(codes(outside).filter((c) => c === 'unknown-variable'), ['unknown-variable']);
});

test('search warning only when search is on', () => {
  assert.ok(codes(validateTheme(MINIMAL_THEME, { search: true })).includes('no-search'));
  assert.ok(!codes(validateTheme(MINIMAL_THEME, { search: false })).includes('no-search'));
});

test('a theme pasted with a code fence and <html> tags still works', () => {
  const pasted = '```html\n<!DOCTYPE html><html><head><title>x</title><style>body{}</style></head><body>\n'
    + '<template id="home">{{blog.title}}</template><template id="post">{{{content}}}</template>\n</body></html>\n```';
  const result = validateTheme(pasted, { search: false });
  assert.equal(result.ok, true);
  assert.ok(codes(result).includes('document-tags'));
  assert.equal(result.theme.head, '<style>body{}</style>');
});

test('the header comment does not confuse the parser', () => {
  const paper = readFileSync(new URL('../themes/paper.html', import.meta.url), 'utf8');
  const theme = parseTheme(paper);
  assert.deepEqual(Object.keys(theme.templates).sort(), ['home', 'layout', 'not-found', 'page', 'post', 'tag']);
  assert.ok(!theme.head.includes('THEME FILE'));
  assert.ok(theme.head.startsWith('<style>'));
});

test('quick settings are read and updated without touching anything else', () => {
  const source = `<!-- a comment with :root { } and <style> inside -->
<style>
  :root {
    --background: #ffffff;  /* Background */
    --accent: #0055cc;      /* Links */
    --font-text: Georgia, serif;  /* Text font */
    --unlabelled: 3px;
  }
  a { color: var(--accent); }
</style>`;
  assert.deepEqual(readSettings(source), [
    { name: '--background', value: '#ffffff', label: 'Background', type: 'color' },
    { name: '--accent', value: '#0055cc', label: 'Links', type: 'color' },
    { name: '--font-text', value: 'Georgia, serif', label: 'Text font', type: 'font' },
  ]);
  const updated = updateSetting(source, '--accent', '#ff0000');
  assert.equal(updated, source.replace('#0055cc', '#ff0000'));
});
