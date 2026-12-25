import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderedRunRefusal } from './renderedRun';

const viewer = { id: 'person' }, day = 86_400_000, from = new Date('2027-02-01T00:00:00Z');
const at = (days: number, body: Parameters<typeof renderedRunRefusal>[1], starts: Date | null = from) => renderedRunRefusal(viewer, body, { now: from.getTime() + days * day, from: starts });

test('a run from drawn content names its page or what was drawn, from a set day', async () => {
	const rendered = { source: 'component' };
	assert.equal(await at(-1 / day, rendered), null, 'before that day');
	for (const days of [0, 400]) assert.deepEqual(await at(days, rendered), { ok: false, status: 409, error: 'Reload or update Thingtime, then try again.' });
	assert.equal(await at(400, rendered, null), null, 'no day is set');
	assert.equal(await at(400, {}), null, 'a run that starts from no drawing');
});
