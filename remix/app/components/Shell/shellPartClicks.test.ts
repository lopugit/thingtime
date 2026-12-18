import assert from 'node:assert/strict';
import test from 'node:test';

import { PART_ACTION_SELECTOR, PART_INTERACTIVE_SELECTOR, PART_SLOT_SELECTOR, partClickControl as control } from './shellPartClicks';

// Fake elements stand in for the DOM: each knows what closest() finds above it.
const partClickControl = (target: Fake | null) => control(target as unknown as Element) as unknown as Fake | null;

type Fake = { name: string; up: Record<string, Fake | null>; inside: Fake[]; closest(selector: string): Fake | null; contains(other: Fake): boolean };
const fake = (name: string, up: Record<string, Fake | null> = {}, inside: Fake[] = []): Fake => ({
	name,
	up,
	inside,
	closest(selector) {
		return this.up[selector] ?? null;
	},
	contains(other) {
		return this.inside.includes(other);
	}
});

test('a plain click inside a native part reaches the Builder control around its slot', () => {
	const row = fake('row');
	const slot = fake('slot', { [PART_ACTION_SELECTOR]: row });
	const text = fake('text', { [PART_SLOT_SELECTOR]: slot });
	assert.equal(partClickControl(text)?.name, 'row');
});

test('a link or control inside the part keeps its own click', () => {
	const row = fake('row');
	const link = fake('link');
	const slot = fake('slot', { [PART_ACTION_SELECTOR]: row }, [link]);
	const text = fake('text', { [PART_SLOT_SELECTOR]: slot, [PART_INTERACTIVE_SELECTOR]: link });
	assert.equal(partClickControl(text), null);
});

test('a part whose slot is in no control, or a click outside any part, does nothing', () => {
	const slot = fake('slot');
	assert.equal(partClickControl(fake('text', { [PART_SLOT_SELECTOR]: slot })), null);
	assert.equal(partClickControl(fake('menu')), null);
	assert.equal(partClickControl(null), null);
	// The row itself around the slot is not the part's own control.
	const row = fake('row');
	const inRow = fake('slot', { [PART_ACTION_SELECTOR]: row });
	assert.equal(partClickControl(fake('text', { [PART_SLOT_SELECTOR]: inRow, [PART_INTERACTIVE_SELECTOR]: row })), row);
});
