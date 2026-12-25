import assert from 'node:assert/strict';
import test from 'node:test';
import { mapboxOverlayArea } from './mapboxData';
import { hiddenOverlapLabels, openOverlapGrid, overlapGridShape, overlapSets, placeOverlapGrids, type OverlapBox, type OverlapMarker, type OverlapSet, type OverlapSide, type OverlapSize } from './mapboxOverlapLayout';

const square = () => ({ width: 44, height: 44 });
const setsOf = (markers: OverlapMarker[], fixed: (members: number[]) => OverlapSize = square) => overlapSets(markers, { gap: 4, fixed });
const map = (width: number, height: number): OverlapBox => ({ left: 0, top: 0, right: width, bottom: height });
const place = (markers: OverlapMarker[], area = map(1200, 800), more: Partial<Parameters<typeof placeOverlapGrids>[2]> = {}, fixed = square) => placeOverlapGrids(setsOf(markers, fixed), markers, { area, gap: 4, tie: 12, ...more });
const at = (x: number, y: number, width = 40, height = 40): OverlapMarker => ({ x, y, width, height });
const cluster = (count: number, x: number, y: number) => Array.from({ length: count }, (_, index) => at(x + (index % 3), y + (index % 2)));
/** Repeats the same numbers on every run. */
const scattered = (count: number, width: number, height: number, seed = 7) => {
	let state = seed;
	const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
	return Array.from({ length: count }, () => at(next() * width, next() * height, 28 + next() * 60, 28 + next() * 20));
};
const boxOf = ({ x, y, width, height }: OverlapMarker) => ({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 });
/** Every box that is drawn: lone markers, fixed markers and grids. */
const drawnBoxes = (markers: OverlapMarker[], placed: ReturnType<typeof place>) => {
	const grouped = new Set(placed.flatMap(({ members }) => members));
	return [...placed.map(({ box }) => box), ...placed.flatMap(({ place: grid }) => grid ?? []), ...markers.filter((_, index) => !grouped.has(index)).map(boxOf)];
};
const meet = (a: OverlapBox, b: OverlapBox) => a.left < b.right - 1e-6 && b.left < a.right - 1e-6 && a.top < b.bottom - 1e-6 && b.top < a.bottom - 1e-6;
const assertApart = (boxes: OverlapBox[]) => boxes.forEach((a, index) => boxes.slice(index + 1).forEach((b) => assert.ok(!meet(a, b), 'two boxes overlap')));
const assertInside = (placed: ReturnType<typeof place>, area: OverlapBox) => {
	for (const { place: grid } of placed) if (grid) assert.ok(grid.left >= area.left - 1e-6 && grid.right <= area.right + 1e-6 && grid.top >= area.top - 1e-6 && grid.bottom <= area.bottom + 1e-6, 'a grid leaves the area');
};
test('a low group has its grid when overlayPadding leaves that part of the map free', () => {
	const grid = (overlay: unknown) => {
		const { top, right, bottom, left } = mapboxOverlayArea(overlay, { bottom: '65%' }, 360, 640);
		return place(cluster(4, 120, 420), { left, top, right: 360 - right, bottom: 640 - bottom })[0].place;
	};
	assert.equal(grid(undefined), null, 'fitPadding keeps it closed');
	assert.ok(grid({ top: 0, right: 0, bottom: 64, left: 0 }));
	assert.equal(grid({ top: 0, right: 0, bottom: '50%', left: 0 }), null);
});
test('markers that do not cover each other form no set', () => {
	assert.deepEqual(setsOf([]), []);
	assert.deepEqual(setsOf([at(100, 100)]), []);
	assert.deepEqual(setsOf([at(100, 100), at(140, 100), at(100, 140)]), [], 'touching edges do not cover');
	assert.equal(setsOf([at(100, 100), at(139, 100)]).length, 1);
});

test('a full map of spread markers stays as many single markers', () => {
	const spread = Array.from({ length: 151 }, (_, index) => at(20 + (index % 12) * 50, 20 + Math.floor(index / 12) * 50));
	assert.deepEqual(setsOf(spread), []);
	const [set, ...others] = place([...spread, at(274, 274)]);
	assert.deepEqual([others.length, set.members], [0, [65, 151]], 'one pair that meets does not pull in the rest');
	assert.equal(set.side, 'none', 'there is no room for its grid');
});

test('a grid is as square as it can be', () => {
	for (const [count, columns, rows] of [[2, 2, 1], [4, 2, 2], [6, 3, 2], [9, 3, 3], [51, 8, 7]]) {
		assert.deepEqual(overlapGridShape(count), { columns, rows });
		const [set, ...others] = setsOf(cluster(count, 400, 400));
		assert.equal(others.length, 0);
		assert.deepEqual(set.members, Array.from({ length: count }, (_, index) => index), 'in point order');
		assert.deepEqual([set.columns, set.rows], [columns, rows]);
		assert.deepEqual(set.cell, { width: 44, height: 44 });
	}
});

test('overlap joins through a neighbour, whatever the sizes', () => {
	assert.deepEqual(setsOf([at(300, 300), at(500, 300, 30, 30), at(335, 300), at(370, 300)]).map(({ members }) => members), [[0, 2, 3]]);
	assert.deepEqual(setsOf([at(300, 300, 200, 30), at(410, 300, 30, 30)])[0].cell, { width: 204, height: 34 }, 'a cell holds the largest member');
});

test('a marker that the fixed marker would cover joins its set', () => {
	const beside = [at(300, 300, 20, 20), at(310, 300, 20, 20), at(305, 325, 20, 20)];
	assert.deepEqual(setsOf(beside)[0].members, [0, 1, 2]);
	const wide = [...cluster(4, 300, 300), at(400, 300)];
	assert.equal(setsOf(wide)[0].members.length, 4);
	assert.equal(setsOf(wide, () => ({ width: 200, height: 44 }))[0].members.length, 5, 'a long label takes its own room');
});

test('the grid goes right, left, above, then below', () => {
	const side = (x: number, y: number, width: number, height = 800) => place(cluster(4, x, y), map(width, height))[0].side;
	assert.equal(side(400, 400, 1200), 'right');
	assert.equal(side(1150, 400, 1200), 'left');
	assert.equal(side(100, 400, 200), 'above');
	assert.equal(side(100, 60, 200), 'below');
	assert.equal(side(100, 60, 200, 140), 'none');
});

test('a grid that would cover a neighbour goes elsewhere or is left out, and never joins it', () => {
	const markers = [...cluster(4, 300, 300), at(400, 300)];
	const [left, ...others] = place(markers);
	assert.deepEqual([others.length, left.members, left.side], [0, [0, 1, 2, 3], 'left']);
	const ring = [at(400, 300), at(200, 300), at(300, 200), at(300, 400)];
	assert.deepEqual(place([...cluster(4, 300, 300), ...ring]).map(({ members, side, place: grid }) => [members, side, grid]), [[[0, 1, 2, 3], 'none', null]]);
	const two = place([...cluster(4, 300, 300), ...cluster(4, 400, 300)]);
	assert.deepEqual(two.map(({ members, side }) => [members.length, side]), [[4, 'left'], [4, 'right']], 'a fixed marker is in the way of a grid');
	assertApart(drawnBoxes([], two));
});

test('the selected set chooses its place first, then the smaller one', () => {
	const markers = [...cluster(9, 300, 300), ...cluster(4, 300, 350)], area = map(500, 520);
	const sides = (selected?: number) => place(markers, area, { selected: ({ members }) => members.includes(selected ?? -1) }).map(({ side }) => side);
	assert.deepEqual(sides(), ['left', 'right']);
	assert.deepEqual(sides(0), ['right', 'left']);
});

test('a grid slides to stay in the area, which the page padding makes smaller', () => {
	const near = place(cluster(9, 400, 40))[0];
	assert.ok(near.side === 'right' && near.place!.top >= -1e-6 && near.shift > 0);
	const area = { left: 20, top: 90, right: 340, bottom: 300 };
	const padded = place(cluster(4, 60, 120), area)[0];
	assert.equal(padded.side, 'right');
	assert.ok(Math.abs(padded.place!.top - 90) < 1e-6);
	assert.equal(place(cluster(4, 60, 20), area)[0].side, 'none', 'its marker is outside the area');
	assert.equal(place(cluster(51, 180, 200), area)[0].side, 'none', 'larger than the area');
});

test('a grid keeps clear of what lies over the map', () => {
	const zoomButtons = { left: 1150, top: 10, right: 1180, bottom: 70 };
	const markers = cluster(4, 1070, 50);
	assert.equal(place(markers)[0].side, 'right');
	const [set] = place(markers, undefined, { occupied: [zoomButtons] });
	assert.equal(set.side, 'left');
	assertApart([zoomButtons, set.place!]);
});

test('an opened grid lies next to its marker, inside the area and clear of the controls', () => {
	const area = map(360, 640), controls = [{ left: 320, top: 10, right: 350, bottom: 70 }, { left: 200, top: 620, right: 360, bottom: 640 }];
	const open = (markers: OverlapMarker[], within = area) => { const [set] = setsOf(markers); return { set, ...openOverlapGrid(set, { area: within, occupied: controls, gap: 4, tie: 12 }) }; };
	for (const [count, x, y] of [[4, 100, 300], [4, 340, 20], [9, 350, 630], [51, 180, 300], [148, 180, 320]]) {
		const { set, place: grid, columns, scrolls } = open(cluster(count, x, y));
		for (const other of [set.box, ...controls]) assertApart([grid, other]);
		assert.ok(grid.left >= 0 && grid.top >= 0 && grid.right <= 360 && grid.bottom <= 640);
		assert.equal(scrolls.x, false, 'columns follow the width');
		assert.equal(scrolls.y, count > 48);
		assert.ok(columns * set.cell.width + 4 <= grid.right - grid.left + 1e-6);
	}
	assert.deepEqual(open([at(100, 100, 500, 40), at(101, 100, 500, 40)]).scrolls, { x: true, y: false }, 'a marker wider than the map');
	assert.equal(open(cluster(20, 60, 300)).columns, 5, 'the usual shape where it fits, not the first free strip');
	const small = map(90, 90), covered = open(cluster(4, 45, 45), small).place;
	assert.ok(covered.left >= 0 && covered.right <= 90 && covered.bottom > covered.top, 'without room beside its marker it covers it');
});

test('a set keeps its side while that side fits', () => {
	const pan = (x: number, last?: OverlapSide) => place(cluster(4, x, 400), map(1200, 800), { last: () => last })[0].side;
	assert.equal(pan(1100), 'left');
	assert.equal(pan(1060, 'left'), 'left', 'the right side is free again');
	assert.equal(pan(1060), 'right');
	assert.equal(pan(60, 'left'), 'right', 'it no longer fits');
	assert.equal(pan(400, 'none'), 'right');
});

test('cells use the size a marker has in a grid', () => {
	const markers = cluster(4, 300, 300).map((marker) => ({ ...marker, cell: { width: 20, height: 24 } }));
	assert.deepEqual(setsOf(markers)[0].cell, { width: 24, height: 28 });
});

test('any crowd ends with nothing covered, and the same way each time', () => {
	for (const [count, width, height, seed] of [[110, 1200, 800, 3], [110, 360, 640, 5], [500, 1200, 800, 7], [500, 6000, 4000, 11], [500, 20000, 12000, 13]]) {
		const markers = scattered(count, width, height, seed), area = map(width, height);
		const placed = place(markers, area);
		assertApart(drawnBoxes(markers, placed));
		assertInside(placed, area);
		const members = placed.flatMap((set) => set.members);
		assert.equal(new Set(members).size, members.length, 'each marker is in one set');
		assert.ok(placed.every((set) => set.members.length > 1));
		assert.deepEqual(placed.map((set) => set.members[0]), placed.map((set) => set.members[0]).sort((a, b) => a - b));
		assert.deepEqual(place(scattered(count, width, height, seed), area), placed);
	}
});

test('members follow the order given; the sets and their places do not change', () => {
	const markers = scattered(110, 1200, 800, 3), usual = setsOf(markers);
	assert.deepEqual(overlapSets(markers, { gap: 4, fixed: square, order: (a, b) => a - b }), usual);
	const turned = overlapSets(markers, { gap: 4, fixed: square, order: (a, b) => b - a });
	assert.ok(usual.length > 2);
	assert.deepEqual(turned.map(({ members }) => [...members].reverse()).sort((a, b) => a[0] - b[0]), usual.map(({ members }) => members));
	assert.deepEqual(new Set(turned.map(({ columns, rows }) => `${columns}x${rows}`)), new Set(usual.map(({ columns, rows }) => `${columns}x${rows}`)));
});

test('a grid that waits is not placed and takes no room', () => {
	const markers = [...cluster(4, 300, 300), ...cluster(4, 440, 300)];
	assert.deepEqual(place(markers).map(({ side }) => side), ['left', 'right']);
	assert.deepEqual(place(markers, undefined, { waits: ({ members }) => members[0] === 0 }).map(({ side }) => side), ['none', 'right']);
});

test('a label gives way to every box but its own marker, then to an earlier label', () => {
	const box = (left: number, top: number, width = 60, height = 16) => ({ left, top, right: left + width, bottom: top + height });
	const pins = [box(0, 0, 30, 30), box(100, 0, 30, 30), box(140, 30, 30, 30)];
	const hidden = (labels: Parameters<typeof hiddenOverlapLabels>[0]) => hiddenOverlapLabels(labels, pins);
	assert.deepEqual(hidden([{ box: box(-15, 25), own: 0 }]), [false], 'it may touch its own marker');
	assert.deepEqual(hidden([{ box: box(-15, 25), own: 1 }]), [true]);
	assert.deepEqual(hidden([{ box: box(85, 32), own: 1 }]), [true], 'it would cover the third marker');
	assert.deepEqual(hidden([{ box: box(0, 100), own: 0 }, { box: box(50, 100), own: 1 }, { box: box(100, 100), own: 2 }]), [false, true, false], 'a hidden label takes no room');
	assert.deepEqual(hidden([{ box: box(0, 100), own: 0 }, { box: box(50, 100), own: 1, always: true }]), [true, false], 'a selected label stays and the other gives way');
	assert.deepEqual(hidden([{ box: box(85, 32), own: 1, always: true }]), [false], 'a selected label stays over a marker');
	assert.deepEqual(hidden([{ box: null, own: 0 }]), [true], 'in a grid');
	assert.deepEqual(hidden([{ box: box(30, 100, 60), own: 0 }, { box: box(90, 100), own: 1 }]), [false, false], 'edges may meet');
});
