import { overlapSets, type OverlapSet, type OverlapSize } from './mapboxOverlapLayout';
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
	moved: boolean; held: boolean;
};
type Drawn = { pin: Pin; root: HTMLElement; button: HTMLButtonElement; count: HTMLElement; name: HTMLElement; host: HTMLElement; grid: HTMLElement; members: Marker[]; sizeKey: string };

const GAP = 4, TIE = 12, TARGET = 44;

/** The looks sit in :where(), so any page rule on these classes wins. */
export const overlapStyles = `
	.tt-map-overlap { width: max-content; pointer-events: none; }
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
	.tt-map-overlap-grid { pointer-events: auto; cursor: default; }
	[data-side="right"] > .tt-map-overlap-grid { left: calc(100% + ${TIE}px); }
	[data-side="left"] > .tt-map-overlap-grid { right: calc(100% + ${TIE}px); }
	[data-side="above"] > .tt-map-overlap-grid { bottom: calc(100% + ${TIE}px); }
	.tt-map-overlap-grid > [data-tt-map-point] { position: absolute !important; left: var(--tt-map-overlap-x) !important; top: var(--tt-map-overlap-y) !important; transform: translate(-50%, -50%) !important; width: max-content; max-width: var(--tt-map-overlap-max); }
	:where(.tt-map-overlap-face) { display: block; box-sizing: border-box; min-width: 28px; max-width: min(240px, var(--tt-map-overlap-max)); padding: 4px 9px; border-radius: 14px; background: var(--tt-ink, #16161a); color: var(--tt-card, #fff); box-shadow: 0 0 0 2px var(--tt-card, #fff); font: 600 13px/20px system-ui, sans-serif; font-variant-numeric: tabular-nums; text-align: center; text-wrap: balance; overflow-wrap: anywhere; }
	:where(.tt-map-overlap-marker:focus-visible) > :where(.tt-map-overlap-face) { outline: 2px solid var(--tt-accent, hotpink); outline-offset: 3px; }
	:where(.tt-map-overlap-tie) { background: var(--tt-ink, #16161a); }
	:where(.tt-map-overlap-grid) { border-radius: var(--tt-radius-sm, 8px); background: color-mix(in srgb, var(--tt-card, #fff) 90%, transparent); box-shadow: 0 0 0 1px var(--tt-border, #e0e0e0); }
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
export function createMapboxOverlap({ map, gl, scale, padding, onChange }: {
	map: any; gl: any;
	/** The marker scale at the map's present zoom. */
	scale: () => number;
	padding: () => unknown;
	onChange: (sets: ShownOverlap[]) => void;
}) {
	const container = map.getContainer() as HTMLElement, document = container.ownerDocument, view = document.defaultView!;
	let markers: Marker[] = [], known = new Map<HTMLElement, Marker>(), drawn = new Map<string, Drawn>();
	const fixedSizes = new Map<string, OverlapSize>();
	const visuals = new WeakMap<Element, Marker>(), buttons = new WeakMap<Element, Drawn>();
	let frame: number | null = null, camera = '', shown = '';

	const cameraNow = () => [map.getZoom?.(), map.getBearing?.(), map.getPitch?.()].join();
	const schedule = () => { if (frame === null) frame = view.requestAnimationFrame(() => { frame = null; layout(); }); };
	// Panning moves a set and its markers as one, so sets only change when it ends.
	const onMove = () => { if (cameraNow() !== camera) schedule(); };

	const observer = new view.ResizeObserver((entries) => {
		let changed = false;
		for (const { target } of entries) {
			const size = { width: (target as HTMLElement).offsetWidth, height: (target as HTMLElement).offsetHeight };
			const differs = (old?: OverlapSize) => !old || old.width !== size.width || old.height !== size.height;
			const set = buttons.get(target), marker = visuals.get(target);
			if (set) {
				if (!set.root.isConnected) continue;
				changed ||= differs(fixedSizes.get(set.sizeKey));
				fixedSizes.set(set.sizeKey, size);
			} else if (marker?.anchor.isConnected) {
				if (!marker.held) { changed ||= differs(marker.free); marker.free = size; }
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
		const pin: Pin = new gl.Marker({ element: root }).setLngLat(at).addTo(map);
		// The SDK names every marker as an image; this one holds real controls.
		for (const attribute of ['role', 'aria-label', 'tabindex']) root.removeAttribute(attribute);
		const set: Drawn = { pin, root, button, count, name, host, grid, members: [], sizeKey: '' };
		button.addEventListener('click', (event) => {
			// A page's own step in the template replaces the zoom.
			if ((event.target as Element).closest('[data-tt-action]')) return;
			const bounds = new gl.LngLatBounds();
			for (const { pin: member } of set.members) bounds.extend(member.getLngLat());
			const still = view.matchMedia('(prefers-reduced-motion: reduce)').matches;
			map.fitBounds(bounds, { padding: padding(), maxZoom: Math.min(22, map.getZoom() + 3), linear: true, duration: still ? 0 : 300 });
		});
		buttons.set(button, set);
		return set;
	};

	const draw = (set: Drawn, { cell, columns, grid, side, shift }: OverlapSet, members: Marker[], at: unknown, width: number) => {
		set.pin.setLngLat(at);
		const total = members.length;
		const ranks = members.map(({ anchor }) => anchor.style.zIndex).filter(Boolean).map(Number);
		set.root.style.zIndex = ranks.length ? String(Math.max(...ranks)) : '';
		set.root.setAttribute('data-side', side);
		set.root.style.setProperty('--tt-map-overlap-max', `${width}px`);
		if (set.count.textContent !== String(total)) {
			set.count.textContent = String(total);
			set.name.textContent = ` ${total} markers here`;
			set.grid.setAttribute('aria-label', `${total} markers`);
		}
		Object.assign(set.grid.style, { width: `${grid.width}px`, height: `${grid.height}px` },
			side === 'above' ? { left: `calc(50% - ${grid.width / 2 - shift}px)`, top: '' } : { left: '', top: `calc(50% - ${grid.height / 2 - shift}px)` });
		members.forEach((marker, index) => {
			move(set.grid, marker.anchor, set.grid.children[index] === marker.anchor ? marker.anchor.nextSibling : set.grid.children[index] ?? null);
			marker.anchor.style.setProperty('--tt-map-overlap-x', `${GAP / 2 + (index % columns + 0.5) * cell.width}px`);
			marker.anchor.style.setProperty('--tt-map-overlap-y', `${GAP / 2 + (Math.floor(index / columns) + 0.5) * cell.height}px`);
			if (!marker.held) place(marker, true);
		});
		set.members = members;
		const sizeKey = members.map(({ key }) => key).join('\n');
		if (set.sizeKey !== sizeKey) {
			set.sizeKey = sizeKey;
			observer.unobserve(set.button); observer.observe(set.button);
		}
	};

	function layout() {
		camera = cameraNow();
		// Read before anything is written: the browser then lays out once.
		const viewport = { width: container.clientWidth, height: container.clientHeight };
		const factor = scale();
		// A marker that draws nothing, or is not measured yet, covers nothing.
		const present = markers.filter(({ free }) => free && free.width > 0 && free.height > 0);
		const scaled = (size: OverlapSize) => ({ width: size.width * factor, height: size.height * factor });
		const sets = overlapSets(present.map(({ pin, free, cell }) => {
			const { x, y } = map.project(pin.getLngLat());
			return { x, y, ...scaled(free!), ...(cell ? { cell: scaled(cell) } : {}) };
		}), {
			viewport, gap: GAP, tie: TIE,
			fixed: (members) => fixedSizes.get(members.map((index) => present[index].key).join('\n')) ?? { width: TARGET, height: TARGET }
		});
		const next = new Map<string, Drawn>(), inSet = new Set<Marker>();
		for (const set of sets) {
			const members = set.members.map((index) => present[index]);
			for (const marker of members) inSet.add(marker);
			const at = map.unproject([set.x, set.y]);
			const kept = drawn.get(members[0].key) ?? create(at);
			next.set(members[0].key, kept);
			draw(kept, set, members, at, viewport.width);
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
		report();
	}
	const retire = (set: Drawn) => {
		const focused = set.button.contains(document.activeElement);
		observer.unobserve(set.button);
		set.pin.remove();
		if (focused) set.members[0]?.anchor.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
	};
	const report = () => {
		const sets = [...drawn].map(([key, { members, host }]) => ({ key, members: members.map((marker) => marker.key), host }));
		const signature = JSON.stringify(sets.map(({ members }) => members));
		if (signature === shown) return;
		shown = signature;
		onChange(sets);
	};

	map.on('move', onMove);
	map.on('moveend', schedule);
	return {
		/** The map's points changed: the pins as drawn, in point order. */
		update(points: { key: string; pin: Pin }[]) {
			const now = new Map<HTMLElement, Marker>();
			markers = points.map(({ key, pin }) => {
				const anchor = pin.getElement();
				let marker = known.get(anchor);
				if (!marker) {
					const visual = mapboxMarkerVisual(anchor);
					marker = { key, pin, anchor, visual, home: anchor.parentElement!, moved: false, held: false };
					visuals.set(visual, marker);
					observer.observe(visual);
				}
				Object.assign(marker, { key, pin });
				now.set(anchor, marker);
				return marker;
			});
			for (const [anchor, marker] of known) if (!now.has(anchor)) observer.unobserve(marker.visual);
			known = now;
			// Keeps a raised set under the map's own controls.
			map.getCanvasContainer().style.isolation = 'isolate';
			// Sizes of sets that are gone. Those on screen are measured again.
			if (fixedSizes.size > 1000) fixedSizes.clear();
			schedule();
		},
		refresh: schedule,
		destroy() {
			if (frame !== null) view.cancelAnimationFrame(frame);
			map.off?.('move', onMove); map.off?.('moveend', schedule);
			let before: ChildNode | null = null;
			for (const marker of [...markers].reverse()) { if (marker.held) goHome(marker, before); before = marker.anchor; }
			observer.disconnect();
			map.getCanvasContainer().style.isolation = '';
			for (const set of drawn.values()) set.pin.remove();
			drawn.clear();
			onChange([]);
		}
	};
}
export type MapboxOverlap = ReturnType<typeof createMapboxOverlap>;
