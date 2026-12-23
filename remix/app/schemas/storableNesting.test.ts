import assert from 'node:assert/strict';
import test from 'node:test';

import { MAX_STORABLE_NESTING, validateThingtimeCrystal } from './registry.ts';
import { storableNestingError } from './storableLimits.ts';

// Synthetic crystals that nest exactly `levels` deep; the crystal is level 1.
const data = (levels: number) => {
	let tree: unknown = { leaf: 'x' };
	for (let depth = 2; depth < levels; depth++) tree = { child: tree };
	return { title: 'Synthetic', tree };
};
// A container and its children list add two levels, so an odd total ends in a
// text block and an even one in that block's css record.
const webpage = (levels: number) => {
	let blocks: unknown[] = [{ id: 'leaf', type: 'text', text: 'Synthetic', ...(levels % 2 ? {} : { css: { color: 'red' } }) }];
	for (let depth = 5; depth <= levels; depth += 2) blocks = [{ id: `c${depth}`, type: 'container', direction: 'column', children: blocks }];
	return { name: 'Synthetic', version: 1, blocks };
};
const component = (levels: number) => {
	let render: unknown = { tag: 'div', children: ['Synthetic'], ...(levels % 2 ? {} : { props: { style: { color: 'red' } } }) };
	for (let depth = 5; depth <= levels; depth += 2) render = { tag: 'div', children: [render] };
	return { name: 'Synthetic', render };
};
const depthOf = (value: unknown): number =>
	value && typeof value === 'object' ? 1 + Math.max(0, ...Object.values(value).map(depthOf)) : 0;

for (const [kind, build] of Object.entries({ data, webpage, component })) {
	test(`a ${kind} crystal saves at MongoDB's nesting bound and is refused one level past it`, () => {
		const deepest = build(MAX_STORABLE_NESTING);
		assert.equal(depthOf(deepest), MAX_STORABLE_NESTING);
		const stored = validateThingtimeCrystal([kind], deepest);
		assert.ok(stored.ok, JSON.stringify(stored).slice(0, 200));
		assert.equal(depthOf(stored.crystal), MAX_STORABLE_NESTING);

		const tooDeep = build(MAX_STORABLE_NESTING + 1);
		assert.equal(depthOf(tooDeep), MAX_STORABLE_NESTING + 1);
		const refused = validateThingtimeCrystal([kind], tooDeep);
		assert.ok(refused.ok === false);
		assert.equal(refused.status, 400);
		assert.match(refused.error, new RegExp(`^MongoDB can store at most ${MAX_STORABLE_NESTING} nested levels per crystal`));
		// data keeps its own earlier message, which names the path only.
		if (kind !== 'data') assert.match(refused.error, new RegExp(`; this one has ${MAX_STORABLE_NESTING + 1} \\(`));
	});
}

test('the refusal names the deepest level and shortens the path to the first value that is too deep', () => {
	assert.equal(
		storableNestingError(webpage(MAX_STORABLE_NESTING + 40)),
		`MongoDB can store at most ${MAX_STORABLE_NESTING} nested levels per crystal; this one has ${MAX_STORABLE_NESTING + 40} (blocks[0].children[0].children[0]…)`
	);
	// Two deep branches: the first in document order is named, the deeper one is counted.
	const error = storableNestingError({ first: data(MAX_STORABLE_NESTING), second: data(MAX_STORABLE_NESTING + 5) });
	assert.match(error!, new RegExp(`has ${MAX_STORABLE_NESTING + 6} \\(first\\.tree\\.`));
	assert.equal(storableNestingError({ text: 'x', none: null, list: [] }), null);
});

test('nesting far past the bound is counted without exhausting the call stack', () => {
	assert.match(storableNestingError(webpage(200_001))!, /this one has 200001 /);
});
