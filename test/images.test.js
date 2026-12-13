import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imageSize, addImageSizes } from '../core/images.js';
import { buildSite } from '../core/site.js';
import { parseTheme } from '../core/theme.js';
import { renderPage } from '../core/render.js';
import { MINIMAL_THEME } from '../core/spec-text.js';

const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n) => [n & 255, (n >>> 8) & 255];
const be16 = (n) => [(n >>> 8) & 255, n & 255];
const le24 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

test('PNG', () => {
  const png = bytes([0x89], 'PNG\r\n\x1a\n', be32(13), 'IHDR', be32(1200), be32(800), [8, 6, 0, 0, 0]);
  assert.deepEqual(imageSize(png), { width: 1200, height: 800 });
});

test('GIF', () => {
  assert.deepEqual(imageSize(bytes('GIF89a', le16(320), le16(200), [0, 0, 0, 0])), { width: 320, height: 200 });
});

test('JPEG, skipping an APP0 segment', () => {
  const app0 = [0xff, 0xe0, ...be16(16), ...bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0])];
  const sof = [0xff, 0xc0, ...be16(17), 8, ...be16(768), ...be16(1024), 3];
  assert.deepEqual(imageSize(bytes([0xff, 0xd8], app0, sof, new Array(12).fill(0))), { width: 1024, height: 768 });
});

test('WebP (extended)', () => {
  const webp = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0, 0, 0, 0], le24(1599), le24(899));
  assert.deepEqual(imageSize(webp), { width: 1600, height: 900 });
});

test('SVG: attributes first, then viewBox', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.deepEqual(imageSize(enc('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32" viewBox="0 0 10 5"></svg>')), { width: 64, height: 32 });
  assert.deepEqual(imageSize(enc('<?xml version="1.0"?>\n<svg viewBox="0 0 1600 900"></svg>')), { width: 1600, height: 900 });
  assert.deepEqual(imageSize(readFileSync(new URL('../starter/images/dawn.svg', import.meta.url))), { width: 1600, height: 900 });
  assert.equal(imageSize(enc('not an image at all')), null);
});

test('addImageSizes only fills in missing sizes', () => {
  const sizes = { '/images/a.jpg': { width: 10, height: 5 } };
  assert.equal(addImageSizes('<img src="/images/a.jpg" alt="">', sizes), '<img width="10" height="5" src="/images/a.jpg" alt="">');
  assert.equal(addImageSizes('<img width="3" src="/images/a.jpg">', sizes), '<img width="3" src="/images/a.jpg">');
  assert.equal(addImageSizes('<img src="/images/other.jpg">', sizes), '<img src="/images/other.jpg">');
});

test('rendered pages reserve space for images and scrollbars', () => {
  const site = buildSite({
    config: { title: 'T' },
    posts: [{ path: 'posts/2026-01-01-a.md', source: '---\ntitle: A\n---\n![x](images/a.jpg)\n' }],
    siteUrl: 'https://x.github.io/blog/',
  });
  const route = site.routes.find((r) => r.kind === 'post');
  const html = renderPage(parseTheme(MINIMAL_THEME), route, site, { imageSizes: { '/blog/images/a.jpg': { width: 800, height: 600 } } });
  assert.match(html, /<img width="800" height="600" src="\/blog\/images\/a.jpg"/);
  assert.match(html, /html\{scrollbar-gutter:stable\}/);
  assert.match(html, /@view-transition\{navigation:auto\}/);
});

test('color-scheme hint follows the theme', () => {
  const site = buildSite({ config: {}, siteUrl: 'https://x.github.io/' });
  const scheme = (css) => renderPage(parseTheme(`<style>${css}</style>${MINIMAL_THEME}`), site.routes[0], site).match(/<meta name="color-scheme" content="([^"]+)">/)?.[1];
  assert.equal(scheme('body{color:#000}'), undefined);
  assert.equal(scheme('@media (prefers-color-scheme: dark) { body { color: #fff } }'), 'light dark');
  assert.equal(scheme('html { color-scheme: dark; }'), 'dark');
});
