import assert from 'node:assert/strict';
import test from 'node:test';

import { readDrawn } from './drawn';

const at = '2026-12-20T00:00:00.000Z', later = '2026-12-21T00:00:00.000Z';
const page = (updatedAt?: string, extra: object = {}): any => async () => ({ status: 'ready', data: { page: { id: 'root', ...(updatedAt ? { updatedAt } : {}) }, source: 'user', drawn: { root: 'statement' }, ...extra } });
const noPage: any = async () => ({ status: 'missing' });
const things = (updatedAt?: string): any => ({ v1: { things: { get: async ({ id }: { id: string }) => ({ thing: { id, ...(updatedAt ? { updatedAt } : {}) }, drawn: { documents: { [id]: 'statement' } } }) } } });

test('statements belong to the version on screen, for a page and for one Component', async () => {
	for (const [api, load] of [[things(), page(at)], [things(at), noPage]] as const) {
		assert.deepEqual(await readDrawn(api, 'root', {}, { updatedAt: at }, load), { root: 'statement' });
		assert.equal(await readDrawn(api, 'root', {}, { updatedAt: later }, load), null);
		assert.equal(await readDrawn(api, 'root', {}, {}, load), null, 'an unknown version counts as changed');
	}
	for (const [api, load] of [[things(), page()], [things(), noPage]] as const) assert.equal(await readDrawn(api, 'root', {}, { updatedAt: at }, load), null, 'and so does a read without one');
	// The version of a page says nothing about the parts that it draws.
	assert.equal(await readDrawn(things(at), 'root', {}, { updatedAt: at }, page(at, { drawn: { root: 'statement', part: 'statement' } })), null);
});

test("Thingtime's own pages are drawn from code and hold for a system page alone", async () => {
	const parts = { drawn: { root: 'statement', part: 'statement' } };
	assert.deepEqual(await readDrawn(things(), 'root', {}, { code: true }, page(at, { ...parts, source: 'system' })), parts.drawn);
	assert.equal(await readDrawn(things(at), 'root', {}, { code: true }, page(at, parts)), null);
	assert.equal(await readDrawn(things(at), 'root', {}, { code: true }, noPage), null);
});

test('a check after a refusal reads what is saved now, with the parts that are known', async () => {
	assert.deepEqual(await readDrawn(things(at), 'root', { part: null }, undefined, page(later)), { root: 'statement', part: 'statement' });
});
