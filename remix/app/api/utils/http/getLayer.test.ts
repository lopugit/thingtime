import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGetLayerRequest,
  getLayerRefusedFamily,
  getLayerTargetPath,
  getLayerUrl,
  parseGetLayerPayload,
  resolveGetLayerMethod,
  sanitizeGetLayerResponse,
  type GetLayerPayload
} from './getLayer';
import { serveGetLayer } from './getLayerServe';

const payloadOf = (raw: unknown): GetLayerPayload => {
  const parsed = parseGetLayerPayload(typeof raw === 'string' ? raw : JSON.stringify(raw));
  assert.equal(parsed.ok, true);
  return (parsed as { ok: true; payload: GetLayerPayload }).payload;
};

test('target paths: only <route>-get, never doubled, docs or empty', () => {
  assert.equal(getLayerTargetPath('v1/things-get'), 'v1/things');
  assert.equal(getLayerTargetPath('v1/user-request-token-get'), 'v1/user-request-token');
  assert.equal(getLayerTargetPath('v1/things'), null);
  assert.equal(getLayerTargetPath('-get'), null);
  assert.equal(getLayerTargetPath('v1/-get'), null);
  assert.equal(getLayerTargetPath('v1/things-get-get'), null);
  assert.equal(getLayerTargetPath('v1/things-docs-get'), null);
});

test('credential ceremonies are refused families', () => {
  for (const path of ['v1/auth/login', 'v1/login', 'v1/oauth/token', 'v1/passwords', 'v1/vault/items', 'v1/credentials/import', 'v1/mongodb/endpoint', 'v1/crypto']) {
    assert.ok(getLayerRefusedFamily(path), path);
  }
  for (const path of ['v1/things', 'v1/tokens/self', 'v1/user-request-token', 'v1/notifications']) assert.equal(getLayerRefusedFamily(path), null, path);
});

test('payload accepts URL-encoded JSON and base64url JSON and separates reserved keys', () => {
  const json = payloadOf({ token: ' tok ', method: 'patch', body: { a: 1 }, query: { key: 'k' }, id: 'x', __proto__: { polluted: true } });
  assert.equal(json.token, 'tok');
  assert.equal(json.method, 'PATCH');
  assert.deepEqual(json.body, { a: 1 });
  assert.equal(json.hasBody, true);
  assert.deepEqual(json.query, { key: 'k' });
  assert.deepEqual(json.args, { id: 'x' });
  const hostile = payloadOf('{"__proto__":{"polluted":true},"constructor":{"x":1},"a":1}');
  assert.deepEqual(Object.keys(hostile.args), ['a']);
  assert.equal(({} as any).polluted, undefined);
  const encoded = Buffer.from(JSON.stringify({ user: 'ada' })).toString('base64url');
  assert.deepEqual(payloadOf(encoded).args, { user: 'ada' });
  assert.deepEqual(parseGetLayerPayload(null), { ok: true, payload: { token: null, method: null, body: undefined, hasBody: false, query: {}, args: {} } });
  for (const bad of ['[1,2]', '{not json', 'not base64!', JSON.stringify({ method: 'TRACE' }), JSON.stringify({ token: 7 }), JSON.stringify({ query: [1] })]) {
    assert.equal(parseGetLayerPayload(bad).ok, false, bad);
  }
});

test('method resolution defaults to the safe read', () => {
  assert.equal(resolveGetLayerMethod(payloadOf({}), true), 'GET');
  assert.equal(resolveGetLayerMethod(payloadOf({ id: 'x' }), true), 'GET', 'args on a readable route stay a read');
  assert.equal(resolveGetLayerMethod(payloadOf({ user: 'ada' }), false), 'POST', 'action-only routes take args as a body');
  assert.equal(resolveGetLayerMethod(payloadOf({ body: {} }), true), 'POST');
  assert.equal(resolveGetLayerMethod(payloadOf({ method: 'DELETE' }), true), 'DELETE');
});

test('the rebuilt request carries only the payload token and client-describing headers', async () => {
  const headers = new Headers({ cookie: 'tt_session=secret', authorization: 'Bearer ambient', 'user-agent': 'agent/1', 'x-forwarded-for': '203.0.113.9', 'x-thingtime-expected-actor': 'someone' });
  const url = new URL('https://thingtime.test/api/v1/things-get?payload=ignored&limit=5');
  const read = buildGetLayerRequest({ url, headers, targetPath: 'v1/things', payload: payloadOf({ token: 'tok', tags: ['a', 'b'], filter: { x: 1 } }), method: 'GET' });
  assert.equal(new URL(read.url).pathname, '/api/v1/things');
  assert.deepEqual(new URL(read.url).searchParams.getAll('tags'), ['a', 'b']);
  assert.equal(new URL(read.url).searchParams.get('filter'), '{"x":1}');
  assert.equal(new URL(read.url).searchParams.get('limit'), '5');
  assert.equal(new URL(read.url).searchParams.has('payload'), false);
  assert.equal(read.headers.get('authorization'), 'Bearer tok');
  assert.equal(read.headers.get('cookie'), null);
  assert.equal(read.headers.get('x-thingtime-expected-actor'), null);
  assert.equal(read.headers.get('user-agent'), 'agent/1');
  assert.equal(read.headers.get('x-forwarded-for'), '203.0.113.9');

  const anonymous = buildGetLayerRequest({ url, headers, targetPath: 'v1/user-request-token', payload: payloadOf({ user: 'ada' }), method: 'POST' });
  assert.equal(anonymous.headers.get('authorization'), null, 'an ambient Authorization header is never forwarded');
  assert.equal(anonymous.method, 'POST');
  assert.deepEqual(await anonymous.json(), { user: 'ada' });

  const write = buildGetLayerRequest({ url, headers, targetPath: 'v1/things', payload: payloadOf({ token: 'tok', method: 'PATCH', body: { id: 'a', crystal: {} }, expectedUpdatedAt: 'now' }), method: 'PATCH' });
  assert.deepEqual(await write.json(), { expectedUpdatedAt: 'now', id: 'a', crystal: {} });
});

test('replies never set cookies or cache and say what ran', () => {
  const upstream = new Response('{"ok":true}', { status: 201, headers: { 'Set-Cookie': 'tt=1', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Credentials': 'true', 'Content-Type': 'application/json' } });
  const reply = sanitizeGetLayerResponse(upstream, 'v1/things', 'POST');
  assert.equal(reply.status, 201);
  assert.equal(reply.headers.get('set-cookie'), null);
  assert.equal(reply.headers.get('access-control-allow-credentials'), null);
  assert.equal(reply.headers.get('cache-control'), 'private, no-store, max-age=0');
  assert.equal(reply.headers.get('access-control-allow-origin'), '*');
  assert.equal(reply.headers.get('x-thingtime-get-target'), '/api/v1/things');
  assert.equal(reply.headers.get('x-thingtime-get-method'), 'POST');
  assert.equal(reply.headers.get('content-type'), 'application/json');
});

test('links round-trip through the payload parser', () => {
  const link = new URL(getLayerUrl('https://thingtime.test', '/api/v1/things', { token: 'tok', method: 'POST', body: { a: 1 } }));
  assert.equal(link.pathname, '/api/v1/things-get');
  const payload = payloadOf(link.searchParams.get('payload'));
  assert.equal(payload.token, 'tok');
  assert.equal(payload.method, 'POST');
});

const serve = (path: string, query: string, options: { method?: string; token?: (token: string) => Promise<any>; loader?: boolean; exists?: boolean } = {}) => {
  const calls: Request[] = [];
  const response = serveGetLayer({
    request: new Request(`https://thingtime.test/api/${path}${query}`, { method: options.method ?? 'GET', headers: { cookie: 'tt_session=secret' } }),
    path,
    routeExists: () => options.exists ?? true,
    routeHasLoader: async () => options.loader ?? true,
    dispatch: async (request) => { calls.push(request); return new Response(JSON.stringify({ ok: true, method: request.method }), { headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'x=1' } }); },
    checkToken: options.token ?? (async () => ({ ok: true }))
  });
  return { response, calls };
};

test('serveGetLayer: verbs, unknown routes, refused families and bad payloads stop before dispatch', async () => {
  const cases: Array<[ReturnType<typeof serve>, number]> = [
    [serve('v1/things-get', '', { method: 'POST' }), 405],
    [serve('v1/nope-get', '', { exists: false }), 404],
    [serve('v1/auth/login-get', ''), 403],
    [serve('v1/things-get', '?payload=%7Bbad'), 400]
  ];
  for (const [{ response, calls }, status] of cases) {
    const reply = await response;
    assert.equal(reply.status, status);
    assert.equal(calls.length, 0);
    assert.equal(reply.headers.get('cache-control'), 'private, no-store, max-age=0');
  }
  const options = await serve('v1/things-get', '', { method: 'OPTIONS' }).response;
  assert.equal(options.status, 204);
});

test('serveGetLayer: only GET-enabled tokens pass, and the dispatched request is sanitized', async () => {
  const refused = serve('v1/things-get', `?payload=${encodeURIComponent('{"token":"tok"}')}`, { token: async () => ({ ok: false, status: 403, error: 'not enabled' }) });
  const refusedReply = await refused.response;
  assert.equal(refusedReply.status, 403);
  assert.equal((await refusedReply.json()).code, 'token_not_get_enabled');
  assert.equal(refused.calls.length, 0);

  const ok = serve('v1/things-get', `?payload=${encodeURIComponent('{"token":"tok","id":"a"}')}`);
  const reply = await ok.response;
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get('set-cookie'), null);
  assert.equal(ok.calls.length, 1);
  assert.equal(ok.calls[0].method, 'GET');
  assert.equal(ok.calls[0].headers.get('cookie'), null);
  assert.equal(ok.calls[0].headers.get('authorization'), 'Bearer tok');
  assert.equal(new URL(ok.calls[0].url).searchParams.get('id'), 'a');

  const head = await serve('v1/things-get', '', { method: 'HEAD' }).response;
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  const anonymousAsk = serve('v1/user-request-token-get', `?payload=${encodeURIComponent('{"user":"ada"}')}`, { loader: false });
  await anonymousAsk.response;
  assert.equal(anonymousAsk.calls[0].method, 'POST');
});
