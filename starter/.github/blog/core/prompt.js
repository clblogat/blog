// The "Copy prompt for your AI" text, and the "Copy problems for your AI" text.
// The specification itself comes from docs/THEME_SPEC.md (generated into spec-text.js).

import { THEME_HEADER, MINIMAL_THEME } from './spec-text.js';

const RULES = `Your answer:
- Return the complete theme.html in ONE \`\`\`html code block. Leave nothing out and don't use "..." placeholders.
- Start the file with the specification above as an HTML comment (<!-- ... -->), unchanged.
- Include all six templates: layout, home, post, page, tag, not-found.
- Put {{{search}}} in the layout. Use three braces for content, body, intro, icon and search.
- Start the CSS with a :root { } block of labelled variables (/* Label */) for the colors and fonts, and use them everywhere.
- No JavaScript frameworks and no external images. Fonts: system fonts or fonts.bunny.net.
- It must look good on a phone, have readable contrast and support dark mode.`;

/**
 * @param {object} options
 * @param {'new'|'change'} options.mode  start a new theme, or change the current one
 * @param {string} options.theme          'change': the current theme; 'new': an example theme
 * @param {string} [options.wish]         what the person wants; left as a blank to fill in if empty
 */
export function buildPrompt({ mode = 'new', theme = '', wish = '' }) {
  const blank = wish.trim() || '___';
  const intro = `I'm designing the look of my personal blog and need ONE file called theme.html.

How my blog works: my posts are Markdown files. A builder turns them into web pages using theme.html, which holds the CSS and a few Mustache templates. The builder already takes care of <head>, SEO, the RSS feed, search and all URLs. Here is the complete specification:

<!--
${THEME_HEADER}
-->

The smallest valid theme looks like this:

\`\`\`html
${MINIMAL_THEME}
\`\`\``;

  if (mode === 'change') {
    return `${intro}

This is my current theme.html:

\`\`\`html
${theme.trim()}
\`\`\`

Please change it like this: ${blank}
Keep everything else working.
(If I attached a screenshot, use it as inspiration.)

${RULES}
`;
  }

  return `${intro}

Here is a complete example theme. Use it to see how the parts fit together, but design something new:

\`\`\`html
${stripHeader(theme).trim()}
\`\`\`

I want my blog to feel like: ${blank}
(If I attached a screenshot of a site I like, use it as inspiration.)

${RULES}
`;
}

/** Text to paste into the chat AI when the theme has problems. */
export function problemsForAI({ errors = [], warnings = [] }) {
  const all = [...errors, ...warnings];
  if (!all.length) return '';
  const list = all.map((p, i) => `${i + 1}. ${p.message} Fix: ${p.fix}`).join('\n');
  return `My blog theme (theme.html) has these problems:\n${list}\n\nPlease fix them and send me the complete corrected theme.html in one code block.`;
}

/** Removes the specification comment from the top of a theme (it is already in the prompt). */
export function stripHeader(theme) {
  return String(theme).replace(/^\s*<!--\s*THEME FILE[\s\S]*?-->\s*/, '');
}
