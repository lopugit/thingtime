import assert from 'node:assert/strict';
import { nextFrameDeadline, pressPatch } from './frameTiming';
import test from 'node:test';
import { builderAppAdditionalMetadata, builderAppMetadata, builderAppEntryPointHref, builderAppEntryPointId, builderAppLaunchHref, resolveBuilderAppEntryPoint } from './builderAppNavigation';
import type { ThingsThing } from '../Things/thingsCore';
import { publicBoard, calendarDay, dailyMetric, embeddedApp, standings } from './appParticipation';
import { sharePathForThing } from '../Sharing/audienceCore';
const app = (metadata: unknown = { entryPointThingId: 'home-page' }): ThingsThing => ({ id: 'app-a', folderId: null, thingtime: ['folder', 'builder-thing'], crystal: { builderApp: true, metadata }, author: { id: 'owner', username: 'owner', displayName: null, avatarUrl: null }, visibility: 'private', acl: ['tt:user'], targetId: null, extended: null, tags: [], createdAt: '', updatedAt: '' } as ThingsThing);
const page = { id: 'home-page', thingtime: ['webpage'], crystal: {} } as ThingsThing;

test('app primary links resolve the saved entry point while ordinary folders and Things retain their navigation', () => {
  assert.equal(builderAppEntryPointId(app({ entryPageId: 'legacy-page', entryUrl: 'https://ignored.invalid' })), 'legacy-page');
  assert.equal(builderAppEntryPointId(app({ entryPointThingId: 'canonical-page', entryPageId: 'legacy-page' })), 'canonical-page');
  assert.equal(builderAppLaunchHref(app()), '/builder?app=app-a');
  assert.equal(builderAppLaunchHref({ ...app(), folderId: 'parent' }), null);
  assert.equal(builderAppLaunchHref({ ...app(), crystal: {} }), null);
  assert.equal(builderAppLaunchHref(page), null);
  assert.equal(builderAppEntryPointHref(app(), page), '/p/home-page');
});

test('the app and target are independently authorized before navigation, without writes or Action execution', async () => {
  const reads: string[] = [];
  const href = await resolveBuilderAppEntryPoint('app-a', async id => { reads.push(id); return { ok: true, thing: id === 'app-a' ? app() : page }; });
  assert.equal(href, '/p/home-page');
  assert.deepEqual(reads, ['app-a', 'home-page']);
  reads.length = 0;
  await assert.rejects(resolveBuilderAppEntryPoint('app-a', async id => { reads.push(id); return { ok: false }; }), /app is unavailable/);
  assert.deepEqual(reads, ['app-a']);
  await assert.rejects(resolveBuilderAppEntryPoint('app-a', async id => id === 'app-a' ? { ok: true, thing: app() } : { ok: false, status: 403 }), /missing or unavailable/);
});

test('unset metadata browses contents; malformed, executable and folder-cycle declarations fail explicitly', async () => {
  for (const metadata of [{}, null, { entryPointThingId: '' }]) {
    assert.equal(await resolveBuilderAppEntryPoint('app-a', async () => ({ ok: true, thing: app(metadata) })), '/builder?folder=app-a&kind=all');
  }
  for (const value of [false, 7, {}, ['home-page'], 'https://evil.test', '//evil', '/p/home-page', 'javascript:run()', ' home-page']) {
    assert.throws(() => builderAppEntryPointId(app({ entryPointThingId: value })), /saved Thing ID/);
  }
  assert.throws(() => builderAppEntryPointHref(app(), app()), /rather than an app or folder/);
  assert.throws(() => builderAppEntryPointHref(app(), { ...app(), id: 'another-app' }), /rather than an app or folder/);
  assert.throws(() => builderAppEntryPointHref(app(), { ...page, thingtime: ['data'] }), /no live presentation/);
  assert.equal(builderAppEntryPointHref(app(), { ...page, id: 'action-a', thingtime: ['action'] }), '/actions/action-a');
});


test('the entry setting and additional metadata have one unambiguous owner', () => {
  const additional = builderAppAdditionalMetadata(app({ entryPointThingId: 'home', entryPageId: 'legacy', namespace: 'sample', entryUrl: '/ignored' }));
  assert.deepEqual(additional, { namespace: 'sample', entryUrl: '/ignored' });
  assert.deepEqual(builderAppMetadata(additional, 'new-page'), { namespace: 'sample', entryUrl: '/ignored', entryPointThingId: 'new-page' });
  assert.deepEqual(builderAppMetadata(additional, ''), additional);
  for (const key of ['entryPointThingId', 'entryPageId']) assert.throws(() => builderAppMetadata({ [key]: '' }, 'old-page'), /Entry point setting/);
});


test('app sharing launches only an opted-in embedded root, without resolving folder children', async () => {
  const root = app({ interactive: true });
  root.crystal.renderComponent = { render: { tag: 'div' } };
  assert.equal(sharePathForThing(root), '/thing/app-a');
  const reads: string[] = [];
  assert.equal(await resolveBuilderAppEntryPoint(root.id, async id => {
    reads.push(id); return { ok: true, thing: root };
  }), '/thing/app-a');
  assert.deepEqual(reads, ['app-a']);
  assert.equal(embeddedApp({ ...root, folderId: 'other' }), null);
  assert.equal(embeddedApp({ ...root, crystal: { ...root.crystal, metadata: {} } }), null);
  root.crystal.renderComponent = { id: 'private' };
  assert.equal(embeddedApp(root), null);
});

test('daily results isolate private records and select each public author once by local calendar day', () => {
  const metric = { timeZone: 'Australia/Melbourne', max: 100, completed: 'done', value: 'amount' };
  assert.equal(dailyMetric({ ...metric, timeZone: 'unavailable' }), null);
  assert.equal(dailyMetric({ ...metric, max: Infinity }), null);
  const midnight = Date.parse('2026-12-20T13:00:00Z');
  assert.equal(calendarDay(metric.timeZone).format(midnight), '2026-12-21');
  const row = (id: string, value: number, offset: number, recordType = 'entry', metricApp = 'a') => ({
    author: { id, username: id }, createdAt: new Date(midnight + offset).toISOString(), thingtime: ['data'],
    crystal: { metricApp, value, recordType }, acl: [recordType === 'personal' ? 'tt:user' : 'tt:all']
  });
  const records = [row('me', 97, -1, 'personal'), row('other', 98, 1, 'personal'), row('other', 100, -1),
    row('me', 10, 3), row('me', 15, 4), row('other', 15, 2), row('bad', 101, 3),
    row('other', 99, 3, 'entry', 'b'), { ...row('private', 99, 0), acl: ['tt:user'] }];
  const board = standings(records, 'a', metric, 'me', midnight + 100);
  assert.equal(board.best, 97);
  assert.deepEqual(board.history.map(r => r.value), [97]);
  assert.deepEqual(standings([...records, row('me', 3, 10, 'personal')], 'a', metric, 'me', midnight + 100).history.map(r => r.value), [3, 97]);
  assert.deepEqual(standings(records, 'a', metric, undefined, midnight).history, []);
  assert.equal(dailyMetric({ ...metric, panelKey: 'nested.key' }), null);
  assert.deepEqual(board.rows.map(item => [item.id, item.value]), [['other', 15], ['me', 15]]);
  assert.equal(standings(records, 'a', metric, 'other', midnight + 100).best, 98);
  assert.equal(standings(records, 'a', metric, undefined, midnight + 86400000).rows.length, 0);
});

test('frame deadlines keep cadence and skip stale updates after stalls', () => {
  assert.equal(nextFrameDeadline(116, 110, 110), 220);
  assert.equal(nextFrameDeadline(650, 220, 110), 760);
});

test('press dispatch requires an opted-in local patch', () => {
  const patch = { op: 'patch', values: { turn: 1 } };
  const input = { ...patch, onPress: true };
  assert.deepEqual(pressPatch(JSON.stringify(input)), patch);
  for (const invalid of [patch, { ...input, scope: 'shared' }, { ...input, op: 'submit' }]) {
    assert.equal(pressPatch(JSON.stringify(invalid)), null);
  }
  assert.equal(pressPatch('{'), null);
});

test('public boards show ten distinct players, navigate through empty days and never expose personal locations', () => {
  const metric = { value: 'points', completed: 'done', timeZone: 'Australia/Melbourne', max: 100 };
  const entry = (id: number, value: number, createdAt: string, publicLocation?: string, recordType = 'entry') => ({
    createdAt, author: { id: String(id), username: String(id) }, thingtime: ['data'],
    acl: ['tt:all'], crystal: { recordType, metricApp: 'a', value, publicLocation }
  });
  const now = '2026-10-04T13:00:00Z';
  const results = standings([...Array.from({ length: 12 }, (_, i) => entry(i, i, now)),
    entry(3, 77, now, 'Perth'), entry(3, 95, now, 'Private', 'personal'),
    entry(7, 98, '2026-10-03T13:59:59Z')], 'a', metric, '3', Date.parse(now));
  const board = (date?: string) => publicBoard(results, date, '2026-10-03');
  assert.deepEqual(board().publicResults.map(r => r.value), [77,11,10,9,8,7,6,5,4,2]);
  assert.equal(board().publicResults[0].location, 'Perth');
  assert.equal(board().publicResults[1].location, 'Unknown');
  assert.equal(board().nextDay, '');
  const yesterday = board(board().previousDay);
  assert.deepEqual(yesterday.publicResults, []);
  assert.equal(yesterday.nextDay, '2026-10-05');
  assert.equal(yesterday.previousDay, '2026-10-03');
  assert.equal(board(yesterday.previousDay).publicResults[0].value, 98);
  assert.equal(board(yesterday.previousDay).previousDay, '');
});
