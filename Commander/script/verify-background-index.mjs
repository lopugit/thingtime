#!/usr/bin/env node
// Real bundled-daemon acceptance with an isolated synthetic profile. The UI
// session credential stays in memory; no readiness output is persisted.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { promisify } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = process.argv[2];
assert(app, 'Usage: node script/verify-background-index.mjs <isolated development .app>');
const resources = path.join(path.resolve(app), 'Contents/Resources');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'commander-background-acceptance-'));
const fixtures = path.join(temporary, 'fixtures');
const data = path.join(temporary, 'data');
const macos = process.platform === 'darwin';
// A disposable disk image mounted part-way through: its root is configured
// but absent until then, exactly like an unplugged drive.
const volumeName = `CommanderAcceptance${process.pid}`;
const volume = path.join('/Volumes', volumeName);
await fs.mkdir(fixtures);
await fs.mkdir(data);
const { DEFAULT_SETTINGS } = await import(pathToFileURL(path.join(root, 'packages/protocol/dist/index.js')));
const settings = structuredClone(DEFAULT_SETTINGS);
settings.indexing.roots = macos ? [fixtures, volume] : [fixtures];
settings.indexing.customIgnores = [];
settings.searchCache.enabled = false;
await fs.writeFile(path.join(data, 'state.json'), JSON.stringify({ version: 1, settings, accounts: [], extensions: [], extensionPreferences: [], recentSearches: [], searchPreferences: [] }), {mode: 0o600});
await fs.writeFile(path.join(fixtures, 'acceptance-baseline.txt'), 'synthetic fixture\n');
const latencies = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = promisify(execFile);
let child;
let api;
let mounted = false;
async function until(check, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  do {
    if (await check()) return;
    await wait(200);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${label}`);
}
async function launch() {
  child = spawn(path.join(resources, 'node/bin/node'), [path.join(resources, 'commander-daemon.mjs'), '--ui', path.join(resources, 'ui'), '--port', '0', '--parent-pid', String(process.pid), '--rust-core', path.join(resources, 'commander-core'), '--filesystem-indexer', path.join(resources, 'commander-indexer')], {
    env: {...process.env, COMMANDER_DATA_DIR: data, COMMANDER_CACHE_DIR: path.join(temporary, 'cache'), COMMANDER_APPLICATION_ROOTS: JSON.stringify([fixtures])},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.resume();
  const lines = createInterface({input: child.stdout});
  const ready = await Promise.race([
    once(lines, 'line').then(([line]) => JSON.parse(line)),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Daemon readiness timeout')), 30_000).unref()),
    once(child, 'exit').then(() => { throw new Error('Daemon exited before readiness'); }),
  ]);
  assert.equal(ready.type, 'ready');
  lines.close();
  api = async (route, body, method = body ? 'POST' : 'GET') => {
    const start = performance.now();
    const response = await fetch(new URL(route, ready.url), {method, headers: {'x-commander-session': ready.sessionToken, 'content-type': 'application/json'}, ...(body ? {body: JSON.stringify(body)} : {}), signal: AbortSignal.timeout(5000)});
    assert(response.ok, `${route}: ${response.status}`);
    const result = await response.json();
    if (route.startsWith('/api/search')) latencies.push(performance.now() - start);
    return result;
  };
  return ready;
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([once(child, 'exit'), wait(5000)]);
  if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await once(child, 'exit'); }
}
const hits = async query => (await api(`/api/search?q=${encodeURIComponent(query)}`)).hits;
const titles = async query => (await hits(query)).map(hit => (hit.item ?? hit).title);
const searchable = async name => (await titles(name.replace(/\.[^.]+$/, ''))).includes(name);
// When files and folders were last fully scanned, as the index records it.
const fullScanStamp = status => JSON.stringify(status.kinds.filter(kind => kind.kind !== 'application').map(kind => [kind.kind, kind.lastIndexedAtMs]));
try {
  const ready = await launch();
  const manifest = await (await fetch(new URL('/.well-known/commander-capabilities.json', ready.url))).json();
  assert.equal(manifest.origin, ready.url);
  const [statusMajor, statusMinor] = manifest.features['commander.index-status'].version.split('.').map(Number);
  assert(statusMajor === 1 && statusMinor >= 1, 'requires commander.index-status >=1.1.0 <2.0.0');
  await until(async () => (await titles('acceptance-baseline')).includes('acceptance-baseline.txt'), 'initial fixture index');
  await until(async () => !(await api('/api/index/status')).running.length, 'initial idle');
  const baseline = await api('/api/index/status');
  for (const [kind, suffix] of [['file', '.txt'], ['directory', ''], ['application', '.app']]) {
    const original = `acceptance-live-${kind}${suffix}`;
    const renamed = `acceptance-renamed-${kind}${suffix}`;
    const originalPath = path.join(fixtures, original);
    const renamedPath = path.join(fixtures, renamed);
    const started = performance.now();
    if (kind === 'file') await fs.writeFile(originalPath, 'synthetic fixture\n');
    else {
      await fs.mkdir(originalPath);
      if (kind === 'application') {
        await fs.mkdir(path.join(originalPath, 'Contents'));
        await fs.writeFile(path.join(originalPath, 'Contents/Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.thingtime.commander.acceptance</string><key>CFBundleName</key><string>acceptance-live-application</string></dict></plist>');
      }
    }
    await until(async () => (await titles(`acceptance-live-${kind}`)).some(title => title.includes(`acceptance-live-${kind}`)), `automatic ${kind} addition`);
    console.log(`${kind} addition visible after ${Math.round(performance.now() - started)}ms`);
    await fs.rename(originalPath, renamedPath);
    await until(async () => {
      const current = await titles(`acceptance-renamed-${kind}`);
      const previous = await titles(`acceptance-live-${kind}`);
      return current.some(title => title.includes(`acceptance-renamed-${kind}`)) && !previous.some(title => title.includes(`acceptance-live-${kind}`));
    }, `automatic ${kind} rename`);
    await fs.rm(renamedPath, {recursive: true});
    await until(async () => !(await titles(`acceptance-renamed-${kind}`)).some(title => title.includes(`acceptance-renamed-${kind}`)), `automatic ${kind} deletion`);
    console.log(`${kind} rename and deletion verified during repeated live searches`);
  }
  await until(async () => !(await api('/api/index/status')).running.length, 'final idle');
  const final = await api('/api/index/status');
  assert.equal(final.totalRecords, baseline.totalRecords, 'removed fixtures leave original database count');
  assert.equal(final.searchableRecords, baseline.searchableRecords, 'searchable total returns to baseline');
  assert(final.lastIndexedAtMs > 0, 'current full index timestamp available');

  // Timeouts and schedules change how the index is kept, not what it holds:
  // saving them must neither hide results nor start a rebuild.
  const kept = structuredClone(settings);
  kept.indexing.customTimeoutMs = 300_000;
  kept.indexing.refreshIntervalMinutes = 0;
  kept.indexing.liveUpdates = {...kept.indexing.liveUpdates, timeoutMs: 20_000};
  await api('/api/settings', kept, 'PUT');
  assert(await searchable('acceptance-baseline.txt'), 'results stay searchable after a timeout/schedule change');
  const afterSettings = await api('/api/index/status');
  assert.equal(afterSettings.running.length, 0, 'a timeout/schedule change starts no scan');
  assert.equal(afterSettings.fullScanReason, undefined, 'a timeout/schedule change owes no full scan');
  console.log('timeout and schedule changes kept results without a rebuild');

  if (macos) {
    // The change journal: live updates without polling, catch-up on launch,
    // and a mounted drive indexed on its own.
    await until(async () => (await api('/api/index/status')).liveUpdates?.mode === 'journal', 'macOS change journal active');
    const checkpoint = path.join(data, 'filesystem-events.json');
    await until(async () => {
      try {
        const saved = JSON.parse(await fs.readFile(checkpoint, 'utf8'));
        return saved.reconciled === true && Number.isSafeInteger(saved.eventId);
      } catch { return false; }
    }, 'journal checkpoint saved');
    const fullScanAt = fullScanStamp(await api('/api/index/status'));
    await stop();
    const savedEventId = JSON.parse(await fs.readFile(checkpoint, 'utf8')).eventId;
    await fs.writeFile(path.join(fixtures, 'acceptance-offline.txt'), 'written while Commander was closed\n');
    const relaunched = performance.now();
    await launch();
    await until(() => searchable('acceptance-offline.txt'), 'file written while closed is replayed', 30_000);
    console.log(`file written while closed searchable ${Math.round(performance.now() - relaunched)}ms after relaunch`);
    const caughtUp = await api('/api/index/status');
    assert.equal(caughtUp.fullScanReason, undefined, 'catching up owes no full scan');
    assert.equal(fullScanStamp(caughtUp), fullScanAt, 'catching up ran no full scan');
    await until(async () => JSON.parse(await fs.readFile(checkpoint, 'utf8')).eventId > savedEventId, 'checkpoint advances');

    const image = path.join(temporary, 'volume.dmg');
    const source = path.join(temporary, 'volume-source');
    await fs.mkdir(source);
    await fs.writeFile(path.join(source, 'acceptance-volume.txt'), 'on a mounted drive\n');
    await run('hdiutil', ['create', '-quiet', '-srcfolder', source, '-volname', volumeName, '-fs', 'APFS', '-format', 'UDRW', image]);
    const mountStarted = performance.now();
    await run('hdiutil', ['attach', '-quiet', '-nobrowse', '-noautoopen', image]);
    mounted = true;
    await until(() => searchable('acceptance-volume.txt'), 'file on a newly mounted drive', 30_000);
    console.log(`file on a newly mounted drive searchable ${Math.round(performance.now() - mountStarted)}ms after mounting`);
    const afterMount = await api('/api/index/status');
    assert.equal(afterMount.fullScanReason, undefined, 'mounting owes no full scan');
    assert.equal(fullScanStamp(afterMount), fullScanAt, 'mounting ran no full scan');
    await run('hdiutil', ['detach', '-quiet', volume]);
    mounted = false;
    await until(async () => !(await searchable('acceptance-volume.txt')), 'ejected drive leaves search', 30_000);
    console.log('ejected drive left search without a full scan');
    await fs.rm(path.join(fixtures, 'acceptance-offline.txt'));
    await until(async () => !(await searchable('acceptance-offline.txt')), 'offline fixture removal');
  }
  latencies.sort((a, b) => a - b);
  console.log(JSON.stringify({fixtureRows: baseline.totalRecords, searchableRecords: final.searchableRecords, lastIndexedAtMs: final.lastIndexedAtMs, searches: latencies.length, p95SearchMs: Math.round(latencies[Math.floor(latencies.length * 0.95)]), maximumSearchMs: Math.round(latencies.at(-1))}));
} catch (error) {
  // Daemon stderr is intentionally not printed: external dependencies may add
  // sensitive diagnostics. Keep the acceptance failure to known test labels.
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await stop();
  if (mounted) await run('hdiutil', ['detach', '-quiet', '-force', volume]).catch(() => undefined);
  await fs.rm(temporary, {recursive: true, force: true});
}
