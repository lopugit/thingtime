import { RENDERED_RUN_VERSION } from '~/schemas/browserActions';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBrowserActionHost, readActionResponse, finishBrowserAction } from './browserActionHost';
import { ACTION_REQUEST_HEADER } from '~/schemas/browserActions';
import { OWNER_EDIT_HEADER } from '~/utils/ownerEdit';
import { enforceExpectedActor, EXPECTED_ACTOR_HEADER } from '~/api/utils/auth/expectedActor';
import { createApiCapabilitiesManifest } from '~/docs/apiDocs';
import { capabilitySatisfies } from '~/api/utils/capabilities/capabilityContract';

const step = { path: '/api/v1/things', method: 'GET', feature: 'api.things', minimumVersion: '1.28.0', maxResultBytes: 65536, query: { q: 'a & b', limit: 20, flag: false } };
const signal = () => AbortSignal.timeout(5000);
test('browser host negotiates origin capabilities and pins encoded requests to the prepared actor', async () => {
 const features: string[] = [];
 const host = createBrowserActionHost(() => 'actor', (async (url, init) => {
  assert.equal(String(url), '/api/v1/things?q=a+%26+b&limit=20&flag=false');
  assert.equal(init?.credentials, 'same-origin');
  assert.equal(init?.redirect, 'error');
  assert.equal(new Headers(init?.headers).get(EXPECTED_ACTOR_HEADER), 'actor');
  return Response.json({ ok: true, items: ['0012'] });
 }) as typeof fetch, async (feature, version) => { features.push(`${feature}@${version}`); });
 assert.deepEqual(await host.request(step, 'actor', signal()), { ok: true, items: ['0012'] });
 assert.deepEqual(features, ['api.actions-run@1.7.0', 'api.things@1.28.0']);
});
test('a step chooses no header: the editor’s sign is never sent', async () => {
 const sent: Headers[] = [], headers = { [ACTION_REQUEST_HEADER]: '', [OWNER_EDIT_HEADER]: 'a'.repeat(64), 'X-Other': '1' };
 const host = createBrowserActionHost(() => 'actor', (async (_url, init) => { sent.push(new Headers(init?.headers)); return Response.json({ ok: true }); }) as typeof fetch, async () => {});
 for (const extra of [{}, { headers }, { query: { [OWNER_EDIT_HEADER]: 'a' } }, { body: { headers } }]) await host.request({ ...step, method: 'PATCH', ...extra } as typeof step, 'actor', signal());
 assert.equal(sent.length, 4);
 for (const list of sent) assert.deepEqual([list.has(OWNER_EDIT_HEADER), list.has('X-Other'), list.get(ACTION_REQUEST_HEADER)], [false, false, '1']);
});
test('unknown capability, switched actor, remote URL and non-scalar query stop before transport', async () => {
 let count = 0;
 const transport = (async () => { count++; return Response.json({}); }) as typeof fetch;
 const host = createBrowserActionHost(() => 'actor', transport, async () => {});
 await assert.rejects(host.request(step, 'other', signal()), /account changed/);
 await assert.rejects(host.request({ ...step, path: 'https://example.com' }, 'actor', signal()), /destination/);
 await assert.rejects(host.request({ ...step, query: { q: {} } }, 'actor', signal()), /Query values/);
 const unsupported = createBrowserActionHost(() => 'actor', transport, async () => { throw new Error('Unsupported capability'); });
 await assert.rejects(unsupported.request(step, 'actor', signal()), /capability/);
 assert.equal(count, 0);
});
test('response streaming stops at the byte limit before parsing', async () => {
 let cancelled = false;
 const response = new Response(new ReadableStream({
  start(controller) { controller.enqueue(new TextEncoder().encode('x'.repeat(257))); },
  cancel() { cancelled = true; }
 }));
 await assert.rejects(readActionResponse(response, 256, signal()), /byte budget/);
 assert.equal(cancelled, true);
});
test('server actor fence rejects another account or expired session, and is opt-in for ordinary callers', async () => {
 for (const actor of [{ id: 'other' }, null]) {
  const result = await enforceExpectedActor(new Request('https://example.test/api/v1/things', { headers: { [EXPECTED_ACTOR_HEADER]: 'actor' } }), async () => actor);
  assert.equal(result?.status, 409);
 }
 assert.equal(await enforceExpectedActor(new Request('https://example.test/api/v1/things'), async () => { assert.fail('Unfenced requests retain normal auth'); }), null);
 assert.equal(await enforceExpectedActor(new Request('https://example.test/api/v1/things', { headers: { [EXPECTED_ACTOR_HEADER]: 'actor' } }), async () => ({ id: 'actor' })), null);
});
test('browser results report only executed/skipped steps and never invent a persisted run id', async () => {
 const response = await finishBrowserAction({ ok: true, status: 'prepared', execution: 'browser', actionId: 'a', viewer: { id: 'actor' }, inputs: {}, program: {
  name: 'Return early', runtime: 'browser', steps: [{ op: 'compute', when: false, value: 1 }, { op: 'return', when: true, value: 0 }, { op: 'compute', value: 3 }]
 } }, createBrowserActionHost(() => 'actor'));
 assert.equal(response.result, 0); assert.equal(response.opsUsed, 2); assert.equal(response.runId, undefined);
 assert.deepEqual(response.trace.map((entry) => entry.status), ['skipped', 'ok']);
});
test('manifest declares the new authoring and execution contracts', () => {
 const features = createApiCapabilitiesManifest().features;
 for (const [feature, required] of Object.entries({ 'api.actions-run': '1.8.0', 'api.things': '1.29.0', 'api.things-update': '1.6.0' })) {
  assert.ok(capabilitySatisfies(features[feature], required), feature);
 }
 assert.equal(capabilitySatisfies('1.6.0', '1.7.0'), false);
 assert.equal(capabilitySatisfies('2.0.0', '1.7.0'), false);
});


test('pagination refuses an origin without its runtime contract before making the first request', async () => {
 let requests = 0;
 const host = createBrowserActionHost(() => 'actor', (async () => { requests++; return Response.json({}); }) as typeof fetch,
  async (feature, version) => {
   if (feature === 'api.actions-run' && !capabilitySatisfies('1.7.0', version)) throw new Error('Pagination is unavailable');
  });
 await assert.rejects(host.request({ ...step, runtimeVersion: '1.8.0' }, 'actor', signal()), /Pagination is unavailable/);
 assert.equal(requests, 0);
});

test('browser failures retain permission status for clearing revoked source data', async () => {
 const host = createBrowserActionHost(() => 'actor', (async () => Response.json({ ok: false, error: 'Access revoked' }, { status: 403 })) as typeof fetch, async () => {});
 const result = await finishBrowserAction({ status: 'prepared', execution: 'browser', actionId: 'read', viewer: { id: 'actor' }, inputs: {}, program: {
  name: 'Permission failure', runtime: 'browser', capabilities: [{ capability: 'http.request', endpoints: ['GET /api/v1/things'] }],
  steps: [{ op: 'http.request', path: '/api/v1/things', method: 'GET', feature: 'api.things', minimumVersion: '1.28.0' }]
 } }, host);
 assert.equal(result.status, 'error');
 assert.equal(result.errorStatus, 403);
 assert.equal(result.result, null);
});


test('installed menu inventory preserves icon-bearing snapshots of any size', async () => {
 const { materializeSuite } = await import('../../schemas/behaviourSuites');
 const { macMenuBarSuite } = await import('../../schemas/appSuites/macMenuBar');
 const program = materializeSuite(macMenuBarSuite, 'own').actions[0].crystal;
 // This transport fixture models several Macs with inline thumbnail payloads;
 // thumbnail validation is covered at the device projection boundary.
 const payload = { ok: true, devices: Array.from({length:3}, (_,device) => ({id:`mac-${device}`,state:{menuBar:{items:Array.from({length:40}, (_,item)=>({id:`item-${item}`,program:'Example',iconDataUrl:'data:image/png;base64,'+'A'.repeat(4096)}))}}})) };
 await assert.rejects(readActionResponse(Response.json(payload), 64 * 1024, signal()), /byte budget/);
 const negotiated:string[]=[];
 const host=createBrowserActionHost(()=> 'actor', (async (url,init)=>{
  assert.equal(String(url), '/api/v1/devices');
  assert.equal(new Headers(init?.headers).get(EXPECTED_ACTOR_HEADER),'actor');
  return Response.json(payload);
 }) as typeof fetch, async(feature,version)=>{negotiated.push(`${feature}@${version}`);});
 const result=await finishBrowserAction({ok:true,status:'prepared',execution:'browser',actionId:'inventory',viewer:{id:'actor'},inputs:{deviceId:''},program},host);
 assert.equal(result.status,'ok',result.error);
 assert.deepEqual(result.result,payload);
 assert.ok(negotiated.includes('api.actions-run@1.8.0'));
 assert.ok(negotiated.includes('api.devices@1.12.0'));
});

test('child preparation negotiates URI-expression support before transport and advertises the actual evaluator version', async () => {
 let calls = 0;
 const transport = (async (_url, init) => {
  calls++;
  const body = JSON.parse(String(init?.body));
  assert.equal(body.executionVersion, RENDERED_RUN_VERSION);
  assert.deepEqual(body.drawn, { root: 'caller', documents: {} }, 'a child names the Action that calls it');
  return Response.json({ok:true,status:'prepared'});
 }) as typeof fetch;
 const unsupported = createBrowserActionHost(() => 'actor', transport, async (feature, minimum) => {
  if(feature === 'api.actions-run' && !capabilitySatisfies('1.39.0',minimum)) throw new Error('URI expressions unavailable');
 });
 await assert.rejects(unsupported.prepare('child', {}, 'actor', signal(), 'caller'), /URI expressions unavailable/);
 assert.equal(calls, 0);
 await createBrowserActionHost(() => 'actor', transport, async () => {}).prepare('child', {}, 'actor', signal(), 'caller');
 assert.equal(calls, 1);
});
