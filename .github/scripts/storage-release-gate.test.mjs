import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { checkRuntimeLogs, checkStorageManifest, checkStorageReadiness, dueWorkFeature, dueWorkPath, logLimit, monitor, MONITOR_RETRY_DELAY_MS, notReadyCode, productionOrigin as origin, readinessWithOneRetry, RECOVERY_DRAIN_MS, RECOVERY_STALL_MS, remediateStorage, remediationCode, remediationFeature, remediationPath, remediationSignature, REMEDIATION_SETTLE_MS, requireRemediationCapability, requireStorageManifest, requireStorageReady, runProductionDueWork, runtimeLogArgs, scheduledJobSignature, shouldPublishStatus, summarizeRuntimeLogs, waitForStorageReadiness } from './storage-release-gate.mjs';
import { createHmac } from 'node:crypto';

const manifest = { schemaVersion: 1, origin, features: { 'api.health-nitro': { version: '1.3.0' }, 'api.storage-accounting': { version: '1.0.0' } }, operations: [{ feature: 'api.health-nitro', path: '/api/v1/health/nitro', methods: ['GET'] }] };
const health = { origin, targetOrigin: origin, service: 'nitro', ok: true, state: 'ready', storageAccounting: { state: 'ready', expectedVersion: 1 } };
test('only negotiated origin-specific healthy storage passes, including HTTP-200 degraded bodies', () => {
  assert.deepEqual(requireStorageReady(manifest, health, origin), { state: 'ready', accountingVersion: 1 });
  for (const patch of [{ ok: false }, { state: 'degraded' }, { storageAccounting: { state: 'migration-required', expectedVersion: 1 } }, { storageAccounting: { state: 'recovering', expectedVersion: 1, pending: true } }, { storageAccounting: null }, { origin: 'https://other.example' }, { targetOrigin: 'https://other.example' }]) assert.throws(() => requireStorageReady(manifest, { ...health, ...patch }, origin));
  for (const version of ['1.1.0', '2.0.0', '1.2.1-preview', null]) assert.throws(() => requireStorageReady({ ...manifest, features: { 'api.health-nitro': { version } } }, health, origin));
  assert.throws(() => requireStorageReady({ ...manifest, origin: 'https://other.example' }, health, origin));
});
test('not-ready failures name the reported state from an allowlist only', () => {
  const unavailable = { ...health, ok: false, state: 'unavailable', error: 'private server text', storageAccounting: { state: 'unavailable', expectedVersion: 2 } };
  assert.throws(() => requireStorageReady(manifest, unavailable, origin), { message: 'Storage release gate: storage-not-ready-unavailable' });
  const migration = { ...health, ok: false, state: 'degraded', storageAccounting: { state: 'migration-required', expectedVersion: 2 } };
  assert.throws(() => requireStorageReady(manifest, migration, origin), { message: 'Storage release gate: storage-not-ready-migration-required' });
  assert.throws(() => requireStorageReady(manifest, { ...health, ok: false }, origin), { message: 'Storage release gate: storage-not-ready' });
  assert.equal(notReadyCode({ state: 'something-new', storageAccounting: { state: '<script>' } }), 'storage-not-ready');
});
test('the monitor retries one transient readiness failure; real refusals fail at once', async () => {
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  for (const code of ['storage-not-ready-unavailable', 'health-request-unavailable', 'health-response-unavailable']) {
    let reads = 0;
    assert.deepEqual(await readinessWithOneRetry(async () => { if (++reads === 1) throw new Error(`Storage release gate: ${code}`); return { state: 'ready' }; }, { wait }), { state: 'ready' });
    assert.equal(reads, 2);
    reads = 0;
    await assert.rejects(readinessWithOneRetry(async () => { reads++; throw new Error(`Storage release gate: ${code}`); }, { wait }), new RegExp(code));
    assert.equal(reads, 2, 'exactly one retry');
  }
  assert.deepEqual(waits, Array(6).fill(MONITOR_RETRY_DELAY_MS));
  for (const code of ['storage-not-ready-migration-required', 'storage-not-ready', 'storage-recovering', 'health-response-invalid', 'health-origin-mismatch']) {
    let reads = 0;
    await assert.rejects(readinessWithOneRetry(async () => { reads++; throw new Error(`Storage release gate: ${code}`); }, { wait }), new RegExp(code));
    assert.equal(reads, 1, `${code} is not retried`);
  }
});
test('recovering gets one bounded drain observer; stuck recovery and source migration never pass', async () => {
  let elapsed = 0, reads = 0;
  const wait = async (ms) => { elapsed += ms; };
  const check = async () => { if (++reads < 4) throw new Error('Storage release gate: storage-recovering'); return { state: 'ready' }; };
  assert.deepEqual(await waitForStorageReadiness(origin, { wait, now: () => elapsed, check }), { state: 'ready' });
  assert.equal(reads, 4); assert.equal(elapsed, 14_000);
  elapsed = 0; reads = 0;
  await assert.rejects(waitForStorageReadiness(origin, { wait, now: () => elapsed, check: async () => { reads++; throw new Error('Storage release gate: storage-recovering'); } }), /storage-recovery-deadline/);
  assert.equal(elapsed, 90_000); assert.equal(reads, 6);
  elapsed = 0; reads = 0;
  await assert.rejects(waitForStorageReadiness(origin, { wait, now: () => elapsed, check: async () => { reads++; throw new Error('Storage release gate: storage-not-ready'); } }), /storage-not-ready/);
  assert.equal(elapsed, 0); assert.equal(reads, 1);
});
test('premerge admits repaired 1.2.0 while new production candidates require 1.3.0 source readiness', () => {
  const previous = { ...manifest, features: { 'api.health-nitro': { version: '1.2.0' } } };
  assert.doesNotThrow(() => requireStorageReady(previous, health, origin));
  assert.throws(() => requireStorageReady(previous, health, origin, '1.3.0'));
  assert.doesNotThrow(() => requireStorageReady(manifest, health, origin, '1.3.0'));
});
test('candidate requires shared storage-accounting major 1 even with ready health 1.3', () => {
  for (const version of [undefined, '0.9.0', '2.0.0', '1.0.0-preview', 'invalid']) {
    const candidate = { ...manifest, features: { ...manifest.features, 'api.storage-accounting': { version } } };
    assert.throws(() => requireStorageReady(candidate, health, origin, '1.3.0'), /storage-capability-unavailable/);
    assert.doesNotThrow(() => requireStorageReady(candidate, health, origin, '1.2.0'));
  }
  for (const version of ['1.0.0', '1.0.1', '1.2.0']) {
    assert.doesNotThrow(() => requireStorageReady({ ...manifest, features: { ...manifest.features, 'api.storage-accounting': { version } } }, health, origin, '1.3.0'));
  }
});
test('discovery and health fail closed on redirects, HTML, unauthorized, invalid JSON and unavailable transport', async () => {
  const calls = [];
  const fetcher = async (url, options) => { calls.push({ url, options }); return Response.json(url.includes('.well-known') ? manifest : health); };
  await checkStorageReadiness(origin, { fetcher });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ options }) => options.redirect === 'error' && options.cache === 'no-store'));
  for (const response of [new Response('html'), new Response('{}', { status: 403 }), new Response('{', { headers: { 'content-type': 'application/json' } })]) await assert.rejects(checkStorageReadiness(origin, { fetcher: async () => response }));
  await assert.rejects(checkStorageReadiness(origin, { fetcher: async () => { throw new Error('private response'); } }), (error) => !error.message.includes('private'));
});
test('candidate manifest binds gateway identity and health operation without calling follower health', async () => {
  const gateway = { origin, environment: 'production', deploymentId: 'dpl_candidate' };
  const local = { ...manifest, gateway };
  const paths = [];
  await checkStorageManifest(origin, { gateway, fetcher: async (url) => {
    paths.push(new URL(url).pathname);
    if (!url.endsWith('/.well-known/thingtime-capabilities.json')) throw new Error('Follower health must not be called before promotion');
    return Response.json(local);
  } });
  assert.deepEqual(paths, ['/.well-known/thingtime-capabilities.json']);
  for (const patch of [{ origin: 'https://other.example' }, { environment: 'preview' }, { deploymentId: 'dpl_other' }]) assert.throws(() => requireStorageManifest({ ...local, gateway: { ...gateway, ...patch } }, origin, '1.3.0', gateway), /gateway-identity-mismatch/);
  for (const operations of [[], [{ feature: 'api.health-nitro', path: '/wrong', methods: ['GET'] }], [{ feature: 'api.health-nitro', path: '/api/v1/health/nitro', methods: ['POST'] }]]) assert.throws(() => requireStorageManifest({ ...local, operations }, origin, '1.3.0', gateway), /health-operation-unavailable/);
});
test('runtime log summary detects nested migration errors and never returns private content', () => {
  const secret = 'synthetic-private-account';
  const summary = summarizeRuntimeLogs(JSON.stringify({ requestId: secret, logs: [{ message: 'Account content requires storage migration before its ledger can be reconciled' }] }));
  assert.deepEqual(summary, { records: 1, storageFailures: 1 });
  assert.ok(!JSON.stringify(summary).includes(secret));
  assert.deepEqual(summarizeRuntimeLogs(''), { records: 0, storageFailures: 0 });
  for (const code of ['STORAGE_MIGRATION_REQUIRED', 'STORAGE_RECOVERY_BUSY', 'STORAGE_ACCOUNTING_UNAVAILABLE', 'STORAGE_INVARIANT']) {
    assert.equal(summarizeRuntimeLogs(JSON.stringify({ logs: [{ message: JSON.stringify({ source: 'storage-accounting', code, message: 'HTTP request returned a server error' }) }] })).storageFailures, 1);
  }
  assert.equal(summarizeRuntimeLogs(JSON.stringify({ logs: [{ message: 'Storage accounting requires recovery' }] })).storageFailures, 1);
  assert.equal(summarizeRuntimeLogs(JSON.stringify({ logs: [{ message: 'HTTP request returned a server error' }] })).storageFailures, 0);
  assert.throws(() => summarizeRuntimeLogs('unexpected provider response'), /invalid/);
  assert.throws(() => summarizeRuntimeLogs(JSON.stringify({ logs: [{ messageTruncated: true }] })), /truncated/);
  assert.throws(() => summarizeRuntimeLogs(('{}\n').repeat(logLimit)), /truncated/);
});
const options = { cli: '/verified/vercel', projectId: 'prj_test', deploymentId: 'dpl_test', scope: 'authorized-team', since: '2026-10-29T00:00:00.000Z', until: '2026-10-29T00:30:00.000Z' };
test('pinned CLI queries a bounded exact production deployment with credentials only in environment', async () => {
  const args = runtimeLogArgs(options);
  assert.ok(args.includes('--no-follow'));
  assert.equal(args.filter((arg) => arg === '--level').length, 2);
  assert.equal(args.includes('--query'), false);
  assert.equal(args[args.indexOf('--deployment') + 1], 'dpl_test');
  assert.equal(args[args.indexOf('--limit') + 1], String(logLimit));
  await checkRuntimeLogs(options, { environment: { VERCEL_API_TOKEN: 'synthetic-secret', GH_TOKEN: 'synthetic-github-secret' }, runner: async (cli, actual, config) => {
    assert.equal(cli, options.cli); assert.deepEqual(actual, args);
    assert.equal(config.env.VERCEL_TOKEN, 'synthetic-secret');
    assert.equal(config.env.GH_TOKEN, undefined);
    assert.ok(!actual.includes('synthetic-secret')); assert.equal(config.timeout, 60_000);
    return { stdout: '' };
  } });
  await assert.rejects(checkRuntimeLogs(options, { runner: async () => { throw new Error('secret token raw log'); } }), /runtime-log-access-unavailable/);
  const row = { projectId: options.projectId, deploymentId: options.deploymentId, timestamp: Date.parse(options.since), message: 'storage migration required' };
  await assert.rejects(checkRuntimeLogs(options, { runner: async () => ({ stdout: JSON.stringify(row) }) }), /runtime-storage-errors-1/);
  await assert.rejects(checkRuntimeLogs(options, { runner: async () => ({ stdout: JSON.stringify({ ...row, deploymentId: 'dpl_other' }) }) }), /log-scope-mismatch/);
  await assert.rejects(checkRuntimeLogs(options, { runner: async () => ({ stdout: JSON.stringify({ ...row, timestamp: Date.parse(options.since) - 1 }) }) }), /log-scope-mismatch/);
});
test('monitor binds current production source, deduplicates failure and recovery, and rejects alias races', async () => {
  const environment = { GITHUB_REPOSITORY: 'lopugit/thingtime', GH_TOKEN: 'synthetic-gh', VERCEL_API_TOKEN: 'synthetic-vc', VERCEL_PROJECT_ID: 'prj_test', VERCEL_TEAM_ID: 'team_test', VERCEL_TEAM_SLUG: 'authorized-team', VERCEL_CLI_PATH: '/verified/vercel', GITHUB_STEP_SUMMARY: '' };
  const previous = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  Object.assign(process.env, environment);
  const statuses = [];
  let healthy = true, alias = () => 'dpl_test', aliasReads = 0, logReads = 0, providerFailure = null, coldReads = 0;
  const fetcher = async (input, init = {}) => {
    const url = new URL(input);
    if (providerFailure === 'github' && url.hostname === 'api.github.com') return new Response('private provider response', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
    if (providerFailure === 'vercel' && url.hostname === 'api.vercel.com') return new Response('private provider response', { status: 403 });
    if (url.pathname === '/v4/aliases/thingtime.com') return Response.json({ deploymentId: alias(++aliasReads) });
    if (url.pathname === '/v13/deployments/dpl_test') return Response.json({ id: 'dpl_test', projectId: 'prj_test', target: 'production', meta: { githubCommitRef: 'main', githubCommitSha: 'a'.repeat(40) } });
    if (url.pathname === '/.well-known/thingtime-capabilities.json') return Response.json(manifest);
    if (url.pathname === '/api/v1/health/nitro') {
      if (coldReads > 0) { coldReads--; return Response.json({ ...health, ok: false, state: 'unavailable', storageAccounting: { state: 'unavailable', expectedVersion: 2 } }); }
      return Response.json({ ...health, ok: healthy });
    }
    if (url.pathname.endsWith('/status')) return Response.json({ statuses: [...statuses].reverse() });
    if (url.pathname.includes('/statuses/') && init.method === 'POST') { statuses.push(JSON.parse(init.body)); return Response.json({}); }
    throw new Error('Unexpected fixture path');
  };
  const runtimeLogs = async (scope) => { logReads++; assert.equal(scope.deploymentId, 'dpl_test'); };
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  try {
    await monitor({ fetcher, runtimeLogs });
    await monitor({ fetcher, runtimeLogs });
    assert.equal(statuses.length, 1);
    // a cold census once: the retry reads ready, nothing new is published
    coldReads = 1;
    await monitor({ fetcher, runtimeLogs, wait });
    assert.deepEqual(waits, [MONITOR_RETRY_DELAY_MS]); assert.equal(statuses.length, 1);
    // unavailable twice: fails, naming the reported state
    coldReads = 2;
    await assert.rejects(monitor({ fetcher, runtimeLogs, wait }), { message: 'Storage release gate: storage-not-ready-unavailable' });
    assert.equal(statuses.length, 2); assert.equal(statuses.at(-1).description, 'Storage readiness + runtime logs: storage-not-ready-unavailable');
    await monitor({ fetcher, runtimeLogs, wait });
    assert.equal(statuses.length, 3); assert.equal(statuses.at(-1).state, 'success');
    statuses.length = 1; logReads -= 2;
    healthy = false;
    await assert.rejects(monitor({ fetcher, runtimeLogs }), /storage-not-ready/);
    await assert.rejects(monitor({ fetcher, runtimeLogs }), /storage-not-ready/);
    assert.equal(statuses.length, 2); assert.equal(logReads, 2);
    healthy = true;
    await monitor({ fetcher, runtimeLogs });
    assert.equal(statuses.length, 3); assert.equal(statuses.at(-1).state, 'success');
    // a release during the check: the same run checks the new production, whatever the old one answered
    const seen = [], published = [...statuses];
    const released = async (input, init) => {
      const url = new URL(input);
      if (url.pathname === '/v13/deployments/dpl_new') return Response.json({ id: 'dpl_new', projectId: 'prj_test', target: 'production', meta: { githubCommitRef: 'main', githubCommitSha: 'b'.repeat(40) } });
      if (url.pathname.includes('/statuses/')) seen.push(url.pathname.split('/').at(-1));
      return fetcher(input, init);
    };
    const newLogs = async (scope) => { seen.push(scope.deploymentId); };
    alias = (read) => read === 1 ? 'dpl_test' : 'dpl_new'; aliasReads = 0; statuses.length = 0;
    await monitor({ fetcher: released, runtimeLogs: newLogs });
    assert.deepEqual(seen, ['dpl_test', 'dpl_new', 'b'.repeat(40)]);
    // the new production is not ready: the run fails for it
    aliasReads = 0; seen.length = 0; healthy = false;
    await assert.rejects(monitor({ fetcher: released, runtimeLogs: newLogs }), { message: 'Storage release gate: storage-not-ready' });
    assert.deepEqual(seen, ['b'.repeat(40)]); healthy = true;
    // a second release during the second check ends the run
    alias = (read) => read === 2 || read === 3 ? 'dpl_new' : 'dpl_test'; aliasReads = 0; seen.length = 0;
    await assert.rejects(monitor({ fetcher: released, runtimeLogs: newLogs }), /production-advanced/);
    assert.deepEqual(seen, ['dpl_test', 'dpl_new']);
    alias = () => 'dpl_test'; statuses.splice(0, statuses.length, ...published);
    providerFailure = 'github';
    await assert.rejects(monitor({ fetcher, runtimeLogs }), { message: 'Storage release gate: github-http-403-rate-limit-exhausted' });
    providerFailure = 'vercel';
    await assert.rejects(monitor({ fetcher, runtimeLogs }), { message: 'Storage release gate: vercel-http-403' });
    assert.equal(statuses.length, 3);
  } finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
});
const remediationManifest = { ...manifest, features: { ...manifest.features, [remediationFeature]: { version: '1.0.0' } }, operations: [...manifest.operations, { feature: remediationFeature, path: remediationPath, methods: ['GET', 'POST'] }] };
const remediated = { ok: true, results: [{ source: 'storageAccounting', migrationId: 'backfill-user-storage-accounting', before: 'migration-required', after: 'ready', outcome: 'remediated', report: { matched: 7, migrated: 1, created: 0, skipped: 0 } }] };
test('remediation negotiates its exact capability and echoes only closed outcomes', () => {
  requireRemediationCapability(remediationManifest, origin);
  for (const broken of [manifest, { ...remediationManifest, origin: 'https://other.example' }, { ...remediationManifest, features: { ...remediationManifest.features, [remediationFeature]: { version: '2.0.0' } } }, { ...remediationManifest, operations: manifest.operations }, { ...remediationManifest, operations: [{ feature: remediationFeature, path: remediationPath, methods: ['POST'] }] }])
    assert.throws(() => requireRemediationCapability(broken, origin), { message: 'Storage release gate: remediation-capability-unavailable' });
  assert.equal(remediationCode(remediated), 'storage-remediated');
  assert.equal(remediationCode({ ok: true, results: [{ outcome: 'not-required' }] }), 'storage-remediation-not-required');
  for (const outcome of ['busy', 'needs-repair', 'failed', 'still-required', 'not-automatic', 'unavailable'])
    assert.throws(() => remediationCode({ ok: false, results: [{ outcome, error: 'private server text' }] }), { message: `Storage release gate: storage-remediation-${outcome}` });
  for (const body of [null, {}, { ok: true, results: [] }, { ok: true, results: [{ outcome: '<script>' }] }, { ok: true, results: [{ outcome: 'busy' }] }, { ok: false, results: [{ outcome: 'remediated' }] }])
    assert.throws(() => remediationCode(body), { message: 'Storage release gate: remediation-response-invalid' });
});
test('remediation signs one bounded GET with the scheduled-job HMAC and no other credential', async () => {
  const calls = [];
  const fixedNow = Date.parse('2026-12-06T02:00:00.000Z');
  const fetcher = async (input, init = {}) => {
    calls.push({ url: String(input), init });
    if (new URL(input).pathname === '/.well-known/thingtime-capabilities.json') return Response.json(remediationManifest);
    return Response.json(remediated);
  };
  assert.equal(await remediateStorage(origin, { fetcher, secret: 'synthetic-router-secret', now: () => fixedNow }), 'storage-remediated');
  const call = calls.at(-1);
  assert.equal(call.url, origin + remediationPath);
  assert.equal(call.init.redirect, 'error');
  assert.equal(call.init.method, undefined);
  const timestamp = new Date(fixedNow).toISOString();
  assert.equal(call.init.headers['X-Thingtime-Schedule-Time'], timestamp);
  const expected = 'sha256=' + createHmac('sha256', 'synthetic-router-secret').update(['thingtime-scheduled-job-v1', 'GET', origin, remediationPath, timestamp].join('\n')).digest('hex');
  assert.equal(call.init.headers['X-Thingtime-CI-Signature'], expected);
  assert.equal(remediationSignature('synthetic-router-secret', origin, timestamp), expected);
  assert.deepEqual(Object.keys(call.init.headers).sort(), ['Accept', 'X-Thingtime-CI-Signature', 'X-Thingtime-Schedule-Time']);
  await assert.rejects(remediateStorage(origin, { fetcher, secret: '' }), { message: 'Storage release gate: missing-THINGTIME_CI_ROUTER_SECRET' });
  await assert.rejects(remediateStorage(origin, { fetcher: async (input) => new URL(input).pathname === remediationPath ? new Response('private', { status: 401 }) : Response.json(remediationManifest), secret: 's' }), { message: 'Storage release gate: remediation-http-401' });
  await assert.rejects(remediateStorage(origin, { fetcher: async (input) => { if (new URL(input).pathname === remediationPath) throw new Error('private'); return Response.json(remediationManifest); }, secret: 's' }), { message: 'Storage release gate: remediation-request-unavailable' });
});
test('the monitor remediates migration-required once, settles, then requires ready again', async () => {
  const environment = { GITHUB_REPOSITORY: 'lopugit/thingtime', GH_TOKEN: 'synthetic-gh', VERCEL_API_TOKEN: 'synthetic-vc', VERCEL_PROJECT_ID: 'prj_test', VERCEL_TEAM_ID: 'team_test', VERCEL_TEAM_SLUG: 'authorized-team', VERCEL_CLI_PATH: '/verified/vercel', GITHUB_STEP_SUMMARY: '', THINGTIME_CI_ROUTER_SECRET: 'synthetic-router-secret' };
  const previous = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  Object.assign(process.env, environment);
  const statuses = [];
  let required = true, offered = remediationManifest, reply = remediated, remediations = 0, logFailure = null;
  const migrationRequired = { ...health, ok: false, state: 'degraded', storageAccounting: { state: 'migration-required', expectedVersion: 2 } };
  const fetcher = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname === '/v4/aliases/thingtime.com') return Response.json({ deploymentId: 'dpl_test' });
    if (url.pathname === '/v13/deployments/dpl_test') return Response.json({ id: 'dpl_test', projectId: 'prj_test', target: 'production', meta: { githubCommitRef: 'main', githubCommitSha: 'b'.repeat(40) } });
    if (url.pathname === '/.well-known/thingtime-capabilities.json') return Response.json(offered);
    if (url.pathname === '/api/v1/health/nitro') return Response.json(required ? migrationRequired : health);
    if (url.pathname === remediationPath) { remediations++; if (reply.ok) required = false; return Response.json(reply); }
    if (url.pathname.endsWith('/status')) return Response.json({ statuses: [...statuses].reverse() });
    if (url.pathname.includes('/statuses/') && init.method === 'POST') { statuses.push(JSON.parse(init.body)); return Response.json({}); }
    throw new Error('Unexpected fixture path');
  };
  const runtimeLogs = async () => { if (logFailure) throw new Error(`Storage release gate: ${logFailure}`); };
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  try {
    await monitor({ fetcher, runtimeLogs, wait });
    assert.equal(remediations, 1);
    assert.deepEqual(waits, [REMEDIATION_SETTLE_MS]);
    assert.deepEqual(statuses.map(({ state, description }) => [state, description]), [['success', 'Storage readiness + runtime logs: storage-remediated']]);
    // Ready afterwards: nothing is remediated again.
    await monitor({ fetcher, runtimeLogs, wait });
    assert.equal(remediations, 1); assert.equal(statuses.at(-1).description, 'Storage readiness + runtime logs: ready');
    // A remediated run whose 30-minute log window still holds the incident errors fails, naming both.
    required = true; logFailure = 'runtime-storage-errors-3';
    await assert.rejects(monitor({ fetcher, runtimeLogs, wait }), { message: 'Storage release gate: storage-remediated; runtime-storage-errors-3' });
    logFailure = null;
    // Production without the capability, a busy lease, or a missing secret keep the observed state first.
    required = true; offered = manifest;
    await assert.rejects(monitor({ fetcher, runtimeLogs, wait }), { message: 'Storage release gate: storage-not-ready-migration-required; remediation-capability-unavailable' });
    offered = remediationManifest; reply = { ok: false, results: [{ ...remediated.results[0], after: 'migration-required', outcome: 'busy', error: 'private server text' }] };
    await assert.rejects(monitor({ fetcher, runtimeLogs, wait }), { message: 'Storage release gate: storage-not-ready-migration-required; storage-remediation-busy' });
    assert.equal(statuses.at(-1).description.includes('private'), false);
    delete process.env.THINGTIME_CI_ROUTER_SECRET;
    await assert.rejects(monitor({ fetcher, runtimeLogs, wait }), { message: 'Storage release gate: storage-not-ready-migration-required; missing-THINGTIME_CI_ROUTER_SECRET' });
    // Other not-ready states are never remediated.
    process.env.THINGTIME_CI_ROUTER_SECRET = 'synthetic-router-secret';
    const before = remediations;
    required = false;
    const unavailable = fetcher;
    await assert.rejects(monitor({ fetcher: async (input, init) => new URL(input).pathname === '/api/v1/health/nitro' ? Response.json({ ...health, ok: false }) : unavailable(input, init), runtimeLogs, wait }), { message: 'Storage release gate: storage-not-ready' });
    assert.equal(remediations, before);
  } finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
});
test('unchanged monitor observations do not duplicate statuses', () => {
  const next = { state: 'failure', description: 'Storage readiness + runtime logs: storage-not-ready', target_url: 'https://github.com/lopugit/thingtime/actions/workflows/storage-release-monitor.yml' };
  assert.equal(shouldPublishStatus({ ...next }, next), false);
  assert.equal(shouldPublishStatus({ ...next, state: 'success' }, next), true);
  assert.equal(shouldPublishStatus(null, next), true);
});
test('production gates run before alias movement and inside existing merge-required contexts', () => {
  const publisher = readFileSync(new URL('./deploy-vercel-prebuilt.mjs', import.meta.url), 'utf8');
  assert.ok(publisher.indexOf('await checkStorageManifest(url') < publisher.indexOf('await reconcileGatewayAliases'));
  assert.ok(publisher.indexOf('await waitForStorageReadiness(plan.gateway.origin') < publisher.indexOf('await reconcileGatewayAliases'));
  assert.ok(publisher.indexOf('await runtimeLogs') < publisher.indexOf('await reconcileGatewayAliases'));
  assert.match(publisher, /checkStorageReadiness\(`https:\/\/\$\{name\}`/);
  const workflow = readFileSync(new URL('../workflows/web-ci.yml', import.meta.url), 'utf8');
  for (const job of ['build', 'required-build-context']) {
    const section = workflow.split(`\n  ${job}:\n`)[1].split(/\n  [\w-]+:\n/)[0];
    assert.match(section, /Require production storage readiness before merge/);
    assert.match(section, /github\.base_ref == 'github-actions' && github\.event\.pull_request\.head\.sha/);
  }
  const monitor = readFileSync(new URL('../workflows/storage-release-monitor.yml', import.meta.url), 'utf8');
  assert.match(monitor, /environment: vercel-prebuilt-control/);
  assert.match(monitor, /vercel@59\.10\.0/);
  assert.doesNotMatch(monitor, /ADMIN.*TOKEN|continue-on-error/);
});
test('required API-suite job runs real storage integration when present without warning-only fallback', () => {
  const workflow = readFileSync(new URL('../workflows/web-ci.yml', import.meta.url), 'utf8');
  const api = workflow.split('\n  api-tests:\n')[1].split(/\n  [\w-]+:\n/)[0];
  const start = api.indexOf('      - name: Verify durable storage recovery against an isolated replica');
  const end = api.indexOf('      - name: Start dev stack', start);
  assert.ok(start >= 0 && end > start);
  assert.ok(api.indexOf('      - name: Install dependencies') < start);
  const step = api.slice(start, end);
  assert.match(step, /hashFiles\('remix\/scripts\/storage-recovery\.integration\.mts'\) != ''/);
  assert.match(step, /THINGTIME_TEST_MONGO_RUNTIME: docker/);
  assert.match(step, /run: pnpm run test:storage-recovery:integration/);
  assert.doesNotMatch(step, /continue-on-error|\|\| true|secrets\./);
});

// Exercise the module boundary in the same sparse tree the Actions jobs stage.
test('every storage gate sparse checkout carries its executable import closure', () => {
  let checked = 0;
  for (const name of ['web-ci.yml', 'storage-release-monitor.yml']) {
    const workflow = readFileSync(new URL(`../workflows/${name}`, import.meta.url), 'utf8');
    for (const match of workflow.matchAll(/^([ ]+)sparse-checkout: ([^\n]+)(?:\n((?:[ ]{12,}[^\n]*\n)*))?/gm)) {
      const files = (match[2] === '|' ? match[3] : match[2]).trim().split(/\s+/);
      if (!files.includes('.github/scripts/storage-release-gate.mjs')) continue;
      const staged = mkdtempSync(join(tmpdir(), 'thingtime-storage-gate-'));
      try {
        for (const file of files) {
          const target = join(staged, file);
          mkdirSync(dirname(target), { recursive: true });
          copyFileSync(new URL(`../../${file}`, import.meta.url), target);
        }
        execFileSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(join(staged, '.github/scripts/storage-release-gate.mjs')).href)})`], { stdio: 'pipe' });
        checked++;
      } finally { rmSync(staged, { recursive: true, force: true }); }
    }
  }
  assert.equal(checked, 3, 'both premerge jobs and the production monitor must stage a runnable gate');
});

const dueWorkManifest = { ...manifest, features: { ...manifest.features, [dueWorkFeature]: { version: '1.0.0' } }, operations: [...manifest.operations, { feature: dueWorkFeature, path: dueWorkPath, methods: ['GET', 'POST'] }] };
test('due work is one signed, credential-free GET and never fatal', async () => {
  const calls = [];
  const fixedNow = Date.parse('2026-12-13T02:00:00.000Z');
  const fetcher = async (input, init = {}) => {
    calls.push({ url: String(input), init });
    if (new URL(input).pathname === '/.well-known/thingtime-capabilities.json') return Response.json(dueWorkManifest);
    return Response.json({ ok: true, ran: { 'storage-recovery': { recovered: 1 } } });
  };
  assert.equal(await runProductionDueWork(origin, { fetcher, secret: 'synthetic-router-secret', now: () => fixedNow }), 'due-work-ran');
  const call = calls.at(-1);
  assert.equal(call.url, origin + dueWorkPath);
  assert.equal(call.init.redirect, 'error');
  assert.equal(call.init.method, undefined);
  const timestamp = new Date(fixedNow).toISOString();
  const expected = 'sha256=' + createHmac('sha256', 'synthetic-router-secret').update(['thingtime-scheduled-job-v1', 'GET', origin, dueWorkPath, timestamp].join('\n')).digest('hex');
  assert.equal(call.init.headers['X-Thingtime-CI-Signature'], expected);
  assert.equal(scheduledJobSignature('synthetic-router-secret', origin, dueWorkPath, timestamp), expected);
  assert.deepEqual(Object.keys(call.init.headers).sort(), ['Accept', 'X-Thingtime-CI-Signature', 'X-Thingtime-Schedule-Time']);
  assert.equal(await runProductionDueWork(origin, { fetcher, secret: '' }), 'due-work-unsigned');
  assert.equal(await runProductionDueWork(origin, { fetcher: async () => Response.json(manifest), secret: 's' }), 'due-work-capability-unavailable');
  assert.equal(await runProductionDueWork(origin, { fetcher: async (input) => new URL(input).pathname === dueWorkPath ? new Response('private', { status: 401 }) : Response.json(dueWorkManifest), secret: 's' }), 'due-work-http-401');
  assert.equal(await runProductionDueWork(origin, { fetcher: async (input) => { if (new URL(input).pathname === dueWorkPath) throw new Error('private'); return Response.json(dueWorkManifest); }, secret: 's' }), 'due-work-request-unavailable');
});
test('the monitor treats recovering as temporary: runs due work, drains, then pending until it stalls', async () => {
  const environment = { GITHUB_REPOSITORY: 'lopugit/thingtime', GH_TOKEN: 'synthetic-gh', VERCEL_API_TOKEN: 'synthetic-vc', VERCEL_PROJECT_ID: 'prj_test', VERCEL_TEAM_ID: 'team_test', VERCEL_TEAM_SLUG: 'authorized-team', VERCEL_CLI_PATH: '/verified/vercel', GITHUB_STEP_SUMMARY: '', THINGTIME_CI_ROUTER_SECRET: 'synthetic-router-secret' };
  const previous = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  Object.assign(process.env, environment);
  const statuses = [];
  let clock = Date.parse('2026-12-13T00:00:00.000Z'), recoveringReads = 0, dueWorkRuns = 0, drainsOnDueWork = false, logReads = 0;
  const recovering = { ...health, ok: false, state: 'degraded', storageAccounting: { state: 'recovering', expectedVersion: 2, pending: true } };
  const fetcher = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname === '/v4/aliases/thingtime.com') return Response.json({ deploymentId: 'dpl_test' });
    if (url.pathname === '/v13/deployments/dpl_test') return Response.json({ id: 'dpl_test', projectId: 'prj_test', target: 'production', meta: { githubCommitRef: 'main', githubCommitSha: 'c'.repeat(40) } });
    if (url.pathname === '/.well-known/thingtime-capabilities.json') return Response.json(dueWorkManifest);
    if (url.pathname === '/api/v1/health/nitro') { if (recoveringReads > 0) { recoveringReads--; return Response.json(recovering); } return Response.json(health); }
    if (url.pathname === dueWorkPath) { dueWorkRuns++; if (drainsOnDueWork) recoveringReads = 0; return Response.json({ ok: true }); }
    if (url.pathname.endsWith('/status')) return Response.json({ statuses: [...statuses].reverse() });
    if (url.pathname.includes('/statuses/') && init.method === 'POST') { statuses.push({ ...JSON.parse(init.body), created_at: new Date(clock).toISOString() }); return Response.json({}); }
    throw new Error('Unexpected fixture path');
  };
  const runtimeLogs = async () => { logReads++; };
  const wait = async (ms) => { clock += ms; };
  const now = () => clock;
  try {
    // Production drains once its due work runs: success, never a failure.
    recoveringReads = 1_000; drainsOnDueWork = true;
    await monitor({ fetcher, runtimeLogs, wait, now });
    assert.equal(dueWorkRuns, 1);
    assert.deepEqual(statuses.map(({ state, description }) => [state, description]), [['success', 'Storage readiness + runtime logs: storage-recovered']]);
    assert.equal(logReads, 1);
    // Still recovering after the bounded drain: pending, the run does not fail, no runtime-log claim.
    recoveringReads = 1_000; drainsOnDueWork = false;
    const started = clock;
    await monitor({ fetcher, runtimeLogs, wait, now });
    assert.ok(clock - started >= RECOVERY_DRAIN_MS);
    assert.deepEqual([statuses.at(-1).state, statuses.at(-1).description], ['pending', 'Storage readiness + runtime logs: storage-recovering']);
    assert.equal(logReads, 1);
    const pendingSince = statuses.at(-1).created_at;
    // Unchanged pending observations are not re-posted, so the first one dates the recovery.
    recoveringReads = 1_000;
    await monitor({ fetcher, runtimeLogs, wait, now });
    assert.equal(statuses.length, 2); assert.equal(statuses.at(-1).created_at, pendingSince);
    // Pending past the stall window fails.
    clock = Date.parse(pendingSince) + RECOVERY_STALL_MS;
    recoveringReads = 1_000;
    await assert.rejects(monitor({ fetcher, runtimeLogs, wait, now }), { message: 'Storage release gate: storage-recovery-stalled' });
    assert.deepEqual([statuses.at(-1).state, statuses.at(-1).description], ['failure', 'Storage readiness + runtime logs: storage-recovery-stalled']);
    // Ready again clears it.
    recoveringReads = 0;
    await monitor({ fetcher, runtimeLogs, wait, now });
    assert.equal(statuses.at(-1).state, 'success');
    // An older production without due work still gets the bounded drain and pending, never an immediate failure.
    recoveringReads = 1_000; dueWorkRuns = 0;
    await monitor({ fetcher: async (input, init) => new URL(input).pathname === '/.well-known/thingtime-capabilities.json' ? Response.json(manifest) : fetcher(input, init), runtimeLogs, wait, now });
    assert.equal(dueWorkRuns, 0); assert.equal(statuses.at(-1).state, 'pending');
  } finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
});
