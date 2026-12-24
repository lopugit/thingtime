import assert from 'node:assert/strict';
import test from 'node:test';
import { overlapGridShape, overlapSets, type OverlapMarker, type OverlapOptions, type OverlapSet } from './mapboxOverlapLayout';

const options = (over: Partial<OverlapOptions> = {}): OverlapOptions => ({ viewport: { width: 1200, height: 800 }, gap: 4, tie: 12, fixed: () => ({ width: 44, height: 44 }), ...over });
const at = (x: number, y: number, width = 40, height = 40): OverlapMarker => ({ x, y, width, height });
const cluster = (count: number, x: number, y: number) => Array.from({ length: count }, (_, index) => at(x + (index % 3), y + (index % 2)));
/** Repeats the same numbers on every run. */
const scattered = (count: number, width: number, height: number, seed = 7) => {
	let state = seed;
	const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
	return Array.from({ length: count }, () => at(next() * width, next() * height, 28 + next() * 60, 28 + next() * 20));
};
/** Every box that is drawn: lone markers, and each set's marker with its grid. */
const drawnBoxes = (markers: OverlapMarker[], sets: OverlapSet[]) => {
	const grouped = new Set(sets.flatMap(({ members }) => members));
	return [...sets.map(({ box }) => box), ...markers.filter((_, index) => !grouped.has(index))
		.map(({ x, y, width, height }) => ({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 }))];
};
const assertApart = (boxes: ReturnType<typeof drawnBoxes>, gap: number) => {
	for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++)
		assert.ok(boxes[a].right + gap <= boxes[b].left + 1e-6 || boxes[b].right + gap <= boxes[a].left + 1e-6 || boxes[a].bottom + gap <= boxes[b].top + 1e-6 || boxes[b].bottom + gap <= boxes[a].top + 1e-6, `boxes ${a} and ${b} touch`);
};

test('markers with clear space between them form no set', () => {
	assert.deepEqual(overlapSets([], options()), []);
	assert.deepEqual(overlapSets([at(100, 100)], options()), []);
	assert.deepEqual(overlapSets([at(100, 100), at(144, 100), at(100, 144)], options()), []);
	assert.equal(overlapSets([at(100, 100), at(143, 100)], options()).length, 1, 'the gap counts');
});

test('a grid is as square as it can be', () => {
	for (const [count, columns, rows] of [[2, 2, 1], [4, 2, 2], [6, 3, 2], [9, 3, 3], [51, 8, 7]]) {
		assert.deepEqual(overlapGridShape(count), { columns, rows });
		const [set, ...others] = overlapSets(cluster(count, 400, 400), options());
		assert.equal(others.length, 0);
		assert.deepEqual(set.members, Array.from({ length: count }, (_, index) => index), 'in point order');
		assert.deepEqual([set.columns, set.rows], [columns, rows]);
		assert.deepEqual(set.cell, { width: 44, height: 44 });
	}
});

test('overlap joins through a neighbour, whatever the sizes', () => {
	const [set] = overlapSets([at(300, 300), at(500, 300, 30, 30), at(335, 300), at(370, 300)], options({ viewport: { width: 2000, height: 800 } }));
	assert.deepEqual(set.members.filter((index) => index !== 1), [0, 2, 3]);
	const wide = overlapSets([at(300, 300, 200, 30), at(410, 300, 30, 30)], options())[0];
	assert.deepEqual(wide.cell, { width: 204, height: 34 }, 'a cell holds the largest member');
});

test('the grid goes right, else left, else above', () => {
	const side = (x: number, width: number) => overlapSets(cluster(4, x, 400), options({ viewport: { width, height: 800 } }))[0].side;
	assert.equal(side(400, 1200), 'right');
	assert.equal(side(1150, 1200), 'left');
	assert.equal(side(100, 200), 'above');
});

test('a grid near an edge slides to stay on the map, and stays on its marker', () => {
	const near = overlapSets(cluster(9, 400, 40), options())[0];
	assert.ok(near.box.top >= -1e-6 && near.shift > 0);
	const above = overlapSets(cluster(9, 60, 400), options({ viewport: { width: 200, height: 800 } }))[0];
	assert.equal(above.side, 'above');
	assert.ok(above.box.left >= -1e-6 && above.box.right <= 200);
	const outside = overlapSets(cluster(9, 400, -300), options())[0];
	assert.ok(Math.abs(outside.shift) <= (outside.grid.height - 44) / 2 + 1e-6);
});

test('a grid that would cover another marker takes it in, until nothing touches', () => {
	const markers = [...cluster(4, 300, 300), at(400, 300), at(480, 300)];
	const [set, ...others] = overlapSets(markers, options());
	assert.equal(others.length, 0);
	assert.deepEqual(set.members, [0, 1, 2, 3, 4, 5]);
	const two = [...cluster(4, 300, 300), ...cluster(4, 380, 330)];
	assert.equal(overlapSets(two, options()).length, 1, 'two grids that touch join');
});

test('a long label on the fixed marker takes its own room', () => {
	const markers = [...cluster(4, 300, 300), at(445, 300)];
	const fixed = (members: number[]) => ({ width: members.length === 4 ? 44 : 60, height: 44 });
	assert.deepEqual(overlapSets(markers, options({ fixed }))[0].members, [0, 1, 2, 3, 4]);
	const wide = overlapSets(cluster(4, 300, 300), options({ fixed: () => ({ width: 200, height: 44 }) }))[0];
	assert.equal(wide.box.left, wide.x - 100);
	assert.equal(wide.box.right, wide.x + 100 + 12 + wide.grid.width);
	const beside = [...cluster(4, 300, 300), at(230, 300)];
	assert.equal(overlapSets(beside, options())[0].members.length, 4);
	assert.equal(overlapSets(beside, options({ fixed: () => ({ width: 200, height: 44 }) }))[0].members.length, 5);
});

test('cells use the size a marker has in a grid', () => {
	const markers = cluster(4, 300, 300).map((marker) => ({ ...marker, cell: { width: 20, height: 24 } }));
	assert.deepEqual(overlapSets(markers, options())[0].cell, { width: 24, height: 28 });
});

test('any crowd ends with nothing touching, and the same way each time', () => {
	for (const [count, width, height, seed] of [[110, 1200, 800, 3], [110, 360, 640, 5], [500, 1200, 800, 7], [500, 6000, 4000, 11], [500, 20000, 12000, 13]]) {
		const markers = scattered(count, width, height, seed), given = options({ viewport: { width, height } });
		const sets = overlapSets(markers, given);
		assertApart(drawnBoxes(markers, sets), 4);
		const members = sets.flatMap((set) => set.members);
		assert.equal(new Set(members).size, members.length, 'each marker is in one set');
		assert.ok(sets.every((set) => set.members.length > 1));
		assert.deepEqual(sets.map((set) => set.members[0]), sets.map((set) => set.members[0]).sort((a, b) => a - b));
		assert.deepEqual(overlapSets(scattered(count, width, height, seed), given), sets);
	}
});
