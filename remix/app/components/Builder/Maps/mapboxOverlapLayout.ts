/** Where markers go when a map may not draw one over another
 * (`markerOverlap: "group"`). Pure screen geometry: no DOM and no SDK, and the
 * same input always gives the same sets in the same order. */

export type OverlapSize = { width: number; height: number };
/** One marker as drawn: its centre on the screen and its size. */
export type OverlapMarker = OverlapSize & { x: number; y: number; /** Its size in a grid, when that differs. */ cell?: OverlapSize };
/** "none" has no free place: only the fixed marker shows. */
export type OverlapSide = 'right' | 'left' | 'above' | 'below' | 'none';
export type OverlapBox = { left: number; top: number; right: number; bottom: number };
/** Markers that share one fixed marker, whose centre is x, y. */
export type OverlapSet = {
	/** Indexes into the markers given, in grid order: ascending unless an order is given. */
	members: number[];
	x: number;
	y: number;
	/** The fixed marker. */
	box: OverlapBox;
	columns: number;
	rows: number;
	cell: OverlapSize;
	grid: OverlapSize;
};
export type PlacedOverlapSet = OverlapSet & {
	side: OverlapSide;
	/** How far the grid slides along its marker to stay in the area. */
	shift: number;
	/** Where the grid is drawn, unless side is "none". */
	place: OverlapBox | null;
};

export const overlapGridShape = (count: number) => {
	const columns = Math.ceil(Math.sqrt(count));
	return { columns, rows: Math.ceil(count / columns) };
};

const around = (x: number, y: number, { width, height }: OverlapSize): OverlapBox => ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 });
const touches = (a: OverlapBox, b: OverlapBox, gap: number) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

/** Slides a span of `size` around `centre` into from..to, never off its marker. */
const slide = (centre: number, size: number, marker: number, from: number, to: number) => {
	const start = centre - size / 2, reach = Math.max(0, (size - marker) / 2);
	return Math.max(-reach, Math.min(reach, Math.max(from, Math.min(to - size, start)) - start));
};

function makeSet(members: number[], markers: readonly OverlapMarker[], gap: number, fixed: OverlapSize): OverlapSet {
	let x = 0, y = 0, width = 0, height = 0;
	for (const index of members) {
		const marker = markers[index], size = marker.cell ?? marker;
		x += marker.x / members.length;
		y += marker.y / members.length;
		width = Math.max(width, size.width);
		height = Math.max(height, size.height);
	}
	const { columns, rows } = overlapGridShape(members.length);
	const cell = { width: width + gap, height: height + gap };
	return { members, x, y, box: around(x, y, fixed), columns, rows, cell, grid: { width: columns * cell.width + gap, height: rows * cell.height + gap } };
}

/** For each box, the lowest index of the boxes it is connected to by overlap. */
function connected(boxes: readonly OverlapBox[]): number[] {
	const parent = boxes.map((_, index) => index);
	const root = (index: number) => {
		while (parent[index] !== index) index = parent[index] = parent[parent[index]];
		return index;
	};
	const order = parent.slice().sort((a, b) => boxes[a].left - boxes[b].left || a - b);
	let open: number[] = [];
	for (const index of order) {
		const box = boxes[index];
		open = open.filter((other) => boxes[other].right > box.left);
		for (const other of open) {
			if (boxes[other].top >= box.bottom || box.top >= boxes[other].bottom) continue;
			const a = root(index), b = root(other);
			parent[Math.max(a, b)] = Math.min(a, b);
		}
		open.push(index);
	}
	return parent.map((_, index) => root(index));
}

/** The sets of two or more, ordered by their first member: markers that would
 * cover each other, and any marker or set that a fixed marker would cover. A
 * grid takes no part, so it never pulls a neighbour in. Joining repeats until
 * nothing is covered: each round leaves fewer boxes, so it ends. */
export function overlapSets(markers: readonly OverlapMarker[], { gap, fixed, order = (a, b) => a - b }: {
	/** The clear space between grid cells. */
	gap: number;
	/** The size of the fixed marker that stands for these members. */
	fixed: (members: number[]) => OverlapSize;
	/** The order of members in their grid. */
	order?: (a: number, b: number) => number;
}): OverlapSet[] {
	let groups: { members: number[]; box: OverlapBox; set?: OverlapSet }[] = markers.map((marker, index) => ({ members: [index], box: around(marker.x, marker.y, marker) }));
	for (;;) {
		const own = groups, joined = new Map<number, number[]>();
		connected(own.map(({ box }) => box)).forEach((root, index) => { const parts = joined.get(root); if (parts) parts.push(index); else joined.set(root, [index]); });
		if (joined.size === own.length) return own.flatMap(({ set }) => set ?? []);
		groups = [...joined.values()].map((parts) => {
			if (parts.length === 1) return own[parts[0]];
			const members = parts.flatMap((part) => own[part].members).sort(order);
			const set = makeSet(members, markers, gap, fixed(members));
			return { members, box: set.box, set };
		}).sort((a, b) => a.members[0] - b.members[0]);
	}
}

/** Gives each set's grid a place where it covers nothing and lies in the area
 * that shows. The selected set chooses first, then the smaller ones. */
export function placeOverlapGrids(sets: readonly OverlapSet[], markers: readonly OverlapMarker[], { area, occupied = [], gap, tie, selected, last, waits }: {
	/** The part of the map a grid may use. */
	area: OverlapBox;
	/** What lies over the map, such as its zoom buttons. */
	occupied?: readonly OverlapBox[];
	/** The clear space around a grid. */
	gap: number;
	/** From the fixed marker's edge to its grid. */
	tie: number;
	selected?: (set: OverlapSet) => boolean;
	/** The side this set had; it stays there while it fits, so a small pan never makes it jump. */
	last?: (set: OverlapSet) => OverlapSide | undefined;
	/** Sets that get no grid for now. */
	waits?: (set: OverlapSet) => boolean;
}): PlacedOverlapSet[] {
	const grouped = new Set(sets.flatMap(({ members }) => members));
	const taken = [...occupied, ...sets.map(({ box }) => box), ...markers.flatMap((marker, index) => (grouped.has(index) ? [] : around(marker.x, marker.y, marker)))].filter((box) => touches(box, area, gap));
	const find = (set: OverlapSet): PlacedOverlapSet => {
		const { x, y, box, grid } = set, fixed = { width: box.right - box.left, height: box.bottom - box.top };
		const none: PlacedOverlapSet = { ...set, side: 'none', shift: 0, place: null };
		if (waits?.(set) || grid.width > area.right - area.left || grid.height > area.bottom - area.top) return none;
		const before = last?.(set);
		for (const side of new Set<OverlapSide>([...(before && before !== 'none' ? [before] : []), 'right', 'left', 'above', 'below'])) {
			const beside = side === 'right' || side === 'left';
			const shift = beside ? slide(y, grid.height, fixed.height, area.top, area.bottom) : slide(x, grid.width, fixed.width, area.left, area.right);
			const place = beside ? around(side === 'right' ? box.right + tie + grid.width / 2 : box.left - tie - grid.width / 2, y + shift, grid)
				: around(x + shift, side === 'above' ? box.top - tie - grid.height / 2 : box.bottom + tie + grid.height / 2, grid);
			// A slid grid lies on the edge itself, give or take rounding.
			if (place.left < area.left - 1e-6 || place.right > area.right + 1e-6 || place.top < area.top - 1e-6 || place.bottom > area.bottom + 1e-6) continue;
			if (taken.some((other) => touches(other, place, gap))) continue;
			taken.push(place);
			return { ...set, side, shift, place };
		}
		return none;
	};
	const placed = new Map<OverlapSet, PlacedOverlapSet>();
	const first = new Set(selected ? sets.filter(selected) : []);
	for (const set of [...sets].sort((a, b) => Number(first.has(b)) - Number(first.has(a)) || a.members.length - b.members.length || a.members[0] - b.members[0])) placed.set(set, find(set));
	return sets.map((set) => placed.get(set)!);
}

/** Room for a scrollbar that takes space. */
const SCROLLBAR = 16;

/** Where a person opens a set's grid over the map, other markers included: next
 * to its fixed marker, clear of what lies over the map, where most of it
 * shows in its usual shape. What does not fit there scrolls. */
export function openOverlapGrid({ x, y, box, cell, columns: usual, members: { length: count } }: OverlapSet, { area, occupied = [], gap, tie }: {
	area: OverlapBox; occupied?: readonly OverlapBox[]; gap: number; tie: number;
}): { columns: number; place: OverlapBox; scrolls: { x: boolean; y: boolean } } {
	const holds = (a: OverlapBox, b: OverlapBox) => a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom;
	const roomy = ({ left, top, right, bottom }: OverlapBox) => right - left >= cell.width + gap && bottom - top >= cell.height + gap;
	const beside = (place: OverlapBox, other: OverlapBox, clear: number): OverlapBox[] => [
		{ ...place, left: Math.max(place.left, other.right + clear) }, { ...place, right: Math.min(place.right, other.left - clear) },
		{ ...place, bottom: Math.min(place.bottom, other.top - clear) }, { ...place, top: Math.max(place.top, other.bottom + clear) }
	].filter(roomy);
	const clearOf = (places: OverlapBox[]) => occupied.reduce((free, other) => free.flatMap((place) => (touches(other, place, gap) ? beside(place, other, gap) : place))
		.filter((place, index, all) => !all.some((larger, at) => at !== index && holds(larger, place) && (at < index || !holds(place, larger)))), places);
	const fit = (place: OverlapBox) => {
		const width = place.right - place.left, height = place.bottom - place.top;
		const tall = (columns: number) => Math.ceil(count / columns) * cell.height + gap;
		let columns = usual, bar = 0;
		if (columns * cell.width + gap > width || tall(columns) > height) {
			const most = (room: number) => Math.max(1, Math.min(count, Math.floor((room - gap) / cell.width)));
			columns = most(width);
			if (tall(columns) > height) { bar = SCROLLBAR; columns = most(width - bar); }
		}
		const whole = { width: columns * cell.width + gap + bar, height: tall(columns) };
		const size = { width: Math.min(width, whole.width), height: Math.min(height, whole.height) };
		const left = Math.max(place.left, Math.min(place.right - size.width, x - size.width / 2)), top = Math.max(place.top, Math.min(place.bottom - size.height, y - size.height / 2));
		return { columns, place: { left, top, right: left + size.width, bottom: top + size.height }, scrolls: { x: whole.width > width, y: whole.height > height }, share: (size.width * size.height) / (whole.width * whole.height) };
	};
	// Without room beside its marker it may cover the marker as well.
	const places = [clearOf(beside(area, box, tie)), clearOf([area]), [area]].find(({ length }) => length)!;
	const off = ({ columns }: { columns: number }) => Math.abs(columns - usual);
	const { share: _share, ...best } = places.map(fit).reduce((best, next) => (next.share > best.share || (next.share === best.share && off(next) < off(best)) ? next : best));
	return best;
}

/** Which labels to hide, given in the order that keeps them: one that would
 * cover a marker, a fixed marker or a grid (`boxes`), or a label that stays. */
export function hiddenOverlapLabels(labels: readonly {
	/** Null while it has no place of its own, as in a grid. */
	box: OverlapBox | null;
	/** The box of its own marker. */
	own?: number;
	/** Stays whatever it covers, and others give way to it. */
	always?: boolean;
}[], boxes: readonly OverlapBox[]): boolean[] {
	const kept = labels.flatMap(({ box, always }) => (always && box ? [box] : []));
	return labels.map(({ box, own, always }) => {
		if (always) return false;
		if (!box || boxes.some((other, index) => index !== own && touches(box, other, 0)) || kept.some((other) => touches(box, other, 0))) return true;
		kept.push(box);
		return false;
	});
}

/** How much of the box left..bottom lies in `other` grown by `gap`, as an area. */
const covered = (left: number, top: number, right: number, bottom: number, other: OverlapBox, gap: number) => Math.max(0, Math.min(right, other.right + gap) - Math.max(left, other.left - gap)) * Math.max(0, Math.min(bottom, other.bottom + gap) - Math.max(top, other.top - gap));

/** The tries go around the marker in rings of eight, each ring further out by
 * the label's shorter side. A further ring is looked at only when no nearer
 * place is free; with fewer rings more labels end on another label. */
const LABEL_RINGS = 10;
/** How far a label may move from where the page drew it, as a part of the
 * area's shorter side, so that its tie stays short. The first ring is always
 * tried. */
const LABEL_REACH = 0.25;
/** What a square pixel costs where no try is free. A marker is never covered
 * when a try avoids it; a part cut off by the area counts more than a part on
 * another label. */
const ON_BOX = 1e6, OUTSIDE = 4, FREE = 1e-3;

export type PlacedOverlapLabel = {
	/** How far it moves from where the page drew it. */
	x: number; y: number;
	/** No try was free: it lies where it covers least. */
	crowded: boolean;
	/** It is drawn in its compact form, and the move counts from where the page draws that. */
	compact?: true;
};

/** Gives every label a place, so that all of them show (markerOverlapLabels
 * "place"). A label takes the first try where it covers no box and no label
 * placed before it and lies in the area: the place it had, where the page drew
 * it, then below, right, left and above its marker, the four corners, and the
 * same eight further out, as far as LABEL_REACH lets it move. A try that puts
 * any part of it outside the map is not a place, and one drawn partly outside
 * is moved in, also where no try is free. Labels marked `first` choose
 * first, then the order given. Null: it has no place of its own.
 *
 * A label with a compact form tries its full form first, then the compact one
 * the same way; without a free place it lies where the compact one covers
 * least. A compact label keeps that form while its place stays free. */
export function placeOverlapLabels(labels: readonly {
	/** Where the page drew it. Null while it has no place of its own, as in a grid. */
	box: OverlapBox | null;
	/** The box of its own marker. */
	own: number;
	/** Chooses before the others, as the selected marker's label. */
	first?: boolean;
	/** Where the page draws its compact form, when that is another box. */
	compact?: OverlapBox | null;
	/** The move it had, and whether in its compact form; it stays there while that is free, so a pan never makes it jump. */
	last?: { x: number; y: number; compact?: boolean };
}[], boxes: readonly OverlapBox[], { area, gap, map }: {
	/** The part of the map a label may use. */
	area: OverlapBox;
	/** The whole map: no label is moved out of it, also where no try is free. */
	map: OverlapBox;
	/** The clear space around a label. */
	gap: number;
}): (PlacedOverlapLabel | null)[] {
	const placed: (PlacedOverlapLabel | null)[] = labels.map(() => null), kept: OverlapBox[] = [];
	const limit = LABEL_REACH * Math.min(area.right - area.left, area.bottom - area.top);
	const order = labels.map((_, index) => index).sort((a, b) => Number(!!labels[b].first) - Number(!!labels[a].first) || a - b);
	// A marker outside the part that shows keeps its label as drawn. The others
	// keep clear of that label where it reaches into the area; else it takes no room.
	labels.forEach(({ box, own }, index) => {
		if (!box || touches(boxes[own], area, 0)) return;
		placed[index] = { x: 0, y: 0, crowded: false };
		if (touches(box, area, 0)) kept.push(box);
	});
	/** The best try for a label drawn at `box`: the move, and what it covers there. */
	const seek = (box: OverlapBox, own: number, last?: { x: number; y: number }) => {
		const marker = boxes[own];
		const width = box.right - box.left, height = box.bottom - box.top, step = Math.min(width, height);
		const x = (marker.left + marker.right - width) / 2 - box.left, y = (marker.top + marker.bottom - height) / 2 - box.top;
		const around = [...(last ? [last] : [])];
		let far = limit;
		for (let ring = 0; ring < LABEL_RINGS; ring++) {
			const out = gap + ring * step;
			const right = marker.right + out - box.left, left = marker.left - out - width - box.left, below = marker.bottom + out - box.top, above = marker.top - out - height - box.top;
			around.push({ x, y: below }, { x: right, y }, { x: left, y }, { x, y: above }, { x: right, y: below }, { x: left, y: below }, { x: right, y: above }, { x: left, y: above });
			if (!ring) far = Math.max(far, Math.hypot(right, below), Math.hypot(left, below), Math.hypot(right, above), Math.hypot(left, above));
		}
		// Where the page drew it is always a place. Drawn partly outside the map, it is moved in as little as that takes.
		const home = { x: Math.max(map.left - box.left, Math.min(0, map.right - box.right)), y: Math.max(map.top - box.top, Math.min(0, map.bottom - box.bottom)) };
		const tries = [...around.slice(0, last ? 1 : 0), home, ...around.slice(last ? 1 : 0)].filter((move) => move === home || (Math.hypot(move.x, move.y) <= far
			&& box.left + move.x >= map.left && box.right + move.x <= map.right && box.top + move.y >= map.top && box.bottom + move.y <= map.bottom));
		// Only what a try can reach is compared with each try.
		const reach = { ...box };
		for (const move of tries) { reach.left = Math.min(reach.left, box.left + move.x); reach.right = Math.max(reach.right, box.right + move.x); reach.top = Math.min(reach.top, box.top + move.y); reach.bottom = Math.max(reach.bottom, box.bottom + move.y); }
		const near = boxes.filter((other, which) => which !== own && touches(other, reach, gap)), names = kept.filter((other) => touches(other, reach, gap));
		let best = tries[0], least = Infinity;
		for (const move of tries) {
			const left = box.left + move.x, top = box.top + move.y, right = left + width, bottom = top + height;
			let cost = (width * height - covered(left, top, right, bottom, area, 0)) * OUTSIDE;
			for (let which = 0; which < near.length && cost < least; which++) cost += covered(left, top, right, bottom, near[which], gap) * ON_BOX;
			for (let which = 0; which < names.length && cost < least; which++) cost += covered(left, top, right, bottom, names[which], gap);
			if (cost < least) { best = move; least = cost; }
			if (least <= FREE) break;
		}
		return { move: best, least };
	};
	for (const index of order) {
		const { box, own, last, compact } = labels[index];
		if (!box || placed[index]) continue;
		const small = compact && (compact.left !== box.left || compact.top !== box.top || compact.right !== box.right || compact.bottom !== box.bottom) ? compact : null;
		// A compact label keeps its form with its place; the forms are chosen again when that place is lost.
		const held = small && last?.compact ? seek(small, own, last) : null;
		let found = held, form = small ?? box;
		if (!held || held.move !== last || held.least > FREE) {
			found = seek(box, own, last?.compact ? undefined : last); form = box;
			if (found.least > FREE && small) { found = held ?? seek(small, own); form = small; }
		}
		const { move, least } = found!;
		placed[index] = { x: move.x, y: move.y, crowded: least > FREE, ...(form === box ? {} : { compact: true as const }) };
		kept.push({ left: form.left + move.x, top: form.top + move.y, right: form.right + move.x, bottom: form.bottom + move.y });
	}
	return placed;
}
