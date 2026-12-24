import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let browserUser = null;
let context = null;
mock.module('./getCurrentUser.ts', { namedExports: { getCurrentUser: async () => browserUser } });
mock.module('../apps/appTokens.ts', { namedExports: { resolveAppToken: async () => context } });
// Personal access tokens: the double grants only the literal scope list, like the real resolver.
let patGrant = null;
const patCalls = [];
let patLive = true;
mock.module('./patTokens.ts', { namedExports: { connectedAppPat: (app) => ({ jti: app.jti, scopes: app.scopes }), patCapabilityLive: async () => patLive, resolvePatCapabilityActor: async (_request, scope) => {
  patCalls.push(scope);
  return patGrant && patGrant.scopes.includes(scope) ? { user: patGrant.user, pat: patGrant.pat } : null;
} } });
const { getScopedUser, getScopedActor, scopedActorLive } = await import('./scopedUser.ts');
const user = { id: 'synthetic-owner', username: 'test' };
const request = (origin) => new Request('https://thingtime.test/api/v1/actions/run', {
  headers: { Authorization: 'Bearer synthetic-test-token', ...(origin ? { Origin: origin } : {}) }
});

test('ordinary sessions keep their existing authority', async () => {
  browserUser = user; context = null;
  assert.equal(await getScopedUser(request(), 'actions.run'), user);
  browserUser = null;
});

test('scoped operations reject missing, expired, picker-only and sandbox app authority', async () => {
  browserUser = null;
  for (const value of [null, { user, scopes: ['things'] }, { user, scopes: ['app-data'] },
    { user, scopes: ['actions.run'], sandbox: true }]) {
    context = value;
    assert.equal(await getScopedUser(request(), 'actions.run'), null);
  }
});

test('each operation requires its own approved scope and enforces the bound origin', async () => {
  for (const scope of ['actions.run', 'lopu.chat', 'lopu.voice', 'lopu.recordings']) {
    context = { user, scopes: [scope], origin: 'https://client.test' };
    assert.equal(await getScopedUser(request(), scope), user);
    assert.equal(await getScopedUser(request('https://client.test'), scope), user);
    assert.equal(await getScopedUser(request('https://another.test'), scope), null);
    for (const other of ['actions.run', 'lopu.chat', 'lopu.voice', 'lopu.recordings'].filter(item => item !== scope)) {
      assert.equal(await getScopedUser(request(), other), null);
    }
  }
});

test('Action preparation can distinguish full account sessions from scoped app grants', async () => {
  browserUser = user; context = null;
  assert.deepEqual(await getScopedActor(request(), 'actions.run'), { user, kind: 'account' });
  browserUser = null;
  context = { user, jti: 'synthetic-app', clientId: 'synthetic-client', scopes: ['actions.run'], origin: 'https://client.test' };
  assert.deepEqual(await getScopedActor(request('https://client.test'), 'actions.run'), { user, kind: 'app', pat: { jti: 'synthetic-app', scopes: ['actions.run'] }, writer: 'app:synthetic-client' });
  assert.equal(await getScopedActor(request('https://another.test'), 'actions.run'), null);
});

test('a personal access token with the literal capability scope is a PAT actor', async () => {
  browserUser = null; context = null;
  const pat = { jti: 'synthetic-pat', scopes: ['lopu.chat'], onlyCreatedThings: true };
  patGrant = { user, pat, scopes: ['lopu.chat'] };
  assert.deepEqual(await getScopedActor(request(), 'lopu.chat'), { user, kind: 'pat', pat, writer: 'token:synthetic-pat' });
  assert.equal(await getScopedUser(request(), 'lopu.chat'), user);
  for (const other of ['actions.run', 'lopu.voice', 'lopu.recordings']) assert.equal(await getScopedActor(request(), other), null);
  patGrant = null;
  assert.equal(await getScopedActor(request(), 'lopu.chat'), null);
});

test('an admitted credential is asked again whether it still holds', async () => {
  browserUser = null; context = { user, jti: 'synthetic-app', scopes: ['lopu.chat'], origin: 'https://client.test' };
  const app = await getScopedActor(request(), 'lopu.chat');
  assert.equal(await scopedActorLive(request(), app, 'lopu.chat'), true);
  context = { ...context, scopes: ['things'] };
  assert.equal(await scopedActorLive(request(), app, 'lopu.chat'), false);
  context = null;
  assert.equal(await scopedActorLive(request(), app, 'lopu.chat'), false);
  const pat = { user, kind: 'pat', pat: { jti: 'synthetic-pat' } };
  assert.equal(await scopedActorLive(request(), pat, 'lopu.chat'), true);
  patLive = false;
  assert.equal(await scopedActorLive(request(), pat, 'lopu.chat'), false);
  patLive = true;
});

test('an app token decides alone: a rejected app grant never falls through to PAT resolution', async () => {
  browserUser = null;
  patGrant = { user, pat: { tokenId: 'synthetic-pat', scopes: ['actions.run'] }, scopes: ['actions.run'] };
  context = { user, scopes: ['actions.run'], origin: 'https://client.test' };
  patCalls.length = 0;
  assert.equal(await getScopedActor(request('https://another.test'), 'actions.run'), null);
  context = { user, scopes: ['actions.run'], sandbox: true };
  assert.equal(await getScopedActor(request(), 'actions.run'), null);
  assert.deepEqual(patCalls, []);
  context = null; patGrant = null;
});

let runContext;
let runViewer;
mock.module('../actions/execute.ts', { namedExports: { runAction: async (viewer, _request, _shared, authority) => {
  runContext = authority;
  runViewer = viewer;
  return { ok: true, status: 'ok' };
} } });
mock.module('../rateLimit/enforce.ts', { namedExports: {
  enforceRateLimit: async () => ({ allowed: true }), rateLimitedResponseInit: () => ({ status: 429 })
} });
mock.module('../things/things.ts', { namedExports: {
  isFail: (value) => value?.ok === false, viewerOf: (value, pat) => (pat ? { ...value, pat } : value),
  withFriendIds: async (value) => value, withLinkKeys: (value) => value
} });
mock.module('../actions/sharedComposition.ts', { namedExports: { resolveSharedComposition: async () => undefined } });
const { action: runRoute } = await import('../../../routes/api/v1/actions/run/_run.tsx');

test('run route derives browser authority from credentials, never request fields or actor header', async () => {
  const invoke = () => runRoute({ request: new Request('https://thingtime.test/api/v1/actions/run', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Thingtime-Expected-Actor': user.id },
    body: JSON.stringify({ action: 'test-action', execution: 'browser', firstPartyActorId: user.id, kind: 'account', context: { firstPartyActorId: user.id } })
  }) });
  browserUser = user; context = null;
  assert.equal((await invoke()).status, 200);
  assert.equal(runContext.firstPartyActorId, user.id);
  browserUser = null; context = { user, scopes: ['actions.run'], origin: 'https://client.test' };
  assert.equal((await invoke()).status, 200);
  assert.equal(runContext.firstPartyActorId, undefined, 'App grant may run server Actions but cannot prepare a browser Action');
  context = null;
  assert.equal((await invoke()).status, 401);
});

test('run route threads PAT fences into the viewer and never grants browser preparation', async () => {
  const pat = { tokenId: 'synthetic-pat', scopes: ['actions.run'], onlyCreatedThings: true };
  browserUser = null; context = null; patGrant = { user, pat, scopes: ['actions.run'] };
  const response = await runRoute({ request: new Request('https://thingtime.test/api/v1/actions/run', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer synthetic-test-token' },
    body: JSON.stringify({ action: 'test-action', execution: 'browser', firstPartyActorId: user.id })
  }) });
  assert.equal(response.status, 200);
  assert.deepEqual(runViewer.pat, pat, 'PAT fences reach the Action viewer');
  assert.equal(runContext.firstPartyActorId, undefined);
  patGrant = { user, pat, scopes: ['lopu.chat'] };
  const refused = await runRoute({ request: new Request('https://thingtime.test/api/v1/actions/run', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test-action' })
  }) });
  assert.equal(refused.status, 401, 'a PAT without actions.run cannot run Actions');
  patGrant = null;
});
