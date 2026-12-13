// Social link icons. Chat AIs often draw broken SVG icons, so the builder ships its own.
// The blog owner only pastes URLs; the platform is recognized from the address.
//
// Most icons are from Lucide (https://lucide.dev, ISC license); x, mastodon and bluesky
// are simplified outlines drawn in the same style. All use stroke="currentColor", so
// they take the link color, and class="icon" so a theme can size them.

const ICONS = {
  website: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  email: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  newsletter: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  rss: '<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  gitlab: '<path d="m22 13.29-3.33-10a.42.42 0 0 0-.14-.18.38.38 0 0 0-.22-.11.39.39 0 0 0-.23.07.42.42 0 0 0-.14.18l-2.26 6.67H8.32L6.1 3.26a.42.42 0 0 0-.1-.18.38.38 0 0 0-.26-.08.39.39 0 0 0-.23.07.42.42 0 0 0-.14.18L2 13.29a.74.74 0 0 0 .27.83L12 21l9.69-6.88a.71.71 0 0 0 .31-.83Z"/>',
  linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect width="4" height="12" x="2" y="9"/><circle cx="4" cy="4" r="2"/>',
  instagram: '<rect width="20" height="20" x="2" y="2" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>',
  youtube: '<path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/>',
  facebook: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  threads: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  x: '<path d="M4 4h4.5l11.5 16h-4.5z"/><path d="M19.5 4l-6.2 7M10.7 13l-6.2 7"/>',
  mastodon: '<path d="M20.5 8.5c0-3.6-2.4-4.7-2.4-4.7C16.9 3.2 14.8 3 12.1 3h-.2c-2.7 0-4.8.2-6 .8 0 0-2.4 1.1-2.4 4.7v2.9c.1 3.7.7 7.4 4.1 8.3 1.6.4 3 .5 4.1.4 2-.1 3.1-.7 3.1-.7l-.1-1.5s-1.4.5-3 .4c-1.6-.1-3.3-.2-3.6-2.1v-.6s1.6.4 3.6.5c1.2.1 2.4-.1 3.6-.2 2.2-.3 4.2-1.6 4.4-2.9.4-1.9.4-4.6.4-4.6z"/><path d="M8.5 13V9.4a1.6 1.6 0 0 1 3.2 0v2.4M11.7 11.8V9.4a1.6 1.6 0 0 1 3.2 0V13"/>',
  bluesky: '<path d="M12 10.8C10.9 8.6 8 4.6 5.3 2.8 2.7 1 2 2.1 2 3.6c0 1.3.6 5.4 1 6.3 1 2.6 3.9 3.2 6.4 2.8-4.2.7-5.3 3-3 5.3 4.2 4.2 5.2-1.2 5.6-3 .4 1.8 1.4 7.2 5.6 3 2.3-2.3 1.2-4.6-3-5.3 2.5.4 5.4-.2 6.4-2.8.4-.9 1-5 1-6.3 0-1.5-.7-2.6-3.3-.8C16 4.6 13.1 8.6 12 10.8z"/>',
};

const HOSTS = [
  [/(^|\.)github\.com$/, 'github', 'GitHub'],
  [/(^|\.)gitlab\.com$/, 'gitlab', 'GitLab'],
  [/(^|\.)linkedin\.com$/, 'linkedin', 'LinkedIn'],
  [/(^|\.)instagram\.com$/, 'instagram', 'Instagram'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube', 'YouTube'],
  [/(^|\.)(x\.com|twitter\.com)$/, 'x', 'X'],
  [/(^|\.)bsky\.app$/, 'bluesky', 'Bluesky'],
  [/(^|\.)threads\.(net|com)$/, 'threads', 'Threads'],
  [/(^|\.)facebook\.com$/, 'facebook', 'Facebook'],
  [/(^|\.)(substack\.com|buttondown\.(email|com))$/, 'newsletter', 'Newsletter'],
];

/** Inline SVG for a platform (falls back to the globe). */
export function iconSvg(platform) {
  const paths = ICONS[platform] || ICONS.website;
  return `<svg class="icon icon-${platform}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

/**
 * Turns a link from blog.json ("https://github.com/mara", "mara@example.com" or
 * { label, url, platform }) into { label, url, platform, icon }.
 */
export function describeLink(link) {
  const item = typeof link === 'string' ? { url: link } : { ...link };
  let url = String(item.url || '').trim();
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(url)) url = `mailto:${url}`;

  let platform = item.platform;
  let label = item.label;
  if (!platform) [platform, label] = detect(url, label);
  label = label || platform.charAt(0).toUpperCase() + platform.slice(1);
  return { label, url, platform, icon: iconSvg(platform) };
}

function detect(url, label) {
  if (/^mailto:/i.test(url)) return ['email', label || 'Email'];
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return ['website', label || url];
  }
  const host = parsed.hostname.replace(/^www\./, '');
  for (const [re, platform, name] of HOSTS) {
    if (re.test(host)) return [platform, label || name];
  }
  if (/^\/@[\w.-]+\/?$/.test(parsed.pathname)) return ['mastodon', label || 'Mastodon'];
  if (/(feed|rss)(\.xml)?\/?$|atom\.xml$/i.test(parsed.pathname)) return ['rss', label || 'RSS'];
  return ['website', label || host];
}
