// The `-get` layer: every documented API action also answers as a plain GET at
// `<endpoint>-get`, so agents that can only open URLs (no headers, no bodies,
// no POST/PATCH/DELETE) can still call the whole Thingtime API.
//
//   GET /api/v1/<route>-get?payload=<JSON or base64url JSON>[&<query>=…]
//
//   payload.token   a personal access token enabled for GET links (optional
//                   for endpoints that answer anonymously)
//   payload.method  the underlying HTTP method (GET, POST, PUT, PATCH, DELETE)
//   payload.body    the JSON body for the underlying action
//   payload.query   extra query parameters for the underlying action
//   payload.<other> every other top-level key is an argument: query
//                   parameters for a GET, body fields for any other method
//
// The layer is a pure transport adapter. It rebuilds the request for the real
// route (`/api/v1/<route>`), forwarding the token ONLY as `Authorization:
// Bearer`, and runs it through the same dispatcher, handler, authorization,
// scope checks, use accounting and rate limits as a direct call. It never
// forwards cookies or other ambient credentials, so a link embedded in a page
// cannot act with a visitor's browser session, and it strips `Set-Cookie` from
// the reply so a link can never sign a browser in. The URL itself carries the
// credential, which is why only tokens minted with "Works via GET links"
// (allowGet) are accepted. Pure module: no Mongo, so it is unit-testable and
// shared by every runtime entry point.

import { GET_LAYER_PAYLOAD_PARAM, GET_LAYER_SUFFIX } from './getLayerContract';

export { GET_LAYER_FEATURE, GET_LAYER_PAYLOAD_PARAM, GET_LAYER_REFUSED_PREFIXES, GET_LAYER_SUFFIX, GET_LAYER_VERSION, getLayerRefusedFamily } from './getLayerContract';

export const GET_LAYER_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type GetLayerMethod = (typeof GET_LAYER_METHODS)[number];


export const GET_LAYER_RESPONSE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  // No ambient credential is ever used, so the reply depends only on what the
  // URL itself carries. Browser-based agents may read it from any origin.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'X-Thingtime-Get-Target, X-Thingtime-Get-Method'
});

// Request headers that describe the client rather than authorize it. The
// forwarded-for family keeps per-IP rate limits keyed to the real caller.
const FORWARDED_REQUEST_HEADERS = [
  'user-agent',
  'accept-language',
  'x-vercel-forwarded-for',
  'x-forwarded-for',
  'x-real-ip',
  'cf-connecting-ip',
  'x-forwarded-proto',
  'x-forwarded-host',
  'x-vercel-id'
] as const;

const RESERVED_KEYS = new Set(['token', 'method', 'body', 'query']);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type GetLayerFailure = { ok: false; status: number; code: string; error: string };

export type GetLayerPayload = {
  token: string | null;
  method: GetLayerMethod | null;
  body: unknown;
  hasBody: boolean;
  query: Record<string, unknown>;
  args: Record<string, unknown>;
};

const fail = (status: number, code: string, error: string): GetLayerFailure => ({ ok: false, status, code, error });

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** The real route key behind a `-get` path, or null when the path is not one. */
export const getLayerTargetPath = (path: string): string | null => {
  if (!path.endsWith(GET_LAYER_SUFFIX)) return null;
  const target = path.slice(0, -GET_LAYER_SUFFIX.length);
  if (!target || target.endsWith('/') || target.endsWith(GET_LAYER_SUFFIX) || target.endsWith('-docs')) return null;
  return target;
};


const decodePayloadText = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) return trimmed;
  // Agents that struggle to URL-encode JSON can send base64url(JSON) instead.
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(trimmed)) return null;
  try {
    const decoded = Buffer.from(trimmed, 'base64url').toString('utf8');
    return decoded.trim().startsWith('{') ? decoded : null;
  } catch {
    return null;
  }
};

/** Parse the `payload` query parameter into its reserved parts and arguments. */
export const parseGetLayerPayload = (raw: string | null): GetLayerFailure | { ok: true; payload: GetLayerPayload } => {
  const empty: GetLayerPayload = { token: null, method: null, body: undefined, hasBody: false, query: {}, args: {} };
  if (raw === null) return { ok: true, payload: empty };
  const text = decodePayloadText(raw);
  if (text === null) return fail(400, 'invalid_payload', 'payload must be a JSON object (URL-encoded) or base64url-encoded JSON object');
  if (!text) return { ok: true, payload: empty };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(400, 'invalid_payload', 'payload is not valid JSON — URL-encode it, or send base64url(JSON)');
  }
  if (!isPlainObject(parsed)) return fail(400, 'invalid_payload', 'payload must be a JSON object');

  let token: string | null = null;
  if (parsed.token !== undefined && parsed.token !== null) {
    if (typeof parsed.token !== 'string' || !parsed.token.trim()) return fail(400, 'invalid_token', 'payload.token must be a token string');
    token = parsed.token.trim();
  }

  let method: GetLayerMethod | null = null;
  if (parsed.method !== undefined && parsed.method !== null) {
    const upper = typeof parsed.method === 'string' ? parsed.method.trim().toUpperCase() : '';
    if (!(GET_LAYER_METHODS as readonly string[]).includes(upper)) {
      return fail(400, 'invalid_method', `payload.method must be one of ${GET_LAYER_METHODS.join(', ')}`);
    }
    method = upper as GetLayerMethod;
  }

  let query: Record<string, unknown> = {};
  if (parsed.query !== undefined && parsed.query !== null) {
    if (!isPlainObject(parsed.query)) return fail(400, 'invalid_query', 'payload.query must be an object of query parameters');
    query = parsed.query;
  }

  const args: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (RESERVED_KEYS.has(key) || UNSAFE_KEYS.has(key)) continue;
    args[key] = value;
  }

  const hasBody = Object.prototype.hasOwnProperty.call(parsed, 'body') && parsed.body !== undefined;
  return { ok: true, payload: { token, method, body: parsed.body, hasBody, query, args } };
};

/**
 * Which HTTP method the underlying action runs with. An explicit method always
 * wins. A body means a write (POST). Bare arguments are a write only when the
 * route has no GET form at all; otherwise reads are the safe default, so a
 * typo can never turn a list into a create.
 */
export const resolveGetLayerMethod = (payload: GetLayerPayload, routeHasLoader: boolean): GetLayerMethod => {
  if (payload.method) return payload.method;
  if (payload.hasBody) return 'POST';
  if (!routeHasLoader && Object.keys(payload.args).length) return 'POST';
  return routeHasLoader ? 'GET' : 'POST';
};

const appendQueryValue = (params: URLSearchParams, key: string, value: unknown) => {
  if (value === undefined || value === null || UNSAFE_KEYS.has(key)) return;
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (entry === undefined || entry === null) continue;
      params.append(key, typeof entry === 'object' ? JSON.stringify(entry) : String(entry));
    }
    return;
  }
  params.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
};

export type GetLayerRequestInput = {
  url: URL;
  headers: Headers;
  targetPath: string;
  payload: GetLayerPayload;
  method: GetLayerMethod;
  signal?: AbortSignal;
};

/** Rebuild the call as the real route would receive it, minus every ambient credential. */
export const buildGetLayerRequest = ({ url, headers, targetPath, payload, method, signal }: GetLayerRequestInput): Request => {
  const target = new URL(`/api/${targetPath}`, url.origin);
  for (const [key, value] of url.searchParams.entries()) {
    if (key === GET_LAYER_PAYLOAD_PARAM || UNSAFE_KEYS.has(key)) continue;
    target.searchParams.append(key, value);
  }
  for (const [key, value] of Object.entries(payload.query)) appendQueryValue(target.searchParams, key, value);

  let body: string | undefined;
  if (method === 'GET') {
    for (const [key, value] of Object.entries(payload.args)) appendQueryValue(target.searchParams, key, value);
  } else {
    const hasArgs = Object.keys(payload.args).length > 0;
    const value = payload.hasBody
      ? isPlainObject(payload.body) && hasArgs
        ? { ...payload.args, ...payload.body }
        : payload.body
      : payload.args;
    body = JSON.stringify(value ?? {});
  }

  const forwarded = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = headers.get(name);
    if (value) forwarded.set(name, value);
  }
  forwarded.set('Accept', headers.get('accept') || 'application/json');
  if (payload.token) forwarded.set('Authorization', `Bearer ${payload.token}`);
  if (body !== undefined) forwarded.set('Content-Type', 'application/json');

  return new Request(target, { method, headers: forwarded, ...(body !== undefined ? { body } : {}), ...(signal ? { signal } : {}) });
};

/** The reply as the agent sees it: same status and body, never a cookie, never cached. */
export const sanitizeGetLayerResponse = (response: Response, targetPath: string, method: GetLayerMethod, head = false): Response => {
  const headers = new Headers();
  for (const [name, value] of response.headers.entries()) {
    const lower = name.toLowerCase();
    if (lower === 'set-cookie' || lower.startsWith('access-control-') || lower === 'cache-control' || lower === 'pragma') continue;
    headers.append(name, value);
  }
  for (const [name, value] of Object.entries(GET_LAYER_RESPONSE_HEADERS)) headers.set(name, value);
  headers.set('X-Thingtime-Get-Target', `/api/${targetPath}`);
  headers.set('X-Thingtime-Get-Method', method);
  return new Response(head ? null : response.body, { status: response.status, statusText: response.statusText, headers });
};

export const getLayerErrorResponse = (failure: Pick<GetLayerFailure, 'status' | 'code' | 'error'>, extraHeaders: Record<string, string> = {}): Response =>
  new Response(JSON.stringify({ ok: false, code: failure.code, error: failure.error }), {
    status: failure.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...GET_LAYER_RESPONSE_HEADERS, ...extraHeaders }
  });

/** Ready-to-open link for docs, approval replies and examples. */
export const getLayerUrl = (origin: string, endpoint: string, payload: Record<string, unknown>): string => {
  const path = endpoint.startsWith('/api/') ? endpoint : `/api/${endpoint.replace(/^\/+/, '')}`;
  const url = new URL(`${path}${GET_LAYER_SUFFIX}`, origin);
  url.searchParams.set(GET_LAYER_PAYLOAD_PARAM, JSON.stringify(payload));
  return url.toString();
};
