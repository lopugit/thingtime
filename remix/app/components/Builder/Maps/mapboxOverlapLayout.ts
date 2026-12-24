/** Where markers go when a map may not draw one over another
 * (`markerOverlap: "group"`). Pure screen geometry: no DOM and no SDK, and the
 * same input always gives the same sets in the same order. */

export type OverlapSize = { width: number; height: number };
/** One marker as drawn: its centre on the screen and its size. */
export type OverlapMarker = OverlapSize & { x: number; y: number; /** Its size in a grid, when that differs. */ cell?: OverlapSize };
export type OverlapSide = 'right' | 'left' | 'above';
type Box = { left: number; top: number; right: number; bottom: number };
/** Markers that share one fixed marker at x, y and a grid beside it. */
export type OverlapSet = {
	/** Indexes into the markers given, ascending: the page's point order. */
	members: number[];
	x: number;
	y: number;
	columns: number;
	rows: number;
	cell: OverlapSize;
	grid: OverlapSize;
	side: OverlapSide;
	/** How far the grid slides along its marker to stay on the map. */
	shift: number;
	box: Box;
};
export type OverlapOptions = {
	viewport: OverlapSize;
	/** The clear space kept between two drawn boxes, and between grid cells. */
	gap: number;
	/** From the fixed marker's edge to its grid. */
	tie: number;
	/** The size of the fixed marker that stands for these members. */
	fixed: (members: number[]) => OverlapSize;
};

export const overlapGridShape = (count: number) => {
	const columns = Math.ceil(Math.sqrt(count));
	return { columns, rows: Math.ceil(count / columns) };
};

/** Slides a span of `size` around `centre` into 0..limit, never off its marker. */
const slide = (centre: number, size: number, marker: number, limit: number) => {
	const start = centre - size / 2;
	const wanted = size > limit ? (limit - size) / 2 : Math.max(0, Math.min(limit - size, start));
	const reach = Math.max(0, (size - marker) / 2);
	return Math.max(-reach, Math.min(reach, wanted - start));
};

function placeSet(members: number[], markers: readonly OverlapMarker[], { viewport, gap, tie, fixed }: OverlapOptions): OverlapSet {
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
	const grid = { width: columns * cell.width + gap, height: rows * cell.height + gap };
	const marker = fixed(members);
	const half = { width: marker.width / 2, height: marker.height / 2 };
	const reach = half.width + tie + grid.width;
	const side: OverlapSide = x + reach <= viewport.width ? 'right' : x - reach >= 0 ? 'left' : 'above';
	const shift = side === 'above' ? slide(x, grid.width, marker.width, viewport.width) : slide(y, grid.height, marker.height, viewport.height);
	const box = side === 'above' ? {
		left: Math.min(x - half.width, x + shift - grid.width / 2), right: Math.max(x + half.width, x + shift + grid.width / 2),
		top: y - half.height - tie - grid.height, bottom: y + half.height
	} : {
		left: side === 'left' ? x - reach : x - half.width, right: side === 'left' ? x + half.width : x + reach,
		top: Math.min(y - half.height, y + shift - grid.height / 2), bottom: Math.max(y + half.height, y + shift + grid.height / 2)
	};
	return { members, x, y, columns, rows, cell, grid, side, shift, box };
}

/** For each box, the lowest index of the boxes it is connected to by overlap. */
function connected(boxes: readonly Box[], gap: number): number[] {
	const parent = boxes.map((_, index) => index);
	const root = (index: number) => {
		while (parent[index] !== index) index = parent[index] = parent[parent[index]];
		return index;
	};
	const order = parent.slice().sort((a, b) => boxes[a].left - boxes[b].left || a - b);
	let open: number[] = [];
	for (const index of order) {
		const box = boxes[index];
		open = open.filter((other) => boxes[other].right + gap > box.left);
		for (const other of open) {
			if (boxes[other].top >= box.bottom + gap || box.top >= boxes[other].bottom + gap) continue;
			const a = root(index), b = root(other);
			parent[Math.max(a, b)] = Math.min(a, b);
		}
		open.push(index);
	}
	return parent.map((_, index) => root(index));
}

/** The sets of two or more, ordered by their first member. Every marker that is
 * in no set stays where it is. Joining repeats until no two boxes touch: each
 * round leaves fewer boxes, so it ends. */
export function overlapSets(markers: readonly OverlapMarker[], options: OverlapOptions): OverlapSet[] {
	let groups = markers.map((_, index) => [index]);
	let sets: (OverlapSet | null)[] = groups.map(() => null);
	for (;;) {
		const own = groups, placed = sets;
		const boxes = own.map(([first], index): Box => {
			const set = placed[index], marker = markers[first];
			return set ? set.box : { left: marker.x - marker.width / 2, right: marker.x + marker.width / 2, top: marker.y - marker.height / 2, bottom: marker.y + marker.height / 2 };
		});
		const roots = connected(boxes, options.gap);
		const joined = new Map<number, number[]>();
		roots.forEach((root, index) => { const parts = joined.get(root); if (parts) parts.push(index); else joined.set(root, [index]); });
		if (joined.size === own.length) return placed.filter((set): set is OverlapSet => !!set);
		const next = [...joined.values()].map((parts) => {
			const members = parts.length === 1 ? own[parts[0]] : parts.flatMap((part) => own[part]).sort((a, b) => a - b);
			return { members, set: parts.length === 1 ? placed[parts[0]] : placeSet(members, markers, options) };
		}).sort((a, b) => a.members[0] - b.members[0]);
		groups = next.map(({ members }) => members);
		sets = next.map(({ set }) => set);
	}
}
