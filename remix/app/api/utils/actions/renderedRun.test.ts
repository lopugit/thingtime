import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAMED_FROM, renderedRunRefusal } from './renderedRun';

const viewer = { id: 'person' }, day = 86_400_000, from = new Date('2027-02-01T00:00:00Z');
const at = (days: number, body: Parameters<typeof renderedRunRefusal>[1], starts: Date | null = from) => renderedRunRefusal(viewer, body, { now: from.getTime() + days * day, from: starts });

test('a run from drawn content names its page or what was drawn, from a set day', async () => {
	const rendered = { source: 'component' };
	assert.equal(await at(-1 / day, rendered), null, 'before that day');
	for (const days of [0, 400]) assert.deepEqual(await at(days, rendered), { ok: false, status: 409, error: 'Reload or update Thingtime, then try again.' });
	assert.equal(await at(400, rendered, null), null, 'no day is set');
	assert.equal(await at(400, {}), null, 'a run that starts from no drawing');
	const set = new Date('2027-01-05T00:00:00.000Z').getTime(), on = (now: number) => renderedRunRefusal(viewer, rendered, { now, from: NAMED_FROM });
	assert.equal(await on(set - 1), null, 'the last moment before 5 January 2027');
	assert.equal((await on(set))?.status, 409);
});
