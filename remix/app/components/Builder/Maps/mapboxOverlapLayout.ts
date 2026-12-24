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
	/** Indexes into the markers given, ascending: the page's point order. */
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
export function overlapSets(markers: readonly OverlapMarker[], { gap, fixed }: {
	/** The clear space between grid cells. */
	gap: number;
	/** The size of the fixed marker that stands for these members. */
	fixed: (members: number[]) => OverlapSize;
}): OverlapSet[] {
	let groups: { members: number[]; box: OverlapBox; set?: OverlapSet }[] = markers.map((marker, index) => ({ members: [index], box: around(marker.x, marker.y, marker) }));
	for (;;) {
		const own = groups, joined = new Map<number, number[]>();
		connected(own.map(({ box }) => box)).forEach((root, index) => { const parts = joined.get(root); if (parts) parts.push(index); else joined.set(root, [index]); });
		if (joined.size === own.length) return own.flatMap(({ set }) => set ?? []);
		groups = [...joined.values()].map((parts) => {
			if (parts.length === 1) return own[parts[0]];
			const members = parts.flatMap((part) => own[part].members).sort((a, b) => a - b);
			const set = makeSet(members, markers, gap, fixed(members));
			return { members, box: set.box, set };
		}).sort((a, b) => a.members[0] - b.members[0]);
	}
}

/** Gives each set's grid a place where it covers nothing and lies in the area
 * that shows. The selected set chooses first, then the smaller ones. */
export function placeOverlapGrids(sets: readonly OverlapSet[], markers: readonly OverlapMarker[], { area, gap, tie, selected, last }: {
	/** The part of the map a grid may use. */
	area: OverlapBox;
	/** The clear space around a grid. */
	gap: number;
	/** From the fixed marker's edge to its grid. */
	tie: number;
	selected?: (set: OverlapSet) => boolean;
	/** The side this set had; it stays there while it fits, so a small pan never makes it jump. */
	last?: (set: OverlapSet) => OverlapSide | undefined;
}): PlacedOverlapSet[] {
	const grouped = new Set(sets.flatMap(({ members }) => members));
	const taken = [...sets.map(({ box }) => box), ...markers.flatMap((marker, index) => (grouped.has(index) ? [] : around(marker.x, marker.y, marker)))].filter((box) => touches(box, area, gap));
	const find = (set: OverlapSet): PlacedOverlapSet => {
		const { x, y, box, grid } = set, fixed = { width: box.right - box.left, height: box.bottom - box.top };
		const none: PlacedOverlapSet = { ...set, side: 'none', shift: 0, place: null };
		if (grid.width > area.right - area.left || grid.height > area.bottom - area.top) return none;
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
