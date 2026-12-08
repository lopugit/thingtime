import assert from 'node:assert/strict';
import test from 'node:test';
import { createRowQueue } from './ProgressiveRows';

// The page-wide queue that mounts every row of every long list. The browser half
// (all rows on the page, find-in-page, typing while it fills) is
// scripts/test-large-pages-ui.mjs.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const list = (name: string, steps: number, log: string[], extra: Partial<{ near: boolean }> = {}) => {
	let left = steps;
	const entry = {
		near: !!extra.near,
		edge: () => null,
		stopped: false,
		stop: () => { entry.stopped = true; },
		grow: async () => { log.push(name); if (--left === 0) leave(); }
	};
	let leave = () => {};
	return { entry, attach: (queue: ReturnType<typeof createRowQueue>) => { leave = queue.add(entry); } };
};

test('the queue draws every step of every list, one at a time', async () => {
	const queue = createRowQueue(Infinity, () => false);
	const log: string[] = [];
	const a = list('a', 3, log), b = list('b', 2, log);
	a.attach(queue);
	b.attach(queue);
	for (let i = 0; i < 10; i++) await settle();
	assert.equal(log.filter((name) => name === 'a').length, 3);
	assert.equal(log.filter((name) => name === 'b').length, 2);
	assert.equal(queue.stopped, false);
});

test('a list near the screen goes first', async () => {
	const queue = createRowQueue(Infinity, () => false);
	const log: string[] = [];
	const far = list('far', 2, log), near = list('near', 2, log, { near: true });
	far.attach(queue);
	near.attach(queue);
	for (let i = 0; i < 8; i++) await settle();
	assert.deepEqual(log, ['near', 'near', 'far', 'far']);
});

test('runaway guard: background drawing stops after its time budget, never a count', async () => {
	const queue = createRowQueue(0, () => false);
	const log: string[] = [];
	const a = list('a', 1_000_000, log);
	a.attach(queue);
	await settle();
	assert.equal(queue.stopped, true);
	assert.equal(a.entry.stopped, true, 'the list draws near the screen instead');
	const late = list('late', 5, log);
	late.attach(queue);
	assert.equal(late.entry.stopped, true, 'lists added later start near-screen');
	assert.deepEqual(log, []);
});

test('runaway guard: a tab that is nearly out of memory stops the queue', async () => {
	let low = false;
	const queue = createRowQueue(Infinity, () => low);
	const log: string[] = [];
	const a = list('a', 1_000_000, log);
	a.attach(queue);
	for (let i = 0; i < 3; i++) await settle();
	assert.ok(log.length >= 1);
	low = true;
	await settle();
	await settle();
	assert.equal(queue.stopped, true);
	assert.equal(a.entry.stopped, true);
});
