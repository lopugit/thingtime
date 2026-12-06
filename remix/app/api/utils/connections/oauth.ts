import { createHash, randomUUID } from 'node:crypto';

import { isBrowserReturnTarget, type BrowserReturnTarget } from '../../../connections/browserReturn';
import { decryptOwnerValue, encryptOwnerValue } from '../auth/vaultCipher';
import { signPurposeToken, verifyPurposeToken, verifyJwt } from '../auth/jwt';
import { getAuthToken } from '../auth/authCookie';
import { getAuthOtpsCollection } from '../mongodb/collections';
import { connectionVaultConfigured } from './tokenVault';
import { resolvePublicOrigin } from '../auth/publicOrigin';
import { oauthGrantMatches } from './oauthConfig';
import { prepareNamedIntent, saveNamedConnection, type NamedIntent } from './namedConnections';
import { namedAuthorizeScopes, namedFacebookProvider, parseNamedConnectionInput } from '../../../connections/namedAccess';
import { upsertAccountAndLink, type PublicConnection } from './connections';
import { connectionProviderById, oauthCredsFor, readConnectionFacebookPermissions } from './providers';
import { fail, pkceVerifierFor, type Fail, type OAuthErrorCode } from './shared';

// SSO account linking: POST /api/v1/connections/oauth/begin hands the client
// the provider's authorize URL; the provider's own sign-in page collects the
// credentials (Thingtime never sees a third-party password); the GET callback
// exchanges the code server-side and saves the token response into the
// external-account's secure blob. CSRF/state protection rides the house JWT
// signer: the state is a short-lived signed JWT bound to the beginning user's
// id, so a callback can only complete for the session that started it.
//
// It is a PURPOSE token, not a session JWT (signJwt), for the same reason the
// ChatGPT connector signs its OAuth request state that way: this token is the
// one credential-shaped value Thingtime deliberately hands to an arbitrary
// third party — it rides the authorize URL into the provider, its logs, the
// browser's history, and the callback's Referer. signJwt mints a `sub`+`jti`
// pair that IS the shape of a session cookie, and it is only inert today
// because every verifyJwt consumer independently re-checks the jti against a
// live Mongo session. The purpose claim makes that fencing structural instead
// of incidental: verifyJwt requires a jti, this token has none, so no session,
// PAT, app-token, or authorization-code path can ever be fed one of these.
const STATE_PURPOSE = 'connections-oauth';
const STATE_TTL = '15m';

const RETURN_PURPOSE = 'connections-browser-return';
const RETURN_VAULT = 'thingtime-connections-browser-return:v1:';
const RETURN_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const returnKey = (id: string) => createHash('sha256').update(id).digest('hex');

type SessionUser = { id: string; username: string; sessionBinding?: string };

export const oauthSessionBinding = async (request: Request): Promise<string | null> => {
  const token = await getAuthToken(request);
  const claims = token ? await verifyJwt(token) : null;
  return claims ? createHash('sha256').update(`${claims.sub}:${claims.jti}`).digest('hex') : null;
};

export { oauthCallbackPath } from './oauthConfig';
export const requestOrigin = (request: Request): string => resolvePublicOrigin(request).origin;

const consumeState = async (nonce: string, expiresAt: number): Promise<boolean> => {
  try {
    await (await getAuthOtpsCollection()).insertOne({
      challenge: `connections-oauth:${nonce}`, purpose: 'connections-oauth-consumed',
      expiresAt: new Date(expiresAt * 1000)
    });
    return true;
  } catch (error: any) {
    if (error?.code === 11000) return false;
    throw error;
  }
};

export const beginOAuth = async (
  user: SessionUser,
  input: { provider?: unknown; named?: unknown; browserReturn?: unknown },
  requestOrigin: string
): Promise<{ ok: true; authorizeUrl: string; provider: string; returnId?: string } | Fail> => {
  if (!user.sessionBinding) return fail(401, 'Sign in to Thingtime before connecting an account.');
  if (!connectionVaultConfigured()) return fail(503, 'Secure account storage is not configured on this deployment.');
  if (input.browserReturn !== undefined && !isBrowserReturnTarget(input.browserReturn)) {
    return fail(400, 'Unknown browser return destination.');
  }
  const returnId = input.browserReturn ? randomUUID() : undefined;
  const provider = connectionProviderById(input.provider);
  if (!provider) return fail(400, 'Unknown provider');
  if (!provider.oauth) return fail(400, `${provider.name} does not use OAuth — connect it via POST /api/v1/connections`);
  const creds = await oauthCredsFor(provider, requestOrigin);
  if (!creds) {
    return fail(503, 'This service is not configured for this Thingtime origin and environment.');
  }
  const prepared = input.named === undefined ? null : await prepareNamedIntent(user, provider, input.named, requestOrigin);
  if (prepared?.ok === false) return prepared;
  const intent = prepared?.intent;
  const requestedScopes = intent ? namedAuthorizeScopes(provider.id, intent.requestedScopes || []) : undefined;
  const { redirectUri } = creds;
  // PKCE (X requires it): the S256 verifier is derived from a server secret and
  // this nonce, so only the nonce rides the state JWT through the provider round
  // trip. The verifier needs no stored secret and altering the nonce breaks the
  // signature, but — unlike carrying the verifier itself — whoever reads the
  // callback URL cannot recover it. See pkceVerifierFor in ./shared.
  const nonce = randomUUID();
  const codeVerifier = provider.oauth.pkce ? pkceVerifierFor(provider.id, nonce) : null;
  const codeChallenge = codeVerifier ? createHash('sha256').update(codeVerifier).digest('base64url') : undefined;
  const authorize = (state: string) => provider.oauth!.buildAuthorizeUrl({ clientId: creds.clientId, redirectUri, state, codeChallenge, nonce, requestedScopes });
  const namedScopes = intent ? (requestedScopes || (new URL(authorize('intent')).searchParams.get('scope') || '').split(/[ ,]+/).filter(Boolean)) : undefined;
  if (intent) await (await getAuthOtpsCollection()).insertOne({
    challenge: `connections-named-intent:${nonce}`, purpose: 'connections-named-intent', ownerId: user.id,
    provider: provider.id, intent, requestedScopes: namedScopes, expiresAt: new Date(Date.now() + 15 * 60 * 1000)
  });
  const state = await signPurposeToken(STATE_PURPOSE, { sub: user.id, provider: provider.id, nonce, sessionBinding: user.sessionBinding, redirectUri, clientId: creds.clientId, oauthBinding: creds.binding, oauthOrigin: creds.origin, oauthEnvironment: creds.environment, ...(intent ? { namedRequestId: intent.requestId } : {}),
    ...(returnId ? { browserReturn: input.browserReturn, returnKey: returnKey(returnId) } : {})
  }, STATE_TTL);
  return {
    ok: true,
    provider: provider.id,
    authorizeUrl: authorize(state),
    ...(returnId ? { returnId } : {})
  };
};

// Callback: verify the state belongs to THIS session's user and names a real
// provider, exchange the code, resolve the external identity with the fresh
// tokens, then upsert account+link with the tokens sealed in the secure blob.
export const completeOAuth = async (
  user: SessionUser,
  params: { code?: string | null; state?: string | null; error?: string | null; errorDescription?: string | null },
  requestOrigin: string
): Promise<{ ok: true; connection: PublicConnection; provider: string } | (Fail & { oauthCode?: OAuthErrorCode })> => {
  // `error`/`error_description` are query parameters on a GET anyone can aim a
  // signed-in browser at, so they are caller-chosen text, not the provider
  // speaking. They are classified, never quoted: the old message interpolated
  // 200 characters of them into prose the page then rendered in a Lopu toast.
  // See OAUTH_ERROR_CODES. Keeping the raw value out of `error` also keeps it
  // out of any future log line or JSON body this result reaches.
  const state = typeof params.state === 'string' ? params.state : '';
  const code = typeof params.code === 'string' ? params.code : '';
  if (!state || (!code && !params.error)) return { ...fail(400, 'The sign-in response was missing its code or state'), oauthCode: 'state' };

  // verifyPurposeToken checks the signature, the expiry, and the purpose — a
  // session cookie, a PAT, or another purpose's token can never satisfy it.
  const claims = await verifyPurposeToken(state, STATE_PURPOSE);
  if (!claims) return { ...fail(400, 'The sign-in state is invalid or expired — start the connect again'), oauthCode: 'state' };
  if (typeof claims.sub !== 'string' || claims.sub !== user.id || !user.sessionBinding || claims.sessionBinding !== user.sessionBinding) {
    return { ...fail(403, 'This sign-in was started from a different Thingtime session'), oauthCode: 'session' };
  }
  const providerId = typeof claims.provider === 'string' ? claims.provider : '';
  const nonce = typeof claims.nonce === 'string' ? claims.nonce : '';
  const provider = connectionProviderById(providerId);
  if (!provider?.oauth) return { ...fail(400, 'The sign-in state names an unknown provider'), oauthCode: 'provider' };
  const creds = await oauthCredsFor(provider, requestOrigin);
  if (!creds) return { ...fail(400, `${provider.name} is not configured on this deployment`), oauthCode: 'provider' };
  if (!oauthGrantMatches(claims, creds) || claims.redirectUri !== creds.redirectUri) return { ...fail(409, 'The service connection settings changed. Start again.'), oauthCode: 'state' };
  const storedIntent = claims.namedRequestId === undefined ? null : await (await getAuthOtpsCollection()).findOne({
    challenge: `connections-named-intent:${nonce}`, purpose: 'connections-named-intent', ownerId: user.id,
    provider: provider.id, expiresAt: { $gt: new Date() }
  });
  const named = storedIntent ? parseNamedConnectionInput(provider.id, storedIntent.intent) : null;
  if (claims.namedRequestId !== undefined && (!named || named.requestId !== claims.namedRequestId ||
      !Array.isArray(storedIntent?.requestedScopes) || !storedIntent.requestedScopes.every((scope: unknown) => typeof scope === 'string')))
    return { ...fail(400, 'The named connection state is invalid.'), oauthCode: 'state' };
  const namedIntent = named ? { ...named, expectedAccountId: (storedIntent!.intent as NamedIntent).expectedAccountId,
    expectedRevision: (storedIntent!.intent as NamedIntent).expectedRevision } : null;
  const consumptionKey = namedIntent ? createHash('sha256').update(JSON.stringify([user.id, provider.id, namedIntent.requestId])).digest('hex') : nonce;
  const { redirectUri } = creds;
  // Recomputed, not read back out of the state — the same derivation beginOAuth
  // used, keyed by the nonce the signature covers.
  if (!/^[a-f0-9-]{36}$/.test(nonce) || typeof claims.exp !== 'number' || !await consumeState(consumptionKey, claims.exp)) {
    return { ...fail(400, 'This sign-in response has already been used.'), oauthCode: 'state' };
  }
  if (params.error) return { ...fail(400, 'The provider declined the sign-in'), oauthCode: 'declined' };
  const codeVerifier = provider.oauth.pkce ? pkceVerifierFor(provider.id, nonce) : undefined;

  const exchanged = await provider.oauth.exchangeCode({
    code,
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    redirectUri,
    codeVerifier, nonce, authMethod: creds.authMethod
  });
  // These three carry the plain Fail their own modules author. Classify them
  // here rather than leaving the route to infer a code from a status: the two
  // provider round trips are a different story to the viewer than our own write
  // failing, and neither message is ours to put in a URL.
  if (exchanged.ok === false) return { ...exchanged, oauthCode: 'exchange' };

  const tokens = { ...exchanged.tokens, clientId: creds.clientId, oauthBinding: creds.binding,
    oauthOrigin: creds.origin, oauthEnvironment: creds.environment };
  if (namedFacebookProvider(provider.id)) {
    tokens.requestedScopes = namedIntent ? storedIntent!.requestedScopes as string[] : exchanged.tokens.requestedScopes;
    tokens.confirmedScopes = await readConnectionFacebookPermissions(tokens);
    // A requested permission is never evidence of a grant, including legacy links.
    tokens.scopes = tokens.confirmedScopes ?? [];
  }
  const resolved = await provider.oauth.resolveAccountFromTokens(tokens);
  if (resolved.ok === false) return { ...resolved, oauthCode: 'exchange' };
  const linked = namedIntent
    ? await saveNamedConnection(user, provider, resolved.account, tokens, namedIntent, storedIntent!.requestedScopes as string[], creds.origin, creds.environment)
    : await upsertAccountAndLink(user, provider, resolved.account, tokens);
  if (linked.ok === false) return { ...linked, oauthCode: linked.status === 403 ? 'permissions' : 'failed' };
  return { ok: true, connection: linked.connection, provider: provider.id };
};

type BrowserResponse = { code: string | null; state: string; error: string | null };
type BrowserReturnResult =
  | { status: 'pending' }
  | { status: 'linked'; provider: string }
  | { status: 'failed'; code: OAuthErrorCode };

// The browser can deliver a signed attempt. The originating app alone has
// both the separate receipt and the live session needed to finish linking.
export async function receiveOAuthBrowserReturn(
  params: BrowserResponse,
  origin: string
): Promise<BrowserReturnTarget | 'invalid' | null> {
  const claims = params.state ? await verifyPurposeToken(params.state, STATE_PURPOSE) : null;
  if (!claims || claims.browserReturn === undefined) return null;
  if (!isBrowserReturnTarget(claims.browserReturn) || claims.oauthOrigin !== origin ||
      typeof claims.sub !== 'string' || typeof claims.sessionBinding !== 'string' ||
      typeof claims.exp !== 'number' || typeof claims.returnKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(claims.returnKey) || (!params.code && !params.error)) return 'invalid';

  const key = claims.returnKey;
  const payload = JSON.stringify({ state: params.state, code: params.error ? null : params.code, error: params.error ? 'declined' : null });
  try {
    await (await getAuthOtpsCollection()).insertOne({
      challenge: RETURN_PURPOSE + ':' + key, purpose: RETURN_PURPOSE, ownerId: claims.sub,
      origin, sessionBinding: claims.sessionBinding, expiresAt: new Date(claims.exp * 1000),
      response: encryptOwnerValue(RETURN_VAULT, claims.sub, key, payload)
    });
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
  }
  return claims.browserReturn;
}

export async function collectOAuthBrowserReturn(
  user: SessionUser,
  id: unknown,
  origin: string,
  canExchange: () => Promise<boolean>
): Promise<BrowserReturnResult> {
  if (!user.sessionBinding || typeof id !== 'string' || !RETURN_ID.test(id)) {
    return { status: 'failed', code: 'state' };
  }
  const key = returnKey(id);
  const collection = await getAuthOtpsCollection();
  const filter = {
    challenge: RETURN_PURPOSE + ':' + key, purpose: RETURN_PURPOSE, ownerId: user.id,
    sessionBinding: user.sessionBinding, origin, expiresAt: { $gt: new Date() }
  };
  const delivery = await collection.findOneAndUpdate(
    { ...filter, response: { $exists: true } },
    { $unset: { response: '' } },
    { returnDocument: 'before' }
  );
  if (!delivery) {
    const existing = await collection.findOne(filter, { projection: { result: 1 } });
    return existing?.result ?? { status: 'pending' };
  }
  let outcome: BrowserReturnResult;
  try {
    const response: BrowserResponse = JSON.parse(decryptOwnerValue(RETURN_VAULT, user.id, key, delivery.response));
    if (await canExchange()) {
      const result = await completeOAuth(user, response, origin);
      outcome = result.ok === false
        ? { status: 'failed', code: result.oauthCode ?? 'failed' }
        : { status: 'linked', provider: result.provider };
    } else {
      outcome = { status: 'failed', code: 'rateLimited' };
    }
  } catch {
    outcome = { status: 'failed', code: 'failed' };
  }
  await collection.updateOne(filter, { $set: { result: outcome } });
  return outcome;
}
