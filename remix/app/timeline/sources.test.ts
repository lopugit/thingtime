import assert from 'node:assert/strict';
import test from 'node:test';
import { filterHistoryCards, historyCard, historyPositions, readHistoryFilters, writeHistoryFilters } from './browserModel.ts';
import type { LocalTimelineRow } from './localStore.ts';
import { parseTimelineEvent, type TimelineEvent } from './contract.ts';
import { deviceComparison, deviceEventCard, isDeviceEvent, isDeviceThingId, mergeDeviceCopies, mergeHistoryCards, type DeviceThing } from './sources.ts';

const accountRow = (id: string, occurredAt: string, position: number | null): LocalTimelineRow => ({
	scope: 'owner',
	status: position === null ? 'pending' : 'accepted',
	accessedAt: 0,
	bytes: 1,
	receipt: position === null ? null : { formatVersion: 1, eventId: id, ownerId: 'owner', position, acceptedAt: occurredAt },
	event: {
		formatVersion: 1,
		id,
		ownerId: 'owner',
		thingId: 'page',
		branchId: 'main',
		parentIds: [],
		operationId: id,
		actorId: 'owner',
		source: 'system',
		clientId: null,
		occurredAt,
		mode: 'revision',
		operation: 'update',
		label: `Edited ${id}`,
		before: null,
		after: { adapter: 'thing-content', version: 1, value: { crystal: { title: id } } },
		dependencies: []
	}
});
const STORE = 'device:0123456789abcdef01234567' as const;
const source = { label: 'Files on this Mac' };
const deviceEvent = (id: string, occurredAt: string, operation: 'create' | 'delete' = 'create'): TimelineEvent => {
	const state = { adapter: 'device-file', version: 1, value: { path: `/Users/me/${id}.txt`, kind: 'file', size: 2048, modifiedAt: null, indexedAt: occurredAt } };
	return {
		formatVersion: 1,
		id: `${STORE}:history:${id}`,
		ownerId: STORE,
		thingId: `${STORE}:${id.padEnd(32, '0')}`,
		branchId: 'main',
		parentIds: [],
		operationId: `${STORE}:history:${id}`,
		actorId: 'commander',
		source: 'system',
		clientId: null,
		occurredAt,
		mode: 'revision',
		operation,
		label: operation === 'delete' ? 'Removed on this Mac' : 'Added on this Mac',
		before: operation === 'delete' ? state : null,
		after: operation === 'delete' ? null : state,
		dependencies: [],
		store: STORE
	};
};
const thing = (event: TimelineEvent): DeviceThing => ({ id: event.thingId, type: 'file', parentId: null, store: STORE, name: `${event.id.split(':').pop()}.txt`, path: '' });
const account = [accountRow('c', '2026-12-20T10:03:00.000Z', null), accountRow('a', '2026-12-20T10:01:00.000Z', 1)].map((row) => historyCard(row));
const files = [deviceEvent('y', '2026-12-20T10:02:00.000Z', 'delete'), deviceEvent('x', '2026-12-20T10:00:00.000Z')].map((event) => deviceEventCard(source, event, thing(event)));

test('device events are real events about device Things, which the Timeline server refuses', () => {
	const [card] = files;
	assert.ok(isDeviceEvent(card.row.event));
	assert.ok(!isDeviceEvent(account[0].row.event));
	assert.ok(isDeviceThingId(card.row.event.thingId));
	assert.ok(!isDeviceThingId('page'));
	assert.equal(card.external, 'Files on this Mac');
	assert.equal(card.source, 'Files on this Mac');
	assert.equal(card.title, 'y.txt');
	assert.equal(card.removed, true);
	assert.deepEqual(card.kinds, ['file']);
	assert.deepEqual(files[1].fields, [{ name: 'Folder', value: '/Users/me' }, { name: 'Size', value: '2.0 KB' }]);
	assert.equal(account[0].external, undefined);
	// Valid apart from its store, so it can never be stored or synced by mistake.
	const event = files[1].row.event;
	const { store: _store, ...withoutStore } = event;
	assert.doesNotThrow(() => parseTimelineEvent(withoutStore));
	assert.throws(() => parseTimelineEvent(event), /Invalid Timeline fields/);
});

test('notes and names on a device Thing show on its card', () => {
	const event = deviceEvent('z', '2026-12-20T10:05:00.000Z');
	const card = deviceEventCard(source, event, thing(event), [{ id: 'n1', text: 'Draft two', createdAt: '2026-12-20T10:06:00.000Z' }], 'Second draft');
	assert.equal(card.name, 'Second draft');
	assert.deepEqual(card.notes.map((view) => [view.note.text, view.note.author, view.status]), [['Draft two', 'owner', 'accepted']]);
});

test('sources merge into the account list by time without reordering either list', () => {
	const merged = mergeHistoryCards(account, files);
	assert.deepEqual(merged.map((card) => card.title), ['c', 'y.txt', 'a', 'x.txt']);
	assert.equal(mergeHistoryCards(account, []), account);
	assert.equal(mergeHistoryCards([], files), files);
});

test('Cards, Line and Frames place source entries by time among receipt-ordered versions', () => {
	const placed = historyPositions(mergeHistoryCards(account, files), 200, false).map(({ card }) => card.title);
	assert.deepEqual(placed, ['x.txt', 'a', 'y.txt', 'c']);
});

test('the This device filter and each source switch', () => {
	const merged = mergeHistoryCards(account, files);
	const filters = readHistoryFilters(new URLSearchParams(''));
	assert.deepEqual(filters.hidden, []);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, source: 'device' }).map((card) => card.title), ['y.txt', 'x.txt']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, source: 'system' }).map((card) => card.title), ['c', 'a']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, sync: 'pending' }).map((card) => card.title), ['c']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, kind: 'file', operation: 'delete' }).map((card) => card.title), ['y.txt']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, query: 'x.txt' }).map((card) => card.title), ['x.txt']);
	const hidden = writeHistoryFilters(new URLSearchParams(''), { ...filters, hidden: ['commander-files', 'mail'] });
	assert.equal(hidden.get('hide'), 'commander-files,mail');
	assert.deepEqual(readHistoryFilters(hidden).hidden, ['commander-files', 'mail']);
	assert.deepEqual(readHistoryFilters(new URLSearchParams('hide=ok,Bad%20Id,../x')).hidden, ['ok']);
	assert.equal(writeHistoryFilters(new URLSearchParams('hide=a'), filters).has('hide'), false);
	assert.equal(readHistoryFilters(new URLSearchParams('source=device')).source, 'device');
});

test('two versions of one device Thing compare read-only, with sizes and times people can read', () => {
	const created = deviceEvent('z', '2026-12-20T10:00:00.000Z');
	const grown = { ...deviceEvent('z', '2026-12-20T10:05:00.000Z'), id: `${STORE}:history:z2`, operation: 'update' as const };
	grown.after = { adapter: 'device-file', version: 1, value: { path: '/Users/me/z.txt', kind: 'file', size: 3_500_000, modifiedAt: '2026-12-20T10:04:00.000Z', indexedAt: '2026-12-20T10:05:00.000Z' } };
	const { error, changes } = deviceComparison(created, grown);
	assert.equal(error, '');
	assert.deepEqual(
		changes.map((change) => change.path[0]),
		['Size', 'Modified', 'Indexed']
	);
	assert.deepEqual(changes[0].before, { exists: true, value: '2.0 KB' });
	assert.deepEqual(changes[0].after, { exists: true, value: '3.5 MB' });
	assert.deepEqual(changes[1].before, { exists: true, value: null });
	const removed = { ...deviceEvent('z', '2026-12-20T10:09:00.000Z', 'delete'), id: `${STORE}:history:z3` };
	assert.deepEqual(deviceComparison(grown, removed).changes, [{ path: ['State'], before: { exists: true, value: 'On this device' }, after: { exists: true, value: 'Removed' } }]);
	assert.equal(deviceComparison(created, deviceEvent('other', '2026-12-20T10:06:00.000Z')).error, 'Choose two versions of the same Thing.');
	assert.equal(deviceComparison(created, account[1].row.event).error, 'Choose two versions of the same Thing.');
});

test('a device change uploaded to the account shows once, with the account sync state', () => {
	const local = deviceEvent('x', '2026-12-20T10:00:00.000Z');
	// The uploaded copy keeps the id and loses the device store, as the Mac app sends it.
	const { store: _store, ...uploaded } = { ...local, ownerId: 'owner', actorId: 'owner', source: 'client' as const };
	const copy = historyCard({ scope: 'owner', status: 'accepted', accessedAt: 0, bytes: 1, receipt: { formatVersion: 1, eventId: local.id, ownerId: 'owner', position: 2, acceptedAt: local.occurredAt }, event: uploaded });
	// Without this device's source (another device, the web), the account copy reads like the file it is.
	assert.equal(copy.title, 'x.txt');
	assert.deepEqual(copy.kinds, ['file']);
	assert.deepEqual(copy.fields, [{ name: 'Folder', value: '/Users/me' }]);
	assert.equal(copy.source, 'From a device');

	const merged = mergeDeviceCopies([...account, copy], [deviceEventCard(source, local, thing(local))]);
	assert.deepEqual(merged.map((card) => card.row.event.id), ['c', 'a', local.id]);
	const shown = merged[2];
	assert.equal(shown.external, 'Files on this Mac', 'this device keeps its own card with the device controls');
	assert.equal(shown.synced, true);
	assert.equal(shown.row.status, 'accepted');
	const filters = readHistoryFilters(new URLSearchParams('sync=accepted'), '');
	assert.ok(filterHistoryCards(merged, filters).includes(shown), 'Synced to account includes it');
	assert.deepEqual(mergeDeviceCopies(account, []), account);
});
