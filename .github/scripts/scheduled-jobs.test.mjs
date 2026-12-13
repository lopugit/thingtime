import assert from 'node:assert/strict';
import test from 'node:test';
import { dueWorkJobPaths, dueWorkRunsScheduledJobs, pathsToDispatch, paths } from './scheduled-jobs.mjs';

const origin = 'https://thingtime.com';
const site = ({ version = '1.1.0', manifestOrigin = origin, health = { ok: true, service: 'thingtime-scheduler', version: '1.0.0', configured: true }, healthStatus = 200, throws = false } = {}) => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, redirect: init?.redirect });
    if (throws) throw new Error('network');
    if (url.endsWith('/.well-known/thingtime-capabilities.json')) return Response.json({ origin: manifestOrigin, features: version ? { 'api.automation-due-work': { version } } : {} });
    if (url === origin + '/__scheduler/health') return healthStatus === 200 ? Response.json(health) : new Response('<html>', { status: healthStatus });
    return new Response(null, { status: 404 });
  };
  return { fetcher, calls };
};

test('the dispatcher keeps recordings-run as the backstop and hands the other eight jobs to due work', () => {
  assert.equal(paths.length, 9);
  assert.equal(dueWorkJobPaths.length, 8);
  assert.equal(dueWorkJobPaths.includes('/api/v1/lopu/recordings/run'), false);
});

test('jobs move to due work only with due work 1.1.0+ and a configured scheduler', async () => {
  const ready = site();
  assert.equal(await dueWorkRunsScheduledJobs({ fetcher: ready.fetcher }), true);
  assert.ok(ready.calls.every((call) => call.redirect === 'error'), 'redirects are refused');
  assert.deepEqual(await pathsToDispatch({ fetcher: ready.fetcher }), ['/api/v1/lopu/recordings/run']);
  for (const [label, options] of [
    ['due work 1.0.0 runs no scheduled jobs', { version: '1.0.0' }],
    ['no due work at all', { version: null }],
    ['a different major', { version: '2.0.0' }],
    ['a manifest for another origin', { manifestOrigin: 'https://preview.example' }],
    ['scheduler not configured', { health: { ok: true, configured: false } }],
    ['scheduler not deployed (SPA or 404)', { healthStatus: 404 }],
    ['network failure', { throws: true }]
  ]) {
    const { fetcher } = site(options);
    assert.equal(await dueWorkRunsScheduledJobs({ fetcher }), false, label);
    assert.deepEqual(await pathsToDispatch({ fetcher }), paths, `${label}: every path is still dispatched`);
  }
});
