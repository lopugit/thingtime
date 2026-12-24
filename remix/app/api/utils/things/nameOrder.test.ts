import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answersFirst, nameOrderStages, type NamedKind, type NameHolder } from './nameOrder.ts';

const first = (kind: NamedKind, ...holders: NameHolder[]) => {
	const best = [...holders].sort(answersFirst(kind))[0];
	assert.equal([...holders].reverse().sort(answersFirst(kind))[0], best, 'the order of the list does not matter');
	return best.shareId ?? best.id;
};
const at = (day: number) => new Date(Date.UTC(2026, 0, day));

test('a Thing that a limited credential made gives way to any other holder', () => {
	const own = { shareId: 'own', createdAt: at(1), crystal: { version: 1 }, appId: null };
	for (const mark of [{ limitedCreator: 'token' }, { appId: 'app' }, { givesWay: true }]) for (const kind of ['action', 'component', 'schema', 'webpage', 'folder', 'data'] as const)
		assert.equal(first(kind, own, { shareId: 'a', createdAt: at(kind === 'folder' ? 0 : 2), crystal: { version: 9 }, ...mark }), 'own', kind);
});

test('then the version, the newest one and the smallest id', () => {
	const older = { shareId: 'older', createdAt: at(1), crystal: { version: 2 } }, newer = { shareId: 'newer', createdAt: at(2), crystal: { version: 1 } };
	for (const kind of ['action', 'component', 'schema'] as const) assert.equal(first(kind, older, newer), 'older', kind);
	assert.equal(first('webpage', older, newer), 'newer', 'a page: the version does not count');
	assert.equal(first('folder', older, newer), 'older', 'the first folder stays the app');
	assert.equal(first('action', { ...older, crystal: {} }, { ...newer, crystal: {} }), 'newer');
	assert.equal(first('action', { id: 'b', createdAt: at(1).toISOString() }, { id: 'a', createdAt: at(1).toISOString() }), 'a');
});

test('the stored order names the same fields, and never the last update', () => {
	const keys = (kind: NamedKind) => Object.entries(nameOrderStages(kind).find((stage) => stage.$sort)!.$sort);
	assert.deepEqual(keys('action'), [['_givesWay', 1], ['crystal.version', -1], ['createdAt', -1], ['shareId', 1]]);
	assert.deepEqual(keys('webpage'), [['_givesWay', 1], ['createdAt', -1], ['shareId', 1]]);
	assert.deepEqual(keys('folder'), [['_givesWay', 1], ['createdAt', 1], ['shareId', 1]]);
});
