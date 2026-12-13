// A thin client for GitHub's REST API. api.github.com accepts requests from browser pages
// (it sends CORS headers), so everything except the login runs directly in the browser.

export class GitHubError extends Error {
  /**
   * @param {string} message  a sentence for the person
   * @param {object} details  status, data (GitHub's answer), scopes (granted), accepted (scopes the endpoint wants)
   */
  constructor(message, { status = 0, data = null, scopes = [], accepted = '' } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.data = data;
    this.scopes = scopes;
    this.accepted = accepted;
  }
}

/**
 * @param {object} options
 * @param {string} [options.baseUrl]  https://api.github.com (or a local fake for testing)
 * @param {string} [options.token]    the person's access token
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createApi({ baseUrl = 'https://api.github.com', token = '', fetchImpl } = {}) {
  const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args));
  const inBrowser = typeof document !== 'undefined';

  async function request(method, path, body) {
    let response;
    try {
      response = await doFetch(baseUrl + path, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // Never answer from the browser's cache: a stale branch position would make the next save fail.
        ...(inBrowser ? { cache: 'no-store' } : {}),
      });
    } catch {
      throw new GitHubError('GitHub could not be reached. Check your internet connection and try again.');
    }
    const scopes = (response.headers.get('x-oauth-scopes') || '').split(',').map((s) => s.trim()).filter(Boolean);
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!response.ok) {
      throw new GitHubError(explain(response, data), {
        status: response.status,
        data,
        scopes,
        accepted: response.headers.get('x-accepted-oauth-scopes') || '',
      });
    }
    return data;
  }

  return {
    baseUrl,
    request,
    get: (path) => request('GET', path),
    post: (path, body = {}) => request('POST', path, body),
    patch: (path, body = {}) => request('PATCH', path, body),
    put: (path, body = {}) => request('PUT', path, body),
    delete: (path) => request('DELETE', path),
  };
}

function explain(response, data) {
  const said = typeof data === 'object' && data ? [data.message, ...(data.errors || []).map((e) => e.message || e.code)].filter(Boolean).join(' ') : String(data || response.statusText);
  if (response.status === 401) return 'Your GitHub login has expired or was revoked. Please sign in again.';
  if ((response.status === 403 || response.status === 429) && response.headers.get('x-ratelimit-remaining') === '0') {
    return 'GitHub is limiting requests right now. Please wait a few minutes and try again.';
  }
  if (response.status >= 500) return 'GitHub is having problems right now. Please try again in a moment.';
  return `GitHub said: ${said || response.status}`;
}

/** Base64 (as GitHub sends file contents) → text. */
export function base64ToText(base64) {
  const binary = atob(String(base64).replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** "data:image/jpeg;base64,AAAA" → "AAAA". */
export function dataUrlToBase64(dataUrl) {
  const comma = dataUrl.indexOf(',');
  const meta = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);
  if (meta.endsWith(';base64')) return payload;
  const bytes = new TextEncoder().encode(decodeURIComponent(payload));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
