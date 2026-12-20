import assert from 'node:assert/strict';
import test from 'node:test';
import { filterHistoryCards, historyCard, historyPositions, readHistoryFilters, writeHistoryFilters } from './browserModel.ts';
import type { LocalTimelineRow } from './localStore.ts';
import { isTimelineSourceEvent, mergeHistoryCards, timelineSourceCard, type TimelineSourceEntry } from './sources.ts';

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
const source = { id: 'mac-files', label: 'Files on this Mac' };
const entry = (id: string, occurredAt: string, operation: TimelineSourceEntry['operation'] = 'create'): TimelineSourceEntry => ({
	id,
	occurredAt,
	operation,
	label: 'Added on this Mac',
	title: `${id}.txt`,
	kind: 'file',
	fields: [{ name: 'Folder', value: '/Users/me' }]
});

const account = [accountRow('c', '2026-12-20T10:03:00.000Z', null), accountRow('a', '2026-12-20T10:01:00.000Z', 1)].map((row) => historyCard(row));
const files = [entry('y', '2026-12-20T10:02:00.000Z', 'delete'), entry('x', '2026-12-20T10:00:00.000Z')].map((item) => timelineSourceCard(source, item));

test('source cards are read-only, in memory and labelled with their source', () => {
	const [card] = files;
	assert.ok(isTimelineSourceEvent(card.row.event));
	assert.ok(!isTimelineSourceEvent(account[0].row.event));
	assert.equal(card.external, 'Files on this Mac');
	assert.equal(card.source, 'Files on this Mac');
	assert.equal(card.title, 'y.txt');
	assert.equal(card.removed, true);
	assert.deepEqual(card.kinds, ['file']);
	assert.equal(account[0].external, undefined);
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

test('the This device source filter and toggle select only source cards', () => {
	const merged = mergeHistoryCards(account, files);
	const filters = readHistoryFilters(new URLSearchParams(''));
	assert.equal(filters.device, true);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, source: 'device' }).map((card) => card.title), ['y.txt', 'x.txt']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, source: 'system' }).map((card) => card.title), ['c', 'a']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, sync: 'pending' }).map((card) => card.title), ['c']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, kind: 'file', operation: 'delete' }).map((card) => card.title), ['y.txt']);
	assert.deepEqual(filterHistoryCards(merged, { ...filters, query: 'x.txt' }).map((card) => card.title), ['x.txt']);
	const hidden = writeHistoryFilters(new URLSearchParams(''), { ...filters, device: false });
	assert.equal(hidden.get('device'), 'off');
	assert.equal(readHistoryFilters(hidden).device, false);
	assert.equal(readHistoryFilters(new URLSearchParams('source=device')).source, 'device');
});
