// Reads the front matter block at the top of a post:
//
//   ---
//   title: Hello world
//   date: 2026-12-13
//   tags: [thinking, meta]
//   draft: true
//   ---
//
// Only the small part of YAML that posts need: `key: value`, quoted strings,
// booleans, `[a, b]` lists and `- item` lists. No dependency needed.

export function parseFrontMatter(source) {
  const text = String(source).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const match = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!match) return { data: {}, body: text };

  const data = {};
  let listKey = null;
  for (const line of match[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = line.match(/^\s+-\s+(.*)$/) || line.match(/^-\s+(.*)$/);
    if (item && listKey) {
      data[listKey].push(parseScalar(item[1]));
      continue;
    }
    const pair = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!pair) continue;
    const [, key, raw] = pair;
    const value = stripComment(raw).trim();
    if (value === '') {
      data[key] = [];
      listKey = key;
    } else {
      data[key] = parseValue(value);
      listKey = null;
    }
  }
  return { data, body: text.slice(match[0].length) };
}

/**
 * The reverse: writes front matter plus body. Empty values are left out, the usual keys
 * come first in a fixed order, any other keys are kept as they were.
 */
export function stringifyFrontMatter(data, body = '') {
  const order = ['title', 'date', 'tags', 'description', 'cover', 'cover_alt', 'draft'];
  const keys = [...order.filter((k) => k in data), ...Object.keys(data).filter((k) => !order.includes(k))];
  const lines = [];
  for (const key of keys) {
    const value = data[key];
    if (value === '' || value == null || value === false || (Array.isArray(value) && !value.length)) continue;
    if (Array.isArray(value)) lines.push(`${key}: [${value.map(formatScalar).join(', ')}]`);
    else lines.push(`${key}: ${formatScalar(value)}`);
  }
  return `---\n${lines.join('\n')}\n---\n\n${String(body).replace(/^\n+/, '')}`;
}

function formatScalar(value) {
  if (value === true || value === false || typeof value === 'number') return String(value);
  const text = String(value);
  const needsQuotes = /^[\s"'[{>|*&!%@`-]|[:#,\]]|\s$|^(true|false|null|yes|no)$/i.test(text);
  return needsQuotes ? JSON.stringify(text) : text;
}

function stripComment(raw) {
  // "true   # not published" → "true", but keep # inside quotes.
  if (/^\s*["']/.test(raw)) return raw;
  return raw.replace(/\s+#.*$/, '');
}

function parseValue(value) {
  if (value.startsWith('[') && value.endsWith(']')) {
    return value
      .slice(1, -1)
      .split(',')
      .map((part) => parseScalar(part.trim()))
      .filter((part) => part !== '');
  }
  return parseScalar(value);
}

function parseScalar(value) {
  const v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}
