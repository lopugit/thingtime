import { hiddenOverlapLabels, openOverlapGrid, overlapSets, placeOverlapGrids, placeOverlapLabels, type OverlapBox, type OverlapMarker, type OverlapSet, type OverlapSide, type OverlapSize, type PlacedOverlapSet } from './mapboxOverlapLayout';
import { mapboxMarkerVisual } from './mapboxOverlay';

type Pin = { getElement: () => HTMLElement; getLngLat: () => unknown; setLngLat: (at: unknown) => Pin; addTo: (map: unknown) => Pin; remove: () => void };
/** One set on the map: its members' point keys in grid order, and the element
 * inside the fixed marker that an authored template draws into. */
export type ShownOverlap = { key: string; members: string[]; host: HTMLElement };
/** A marker has a label, and so has the fixed marker of a set. */
type Labelled = {
	/** The element the page marked as the label, and where the page drew it:
	 * unscaled, from the centre of what it belongs to. */
	labelNode: Element | null; label?: OverlapSize & { x: number; y: number };
	/** The same for its compact form, which of the two it is drawn in, whether
	 * both must be measured again, and whether they were since it got a place. */
	small?: OverlapSize & { x: number; y: number }; compact?: boolean; stale?: boolean; fresh?: boolean;
	/** How far "place" moved it from there, unscaled, the page's own translate
	 * that the move is added to, and the line to its marker. */
	shift?: { x: number; y: number }; base?: string; tie?: HTMLElement;
};
type Marker = Labelled & {
	key: string; pin: Pin; anchor: HTMLElement; visual: HTMLElement; home: HTMLElement;
	/** Unscaled size on the map, and in a grid, where a page may style it apart. */
	free?: OverlapSize; cell?: OverlapSize;
	/** The next measurement is the first one in the place it was just moved to. */
	moved: boolean; held: boolean; selected: boolean;
	/** Its place among all markers in a grid. */
	order: number;
};
type Drawn = Labelled & { pin: Pin; root: HTMLElement; button: HTMLButtonElement; count: HTMLElement; name: HTMLElement; host: HTMLElement; grid: HTMLElement; members: Marker[]; sizeKey: string; side: OverlapSide; /** Its side before the map began to zoom. */ last: OverlapSide };

const GAP = 4, TIE = 12, TARGET = 44;
/** The clear space around a label that "place" moves. */
const LABEL_GAP = 2;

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

/** Marks, in a marker or in the fixed marker of a set, the label that
 * markerOverlapLabels "hide" may hide and "place" moves. */
const LABEL = 'data-tt-map-overlap-label';
/** On a marker, or on the root of a fixed marker, while "place" draws its label
 * in the compact form: the page's rules under it say what that form shows. */
const FORM = 'data-label-form';
/** On the map while both forms of its labels are measured, so that a page
 * can keep the compact look of a label that is under the pointer just then. */
const MEASURING = 'data-tt-map-measuring';
/** A hidden label is clipped, so it is neither drawn nor pressed and still names
 * its marker. A label that scrolls keeps its scrolling to itself. */
export const overlapLabelStyles = `
	[data-tt-map-point]:is([data-label="hidden"], [data-label="selected"]) :is([${LABEL}], [${LABEL}] *), .tt-map-overlap[data-label="hidden"] > .tt-map-overlap-marker :is([${LABEL}], [${LABEL}] *) { pointer-events: none !important; }
	[data-tt-map-point][data-label="hidden"]:not(:hover, :focus-within) [${LABEL}], .tt-map-overlap[data-label="hidden"]:not(:hover, :focus-within) > .tt-map-overlap-marker [${LABEL}] { clip-path: inset(50%) !important; }
	[data-tt-map-point]:is([data-label="selected"], [data-selected-label]), .tt-map-overlap[data-selected-label] { z-index: 9998 !important; }
	[data-tt-map-point][data-label]:is(:hover, :focus-within) { z-index: 9999 !important; }
	:is([data-tt-map-point], .tt-map-overlap) [${LABEL}] { touch-action: pan-x pan-y; }
	:is([data-tt-map-point], .tt-map-overlap) :is([${LABEL}], [${LABEL}] *) { overscroll-behavior: contain; }
	[${MEASURING}] :is([${LABEL}], [${LABEL}] *) { transition: none !important; }
	.tt-map-overlap-label-tie { position: absolute; left: 50%; top: 50%; transform-origin: 0 50%; translate: 0 -50%; pointer-events: none; }
	:where(.tt-map-overlap-label-tie) { height: 1px; background: var(--tt-ink, #16161a); }
`;
/** One to three parts of a computed translate. */
const TRANSLATE = /calc\((?:[^()]|\([^()]*\))*\)|\S+/g;
/** What the map takes when it starts on something that scrolls. */
const SCROLL_EVENTS = ['wheel', 'touchstart', 'touchmove', 'mousedown', 'dblclick'];
const round = (value: number) => Math.round(value * 10) / 10;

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
	/** How labels keep clear of what they would cover: "hide" hides one, "place"
	 * moves it. Null leaves them as the page drew them. */
	labels: () => 'hide' | 'place' | null;
	/** Draws what each set shows before it returns: the button is measured next. */
	onChange: (sets: ShownOverlap[]) => void;
}) {
	const container = map.getContainer() as HTMLElement, document = container.ownerDocument, view = document.defaultView!;
	let markers: Marker[] = [], known = new Map<HTMLElement, Marker>(), drawn = new Map<string, Drawn>();
	const fixedSizes = new Map<string, OverlapSize>();
	const visuals = new WeakMap<Element, Marker>(), buttons = new WeakMap<Element, Drawn>();
	let frame: number | null = null, camera = '', shown = '', measuredFor = 0;
	/** The zoom, the map's size and the markers for which "place" last gave the labels their places. */
	let placedAt: string | undefined;
	/** The label mode of the last pass. */
	let placing: 'hide' | 'place' | undefined;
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
	const labelled = new WeakMap<Element, Marker | Drawn>(), hosts = new WeakMap<Element, Drawn>();
	/** What carries data-label and the tie, what the label is measured from, and where it is looked for. */
	const partsOf = (owner: Marker | Drawn) => ('root' in owner ? { anchor: owner.root, visual: owner.button as HTMLElement, within: owner.host } : { anchor: owner.anchor, visual: owner.visual, within: owner.visual });
	/** A label where the page draws it now, on the map, where its marker keeps it. */
	const readLabel = (owner: Marker | Drawn) => {
		const { visual } = partsOf(owner), { x = 0, y = 0 } = owner.shift ?? {};
		const own = visual.getBoundingClientRect(), box = owner.labelNode!.getBoundingClientRect(), ratio = own.width / visual.offsetWidth;
		const at = (value: number) => Math.round(value / ratio * 10) / 10;
		return ratio > 0 && Number.isFinite(ratio) && box.width > 0 ? { x: round(at((box.left + box.right - own.left - own.right) / 2) - x), y: round(at((box.top + box.bottom - own.top - own.bottom) / 2) - y), width: at(box.width), height: at(box.height) } : undefined;
	};
	const alike = (a?: Labelled['label'], b?: Labelled['label']) => !!a && !!b && [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].every((off) => Math.abs(off) <= 0.5);
	/** Under the pointer or with the focus a page may draw a compact label in
	 * full again. A size report from such a label is the page's own doing: it
	 * starts nothing and changes no stored size. */
	const hot = (owner: Marker | Drawn) => partsOf(owner).anchor.matches(':hover, :focus-within');
	/** Measures a label; says whether it changed. With "place" a label has two
	 * forms, and both are measured later, in one go (measureForms). A size that
	 * only repeats the form it is drawn in now is no change: the switch between
	 * the forms never starts another pass. */
	const measureLabel = (owner: Marker | Drawn) => {
		if (('held' in owner && owner.held) || !owner.labelNode) return false;
		if (labels() === 'place') {
			if (hot(owner)) return false;
			const now = readLabel(owner);
			// A report is about the size. Where the label lies is measured to about a pixel, so it does not count here.
			const drawn = owner.compact ? owner.small : owner.label;
			if (now && drawn && Math.abs(now.width - drawn.width) <= 0.5 && Math.abs(now.height - drawn.height) <= 0.5) return false;
			// While the page animates between the forms, the sizes in between are not a change.
			const Transition = (view as unknown as { CSSTransition?: new () => unknown }).CSSTransition;
			if (!owner.stale && Transition && (owner.labelNode as HTMLElement).getAnimations?.({ subtree: true }).some((animation) => animation instanceof Transition)) return false;
			return owner.stale = true;
		}
		const before = owner.label, now = owner.label = readLabel(owner);
		return JSON.stringify(before) !== JSON.stringify(now);
	};
	const drawForm = (owner: Marker | Drawn, compact: boolean) => {
		const { anchor } = partsOf(owner);
		if (compact) anchor.setAttribute(FORM, 'compact');
		else anchor.removeAttribute(FORM);
	};
	/** Both forms of each label that changed, before the frame is painted: all
	 * of them in the form they are not drawn in, then all in the one they are,
	 * so the browser lays the map out twice, whatever their number, and a
	 * label that keeps its form starts no transition of the page. */
	const measureForms = () => {
		const stale = [...markers, ...drawn.values()].filter((owner) => owner.stale && owner.labelNode && !('held' in owner && owner.held));
		if (!stale.length) return;
		container.setAttribute(MEASURING, '');
		for (const owner of stale) drawForm(owner, !owner.compact);
		for (const owner of stale) owner[owner.compact ? 'label' : 'small'] = readLabel(owner);
		for (const owner of stale) drawForm(owner, !!owner.compact);
		for (const owner of stale) { owner[owner.compact ? 'small' : 'label'] = readLabel(owner); owner.stale = false; owner.fresh = true; }
		container.removeAttribute(MEASURING);
	};
	/** Moves a label from where the page drew it and ties it to its marker.
	 * Without a move it is back where the page drew it. */
	const shiftLabel = (owner: Marker | Drawn, to?: { x: number; y: number }, scale = 1) => {
		const node = owner.labelNode as HTMLElement | null, label = owner.compact ? owner.small : owner.label;
		if (!node || !label || !to || !(to.x || to.y)) {
			if (owner.shift && node) node.style.translate = '';
			owner.tie?.remove();
			owner.shift = owner.tie = undefined;
			return;
		}
		if (owner.shift?.x !== to.x || owner.shift.y !== to.y) {
			const [x = '0px', y = '0px', z] = (owner.base && owner.base !== 'none' && owner.base.match(TRANSLATE)) || [];
			node.style.translate = `calc(${x} + ${to.x}px) calc(${y} + ${to.y}px)${z ? ` ${z}` : ''}`;
			owner.shift = to;
		}
		if (!owner.tie) {
			owner.tie = document.createElement('span');
			owner.tie.className = 'tt-map-overlap-label-tie';
			owner.tie.setAttribute('aria-hidden', 'true');
			// First, so the marker and its label are drawn over it.
			partsOf(owner).anchor.prepend(owner.tie);
		}
		const x = (label.x + to.x) * scale, y = (label.y + to.y) * scale;
		owner.tie.style.width = `${Math.round(Math.hypot(x, y))}px`;
		owner.tie.style.rotate = `${Math.atan2(y, x).toFixed(3)}rad`;
	};
	/** Something that scrolls in a label keeps the wheel and the drag, as an
	 * open grid does: the map neither zooms nor pans under it. */
	const keepScroll = (event: Event) => {
		for (let node = event.target as Element | null; node; node = node === event.currentTarget ? null : node.parentElement) {
			if (node.scrollHeight <= node.clientHeight && node.scrollWidth <= node.clientWidth) continue;
			const { overflowX, overflowY } = view.getComputedStyle(node);
			if (/auto|scroll/.test(overflowX + overflowY)) return event.stopPropagation();
		}
	};
	const dropLabel = (owner: Marker | Drawn) => {
		const node = owner.labelNode;
		if (!node) return;
		shiftLabel(owner);
		observer.unobserve(node);
		for (const type of SCROLL_EVENTS) node.removeEventListener(type, keepScroll);
		partsOf(owner).anchor.removeAttribute(FORM);
		owner.labelNode = null; owner.label = owner.small = owner.base = undefined; owner.compact = false;
	};
	const findLabel = (owner: Marker | Drawn) => {
		const mode = labels(), { anchor, within } = partsOf(owner);
		const node = mode ? within.querySelector(`[${LABEL}]`) : null;
		if (node !== owner.labelNode) {
			dropLabel(owner);
			owner.labelNode = node;
			if (node) {
				labelled.set(node, owner);
				owner.stale = true;
				observer.observe(node);
				for (const type of SCROLL_EVENTS) node.addEventListener(type, keepScroll, { passive: true });
			} else {
				anchor.removeAttribute('data-label');
				if (!('root' in owner)) anchor.removeAttribute('data-selected-label');
			}
			schedule();
		}
		if (mode !== 'place') { shiftLabel(owner); owner.base = undefined; if (owner.compact) { anchor.removeAttribute(FORM); owner.compact = false; } }
		// shortcut: the page's own translate is read once for each label element, while the map has not moved it; a page that changes it later, as in a media query, needs it read again.
		else if (node && owner.base === undefined) owner.base = view.getComputedStyle(node).translate || 'none';
	};
	const watchLabel = (owner: Marker | Drawn) => {
		if (labels()) labelNodes.observe(partsOf(owner).within, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [LABEL] });
		findLabel(owner);
	};
	const labelNodes = new view.MutationObserver((changes) => {
		const seen = new Set<Marker | Drawn>();
		for (const { target } of changes) {
			const within = (target instanceof view.Element ? target : target.parentElement)?.closest('[data-tt-map-marker-visual], .tt-map-overlap-content');
			const owner = within && (visuals.get(within) ?? hosts.get(within));
			if (!owner) continue;
			if (!seen.has(owner)) findLabel(seen.add(owner) && owner);
			// What it says may have changed in the form that is not drawn now: both are measured again.
			if (!owner.stale && owner.labelNode?.contains(target) && labels() === 'place') { owner.stale = true; schedule(); }
		}
	});
	const placeLabels = (sets: PlacedOverlapSet[], present: Marker[], boxes: OverlapMarker[], factor: number, area: OverlapBox, viewport: OverlapSize, occupied: OverlapBox[], mode: 'hide' | 'place') => {
		const cells = new Map<number, { x: number; y: number } | null>();
		for (const { members, place, columns, cell } of sets) members.forEach((member, index) => cells.set(member, place && { x: place.left + GAP / 2 + (index % columns + 0.5) * cell.width, y: place.top + GAP / 2 + (Math.floor(index / columns) + 0.5) * cell.height }));
		const around = ({ x, y }: { x: number; y: number }, { width, height }: OverlapSize): OverlapBox => ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 });
		// The fixed markers come first: each lies at the place of its set.
		const taken: OverlapBox[] = [...sets.map(({ box }) => box), ...sets.flatMap(({ place }) => place ?? [])], own = new Map<number, number>();
		boxes.forEach((box, index) => { if (!cells.has(index)) own.set(index, taken.push(around(box, box)) - 1); });
		const shown = [
			// A label in a grid would cover that grid, so there it shows only on demand.
			...present.map((marker, index) => ({ owner: marker as Marker | Drawn, selected: marker.selected, order: marker.order, scale: factor, own: own.get(index), held: cells.has(index), at: cells.has(index) ? (marker.selected ? cells.get(index)! : null) : boxes[index] as { x: number; y: number } | null })),
			// The label of a fixed marker stands where the first of its markers would.
			...sets.map((set, index) => ({ owner: drawn.get(present[set.members[0]].key) as Marker | Drawn, selected: false, order: present[set.members[0]].order, scale: 1, own: index as number | undefined, held: false, at: set as { x: number; y: number } | null }))
		].filter(({ owner }) => owner?.labelNode).sort((a, b) => a.order - b.order);
		const boxOf = ({ at, scale, owner }: typeof shown[number], label = owner.label) => (at && label ? around({ x: at.x + label.x * scale, y: at.y + label.y * scale }, { width: label.width * scale, height: label.height * scale }) : null);
		if (mode === 'hide') {
			const hidden = hiddenOverlapLabels(shown.map((entry) => ({ always: entry.selected, own: entry.own, box: boxOf(entry) })), taken);
			shown.forEach(({ owner, selected }, index) => {
				const state = selected ? 'selected' : hidden[index] ? 'hidden' : 'shown', { anchor } = partsOf(owner);
				if (anchor.getAttribute('data-label') !== state) anchor.setAttribute('data-label', state);
			});
		} else {
			// A pan keeps each label where it is, and in the form it has, while that is free. After a zoom, or with
			// another size of the map or other markers, they start again where the page drew them.
			const now = [map.getZoom(), viewport.width, viewport.height, ...present.map(({ key }) => key)].join(), calm = placedAt === now;
			placedAt = now;
			// A selected label in a grid stays there; the others keep clear of it and of the map's controls.
			const fixed = shown.flatMap((entry) => (entry.held && boxOf(entry)) || []);
			const places = placeOverlapLabels(shown.map((entry) => {
				const { owner: { shift, label, small, compact, fresh }, scale } = entry;
				return {
					box: entry.held ? null : boxOf(entry), own: entry.own ?? -1, first: entry.selected,
					// Without rules for a compact form both are the same, and there is one form.
					...(small && !entry.held && !alike(small, label) ? { compact: boxOf(entry, small) } : {}),
					// One that was measured again is placed again.
					...(calm && !fresh && (shift || compact) ? { last: { x: (shift?.x ?? 0) * scale, y: (shift?.y ?? 0) * scale, compact } } : {})
				};
			}), [...taken, ...occupied, ...fixed], { area, gap: LABEL_GAP, map: { left: 0, top: 0, right: viewport.width, bottom: viewport.height } });
			shown.forEach(({ owner, selected, scale }, index) => {
				const at = places[index], { anchor } = partsOf(owner);
				// In a grid it shows on demand, as with "hide".
				const state = !at ? (selected ? 'selected' : 'hidden') : at.crowded ? 'crowded' : 'placed';
				if (anchor.getAttribute('data-label') !== state) anchor.setAttribute('data-label', state);
				// A selected label is raised and, unlike with "hide", still takes the pointer: it covers nothing.
				if (!('root' in owner)) anchor.toggleAttribute('data-selected-label', !!at && selected);
				owner.fresh = false;
				if (!!owner.compact !== !!at?.compact) drawForm(owner, owner.compact = !!at?.compact);
				shiftLabel(owner, at ? { x: round(at.x / scale), y: round(at.y / scale) } : undefined, scale);
			});
		}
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
		const set: Drawn = { pin, root, button, count, name, host, grid, members: [], sizeKey: '', side: 'none', last: 'none', labelNode: null };
		hosts.set(host, set);
		watchLabel(set);
		button.addEventListener('click', (event) => {
			// A page's own step in the template replaces the zoom. A press on the label,
			// as the end of a scroll in it, is not a press on the fixed marker.
			if ((event.target as Element).closest('[data-tt-action]') || set.labelNode?.contains(event.target as Node)) return;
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
		const mode = labels();
		if (mode) {
			// What a set shows is drawn by now: its label is found and measured before the frame is painted.
			for (const set of drawn.values()) { findLabel(set); if (set.labelNode && !set.label) measureLabel(set); }
			// While the map zooms, moved labels follow their markers; they get their places when it ends.
			// A map that changes to "place" has measured one form of its labels only.
			if (mode === 'place' && placing !== mode) for (const owner of [...markers, ...drawn.values()]) owner.stale ||= !!owner.labelNode;
			placing = mode;
			if (mode === 'place' && !zooming) measureForms();
			if (mode === 'hide' || !zooming) placeLabels(placed, present, boxes, factor, free, viewport, occupied, mode);
		}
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
	const retire = (set: Drawn) => { if (open === set) open = null; observer.unobserve(set.button); dropLabel(set); set.pin.remove(); };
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
				// A page may draw the label of the selected marker in another way: it is measured again.
				if (marker.selected !== selected && marker.labelNode) marker.stale = true;
				Object.assign(marker, { key, pin, selected, order: order ?? index });
				watchLabel(marker);
				now.set(anchor, marker);
				return marker;
			});
			for (const [anchor, marker] of known) if (!now.has(anchor)) { observer.unobserve(marker.visual); dropLabel(marker); }
			known = now;
			for (const set of drawn.values()) watchLabel(set);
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
			for (const owner of [...markers, ...drawn.values()]) dropLabel(owner);
			for (const { anchor } of markers) for (const name of ['data-label', 'data-selected-label']) anchor.removeAttribute(name);
			map.getCanvasContainer().style.isolation = '';
			for (const set of drawn.values()) set.pin.remove();
			drawn.clear();
			onChange([]);
		}
	};
}
export type MapboxOverlap = ReturnType<typeof createMapboxOverlap>;
