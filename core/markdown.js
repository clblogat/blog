// Markdown → HTML with `marked`, plus two things a non-technical writer expects
// to "just work": image and link paths relative to the repo, and lazy images.

import { Marked } from 'marked';
import { escapeHtml } from './util.js';

/**
 * @param {(href: string) => string} rewriteUrl  maps a URL written in Markdown to its final URL
 */
export function createMarkdown(rewriteUrl = (href) => href) {
  const md = new Marked({ gfm: true });
  md.use({
    walkTokens(token) {
      if ((token.type === 'link' || token.type === 'image') && token.href) {
        token.href = rewriteUrl(token.href);
      }
    },
    renderer: {
      image({ href, title, text }) {
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${titleAttr} loading="lazy">`;
      },
    },
  });
  return (source) => md.parse(String(source ?? ''));
}
