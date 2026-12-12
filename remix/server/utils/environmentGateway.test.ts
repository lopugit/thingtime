import assert from 'node:assert/strict';
import test from 'node:test';
import { H3 } from 'nitro/h3';

import middleware from '../middleware/environment-gateway';
import robotsHandler from '../handlers/robots';
import { thingtimeCapabilityManifest } from '../../app/api/utils/capabilities/thingtimeCapabilities';
import { beginGatewayWork, createGatewayAuthority, gatewayAuthority, getGatewaySettings, registerGatewayDrain, requireGatewayDatabaseAccess, runAdmittedGatewayWork, withGatewayWork } from '../../app/api/utils/deployment/environmentGateway';
import { GATEWAY_RELAY_HEADER, environmentGatewayIngress, proxyEnvironmentRequest, restoreGatewayRequest } from './environmentGateway';

const origin = 'https://gateway.test';
const follower = 'https://follower.test';
const keys = ['THINGTIME_GATEWAY_ENVIRONMENT', 'THINGTIME_GATEWAY_ORIGIN', 'THINGTIME_GATEWAY_SECRET', 'THINGTIME_GATEWAY_DEPLOYMENT_ID', 'THINGTIME_GATEWAY_SOURCE_ORIGINS', 'THINGTIME_MONGODB_CONNECTION_MODE'] as const;
const fixture = async (run: () => Promise<void>) => {
  const before = keys.map(key => process.env[key]);
  process.env.THINGTIME_GATEWAY_ENVIRONMENT = 'preview'; process.env.THINGTIME_GATEWAY_ORIGIN = origin;
  process.env.THINGTIME_GATEWAY_SECRET = 'synthetic'.repeat(8); process.env.THINGTIME_GATEWAY_DEPLOYMENT_ID = 'follower';
  process.env.THINGTIME_GATEWAY_SOURCE_ORIGINS = follower;
  process.env.THINGTIME_MONGODB_CONNECTION_MODE = 'proxy';
  try { await run(); } finally { keys.forEach((key, i) => { if (before[i] === undefined) delete process.env[key]; else process.env[key] = before[i]; }); }
};
const aliasManifest = () => { const manifest = thingtimeCapabilityManifest(origin); manifest.gateway!.deploymentId = 'owner'; return manifest; };

test('real middleware serves deployment-local crawler policy without contacting an unavailable gateway', async t => fixture(async () => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Gateway unavailable'); });
  const app = new H3().use(middleware).all('/robots.txt', robotsHandler);
  assert.equal(isGatewayDataPath('/robots.txt'), false);
  assert.equal(isGatewayDataPath('/api/v1/things'), true);
  assert.equal(isGatewayDataPath('/sitemap.xml'), true);
  for (const method of ['GET', 'HEAD']) {
    const response = await app.fetch(new Request(follower + '/robots.txt', { method }));
    assert.equal(response.status, 200);
    const body = await response.text();
    if (method === 'GET') assert.match(body, /^Disallow: \/$/m);
    else assert.equal(body, '');
  }
  process.env.THINGTIME_GATEWAY_ENVIRONMENT = 'production';
  const production = await app.fetch(new Request(follower + '/robots.txt'));
  assert.equal(production.status, 200);
  assert.match(await production.text(), /^Allow: \/$/m);
  assert.equal(network.mock.callCount(), 0);
}));

test('signed relay preserves authentication, original URL, cookies, transport hooks and manual redirects', async t => fixture(async () => {
  const settings = getGatewaySettings()!;
  const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(aliasManifest()) }).current();
  const body = 'synthetic-stream-body';
  let sent = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent++; assert.equal(String(url), origin + '/api/v1/login?next=%2F'); assert.equal(init?.redirect, 'manual');
    const incoming = new Request(url, init);
    let attached = false;
    const runtime = { sentinel: 'runtime' };
    Object.assign(incoming, { runtime, context: { sentinel: 'context' }, waitUntil: () => { attached = true; } });
    const restored = restoreGatewayRequest(incoming, settings)!;
    assert.equal((restored as any).runtime, runtime);
    (restored as any).waitUntil(Promise.resolve()); assert.equal(attached, true);
    assert.equal((restored as any).context.sentinel, 'context');
    assert.equal(restored.url, follower + '/api/v1/login?next=%2F');
    assert.equal(restored.headers.get('origin'), follower);
    assert.equal(restored.headers.get('authorization'), 'Bearer synthetic'); assert.equal(restored.headers.get('cookie'), 'tt_auth=synthetic');
    assert.equal(restored.headers.get('x-forwarded-host'), 'follower.test'); assert.equal(await restored.text(), body);
    assert.equal(restoreGatewayRequest(incoming, { ...settings, environment: 'production' }), null);
    assert.equal(restoreGatewayRequest(incoming, settings, Date.now() + 30_000), null);
    const changed = new Headers(incoming.headers); changed.set('cookie', 'tt_auth=changed');
    assert.equal(restoreGatewayRequest(new Request(incoming.url, { headers: changed, method: 'GET' }), settings), null);
    const headers = new Headers({ location: follower + '/oauth/callback', 'content-encoding': 'gzip' });
    headers.append('set-cookie', 'tt_auth=new; HttpOnly; Secure; SameSite=Lax'); headers.append('set-cookie', 'tt_accounts=roster; HttpOnly; Secure');
    return new Response(null, { status: 302, headers });
  });
  const request = new Request(follower + '/api/v1/login?next=%2F', { method: 'POST', body,
    headers: { authorization: 'Bearer synthetic', cookie: 'tt_auth=synthetic', origin: follower, 'x-forwarded-host': 'evil.test' } });
  const response = await proxyEnvironmentRequest(request, authority!);
  assert.equal(response.status, 302); assert.equal(response.headers.get('location'), follower + '/oauth/callback');
  assert.equal(response.headers.getSetCookie().length, 2); assert.equal(response.headers.has('content-encoding'), false); assert.equal(sent, 1);
}));

test('operation registry mismatch and cross-site cookie writes fail before body or credential forwarding', async t => fixture(async () => {
  const settings = getGatewaySettings()!;
  const manifest = aliasManifest(); manifest.operations = manifest.operations.filter(operation => operation.path !== '/api/v1/things');
  const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(manifest) }).current();
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('must not forward'); });
  const request = new Request(follower + '/api/v1/things', { method: 'POST', body: 'synthetic', headers: { cookie: 'tt_auth=synthetic', origin: 'https://cross-site.test' } });
  assert.equal((await proxyEnvironmentRequest(request, authority!)).status, 403); assert.equal(request.bodyUsed, false);
  const safe = new Request(follower + '/api/v1/things'); assert.equal((await proxyEnvironmentRequest(safe, authority!)).status, 409);
  assert.equal(mock.mock.callCount(), 0);
}));

test('stream cancellation propagates without buffering and no Mongo dial is possible on a follower', async t => fixture(async () => {
  const settings = getGatewaySettings()!;
  const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(aliasManifest()) }).current();
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async url => String(url).includes('.well-known') ? Response.json(aliasManifest()) :
    new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('first')); }, cancel() { cancelled = true; } })));
  const response = await proxyEnvironmentRequest(new Request(follower + '/api/v1/things'), authority!);
  const reader = response.body!.getReader(); assert.equal(new TextDecoder().decode((await reader.read()).value), 'first');
  await reader.cancel(); assert.equal(cancelled, true);
  const { getMongoDb } = await import('../../app/api/utils/mongodb/mongodb');
  const { MongoClient } = await getMongoDb();
  const client = new MongoClient('mongodb://127.0.0.1:1/test', { serverSelectionTimeoutMS: 50 });
  await assert.rejects(client.connect(), /environment API gateway/);
  await client.close();
}));

test('gateway rejects incompatible semantic API contracts before forwarding credentials/body', async t => fixture(async () => {
  const manifest = aliasManifest(); delete manifest.features['api.things'];
  const settings = getGatewaySettings()!;
  const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(manifest) }).current();
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('must not forward'); });
  const response = await proxyEnvironmentRequest(new Request(follower + '/api/v1/things', { method: 'POST', body: 'synthetic' }), authority!);
  assert.equal(response.status, 409); assert.equal(mock.mock.callCount(), 0);
}));

test('follower refuses database access and forged/repeated hops', async t => fixture(async () => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(aliasManifest()));
  await assert.rejects(requireGatewayDatabaseAccess());
  const forged = await environmentGatewayIngress(new Request(follower + '/api/v1/things', { headers: { [GATEWAY_RELAY_HEADER]: 'forged' } }));
  assert.ok(forged instanceof Response); assert.equal(forged.status, 508);
}));

test('real H3 middleware restores owner request before same-origin checks and streaming', async t => fixture(async () => {
  const settings = getGatewaySettings()!;
  const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(aliasManifest()) }).current();
  const app = new H3().use(middleware).all('/api/**', event => {
    assert.equal(event.req.url, follower + '/api/v1/things');
    assert.equal(event.req.headers.get('origin'), follower);
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('first\n')); controller.close(); } }));
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('.well-known')) return Response.json(aliasManifest());
    process.env.THINGTIME_GATEWAY_DEPLOYMENT_ID = 'owner';
    return app.fetch(new Request(url, init));
  });
  const result = await proxyEnvironmentRequest(new Request(follower + '/api/v1/things', { headers: { origin: follower } }), authority!);
  assert.equal(result.status, 200); assert.equal(await result.text(), 'first\n');
}));


const connectionOperations = [
  ['connections', '/api/v1/connections', 'GET'],
  ['connections-providers', '/api/v1/connections/providers', 'GET'],
  ['connections-feed', '/api/v1/connections/feed', 'GET'],
  ['connections-oauth-begin', '/api/v1/connections/oauth/begin', 'POST'],
  ['connections-oauth-callback', '/api/v1/connections/oauth/callback', 'GET'],
  ['connections-request', '/api/v1/connections/request', 'POST']
] as const;
for (const [operation, path, method] of connectionOperations) for (const version of [undefined, '1.0.0', '3.0.0', '2.0.0', '2.1.0'])
 test(`Connections ${operation} requires major2 before forwarding: ${version}`, async t => fixture(async () => {
  const manifest = aliasManifest();
  if (version) manifest.features[`api.${operation}`].version = version;
  else delete manifest.features[`api.${operation}`];
  const settings = getGatewaySettings()!;
  const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(manifest) }).current();
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  const request = new Request(follower + path, { method, ...(method === 'POST' ? { body: 'synthetic' } : {}),
    headers: { authorization: 'Bearer synthetic' } });
  const response = await proxyEnvironmentRequest(request, authority!);
  const supported = version === '2.0.0' || version === '2.1.0';
  assert.equal(response.status, supported ? 200 : 409);
  assert.equal(mock.mock.callCount(), supported ? 1 : 0);
  if (!supported) assert.equal(request.bodyUsed, false);
}));

for (const mismatch of ['path', 'method', 'unknown', 'source-origin'] as const) test(`relay refuses ${mismatch} mismatch before forwarding`, async t => fixture(async () => {
  const manifest = aliasManifest();
  const operation = manifest.operations.find(operation => operation.feature === 'api.connections-request' && operation.path === '/api/v1/connections/request')!;
  if (mismatch === 'path') operation.path += '/other';
  if (mismatch === 'method') operation.methods = ['GET'];
  const settings = getGatewaySettings()!;
  const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(manifest) }).current();
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('must not forward'); });
  const source = mismatch === 'source-origin' ? 'https://unassigned.test' : follower;
  const path = mismatch === 'unknown' ? '/api/v1/not-registered' : '/api/v1/connections/request';
  const request = new Request(source + path, { method: 'POST', body: 'synthetic', headers: { authorization: 'Bearer synthetic' } });
  assert.equal((await proxyEnvironmentRequest(request, authority!)).status, mismatch === 'source-origin' ? 421 : 409);
  assert.equal(mock.mock.callCount(), 0);
  assert.equal(request.bodyUsed, false);
}));

test('demotion drains after admitted streams and detached work, and rollback waits for pool eviction', async t => fixture(async () => {
  process.env.THINGTIME_GATEWAY_DEPLOYMENT_ID = 'owner';
  let deploymentId = 'owner';
  t.mock.method(globalThis, 'fetch', async () => {
    const manifest = aliasManifest(); manifest.gateway!.deploymentId = deploymentId;
    return Response.json(manifest);
  });
  await gatewayAuthority.current(true);
  let drains = 0;
  let releaseDrain!: () => void;
  const unregister = registerGatewayDrain(() => { drains++; return new Promise<void>(resolve => { releaseDrain = resolve; }); });
  const endStream = beginGatewayWork();
  let releaseDetached!: () => void;
  const detached = withGatewayWork(() => new Promise<void>(resolve => { releaseDetached = resolve; }));
  try {
    deploymentId = 'successor';
    await gatewayAuthority.current(true);
    await assert.rejects(requireGatewayDatabaseAccess(), /environment API gateway/);
    assert.equal(drains, 0);
    endStream(); assert.equal(drains, 0);
    releaseDetached(); await detached;
    await Promise.resolve(); assert.equal(drains, 1);
    deploymentId = 'owner'; await gatewayAuthority.current(true);
    let admitted = false;
    const rollback = runAdmittedGatewayWork(async () => { admitted = true; await requireGatewayDatabaseAccess(); });
    await Promise.resolve(); assert.equal(admitted, false);
    releaseDrain(); await rollback; assert.equal(admitted, true);
  } finally { endStream(); releaseDetached(); releaseDrain?.(); unregister(); }
}));

test('unconfigured local runtime retains direct admission but refuses forged relays', async () => {
  const before = keys.map(key => process.env[key]);
  keys.forEach(key => { delete process.env[key]; });
  try {
    await requireGatewayDatabaseAccess();
    assert.equal(await environmentGatewayIngress(new Request('http://localhost/api/v1/things')), null);
    const response = await environmentGatewayIngress(new Request('http://localhost/api/v1/things', { headers: { [GATEWAY_RELAY_HEADER]: 'forged' } }));
    assert.ok(response instanceof Response); assert.equal(response.status, 403);
  } finally { keys.forEach((key, i) => { if (before[i] === undefined) delete process.env[key]; else process.env[key] = before[i]; }); }
});


test('explicit dedicated build executes its own handler, allows its Mongo client, and refuses relays', async t => fixture(async () => {
  const manifest = aliasManifest();
  process.env.THINGTIME_MONGODB_CONNECTION_MODE = 'dedicated';
  const mock = t.mock.method(globalThis, 'fetch', async url => {
    assert.match(String(url), /well-known/); return Response.json(manifest);
  });
  assert.equal(thingtimeCapabilityManifest(follower).gateway, null);
  assert.equal(await environmentGatewayIngress(new Request(follower + '/api/v1/things')), null);
  await requireGatewayDatabaseAccess();
  const app = new H3().use(middleware).all('/api/**', () => Response.json({ handler: 'dedicated-branch' }));
  const response = await app.fetch(new Request(follower + '/api/v1/things'));
  assert.deepEqual(await response.json(), { handler: 'dedicated-branch' });
  const forged = await environmentGatewayIngress(new Request(follower + '/api/v1/things', { headers: { [GATEWAY_RELAY_HEADER]: 'forged' } }));
  assert.equal((forged as Response).status, 403);
  assert.ok(mock.mock.callCount() > 0);
}));

test('a request cannot opt a proxy deployment into dedicated connections', async t => fixture(async () => {
  t.mock.method(globalThis, 'fetch', async url => String(url).includes('.well-known') ? Response.json(aliasManifest()) : Response.json({ handler: 'gateway' }));
  const response = await environmentGatewayIngress(new Request(follower + '/api/v1/things', {
    headers: { 'x-thingtime-mongodb-connection-mode': 'dedicated' }
  }));
  assert.ok(response instanceof Response); assert.deepEqual(await response.json(), { handler: 'gateway' });
  await assert.rejects(requireGatewayDatabaseAccess());
}));

test('gateway relay replaces spoofed bypass headers and never reflects the secret', async t => fixture(async () => {
  const prior = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const secret = 'synthetic-platform-bypass';
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET = secret;
  try {
    const settings = getGatewaySettings()!;
    const authority = await createGatewayAuthority({ settings: () => settings,
      fetch: async () => Response.json(aliasManifest()) }).current();
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      calls++;
      assert.equal(new URL(String(url)).origin, settings.origin);
      const incoming = new Request(url, init);
      assert.equal(incoming.headers.get('x-vercel-protection-bypass'), secret);
      assert.equal(incoming.headers.has('x-vercel-set-bypass-cookie'), false);
      const restored = restoreGatewayRequest(incoming, settings)!;
      assert.equal(restored.headers.has('x-vercel-protection-bypass'), false);
      assert.equal(restored.headers.has('x-vercel-set-bypass-cookie'), false);
      return Response.json({ ok: true }, { headers: {
        'x-vercel-protection-bypass': secret, 'x-vercel-set-bypass-cookie': 'true'
      } });
    });
    const response = await proxyEnvironmentRequest(new Request(follower + '/api/v1/things', { headers: {
      'x-vercel-protection-bypass': 'untrusted-caller-value', 'x-vercel-set-bypass-cookie': 'true'
    } }), authority!);
    assert.equal(response.status, 200);
    assert.equal(calls, 1);
    assert.equal(response.headers.has('x-vercel-protection-bypass'), false);
    assert.equal(response.headers.has('x-vercel-set-bypass-cookie'), false);
    assert.equal((await response.text()).includes(secret), false);
  } finally {
    if (prior === undefined) delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    else process.env.VERCEL_AUTOMATION_BYPASS_SECRET = prior;
  }
}));

test('platform protection bypass is server-selected, stripped on restore/response and never followed to a redirect', async t => fixture(async () => {
  const previous = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET = 'synthetic-platform-bypass';
  try {
    const settings = getGatewaySettings()!;
    const authority = await createGatewayAuthority({ settings: () => settings, fetch: async () => Response.json(aliasManifest()) }).current();
    let sent = 0;
    t.mock.method(globalThis, 'fetch', async (target, init) => {
      sent++;
      assert.equal(String(target), origin + '/api/v1/things');
      assert.equal(init?.redirect, 'manual');
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('x-vercel-protection-bypass'), 'synthetic-platform-bypass');
      assert.equal(Buffer.from(headers.get(GATEWAY_RELAY_HEADER)!, 'base64url').toString('utf8').includes('synthetic-platform-bypass'), false);
      assert.equal(headers.has('x-vercel-set-bypass-cookie'), false);
      const restored = restoreGatewayRequest(new Request(target, init), settings)!;
      assert.equal(restored.headers.has('x-vercel-protection-bypass'), false);
      assert.equal(restored.headers.has('x-vercel-set-bypass-cookie'), false);
      return new Response(null, { status: 302, headers: {
        Location: 'https://foreign.test/redirect', 'x-vercel-protection-bypass': 'synthetic-platform-bypass'
      } });
    });
    const result = await proxyEnvironmentRequest(new Request(follower + '/api/v1/things', { headers: {
      'x-vercel-protection-bypass': 'untrusted-caller-value', 'x-vercel-set-bypass-cookie': 'true'
    } }), authority!);
    assert.equal(result.status, 302);
    assert.equal(result.headers.get('Location'), 'https://foreign.test/redirect');
    assert.equal(result.headers.has('x-vercel-protection-bypass'), false);
    assert.equal(sent, 1, 'A foreign redirect must not receive the server-only header');
    const refused = await proxyEnvironmentRequest(new Request('https://unrelated.test/api/v1/things'), authority!);
    assert.equal(refused.status, 421);
    assert.equal(sent, 1, 'An unrecognized source cannot relay a protected request');
  } finally {
    if (previous === undefined) delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    else process.env.VERCEL_AUTOMATION_BYPASS_SECRET = previous;

  }
}));

test('gateway relay replaces spoofed bypass headers and never reflects the secret', async t => fixture(async () => {
  const prior = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const secret = 'synthetic-platform-bypass';
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET = secret;
  try {
    const settings = getGatewaySettings()!;
    const authority = await createGatewayAuthority({ settings: () => settings,
      fetch: async () => Response.json(aliasManifest()) }).current();
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      calls++;
      assert.equal(new URL(String(url)).origin, settings.origin);
      const incoming = new Request(url, init);
      assert.equal(incoming.headers.get('x-vercel-protection-bypass'), secret);
      assert.equal(incoming.headers.has('x-vercel-set-bypass-cookie'), false);
      const restored = restoreGatewayRequest(incoming, settings)!;
      assert.equal(restored.headers.has('x-vercel-protection-bypass'), false);
      assert.equal(restored.headers.has('x-vercel-set-bypass-cookie'), false);
      return Response.json({ ok: true }, { headers: {
        'x-vercel-protection-bypass': secret, 'x-vercel-set-bypass-cookie': 'true'
      } });
    });
    const response = await proxyEnvironmentRequest(new Request(follower + '/api/v1/things', { headers: {
      'x-vercel-protection-bypass': 'untrusted-caller-value', 'x-vercel-set-bypass-cookie': 'true'
    } }), authority!);
    assert.equal(response.status, 200);
    assert.equal(calls, 1);
    assert.equal(response.headers.has('x-vercel-protection-bypass'), false);
    assert.equal(response.headers.has('x-vercel-set-bypass-cookie'), false);
    assert.equal((await response.text()).includes(secret), false);
  } finally {
    if (prior === undefined) delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    else process.env.VERCEL_AUTOMATION_BYPASS_SECRET = prior;
  }
}));

test('parallel configuration and workload identities are bound to the enrolled test project and isolated preview gateway', async () => {
  const { generateKeyPair, SignJWT } = await import('jose');
  const { authenticatePilot, enrolledPilotOrigin, isPilotGateway, isPilotLaneGateway, PILOT_GATEWAY } = await import('./deploymentPilot');
  const { selectPilotBuild, pilotAliasForLane } = await import('../../app/api/utils/deployment/pilotBuild');
  const profile = { id: 'hobby-test', teamSlug: 'test-team', teamId: 'team_1', projectName: 'demo', projectId: 'prj_1',
    mode: 'parallel' as const, enabled: true, label: 'Hobby', testOrigin: 'https://demo-example.vercel.app' };
  assert.deepEqual(selectPilotBuild({}), null);
  assert.throws(() => selectPilotBuild({ THINGTIME_PILOT_PROFILE_ID: profile.id }));
  assert.throws(() => selectPilotBuild({ THINGTIME_PILOT_PROFILE_ID: profile.id, THINGTIME_PILOT_ORIGIN: 'https://thingtime.com' }));
  assert.deepEqual(selectPilotBuild({ THINGTIME_PILOT_PROFILE_ID: profile.id, THINGTIME_PILOT_ORIGIN: profile.testOrigin }),
    { profileId: profile.id, origin: profile.testOrigin });
  const explicit = { THINGTIME_PILOT_PROFILE_ID: profile.id, THINGTIME_PILOT_ALIAS: profile.testOrigin };
  assert.deepEqual(selectPilotBuild({ ...explicit, THINGTIME_PILOT_LANE: 'production', THINGTIME_PILOT_ORIGIN: profile.testOrigin,
    VERCEL_ENV: 'production' }), { profileId: profile.id, origin: profile.testOrigin, lane: 'production' });
  assert.throws(() => selectPilotBuild({ ...explicit, THINGTIME_PILOT_LANE: 'production', THINGTIME_PILOT_ORIGIN: profile.testOrigin,
    VERCEL_ENV: 'preview' }));
  assert.equal(pilotAliasForLane(profile.testOrigin, 'development'), 'https://demo-example-dev.vercel.app');
  assert.equal(pilotAliasForLane(profile.testOrigin, 'preview', 42), 'https://demo-example-pr-42.vercel.app');
  assert.deepEqual(selectPilotBuild({ ...explicit, THINGTIME_PILOT_LANE: 'preview', THINGTIME_PILOT_PR_NUMBER: '42',
    THINGTIME_PILOT_ORIGIN: 'https://demo-example-pr-42.vercel.app', VERCEL_ENV: 'preview' }),
    { profileId: profile.id, origin: 'https://demo-example-pr-42.vercel.app', lane: 'preview', prNumber: 42 });
  assert.throws(() => selectPilotBuild({ ...explicit, THINGTIME_PILOT_LANE: 'preview', THINGTIME_PILOT_PR_NUMBER: '42',
    THINGTIME_PILOT_ORIGIN: profile.testOrigin }));
  assert.equal(pilotAliasForLane(`https://${'a'.repeat(63)}.vercel.app`, 'preview', 42).length < 90, true);
  assert.equal(enrolledPilotOrigin(profile, 'production'), null);
  assert.equal(enrolledPilotOrigin({ ...profile, pilotLanes: ['production', 'preview'] }, 'preview', 42),
    'https://demo-example-pr-42.vercel.app');
  const settings = { origin: PILOT_GATEWAY, environment: 'preview', deploymentId: 'preview', secret: 'unused' };
  assert.equal(isPilotGateway(settings, { THINGTIME_DATA_ENV: 'development' }), true);
  assert.equal(isPilotGateway(settings, { THINGTIME_DATA_ENV: 'production' }), false);
  assert.equal(isPilotGateway(settings, { THINGTIME_DATA_ENV: 'development', THINGTIME_FEDERATION_ID: 'production' }), false);
  assert.equal(isPilotLaneGateway(settings, 'production', { THINGTIME_DATA_ENV: 'development' }), false);
  assert.equal(isPilotLaneGateway({ ...settings, origin: 'https://thingtime.com', environment: 'production' }, 'production',
    { THINGTIME_DATA_ENV: 'production' }), true);
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const sign = (claims = {}, expiry = '10m') => new SignJWT({ owner: profile.teamSlug, project: profile.projectName,
    project_id: profile.projectId, owner_id: profile.teamId, environment: 'production', ...claims }).setProtectedHeader({ alg: 'RS256' })
    .setAudience('https://vercel.com/test-team').setIssuer('https://oidc.vercel.com/test-team')
    .setSubject('owner:test-team:project:demo:environment:' + ((claims as { environment?: string }).environment || 'production')).setIssuedAt().setExpirationTime(expiry).sign(privateKey);
  const token = await sign();
  const previewToken = await sign({ environment: 'preview' });
  const key = async () => publicKey;
  assert.equal(await authenticatePilot(token, profile, key), true);
  assert.equal(await authenticatePilot(token, profile, key, 'preview'), false);
  assert.equal(await authenticatePilot(previewToken, profile, key, 'preview'), true);
  assert.equal(await authenticatePilot(previewToken, profile, key, 'production'), false);
  assert.equal(await authenticatePilot(token, { ...profile, enabled: false }, key), false);
  assert.equal(await authenticatePilot(token, { ...profile, mode: 'primary' }, key), false);
  for (const claims of [{ project_id: 'prj_2' }, { owner_id: 'team_2' }, { environment: 'preview' }])
    assert.equal(await authenticatePilot(await sign(claims), profile, key), false);
  assert.equal(await authenticatePilot(await sign({}, '-1h'), profile, key), false);
});

test('pilot uses only the exact preview gateway and keeps the Vercel identity separate from user authorization', async t => {
  const { proxyPilotRequest } = await import('./environmentGateway');
  const { PILOT_GATEWAY, PILOT_OIDC_HEADER, PILOT_PROFILE_HEADER, TRUSTED_SOURCE_HEADER } = await import('./deploymentPilot');
  const pilot = { profileId: 'pilot', origin: 'https://aligned-hobby.vercel.app' };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    calls.push(String(url));
    assert.equal(new URL(url).origin, PILOT_GATEWAY);
    const headers = new Headers(init.headers);
    assert.equal(headers.get(TRUSTED_SOURCE_HEADER), 'synthetic.workload');
    assert.equal(headers.get('x-vercel-oidc-token'), null);
    if (String(url).endsWith('/.well-known/thingtime-capabilities.json')) {
      const manifest = thingtimeCapabilityManifest(PILOT_GATEWAY);
      return Response.json({ ...manifest, gateway: { origin: PILOT_GATEWAY, environment: 'preview', deploymentId: 'preview' } });
    }
    assert.equal(headers.get('authorization'), 'Bearer synthetic-user');
    assert.equal(headers.get(PILOT_OIDC_HEADER), 'synthetic.workload');
    assert.equal(headers.get(PILOT_PROFILE_HEADER), pilot.profileId);
    return new Response('ok', { headers: { [PILOT_OIDC_HEADER]: 'never-forward', [TRUSTED_SOURCE_HEADER]: 'never-forward' } });
  });
  const req = (url: string) => new Request(url, { headers: { authorization: 'Bearer synthetic-user', 'x-vercel-oidc-token': 'synthetic.workload',
    [TRUSTED_SOURCE_HEADER]: 'visitor-input', [PILOT_PROFILE_HEADER]: 'visitor-input' } });
  assert.equal((await proxyPilotRequest(req('https://other.test/api/v1/things'), pilot)).status, 421);
  assert.equal(calls.length, 0);
  const response = await proxyPilotRequest(req(pilot.origin + '/api/v1/things'), pilot);
  assert.equal(await response.text(), 'ok');
  assert.equal(response.headers.get(PILOT_OIDC_HEADER), null);
  assert.equal(response.headers.get(TRUSTED_SOURCE_HEADER), null);
  assert.equal(calls.length, 2);
});

test('explicit production pilot discovers and forwards only to the production API', async t => {
  const { proxyPilotRequest } = await import('./environmentGateway');
  const { PILOT_LANE_HEADER, PILOT_OIDC_HEADER, PILOT_PROFILE_HEADER, TRUSTED_SOURCE_HEADER } = await import('./deploymentPilot');
  const origin = 'https://aligned-hobby.vercel.app';
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    calls.push(String(url));
    assert.equal(new URL(url).origin, 'https://thingtime.com');
    const headers = new Headers(init.headers);
    assert.equal(headers.get(TRUSTED_SOURCE_HEADER), null);
    if (String(url).endsWith('/.well-known/thingtime-capabilities.json')) {
      const manifest = thingtimeCapabilityManifest('https://thingtime.com');
      return Response.json({ ...manifest, gateway: { origin: 'https://thingtime.com', environment: 'production', deploymentId: 'prod' } });
    }
    assert.equal(headers.get(PILOT_OIDC_HEADER), 'synthetic.workload');
    assert.equal(headers.get(PILOT_PROFILE_HEADER), 'pilot');
    assert.equal(headers.get(PILOT_LANE_HEADER), 'production');
    return new Response('production-api');
  });
  const request = new Request(origin + '/api/v1/things', { headers: { 'x-vercel-oidc-token': 'synthetic.workload' } });
  const response = await proxyPilotRequest(request, { profileId: 'pilot', origin, lane: 'production' });
  assert.equal(await response.text(), 'production-api');
  assert.deepEqual(calls, ['https://thingtime.com/.well-known/thingtime-capabilities.json', 'https://thingtime.com/api/v1/things']);
});
