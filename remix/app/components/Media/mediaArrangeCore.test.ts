import assert from 'node:assert/strict';
import test from 'node:test';
import { moveSelectedItems, moveSelectionWithinSections, reverseWithinSections, sameOrder } from './mediaArrangeCore';

type Item = { id: string; kind: 'visual' | 'file' };
const item = (id: string): Item => ({ id, kind: id.startsWith('f') ? 'file' : 'visual' });
const ids = (items: readonly Item[]) => items.map((entry) => entry.id).join(',');
const sectionOf = (entry: Item) => entry.kind;

test('reverse flips each section in its own slots and a second reverse restores the order', () => {
	const items = ['a', 'f1', 'b', 'c', 'f2'].map(item);
	const reversed = reverseWithinSections(items, sectionOf);
	assert.equal(ids(reversed), 'c,f2,b,a,f1');
	assert.equal(ids(reverseWithinSections(reversed, sectionOf)), ids(items));
	assert.equal(ids(items), 'a,f1,b,c,f2', 'input is not mutated');
});

test('group moves keep the selection in its relative order', () => {
	const items = ['a', 'b', 'c', 'd', 'e'].map(item);
	const picked = new Set(['b', 'd']);
	const isSelected = (entry: Item) => picked.has(entry.id);
	assert.equal(ids(moveSelectedItems(items, isSelected, 'start')), 'b,d,a,c,e');
	assert.equal(ids(moveSelectedItems(items, isSelected, 'end')), 'a,c,e,b,d');
	assert.equal(ids(moveSelectedItems(items, isSelected, 'earlier')), 'b,a,d,c,e');
	assert.equal(ids(moveSelectedItems(items, isSelected, 'later')), 'a,c,b,e,d');
});

test('a selection already at the edge does not move past it', () => {
	const items = ['a', 'b', 'c'].map(item);
	const atStart = (entry: Item) => entry.id === 'a' || entry.id === 'b';
	assert.ok(sameOrder(moveSelectedItems(items, atStart, 'earlier'), items));
	assert.ok(sameOrder(moveSelectedItems(items, atStart, 'start'), items));
	assert.equal(ids(moveSelectedItems(items, atStart, 'later')), 'c,a,b');
});

test('group moves across a mixed list stay inside each section', () => {
	const items = ['a', 'f1', 'b', 'f2', 'c'].map(item);
	const picked = new Set(['c', 'f2']);
	const moved = moveSelectionWithinSections(items, sectionOf, (entry) => picked.has(entry.id), 'start');
	assert.equal(ids(moved), 'c,f2,a,f1,b');
	assert.deepEqual(
		moved.map(sectionOf),
		items.map(sectionOf),
		'every slot keeps its section, so images and files never swap'
	);
});
