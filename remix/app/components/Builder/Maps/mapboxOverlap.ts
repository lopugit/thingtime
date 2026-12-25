import { hiddenOverlapLabels, openOverlapGrid, overlapSets, placeOverlapGrids, type OverlapBox, type OverlapMarker, type OverlapSet, type OverlapSide, type OverlapSize, type PlacedOverlapSet } from './mapboxOverlapLayout';
import { mapboxMarkerVisual } from './mapboxOverlay';

type Pin = { getElement: () => HTMLElement; getLngLat: () => unknown; setLngLat: (at: unknown) => Pin; addTo: (map: unknown) => Pin; remove: () => void };
/** One set on the map: its members' point keys in grid order, and the element
 * inside the fixed marker that an authored template draws into. */
export type ShownOverlap = { key: string; members: string[]; host: HTMLElement };
type Marker = {
	key: string; pin: Pin; anchor: HTMLElement; visual: HTMLElement; home: HTMLElement;
	/** Unscaled size on the map, and in a grid, where a page may style it apart. */
	free?: OverlapSize; cell?: OverlapSize;
	/** The next measurement is the first one in the place it was just moved to. */
	moved: boolean; held: boolean; selected: boolean;
	/** Its place among all markers in a grid. */
	order: number;
	/** The element the page marked as its label, and where that lies on the map:
	 * unscaled, from the marker's centre. */
	labelNode: Element | null; label?: OverlapSize & { x: number; y: number };
};
type Drawn = { pin: Pin; root: HTMLElement; button: HTMLButtonElement; count: HTMLElement; name: HTMLElement; host: HTMLElement; grid: HTMLElement; members: Marker[]; sizeKey: string; side: OverlapSide; /** Its side before the map began to zoom. */ last: OverlapSide };

const GAP = 4, TIE = 12, TARGET = 44;

/** The looks sit in :where(), so any page rule on these classes wins. */
export const overlapStyles = `
	.tt-map-overlap { width: max-content; pointer-events: none !important; }
	.tt-map-overlap:is(:hover, :focus-within), .tt-map-overlap-grid > [data-tt-map-point]:is(:hover, :focus-within) { z-index: 9999 !important; }
	button.tt-map-overlap-marker { display: grid; place-items: center; min-width: ${TARGET}px; min-height: ${TARGET}px; margin: 0; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; pointer-events: auto; position: relative; }
	button.tt-map-overlap-marker:focus-visible { outline: none; }
	.tt-map-overlap-content:empty, .tt-map-overlap-content:not(:empty) + .tt-map-overlap-count { display: none; }
	.tt-map-overlap-name { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.tt-map-overlap-tie, .tt-map-overlap-grid { position: absolute; }
	.tt-map-overlap-tie { pointer-events: none; }
	[data-side="right"] > .tt-map-overlap-tie { left: 50%; top: 50%; width: calc(50% + ${TIE}px); height: var(--tt-map-overlap-tie-width, 2px); translate: 0 -50%; }
	[data-side="left"] > .tt-map-overlap-tie { right: 50%; top: 50%; width: calc(50% + ${TIE}px); height: var(--tt-map-overlap-tie-width, 2px); translate: 0 -50%; }
	[data-side="above"] > .tt-map-overlap-tie { left: 50%; bottom: 50%; height: calc(50% + ${TIE}px); width: var(--tt-map-overlap-tie-width, 2px); translate: -50% 0; }
	[data-side="below"] > .tt-map-overlap-tie { left: 50%; top: 50%; height: calc(50% + ${TIE}px); width: var(--tt-map-overlap-tie-width, 2px); translate: -50% 0; }
	.tt-map-overlap-grid { pointer-events: auto; cursor: default; }
	/* Opened by a press: over the other markers, and scrolling where the map drags. */
	.tt-map-overlap.tt-map-overlap[data-side="open"] { z-index: 10000 !important; }
	[data-side="open"] > .tt-map-overlap-tie { display: none; }
	[data-side="open"] > .tt-map-overlap-grid { overscroll-behavior: contain; touch-action: pan-x pan-y; }
	/* No room: the members stay drawn, so they keep their size and state. */
	[data-side="none"] > :is(.tt-map-overlap-tie, .tt-map-overlap-grid) { visibility: hidden; left: 0; top: 0; }
	[data-side="right"] > .tt-map-overlap-grid { left: calc(100% + ${TIE}px); }
	[data-side="left"] > .tt-map-overlap-grid { right: calc(100% + ${TIE}px); }
	[data-side="above"] > .tt-map-overlap-grid { bottom: calc(100% + ${TIE}px); }
	[data-side="below"] > .tt-map-overlap-grid { top: calc(100% + ${TIE}px); }
	.tt-map-overlap-grid > [data-tt-map-point] { position: absolute !important; left: var(--tt-map-overlap-x) !important; top: var(--tt-map-overlap-y) !important; transform: translate(-50%, -50%) !important; width: max-content; max-width: var(--tt-map-overlap-max); }
	:where(.tt-map-overlap-face) { display: block; box-sizing: border-box; min-width: 28px; max-width: min(240px, var(--tt-map-overlap-max)); padding: 4px 9px; border-radius: 14px; background: var(--tt-ink, #16161a); color: var(--tt-card, #fff); box-shadow: 0 0 0 2px var(--tt-card, #fff); font: 600 13px/20px system-ui, sans-serif; font-variant-numeric: tabular-nums; text-align: center; text-wrap: balance; overflow-wrap: anywhere; }
	:where(.tt-map-overlap-marker:focus-visible) > :where(.tt-map-overlap-face) { outline: 2px solid var(--tt-accent, hotpink); outline-offset: 3px; }
	:where(.tt-map-overlap-tie) { background: var(--tt-ink, #16161a); }
	:where(.tt-map-overlap-grid) { border-radius: var(--tt-radius-sm, 8px); background: color-mix(in srgb, var(--tt-card, #fff) 90%, transparent); box-shadow: 0 0 0 1px var(--tt-border, #e0e0e0); }
	:where([data-side="open"]) > :where(.tt-map-overlap-grid) { background: var(--tt-card, #fff); box-shadow: 0 0 0 1px var(--tt-border, #e0e0e0), 0 8px 24px rgb(0 0 0 / 0.24); }
	:where(.tt-map-overlap-grid:focus) { outline: none; }
	:where(.tt-map-overlap-grid:focus-visible) { outline: 2px solid var(--tt-accent, hotpink); outline-offset: 2px; }
`;

/** Marks, in a marker, the label that markerOverlapLabels "hide" may hide. */
const LABEL = 'data-tt-map-overlap-label';
/** Clipped, so it is neither drawn nor pressed and still names its marker. */
export const overlapLabelStyles = `
	[data-tt-map-point]:is([data-label="hidden"], [data-label="selected"]) :is([${LABEL}], [${LABEL}] *) { pointer-events: none !important; }
	[data-tt-map-point][data-label="hidden"]:not(:hover, :focus-within) [${LABEL}] { clip-path: inset(50%) !important; }
	[data-tt-map-point][data-label="selected"], .tt-map-overlap[data-selected-label] { z-index: 9998 !important; }
	[data-tt-map-point][data-label]:is(:hover, :focus-within) { z-index: 9999 !important; }
`;

/** Moves an element that may hold a playing video, a draft or the focus. */
function move(parent: HTMLElement, node: HTMLElement, before: ChildNode | null) {
	if (node.parentNode === parent && node.nextSibling === before) return;
	const { activeElement } = node.ownerDocument;
	const holder = parent as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void };
	if (holder.moveBefore && node.isConnected && parent.isConnected) holder.moveBefore(node, before);
	else parent.insertBefore(node, before);
	if (activeElement && node.contains(activeElement) && node.ownerDocument.activeElement !== activeElement) (activeElement as HTMLElement).focus?.({ preventScroll: true });
}

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** Keeps the markers of one map from covering each other (markerOverlap
 * "group"). It moves the SDK's own marker elements between the map and a grid
 * and never makes one again, so what they show keeps its state. */
export function createMapboxOverlap({ map, gl, scale, padding, area, slotted, labels, onChange }: {
	map: any; gl: any;
	/** The marker scale at a zoom, or at the map's present one. */
	scale: (zoom?: number) => number;
	padding: () => unknown;
	/** What the page keeps clear at each edge of the map; a grid stays inside. */
	area: () => { top: number; right: number; bottom: number; left: number };
	/** Whether a template draws the fixed marker; without one it shows only the count. */
	slotted: () => boolean;
	/** Whether labels give way to what they would cover. */
	labels: () => boolean;
	/** Draws what each set shows before it returns: the button is measured next. */
	onChange: (sets: ShownOverlap[]) => void;
}) {
	const container = map.getContainer() as HTMLElement, document = container.ownerDocument, view = document.defaultView!;
	let markers: Marker[] = [], known = new Map<HTMLElement, Marker>(), drawn = new Map<string, Drawn>();
	const fixedSizes = new Map<string, OverlapSize>();
	const visuals = new WeakMap<Element, Marker>(), buttons = new WeakMap<Element, Drawn>();
	let frame: number | null = null, camera = '', shown = '', measuredFor = 0;
	/** The set a person opened, and what lies over the map (null: measure again). */
	let open: Drawn | null = null, controls: OverlapBox[] | null = null;
	let zooming = false;

	const cameraNow = () => [map.getZoom?.(), map.getBearing?.(), map.getPitch?.()].join();
	const schedule = () => { if (frame === null) frame = view.requestAnimationFrame(() => { frame = null; layout(); }); };
	// Panning moves a set and its markers as one, so sets only change when it ends.
	const onMove = () => { close(); if (cameraNow() !== camera) schedule(); };

	// While the map zooms only the fixed markers follow; the grids come back after it.
	const onZoomStart = () => { zooming = true; };
	const onMoveEnd = () => { zooming = false; schedule(); };

	// The map's own controls, and anything else in its element that takes presses.
	const watched = new WeakSet<Element>();
	const remeasureControls = () => { controls = null; schedule(); };
	const controlSizes = new view.ResizeObserver(remeasureControls), controlNodes = new view.MutationObserver(remeasureControls);
	controlSizes.observe(container);
	controlNodes.observe(container, { childList: true });
	const measureControls = () => {
		const outer = container.getBoundingClientRect(), ratio = outer.width / container.offsetWidth || 1, found: OverlapBox[] = [];
		for (const child of container.children) {
			if (child === map.getCanvasContainer()) continue;
			const own = child.classList.contains('mapboxgl-control-container');
			if (own && !watched.has(child)) { watched.add(child); controlNodes.observe(child, { childList: true, subtree: true }); }
			for (const node of own ? child.querySelectorAll('.mapboxgl-ctrl') : [child]) {
				if (!watched.has(node)) { watched.add(node); controlSizes.observe(node); }
				const { left, top, right, bottom } = node.getBoundingClientRect();
				if (right <= left || bottom <= top || view.getComputedStyle(node).pointerEvents === 'none') continue;
				const x = (at: number) => (at - outer.left) / ratio - container.clientLeft, y = (at: number) => (at - outer.top) / ratio - container.clientTop;
				found.push({ left: x(left), top: y(top), right: x(right), bottom: y(bottom) });
			}
		}
		return found;
	};

	const observer = new view.ResizeObserver((entries) => {
		let changed = false;
		for (const { target } of entries) {
			const size = { width: (target as HTMLElement).offsetWidth, height: (target as HTMLElement).offsetHeight };
			const differs = (old?: OverlapSize) => !old || old.width !== size.width || old.height !== size.height;
			const set = buttons.get(target), marker = visuals.get(target), owner = labelled.get(target);
			if (owner) changed = measureLabel(owner) || changed;
			else if (set) {
				// What it shows changed by itself, so other sets may show something else too.
				if (set.root.isConnected && differs(fixedSizes.get(set.sizeKey))) { fixedSizes.clear(); changed = true; }
			} else if (marker?.anchor.isConnected) {
				if (!marker.held) { changed ||= differs(marker.free); marker.free = size; changed = measureLabel(marker) || changed; }
				else {
					changed ||= differs(marker.cell ?? marker.free);
					// What it shows changed: its size on the map changed as much.
					if (!marker.moved && marker.cell && marker.free) marker.free = { width: marker.free.width + size.width - marker.cell.width, height: marker.free.height + size.height - marker.cell.height };
					marker.cell = size;
				}
				marker.moved = false;
			}
		}
		if (changed) schedule();
	});

	// Labels lie outside the footprint: they never change which markers form a set.
	const labelled = new WeakMap<Element, Marker>();
	/** Measures a label on the map, where its marker keeps it; says whether it changed. */
	const measureLabel = (marker: Marker) => {
		if (marker.held || !marker.labelNode) return false;
		const own = marker.visual.getBoundingClientRect(), box = marker.labelNode.getBoundingClientRect(), ratio = own.width / marker.visual.offsetWidth;
		const at = (value: number) => Math.round(value / ratio * 10) / 10, before = marker.label;
		marker.label = ratio > 0 && Number.isFinite(ratio) && box.width > 0 ? { x: at((box.left + box.right - own.left - own.right) / 2), y: at((box.top + box.bottom - own.top - own.bottom) / 2), width: at(box.width), height: at(box.height) } : undefined;
		return JSON.stringify(before) !== JSON.stringify(marker.label);
	};
	const findLabel = (marker: Marker) => {
		const node = labels() ? marker.visual.querySelector(`[${LABEL}]`) : null;
		if (node === marker.labelNode) return;
		if (marker.labelNode) observer.unobserve(marker.labelNode);
		marker.labelNode = node; marker.label = undefined;
		if (node) { labelled.set(node, marker); observer.observe(node); }
		else marker.anchor.removeAttribute('data-label');
		schedule();
	};
	const labelNodes = new view.MutationObserver((changes) => {
		for (const visual of new Set(changes.map(({ target }) => (target as Element).closest?.('[data-tt-map-marker-visual]')))) {
			const marker = visual && visuals.get(visual);
			if (marker) findLabel(marker);
		}
	});
	const placeLabels = (sets: PlacedOverlapSet[], present: Marker[], boxes: OverlapMarker[], factor: number) => {
		const cells = new Map<number, { x: number; y: number } | null>();
		for (const { members, place, columns, cell } of sets) members.forEach((member, index) => cells.set(member, place && { x: place.left + GAP / 2 + (index % columns + 0.5) * cell.width, y: place.top + GAP / 2 + (Math.floor(index / columns) + 0.5) * cell.height }));
		const around = ({ x, y }: { x: number; y: number }, { width, height }: OverlapSize): OverlapBox => ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 });
		const taken: OverlapBox[] = sets.flatMap(({ box, place }) => (place ? [box, place] : [box])), own = new Map<number, number>();
		boxes.forEach((box, index) => { if (!cells.has(index)) own.set(index, taken.push(around(box, box)) - 1); });
		const shown = present.map((marker, index) => ({ marker, index })).filter(({ marker }) => marker.labelNode).sort((a, b) => a.marker.order - b.marker.order);
		const hidden = hiddenOverlapLabels(shown.map(({ marker: { label, selected }, index }) => {
			// A label in a grid would cover that grid, so there it shows only on demand.
			const at = cells.has(index) ? (selected ? cells.get(index) : null) : boxes[index];
			return { always: selected, own: own.get(index), box: at && label ? around({ x: at.x + label.x * factor, y: at.y + label.y * factor }, { width: label.width * factor, height: label.height * factor }) : null };
		}), taken);
		shown.forEach(({ marker }, index) => {
			const state = marker.selected ? 'selected' : hidden[index] ? 'hidden' : 'shown';
			if (marker.anchor.getAttribute('data-label') !== state) marker.anchor.setAttribute('data-label', state);
		});
		for (const { root, members } of drawn.values()) root.toggleAttribute('data-selected-label', members.some(({ selected, labelNode }) => selected && labelNode));
	};

	const remeasure = () => { fixedSizes.clear(); schedule(); };
	const place = (marker: Marker, held: boolean) => {
		marker.held = held; marker.moved = true;
		// Observing again reports the size in the new place, without a forced layout.
		observer.unobserve(marker.visual); observer.observe(marker.visual);
	};
	const goHome = (marker: Marker, before: ChildNode | null) => {
		move(marker.home, marker.anchor, before);
		for (const name of ['--tt-map-overlap-x', '--tt-map-overlap-y']) marker.anchor.style.removeProperty(name);
		place(marker, false);
	};

	const create = (at: unknown): Drawn => {
		const make = <T extends HTMLElement>(tag: string, name: string, parent?: HTMLElement) => {
			const node = document.createElement(tag) as T;
			node.className = name;
			parent?.append(node);
			return node;
		};
		const root = make('div', 'tt-map-overlap');
		root.setAttribute('data-tt-map-overlap', '');
		const tie = make('span', 'tt-map-overlap-tie', root);
		tie.setAttribute('aria-hidden', 'true');
		const button = make<HTMLButtonElement>('button', 'tt-map-overlap-marker', root);
		button.type = 'button';
		const face = make('span', 'tt-map-overlap-face', button);
		const host = make('span', 'tt-map-overlap-content', face), count = make('span', 'tt-map-overlap-count', face);
		count.setAttribute('aria-hidden', 'true');
		// Read after what the template shows, so the spoken name holds the visible text.
		const name = make('span', 'tt-map-overlap-name', button);
		const grid = make('div', 'tt-map-overlap-grid', root);
		grid.setAttribute('role', 'group');
		// An open grid scrolls and is pressed without the map moving under it.
		for (const type of ['wheel', 'touchstart', 'touchmove', 'mousedown', 'dblclick', 'keydown']) {
			grid.addEventListener(type, (event) => { if (open?.grid === grid && (event as KeyboardEvent).key !== 'Escape') event.stopPropagation(); }, { passive: true });
		}
		const pin: Pin = new gl.Marker({ element: root }).setLngLat(at).addTo(map);
		// The SDK names every marker as an image; this one holds real controls.
		for (const attribute of ['role', 'aria-label', 'tabindex']) root.removeAttribute(attribute);
		const set: Drawn = { pin, root, button, count, name, host, grid, members: [], sizeKey: '', side: 'none', last: 'none' };
		button.addEventListener('click', (event) => {
			// A page's own step in the template replaces the zoom.
			if ((event.target as Element).closest('[data-tt-action]')) return;
			if (open === set) return close();
			const bounds = new gl.LngLatBounds();
			for (const { pin: member } of set.members) bounds.extend(member.getLngLat());
			const still = view.matchMedia('(prefers-reduced-motion: reduce)').matches;
			const zoom = map.getZoom(), closest = Math.min(22, map.getMaxZoom?.() ?? 22);
			// Only ever closer, and only where the markers come apart: in a small step
			// when that is enough. Otherwise the press shows them here.
			for (const maxZoom of [Math.min(closest, zoom + 3), closest]) {
				const options = { padding: padding(), maxZoom }, to = map.cameraForBounds(bounds, options)?.zoom ?? zoom;
				if (to > zoom + 0.01 && splits(set, to)) return void map.fitBounds(bounds, { ...options, linear: true, duration: still ? 0 : 300 });
			}
			if (set.side === 'none') { open = set; layout(); set.grid.scrollTop = 0; }
			set.grid.tabIndex = -1;
			set.grid.focus({ preventScroll: true });
		});
		buttons.set(button, set);
		observer.observe(button);
		return set;
	};

	/** Whether the markers of a set are no longer one set at a closer zoom. */
	const splits = ({ members, sizeKey }: Drawn, to: number) => {
		const factor = scale(to), closer = 2 ** (to - map.getZoom());
		const boxes = members.map(({ pin, free }) => {
			const { x, y } = map.project(pin.getLngLat());
			return { x: x * closer, y: y * closer, width: free!.width * factor, height: free!.height * factor };
		});
		const sets = overlapSets(boxes, { gap: GAP, fixed: ({ length }) => (length === members.length && fixedSizes.get(sizeKey)) || { width: TARGET, height: TARGET } });
		return sets[0]?.members.length !== members.length;
	};
	/** Closes the opened grid; focus inside it goes back to its fixed marker. */
	function close() {
		if (!open) return;
		const { grid, button } = open;
		if (grid.contains(document.activeElement)) button.focus({ preventScroll: true });
		open = null;
		schedule();
	}
	const onPress = (event: Event) => { if (open && !event.composedPath().includes(open.root)) close(); };
	const onKey = (event: KeyboardEvent) => { if (!open || event.key !== 'Escape' || event.defaultPrevented) return;
		// Inside the grid, Escape closes only the grid and not a dialog around the map.
		if (open.root.contains(event.target as Node)) event.preventDefault();
		close();
	};

	const sizeKeyOf = (members: Marker[]) => !slotted() ? String(members.length) : members.map(({ key }) => key).join('\n');
	const draw = (set: Drawn, placed: PlacedOverlapSet, members: Marker[], at: unknown, width: number, area: OverlapBox) => {
		const { cell, grid, side, shift, box } = placed;
		const opened = open === set ? openOverlapGrid(placed, { area, occupied: controls!, gap: GAP, tie: TIE }) : null, columns = opened?.columns ?? placed.columns;
		set.pin.setLngLat(at);
		const total = members.length;
		const ranks = members.map(({ anchor }) => anchor.style.zIndex).filter(Boolean).map(Number);
		set.root.style.zIndex = ranks.length ? String(Math.max(...ranks)) : '';
		const state = opened ? 'open' : side;
		if (set.root.getAttribute('data-side') !== state) {
			set.root.setAttribute('data-side', state);
			set.button.setAttribute('aria-expanded', String(state !== 'none'));
			set.grid.style.overflow = '';
		}
		set.side = side;
		if (!zooming) set.last = side;
		set.root.style.setProperty('--tt-map-overlap-max', `${width}px`);
		if (set.count.textContent !== String(total)) {
			set.count.textContent = String(total);
			set.name.textContent = ` ${total} markers here`;
			set.grid.setAttribute('aria-label', `${total} markers`);
		}
		if (opened) {
			set.grid.style.overflow = opened.scrolls.x ? 'auto' : opened.scrolls.y ? 'hidden auto' : '';
			const { left, top, right, bottom } = opened.place;
			Object.assign(set.grid.style, { width: `${right - left}px`, height: `${bottom - top}px`, left: `${left - box.left}px`, top: `${top - box.top}px` });
		} else Object.assign(set.grid.style, { width: `${grid.width}px`, height: `${grid.height}px` },
			side === 'none' ? { left: '', top: '' } : side === 'above' || side === 'below' ? { left: `calc(50% - ${grid.width / 2 - shift}px)`, top: '' } : { left: '', top: `calc(50% - ${grid.height / 2 - shift}px)` });
		members.forEach((marker, index) => {
			move(set.grid, marker.anchor, set.grid.children[index] === marker.anchor ? marker.anchor.nextSibling : set.grid.children[index] ?? null);
			marker.anchor.style.setProperty('--tt-map-overlap-x', `${GAP / 2 + (index % columns + 0.5) * cell.width}px`);
			marker.anchor.style.setProperty('--tt-map-overlap-y', `${GAP / 2 + (Math.floor(index / columns) + 0.5) * cell.height}px`);
			if (!marker.held) place(marker, true);
		});
		set.members = members;
		set.sizeKey = sizeKeyOf(members);
	};

	function layout() {
		camera = cameraNow();
		// Read before anything is written: the browser then lays out once.
		const viewport = { width: container.clientWidth, height: container.clientHeight };
		// A label may be as wide as the map; the limit only bounds memory.
		if (viewport.width !== measuredFor || fixedSizes.size > 1000) { fixedSizes.clear(); measuredFor = viewport.width; }
		const edge = area(), free: OverlapBox = { left: edge.left, top: edge.top, right: viewport.width - edge.right, bottom: viewport.height - edge.bottom };
		const sides = new Map([...drawn.values()].map(({ members, last }) => [members[0], { members, side: last }]));
		const occupied = controls ??= measureControls();
		const focused = [...drawn.values()].find(({ button, grid }) => button.contains(document.activeElement) || grid === document.activeElement)?.members[0];
		const factor = scale();
		// A marker that draws nothing, or is not measured yet, covers nothing.
		const present = markers.filter(({ free }) => free && free.width > 0 && free.height > 0);
		const scaled = (size: OverlapSize) => ({ width: size.width * factor, height: size.height * factor });
		const boxes = present.map(({ pin, free, cell }) => {
			const { x, y } = map.project(pin.getLngLat());
			return { x, y, ...scaled(free!), ...(cell ? { cell: scaled(cell) } : {}) };
		});
		const order = (a: number, b: number) => present[a].order - present[b].order;
		let placed: PlacedOverlapSet[];
		const keyOf = (members: number[]) => sizeKeyOf(members.map((index) => present[index]));
		// Every set starts at the usual size and takes its own once it is a result,
		// so the sets follow from what is drawn now, not from what was measured before.
		for (;;) {
			const own = new Set<string>();
			let sets: OverlapSet[], complete: boolean;
			for (;;) {
				sets = overlapSets(boxes, { gap: GAP, order, fixed: (members) => {
					const key = keyOf(members);
					return own.has(key) ? fixedSizes.get(key)! : { width: TARGET, height: TARGET };
				} });
				const keys = sets.map(({ members }) => keyOf(members));
				complete = keys.every((key) => fixedSizes.has(key));
				const other = complete ? keys.filter((key) => !own.has(key) && (fixedSizes.get(key)!.width !== TARGET || fixedSizes.get(key)!.height !== TARGET)) : [];
				if (!other.length) break;
				for (const key of other) own.add(key);
			}
			placed = placeOverlapGrids(sets, boxes, {
				area: free, occupied, gap: GAP, tie: TIE,
				selected: ({ members }) => members.some((index) => present[index].selected),
				last: ({ members }) => {
					const side = sides.get(present[members[0]]);
					return side && side.members.length === members.length && members.every((index, at) => present[index] === side.members[at]) ? side.side : undefined;
				},
				// Not a grid that holds the focus, as a draft someone is typing.
				waits: ({ members }) => zooming && !members.some((index) => present[index].anchor.contains(document.activeElement))
			});
			drawSets(placed, present, viewport.width, free);
			report();
			if (complete) break;
			// Their content is drawn now. Measured before the frame is painted.
			for (const { button, sizeKey } of drawn.values()) if (!fixedSizes.has(sizeKey)) fixedSizes.set(sizeKey, { width: button.offsetWidth, height: button.offsetHeight });
		}
		if (labels()) placeLabels(placed, present, boxes, factor);
		// Focus never stays on something that is gone or not shown.
		const { activeElement } = document;
		const hidden = [...drawn.values()].find((set) => set !== open && set.side === 'none' && (set.grid.contains(activeElement) || (focused && !container.contains(activeElement) && set.members.includes(focused))));
		if (hidden) hidden.button.focus({ preventScroll: true });
		else if (focused && !container.contains(activeElement)) (drawn.get(focused.key)?.button ?? focused.anchor.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true });
	}
	const drawSets = (sets: PlacedOverlapSet[], present: Marker[], width: number, area: OverlapBox) => {
		const next = new Map<string, Drawn>(), inSet = new Set<Marker>();
		for (const set of sets) {
			const members = set.members.map((index) => present[index]);
			for (const marker of members) inSet.add(marker);
			const at = map.unproject([set.x, set.y]);
			const kept = drawn.get(members[0].key) ?? create(at);
			next.set(members[0].key, kept);
			draw(kept, set, members, at, width, area);
		}
		// Back on the map in point order, so Tab and stacking stay as they were.
		let before: ChildNode | null = null;
		for (const marker of [...markers].reverse()) {
			if (inSet.has(marker)) {
				const root = next.get(marker.key)?.root;
				if (root) { move(marker.home, root, before); before = root; }
				continue;
			}
			if (marker.held) goHome(marker, before);
			before = marker.anchor;
		}
		for (const [key, set] of drawn) if (!next.has(key)) retire(set);
		drawn = next;
	};
	const retire = (set: Drawn) => { if (open === set) open = null; observer.unobserve(set.button); set.pin.remove(); };
	const report = () => {
		const sets = [...drawn].map(([key, { members, host }]) => ({ key, members: members.map((marker) => marker.key), host }));
		const signature = JSON.stringify(sets.map(({ members }) => members));
		if (signature === shown) return;
		shown = signature;
		onChange(sets);
	};

	map.on('move', onMove);
	map.on('moveend', onMoveEnd);
	map.on('zoomstart', onZoomStart);
	document.addEventListener('pointerdown', onPress, true);
	document.addEventListener('keydown', onKey);
	return {
		/** The map's points changed: the pins as drawn, in point order. */
		update(points: { key: string; pin: Pin; selected?: boolean; order?: number }[]) {
			const now = new Map<HTMLElement, Marker>();
			markers = points.map(({ key, pin, selected = false, order }, index) => {
				const anchor = pin.getElement();
				let marker = known.get(anchor);
				if (!marker) {
					const visual = mapboxMarkerVisual(anchor);
					marker = { key, pin, anchor, visual, home: anchor.parentElement!, moved: false, held: false, selected, order: index, labelNode: null };
					visuals.set(visual, marker);
					observer.observe(visual);
				}
				Object.assign(marker, { key, pin, selected, order: order ?? index });
				if (labels()) labelNodes.observe(marker.visual, { childList: true, subtree: true, attributes: true, attributeFilter: [LABEL] });
				findLabel(marker);
				now.set(anchor, marker);
				return marker;
			});
			for (const [anchor, marker] of known) if (!now.has(anchor)) { observer.unobserve(marker.visual); if (marker.labelNode) observer.unobserve(marker.labelNode); }
			known = now;
			// Keeps a raised set under the map's own controls.
			map.getCanvasContainer().style.isolation = 'isolate';
			remeasure();
		},
		/** What the fixed markers show may have changed. */
		remeasure,
		refresh: schedule,
		destroy() {
			if (frame !== null) view.cancelAnimationFrame(frame);
			map.off?.('move', onMove); map.off?.('moveend', onMoveEnd); map.off?.('zoomstart', onZoomStart);
			document.removeEventListener('pointerdown', onPress, true); document.removeEventListener('keydown', onKey);
			controlSizes.disconnect(); controlNodes.disconnect();
			let before: ChildNode | null = null;
			for (const marker of [...markers].reverse()) { if (marker.held) goHome(marker, before); before = marker.anchor; }
			observer.disconnect(); labelNodes.disconnect();
			for (const { anchor } of markers) anchor.removeAttribute('data-label');
			map.getCanvasContainer().style.isolation = '';
			for (const set of drawn.values()) set.pin.remove();
			drawn.clear();
			onChange([]);
		}
	};
}
export type MapboxOverlap = ReturnType<typeof createMapboxOverlap>;
