import { oauthClientConfig } from './oauthConfig';
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type { ConnectionProvider, OAuthTokens } from './providers';
import { fail } from './shared';

// Sign in with ChatGPT (developers.openai.com/siwc/website): an approved
// `oaiapp_` client, exact registered callback, PKCE S256 and an OIDC nonce.
// This identity contract issues an ID token. It is never an inference or API
// grant, so the token is kept as verified evidence and never sent as a bearer.
const ISSUER = 'https://auth.openai.com';
const IDENTITY_SCOPES = ['openid', 'profile', 'email'] as const;
const MAX_TOKEN_RESPONSE_BYTES = 1_000_000;
const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`), { timeoutDuration: 8000 });
const configured = async (origin?: string) => Boolean(await oauthClientConfig('CHATGPT_OAUTH_CLIENT_ID', origin));

export const verifyChatGPTIdentity = async (idToken: string, clientId: string, nonce: string, key: JWTVerifyGetKey = jwks) => {
  const { payload } = await jwtVerify(idToken, key, {
    issuer: ISSUER,
    audience: clientId,
    algorithms: ['RS256'],
    requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
    clockTolerance: 5
  });
  if (!nonce || payload.nonce !== nonce || !payload.sub || typeof payload.iat !== 'number' || payload.iat > Date.now() / 1000 + 5) {
    throw new Error('ChatGPT identity could not be verified.');
  }
  return payload;
};

/** Scopes the provider actually confirmed. A token-response `scope` is
 * authoritative; otherwise only claims present in the verified ID token count
 * as evidence. A requested scope is never treated as granted on its own. */
export const confirmedChatGPTScopes = (responseScope: unknown, identity: JWTPayload): string[] => {
  if (typeof responseScope === 'string') return [...new Set(responseScope.split(/[ ,]+/).filter(Boolean))];
  const present = (name: string) => typeof identity[name] === 'string' && Boolean(identity[name]);
  return ['openid', ...(present('name') || present('given_name') || present('picture') ? ['profile'] : []),
    ...(present('email') ? ['email'] : [])];
};

const readBoundedJson = async (response: Response): Promise<any> => {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > MAX_TOKEN_RESPONSE_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(next.value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

export const chatgptIdentityProvider: ConnectionProvider = {
  id: 'chatgpt',
  name: 'ChatGPT account',
  icon: '✳️',
  auth: 'oauth2',
  accountOnly: true,
  contentVisibility: 'personal',
  configured,
  fields: [],
  about: 'Save a ChatGPT identity through an approved OpenAI sign-in client. This does not grant API or ChatGPT plan usage.',
  fetchFeed: async () => ({ ok: true, items: [] }),
  oauth: {
    clientIdEnv: 'CHATGPT_OAUTH_CLIENT_ID',
    clientSecretEnv: 'CHATGPT_OAUTH_CLIENT_SECRET',
    pkce: true,
    buildAuthorizeUrl: ({ clientId, redirectUri, state, codeChallenge, nonce, requestedScopes }) => {
      const scopes = requestedScopes?.length ? requestedScopes.filter(scope => (IDENTITY_SCOPES as readonly string[]).includes(scope)) : IDENTITY_SCOPES;
      const url = new URL(`${ISSUER}/api/accounts/authorize`);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: [...new Set(['openid', ...scopes])].join(' '),
        state,
        nonce: nonce || '',
        code_challenge: codeChallenge || '',
        code_challenge_method: 'S256'
      }).toString();
      return url.toString();
    },
    exchangeCode: async ({ code, clientId, clientSecret, redirectUri, codeVerifier, nonce, authMethod = clientSecret ? 'client_secret_basic' : 'none' }) => {
      if (!clientId || (authMethod === 'client_secret_basic' && !clientSecret) || !codeVerifier || !nonce) return fail(503, 'ChatGPT sign-in is not configured.');
      try {
        const headers: Record<string, string> = { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' };
        // RFC 6749 §2.3.1: form-encode the client credentials before Basic encoding.
        if (authMethod === 'client_secret_basic') {
          const encode = (value: string) => new URLSearchParams({ value }).toString().slice(6);
          headers.authorization = `Basic ${Buffer.from(`${encode(clientId)}:${encode(clientSecret)}`).toString('base64')}`;
        }
        const response = await fetch(`${ISSUER}/api/accounts/oauth/token`, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
          headers,
          body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: redirectUri, code_verifier: codeVerifier })
        });
        if (!response.ok) {
          await response.body?.cancel();
          return fail(502, 'ChatGPT could not complete sign-in. Start again.');
        }
        const data = await readBoundedJson(response);
        if (typeof data?.id_token !== 'string') return fail(502, 'ChatGPT returned no identity.');
        const identity = await verifyChatGPTIdentity(data.id_token, clientId, nonce);
        const confirmedScopes = confirmedChatGPTScopes(data.scope, identity);
        const tokens: OAuthTokens = {
          accessToken: '',
          idToken: data.id_token,
          clientId,
          oidcNonce: nonce,
          providerUserId: identity.sub,
          scopes: confirmedScopes,
          confirmedScopes,
          // A verified identity link does not lapse with the one-time ID token.
          expiresAt: null
        };
        return { ok: true, tokens };
      } catch {
        return fail(502, 'ChatGPT identity could not be verified. Start sign-in again.');
      }
    },
    resolveAccountFromTokens: async (tokens) => {
      try {
        if (!tokens.idToken || !tokens.clientId || !tokens.oidcNonce) return fail(401, 'Reconnect this ChatGPT account.');
        const identity = await verifyChatGPTIdentity(tokens.idToken, tokens.clientId, tokens.oidcNonce);
        const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 200) : '');
        return {
          ok: true,
          account: {
            providerAccountId: `${tokens.clientId}:${identity.sub}`,
            displayName: text(identity.name) || 'ChatGPT account',
            handle: identity.email_verified === true ? text(identity.email) : '',
            avatarUrl: null,
            profileUrl: null,
            config: {}
          }
        };
      } catch {
        return fail(401, 'Reconnect this ChatGPT account.');
      }
    }
  }
};
