// Signing in with GitHub (OAuth web flow with PKCE and a state check).
//
// 1. signIn() sends the person to GitHub, which asks them to allow Out Loud.
// 2. GitHub sends them back to the app with a one-time code.
// 3. finishSignIn() swaps the code for an access token. That one step needs the app's
//    client secret and GitHub doesn't allow it from a browser, so a tiny "token exchange"
//    function (worker/token-exchange.js) does only that. It stores nothing.
// The token stays in this browser only. Out Loud has no server that could see it.

const SESSION_KEY = 'outloud-github-session';
const PENDING_KEY = 'outloud-github-pending';

/** The saved login: { token, scopes, login, name, avatar } or null. */
export function savedSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export function saveSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function signOut() {
  localStorage.removeItem(SESSION_KEY);
}

/**
 * Goes to GitHub to sign in (or to grant an extra permission).
 * @param {object} config  config.github from app/config.js
 * @param {object} [options]
 * @param {string[]} [options.scopes]  permissions to ask for
 * @param {object} [options.then]      what to continue with after coming back (kept in this tab)
 */
export async function signIn(config, { scopes = config.scopes, then = null } = {}) {
  const state = randomString(32);
  const verifier = randomString(64);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const redirectUri = location.origin + location.pathname;
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, verifier, redirectUri, then, hash: location.hash }));
  const url = new URL(config.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    scope: scopes.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    allow_signup: 'true',
  });
  location.assign(url.href);
}

/**
 * Call on every page load. If GitHub just sent the person back, finishes the login.
 * @returns {Promise<null | { session, then }>}
 */
export async function finishSignIn(config, api) {
  const params = new URLSearchParams(location.search);
  if (!params.has('code') && !params.has('error')) return null;
  const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
  sessionStorage.removeItem(PENDING_KEY);
  // Clean the address bar, so the one-time code isn't bookmarked or shared.
  history.replaceState(null, '', location.pathname + (pending?.hash || ''));

  if (params.get('error')) {
    throw new Error(params.get('error') === 'access_denied'
      ? 'You cancelled the GitHub login. Nothing was changed.'
      : `GitHub couldn't sign you in: ${params.get('error_description') || params.get('error')}`);
  }
  if (!pending || params.get('state') !== pending.state) {
    throw new Error('This login link is not valid anymore. Please sign in again.');
  }

  let data;
  try {
    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: params.get('code'), code_verifier: pending.verifier, redirect_uri: pending.redirectUri }),
    });
    data = await response.json();
  } catch {
    throw new Error('The login service could not be reached. Please try again in a moment.');
  }
  if (!data.access_token) {
    throw new Error(data.error === 'bad_verification_code'
      ? 'The login took too long. Please sign in again.'
      : `GitHub couldn't sign you in (${data.error || 'unknown error'}).`);
  }

  const user = await api(data.access_token).get('/user');
  const session = {
    token: data.access_token,
    scopes: String(data.scope || '').split(/[,\s]+/).filter(Boolean),
    login: user.login,
    name: user.name || user.login,
    avatar: user.avatar_url || '',
  };
  saveSession(session);
  return { session, then: pending.then };
}

function randomString(length) {
  return base64url(crypto.getRandomValues(new Uint8Array(length))).slice(0, length);
}

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
