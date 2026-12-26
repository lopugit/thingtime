import assert from 'node:assert/strict';
import test from 'node:test';
import { mapboxOverlayArea, type MapboxPoint } from './mapboxData';
import { groupMapboxMarkers, orderOverlapMarkers } from './mapboxGrouping';
import { mapboxPointKey } from './mapboxOverlay';
import { hiddenOverlapLabels, openOverlapGrid, overlapGridShape, overlapSets, placeOverlapGrids, placeOverlapLabels, type OverlapBox, type OverlapMarker, type OverlapSet, type OverlapSide, type OverlapSize } from './mapboxOverlapLayout';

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

// Labels that always show (markerOverlapLabels "place"). A pin is 30 by 30 and
// the page draws a 60 by 16 label 4 below it.
const pinAt = (x: number, y: number, size = 30): OverlapBox => ({ left: x - size / 2, top: y - size / 2, right: x + size / 2, bottom: y + size / 2 });
const under = (pin: OverlapBox, width = 60, height = 16): OverlapBox => ({ left: (pin.left + pin.right - width) / 2, top: pin.bottom + 4, right: (pin.left + pin.right + width) / 2, bottom: pin.bottom + 4 + height });
const moved = (box: OverlapBox, { x, y }: { x: number; y: number }): OverlapBox => ({ left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y });
const labelsOf = (pins: OverlapBox[], more: (index: number) => object = () => ({})) => pins.map((pin, own) => ({ box: under(pin), own, ...more(own) }));
const placeLabels = (labels: Parameters<typeof placeOverlapLabels>[0], pins: OverlapBox[], area = map(1200, 800)) => placeOverlapLabels(labels, pins, { area, gap: 4, map: area });

test('a label that covers nothing stays where the page drew it', () => {
	const pins = [pinAt(100, 100), pinAt(300, 100)];
	assert.deepEqual(placeLabels(labelsOf(pins), pins), [{ x: 0, y: 0, crowded: false }, { x: 0, y: 0, crowded: false }]);
	assert.deepEqual(placeLabels([{ box: null, own: 0 }, { box: under(pins[1]), own: 1 }], pins), [null, { x: 0, y: 0, crowded: false }], 'in a grid it has no place');
});

test('a covered label goes below, right, left, above, to a corner, then further out', () => {
	const pin = pinAt(400, 400), label = [{ box: under(pin), own: 0 }];
	// Each wall lies where the tries before the wanted one would go.
	const below = { left: 300, top: 416, right: 500, bottom: 470 }, right = { left: 416, top: 380, right: 520, bottom: 420 }, left = { left: 280, top: 380, right: 384, bottom: 420 }, above = { left: 300, top: 330, right: 500, bottom: 384 };
	const where = (...walls: OverlapBox[]) => { const [at] = placeLabels(label, [pin, ...walls]); return { ...moved(label[0].box, at!), crowded: at!.crowded }; };
	const side = (...walls: OverlapBox[]) => { const at = where(...walls), cx = (at.left + at.right) / 2, cy = (at.top + at.bottom) / 2; return `${cy > 415 ? 'below' : cy < 385 ? 'above' : ''}${cx > 415 ? 'right' : cx < 385 ? 'left' : ''}`; };
	assert.equal(side(), 'below');
	assert.equal(side(below), 'right');
	assert.equal(side(below, right), 'left');
	assert.equal(side(below, right, left), 'above');
	// A wall under the pin's lower half only: the corners beside it are free.
	const low = { left: 380, top: 419, right: 420, bottom: 470 }, high = { left: 380, top: 330, right: 420, bottom: 381 };
	assert.equal(side(low, right, left, high), 'belowright');
	assert.deepEqual(where(below, right), { left: 321, top: 392, right: 381, bottom: 408, crowded: false }, 'beside the pin, the gap away');
	// All eight places next to the pin are taken: one step out, the label's height further.
	const ring = [{ left: 336, top: 420, right: 464, bottom: 431 }, { left: 420, top: 336, right: 480, bottom: 431 }, { left: 320, top: 336, right: 380, bottom: 431 }, { left: 336, top: 365, right: 464, bottom: 380 }];
	const out = where(...ring);
	assert.deepEqual([out.left, out.top, out.crowded], [370, 415 + 4 + 16, false], 'below again, a step further out');
	for (const wall of ring) assert.ok(!meet(out, wall));
});

test('labels keep clear of each other, in the order given, and the selected one chooses first', () => {
	const pins = [pinAt(400, 400), pinAt(440, 400)];
	const usual = placeLabels(labelsOf(pins), pins), boxes = usual.map((at, index) => moved(under(pins[index]), at!));
	assert.deepEqual(usual[0], { x: 0, y: 0, crowded: false });
	assert.ok(usual[1]!.x || usual[1]!.y, 'the second gives way');
	assertApart([...boxes, pins[0]]);
	assertApart([boxes[0], pins[1]]);
	const chosen = placeLabels(labelsOf(pins, (index) => ({ first: index === 1 })), pins);
	assert.deepEqual(chosen[1], { x: 0, y: 0, crowded: false });
	assert.ok(chosen[0]!.x || chosen[0]!.y);
});

test('a label keeps the place it had while that place is free', () => {
	const pins = [pinAt(400, 400), pinAt(440, 400)], [, first] = placeLabels(labelsOf(pins), pins);
	const alone = [pins[1]], last = { x: first!.x, y: first!.y };
	assert.deepEqual(placeLabels([{ box: under(pins[1]), own: 0 }], alone), [{ x: 0, y: 0, crowded: false }], 'without a place it had, it is back where it was drawn');
	assert.deepEqual(placeLabels([{ box: under(pins[1]), own: 0, last }], alone), [{ ...last, crowded: false }], 'the neighbour left and it stays');
	const wall = moved(under(pins[1]), last);
	assert.deepEqual(placeLabels([{ box: under(pins[1]), own: 0, last }], [...alone, wall]), [{ x: 0, y: 0, crowded: false }], 'the place it had is taken');
});

test('a label stays in the area, and one whose marker is outside it is left alone', () => {
	const area = { left: 0, top: 0, right: 360, bottom: 300 }, low = pinAt(100, 280), [at] = placeLabels(labelsOf([low]), [low], area);
	const box = moved(under(low), at!);
	assert.ok(box.bottom <= 300 && box.left >= 0 && !at!.crowded, 'not under the sheet');
	const corner = pinAt(340, 280), [beside] = placeLabels(labelsOf([corner]), [corner], area), inside = moved(under(corner), beside!);
	assert.ok(inside.right <= 360 && inside.bottom <= 300 && inside.left >= 0 && inside.top >= 0);
	const hidden = pinAt(100, 400), near = pinAt(100, 270);
	const [off, on] = placeLabels(labelsOf([hidden, near]), [hidden, near], area);
	assert.deepEqual(off, { x: 0, y: 0, crowded: false });
	assert.ok(moved(under(near), on!).bottom <= 300, 'and it takes no room');
});

test('a label moves at most a quarter of the area\'s shorter side, and always as far as the first ring', () => {
	// Walls leave one free place: straight below, 80 pixels from where the label is drawn.
	const pin = pinAt(180, 60), walls = [{ left: 0, top: 0, right: 164, bottom: 150 }, { left: 196, top: 0, right: 360, bottom: 150 }];
	const [roomy] = placeLabels(labelsOf([pin]), [pin, ...walls]);
	assert.deepEqual(roomy, { x: 0, y: 80, crowded: false });
	const [tight] = placeLabels(labelsOf([pin]), [pin, ...walls], { left: 0, top: 0, right: 360, bottom: 300 });
	assert.ok(tight!.crowded && Math.hypot(tight!.x, tight!.y) <= 75, JSON.stringify(tight));
	// A quarter of this area is 50 pixels; the first ring's place on the right is 56 away and still tried.
	const low = pinAt(60, 100), [beside] = placeLabels(labelsOf([low]), [low, { left: 0, top: 118, right: 95, bottom: 140 }], map(200, 200));
	assert.deepEqual(beside, { x: 49, y: -27, crowded: false });
});

test('no label is moved out of the map, also where nothing inside is free', () => {
	const pin = pinAt(40, 100), area = map(360, 300);
	// Only left of the pin is clear, and there the label would leave the map.
	const walls = [{ left: 0, top: 116, right: 360, bottom: 300 }, { left: 0, top: 0, right: 360, bottom: 84 }, { left: 56, top: 84, right: 360, bottom: 116 }];
	const [at] = placeLabels(labelsOf([pin]), [pin, ...walls], area), box = moved(under(pin), at!);
	assert.ok(at!.crowded && box.left >= 0 && box.right <= 360 && box.top >= 0 && box.bottom <= 300, JSON.stringify(box));
	// Drawn partly outside the map, it comes in where there is room.
	const edge = pinAt(20, 100), [alone] = placeLabels(labelsOf([edge]), [edge], area);
	assert.ok(!alone!.crowded && moved(under(edge), alone!).left >= 0);
});

test('a label that reaches into the area from a marker outside it stays, and the others keep clear of it', () => {
	const area = { left: 0, top: 0, right: 360, bottom: 300 }, outside = pinAt(100, -20), inside = pinAt(120, 40);
	// Drawn above its marker, on the label that hangs in from above the map.
	const above = { box: { left: 90, top: 0, right: 150, bottom: 16 }, own: 1 }, hanging = { box: under(outside), own: 0 };
	assert.ok(meet(above.box, hanging.box) && hanging.box.bottom > 0);
	for (const labels of [[hanging, above], [above, hanging]]) {
		const places = placeLabels(labels, [outside, inside], area), stays = places[labels.indexOf(hanging)], moves = places[labels.indexOf(above)]!;
		assert.deepEqual(stays, { x: 0, y: 0, crowded: false });
		assert.ok(!moves.crowded && !meet(moved(above.box, moves), hanging.box), JSON.stringify(moves));
	}
});

test('without a free place a label still shows, where it covers least, and never on a marker when a try avoids it', () => {
	// A block of pins with one lane below the middle pin, and that lane holds the label of the pin at its end.
	const middle = pinAt(400, 400), end = pinAt(400, 600), block: OverlapBox[] = [];
	for (let column = -4; column <= 4; column++) for (let row = -4; row <= 4; row++) if (column ? true : row < 0) block.push(pinAt(400 + column * 40, 400 + row * 40, 36));
	const pins = [middle, end, ...block], name = under(middle, 30, 16);
	const [long, at] = placeLabels([{ box: { left: 385, top: 419, right: 415, bottom: 580 }, own: 1, first: true }, { box: name, own: 0 }], pins);
	assert.deepEqual(long, { x: 0, y: 0, crowded: false });
	assert.equal(at!.crowded, true, 'it is marked');
	for (const pin of [end, ...block]) assert.ok(!meet(moved(name, at!), pin), 'it covers the label, not a pin');
	// Every place inside the area would cover a pin: it leaves the area, not the map, before it covers one.
	const ringed = [middle, ...[-1, 0, 1].flatMap((column) => [-1, 0].flatMap((row) => (column || row ? [pinAt(400 + column * 34, 400 + row * 34)] : [])))];
	const tight = { left: 300, top: 215, right: 500, bottom: 415 }, on = { left: 370, top: 392, right: 430, bottom: 408 }, whole = { area: tight, gap: 4, map: map(1200, 800) };
	const [stuck] = placeOverlapLabels([{ box: on, own: 0 }], ringed, whole);
	assert.deepEqual(stuck, { x: 0, y: 27, crowded: true });
	for (const pin of ringed.slice(1)) assert.ok(!meet(moved(on, stuck!), pin));
	assert.deepEqual(placeOverlapLabels([{ box: on, own: 0 }], ringed, whole), [stuck], 'the same each time');
});

test('200 labels on a phone-sized map all get a place, apart wherever one is free', () => {
	const area = map(360, 640), markers = scattered(200, 360, 640, 17).map((marker) => ({ ...marker, width: 22, height: 22 }));
	const pins = markers.map(boxOf), labels = pins.map((pin, own) => ({ box: under(pin, 52, 14), own }));
	// The median of many passes: the first ones run before the engine has compiled the loop.
	// The fastest one is held to the frame, so that a busy machine does not fail the suite.
	const times: number[] = [];
	let placed = placeOverlapLabels(labels, pins, { area, gap: 2, map: area });
	for (let run = 0; run < 41; run++) { const started = performance.now(); placed = placeOverlapLabels(labels, pins, { area, gap: 2, map: area }); times.push(performance.now() - started); }
	const each = times.sort((a, b) => a - b)[20];
	console.log(`placeOverlapLabels: 200 labels, up to 82 tries each, median ${each.toFixed(2)} ms a pass, ${placed.filter((at) => at?.crowded).length} crowded`);
	assert.ok(times[0] < 16, 'one pass fits in a frame');
	assert.ok(placed.every(Boolean), 'none is left out');
	const boxes = placed.map((at, index) => ({ ...moved(labels[index].box, at!), crowded: at!.crowded, index }));
	const calm = boxes.filter(({ crowded }) => !crowded);
	assert.ok(calm.length >= 15 && calm.length < 200, `${calm.length} have a free place`);
	// Without a free place it still lies inside the map.
	for (const label of boxes) assert.ok(label.left >= 0 && label.right <= 360 && label.top >= 0 && label.bottom <= 640, `label ${label.index} leaves the map`);
	for (const label of calm) {
		pins.forEach((pin, index) => assert.ok(index === label.index || !meet(label, pin), 'a placed label covers a pin'));
		for (const other of boxes) assert.ok(other.index >= label.index || !meet(label, other), 'a placed label covers an earlier label');
		assert.ok(label.left >= 0 && label.right <= 360 && label.top >= 0 && label.bottom <= 640, 'a placed label leaves the map');
	}
	assert.deepEqual(placeOverlapLabels(labels, pins, { area, gap: 2, map: area }), placed);
});

test('points that markerGroupPath joined are one marker with one label to place', () => {
	const stop = (id: string, site: string, lng: number): MapboxPoint => ({ id, coordinates: [lng, -37], label: id, item: { site } });
	const joined = orderOverlapMarkers(groupMapboxMarkers([stop('a', 'depot', 145), stop('b', 'depot', 145), stop('c', 'yard', 145.0002)], 'item.site'), undefined);
	assert.deepEqual(joined.map((point) => point.markerGroup?.count ?? 1), [2, 1]);
	assert.equal(new Set(joined.map(mapboxPointKey)).size, 2);
	// What the map then places: one pin and one label for each of them.
	const pins = joined.map((_, index) => pinAt(200 + index * 20, 200));
	const placed = placeLabels(labelsOf(pins), pins), boxes = placed.map((at, index) => moved(under(pins[index]), at!));
	assert.ok(placed.every((at) => at && !at.crowded));
	assertApart([...boxes, pins[0]]);
	assertApart([boxes[0], pins[1]]);
});

// A label with two forms: the full one the page draws, and a smaller one.
const tight = { left: 300, top: 300, right: 500, bottom: 480 }, centre = pinAt(400, 400);
const whole = under(centre, 180, 56), small = under(centre, 96, 24);
/** In `tight` the full form fits only below and above its marker; these two stand there. */
const walls = [pinAt(330, 440), pinAt(330, 350)];

test('a label uses its compact form only when the full one has no free place', () => {
	// Room for the full form: it stays as the page drew it.
	assert.deepEqual(placeLabels([{ box: whole, own: 0, compact: small }], [centre], tight), [{ x: 0, y: 0, crowded: false }]);
	// No room for it, room for the compact one.
	const [fits] = placeLabels([{ box: whole, own: 0, compact: small }], [centre, ...walls], tight);
	assert.deepEqual(fits, { x: 0, y: 0, crowded: false, compact: true });
	for (const pin of walls) assert.ok(!meet(moved(small, fits!), pin));
	// Without a compact form the same label is crowded.
	assert.equal(placeLabels([{ box: whole, own: 0 }], [centre, ...walls], tight)[0]!.crowded, true);
	// No room for either: it lies where the compact form covers least, as a label of that size would.
	const full = [centre, ...walls, pinAt(400, 440), pinAt(400, 350)], [stuck] = placeLabels([{ box: whole, own: 0, compact: small }], full, tight);
	assert.equal(stuck!.crowded, true);
	assert.equal(stuck!.compact, true);
	assert.deepEqual({ ...placeLabels([{ box: small, own: 0 }], full, tight)[0], compact: true }, stuck);
	assert.deepEqual(placeLabels([{ box: whole, own: 0, compact: small }], full, tight), [stuck], 'the same each time');
});

test('a compact form of the same size changes nothing', () => {
	const pins = scattered(40, 600, 400).map(boxOf), area = map(600, 400);
	const plain = labelsOf(pins, (index) => (index === 7 ? { first: true } : {}));
	assert.ok(placeLabels(plain, pins, area).some((at) => at!.x || at!.y), 'a crowd: some labels move');
	assert.deepEqual(placeLabels(plain.map((label) => ({ ...label, compact: { ...label.box } })), pins, area), placeLabels(plain, pins, area));
	assert.deepEqual(placeLabels(plain.map((label) => ({ ...label, compact: null })), pins, area), placeLabels(plain, pins, area));
});

test('a compact label keeps its form with its place, and the forms are chosen again when that place is lost', () => {
	const kept = { x: 0, y: 0, compact: true };
	// The walls are gone, as after a pan: there is room for the full form now, and it stays compact.
	assert.deepEqual(placeLabels([{ box: whole, own: 0, compact: small, last: kept }], [centre], tight), [{ x: 0, y: 0, crowded: false, compact: true }]);
	// Placed again from the start, as after a zoom: the full form.
	assert.deepEqual(placeLabels([{ box: whole, own: 0, compact: small }], [centre], tight), [{ x: 0, y: 0, crowded: false }]);
	// Its place is taken: chosen again, and the full form has room above.
	const [again] = placeLabels([{ box: whole, own: 0, compact: small, last: kept }], [centre, pinAt(400, 440)], tight);
	assert.deepEqual([again!.crowded, again!.compact, again!.y < 0], [false, undefined, true]);
	// A full label's kept place is not a place for the compact form.
	const [fresh] = placeLabels([{ box: whole, own: 0, compact: small, last: { x: 0, y: -94 } }], [centre, ...walls], tight);
	assert.deepEqual(fresh, { x: 0, y: 0, crowded: false, compact: true });
});

test('the next labels keep clear of the compact form, and may use what it leaves', () => {
	const pins = [centre, ...walls], beside = under(walls[0]);
	assert.ok(meet(whole, beside) && !meet(small, beside));
	const [first, second] = placeLabels([{ box: whole, own: 0, compact: small }, { box: beside, own: 1 }], pins, tight);
	assert.deepEqual([first, second], [{ x: 0, y: 0, crowded: false, compact: true }, { x: 0, y: 0, crowded: false }]);
	// A compact label that chose first is in the way like any other.
	const [, pushed] = placeLabels([{ box: whole, own: 0, compact: small }, { box: moved(small, { x: 20, y: 0 }), own: 1 }], pins, tight);
	assert.ok(!meet(moved(moved(small, { x: 20, y: 0 }), pushed!), small) || pushed!.crowded);
});

test('a label drawn partly outside the map is moved in, also without a free place and in either form', () => {
	const area = map(360, 640), edge = pinAt(16, 300), wall = map(360, 640);
	const whole = under(edge, 180, 56), small = under(edge, 96, 24);
	assert.ok(whole.left < 0 && small.left < 0, 'both forms are drawn partly outside');
	for (const label of [{ box: whole, own: 0 }, { box: whole, own: 0, compact: small }]) {
		const [at] = placeLabels([label], [edge, wall], area), box = moved('compact' in label ? small : whole, at!);
		assert.deepEqual([at!.crowded, !!at!.compact], [true, 'compact' in label]);
		assert.ok(box.left >= 0 && box.right <= 360 && box.top >= 0 && box.bottom <= 640, JSON.stringify(box));
	}
	// With room it moves in as little as that takes.
	assert.deepEqual(placeLabels([{ box: small, own: 0 }], [edge], area), [{ x: -small.left, y: 0, crowded: false }]);
	// A marker outside the area keeps its label as drawn.
	const outside = pinAt(-40, 300);
	assert.deepEqual(placeLabels([{ box: under(outside, 96, 24), own: 0 }], [outside], area), [{ x: 0, y: 0, crowded: false }]);
});
