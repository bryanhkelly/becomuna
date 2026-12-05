function envString(name: string): string {
  const value: unknown = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

function optionalUrl(name: string): string | undefined {
  const value = envString(name);
  if (!value) return undefined;
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`${name} must be an absolute HTTP(S) URL.`);
  }
  return url.toString().replace(/\/$/, '');
}

const externalAuthentication = {
  authorizationEndpoint: optionalUrl('VITE_OIDC_AUTHORIZATION_ENDPOINT'),
  tokenEndpoint: optionalUrl('VITE_OIDC_TOKEN_ENDPOINT'),
  clientId: envString('VITE_OIDC_CLIENT_ID') || undefined,
  redirectUri:
    envString('VITE_OIDC_REDIRECT_URI') ||
    `${window.location.origin}/auth/callback`,
  scopes: envString('VITE_OIDC_SCOPES') || 'openid profile email',
};

const OIDC_STATE_KEY = 'becomuna.oidc.state';
const OIDC_VERIFIER_KEY = 'becomuna.oidc.verifier';
const RETURN_TO_KEY = 'becomuna.oidc.return-to';

function randomVerifier(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(48));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

async function challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function safeReturnTo(value: string): string {
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  return value;
}

export function oidcAvailable(): boolean {
  const { authorizationEndpoint, tokenEndpoint, clientId } =
    externalAuthentication;
  return Boolean(authorizationEndpoint && tokenEndpoint && clientId);
}

export async function beginOidcSignIn(returnTo = '/'): Promise<void> {
  const {
    authorizationEndpoint,
    tokenEndpoint,
    clientId,
    redirectUri,
    scopes,
  } = externalAuthentication;
  if (!authorizationEndpoint || !tokenEndpoint || !clientId || !redirectUri) {
    throw new Error('Sign-in is not configured for this environment.');
  }
  const state = randomVerifier();
  const verifier = randomVerifier();
  sessionStorage.setItem(OIDC_STATE_KEY, state);
  sessionStorage.setItem(OIDC_VERIFIER_KEY, verifier);
  sessionStorage.setItem(RETURN_TO_KEY, safeReturnTo(returnTo));
  const target = new URL(authorizationEndpoint);
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('client_id', clientId);
  target.searchParams.set('redirect_uri', redirectUri);
  target.searchParams.set('scope', scopes);
  target.searchParams.set('state', state);
  target.searchParams.set('code_challenge', await challenge(verifier));
  target.searchParams.set('code_challenge_method', 'S256');
  window.location.assign(target);
}

export async function finishOidcSignIn(
  code: string,
  returnedState: string,
): Promise<{ idToken: string; returnTo: string }> {
  const expectedState = sessionStorage.getItem(OIDC_STATE_KEY);
  const verifier = sessionStorage.getItem(OIDC_VERIFIER_KEY);
  const returnTo = safeReturnTo(sessionStorage.getItem(RETURN_TO_KEY) || '/');
  sessionStorage.removeItem(OIDC_STATE_KEY);
  sessionStorage.removeItem(OIDC_VERIFIER_KEY);
  sessionStorage.removeItem(RETURN_TO_KEY);
  if (!expectedState || returnedState !== expectedState || !verifier) {
    throw new Error('The sign-in response could not be verified. Start again.');
  }
  const { tokenEndpoint, clientId, redirectUri } = externalAuthentication;
  if (!tokenEndpoint || !clientId || !redirectUri) {
    throw new Error('Sign-in is not configured for this environment.');
  }
  const response = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });
  const body = (await response.json()) as {
    id_token?: string;
    error_description?: string;
    error?: string;
  };
  if (!response.ok || !body.id_token) {
    throw new Error(
      body.error_description ||
        body.error ||
        'The identity provider did not complete sign-in.',
    );
  }
  return { idToken: body.id_token, returnTo };
}
