import test from 'node:test';
import assert from 'node:assert/strict';
import { appendCollectionPage, collectionOffsetPage, collectionSource, collectionTarget, indexCollectionRows } from './collectionSource';

const source = collectionSource({ action: 'read-page' })!;
test('empty pages retain their cursor and older rows append with stable-key deduplication', () => {
	const first = appendCollectionPage(source, { items: [{ id: 'a', text: 'old' }], nextCursor: 'one' });
	const empty = appendCollectionPage(source, { items: [], nextCursor: 'two' }, first);
	const final = appendCollectionPage(source, { items: [{ id: 'b' }, { id: 'a', text: 'new' }] }, empty);
	assert.deepEqual(final.items, [{ id: 'a', text: 'new' }, { id: 'b' }]);
	assert.equal(final.cursor, null);
	assert.equal(first.items[0].text, 'old');
	assert.equal(final.pages, 3);
});
test('repeated or cyclical cursors and malformed pages fail without destroying prior rows', () => {
	const first = appendCollectionPage(source, { items: [{ id: 'a' }], nextCursor: 'one' });
	const second = appendCollectionPage(source, { items: [], nextCursor: 'two' }, first);
	for (const result of [{ items: [], nextCursor: 'one' }, { items: [], nextCursor: {} }, { items: [{}] }, { items: [null] }, {}])
		assert.throws(() => appendCollectionPage(source, result, second));
	assert.deepEqual(second.items, [{ id: 'a' }]);
	assert.equal(second.cursor, 'two');
	assert.throws(() => appendCollectionPage(collectionSource({ action: 'read', inputs: { cursor: 'initial' } })!, { items: [], nextCursor: 'initial' }));
});
test('nested mappings and exact totals remain data-only without arbitrary collection caps', () => {
 const custom = collectionSource({ action: 'read', itemsPath: 'data.rows', cursorPath: 'data.next', itemKey: 'record.key', cursorInput: 'after', totalPath: 'data.total' })!;
 const first = appendCollectionPage(custom, { data: { rows: [{ record: { key: 0 } }], next: 'next', total: 10001 } });
 assert.equal(first.total, 10001);
 assert.equal(appendCollectionPage(custom, { data: { rows: [], total: 10001 } }, first).total, 10001);
 assert.throws(() => appendCollectionPage(custom, { data: { rows: [], total: -1 } }), /total/);
 assert.equal(appendCollectionPage(source, { items: Array.from({ length: 10001 }, (_, id) => ({ id })) }).items.length, 10001);
});
test('source config rejects unsafe paths, non-scalar inputs and unresolved Actions', () => {
	assert.equal(collectionSource(undefined), null);
	for (const value of [{ action: '{item.action}' }, { action: 'x', inputs: { nested: {} } }, { action: 'x', cursorInput: 'a.b' }, { action: 'x', itemsPath: '__proto__.x' }, { action: 'x', inputs: { n: Infinity } }])
		assert.throws(() => collectionSource(value));
});

test('offset pages must confirm their requested offset and size', () => {
 const spec = collectionSource({ action: 'read', offsetInput: 'offset', limitInput: 'limit' })!;
 assert.equal(collectionOffsetPage(spec, { offset: 20, items: [{ id: 20 }] }, 20, 10).items.length, 1);
 assert.throws(() => collectionOffsetPage(spec, { offset: 0, items: [] }, 20, 10), /confirm/);
 assert.throws(() => collectionOffsetPage(spec, { offset: 20, items: [{ id: 1 }, { id: 2 }] }, 20, 1), /page size/);
});

test('keyed projection preserves all exact rows and ignores unsafe keys', () => {
	const rows = [{ target: { id: 'a' }, label: 'first' }, { target: { id: 'b' }, label: 'other' },
		{ target: { id: 'a' }, label: 'second' }, { target: { id: 'constructor' } }, { target: {} }];
	const index = indexCollectionRows(rows, 'target.id');
	assert.deepEqual(Object.keys(index), ['a', 'b']);
	assert.deepEqual(index.a, [rows[0], rows[2]]);
	assert.deepEqual(index.b, [rows[1]]);
	assert.equal(index.constructor, undefined);
});

test('a collection source keeps retainOnInputChange, and only listed non-ID inputs leave its target', () => {
	const read = (inputs: Record<string, unknown>, retainOnInputChange: unknown = ['sort']) =>
		collectionSource({ action: 'read', inputs, ...(retainOnInputChange === undefined ? {} : { retainOnInputChange }) })!;
	const target = (inputs: Record<string, unknown>, retain?: unknown) => JSON.stringify(collectionTarget(read(inputs, retain)));
	assert.deepEqual(read({ sort: 'new', group: 'a' }).retainOnInputChange, ['sort']);
	assert.equal(target({ sort: 'new', group: 'a' }), target({ sort: 'old', group: 'a' }));
	assert.equal(target({ sort: 'new', group: 'a' }), target({ group: 'a' }), 'a listed input that appears later is still view-only');
	assert.notEqual(target({ sort: 'new', group: 'a' }), target({ sort: 'new', group: 'b' }));
	assert.notEqual(target({ taskId: 'a' }, ['taskId']), target({ taskId: 'b' }, ['taskId']), 'an ID input always names another target');
	for (const none of [null, 'sort', [], [1], ['taskId']]) assert.equal('retainOnInputChange' in read({ sort: 'new' }, none), false);
	assert.equal('retainOnInputChange' in collectionSource({ action: 'read' })!, false);
	assert.deepEqual(read({ sort: 'new', group: 'a' }).inputs, { sort: 'new', group: 'a' }, 'the read itself still sends every input');
});
