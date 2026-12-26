import { capabilitySatisfies, THINGTIME_CAPABILITY_MANIFEST_PATH } from '../capabilities/capabilityContract';
import {
  CONNECTOR_PROTECTIONS_FEATURE, CONNECTOR_PROTECTIONS_PATH, CONNECTOR_PROTECTIONS_VERSION,
  connectorConfirmationsForMutation, effectiveConnectorConfirmations, parseConnectorConfirmations,
  requiredConnectorConfirmations, type ConnectorConfirmationAction, type ConnectorConfirmations
} from './connectorProtections';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { json, redirect } from '~/api/http';
import { authCookie } from '~/api/utils/auth/authCookie';
import { characterIdentity } from '~/api/utils/auth/characterCore';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { signJwt, signPurposeToken, verifyJwt, verifyPurposeToken } from '~/api/utils/auth/jwt';
import { hashPassword, verifyPassword } from '~/api/utils/auth/passwords';
import { isKnownPatScope, mintPatToken, PAT_SCOPE_CATALOG, resolvePatIntrospection, revokePatToken } from '~/api/utils/auth/patTokens';
import { createSession, getLiveSession, revokedSessionPipeline, revokeSession } from '~/api/utils/auth/sessions';
import type { SessionDoc } from '~/api/utils/auth/sessions';
import { findUserById } from '~/api/utils/auth/users';
import { createMutationStore, mutationDigest, type MutationStorageScope, type MutationStore } from './mutationStore';
import { getSessionsCollection } from '~/api/utils/mongodb/collections';
import { normalizePkceVerifier, pkceVerifierMatches } from '~/api/utils/apps/desktopOAuthCore';
import { validateThingtimeCrystal, validateValueAgainstFields } from '~/schemas/registry';

import {
  CHATGPT_AUTHORIZE_PATH,
  CHATGPT_BASE_OAUTH_SCOPES,
  CHATGPT_DYNAMIC_CLIENT_REGISTRATION_PATH,
  CHATGPT_OAUTH_RELAY_PATH,
  CHATGPT_PROTECTED_RESOURCE_METADATA_PATH,
  CHATGPT_MCP_PATH,
  CHATGPT_MCP_INSTRUCTIONS,
  CHATGPT_MCP_METHOD_FEATURES,
  CHATGPT_PLUGIN_FEATURES,
  CHATGPT_OAUTH_PERMISSION_SCOPES,
  allowedThingtimeEndpoints,
  applyUpstreamQuery,
  escapeHtml,
  isMcpResourceForOrigin,
  normalizeChatGptOAuthScopes,
  DEFAULT_MCP_CONNECTION_SCOPES,
  mcpConnectionTokenName,
  normalizeOAuthClientName,
  normalizeRegisteredClientRedirectUri,
  normalizeThingtimeEndpoint,
  oauthClientIdentity,
  parseChatGptAuthorizationRequest,
  parseCredentialBundle,
  pluginDiscovery,
  renderConnectionPage,
  renderScopedConnectionPage,
  requestedOAuthPermissions
} from './pluginCore';
import type {
  CHATGPT_MCP_TOOL_FEATURES,
  ChatGptConnection,
  ChatGptCredentialBundle,
  ChatGptDynamicOAuthClient,
  ChatGptOAuthPermissionScope,
  ChatGptOAuthRequest
} from './pluginCore';
import {
  MAX_LIMITLESS_WORKFLOW_RUNS,
  THINGTIME_CAPABILITY_CONTRACT,
  THINGTIME_CAPABILITY_CONTRACT_URI,
  THINGTIME_MCP_UI_RESOURCE_URI,
  THINGTIME_MCP_UI_HISTORICAL_RESOURCE_URIS,
  THINGTIME_MUTATION_RECEIPT_PURPOSE,
  buildLimitlessMutationPreview,
  compileThingtimeCapability,
  normalizeLimitlessMutationOperations,
  renderThingtimeMcpUi,
  thingtimePromptDefinitions,
  type LimitlessMutationOperation,
  type LimitlessMutationPreview,
  type ThingtimeMcpHistoryEntry,
  type ThingtimeMcpWorkflowRun
} from './pluginLimitlessCore';

const OAUTH_REQUEST_PURPOSE = 'chatgpt-oauth-request';
const OAUTH_CODE_PURPOSE = 'chatgpt-oauth-code';
const OAUTH_DYNAMIC_CLIENT_PURPOSE = 'chatgpt-oauth-dynamic-client';
const OAUTH_RELAY_PURPOSE = 'chatgpt-oauth-relay';
const MCP_SESSION_PURPOSE = 'chatgpt-mcp';
const MCP_REFRESH_SESSION_PURPOSE = 'chatgpt-mcp-refresh';
const MCP_CONNECTION_PURPOSE = 'chatgpt-mcp-connection';
const OAUTH_CODE_TTL_MS = 5 * 60 * 1000;
const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_UPSTREAM_RESPONSE_BYTES = 512 * 1024;
const MAX_ENCRYPTED_BUNDLE_PLAINTEXT_BYTES = 768 * 1024;

type Failure = { ok: false; status: number; error: string };
type Success<T> = { ok: true; value: T };
type Result<T> = Failure | Success<T>;

const noStoreHeaders = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

// The bridge is revocable through its server-side session record, but it does
// not expire by default. OAuth authorization codes stay short-lived and
// PKCE-bound; only the connection credentials are persistent.
const infiniteExpiryFilter = (now: Date) => ({
  $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }]
});

// Single-use grant consumption (refresh rotation) revokes the record it burns.
// Rotation is the highest-frequency revoke on this bridge — every refresh burns
// one never-expiring refresh session and mints another — so a plain
// `$set: { revokedAt }` would leave each consumed row at expiresAt: null, which
// the sessions TTL index skips, orphaning one document per rotation forever.
// revokedSessionPipeline fills a missing expiry and preserves a real one, so
// this is also correct for grants that already carry a short TTL.
export const consumedSessionPipeline = (now: Date) => [
  ...revokedSessionPipeline(now),
  { $set: { 'meta.consumedAt': now } }
];

const requestOrigin = (request: Request) => new URL(request.url).origin;

const configuredCipherKey = (): Buffer | null => {
  const encoded = process.env.THINGTIME_CHATGPT_CREDENTIAL_KEY?.trim();
  if (!encoded) return null;
  try {
    const key = Buffer.from(encoded, 'base64');
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
};

const encryptBundle = (bundle: ChatGptCredentialBundle): Result<string> => {
  const key = configuredCipherKey();
  if (!key) return { ok: false, status: 503, error: 'MCP credential storage is not configured on this Thingtime endpoint' };

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(bundle), 'utf8');
  if (plaintext.byteLength > MAX_ENCRYPTED_BUNDLE_PLAINTEXT_BYTES) {
    return { ok: false, status: 413, error: 'This Thingtime MCP connection state is too large; remove older history or split the workflow' };
  }
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { ok: true, value: `${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}` };
};

const decryptBundle = (ciphertext: unknown): Result<ChatGptCredentialBundle> => {
  const key = configuredCipherKey();
  if (!key) return { ok: false, status: 503, error: 'MCP credential storage is not configured on this Thingtime endpoint' };
  if (typeof ciphertext !== 'string') return { ok: false, status: 401, error: 'This Thingtime MCP connection is invalid' };

  const parts = ciphertext.split('.');
  if (parts.length !== 3) return { ok: false, status: 401, error: 'This Thingtime MCP connection is invalid' };
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) throw new Error('invalid cipher envelope');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const bundle = parseCredentialBundle(JSON.parse(plain.toString('utf8')));
    if (!bundle) throw new Error('invalid bundle');
    return { ok: true, value: bundle };
  } catch {
    return { ok: false, status: 401, error: 'This Thingtime MCP connection is invalid' };
  }
};

const limitRequestBody = async (request: Request, maxBytes = MAX_REQUEST_BYTES, admitLarger?: () => Promise<boolean>): Promise<Result<string>> => {
  const length = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(length) && length > maxBytes) {
    if (!admitLarger || !await admitLarger()) return { ok: false, status: 413, error: 'Request body too large' };
    maxBytes = Infinity;
  }
  const reader = request.body?.getReader();
  if (!reader) return { ok: true, value: '' };
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    received += value.byteLength;
    if (received > maxBytes) {
      if (!admitLarger || !await admitLarger()) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 413, error: 'Request body too large' };
      }
      maxBytes = Infinity;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, value: new TextDecoder().decode(merged) };
};

const formBody = async (request: Request): Promise<Result<URLSearchParams>> => {
  const body = await limitRequestBody(request);
  if (body.ok === false) return { ok: false, status: body.status, error: body.error };
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('application/x-www-form-urlencoded')) {
    return { ok: false, status: 415, error: 'Content-Type must be application/x-www-form-urlencoded' };
  }
  return { ok: true, value: new URLSearchParams(body.value) };
};

const jsonBody = async (request: Request): Promise<Result<unknown>> => {
  const body = await limitRequestBody(request);
  if (body.ok === false) return body;
  if (!(request.headers.get('content-type') || '').includes('application/json')) {
    return { ok: false, status: 415, error: 'Content-Type must be application/json' };
  }
  try {
    return { ok: true, value: JSON.parse(body.value) };
  } catch {
    return { ok: false, status: 400, error: 'Request body must be valid JSON' };
  }
};

const oauthErrorPage = (status: number, message: string) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>Thingtime connection</title><main><h1>Thingtime connection could not continue</h1><p>${escapeHtml(message)}</p></main>`, {
    status,
    headers: { ...noStoreHeaders, 'Content-Type': 'text/html; charset=utf-8' }
  });

const clientRequestFromClaims = (claims: Record<string, unknown>): ChatGptOAuthRequest | null => {
  const clientId = typeof claims.clientId === 'string' ? claims.clientId : '';
  const redirectUri = typeof claims.redirectUri === 'string' ? claims.redirectUri : '';
  const state = typeof claims.state === 'string' ? claims.state : '';
  const codeChallenge = typeof claims.codeChallenge === 'string' ? claims.codeChallenge : '';
  const resource = typeof claims.resource === 'string' ? claims.resource : '';
  const rawScope = Array.isArray(claims.scope) ? claims.scope.filter((value): value is string => typeof value === 'string') : [];
  const scope = normalizeChatGptOAuthScopes(rawScope);
  if (!clientId || !redirectUri || !state || !codeChallenge || !resource || !scope) return null;
  return {
    clientId, redirectUri, state, codeChallenge, resource, scope,
    ...(isUuid(claims.requestId) ? { requestId: claims.requestId } : {}),
    ...(isUuid(claims.browserSessionJti) ? { browserSessionJti: claims.browserSessionJti } : {})
  };
};

const dynamicClientFromId = async (clientId: string, origin: string): Promise<ChatGptDynamicOAuthClient | null> => {
  const claims = await verifyPurposeToken(clientId, OAUTH_DYNAMIC_CLIENT_PURPOSE);
  if (!claims || !Array.isArray(claims.redirectUris)) return null;
  const redirectUris = [...new Set(claims.redirectUris.map((value) => normalizeRegisteredClientRedirectUri(value, origin)).filter((value): value is string => Boolean(value)))];
  if (!redirectUris.length || redirectUris.length > 8) return null;
  const clientName = normalizeOAuthClientName(claims.clientName);
  return { clientId, redirectUris, ...(clientName ? { clientName } : {}) };
};

// The app behind an authorization request, for naming its connection. The
// dynamic-client lookup only verifies the signed registration; it adds the
// registered name hint for apps Thingtime cannot otherwise identify.
const oauthRequestClient = async (request: Pick<ChatGptOAuthRequest, 'clientId' | 'redirectUri'>, origin: string) => {
  const dynamicClient = await dynamicClientFromId(request.clientId, origin);
  return oauthClientIdentity({ clientId: request.clientId, redirectUri: request.redirectUri, clientName: dynamicClient?.clientName });
};

type PatIntrospection = {
  ok: boolean;
  token?: { scopes?: unknown; status?: unknown };
  user?: { id?: unknown; username?: unknown; displayName?: unknown };
  error?: unknown;
};

const boundedResponseText = async (response: Response): Promise<Result<string>> => {
  const declared = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > MAX_UPSTREAM_RESPONSE_BYTES) {
    return { ok: false, status: 502, error: 'Thingtime endpoint response is too large' };
  }
  const reader = response.body?.getReader();
  if (!reader) return { ok: true, value: '' };
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    received += value.byteLength;
    if (received > MAX_UPSTREAM_RESPONSE_BYTES) {
      await reader.cancel().catch(() => {});
      return { ok: false, status: 502, error: 'Thingtime endpoint response is too large' };
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, value: new TextDecoder().decode(merged) };
};

const endpointRequest = async (
  endpoint: string,
  token: string,
  path: string,
  init: { method?: string; query?: Record<string, string | number | null | undefined>; body?: unknown; wholeThing?: boolean } = {}
): Promise<Result<unknown>> => {
  const normalizedEndpoint = normalizeThingtimeEndpoint(endpoint);
  if (!normalizedEndpoint) return { ok: false, status: 403, error: 'This Thingtime endpoint is no longer allowed by the gateway' };

  const url = applyUpstreamQuery(new URL(path, normalizedEndpoint), init.query);
  try {
    const response = await fetch(url, {
      method: init.method || 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        Accept: 'application/json',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    });
    const text = response.ok && init.wholeThing
      ? { ok: true as const, value: await response.text() }
      : await boundedResponseText(response);
    if (!text.ok) return text;
    let payload: unknown;
    try {
      payload = text.value ? JSON.parse(text.value) : null;
    } catch {
      return { ok: false, status: 502, error: 'Thingtime endpoint returned invalid JSON' };
    }
    if (!response.ok || (payload && typeof payload === 'object' && (payload as { ok?: unknown }).ok === false)) {
      const error = payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error.slice(0, 1024)
        : `Thingtime endpoint returned HTTP ${response.status}`;
      return { ok: false, status: response.status || 502, error };
    }
    return { ok: true, value: payload };
  } catch {
    return { ok: false, status: 502, error: 'Thingtime endpoint could not be reached' };
  }
};

const validateCredential = async (endpoint: string, token: string): Promise<Result<Omit<ChatGptConnection, 'id' | 'label' | 'endpoint' | 'token' | 'connectedAt'>>> => {
  const response = await endpointRequest(endpoint, token, '/api/v1/tokens/self');
  if (response.ok === false) return { ok: false, status: response.status, error: response.error };
  const payload = response.value as PatIntrospection;
  const user = payload?.user;
  if (!payload?.ok || payload.token?.status !== 'active' || !user || typeof user.id !== 'string' || typeof user.username !== 'string') {
    return { ok: false, status: 401, error: 'That credential is not a live Thingtime personal access token' };
  }
  const scopes = Array.isArray(payload.token?.scopes) ? payload.token.scopes.filter((value): value is string => typeof value === 'string') : [];
  if (!scopes.some((scope) => scope === 'things' || scope === 'things.read' || scope === 'agents.report')) {
    return { ok: false, status: 403, error: 'That personal access token needs things.read or the independent agents.report scope' };
  }
  return {
    ok: true,
    value: {
      user: { id: user.id, username: user.username, displayName: typeof user.displayName === 'string' ? user.displayName : null },
      scopes
    }
  };
};

const requestClaimsToken = async (request: ChatGptOAuthRequest) =>
  signPurposeToken(OAUTH_REQUEST_PURPOSE, request, '10m');

const oauthAttemptId = ({ clientId, redirectUri, state, codeChallenge, resource }: ChatGptOAuthRequest) => {
  // Reloading the consent page is still the same client/state/PKCE attempt.
  // Scopes are signed separately: changing them cannot create a second attempt
  // under the same host state and PKCE proof.
  const hash = createHash('sha256').update('thingtime:chatgpt:scoped-consent:v1\0').update(JSON.stringify([clientId, redirectUri, state, codeChallenge, resource])).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
};

const oauthAttemptUsed = async (jti: string) => Boolean(await (await getSessionsCollection()).findOne({ jti, purpose: OAUTH_CODE_PURPOSE }, { projection: { _id: 1 } }));

type McpConnectionReference = { connectionId: string; sessionJti: string };
type ResolvedMcpBundle = { bundle: ChatGptCredentialBundle; connection: SessionDoc | null };

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

// The connected account id is the same each time the same person signs in on
// the same origin, so a chat that kept it still works after a new sign-in. The
// id only selects an entry inside the caller's own bundle: the token and scopes
// always come from that entry, and stored previews, history and staged plans
// are also bound to the connection session, so nothing made under an earlier
// connection follows the id. `occurrence` keeps ids unique when one bundle
// holds the same person and origin more than once. It follows the order in the
// form, so after a sign-in with fewer or reordered tokens of one account an id
// can name another token of that same person. The shape is a version 5
// UUID so every existing id check accepts it.
export const stableAccountId = (userId: string, endpoint: string, occurrence = 0) => {
  const hex = createHash('sha256').update('thingtime:mcp:account-id:v1\0').update(JSON.stringify([userId, endpoint, occurrence])).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const connectionReferenceFromMeta = (meta: unknown): McpConnectionReference | null => {
  if (!meta || typeof meta !== 'object') return null;
  const value = meta as Record<string, unknown>;
  return isUuid(value.connectionId) && isUuid(value.connectionSessionJti)
    ? { connectionId: value.connectionId, sessionJti: value.connectionSessionJti }
    : null;
};

const hasOfflineAccess = (scope: readonly string[]) => scope.includes('offline_access');
const readOAuthGrantScopes = (value: unknown, legacy: readonly string[] = ['thingtime']) =>
  value === undefined ? [...legacy] : Array.isArray(value) && value.every((item) => typeof item === 'string') ? normalizeChatGptOAuthScopes(value) : null;

const createMcpConnection = async ({
  userId,
  clientId,
  resource,
  ciphertext,
  connectionId
}: {
  userId: string;
  clientId: string;
  resource: string;
  ciphertext: string;
  connectionId: string;
}): Promise<McpConnectionReference> => {
  const session = await createSession(userId, {
    purpose: MCP_CONNECTION_PURPOSE,
    expiresAt: null,
    meta: { clientId, resource, ciphertext, connectionId }
  });
  return { connectionId, sessionJti: session.jti };
};

const createMcpAccessGrant = async ({
  userId,
  resource,
  connection,
  scope
}: {
  userId: string;
  resource: string;
  connection: McpConnectionReference;
  scope: string[];
}) => {
  const session = await createSession(userId, {
    purpose: MCP_SESSION_PURPOSE,
    expiresAt: null,
    meta: { resource, scope, connectionId: connection.connectionId, connectionSessionJti: connection.sessionJti }
  });
  return {
    accessToken: await signJwt({ sub: userId, jti: session.jti, expiresIn: null })
  };
};

const createMcpRefreshGrant = async ({
  userId,
  clientId,
  resource,
  connection,
  scope
}: {
  userId: string;
  clientId: string;
  resource: string;
  connection: McpConnectionReference;
  scope: string[];
}) => {
  const session = await createSession(userId, {
    purpose: MCP_REFRESH_SESSION_PURPOSE,
    expiresAt: null,
    meta: { clientId, resource, scope, connectionId: connection.connectionId, connectionSessionJti: connection.sessionJti }
  });
  return signJwt({ sub: userId, jti: session.jti, expiresIn: null });
};

const resolveMcpBundle = async (session: SessionDoc, origin: string): Promise<Result<ResolvedMcpBundle>> => {
  const resource = session.meta?.resource;
  if (!isMcpResourceForOrigin(resource, origin)) return { ok: false, status: 401, error: 'Authentication required' };

  const reference = connectionReferenceFromMeta(session.meta);
  if (!reference) {
    const legacyBundle = decryptBundle(session.meta?.ciphertext);
    if (legacyBundle.ok === false) return legacyBundle;
    return { ok: true, value: { bundle: legacyBundle.value, connection: null } };
  }

  const connection = await getLiveSession(reference.sessionJti);
  if (
    !connection ||
    connection.purpose !== MCP_CONNECTION_PURPOSE ||
    String(connection.userId) !== String(session.userId) ||
    connection.meta?.connectionId !== reference.connectionId ||
    connection.meta?.resource !== resource
  ) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }
  const bundle = decryptBundle(connection.meta?.ciphertext);
  if (bundle.ok === false) return bundle;
  return { ok: true, value: { bundle: bundle.value, connection } };
};

export const beginChatGptAuthorization = async ({ request }: { request: Request }) => {
  const params = new URL(request.url).searchParams;
  const dynamicClient = await dynamicClientFromId(params.get('client_id')?.trim() || '', requestOrigin(request));
  const parsed = parseChatGptAuthorizationRequest(params, requestOrigin(request), dynamicClient);
  if (parsed.ok === false) return oauthErrorPage(400, parsed.error);
  const allowed = allowedThingtimeEndpoints();
  if (!allowed.length) return oauthErrorPage(503, 'No Thingtime API endpoints have been configured for MCP connections.');
  if (!configuredCipherKey()) return oauthErrorPage(503, 'This Thingtime endpoint has not configured encrypted MCP credential storage.');

  const permissions = requestedOAuthPermissions(parsed.request.scope);
  const requestId = permissions.length ? oauthAttemptId(parsed.request) : null;
  if (requestId && await oauthAttemptUsed(requestId)) return oauthErrorPage(409, 'This authorization request has already been used. Return to your app and start again.');
  const requestToken = await requestClaimsToken({ ...parsed.request, ...(requestId ? { requestId } : {}) });
  const normalizedOrigin = normalizeThingtimeEndpoint(requestOrigin(request));
  const defaultEndpoint = normalizedOrigin && allowed.includes(normalizedOrigin) ? normalizedOrigin : allowed[0];
  if (permissions.length && normalizedOrigin !== defaultEndpoint) return oauthErrorPage(503, 'This origin is not available for scoped Thingtime connections.');
  const client = oauthClientIdentity({ ...parsed.request, clientName: dynamicClient?.clientName });
  return new Response(permissions.length
    ? renderScopedConnectionPage(requestToken, PAT_SCOPE_CATALOG, permissions, client)
    : renderConnectionPage(requestToken, allowed, defaultEndpoint, PAT_SCOPE_CATALOG, client), {
    headers: {
      ...noStoreHeaders,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors https://chatgpt.com",
      'Referrer-Policy': 'no-referrer'
    }
  });
};

export const registerChatGptOAuthClient = async ({ request }: { request: Request }) => {
  const body = await jsonBody(request);
  if (body.ok === false) {
    return json({ error: 'invalid_client_metadata', error_description: body.error }, { status: body.status, headers: noStoreHeaders });
  }
  const candidate = body.value && typeof body.value === 'object' ? body.value as Record<string, unknown> : null;
  const rawRedirectUris = candidate?.redirect_uris;
  if (!Array.isArray(rawRedirectUris) || rawRedirectUris.length < 1 || rawRedirectUris.length > 8) {
    return json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris must contain between one and eight supported ChatGPT, Claude, or loopback callbacks' }, { status: 400, headers: noStoreHeaders });
  }
  const scope = candidate?.scope === undefined ? [...CHATGPT_BASE_OAUTH_SCOPES]
    : typeof candidate.scope === 'string' ? normalizeChatGptOAuthScopes(candidate.scope.split(/\s+/)) : null;
  if (!scope) return json({ error: 'invalid_client_metadata', error_description: 'scope must include thingtime and contain only supported scopes' }, { status: 400, headers: noStoreHeaders });
  const redirectUris = [...new Set(rawRedirectUris.map((value) => normalizeRegisteredClientRedirectUri(value, requestOrigin(request))).filter((value): value is string => Boolean(value)))];
  if (redirectUris.length !== rawRedirectUris.length) {
    return json({ error: 'invalid_redirect_uri', error_description: 'Every redirect URI must be an exact ChatGPT connector, Claude, loopback, or first-party short-lived OAuth relay callback' }, { status: 400, headers: noStoreHeaders });
  }
  const clientName = normalizeOAuthClientName(candidate?.client_name);
  const clientId = await signPurposeToken(OAUTH_DYNAMIC_CLIENT_PURPOSE, { redirectUris, ...(clientName ? { clientName } : {}) }, '1y');
  return json(
    {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      ...(clientName ? { client_name: clientName } : {}),
      redirect_uris: redirectUris,
      response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'none',
      scope: scope.join(' ')
    },
    { status: 201, headers: noStoreHeaders }
  );
};

const relayPollTokenHash = (value: string) => hashPassword(value);

const relayPollTokenMatches = async (provided: string, expected: unknown) => {
  if (!provided || typeof expected !== 'string') return false;
  return verifyPassword(provided, expected);
};

const relayCallbackUrl = (origin: string, handoffId: string) => {
  const callback = new URL(`${origin}${CHATGPT_OAUTH_RELAY_PATH}`);
  callback.searchParams.set('handoff', handoffId);
  return callback.toString();
};

const relayPage = (message: string) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Thingtime connected</title><main><h1>Thingtime connected</h1><p>${escapeHtml(message)}</p></main>`,
  { status: 200, headers: { ...noStoreHeaders, 'Content-Type': 'text/html; charset=utf-8' } }
);

// Starts a first-party, one-time relay. The poll token never appears in the
// browser URL; it stays with the local helper that forwards the callback into
// Codex's listener after the user finishes on another device.
export const startChatGptOAuthRelay = async ({ request }: { request: Request }) => {
  const handoffId = randomBytes(32).toString('base64url');
  const pollToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + OAUTH_CODE_TTL_MS);
  await createSession(`chatgpt-relay:${handoffId}`, {
    purpose: OAUTH_RELAY_PURPOSE,
    expiresAt,
    meta: { handoffId, pollTokenHash: await relayPollTokenHash(pollToken) }
  });
  return json({ handoffId, pollToken, callbackUrl: relayCallbackUrl(requestOrigin(request), handoffId), expiresAt: expiresAt.toISOString() }, { status: 201, headers: noStoreHeaders });
};

export const handleChatGptOAuthRelay = async ({ request }: { request: Request }) => {
  const url = new URL(request.url);
  const handoffId = url.searchParams.get('handoff') || '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(handoffId)) return oauthErrorPage(400, 'This mobile login handoff is invalid or has expired.');
  const sessions = await getSessionsCollection();
  const now = new Date();
  const relay = await sessions.findOne({ jti: handoffId, purpose: OAUTH_RELAY_PURPOSE, revokedAt: null, expiresAt: { $gt: now } });
  if (!relay) return oauthErrorPage(400, 'This mobile login handoff is invalid or has expired.');

  const code = url.searchParams.get('code');
  if (code) {
    const state = url.searchParams.get('state') || '';
    const issuer = url.searchParams.get('iss') || '';
    const claims = await verifyJwt(code);
    const codeSession = claims ? await getLiveSession(claims.jti) : null;
    const expectedRedirect = relayCallbackUrl(requestOrigin(request), handoffId);
    if (
      !claims || !codeSession || codeSession.purpose !== OAUTH_CODE_PURPOSE ||
      codeSession.userId !== claims.sub || issuer !== requestOrigin(request) ||
      codeSession.meta?.redirectUri !== expectedRedirect || codeSession.meta?.state !== state
    ) return oauthErrorPage(400, 'This mobile login response is invalid or has expired.');
    await sessions.updateOne(
      { jti: handoffId, purpose: OAUTH_RELAY_PURPOSE, revokedAt: null, expiresAt: { $gt: now } },
      { $set: { 'meta.authorizationResponse': { code, state, iss: issuer }, 'meta.completedAt': now } }
    );
    return relayPage('You can return to Codex. The remote connection is finishing securely.');
  }

  const pollToken = request.headers.get('x-thingtime-oauth-relay-token') || '';
  if (!await relayPollTokenMatches(pollToken, relay.meta?.pollTokenHash)) return json({ error: 'unauthorized' }, { status: 401, headers: noStoreHeaders });
  const response = relay.meta?.authorizationResponse;
  if (!response || typeof response.code !== 'string' || typeof response.state !== 'string' || typeof response.iss !== 'string') {
    return json({ status: 'pending' }, { headers: noStoreHeaders });
  }
  return json({ status: 'complete', response }, { headers: noStoreHeaders });
};

const completeOAuthCallback = (oauthRequest: ChatGptOAuthRequest, origin: string, params: Record<string, string>, wantsJson: boolean) => {
  const callback = new URL(oauthRequest.redirectUri);
  callback.searchParams.set('state', oauthRequest.state);
  callback.searchParams.set('iss', origin);
  for (const [key, value] of Object.entries(params)) callback.searchParams.set(key, value);
  return wantsJson ? json({ ok: true, redirectUri: callback.toString() }, { headers: noStoreHeaders }) : redirect(callback.toString(), { status: 302, headers: noStoreHeaders });
};

const oauthCodeMetadata = (oauthRequest: ChatGptOAuthRequest) => ({
  clientId: oauthRequest.clientId,
  redirectUri: oauthRequest.redirectUri,
  state: oauthRequest.state,
  codeChallenge: oauthRequest.codeChallenge,
  codeChallengeMethod: 'S256',
  resource: oauthRequest.resource,
  scope: oauthRequest.scope,
  connectionId: crypto.randomUUID()
});

const readConsentingBrowser = async (request: Request) => {
  if (request.headers.has('authorization')) return null;
  const cookie = await authCookie.parse(request.headers.get('cookie'));
  const claims = typeof cookie === 'string' ? await verifyJwt(cookie) : null;
  if (!claims) return null;
  const [session, user] = await Promise.all([getLiveSession(claims.jti), getCurrentUser(request)]);
  return session && (session.purpose === 'browser' || session.purpose == null) && session.userId === claims.sub &&
    !session.meta?.activeCharacterId && user?.id === claims.sub && user.accountKind !== 'service' && !user.isCharacter && !user.temporary ? { user, session } : null;
};

const submitScopedChatGptConsent = async (
  request: Request,
  form: URLSearchParams,
  oauthRequest: ChatGptOAuthRequest,
  signedRequest: string,
  permissions: readonly ChatGptOAuthPermissionScope[]
) => {
  const origin = requestOrigin(request);
  const reject = (status: number, error: string) => json({ ok: false, error }, { status, headers: noStoreHeaders });
  if (!oauthRequest.requestId || request.headers.get('origin') !== origin || !allowedThingtimeEndpoints().includes(origin)) {
    return reject(400, 'This authorization request does not match this Thingtime origin.');
  }
  const intent = form.get('intent');
  const browser = await readConsentingBrowser(request);
  const unboundCancel = intent === 'cancel' && !oauthRequest.browserSessionJti;
  if (!browser && !unboundCancel) return reject(401, 'Sign in with Thingtime to continue.');
  if (oauthRequest.browserSessionJti && oauthRequest.browserSessionJti !== browser?.session.jti) {
    return reject(409, 'The signed-in Thingtime account changed. Return to your app and start again.');
  }
  if (intent === 'prepare') {
    if (await oauthAttemptUsed(oauthRequest.requestId)) return reject(409, 'This authorization request has already been used. Return to your app and start again.');
    const bound = oauthRequest.browserSessionJti ? signedRequest : await requestClaimsToken({ ...oauthRequest, browserSessionJti: browser.session.jti });
    return json({ ok: true, request: bound, username: browser.user.username }, { headers: noStoreHeaders });
  }
  if (!unboundCancel && (!oauthRequest.browserSessionJti || (intent !== 'complete' && intent !== 'cancel'))) {
    return reject(400, 'Review the signed-in account before approving this connection.');
  }

  const optional = form.getAll('scope');
  if (intent === 'complete' && (!optional.every(isKnownPatScope) || optional.length > PAT_SCOPE_CATALOG.length)) {
    return reject(400, 'Review the selected access rules and try again.');
  }
  const scopes = [...new Set([...permissions, ...optional])];
  let codeSession: SessionDoc;
  try {
    // Retain the one-use row beyond both the unbound and browser-bound signed
    // requests. The authorization JWT itself still expires in five minutes.
    // A signed-out cancellation has no owner or credential. Store only the
    // short-lived attempt marker so another open tab cannot approve it later.
    codeSession = await createSession(browser?.user.id ?? '', {
      jti: oauthRequest.requestId,
      purpose: OAUTH_CODE_PURPOSE,
      expiresAt: new Date(Date.now() + 20 * 60 * 1000),
      meta: intent === 'cancel' ? { cancelled: true } : {
        ...oauthCodeMetadata(oauthRequest),
        scopedConsent: { browserSessionJti: browser?.session.jti, scopes }
      }
    });
  } catch (error) {
    if ((error as { code?: number })?.code !== 11000) throw error;
    return reject(409, 'This authorization request has already been used. Return to your app and start again.');
  }
  if (intent === 'cancel') return completeOAuthCallback(oauthRequest, origin, { error: 'access_denied' }, true);
  const code = await signJwt({ sub: browser.user.id, jti: codeSession.jti, expiresIn: '5m' });
  return completeOAuthCallback(oauthRequest, origin, { code }, true);
};

export const submitChatGptAuthorization = async ({ request }: { request: Request }) => {
  const form = await formBody(request);
  if (form.ok === false) return oauthErrorPage(form.status, form.error);

  const signedRequest = form.value.get('request');
  const claims = typeof signedRequest === 'string' ? await verifyPurposeToken(signedRequest, OAUTH_REQUEST_PURPOSE) : null;
  const oauthRequest = claims ? clientRequestFromClaims(claims) : null;
  const origin = requestOrigin(request);
  if (!oauthRequest || !isMcpResourceForOrigin(oauthRequest.resource, origin) || (request.headers.has('origin') && request.headers.get('origin') !== origin)) {
    return oauthErrorPage(400, 'This connection request has expired or is invalid. Return to your app and try again.');
  }
  const permissions = requestedOAuthPermissions(oauthRequest.scope);
  if (permissions.length) return submitScopedChatGptConsent(request, form.value, oauthRequest, signedRequest!, permissions);
  const wantsJsonCompletion = form.value.get('intent') === 'complete';

  if (form.value.get('intent') === 'prepare') {
    const user = await getCurrentUser(request);
    if (!user) return json({ ok: false, error: 'Sign in with Thingtime to continue.' }, { status: 401, headers: noStoreHeaders });

    const endpoint = normalizeThingtimeEndpoint(form.value.get('endpoint'));
    const originEndpoint = normalizeThingtimeEndpoint(requestOrigin(request));
    if (!endpoint || endpoint !== originEndpoint || !allowedThingtimeEndpoints().includes(endpoint)) {
      return json({ ok: false, error: 'Automatic sign-in can only generate a token for this Thingtime endpoint. Use Advanced settings for another endpoint.' }, { status: 400, headers: noStoreHeaders });
    }

    const requestedScopes = form.value.getAll('scope').filter((scope): scope is string => typeof scope === 'string');
    const client = await oauthRequestClient(oauthRequest, requestOrigin(request));
    const minted = await mintPatToken(user.id, {
      name: mcpConnectionTokenName(client.label, user.username),
      scopes: requestedScopes.length ? requestedScopes : [...DEFAULT_MCP_CONNECTION_SCOPES],
      expiresInMs: null,
      maxUses: null,
      visibility: 'all',
      createdVia: 'chatgpt-oauth'
    });
    if (minted.ok === false) return json({ ok: false, error: minted.error }, { status: minted.status, headers: noStoreHeaders });

    // The browser keeps the generated token only in its password field. When a
    // user explicitly regenerates it, revoke the previous generated token so a
    // scope change never quietly leaves a second all-access credential active.
    const replaceTokenId = form.value.get('replaceTokenId');
    if (typeof replaceTokenId === 'string' && replaceTokenId && replaceTokenId !== minted.tokenInfo.id) {
      const sessions = await getSessionsCollection();
      const previous = await sessions.findOne({
        jti: replaceTokenId,
        userId: user.id,
        purpose: 'pat',
        revokedAt: null,
        'meta.createdVia': 'chatgpt-oauth'
      });
      if (previous) await revokePatToken(user.id, previous.jti);
    }

    return json(
      {
        ok: true,
        token: minted.token,
        tokenId: minted.tokenInfo.id,
        account: {
          label: user.displayName?.trim() || user.username,
          username: user.username,
          endpoint,
          scopes: minted.tokenInfo.scopes
        }
      },
      { headers: noStoreHeaders }
    );
  }

  const labels = form.value.getAll('label');
  const endpoints = form.value.getAll('endpoint');
  const tokens = form.value.getAll('token');
  if (!labels.length || labels.length !== endpoints.length || labels.length !== tokens.length || labels.length > 20) {
    return oauthErrorPage(400, 'Add between one and twenty complete Thingtime accounts.');
  }

  const connections: ChatGptConnection[] = [];
  for (let index = 0; index < labels.length; index += 1) {
    const endpoint = normalizeThingtimeEndpoint(endpoints[index]);
    const label = typeof labels[index] === 'string' ? labels[index].trim().slice(0, 80) : '';
    const token = typeof tokens[index] === 'string' ? tokens[index].trim() : '';
    if (!endpoint || !label || token.length < 24 || token.length > 8192) {
      return oauthErrorPage(400, 'Every account needs a label, an allowed endpoint, and a valid personal access token.');
    }
    const inspected = await validateCredential(endpoint, token);
    if (inspected.ok === false) return oauthErrorPage(inspected.status, `Could not connect “${label}”: ${inspected.error}`);
    const { user } = inspected.value;
    connections.push({
      id: stableAccountId(user.id, endpoint, connections.filter((connection) => connection.user.id === user.id && connection.endpoint === endpoint).length),
      label,
      endpoint,
      token,
      user: inspected.value.user,
      scopes: inspected.value.scopes,
      connectedAt: new Date().toISOString()
    });
  }

  const encrypted = encryptBundle({ version: 1, defaultConnectionId: connections[0].id, connections });
  if (encrypted.ok === false) return oauthErrorPage(encrypted.status, encrypted.error);
  const expiresAt = new Date(Date.now() + OAUTH_CODE_TTL_MS);
  const codeSession = await createSession(connections[0].user.id, {
    purpose: OAUTH_CODE_PURPOSE,
    expiresAt,
    meta: {
      ...oauthCodeMetadata(oauthRequest),
      ciphertext: encrypted.value
    }
  });
  const code = await signJwt({ sub: connections[0].user.id, jti: codeSession.jti, expiresIn: '5m' });
  return completeOAuthCallback(oauthRequest, origin, { code }, wantsJsonCompletion);
};

const invalidGrant = () => json({ error: 'invalid_grant', error_description: 'Authorization grant is invalid, expired, already used, or does not match this request' }, { status: 400, headers: noStoreHeaders });

const mintScopedOAuthBundle = async (session: SessionDoc, origin: string, permissions: readonly ChatGptOAuthPermissionScope[]): Promise<Result<{ bundle: ChatGptCredentialBundle; tokenId: string }>> => {
  const consent = session.meta?.scopedConsent;
  if (!isUuid(consent?.browserSessionJti) || !Array.isArray(consent?.scopes) || !consent.scopes.every(isKnownPatScope) ||
      !permissions.every((permission) => consent.scopes.includes(permission)) || !allowedThingtimeEndpoints().includes(origin)) {
    return { ok: false, status: 400, error: 'The approved Thingtime permissions do not match this request.' };
  }
  const [browser, user] = await Promise.all([getLiveSession(consent.browserSessionJti), findUserById(session.userId)]);
  if (!browser || (browser.purpose !== 'browser' && browser.purpose != null) || browser.userId !== session.userId || browser.meta?.activeCharacterId ||
      !user || user.accountKind === 'service' || user.meta?.temporary || characterIdentity(user)) {
    return { ok: false, status: 400, error: 'The Thingtime browser approval is no longer valid.' };
  }
  const client = await oauthRequestClient({ clientId: String(session.meta?.clientId ?? ''), redirectUri: String(session.meta?.redirectUri ?? '') }, origin);
  const minted = await mintPatToken(session.userId, {
    name: mcpConnectionTokenName(client.label, user.username), scopes: consent.scopes, expiresInMs: null,
    maxUses: null, visibility: 'all', createdVia: 'chatgpt-oauth'
  });
  if (minted.ok === false) return minted;
  const accountId = stableAccountId(session.userId, origin);
  return { ok: true, value: {
    tokenId: minted.tokenInfo.id,
    bundle: { version: 1, defaultConnectionId: accountId, connections: [{
      id: accountId, label: user.displayName?.trim() || user.username, endpoint: origin, token: minted.token,
      user: { id: session.userId, username: user.username, displayName: user.displayName ?? null },
      scopes: minted.tokenInfo.scopes, connectedAt: new Date().toISOString()
    }] }
  } };
};

const exchangeAuthorizationCodeGrant = async (params: URLSearchParams, origin: string) => {
  const code = params.get('code')?.trim() || '';
  const verifier = normalizePkceVerifier(params.get('code_verifier'));
  const clientId = params.get('client_id')?.trim() || '';
  const redirectUri = params.get('redirect_uri')?.trim() || '';
  const resource = params.get('resource')?.trim() || '';
  if (!code || !verifier || !clientId || !redirectUri || !resource || !isMcpResourceForOrigin(resource, origin)) return invalidGrant();

  const claims = await verifyJwt(code);
  if (!claims) return invalidGrant();
  const sessions = await getSessionsCollection();
  const now = new Date();
  const consumed = await sessions.findOneAndUpdate(
    {
      jti: claims.jti,
      userId: claims.sub,
      purpose: OAUTH_CODE_PURPOSE,
      revokedAt: null,
      expiresAt: { $gt: now },
      'meta.clientId': clientId,
      'meta.redirectUri': redirectUri,
      'meta.resource': resource,
      'meta.codeChallengeMethod': 'S256',
      'meta.codeChallenge': createHash('sha256').update(verifier).digest('base64url')
    },
    { $set: { revokedAt: now, 'meta.consumedAt': now } },
    { returnDocument: 'before' }
  );
  if (!consumed || !pkceVerifierMatches(verifier, consumed.meta?.codeChallenge)) return invalidGrant();

  const scope = readOAuthGrantScopes(consumed.meta?.scope);
  if (!scope) return invalidGrant();
  const permissions = requestedOAuthPermissions(scope);
  const scoped = permissions.length ? await mintScopedOAuthBundle(consumed, origin, permissions) : null;
  if (scoped?.ok === false) return json({ error: 'invalid_grant', error_description: scoped.error }, { status: scoped.status, headers: noStoreHeaders });
  const bundle = scoped?.ok ? { ok: true as const, value: scoped.value.bundle } : decryptBundle(consumed.meta?.ciphertext);
  if (bundle.ok === false) return json({ error: 'server_error', error_description: bundle.error }, { status: bundle.status, headers: noStoreHeaders });
  let connection: McpConnectionReference | undefined;
  try {
    const encrypted = encryptBundle(bundle.value);
    if (encrypted.ok === false) {
      if (scoped?.ok) await revokePatToken(claims.sub, scoped.value.tokenId);
      return json({ error: 'server_error', error_description: encrypted.error }, { status: encrypted.status, headers: noStoreHeaders });
    }
    connection = await createMcpConnection({
      userId: claims.sub, clientId, resource, ciphertext: encrypted.value,
      connectionId: isUuid(consumed.meta?.connectionId) ? consumed.meta.connectionId : crypto.randomUUID()
    });
    const access = await createMcpAccessGrant({ userId: claims.sub, resource, connection, scope });
    const refreshToken = hasOfflineAccess(scope) ? await createMcpRefreshGrant({ userId: claims.sub, clientId, resource, connection, scope }) : null;
    return json({ access_token: access.accessToken, token_type: 'Bearer', scope: scope.join(' '), ...(refreshToken ? { refresh_token: refreshToken } : {}) }, { headers: noStoreHeaders });
  } catch (error) {
    if (scoped?.ok) await revokePatToken(claims.sub, scoped.value.tokenId);
    if (connection) await revokeSession(connection.sessionJti);
    throw error;
  }
};

const exchangeRefreshTokenGrant = async (params: URLSearchParams, origin: string) => {
  const refreshToken = params.get('refresh_token')?.trim() || '';
  const clientId = params.get('client_id')?.trim() || '';
  const requestedResource = params.get('resource');
  const resource = requestedResource?.trim() || '';
  const requestedScope = params.get('scope');
  if (!refreshToken || !clientId || (requestedResource !== null && (!resource || !isMcpResourceForOrigin(resource, origin)))) return invalidGrant();

  const claims = await verifyJwt(refreshToken);
  if (!claims) return invalidGrant();
  const now = new Date();
  const refreshFilter: Record<string, unknown> = {
    jti: claims.jti,
    userId: claims.sub,
    purpose: MCP_REFRESH_SESSION_PURPOSE,
    revokedAt: null,
    'meta.clientId': clientId
  };
  Object.assign(refreshFilter, infiniteExpiryFilter(now));
  if (resource) refreshFilter['meta.resource'] = resource;
  const sessions = await getSessionsCollection();
  const pending = await sessions.findOne(refreshFilter);
  const scope = pending && readOAuthGrantScopes(pending.meta?.scope, CHATGPT_BASE_OAUTH_SCOPES);
  if (!scope || !isMcpResourceForOrigin(pending?.meta?.resource, origin)) return invalidGrant();
  if (requestedScope !== null) {
    const requested = normalizeChatGptOAuthScopes(requestedScope.split(/\s+/));
    if (!requested || requested.length !== scope.length || !requested.every((value) => scope.includes(value))) {
      return json({ error: 'invalid_scope', error_description: 'Refresh cannot change permissions; authorize the requested scopes again.' }, { status: 400, headers: noStoreHeaders });
    }
  }
  const resolved = await resolveMcpBundle(pending!, origin);
  const connection = connectionReferenceFromMeta(pending!.meta);
  if (resolved.ok === false || !resolved.value.connection || !connection) return invalidGrant();
  const permissions = requestedOAuthPermissions(scope);
  if (permissions.length) {
    // New scoped grants have one approved account. A revoked backing PAT may
    // never be advertised as still authorizing this OAuth permission.
    const account = accountFor(resolved.value.bundle, undefined);
    if (account?.endpoint !== origin) return invalidGrant();
    const live = await resolvePatIntrospection(new Request(`${origin}/api/v1/tokens/self`, { headers: { Authorization: `Bearer ${account.token}` } }));
    if (live.ok === false || live.token.status !== 'active' || live.user.id !== claims.sub || !permissions.every((permission) => live.token.scopes.includes(permission))) return invalidGrant();
  }
  const consumed = await sessions.findOneAndUpdate(refreshFilter, consumedSessionPipeline(now), { returnDocument: 'before' });
  if (!consumed) return invalidGrant();

  const extended = await (await getSessionsCollection()).updateOne(
    {
      jti: connection.sessionJti,
      userId: claims.sub,
      purpose: MCP_CONNECTION_PURPOSE,
      revokedAt: null,
      'meta.connectionId': connection.connectionId,
      ...infiniteExpiryFilter(now)
    },
    { $set: { 'meta.updatedAt': now } }
  );
  if (!extended.matchedCount) return invalidGrant();

  const storedResource = typeof consumed.meta?.resource === 'string' ? consumed.meta.resource : '';
  const access = await createMcpAccessGrant({ userId: claims.sub, resource: storedResource, connection, scope });
  const nextRefreshToken = await createMcpRefreshGrant({ userId: claims.sub, clientId, resource: storedResource, connection, scope });
  return json(
    {
      access_token: access.accessToken,
      token_type: 'Bearer',
      refresh_token: nextRefreshToken,
      scope: scope.join(' ')
    },
    { headers: noStoreHeaders }
  );
};

export const exchangeChatGptAuthorizationCode = async ({ request }: { request: Request }) => {
  const form = await formBody(request);
  if (form.ok === false) return json({ error: 'invalid_request', error_description: form.error }, { status: form.status, headers: noStoreHeaders });
  const params = form.value;
  const origin = requestOrigin(request);
  if (params.get('grant_type') === 'authorization_code') return exchangeAuthorizationCodeGrant(params, origin);
  if (params.get('grant_type') === 'refresh_token') return exchangeRefreshTokenGrant(params, origin);
  return json({ error: 'unsupported_grant_type', error_description: 'grant_type must be authorization_code or refresh_token' }, { status: 400, headers: noStoreHeaders });
};

type McpSession = {
  session: SessionDoc;
  bundle: ChatGptCredentialBundle;
  connection: SessionDoc | null;
  persistBundle?: (bundle: ChatGptCredentialBundle) => Promise<Result<void>>;
  mutationStore?: MutationStore;
};

const persistMcpBundle = async (context: McpSession): Promise<Result<void>> => {
  if (context.persistBundle) return context.persistBundle(context.bundle);
  const encrypted = encryptBundle(context.bundle);
  if (encrypted.ok === false) return { ok: false, status: encrypted.status, error: encrypted.error };
  const sessions = await getSessionsCollection();
  const now = new Date();
  if (context.connection) {
    const reference = connectionReferenceFromMeta(context.session.meta);
    if (!reference) return { ok: false, status: 401, error: 'This Thingtime MCP connection is invalid' };
    const updated = await sessions.updateOne(
      {
        jti: context.connection.jti,
        userId: context.session.userId,
        purpose: MCP_CONNECTION_PURPOSE,
        revokedAt: null,
        'meta.connectionId': reference.connectionId,
        ...infiniteExpiryFilter(now)
      },
      { $set: { 'meta.ciphertext': encrypted.value, 'meta.updatedAt': now } }
    );
    if (!updated.matchedCount) return { ok: false, status: 401, error: 'This Thingtime MCP connection is no longer active' };
    return { ok: true, value: undefined };
  }

  const updated = await sessions.updateOne(
    { jti: context.session.jti, purpose: MCP_SESSION_PURPOSE, revokedAt: null, ...infiniteExpiryFilter(now) },
    { $set: { 'meta.ciphertext': encrypted.value, 'meta.updatedAt': now } }
  );
  if (!updated.matchedCount) return { ok: false, status: 401, error: 'This Thingtime MCP connection is no longer active' };
  return { ok: true, value: undefined };
};

const revokeMcpConnection = async (context: McpSession) => {
  const reference = connectionReferenceFromMeta(context.session.meta);
  const sessions = await getSessionsCollection();
  const now = new Date();
  const mutationPurposes = ['chatgpt-mcp-mutation', 'chatgpt-mcp-mutation-chunk'];
  if (!context.connection || !reference) {
    await revokeSession(context.session.jti);
    await sessions.updateMany({
      userId: context.session.userId,
      purpose: { $in: mutationPurposes },
      revokedAt: null,
      'meta.connectionSessionJti': context.session.jti
    }, revokedSessionPipeline(now));
    return;
  }
  // Bridge sessions no longer expire on their own, so a disconnect has to leave
  // behind a reap date: the sessions TTL index skips expiresAt: null, and these
  // revoked records would accumulate forever without one. revokedSessionPipeline
  // fills a missing expiry and preserves a real one (legacy bridge sessions
  // minted before the infinite-expiry switch still carry theirs).
  const revoked = [...revokedSessionPipeline(now), { $set: { 'meta.revokedAt': now } }];
  await Promise.all([
    sessions.updateOne(
      {
        jti: context.connection.jti,
        userId: context.session.userId,
        purpose: MCP_CONNECTION_PURPOSE,
        revokedAt: null,
        'meta.connectionId': reference.connectionId
      },
      revoked
    ),
    sessions.updateMany(
      {
        userId: context.session.userId,
        purpose: { $in: [MCP_SESSION_PURPOSE, MCP_REFRESH_SESSION_PURPOSE, ...mutationPurposes] },
        revokedAt: null,
        'meta.connectionSessionJti': context.connection.jti
      },
      revoked
    )
  ]);
};

const resolveMcpSession = async (request: Request): Promise<Result<McpSession>> => {
  const header = request.headers.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, error: 'Authentication required' };
  const claims = await verifyJwt(token);
  if (!claims) return { ok: false, status: 401, error: 'Authentication required' };
  const session = await getLiveSession(claims.jti);
  if (
    !session ||
    session.purpose !== MCP_SESSION_PURPOSE ||
    String(session.userId) !== claims.sub
  ) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }
  const resolved = await resolveMcpBundle(session, requestOrigin(request));
  if (resolved.ok === false) return { ok: false, status: resolved.status, error: resolved.error };
  return { ok: true, value: { session, bundle: resolved.value.bundle, connection: resolved.value.connection } };
};

const publicConnection = (connection: ChatGptConnection) => ({
  id: connection.id,
  label: connection.label,
  endpoint: connection.endpoint,
  username: connection.user.username,
  displayName: connection.user.displayName,
  scopes: connection.scopes,
  connectedAt: connection.connectedAt
});

const accountFor = (bundle: ChatGptCredentialBundle, accountId: unknown): ChatGptConnection | null => {
  const selected = typeof accountId === 'string' && accountId ? accountId : bundle.defaultConnectionId;
  return bundle.connections.find((connection) => connection.id === selected) || null;
};

const asRecord = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null);
const stringValue = (value: unknown, max = 2048) => (typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : null);
const boundedLimit = (value: unknown) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? Math.min(number, 100) : undefined;
};

const boundedStringList = (value: unknown, max = 100): string[] | null => {
  if (!Array.isArray(value) || !value.length || value.length > max) return null;
  const strings = value.map((entry) => stringValue(entry, 128));
  if (strings.some((entry) => !entry)) return null;
  return [...new Set(strings as string[])];
};

const accountScopeCovers = (account: ChatGptConnection, required: string): boolean =>
  account.scopes.some((scope) => scope === required || required.startsWith(`${scope}.`));

const AGENT_REPORTING_REQUIREMENTS = {
  'api.agent-reporting': '1.0.0',
  'api.auth-characters': '1.0.0',
  'api.agent-overview': '2.0.0'
} as const;

// Negotiate afresh on each call: deployment changes and a repaired manifest must
// never remain hidden behind an earlier rejection or a different account origin.
const requireFeatures = async (account: ChatGptConnection, what: string, requirements: Record<string, string>): Promise<Result<true>> => {
  const result = await endpointRequest(account.endpoint, account.token, THINGTIME_CAPABILITY_MANIFEST_PATH);
  if (result.ok === false) return result;
  const manifest = asRecord(result.value);
  if (manifest?.schemaVersion !== 1 || manifest.origin !== account.endpoint) {
    return { ok: false, status: 409, error: `${what} requires a valid capability manifest bound to the selected Thingtime origin` };
  }
  const features = asRecord(manifest.features);
  for (const [feature, minimum] of Object.entries(requirements)) {
    const version = asRecord(features?.[feature])?.version;
    if (typeof version !== 'string' || !capabilitySatisfies(version, minimum)) {
      return { ok: false, status: 409, error: `${what} requires ${feature} ${minimum} at the selected origin` };
    }
  }
  return { ok: true, value: true };
};
const requireAgentReporting = (account: ChatGptConnection, minimumReporting = '1.0.0') =>
  requireFeatures(account, 'Agent reporting', { ...AGENT_REPORTING_REQUIREMENTS, 'api.agent-reporting': minimumReporting });

type ConnectorPolicy = { confirmations: ConnectorConfirmations; source: 'account-settings' | 'safe-default' };

const readConnectorPolicy = async (account: ChatGptConnection): Promise<ConnectorPolicy> => {
  const fallback = (): ConnectorPolicy => ({ confirmations: effectiveConnectorConfirmations(), source: 'safe-default' });
  // Never cache a disabled preference or look it up at another origin.
  const manifestResult = await endpointRequest(account.endpoint, '', THINGTIME_CAPABILITY_MANIFEST_PATH);
  if (!manifestResult.ok) return fallback();
  const manifest = asRecord(manifestResult.value);
  const version = asRecord(asRecord(manifest?.features)?.[CONNECTOR_PROTECTIONS_FEATURE])?.version;
  if (manifest?.schemaVersion !== 1 || manifest.origin !== account.endpoint ||
      typeof version !== 'string' || !capabilitySatisfies(version, CONNECTOR_PROTECTIONS_VERSION)) return fallback();
  const result = await endpointRequest(account.endpoint, account.token, CONNECTOR_PROTECTIONS_PATH);
  const payload = result.ok ? asRecord(result.value) : null;
  const confirmations = payload?.ok === true && payload.accountId === account.user.id
    ? parseConnectorConfirmations(payload.confirmations) : null;
  return confirmations ? { confirmations, source: 'account-settings' } : fallback();
};

const previewConfirmationActions = (preview: LimitlessMutationPreview, workflow = false): ConnectorConfirmationAction[] => [
  ...(preview.source?.kind === 'undo' ? ['undo'] as const : []),
  ...(workflow || preview.source?.kind === 'workflow' ? ['workflow'] as const : []),
  ...preview.operations.flatMap(item => connectorConfirmationsForMutation(item.action, item.thing ?? item.patch, item.before))
];

const describeConnectorConfirmation = async (account: ChatGptConnection, actions: Iterable<ConnectorConfirmationAction>, policy?: ConnectorPolicy) => {
  const active = policy ?? await readConnectorPolicy(account);
  const confirmationActions = requiredConnectorConfirmations(active.confirmations, actions);
  return { confirmationRequired: confirmationActions.length > 0, confirmationActions, confirmationSource: active.source };
};

const requireConnectorConfirmation = async (account: ChatGptConnection, confirmed: unknown, actions: Iterable<ConnectorConfirmationAction>, policy?: ConnectorPolicy) => {
  // The client assertion of explicit approval is separate from host approvals,
  // token scopes, and upstream authorization.
  if (confirmed === true) return null;
  const details = await describeConnectorConfirmation(account, actions, policy);
  return details.confirmationRequired
    ? { error: 'Review the selected account, targets, and effects and obtain the user’s explicit confirmation before retrying with confirmed=true.',
        code: 'confirmation_required', status: 409, account: publicConnection(account), ...details }
    : null;
};

const requireDirectChangeConfirmation = async (
  account: ChatGptConnection, confirmed: unknown, action: 'update' | 'delete', id: string, payload?: unknown
) => {
  if (confirmed === true) return null;
  const policy = await readConnectorPolicy(account);
  const base = await requireConnectorConfirmation(account, confirmed, connectorConfirmationsForMutation(action, payload), policy);
  if (base) return base;
  if (!(['comment', 'reaction', 'save', 'share'] as const).some(key => policy.confirmations[key])) return null;
  const current = await readExactThing(account, id);
  if (current.ok === false) return { error: current.error, status: current.status };
  return requireConnectorConfirmation(account, confirmed, connectorConfirmationsForMutation(action, payload, current.value), policy);
};

const directConfirmationActions = {
  comment_on_thingtime_thing: 'comment',
  react_to_thingtime_thing: 'reaction',
  save_thingtime_thing: 'save',
  share_thingtime_thing: 'share'
} as const satisfies Record<string, ConnectorConfirmationAction>;

const requiredScopeForOperation = (operation: LimitlessMutationOperation): string =>
  operation.action === 'create' ? 'things.create' : operation.action === 'update' ? 'things.update' : 'things.delete';

const readExactThing = async (account: ChatGptConnection, id: string): Promise<Result<Record<string, unknown>>> => {
  const upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/things', { query: { id }, wholeThing: true });
  if (upstream.ok === false) return upstream;
  const payload = asRecord(upstream.value);
  const thing = payload ? asRecord(payload.thing) : null;
  return thing ? { ok: true, value: thing } : { ok: false, status: 502, error: 'Thingtime endpoint returned no Thing' };
};

const mutationStorage = (context: McpSession, account: ChatGptConnection) => {
  const key = configuredCipherKey();
  const store = context.mutationStore || (key ? createMutationStore(key) : null);
  const scope: MutationStorageScope = {
    ownerId: context.session.userId,
    connectionSessionJti: context.connection?.jti || context.session.jti,
    resource: context.session.meta?.resource,
    accountId: account.id,
    endpoint: account.endpoint
  };
  return store && scope.ownerId && scope.connectionSessionJti && scope.resource ? { store, scope } : null;
};

const storageFailure = (): Failure => ({ ok: false, status: 503, error: 'Encrypted MCP mutation storage is unavailable' });

const upsertWorkflowRun = (bundle: ChatGptCredentialBundle, run: ThingtimeMcpWorkflowRun) => {
  bundle.runs = [...(bundle.runs || []).filter((entry) => entry.id !== run.id), run].slice(-MAX_LIMITLESS_WORKFLOW_RUNS);
};

const PREVIEW_PAGE_BYTES = 256 * 1024; // Delivery target only; always deliver one complete Thing.
const reviewPage = (preview: LimitlessMutationPreview, start = 0) => {
  const operations = [];
  let bytes = 0;
  for (let index = start; index < preview.operations.length; index += 1) {
    const item = preview.operations[index];
    // Return each canonical view once. The mutation inputs and inverse remain
    // server-side and are never reconstructed from these presentation fields.
    const view = { action: item.action, id: item.id, expectedUpdatedAt: item.expectedUpdatedAt, before: item.before, after: item.after, summary: item.summary };
    const size = Buffer.byteLength(JSON.stringify(view));
    if (operations.length && bytes + size > PREVIEW_PAGE_BYTES) break;
    operations.push(view);
    bytes += size;
  }
  const end = start + operations.length;
  return {
    version: preview.version,
    previewId: preview.previewId,
    accountId: preview.accountId,
    createdAt: preview.createdAt,
    source: preview.source,
    operations,
    total: preview.operations.length,
    cursor: start,
    nextCursor: end < preview.operations.length ? end : null
  };
};

const uploadIdValue = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : null;
const nonnegativeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

const stageMutationPlan = async (context: McpSession, account: ChatGptConnection, args: Record<string, unknown>) => {
  const id = uploadIdValue(args.id);
  const operations = Array.isArray(args.operations) && args.operations.length ? args.operations : null;
  const data = typeof args.data === 'string' && args.data.length ? args.data : null;
  if (!id || !nonnegativeInteger(args.part) || Boolean(operations) === Boolean(data)) {
    return { error: 'id, a non-negative part number, and exactly one of operations or data are required', status: 400 };
  }
  const storage = mutationStorage(context, account);
  if (!storage) return storageFailure();
  if (operations) {
    const checked = normalizeLimitlessMutationOperations(operations);
    if (checked.ok === false) return { error: checked.error, status: 400 };
    for (const operation of checked.value) {
      if (!accountScopeCovers(account, requiredScopeForOperation(operation))) return { error: `The selected Thingtime token needs ${requiredScopeForOperation(operation)}`, status: 403 };
    }
  } else if (!['things.create', 'things.update', 'things.delete'].some((scope) => accountScopeCovers(account, scope))) {
    return { error: 'The selected Thingtime token needs a Thing mutation scope', status: 403 };
  }
  try {
    // Keep the original bytes/shape; retries of a part lacking create IDs
    // remain identical. Stable create IDs are assigned once on preview.
    const result = await storage.store.put(storage.scope, 'upload', `${id}:${args.part}`, operations ?? data);
    return result === 'conflict'
      ? { error: 'This plan part already contains different operations', status: 409 }
      : { id, part: args.part, staged: true };
  } catch {
    return storageFailure();
  }
};

const readStagedOperations = async (context: McpSession, account: ChatGptConnection, raw: unknown): Promise<Result<unknown[]>> => {
  const staged = asRecord(raw);
  const id = uploadIdValue(staged?.id);
  if (!id || !nonnegativeInteger(staged?.parts) || staged.parts === 0) {
    return { ok: false, status: 400, error: 'stagedPlan needs its id and positive part count' };
  }
  const storage = mutationStorage(context, account);
  if (!storage) return storageFailure();
  try {
    const operations: unknown[] = [];
    const data: string[] = [];
    for (let index = 0; index < staged.parts; index += 1) {
      const part = await storage.store.get(storage.scope, 'upload', `${id}:${index}`);
      if (!part) return { ok: false, status: 409, error: `Plan part ${index} is missing or expired` };
      if (Array.isArray(part.value) && data.length === 0) {
        for (const operation of part.value) operations.push(operation);
      } else if (typeof part.value === 'string' && operations.length === 0) {
        data.push(part.value);
      } else {
        return { ok: false, status: 400, error: 'Use the same data or operations format for every part of a staged plan' };
      }
    }
    if (data.length) {
      try {
        const parsed = JSON.parse(data.join(''));
        if (Array.isArray(parsed)) return { ok: true, value: parsed };
      } catch { /* Return the same parse error for all invalid staged JSON. */ }
      return { ok: false, status: 400, error: 'Staged data must concatenate to one JSON operations array' };
    }
    return { ok: true, value: operations };
  } catch {
    return storageFailure();
  }
};

const previewMutations = async (
  context: McpSession,
  account: ChatGptConnection,
  rawOperations: unknown,
  source?: LimitlessMutationPreview['source']
): Promise<Result<{ preview: LimitlessMutationPreview; receipt: string }>> => {
  const normalized = normalizeLimitlessMutationOperations(rawOperations);
  if (normalized.ok === false) return { ok: false, status: 400, error: normalized.error };
  for (const operation of normalized.value) {
    const required = requiredScopeForOperation(operation);
    if (!accountScopeCovers(account, required)) {
      return { ok: false, status: 403, error: `The selected Thingtime token needs ${required} for Thing ${operation.id}` };
    }
  }

  const beforeById = new Map<string, Record<string, unknown>>();
  for (const operation of normalized.value) {
    const current = await readExactThing(account, operation.id);
    if (operation.action === 'create') {
      if (current.ok === true) beforeById.set(operation.id, current.value);
      else if (current.status !== 404) return { ok: false, status: current.status, error: current.error };
      continue;
    }
    if (current.ok === false) {
      return current.status === 404 ? { ok: false, status: 404, error: `thing_not_found:${operation.id}` } : current;
    }
    beforeById.set(operation.id, current.value);
  }

  const built = buildLimitlessMutationPreview({ accountId: account.id, operations: normalized.value, beforeById });
  if (built.ok === false) return { ok: false, status: built.error.startsWith('thing_not_found') ? 404 : 409, error: built.error };
  if (source) built.value.source = source;
  const storage = mutationStorage(context, account);
  if (!storage) return storageFailure();
  try {
    const saved = await storage.store.put(storage.scope, 'preview', built.value.previewId, built.value);
    if (saved === 'conflict') return { ok: false, status: 409, error: 'Mutation preview already exists with different contents' };
    const receipt = await signPurposeToken(THINGTIME_MUTATION_RECEIPT_PURPOSE, {
      previewId: built.value.previewId,
      digest: mutationDigest(built.value),
      accountId: account.id
    }, '30m');
    return { ok: true, value: { preview: built.value, receipt } };
  } catch {
    return storageFailure();
  }
};

const previewFromReceipt = async (context: McpSession, account: ChatGptConnection, receipt: unknown): Promise<Result<LimitlessMutationPreview>> => {
  const invalid = { ok: false as const, status: 400, error: 'The mutation preview receipt is invalid or expired' };
  // Receipts carry a fixed-size digest and identifier, never document bytes.
  if (typeof receipt !== 'string' || receipt.length > MAX_REQUEST_BYTES) return invalid;
  const claims = await verifyPurposeToken(receipt, THINGTIME_MUTATION_RECEIPT_PURPOSE);
  if (typeof claims?.previewId !== 'string' || typeof claims?.digest !== 'string') return invalid;
  if (claims.accountId !== account.id) return { ok: false, status: 409, error: 'The preview receipt belongs to a different Thingtime account' };
  const storage = mutationStorage(context, account);
  if (!storage) return storageFailure();
  try {
    const stored = await storage.store.get(storage.scope, 'preview', claims.previewId);
    const preview = asRecord(stored?.value);
    if (!preview || stored?.digest !== claims.digest || preview.previewId !== claims.previewId || preview.version !== 1 || preview.accountId !== account.id) return invalid;
    return { ok: true, value: preview as unknown as LimitlessMutationPreview };
  } catch {
    return storageFailure();
  }
};

const preflightPreview = async (account: ChatGptConnection, preview: LimitlessMutationPreview): Promise<Result<void>> => {
  for (const operation of preview.operations) {
    const required = requiredScopeForOperation(operation);
    if (!accountScopeCovers(account, required)) return { ok: false, status: 403, error: `The selected Thingtime token needs ${required}` };
    const current = await readExactThing(account, operation.id);
    if (operation.action === 'create') {
      if (current.ok === true) return { ok: false, status: 409, error: `Thing ${operation.id} was created after the preview; build a new preview` };
      if (current.status !== 404) return { ok: false, status: current.status, error: current.error };
      continue;
    }
    if (current.ok === false) return { ok: false, status: 409, error: `Thing ${operation.id} changed or disappeared after the preview` };
    if (operation.expectedUpdatedAt && current.value.updatedAt !== operation.expectedUpdatedAt) {
      return { ok: false, status: 409, error: `Thing ${operation.id} changed after the preview; build a new preview` };
    }
  }
  return { ok: true, value: undefined };
};

const applyMutationOperation = async (account: ChatGptConnection, operation: LimitlessMutationOperation): Promise<Result<unknown>> => {
  if (operation.action === 'create') {
    return endpointRequest(account.endpoint, account.token, '/api/v1/things', { method: 'POST', body: operation.thing, wholeThing: true });
  }
  if (operation.action === 'update') {
    return endpointRequest(account.endpoint, account.token, '/api/v1/things/update', {
      method: 'POST',
      wholeThing: true,
      body: {
        ...(operation.patch || {}),
        id: operation.id,
        ...(operation.replaceCrystal ? { replaceCrystal: true } : {}),
        ...(operation.expectedUpdatedAt ? { expectedUpdatedAt: operation.expectedUpdatedAt } : {})
      }
    });
  }
  return endpointRequest(account.endpoint, account.token, '/api/v1/things/delete', {
    method: 'POST',
    body: { id: operation.id, ...(operation.expectedUpdatedAt ? { expectedUpdatedAt: operation.expectedUpdatedAt } : {}) }
  });
};

const applyMutationPreview = async (
  account: ChatGptConnection,
  preview: LimitlessMutationPreview
): Promise<{ history: ThingtimeMcpHistoryEntry; applied: number }> => {
  const results: ThingtimeMcpHistoryEntry['results'] = [];
  const inverseOperations: LimitlessMutationOperation[] = [];
  const inverseById = new Map(preview.inverseOperations.map((item) => [item.id, item]));
  let stopped = false;
  for (const item of preview.operations) {
    if (stopped) {
      results.push({ action: item.action, id: item.id, ok: false, error: 'Not attempted after an earlier operation failed' });
      continue;
    }
    const result = await applyMutationOperation(account, item);
    if (result.ok === true) {
      results.push({ action: item.action, id: item.id, ok: true });
      const inverse = inverseById.get(item.id);
      const upstream = asRecord(result.value);
      const revision = asRecord(upstream?.thing)?.updatedAt ?? asRecord(upstream?.post)?.updatedAt;
      if (inverse?.action === 'create') inverseOperations.push(inverse);
      else if (inverse && typeof revision === 'string' && Number.isFinite(Date.parse(revision))) {
        inverseOperations.push({ ...inverse, expectedUpdatedAt: revision });
      }
    } else {
      results.push({ action: item.action, id: item.id, ok: false, error: result.error });
      stopped = true;
    }
  }
  const succeeded = results.filter((entry) => entry.ok).length;
  const history: ThingtimeMcpHistoryEntry = {
    id: `${Date.now().toString().padStart(13, '0')}-${preview.previewId}`,
    accountId: account.id,
    createdAt: new Date().toISOString(),
    action: preview.source?.kind === 'undo' ? 'undo' : 'apply',
    status: succeeded === results.length ? 'succeeded' : succeeded ? 'partial' : 'failed',
    summaries: preview.operations.map((entry) => entry.summary),
    results,
    ...(inverseOperations.length ? { inverseOperations: inverseOperations.reverse() } : {})
  };
  return { history, applied: succeeded };
};

const historyView = (history: ThingtimeMcpHistoryEntry, start = 0) => {
  const { summaries, results, inverseOperations, ...metadata } = history;
  const end = Math.min(start + 100, results.length);
  return {
    ...metadata, summaries: summaries.slice(start, end), results: results.slice(start, end),
    undoAvailable: Boolean(inverseOperations?.length),
    total: results.length,
    nextCursor: end < results.length ? end : null
  };
};

const historySummary = (history: ThingtimeMcpHistoryEntry) => ({
  id: history.id,
  accountId: history.accountId,
  createdAt: history.createdAt,
  action: history.action,
  status: history.status,
  total: history.results.length,
  undoAvailable: Boolean(history.inverseOperations?.length)
});

const storedHistory = async (context: McpSession, account: ChatGptConnection, id: string) => {
  const storage = mutationStorage(context, account);
  const value = storage ? (await storage.store.get(storage.scope, 'history', id))?.value : null;
  return (value as ThingtimeMcpHistoryEntry | null) ??
    (context.bundle.history || []).find((entry) => entry.id === id && entry.accountId === account.id) ?? null;
};

const oauthSecurityScheme = [{ type: 'oauth2', scopes: ['thingtime'] }] as const;
const loginSecuritySchemes = [{ type: 'noauth' }, ...oauthSecurityScheme] as const;
const protectedToolContract = {
  title: 'Thingtime action',
  securitySchemes: oauthSecurityScheme,
  // Some existing MCP clients read the legacy metadata mirror. Keeping it in
  // sync with the standard field makes the OAuth requirement unambiguous.
  _meta: {
    securitySchemes: oauthSecurityScheme,
    ui: { resourceUri: THINGTIME_MCP_UI_RESOURCE_URI },
    'openai/outputTemplate': THINGTIME_MCP_UI_RESOURCE_URI
  },
  outputSchema: { type: 'object', additionalProperties: true }
} as const;

const loginToolContract = {
  ...protectedToolContract,
  securitySchemes: loginSecuritySchemes,
  _meta: {
    ...protectedToolContract._meta,
    securitySchemes: loginSecuritySchemes
  }
} as const;

const protectedTool = <T extends Record<string, unknown>>(tool: T) => ({ ...protectedToolContract, ...tool });
const loginTool = <T extends Record<string, unknown>>(tool: T) => ({ ...loginToolContract, ...tool });

type ChatGptMcpToolName = keyof typeof CHATGPT_MCP_TOOL_FEATURES;
const protectedThingtimeTool = <T extends Record<string, unknown> & { name: ChatGptMcpToolName }>(tool: T) => protectedTool(tool);
const toolWithPermissions = <T extends Record<string, unknown> & { name: ChatGptMcpToolName }>(tool: T, permissions: readonly ChatGptOAuthPermissionScope[]) => {
  const securitySchemes = [{ type: 'oauth2', scopes: ['thingtime', ...permissions] }] as const;
  return { ...protectedThingtimeTool(tool), securitySchemes, _meta: { ...protectedToolContract._meta, securitySchemes } };
};
const confirmationArgument = {
  type: 'boolean',
  description: 'Set true only after the user explicitly confirms this action or the exact signed plan. Omit it when Thingtime does not require confirmation. Host approvals still apply.'
} as const;

const loginThingtimeTool = <T extends Record<string, unknown> & { name: 'login_thingtime' }>(tool: T) => loginTool(tool);

const agentTaskIdentityProperties = {
  accountId: { type: 'string', description: 'Exact connected account ID; origin comes only from that connection.' },
  externalTaskId: { type: 'string', minLength: 1, description: 'Stable chat/task identity, reused across restarts.' }
};
const agentReportActionNames = ['createProject', 'createTask', 'updateTask', 'updateWorkItem', 'createAgent', 'addTodo', 'completeTodo', 'addProgress', 'askQuestion', 'answerQuestion', 'recordMeasurements', 'recordTokenUsage', 'recordProgressPercent', 'recordStartTime', 'recordEndTime', 'readOverview'] as const;
const reportingTool = <T extends Record<string, unknown> & { name: ChatGptMcpToolName }>(tool: T) => toolWithPermissions(tool, ['agents.report']);
const publishingTool = <T extends Record<string, unknown> & { name: ChatGptMcpToolName }>(tool: T) => toolWithPermissions(tool, ['agents.report', 'agents.publish']);
const reportingTools = [
  reportingTool({
    name: 'prepare_thingtime_agent_task', title: 'Prepare private agent task reporting',
    description: 'Reuse or prepare a distinct task Character and binding to the existing private saved workspace. Requires independent agents.report authorization and compatible selected-origin capabilities. Standing authorization for private task lifecycle reporting permits this bounded operation without repeat confirmation. Never falls back to the public owner identity or creates replacement workspace schemas.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['externalTaskId', 'displayName', 'workspace'], properties: {
      ...agentTaskIdentityProperties, displayName: { type: 'string', minLength: 1 }, parentExternalTaskId: { type: 'string', minLength: 1, description: 'Optional stable parent task identity in this same owner/origin/workspace. The server derives exact private parent/project links and read grants; arbitrary parent IDs are not accepted.' },
      workspace: { type: 'object', additionalProperties: false, required: ['pages', 'schemas', 'actions'], properties: {
        subspaceId: { type: 'string' }, subspaceSlug: { type: 'string' },
        pages: { type: 'object', additionalProperties: false, required: ['overview', 'taskDetail'], properties: { overview: { type: 'string' }, taskDetail: { type: 'string' } } },
        schemas: { type: 'object', additionalProperties: false, required: ['project', 'task', 'agent', 'todo', 'progress', 'question'], properties: Object.fromEntries(['project', 'task', 'agent', 'todo', 'progress', 'question'].map((key) => [key, { type: 'string' }])) },
        actions: { type: 'object', additionalProperties: false, properties: Object.fromEntries(agentReportActionNames.map((key) => [key, { type: 'string' }])) }
      } }
    } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  reportingTool({
    name: 'get_thingtime_agent_task', title: 'Read private agent task binding',
    description: 'Read the existing private task binding by stable task identity. Requires agents.report and origin-bound capability negotiation. Returns safe Character/workspace/record IDs without credentials or private ownership links.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['externalTaskId'], properties: { ...agentTaskIdentityProperties, recordIds: { type: 'array', uniqueItems: true, items: { type: 'string' }, description: 'Optional exact IDs of this task Character’s private workspace Data Things for independent ACL-checked readback.' }, postIds: { type: 'array', uniqueItems: true, items: { type: 'string' }, description: 'Optional exact IDs of posts this task published, for readback with their attachments and moderation state. Requires api.agent-reporting 1.3.0.' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  reportingTool({
    name: 'report_thingtime_agent_task', title: 'Report private agent task progress',
    description: 'Invoke one registered saved workspace reporting Action through the bound task Character. Reuse requestId and immutable inputs after uncertain completion. Standing authorization permits private lifecycle updates without repeat confirmation; generic mutation and security confirmations remain unchanged. No arbitrary Action ID, route, URL or public identity fallback is accepted.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['externalTaskId', 'requestId', 'actionName', 'inputs'], properties: { ...agentTaskIdentityProperties, requestId: { type: 'string', format: 'uuid' }, actionName: { type: 'string', enum: agentReportActionNames }, inputs: { type: 'object' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  reportingTool({
    name: 'coordinate_thingtime_agent_task', title: 'Maintain private agent coordination post',
    description: 'Create or update this task’s single private coordination post as its distinct Character in the bound existing Thingtime Agents subspace. Reuses the stable task post and immutable requestId; requires an explicit renderComponent definition or saved Component reference. Standing private coordination authorization permits this bounded operation without repeat confirmation. Cannot select arbitrary subspaces, public identity, Actions or routes.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['externalTaskId', 'requestId', 'title', 'text', 'renderComponent'], properties: { ...agentTaskIdentityProperties, requestId: { type: 'string', format: 'uuid' }, title: { type: 'string', minLength: 1 }, text: { type: 'string', minLength: 1 }, renderComponent: { type: 'object', description: 'Explicit embedded Component definition or saved Component reference supported by the canonical renderer.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  publishingTool({
    name: 'upload_thingtime_agent_file', title: 'Start a file upload for an agent post',
    description: 'Needs agents.publish as well as agents.report. Reserve one file of any type for a post by this task’s Character and get short-lived upload instructions. File bytes never pass through this tool. First measure the file: sizeBytes with `wc -c < FILE`, and the SHA-256 with `openssl dgst -sha256 -binary FILE | base64`. A file up to 8 MiB is one part. Then send each returned part from the machine that holds the file: `curl -fsS -T FILE -H "x-amz-checksum-sha256: <that header>" "<url>"`. A URL accepts only that exact length and checksum and expires after about ten minutes; call again with the same requestId and arguments for a fresh one. For a larger file omit parts to read partSizeBytes and partCount, split the file, and ask for up to 20 parts per call. Then pass uploadId to publish_thingtime_agent_post, which verifies and attaches the file. An unused upload is removed after 24 hours.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['externalTaskId', 'requestId', 'filename', 'sizeBytes'], properties: { ...agentTaskIdentityProperties,
      requestId: { type: 'string', format: 'uuid', description: 'A new UUID-v4 for each file; reuse it to resume that file.' }, filename: { type: 'string', minLength: 1 },
      contentType: { type: 'string', description: 'Declared MIME type. The stored type comes from the bytes.' }, sizeBytes: { type: 'integer', minimum: 0 },
      parts: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['partNumber', 'checksumSha256'], properties: {
        partNumber: { type: 'integer', minimum: 1 }, checksumSha256: { type: 'string', description: 'Base64 (not hex) SHA-256 of exactly this part.' } } } } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  publishingTool({
    name: 'publish_thingtime_agent_post', title: 'Publish a post as the task Character',
    description: 'Needs agents.publish as well as agents.report. Create one more ordinary post by this task’s Character in the bound private subspace, with a title, plain or rich text, tags and files uploaded with upload_thingtime_agent_file. Use tags to form a feed. Files show in list order. A retry with the same requestId and inputs returns the same post and never makes a second one; changed inputs need a new requestId. Returns the saved post read back with its attachments; moderation is pending while its text or files wait for review. Never put secrets or another person’s private data in a post or image. Cannot select another subspace, author, task or audience.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['externalTaskId', 'requestId', 'title'], properties: { ...agentTaskIdentityProperties, requestId: { type: 'string', format: 'uuid' }, title: { type: 'string', minLength: 1 },
      text: { type: 'string', description: 'Plain text. Ignored when richText is given.' },
      richText: { type: 'object', required: ['blocks'], properties: { blocks: { type: 'array', items: { type: 'object' } } }, description: 'Editor.js document, for example {"blocks":[{"type":"paragraph","data":{"text":"What changed"}}]}.' },
      tags: { type: 'array', items: { type: 'string' } },
      attachments: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['uploadId'], properties: { uploadId: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' } } } } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  })
];
const notificationTool = toolWithPermissions({
  name: 'send_thingtime_notification', title: 'Notify the connected account',
  description: 'Needs notifications.send. Save an unread notification for the connected account itself and send it to that person’s devices, for example when your work waits for their answer. It can never reach another person. Thingtime names this connection as the sender. Their notification settings apply, so a saved notification is not proof that a phone showed it. Do not use it for routine progress. Never put secrets or another person’s private data in it.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['requestId', 'title'], properties: {
    accountId: { type: 'string', description: 'Exact connected account ID; the notification goes to that account.' },
    requestId: { type: 'string', format: 'uuid', description: 'A new UUID-v4 for each notification; reuse it only to retry the same one.' },
    title: { type: 'string', minLength: 1, maxLength: 140, description: 'One line that says what it is about.' },
    text: { type: 'string', description: 'Plain text. A phone shows about the first 140 characters.' },
    href: { type: 'string', description: 'Optional page of the same Thingtime site that a click opens, such as /things or /post/ID. A query keeps only chat, thread, comment and view.' }
  } },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
}, ['notifications.send']);

export const thingtimeToolDefinitions = [
  loginThingtimeTool({
    name: 'login_thingtime',
    title: 'Log in to Thingtime',
    description: 'Use for “@Thingtime login”. This public bootstrap lets the invoking host open its native OAuth browser and own the registered callback. Pass an exact connected accountId and requiredScopes to request missing permissions with explicit consent. After approval list accounts and verify the same owner/origin before using the new account ID.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      accountId: { type: 'string', description: 'Exact existing account ID when requesting additional permissions.' },
      requiredScopes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: CHATGPT_OAUTH_PERMISSION_SCOPES }, description: 'Additional independent OAuth permissions needed for this task.' }
    } },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_accounts',
    title: 'List connected Thingtime accounts',
    description: 'Use for “@Thingtime list accounts”. List the authenticated named Thingtime accounts connected to this ChatGPT connection. No token values are returned.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'select_thingtime_account',
    title: 'Select default Thingtime account',
    description: 'Make one connected Thingtime account the default for later tool calls.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['accountId'], properties: { accountId: { type: 'string', description: 'An id returned by list_thingtime_accounts.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'remove_thingtime_account',
    title: 'Disconnect Thingtime account',
    description: 'Disconnect an account from ChatGPT. Follow its disconnect confirmation setting. The original token remains revocable in Thingtime Settings.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['accountId'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_confirmation_requirements',
    title: 'Read Thingtime connector confirmation requirements',
    description: 'Read the selected account’s current Thingtime confirmation settings before a mutation. Safe defaults require confirmation when account settings are unavailable. Connected AI app approvals are separate.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_profile',
    title: 'Get Thingtime profile',
    description: 'Read the selected connection’s Thingtime token identity and granted scopes.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  }),
  ...reportingTools,
  notificationTool,
  protectedThingtimeTool({
    name: 'get_thingtime_thing',
    title: 'Get Thingtime Thing by ID',
    description: 'Retrieve exactly one Thing by its unique ID. If the user or task provides a Thing ID, always prefer this tool over listing or searching Things. Do not use list_thingtime_things to locate a known ID.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { accountId: { type: 'string' }, id: { type: 'string', description: 'The exact unique Thing ID.' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_things',
    title: 'Get multiple Thingtime Things by ID',
    description: 'Retrieve an ordered, bounded set of exact Thing IDs in one call. Each result reports found or thing_not_found independently; never substitutes a recent page.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['ids'], properties: { accountId: { type: 'string' }, ids: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: { type: 'string' } } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_comments',
    title: 'List comments for a Thingtime Thing',
    description: 'List comments directly attached to one known Thing or comment ID. Use this targeted tool when the parent or target ID is known; do not fetch a global Things page and discard unrelated comments.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['targetId'], properties: { accountId: { type: 'string' }, targetId: { type: 'string', description: 'The exact Thing or comment ID whose direct comments should be listed.' }, cursor: { type: 'string', description: 'Optional cursor returned by the previous page.' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_things',
    title: 'List Thingtime Things',
    description: 'Browse or discover Things visible to the selected account when the exact Thing ID is unknown. DO NOT use this tool to retrieve a Thing when its exact ID is already known; use get_thingtime_thing instead.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' }, thingtime: { type: 'string' }, folder: { type: 'string' }, cursor: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'search_thingtime_things',
    title: 'Search Thingtime Things',
    description: 'Use text search to discover Things when no exact Thing ID is known. If an exact ID is supplied, prefer get_thingtime_thing.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' }, query: { type: 'string' }, thingtime: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_schemas',
    title: 'List Thingtime schemas',
    description: 'List built-in registry schemas, published user-authored schema Things, or both. Use before creating typed data when the schema is not already known.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' }, source: { type: 'string', enum: ['all', 'builtin', 'published'], default: 'all' }, query: { type: 'string' }, sort: { type: 'string', enum: ['newest', 'oldest', 'popular', 'relevance'] }, cursor: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_schema',
    title: 'Get one Thingtime schema',
    description: 'Retrieve one exact built-in schema id or one published schema Thing id, including its field contract.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { accountId: { type: 'string' }, id: { type: 'string' }, source: { type: 'string', enum: ['auto', 'builtin', 'published'], default: 'auto' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'validate_thingtime_thing',
    title: 'Validate a Thingtime Thing',
    description: 'Validate a proposed Thing payload against built-in Thingtime schemas and, for data Things carrying crystal.schemaId, the published schema field tree. This never writes.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['thing'], properties: { accountId: { type: 'string' }, thing: { type: 'object' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_related',
    title: 'Traverse Thingtime relationships',
    description: 'Traverse a known Thing through direct attached children, parent, folder children, backlinks, or a bounded thread. Relations remain target/folder based and never expose a raw database query.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id', 'relation'], properties: { accountId: { type: 'string' }, id: { type: 'string' }, relation: { type: 'string', enum: ['children', 'parent', 'folder-children', 'backlinks', 'thread'] }, kind: { type: 'string' }, cursor: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, depth: { type: 'integer', minimum: 1, maximum: 3 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_changes',
    title: 'List changed Thingtime Things',
    description: 'Poll a cursor-paginated, ACL-aware set of Things updated at or after an ISO timestamp. Clients should overlap timestamps slightly when resuming. Deletion receipts from MCP mutations live in MCP history.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['since'], properties: { accountId: { type: 'string' }, since: { type: 'string', format: 'date-time' }, cursor: { type: 'string' }, thingtime: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'stage_thingtime_mutation_plan',
    title: 'Upload a part of a large Thingtime mutation plan',
    description: 'Stage one immutable part of a large plan without changing any Thing. Choose a unique id, number parts from zero, and send complete operations arrays or consecutive data fragments of a single JSON operations array. Then call preview_thingtime_mutation with that id and part count. Repeating identical parts is safe; different contents conflict.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id', 'part'], properties: { accountId: { type: 'string' }, id: { type: 'string' }, part: { type: 'integer', minimum: 0 }, operations: { type: 'array', minItems: 1, items: { type: 'object' } }, data: { type: 'string', minLength: 1 } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_mutation_preview',
    title: 'Review the next page of a Thingtime mutation',
    description: 'Read another page of complete before/after values from the exact signed plan. Follow preview.nextCursor until it is null before reviewing the complete plan and applying it.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['receipt', 'cursor'], properties: { accountId: { type: 'string' }, receipt: { type: 'string' }, cursor: { type: 'integer', minimum: 0 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'preview_thingtime_mutation',
    title: 'Preview a safe Thingtime mutation',
    description: 'Build a signed before/after preview from operations or a stagedPlan without changing Things. Review the plan and follow confirmationRequired; apply rechecks current settings.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' }, operations: { type: 'array', minItems: 1, items: { type: 'object' } }, stagedPlan: { type: 'object', additionalProperties: false, required: ['id', 'parts'], properties: { id: { type: 'string' }, parts: { type: 'integer', minimum: 1 } } } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'apply_thingtime_mutation',
    title: 'Apply a signed Thingtime mutation',
    description: 'Apply an unexpired signed preview. Obtain explicit confirmation and pass confirmed=true when the account requires it. Every target is checked for revision changes. Operations stop on the first failure and return recorded outcomes.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['receipt'], properties: { accountId: { type: 'string' }, receipt: { type: 'string' }, confirmed: confirmationArgument, runId: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_history',
    title: 'List Thingtime MCP mutation history',
    description: 'Page through summaries of changes applied through this connection. Use get_thingtime_history for exact outcomes.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 }, cursor: { type: 'string' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_history',
    title: 'Get one Thingtime MCP history receipt',
    description: 'Read per-operation outcomes for an exact MCP history entry. Follow history.nextCursor and use undo_thingtime_mutation to review any available undo.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['historyId'], properties: { accountId: { type: 'string' }, historyId: { type: 'string' }, cursor: { type: 'integer', minimum: 0 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'undo_thingtime_mutation',
    title: 'Preview undo for a Thingtime MCP mutation',
    description: 'Build a fresh signed undo preview. Review it, follow confirmationRequired, and apply the exact receipt with apply_thingtime_mutation.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['historyId'], properties: { accountId: { type: 'string' }, historyId: { type: 'string' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'list_thingtime_capabilities',
    title: 'List reusable Thingtime Capabilities',
    description: 'Discover visible data Things marked as Thingtime Capability v1. Capability Things compose only previewable registered mutation primitives.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { accountId: { type: 'string' }, query: { type: 'string' }, cursor: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_capability_contract',
    title: 'Get the Thingtime Capability contract',
    description: 'Return the versioned, bounded Capability Thing contract and placeholder grammar. It permits no URLs, arbitrary routes, queries, or executable code.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'start_thingtime_workflow',
    title: 'Start a Thingtime Capability workflow',
    description: 'Compile a saved Capability and persist a run with a signed preview and current confirmation requirement. This tool does not apply changes.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['capabilityThingId'], properties: { accountId: { type: 'string' }, capabilityThingId: { type: 'string' }, inputs: { type: 'object' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'get_thingtime_workflow',
    title: 'Get a Thingtime workflow run',
    description: 'Read one durable workflow run state from the encrypted MCP connection.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['runId'], properties: { accountId: { type: 'string' }, runId: { type: 'string' } } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'cancel_thingtime_workflow',
    title: 'Cancel a Thingtime workflow run',
    description: 'Cancel an unapplied run. Follow the workflow confirmation setting. Applied runs cannot be cancelled.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['runId'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, runId: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'create_thingtime_thing',
    title: 'Create Thingtime Thing',
    description: 'Create a Thing. Follow the create and applicable content confirmation settings.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['thing'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, thing: { type: 'object', description: 'Thingtime /api/v1/things create payload.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
  }),
  protectedThingtimeTool({
    name: 'update_thingtime_thing',
    title: 'Update Thingtime Thing',
    description: 'Update one owned Thing. Follow the update and applicable content or sharing confirmation settings.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['thing'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, thing: { type: 'object', description: 'Thingtime /api/v1/things/update payload including id.' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
  }),
  protectedThingtimeTool({
    name: 'delete_thingtime_thing',
    title: 'Delete Thingtime Thing',
    description: 'Delete one owned Thing. Follow the delete and applicable content confirmation settings.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, id: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
  }),
  protectedThingtimeTool({
    name: 'comment_on_thingtime_thing',
    title: 'Comment on Thingtime Thing',
    description: 'Add a comment. Follow the selected account’s comment confirmation setting.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['comment'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, comment: { type: 'object', description: 'Thingtime /api/v1/things/comment payload.' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
  }),
  protectedThingtimeTool({
    name: 'react_to_thingtime_thing',
    title: 'React to Thingtime Thing',
    description: 'Toggle a reaction. Follow the selected account’s reaction confirmation setting.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['reaction'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, reaction: { type: 'object', description: 'Thingtime /api/v1/things/react payload.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
  }),
  protectedThingtimeTool({
    name: 'save_thingtime_thing',
    title: 'Save Thingtime Thing',
    description: 'Toggle a Thing in the saved library. Follow the selected account’s save confirmation setting.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, id: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }),
  protectedThingtimeTool({
    name: 'share_thingtime_thing',
    title: 'Share Thingtime Thing',
    description: 'Share a Thing. Follow the selected account’s sharing confirmation setting.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['share'], properties: { confirmed: confirmationArgument, accountId: { type: 'string' }, share: { type: 'object', description: 'Thingtime /api/v1/things/share payload.' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
  })
];

const mcpToolResult = (value: unknown, isError = false) => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
  structuredContent: value,
  ...(isError ? { isError: true } : {})
});

const readRequiredScopes = (value: unknown): ChatGptOAuthPermissionScope[] | null => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.length || value.length > CHATGPT_OAUTH_PERMISSION_SCOPES.length) return null;
  const permissions = requestedOAuthPermissions(value);
  return permissions.length === value.length ? permissions : null;
};

const missingOAuthPermissions = (account: ChatGptConnection, required: readonly ChatGptOAuthPermissionScope[], context: McpSession, explicitAccount: boolean) => {
  const missingScopes = required.filter((scope) => !account.scopes.includes(scope));
  if (!missingScopes.length) return null;
  const explanation = `The selected Thingtime token needs the independent ${missingScopes.join(', ')} scope${missingScopes.length === 1 ? '' : 's'}.`;
  const sameOrigin = typeof context.session.meta?.resource === 'string' && context.session.meta.resource === `${account.endpoint}${CHATGPT_MCP_PATH}`;
  if (!sameOrigin) return { error: `${explanation} The authorization server cannot grant new permissions on a different account origin.`, status: 403 };
  if (!explicitAccount) return { error: `${explanation} Select the exact connected account ID before requesting additional access.`, status: 403 };
  return {
    error: `${explanation} Use the host’s authorization prompt, then verify the same account and origin before retrying with the account ID that list_thingtime_accounts returns.`,
    status: 403,
    authorization: { requiredScopes: [...required], accountId: account.id }
  };
};

export const callThingtimeTool = async (name: string, args: Record<string, unknown>, context: McpSession): Promise<unknown> => {
  if (name === 'login_thingtime') {
    const permissions = readRequiredScopes(args.requiredScopes);
    if (!permissions) return { error: 'requiredScopes must contain supported independent OAuth permissions', status: 400 };
    if (args.accountId !== undefined || permissions.length) {
      if (args.accountId !== undefined && !stringValue(args.accountId)) return { error: 'accountId must be an exact connected account ID', status: 400 };
      const account = accountFor(context.bundle, args.accountId);
      if (!account) return { error: 'Unknown Thingtime account id', status: 404 };
      const permission = missingOAuthPermissions(account, permissions, context, typeof args.accountId === 'string' && !!args.accountId);
      if (permission) return permission;
    }
    return {
      authenticated: true,
      defaultAccountId: context.bundle.defaultConnectionId,
      accounts: context.bundle.connections.map(publicConnection),
      message: 'Thingtime is already authenticated. To add or replace accounts, use the host connection controls to reconnect; the OAuth page accepts multiple named accounts.'
    };
  }
  if (name === 'list_thingtime_accounts') {
    return { defaultAccountId: context.bundle.defaultConnectionId, accounts: context.bundle.connections.map(publicConnection) };
  }
  if (name === 'select_thingtime_account') {
    const accountId = stringValue(args.accountId);
    if (!accountId || !context.bundle.connections.some((connection) => connection.id === accountId)) return { error: 'Unknown Thingtime account id' };
    context.bundle.defaultConnectionId = accountId;
    const persisted = await persistMcpBundle(context);
    if (persisted.ok === false) return { error: persisted.error, status: persisted.status };
    return { ok: true, defaultAccountId: accountId };
  }
  if (name === 'remove_thingtime_account') {
    const accountId = stringValue(args.accountId);
    const connections = context.bundle.connections.filter((connection) => connection.id !== accountId);
    if (connections.length === context.bundle.connections.length) return { error: 'Unknown Thingtime account id' };
    const removing = context.bundle.connections.find(connection => connection.id === accountId)!;
    const gate = await requireConnectorConfirmation(removing, args.confirmed, ['disconnect']);
    if (gate) return gate;
    if (!connections.length) {
      await revokeMcpConnection(context);
      return { ok: true, disconnected: true, message: 'All accounts removed; this Thingtime MCP connection is now revoked.' };
    }
    context.bundle.connections = connections;
    if (!connections.some((connection) => connection.id === context.bundle.defaultConnectionId)) context.bundle.defaultConnectionId = connections[0].id;
    const persisted = await persistMcpBundle(context);
    if (persisted.ok === false) return { error: persisted.error, status: persisted.status };
    return { ok: true, defaultAccountId: context.bundle.defaultConnectionId, accounts: connections.map(publicConnection) };
  }

  const account = accountFor(context.bundle, args.accountId);
  if (!account) return { error: 'Unknown Thingtime account id' };
  if (Object.prototype.hasOwnProperty.call(directConfirmationActions, name)) {
    const gate = await requireConnectorConfirmation(account, args.confirmed, [directConfirmationActions[name as keyof typeof directConfirmationActions]]);
    if (gate) return gate;
  }
  let upstream: Result<unknown>;
  switch (name) {
    case 'get_thingtime_confirmation_requirements': {
      const policy = await readConnectorPolicy(account);
      return { account: publicConnection(account), ...policy };
    }
    case 'prepare_thingtime_agent_task':
    case 'get_thingtime_agent_task':
    case 'report_thingtime_agent_task':
    case 'coordinate_thingtime_agent_task':
    case 'upload_thingtime_agent_file':
    case 'publish_thingtime_agent_post': {
      const externalTaskId = stringValue(args.externalTaskId);
      if (!externalTaskId) return { error: 'externalTaskId is required', status: 400 };
      const explicitAccount = !!stringValue(args.accountId);
      const publishing = name === 'upload_thingtime_agent_file' || name === 'publish_thingtime_agent_post';
      if ((args.accountId !== undefined || (name !== 'get_thingtime_agent_task' && readOAuthGrantScopes(context.session.meta?.scope)?.includes('agents.report'))) && !explicitAccount) {
        return { error: 'Provide the verified connected accountId before using private reporting.', status: 400 };
      }
      const permission = missingOAuthPermissions(account, publishing ? ['agents.report', 'agents.publish'] : ['agents.report'], context, explicitAccount);
      if (permission) return permission;
      const ready = await requireAgentReporting(account, publishing || args.postIds !== undefined ? '1.3.0' : undefined);
      if (ready.ok === false) return { error: ready.error, status: ready.status };
      const operation = name === 'prepare_thingtime_agent_task' ? 'prepare' : name === 'get_thingtime_agent_task' ? 'get' : name === 'coordinate_thingtime_agent_task' ? 'coordinate' : name === 'upload_thingtime_agent_file' ? 'upload' : name === 'publish_thingtime_agent_post' ? 'publish' : 'report';
      let fields: Record<string, unknown> = {};
      if (operation === 'prepare') {
        const displayName = stringValue(args.displayName);
        const workspace = asRecord(args.workspace);
        if (!displayName || !workspace) return { error: 'displayName and workspace are required', status: 400 };
        const parentExternalTaskId = args.parentExternalTaskId === undefined ? undefined : stringValue(args.parentExternalTaskId);
        if (parentExternalTaskId === null) return { error: 'parentExternalTaskId must be a nonempty stable parent task identity', status: 400 };
        fields = { displayName, workspace, ...(parentExternalTaskId === undefined ? {} : { parentExternalTaskId }) };
      } else if (operation === 'coordinate') {
        const requestId = stringValue(args.requestId, 128);
        const title = typeof args.title === 'string' && args.title.trim() ? args.title : null;
        const text = typeof args.text === 'string' && args.text.trim() ? args.text : null;
        const renderComponent = asRecord(args.renderComponent);
        if (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) || !title || !text || !renderComponent) return { error: 'A UUID-v4 requestId, title, text and explicit renderComponent object are required', status: 400 };
        fields = { requestId, title, text, renderComponent };
      } else if (operation === 'upload' || operation === 'publish') {
        // The API validates these. Forward only the declared fields.
        const names = operation === 'upload' ? ['requestId', 'filename', 'contentType', 'sizeBytes', 'parts'] : ['requestId', 'title', 'text', 'richText', 'tags', 'attachments'];
        fields = Object.fromEntries(names.filter((key) => args[key] !== undefined).map((key) => [key, args[key]]));
      } else if (operation === 'get') {
        for (const key of ['recordIds', 'postIds'] as const) {
          const ids = args[key];
          if (ids === undefined) continue;
          if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string' && id.trim())) return { error: `${key} must be an array of exact Thing IDs`, status: 400 };
          fields[key] = ids;
        }
      } else if (operation === 'report') {
        const requestId = stringValue(args.requestId, 128);
        const inputs = asRecord(args.inputs);
        if (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) || !agentReportActionNames.includes(args.actionName as typeof agentReportActionNames[number]) || !inputs) return { error: 'A UUID-v4 requestId, registered actionName and inputs object are required', status: 400 };
        fields = { requestId, actionName: args.actionName, inputs };
      }
      upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/agents/reporting', { method: 'POST', body: { operation, origin: account.endpoint, externalTaskId, ...fields }, wholeThing: true });
      break;
    }
    case 'send_thingtime_notification': {
      const permission = missingOAuthPermissions(account, ['notifications.send'], context, !!stringValue(args.accountId));
      if (permission) return permission;
      const ready = await requireFeatures(account, 'Sending a notification', { 'api.notifications-send': '1.0.0' });
      if (ready.ok === false) return { error: ready.error, status: ready.status };
      // The API validates these. Forward only the declared fields.
      const body = Object.fromEntries(['requestId', 'title', 'text', 'href'].filter((key) => args[key] !== undefined).map((key) => [key, args[key]]));
      upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/notifications/send', { method: 'POST', body });
      break;
    }
    case 'get_thingtime_profile':
      upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/tokens/self');
      break;
    case 'get_thingtime_thing': {
      const id = stringValue(args.id);
      upstream = id
        ? await endpointRequest(account.endpoint, account.token, '/api/v1/things', { query: { id } })
        : { ok: false, status: 400, error: 'id is required' };
      if (upstream.ok === false && upstream.status === 404) upstream = { ok: false, status: 404, error: 'thing_not_found' };
      break;
    }
    case 'get_thingtime_things': {
      const ids = boundedStringList(args.ids, 100);
      if (!ids) return { error: 'ids must be a non-empty list of at most 100 unique Thing IDs', status: 400 };
      const results: Array<{ id: string; found: boolean; thing?: Record<string, unknown>; error?: string }> = [];
      for (const id of ids) {
        const current = await readExactThing(account, id);
        if (current.ok === true) results.push({ id, found: true, thing: current.value });
        else if (current.status === 404) results.push({ id, found: false, error: 'thing_not_found' });
        else return { error: current.error, status: current.status };
      }
      return { account: publicConnection(account), results };
    }
    case 'list_thingtime_comments': {
      const targetId = stringValue(args.targetId);
      upstream = targetId
        ? await endpointRequest(account.endpoint, account.token, '/api/v1/things', {
            query: { target: targetId, thingtime: 'comment', cursor: stringValue(args.cursor), limit: boundedLimit(args.limit) }
          })
        : { ok: false, status: 400, error: 'targetId is required' };
      if (upstream.ok === false && upstream.status === 404) upstream = { ok: false, status: 404, error: 'thing_not_found' };
      break;
    }
    case 'list_thingtime_things':
      upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/things', {
        query: { thingtime: stringValue(args.thingtime), folder: stringValue(args.folder), cursor: stringValue(args.cursor), limit: boundedLimit(args.limit) }
      });
      break;
    case 'search_thingtime_things':
      upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/things/search', {
        query: { q: stringValue(args.query), thingtime: stringValue(args.thingtime), limit: boundedLimit(args.limit) }
      });
      break;
    case 'list_thingtime_schemas': {
      const source = args.source === 'builtin' || args.source === 'published' ? args.source : 'all';
      const result: Record<string, unknown> = { source };
      if (source === 'all' || source === 'builtin') {
        const builtin = await endpointRequest(account.endpoint, account.token, '/api/v1/schemas');
        if (builtin.ok === false) return { error: builtin.error, status: builtin.status };
        const payload = asRecord(builtin.value) || {};
        result.builtin = payload.schemas || [];
        result.collectionVersions = payload.collectionVersions || {};
      }
      if (source === 'all' || source === 'published') {
        const published = await endpointRequest(account.endpoint, account.token, '/api/v1/schemas/browse', {
          query: {
            q: stringValue(args.query),
            sort: stringValue(args.sort),
            cursor: stringValue(args.cursor),
            limit: boundedLimit(args.limit)
          }
        });
        if (published.ok === false) return { error: published.error, status: published.status };
        result.published = published.value;
      }
      return { account: publicConnection(account), result };
    }
    case 'get_thingtime_schema': {
      const schemaId = stringValue(args.id, 128);
      if (!schemaId) return { error: 'id is required', status: 400 };
      const source = args.source === 'builtin' || args.source === 'published' ? args.source : 'auto';
      if (source !== 'published') {
        const builtin = await endpointRequest(account.endpoint, account.token, '/api/v1/schemas', { query: { id: schemaId } });
        if (builtin.ok === true) return { account: publicConnection(account), source: 'builtin', result: builtin.value };
        if (source === 'builtin' || builtin.status !== 404) return { error: builtin.error, status: builtin.status };
      }
      const published = await readExactThing(account, schemaId);
      if (published.ok === false) return { error: published.status === 404 ? 'schema_not_found' : published.error, status: published.status };
      const thingtime = Array.isArray(published.value.thingtime) ? published.value.thingtime : [];
      if (!thingtime.includes('schema')) return { error: 'schema_not_found', status: 404 };
      return { account: publicConnection(account), source: 'published', schema: published.value };
    }
    case 'validate_thingtime_thing': {
      const thing = asRecord(args.thing);
      if (!thing) return { error: 'thing must be an object', status: 400 };
      const builtin = validateThingtimeCrystal(thing.thingtime, thing.crystal);
      if (builtin.ok === false) return { valid: false, issues: [{ path: 'crystal', message: builtin.error }], status: builtin.status };
      const issues: Array<{ path: string; message: string }> = [];
      const crystal = asRecord(thing.crystal) || {};
      if (builtin.thingtime.includes('data') && typeof crystal.schemaId === 'string' && crystal.schemaId.trim()) {
        const schema = await readExactThing(account, crystal.schemaId.trim());
        if (schema.ok === false) return { valid: false, issues: [{ path: 'crystal.schemaId', message: schema.status === 404 ? 'schema_not_found' : schema.error }], status: schema.status };
        const schemaKinds = Array.isArray(schema.value.thingtime) ? schema.value.thingtime : [];
        const schemaCrystal = asRecord(schema.value.crystal) || {};
        if (!schemaKinds.includes('schema') || !Array.isArray(schemaCrystal.fields)) {
          return { valid: false, issues: [{ path: 'crystal.schemaId', message: 'does not reference a published schema Thing' }], status: 400 };
        }
        issues.push(...validateValueAgainstFields(schemaCrystal.fields as any, crystal).issues);
      }
      return {
        account: publicConnection(account),
        valid: !issues.length,
        issues,
        sanitized: { thingtime: builtin.thingtime, crystal: builtin.crystal, requiresTarget: builtin.requiresTarget }
      };
    }
    case 'list_thingtime_related': {
      const targetId = stringValue(args.id, 128);
      const relation = stringValue(args.relation, 32);
      if (!targetId || !relation) return { error: 'id and relation are required', status: 400 };
      const kind = stringValue(args.kind, 64);
      const limit = boundedLimit(args.limit) || 20;
      if (relation === 'children' || relation === 'backlinks') {
        upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/things', {
          query: { target: targetId, thingtime: kind, cursor: stringValue(args.cursor), limit }
        });
        break;
      }
      if (relation === 'folder-children') {
        upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/things', {
          query: { folder: targetId, thingtime: kind, cursor: stringValue(args.cursor), limit }
        });
        break;
      }
      const focus = await readExactThing(account, targetId);
      if (focus.ok === false) return { error: focus.status === 404 ? 'thing_not_found' : focus.error, status: focus.status };
      const parentId = stringValue(focus.value.targetId, 128) || stringValue(focus.value.folderId, 128);
      if (relation === 'parent') {
        if (!parentId) return { account: publicConnection(account), relation, thing: null };
        const parent = await readExactThing(account, parentId);
        if (parent.ok === false) return { error: parent.status === 404 ? 'thing_not_found' : parent.error, status: parent.status };
        return { account: publicConnection(account), relation, thing: parent.value };
      }
      if (relation !== 'thread') return { error: 'Unknown relationship', status: 400 };
      const depth = Math.min(Math.max(1, Number(args.depth) || 2), 3);
      const ancestors: Record<string, unknown>[] = [];
      let cursorThing = focus.value;
      for (let level = 0; level < depth; level += 1) {
        const nextId = stringValue(cursorThing.targetId, 128);
        if (!nextId) break;
        const parent = await readExactThing(account, nextId);
        if (!parent.ok) break;
        ancestors.unshift(parent.value);
        cursorThing = parent.value;
      }
      const levels: Array<{ parentId: string; things: unknown[] }> = [];
      let frontier = [targetId];
      let remaining = limit;
      for (let level = 0; level < depth && frontier.length && remaining > 0; level += 1) {
        const next: string[] = [];
        for (const parent of frontier) {
          const children = await endpointRequest(account.endpoint, account.token, '/api/v1/things', {
            query: { target: parent, thingtime: kind, limit: Math.min(remaining, 100) }
          });
          if (children.ok === false) return { error: children.error, status: children.status };
          const payload = asRecord(children.value) || {};
          const things = Array.isArray(payload.things) ? payload.things : [];
          levels.push({ parentId: parent, things });
          for (const child of things) {
            const childId = asRecord(child) ? stringValue(child.id, 128) : null;
            if (childId) next.push(childId);
          }
          remaining -= things.length;
          if (remaining <= 0) break;
        }
        frontier = next;
      }
      return { account: publicConnection(account), relation, focus: focus.value, ancestors, levels, truncated: remaining <= 0 };
    }
    case 'list_thingtime_changes': {
      const since = stringValue(args.since, 64);
      if (!since || Number.isNaN(new Date(since).getTime())) return { error: 'since must be a valid ISO timestamp', status: 400 };
      upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/things/search', {
        method: 'POST',
        body: {
          conditions: [{ field: 'updatedAt', op: 'gte', value: since }],
          thingtime: stringValue(args.thingtime),
          sort: 'newest',
          cursor: stringValue(args.cursor),
          limit: boundedLimit(args.limit)
        }
      });
      break;
    }
    case 'stage_thingtime_mutation_plan':
      return stageMutationPlan(context, account, args);
    case 'get_thingtime_mutation_preview': {
      const decoded = await previewFromReceipt(context, account, args.receipt);
      if (decoded.ok === false) return { error: decoded.error, status: decoded.status };
      if (!nonnegativeInteger(args.cursor) || args.cursor >= decoded.value.operations.length) return { error: 'Invalid preview cursor', status: 400 };
      const page = reviewPage(decoded.value, args.cursor);
      // The receipt locates immutable data; it does not replace the selected
      // token's current permission to read a private Thing.
      for (const operation of page.operations) {
        const current = await readExactThing(account, operation.id);
        if (current.ok === false && (operation.action !== 'create' || current.status !== 404)) {
          return { error: 'A Thing in this review is no longer accessible on the selected account', status: current.status };
        }
      }
      return { account: publicConnection(account), preview: page,
        ...await describeConnectorConfirmation(account, previewConfirmationActions(decoded.value)) };
    }
    case 'preview_thingtime_mutation': {
      if (args.operations !== undefined && args.stagedPlan !== undefined) return { error: 'Supply operations or stagedPlan, not both', status: 400 };
      const staged = args.stagedPlan === undefined ? null : await readStagedOperations(context, account, args.stagedPlan);
      if (staged?.ok === false) return { error: staged.error, status: staged.status };
      const previewed = await previewMutations(context, account, staged?.value ?? args.operations);
      if (previewed.ok === false) return { error: previewed.error, status: previewed.status };
      return { account: publicConnection(account), receipt: previewed.value.receipt, preview: reviewPage(previewed.value.preview),
        ...await describeConnectorConfirmation(account, previewConfirmationActions(previewed.value.preview)) };
    }
    case 'apply_thingtime_mutation': {
      const decoded = await previewFromReceipt(context, account, args.receipt);
      if (decoded.ok === false) return { error: decoded.error, status: decoded.status };
      if (decoded.value.accountId !== account.id) return { error: 'The preview receipt belongs to a different Thingtime account', status: 409 };
      const requestedRunId = stringValue(args.runId, 128);
      const boundRunId = decoded.value.source?.kind === 'workflow' ? decoded.value.source.runId : null;
      const runs = (context.bundle.runs || []).filter(entry => entry.accountId === account.id);
      const runId = boundRunId || requestedRunId || runs.find(entry => entry.previewId === decoded.value.previewId)?.id;
      const run = runId ? runs.find(entry => entry.id === runId) : null;
      if (boundRunId && requestedRunId && boundRunId !== requestedRunId) return { error: 'The signed preview belongs to a different workflow run', status: 409 };
      if (runId && !run) return { error: 'Unknown Thingtime workflow run', status: 404 };
      if (run && run.status !== 'awaiting_confirmation' && run.status !== 'previewed') return { error: `Workflow run is ${run.status}`, status: 409 };
      if (run && run.previewId !== decoded.value.previewId) {
        return { error: 'The signed preview does not belong to this workflow run', status: 409 };
      }
      const gate = await requireConnectorConfirmation(account, args.confirmed, previewConfirmationActions(decoded.value, Boolean(run)));
      if (gate) return gate;
      const preflight = await preflightPreview(account, decoded.value);
      if (preflight.ok === false) return { error: preflight.error, status: preflight.status };
      const storage = mutationStorage(context, account);
      if (!storage) return storageFailure();
      try {
        if (!await storage.store.claim(storage.scope, decoded.value.previewId, mutationDigest(decoded.value))) {
          return { error: 'This preview was already submitted or expired. Inspect the exact Things and mutation history before retrying.', status: 409 };
        }
      } catch {
        return storageFailure();
      }
      const applied = await applyMutationPreview(account, decoded.value);
      try {
        if (await storage.store.put(storage.scope, 'history', applied.history.id, applied.history) === 'conflict') throw new Error();
      } catch {
        return {
          error: 'The Thingtime mutations ran, but their encrypted MCP history could not be persisted',
          status: 503, mutationApplied: applied.applied > 0, history: historyView(applied.history)
        };
      }
      if (run) {
        upsertWorkflowRun(context.bundle, {
          ...run,
          status: applied.history.status === 'failed' ? 'failed' : 'applied',
          updatedAt: new Date().toISOString(),
          historyId: applied.history.id,
          ...(applied.history.status === 'failed' ? { error: applied.history.results.find((entry) => entry.error)?.error || 'Mutation failed' } : {})
        });
      }
      if (run) {
        const persisted = await persistMcpBundle(context);
        if (persisted.ok === false) return {
          error: 'The mutation history was saved, but the workflow status could not be updated',
          status: persisted.status, mutationApplied: applied.applied > 0, history: historyView(applied.history)
        };
      }
      return {
        account: publicConnection(account),
        history: historyView(applied.history),
        applied: applied.applied,
        total: decoded.value.operations.length,
        undoAvailable: Boolean(applied.history.inverseOperations?.length)
      };
    }
    case 'list_thingtime_history': {
      const limit = Math.min(boundedLimit(args.limit) || 20, 50);
      const cursor = stringValue(args.cursor, 128);
      const storage = mutationStorage(context, account);
      try {
        const ids = !cursor?.startsWith('legacy:') && storage
          ? await storage.store.historyIds(storage.scope, cursor, limit + 1)
          : [];
        const history: ReturnType<typeof historySummary>[] = [];
        for (const id of ids.slice(0, limit)) {
          const entry = await storedHistory(context, account, id);
          if (entry) history.push(historySummary(entry));
        }
        const legacy = (context.bundle.history || []).filter((entry) => entry.accountId === account.id).slice().reverse();
        const legacyStart = cursor?.startsWith('legacy:') ? Number(cursor.slice(7)) : 0;
        if (!nonnegativeInteger(legacyStart)) return { error: 'Invalid history cursor', status: 400 };
        const legacyEnd = legacyStart + Math.max(0, limit - history.length);
        if (ids.length <= limit) history.push(...legacy.slice(legacyStart, legacyEnd).map(historySummary));
        const nextCursor = ids.length > limit ? ids[limit - 1] : legacyEnd < legacy.length ? `legacy:${legacyEnd}` : null;
        return { account: publicConnection(account), history, nextCursor };
      } catch {
        return storageFailure();
      }
    }
    case 'get_thingtime_history': {
      const historyId = stringValue(args.historyId, 128);
      const start = args.cursor ?? 0;
      if (!nonnegativeInteger(start)) return { error: 'Invalid history cursor', status: 400 };
      try {
        const history = historyId && await storedHistory(context, account, historyId);
        return history ? { account: publicConnection(account), history: historyView(history, start) } : { error: 'history_not_found', status: 404 };
      } catch {
        return storageFailure();
      }
    }
    case 'undo_thingtime_mutation': {
      const historyId = stringValue(args.historyId, 128);
      let history: ThingtimeMcpHistoryEntry | null = null;
      try {
        if (historyId) history = await storedHistory(context, account, historyId);
      } catch {
        return storageFailure();
      }
      if (!history) return { error: 'history_not_found', status: 404 };
      if (!history.inverseOperations?.length) return { error: 'This history entry has no undo plan', status: 409 };
      const previewed = await previewMutations(context, account, history.inverseOperations, { kind: 'undo', historyId: history.id });
      if (previewed.ok === false) return { error: previewed.error, status: previewed.status };
      return { account: publicConnection(account), undoOf: history.id, receipt: previewed.value.receipt, preview: reviewPage(previewed.value.preview),
        ...await describeConnectorConfirmation(account, previewConfirmationActions(previewed.value.preview)) };
    }
    case 'list_thingtime_capabilities':
      upstream = await endpointRequest(account.endpoint, account.token, '/api/v1/things/search', {
        method: 'POST',
        body: {
          q: stringValue(args.query),
          thingtime: 'data',
          conditions: [
            { field: 'crystal.schema', op: 'eq', value: 'Thingtime Capability' },
            { field: 'crystal.capabilityVersion', op: 'eq', value: 1 }
          ],
          cursor: stringValue(args.cursor),
          limit: boundedLimit(args.limit)
        }
      });
      break;
    case 'get_thingtime_capability_contract':
      return { contract: THINGTIME_CAPABILITY_CONTRACT, resourceUri: THINGTIME_CAPABILITY_CONTRACT_URI };
    case 'start_thingtime_workflow': {
      const capabilityThingId = stringValue(args.capabilityThingId, 128);
      if (!capabilityThingId) return { error: 'capabilityThingId is required', status: 400 };
      const capability = await readExactThing(account, capabilityThingId);
      if (capability.ok === false) return { error: capability.status === 404 ? 'capability_not_found' : capability.error, status: capability.status };
      const compiled = compileThingtimeCapability({ thing: capability.value, inputs: asRecord(args.inputs) || {} });
      if (compiled.ok === false) return { error: compiled.error, status: 400 };
      const runId = randomBytes(16).toString('hex');
      const previewed = await previewMutations(context, account, compiled.value.operations, { kind: 'workflow', runId });
      if (previewed.ok === false) return { error: previewed.error, status: previewed.status };
      const now = new Date().toISOString();
      const confirmation = await describeConnectorConfirmation(account, previewConfirmationActions(previewed.value.preview));
      const run: ThingtimeMcpWorkflowRun = {
        id: runId,
        accountId: account.id,
        capabilityThingId,
        capabilityName: compiled.value.name,
        createdAt: now,
        updatedAt: now,
        status: confirmation.confirmationRequired ? 'awaiting_confirmation' : 'previewed',
        previewId: previewed.value.preview.previewId,
        summaries: [`${previewed.value.preview.operations.length} planned operation(s)`]
      };
      upsertWorkflowRun(context.bundle, run);
      const persisted = await persistMcpBundle(context);
      if (persisted.ok === false) return { error: persisted.error, status: persisted.status };
      return { account: publicConnection(account), run, receipt: previewed.value.receipt, preview: reviewPage(previewed.value.preview), ...confirmation };
    }
    case 'get_thingtime_workflow': {
      const runId = stringValue(args.runId, 128);
      const run = (context.bundle.runs || []).find((entry) => entry.id === runId && entry.accountId === account.id);
      return run ? { account: publicConnection(account), run } : { error: 'workflow_not_found', status: 404 };
    }
    case 'cancel_thingtime_workflow': {
      const runId = stringValue(args.runId, 128);
      const run = (context.bundle.runs || []).find((entry) => entry.id === runId && entry.accountId === account.id);
      if (!run) return { error: 'workflow_not_found', status: 404 };
      if (run.status === 'applied') return { error: 'Applied workflow runs are immutable history', status: 409 };
      if (run.status !== 'cancelled') {
        const gate = await requireConnectorConfirmation(account, args.confirmed, ['workflow']);
        if (gate) return gate;
      }
      if (run.status !== 'cancelled') upsertWorkflowRun(context.bundle, { ...run, status: 'cancelled', updatedAt: new Date().toISOString() });
      const persisted = await persistMcpBundle(context);
      if (persisted.ok === false) return { error: persisted.error, status: persisted.status };
      return { account: publicConnection(account), run: (context.bundle.runs || []).find((entry) => entry.id === runId) };
    }
    case 'create_thingtime_thing': {
      const thing = asRecord(args.thing);
      if (thing) {
        const gate = await requireConnectorConfirmation(account, args.confirmed, connectorConfirmationsForMutation('create', thing));
        if (gate) return gate;
      }
      upstream = thing ? await endpointRequest(account.endpoint, account.token, '/api/v1/things', { method: 'POST', body: thing, wholeThing: true }) : { ok: false, status: 400, error: 'thing must be an object' };
      break;
    }
    case 'update_thingtime_thing': {
      const thing = asRecord(args.thing);
      const targetId = stringValue(thing?.id);
      if (targetId) {
        const gate = await requireDirectChangeConfirmation(account, args.confirmed, 'update', targetId, thing);
        if (gate) return gate;
      }
      upstream = thing ? await endpointRequest(account.endpoint, account.token, '/api/v1/things/update', { method: 'POST', body: thing, wholeThing: true }) : { ok: false, status: 400, error: 'thing must be an object' };
      break;
    }
    case 'delete_thingtime_thing': {
      const id = stringValue(args.id);
      if (id) {
        const gate = await requireDirectChangeConfirmation(account, args.confirmed, 'delete', id);
        if (gate) return gate;
      }
      upstream = id ? await endpointRequest(account.endpoint, account.token, '/api/v1/things/delete', { method: 'POST', body: { id } }) : { ok: false, status: 400, error: 'id is required' };
      break;
    }
    case 'comment_on_thingtime_thing': {
      const comment = asRecord(args.comment);
      upstream = comment ? await endpointRequest(account.endpoint, account.token, '/api/v1/things/comment', { method: 'POST', body: comment }) : { ok: false, status: 400, error: 'comment must be an object' };
      break;
    }
    case 'react_to_thingtime_thing': {
      const reaction = asRecord(args.reaction);
      upstream = reaction ? await endpointRequest(account.endpoint, account.token, '/api/v1/things/react', { method: 'POST', body: reaction }) : { ok: false, status: 400, error: 'reaction must be an object' };
      break;
    }
    case 'save_thingtime_thing': {
      const id = stringValue(args.id);
      upstream = id ? await endpointRequest(account.endpoint, account.token, '/api/v1/things/save', { method: 'POST', body: { id } }) : { ok: false, status: 400, error: 'id is required' };
      break;
    }
    case 'share_thingtime_thing': {
      const share = asRecord(args.share);
      upstream = share ? await endpointRequest(account.endpoint, account.token, '/api/v1/things/share', { method: 'POST', body: share }) : { ok: false, status: 400, error: 'share must be an object' };
      break;
    }
    default:
      return { error: 'Unknown Thingtime tool' };
  }
  if (upstream.ok === false) return { error: upstream.error, status: upstream.status };
  return { account: publicConnection(account), result: upstream.value };
};

const jsonRpcResponse = (id: unknown, result?: unknown, error?: { code: number; message: string; data?: unknown }) => ({
  jsonrpc: '2.0',
  id: id ?? null,
  ...(error ? { error } : { result })
});

const authChallenge = (origin: string, scope: readonly string[] = [], error: 'invalid_token' | 'insufficient_scope' = 'invalid_token') =>
  `Bearer resource_metadata="${origin}${CHATGPT_PROTECTED_RESOURCE_METADATA_PATH}", error="${error}", error_description="${error === 'insufficient_scope' ? 'Additional Thingtime permission requires your approval' : 'A Thingtime connection is required'}"${scope.length ? `, scope="${scope.join(' ')}"` : ''}`;

const thingtimeResourceTemplates = [
  {
    uriTemplate: 'thingtime://accounts/{accountId}/things/{id}',
    name: 'thingtime-thing',
    title: 'Thingtime Thing',
    description: 'One exact Thing from one connected account.',
    mimeType: 'application/json'
  },
  {
    uriTemplate: 'thingtime://accounts/{accountId}/schemas/{id}',
    name: 'thingtime-schema',
    title: 'Thingtime schema',
    description: 'One built-in or published schema.',
    mimeType: 'application/json'
  },
  {
    uriTemplate: 'thingtime://accounts/{accountId}/history/{id}',
    name: 'thingtime-history',
    title: 'Thingtime MCP history',
    description: 'One mutation receipt stored in the encrypted MCP connection.',
    mimeType: 'application/json'
  },
  {
    uriTemplate: 'thingtime://accounts/{accountId}/workflows/{id}',
    name: 'thingtime-workflow',
    title: 'Thingtime workflow run',
    description: 'One durable Capability workflow run.',
    mimeType: 'application/json'
  }
];

const staticResourceRead = (uri: string): { contents: unknown[] } | null => {
  if (uri === THINGTIME_MCP_UI_RESOURCE_URI || THINGTIME_MCP_UI_HISTORICAL_RESOURCE_URIS.includes(uri)) {
    return {
      contents: [{
        uri,
        name: 'Thingtime limitless UI',
        title: 'Thingtime',
        mimeType: 'text/html;profile=mcp-app',
        text: renderThingtimeMcpUi(),
        _meta: {
          ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } },
          'openai/widgetDescription': 'Review Thingtime results, before/after diffs, and signed mutation plans with the account’s confirmation requirements.',
          'openai/widgetPrefersBorder': true,
          'openai/widgetCSP': { connect_domains: [], resource_domains: [] }
        }
      }]
    };
  }
  if (uri === THINGTIME_CAPABILITY_CONTRACT_URI) {
    return {
      contents: [{ uri, name: 'Thingtime Capability contract', mimeType: 'application/json', text: JSON.stringify(THINGTIME_CAPABILITY_CONTRACT, null, 2) }]
    };
  }
  return null;
};

const accountResourceRequest = (uri: string): { accountId: string; family: string; id: string } | null => {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== 'thingtime:' || parsed.hostname !== 'accounts' || parsed.search || parsed.hash) return null;
    const parts = parsed.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    if (parts.length !== 3 || !['things', 'schemas', 'history', 'workflows'].includes(parts[1])) return null;
    const [accountId, family, id] = parts;
    if (!stringValue(accountId, 128) || !stringValue(id, 128)) return null;
    return { accountId, family, id };
  } catch {
    return null;
  }
};

const readAccountResource = async (uri: string, context: McpSession): Promise<Result<{ contents: unknown[] }>> => {
  const request = accountResourceRequest(uri);
  if (!request) return { ok: false, status: 400, error: 'Invalid Thingtime resource URI' };
  const tool = request.family === 'things'
    ? 'get_thingtime_thing'
    : request.family === 'schemas'
      ? 'get_thingtime_schema'
      : request.family === 'history'
        ? 'get_thingtime_history'
        : 'get_thingtime_workflow';
  const args = {
    accountId: request.accountId,
    ...(request.family === 'things' || request.family === 'schemas' ? { id: request.id } : {}),
    ...(request.family === 'history' ? { historyId: request.id } : {}),
    ...(request.family === 'workflows' ? { runId: request.id } : {})
  };
  const result = await callThingtimeTool(tool, args, context);
  if (result && typeof result === 'object' && 'error' in result) {
    const error = result as { error: string; status?: number };
    return { ok: false, status: error.status || 400, error: error.error };
  }
  return {
    ok: true,
    value: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(result, null, 2) }] }
  };
};

const promptResult = (name: unknown, args: unknown): Result<unknown> => {
  const definition = thingtimePromptDefinitions.find((entry) => entry.name === name);
  if (!definition) return { ok: false, status: 404, error: 'Unknown Thingtime prompt' };
  const values = asRecord(args) || {};
  const supplied = Object.entries(values).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n');
  const instructions = definition.name === 'thingtime_inbox_triage'
    ? 'Review the selected Thingtime account read-only. Group urgent, important, waiting, and someday items. Propose changes but do not mutate anything.'
    : definition.name === 'thingtime_design_schema'
      ? 'Discover existing schemas first. Design the smallest reusable schema Thing, validate an example, then preview creation only if no equivalent exists.'
      : definition.name === 'thingtime_safe_change'
        ? 'Translate the goal into registered operations, call preview_thingtime_mutation, explain the complete diff, and follow the selected account’s confirmationRequired result before apply.'
        : definition.name === 'thingtime_restore_history'
          ? 'Inspect MCP history, select the exact entry, call undo_thingtime_mutation for a fresh preview, and follow the selected account’s confirmationRequired result before apply.'
          : 'Model the workflow as a Thingtime Capability v1 data Thing. Use only create/update/delete operations and exact {$input:"path"} placeholders; validate and preview it.';
  return {
    ok: true,
    value: {
      description: definition.description,
      messages: [{ role: 'user', content: { type: 'text', text: `${instructions}${supplied ? `\n\nInputs:\n${supplied}` : ''}` } }]
    }
  };
};

const mcpAuthorizationDenied = (id: unknown, request: Request, context: Failure) => {
  const challenge = authChallenge(requestOrigin(request));
  const denied = {
    ...mcpToolResult({ error: context.error }, true),
    _meta: { 'mcp/www_authenticate': [challenge] }
  };
  return json(jsonRpcResponse(id, denied), { status: context.status, headers: { 'WWW-Authenticate': challenge, ...noStoreHeaders } });
};

const mcpToolAuthorizationChallenge = (id: unknown, request: Request, context: { error: string; status?: number; authorization?: Record<string, unknown> }, scope: readonly string[] = [], error?: 'invalid_token' | 'insufficient_scope') => {
  const challenge = authChallenge(requestOrigin(request), scope, error);
  const denied = {
    ...mcpToolResult(context, true),
    _meta: { 'mcp/www_authenticate': [challenge] }
  };
  // A login or step-up challenge is an MCP tool result, not a failed HTTP transport.
  // Returning 200 lets the invoking host read mcp/www_authenticate and own
  // the PKCE browser/callback lifecycle for this exact MCP session.
  return json(jsonRpcResponse(id, denied), { headers: noStoreHeaders });
};

export const handleChatGptMcp = async ({ request }: { request: Request }, resolveSession = resolveMcpSession) => {
  if (request.method.toUpperCase() !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  }
  let contextPromise: Promise<Result<McpSession>> | undefined;
  const getContext = () => contextPromise ??= resolveSession(request);
  const body = await limitRequestBody(request, MAX_REQUEST_BYTES, async () => (await getContext()).ok);
  if (body.ok === false) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: body.error } }, { status: body.status });
  let message: any;
  try {
    message = JSON.parse(body.value);
  } catch {
    return json(jsonRpcResponse(null, undefined, { code: -32700, message: 'Parse error' }), { status: 400 });
  }
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return json(jsonRpcResponse(message?.id, undefined, { code: -32600, message: 'Invalid Request' }), { status: 400 });
  }
  const id = message.id;
  const notification = id === undefined || id === null;
  if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
  if (message.method === 'initialize') {
    return json(jsonRpcResponse(id, {
      protocolVersion: message.params?.protocolVersion || '2025-06-18',
      capabilities: {
        tools: { listChanged: false },
        prompts: { listChanged: false },
        resources: { subscribe: false, listChanged: false }
      },
      serverInfo: { name: 'thingtime', version: CHATGPT_PLUGIN_FEATURES['chatgpt.mcp'] },
      instructions: CHATGPT_MCP_INSTRUCTIONS
    }));
  }
  if (message.method === 'ping') return notification ? new Response(null, { status: 202 }) : json(jsonRpcResponse(id, {}));
  const supportedMethods = new Set(['tools/list', 'tools/call', ...Object.keys(CHATGPT_MCP_METHOD_FEATURES)]);
  if (!supportedMethods.has(message.method)) {
    return json(jsonRpcResponse(id, undefined, { code: -32601, message: 'Method not found' }), { status: 404 });
  }

  if (message.method === 'tools/list') {
    return notification ? new Response(null, { status: 202 }) : json(jsonRpcResponse(id, { tools: thingtimeToolDefinitions }));
  }
  if (message.method === 'prompts/list') {
    return notification ? new Response(null, { status: 202 }) : json(jsonRpcResponse(id, { prompts: thingtimePromptDefinitions }));
  }
  if (message.method === 'prompts/get') {
    const prompt = promptResult(message.params?.name, message.params?.arguments);
    if (prompt.ok === false) {
      return json(jsonRpcResponse(id, undefined, { code: -32602, message: prompt.error }), { status: prompt.status });
    }
    return json(jsonRpcResponse(id, prompt.value));
  }
  if (message.method === 'resources/list') {
    return json(jsonRpcResponse(id, {
      resources: [
        { uri: THINGTIME_MCP_UI_RESOURCE_URI, name: 'thingtime-ui', title: 'Thingtime', description: 'Interactive Thingtime result cards.', mimeType: 'text/html;profile=mcp-app' },
        { uri: THINGTIME_CAPABILITY_CONTRACT_URI, name: 'thingtime-capability-contract', title: 'Thingtime Capability contract', description: 'The versioned bounded workflow grammar.', mimeType: 'application/json' }
      ]
    }));
  }
  if (message.method === 'resources/templates/list') {
    return json(jsonRpcResponse(id, { resourceTemplates: thingtimeResourceTemplates }));
  }
  if (message.method === 'resources/read') {
    const uri = stringValue(message.params?.uri, 2048);
    if (!uri) return json(jsonRpcResponse(id, undefined, { code: -32602, message: 'uri is required' }), { status: 400 });
    const staticResource = staticResourceRead(uri);
    if (staticResource) return json(jsonRpcResponse(id, staticResource));
    const context = await getContext();
    if (context.ok === false) return mcpAuthorizationDenied(id, request, context);
    const resource = await readAccountResource(uri, context.value);
    if (resource.ok === false) {
      return json(jsonRpcResponse(id, undefined, { code: -32602, message: resource.error }), { status: resource.status });
    }
    return json(jsonRpcResponse(id, resource.value));
  }
  const name = typeof message.params?.name === 'string' ? message.params.name : '';
  const args = asRecord(message.params?.arguments) || {};
  if (!thingtimeToolDefinitions.some((tool) => tool.name === name)) {
    return json(jsonRpcResponse(id, mcpToolResult({ error: 'Unknown Thingtime tool' }, true)));
  }
  const context = await getContext();
  if (context.ok === false) {
    if (name === 'login_thingtime' && context.status === 401) {
      const permissions = readRequiredScopes(args.requiredScopes);
      if (!permissions) return json(jsonRpcResponse(id, mcpToolResult({ error: 'requiredScopes must contain supported independent OAuth permissions', status: 400 }, true)));
      return mcpToolAuthorizationChallenge(id, request, { error: context.error }, permissions.length ? ['thingtime', ...permissions] : []);
    }
    return mcpAuthorizationDenied(id, request, context);
  }
  const result = await callThingtimeTool(name, args, context.value);
  if (notification) return new Response(null, { status: 202 });
  const resultError = asRecord(result);
  const authorization = asRecord(resultError?.authorization);
  const permissions = authorization ? readRequiredScopes(authorization.requiredScopes) : null;
  if (resultError?.status === 403 && typeof resultError.error === 'string' && permissions?.length) {
    const scope = [...new Set([...(readOAuthGrantScopes(context.value.session.meta?.scope) || ['thingtime']), ...permissions])];
    return mcpToolAuthorizationChallenge(id, request, { error: resultError.error, status: 403, authorization: authorization ?? undefined }, scope, 'insufficient_scope');
  }
  const isError = Boolean(result && typeof result === 'object' && 'error' in result);
  return json(jsonRpcResponse(id, mcpToolResult(result, isError)));
};

export const chatGptPluginDiscoveryResponse = ({ request }: { request: Request }) => pluginDiscovery(requestOrigin(request));
