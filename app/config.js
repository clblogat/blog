// Settings for the hosted app. Everything here is public; the client secret lives only in
// the token-exchange worker. Fill in after the one-time setup in docs/GITHUB_SETUP.md.
// Until clientId and tokenUrl are set, "Continue with GitHub" is switched off and only the demo works.

export const config = {
  github: {
    clientId: 'Ov23lipzNNmxgiD7HaCR',
    tokenUrl: '', // e.g. https://outloud-login.<your-account>.workers.dev/token
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    apiUrl: 'https://api.github.com',
    // Asked for at sign-in: write access to public repositories, and the GitHub Actions file
    // that publishes the blog. "repo" is asked for only if GitHub needs it to switch on Pages.
    scopes: ['public_repo', 'workflow'],
  },
  pollMs: 5000,
};
