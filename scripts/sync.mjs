// Keeps the generated files in step with their sources. Run: npm run sync
//
//   docs/THEME_SPEC.md   → core/spec-text.js, the header comment of every theme, starter/AGENTS.md
//   themes/paper.html    → core/default-theme.html, starter/theme.html
//   core/                → starter/.github/blog/core/   (the builder in the user's repo)
//   starter/ content     → preview/sample-content.json
//   node_modules         → vendor/                      (marked + mustache for the browser)
//   starter/             → app/starter-files.json       (what "create my blog" copies)

import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
  console.log('  wrote', path);
};

// 1. Spec → spec-text.js
const spec = read('docs/THEME_SPEC.md');
const header = spec.match(/<!-- BEGIN THEME HEADER -->\s*```text\n([\s\S]*?)\n```\s*<!-- END THEME HEADER -->/)?.[1];
const minimal = spec.match(/## 10\.[^\n]*\n+```html\n([\s\S]*?)\n```/)?.[1];
if (!header || !minimal) throw new Error('Could not find the header or the smallest theme in docs/THEME_SPEC.md');
if (header.includes('-->')) throw new Error('The header must not contain "-->"');
write('core/spec-text.js', `// Generated from docs/THEME_SPEC.md by scripts/sync.mjs. Do not edit by hand.

export const THEME_HEADER = ${JSON.stringify(header)};

export const MINIMAL_THEME = ${JSON.stringify(minimal)};
`);

// 2. Header comment → every theme
const headerComment = `<!--\n${header}\n-->`;
for (const file of readdirSync(join(root, 'themes')).filter((f) => f.endsWith('.html'))) {
  const path = `themes/${file}`;
  const source = read(path);
  const updated = /^\s*<!--\s*THEME FILE/.test(source)
    ? source.replace(/^\s*<!--\s*THEME FILE[\s\S]*?-->/, headerComment)
    : `${headerComment}\n\n${source.trimStart()}`;
  if (updated !== source) write(path, updated);
}

// 3. Default theme
const paper = read('themes/paper.html');
write('core/default-theme.html', paper);
write('starter/theme.html', paper);

// 4. Core → the builder in the starter repo
const builderCore = 'starter/.github/blog/core';
rmSync(join(root, builderCore), { recursive: true, force: true });
for (const file of readdirSync(join(root, 'core'))) {
  mkdirSync(join(root, builderCore), { recursive: true });
  copyFileSync(join(root, 'core', file), join(root, builderCore, file));
}
console.log('  copied core/ →', builderCore);

// 5. AGENTS.md for coding agents in the user's repo
write('starter/AGENTS.md', `# Notes for coding agents

This repository is a personal blog published to GitHub Pages.

- \`posts/*.md\`: one Markdown file per post, with front matter (\`title\`, \`date\`, optional \`tags\`, \`description\`, \`cover\`, \`cover_alt\`, \`draft\`). The file name \`2026-12-13-my-post.md\` becomes \`/posts/my-post/\`.
- \`pages/*.md\`: standalone pages such as About. \`about.md\` becomes \`/about/\`.
- \`images/\`: pictures, referenced from Markdown as \`images/name.jpg\`.
- \`blog.json\`: title, description, intro, author, avatar, icon, language, search, nav, links.
- \`theme.html\`: **the only file that controls the design.** Change the look here and nowhere else.
- \`.github/blog/\`: the builder (Node). Normally no need to touch it. Build locally: \`npm ci --prefix .github/blog && node .github/blog/build.mjs\` → \`_site/\`.

## The theme contract

This is the comment at the top of \`theme.html\`:

\`\`\`text
${header}
\`\`\`

Rules of thumb:
- Keep the structure of \`theme.html\`: header comment → optional \`<link>\` → \`<style>\` (Quick settings \`:root\` block first) → templates.
- Never write \`<html>\`, \`<head>\` or \`<body>\`; the builder adds them together with SEO tags, the feed and search.
- After changing the theme, run the build and check that it reports no theme problems.
`);

// 6. Sample content for the offline preview
const list = (dir) => existsSync(join(root, dir))
  ? readdirSync(join(root, dir)).filter((f) => f.endsWith('.md')).sort().map((f) => ({ path: `${dir.replace('starter/', '')}/${f}`, source: read(`${dir}/${f}`) }))
  : [];
write('preview/sample-content.json', JSON.stringify({
  config: JSON.parse(read('starter/blog.json')),
  posts: list('starter/posts'),
  pages: list('starter/pages'),
  images: readdirSync(join(root, 'starter/images')).filter((f) => !f.startsWith('.')).sort(),
  themes: readdirSync(join(root, 'themes')).filter((f) => f.endsWith('.html')).map((f) => f.replace('.html', '')),
}, null, 2));

// 7. Browser copies of the two dependencies (used by preview/ and app/)
mkdirSync(join(root, 'vendor'), { recursive: true });
copyFileSync(join(root, 'node_modules/marked/lib/marked.esm.js'), join(root, 'vendor/marked.esm.js'));
copyFileSync(join(root, 'node_modules/mustache/mustache.mjs'), join(root, 'vendor/mustache.mjs'));
rmSync(join(root, 'preview/vendor'), { recursive: true, force: true });
console.log('  copied marked + mustache → vendor/');

// 8. The starter repo as one file, so the app can "create a blog" from it.
//    files: everything the person owns. builderFiles: the platform's builder (paths only).
const walk = (dir) => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const path = `${dir}/${entry.name}`;
  if (entry.name === 'node_modules' || entry.name === '.DS_Store') return [];
  return entry.isDirectory() ? walk(path) : [path];
});
const starterFiles = {};
const builder = {};
for (const path of walk('starter')) {
  const rel = path.slice('starter/'.length);
  if (rel.startsWith('.github/blog/')) { builder[rel] = read(path); continue; }
  if (/\.(png|jpe?g|gif|webp)$/i.test(rel)) {
    const type = rel.endsWith('.png') ? 'png' : rel.endsWith('.gif') ? 'gif' : rel.endsWith('.webp') ? 'webp' : 'jpeg';
    starterFiles[rel] = `data:image/${type};base64,${readFileSync(join(root, path)).toString('base64')}`;
  } else {
    starterFiles[rel] = read(path);
  }
}
// files: what the person owns. builder: the platform's builder (committed into new GitHub blogs).
write('app/starter-files.json', JSON.stringify({ files: starterFiles, builder, builderFiles: Object.keys(builder).sort() }, null, 1));
