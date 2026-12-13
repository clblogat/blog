// Out Loud's only server-side piece: swaps GitHub's one-time login code for an access token.
//
// Why it exists: GitHub requires the app's client secret for this step, and its endpoint
// doesn't accept requests from browser pages. So this function keeps the secret and makes
// that one request. It stores nothing, logs nothing, and only answers the app's own address.
//
// Runs on Cloudflare Workers (free plan), and anywhere else with standard Request/Response.
// Settings (see docs/GITHUB_SETUP.md):
//   GITHUB_CLIENT_ID      the OAuth App's client ID (public)
//   GITHUB_CLIENT_SECRET  the OAuth App's client secret (secret!)
//   ALLOWED_ORIGINS       where the app runs, e.g. "https://outloud.example" (comma-separated)
//   GITHUB_TOKEN_URL      optional; only for local testing against a fake GitHub

export default {
  fetch: (request, env) => handle(request, env),
};

export async function handle(request, env, fetchImpl = fetch) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cors = allowed.includes(origin)
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : null;

  if (request.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors || {} });
  if (!cors) return json({ error: 'origin_not_allowed' }, 403);
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/token') return json({ error: 'not_found' }, 404, cors);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad_request' }, 400, cors);
  }
  const { code, code_verifier: verifier, redirect_uri: redirectUri } = body || {};
  if (typeof code !== 'string' || !/^[\w-]{1,128}$/.test(code)) return json({ error: 'bad_request' }, 400, cors);
  if (verifier != null && (typeof verifier !== 'string' || !/^[\w.~-]{43,128}$/.test(verifier))) return json({ error: 'bad_request' }, 400, cors);

  let data;
  try {
    const response = await fetchImpl(env.GITHUB_TOKEN_URL || 'https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'outloud-token-exchange' },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        ...(verifier ? { code_verifier: verifier } : {}),
        ...(typeof redirectUri === 'string' ? { redirect_uri: redirectUri } : {}),
      }),
    });
    data = await response.json();
  } catch {
    return json({ error: 'github_unreachable' }, 502, cors);
  }
  if (!data || data.error || !data.access_token) {
    return json({ error: data?.error || 'exchange_failed', error_description: data?.error_description || '' }, 400, cors);
  }
  return json({ access_token: data.access_token, scope: data.scope || '', token_type: data.token_type || 'bearer' }, 200, cors);
}

function json(data, status, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}
