import assert from 'node:assert/strict';
import test from 'node:test';
import { LOPU_REFERENCE_READ_CONCURRENCY, LOPU_THING_CONTEXT_MAX_CHARS, lopuReferenceContext, lopuReferenceIds, resolveLopuThingReferences } from './chatAttachments';

test('reference ids have no count ceiling but keep shape validation and dedupe', () => {
	const ids = Array.from({ length: 5000 }, (_, index) => `id-${index}`);
	assert.equal(lopuReferenceIds(ids).length, 5000);
	assert.deepEqual(lopuReferenceIds(['a', 'a', 'b']), ['a', 'b']);
	assert.deepEqual(lopuReferenceIds(undefined), []);
	for (const bad of ['a', [1], ['../x'], ['x'.repeat(129)], [null]]) assert.throws(() => lopuReferenceIds(bad), /valid ids/);
});

test('Thing reads stay bounded in flight and every Thing must be readable', async () => {
	let inFlight = 0, peak = 0;
	const getThing = async (_viewer: unknown, id: string) => {
		inFlight++; peak = Math.max(peak, inFlight);
		await new Promise(resolve => setTimeout(resolve, 1));
		inFlight--;
		return id === 'hidden' ? { ok: false } : { ok: true, thing: { id, crystal: { title: id } } };
	};
	const ids = Array.from({ length: 50 }, (_, index) => `t${index}`);
	const things = await resolveLopuThingReferences({ id: 'owner' }, ids, { getThing } as any);
	assert.deepEqual(things.map(thing => thing.id), ids);
	assert.ok(peak <= LOPU_REFERENCE_READ_CONCURRENCY);
	await assert.rejects(resolveLopuThingReferences({ id: 'owner' }, ['t1', 'hidden'], { getThing } as any), /unavailable/);
});

test('Thing context inlines whole entries, then names the rest for get_thing instead of cutting mid-entry', () => {
	const things = Array.from({ length: 40 }, (_, index) => ({ id: `thing-${index}`, crystal: { body: 'x'.repeat(2000) } }));
	const text = lopuReferenceContext(things);
	const inlined = text.split('\n').filter(line => line.startsWith('{"id"'));
	assert.ok(inlined.length > 0 && inlined.length < 40);
	for (const line of inlined) assert.doesNotThrow(() => JSON.parse(line), 'every inlined Thing is a complete entry');
	assert.ok(inlined.join('\n').length <= LOPU_THING_CONTEXT_MAX_CHARS);
	assert.match(text, new RegExp(`${40 - inlined.length} more attached Things are not inlined here`));
	assert.match(text, /read them with get_thing when needed: thing-\d+, thing-\d+/);
	assert.match(text, /thing-39/);
	assert.equal(lopuReferenceContext([]), '');
});
