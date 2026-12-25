import React from 'react';
import { TEMPLATE_ROW_ATTRIBUTE } from '../Builder/componentFormFields';
import { reorderShift, settledShift, useHoldReorder, type ReorderSession } from '../Nav/Drawer/ReorderableList';

// ttReorder on a live page (componentTemplate.ts resolves it to data-tt-reorder*
// props). Holding a keyed ttEach row and dropping it somewhere else runs the
// list's Action once with the new order, through a hidden button on the ordinary
// ttAction click path (as ComponentDrag.tsx does), so $ui commands and saved
// Actions keep their trust rules. The hold, measuring and guards are the native
// drawer's (useHoldReorder); rows are the container's direct children marked
// data-tt-row="<item key>".

export const REORDER_DRAGGING_ATTRIBUTE = 'data-tt-reorder-dragging';
// Set by this component only (not authorable), so the touch rules below apply on
// live lists and never in previews or the Builder canvas.
const LIVE_ATTRIBUTE = 'data-tt-reorder-live';

/** Rows still to draw (a progressive edge, a windowed list) would make the order partial. */
const PARTIAL_ROW_ATTRIBUTES = ['data-tt-list-edge', 'data-tt-virtual-row'];
// A hold in a text field selects text, as everywhere else.
export const PRESS_FIELDS = 'input, textarea, select, option, [contenteditable]';
// A hidden button is not a valid child of these.
export const REORDER_SKIP_TAGS = new Set(['a', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'select', 'optgroup', 'colgroup', 'datalist']);

/** Builder element blocks: where a block sits relative to a live ttReorder list.
 * "list" inside the reorderable element, "row" inside its keyed collection; a
 * row's root element block marks itself with its item key. */
// 'keyed': a keyed ttEach row outside a reorder list; its root element is the
// row's form scope (an empty data-tt-row), as a template row's is.
export const ReorderSlot = React.createContext<'list' | 'row' | 'keyed' | null>(null);

/** The rows of a reorderable container, in drawn order. */
export const reorderRows = (container: Element): HTMLElement[] =>
	Array.from(container.children).filter((child) => child.hasAttribute(TEMPLATE_ROW_ATTRIBUTE)) as HTMLElement[];

/** The row keys in drawn order, or null when the list cannot be reordered as a
 * whole: rows still to draw, an unkeyed or repeated row, or fewer than two. */
export const reorderIds = (container: Element): string[] | null => {
	const ids: string[] = [];
	const seen = new Set<string>();
	for (const child of Array.from(container.children)) {
		if (PARTIAL_ROW_ATTRIBUTES.some((name) => child.hasAttribute(name))) return null;
		if (!child.hasAttribute(TEMPLATE_ROW_ATTRIBUTE)) continue;
		const id = child.getAttribute(TEMPLATE_ROW_ATTRIBUTE);
		if (!id || seen.has(id)) return null;
		seen.add(id);
		ids.push(id);
	}
	return ids.length > 1 ? ids : null;
};

/** The row of `container` that a press on `target` holds: null outside its rows,
 * in a text field, or (with a handle) outside the handle. */
export const heldRow = (container: Element, target: Element | null, handle?: string): Element | null => {
	let row = target;
	while (row && row.parentElement !== container) row = row.parentElement;
	if (!row || !target || !row.hasAttribute(TEMPLATE_ROW_ATTRIBUTE) || target.closest(PRESS_FIELDS)) return null;
	if (!handle) return row;
	try {
		const match = target.closest(handle);
		return match && row.contains(match) ? row : null;
	} catch {
		return null; // an invalid selector matches nothing
	}
};

// A press belongs to the innermost list whose row it holds: pointerdown bubbles
// from the inner container first, and outer lists skip a press already claimed.
// ttSnap (TemplateSnap.tsx) claims its presses here too.
const CLAIMED = new WeakSet<Event>();
export const claimPress = (event: Event): boolean => !CLAIMED.has(event) && !!CLAIMED.add(event);
export const claimHeldRow = (container: Element, event: Event, handle?: string): Element | null => {
	if (CLAIMED.has(event)) return null;
	const row = heldRow(container, event.target as Element | null, handle);
	if (row) CLAIMED.add(event);
	return row;
};

/** What the Action receives for a drop, or null when the order did not change. */
export const reorderInputs = (inputs: Record<string, unknown>, startIds: readonly string[], order: readonly string[], id: string): Record<string, unknown> | null => {
	if (order.length === startIds.length && order.every((each, index) => each === startIds[index])) return null;
	return { ...inputs, ids: [...order], id, from: startIds.indexOf(id), to: order.indexOf(id) };
};

const parseInputs = (value: unknown): Record<string, unknown> => {
	try {
		const parsed = typeof value === 'string' ? JSON.parse(value) : {};
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
	} catch {
		return {};
	}
};

// The native list's touch rules: pan-y rows, and on touch no link drag, callout
// or text selection where a hold means reorder. The lift is a default an
// author's own [data-tt-reorder-dragging] rule overrides.
const REORDER_CSS = `[${LIVE_ATTRIBUTE}]>[${TEMPLATE_ROW_ATTRIBUTE}]{touch-action:pan-y}
@media (pointer:coarse){[${LIVE_ATTRIBUTE}]:not([data-tt-reorder-handle])>[${TEMPLATE_ROW_ATTRIBUTE}],[${LIVE_ATTRIBUTE}]:not([data-tt-reorder-handle])>[${TEMPLATE_ROW_ATTRIBUTE}] :is(a,img){-webkit-user-drag:none;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none}}
:where([${REORDER_DRAGGING_ATTRIBUTE}="true"]){box-shadow:var(--tt-shadow-popover,0 16px 40px -12px rgba(20,20,40,.3));background:var(--tt-card,#fff);border-radius:var(--tt-radius-sm,8px)}`;
let styleAdded = false;
const addStyle = () => {
	if (styleAdded || typeof document === 'undefined') return;
	styleAdded = true;
	const style = document.createElement('style');
	style.setAttribute('data-tt-reorder-style', '');
	style.textContent = REORDER_CSS;
	document.head.appendChild(style);
};
const NO_NATIVE_HOLD = ['-webkit-user-drag', '-webkit-touch-callout', 'user-select', '-webkit-user-select'];

// Inline styles a drag sets on a row, restored when it settles.
const LIFT = ['transform', 'transition', 'position', 'z-index', 'opacity', 'cursor'] as const;
type Lift = Partial<Record<(typeof LIFT)[number], string>>;

export function TemplateReorder({ tag, props, rootRef, children }: {
	tag: string;
	props: Record<string, any>;
	rootRef?: (element: Element | null) => void;
	children?: React.ReactNode;
}) {
	const container = React.useRef<HTMLElement | null>(null);
	const button = React.useRef<HTMLButtonElement | null>(null);
	const latest = React.useRef(props);
	latest.current = props;
	const handle = typeof props['data-tt-reorder-handle'] === 'string' && props['data-tt-reorder-handle'] ? props['data-tt-reorder-handle'] : undefined;
	const saved = React.useRef(new Map<HTMLElement, string[]>());
	const settling = React.useRef<(() => void) | null>(null);

	const lift = (row: HTMLElement, values: Lift) => {
		if (!saved.current.has(row)) saved.current.set(row, LIFT.map((name) => row.style.getPropertyValue(name)));
		const before = saved.current.get(row)!;
		LIFT.forEach((name, index) => {
			const value = values[name] ?? before[index];
			if (value) row.style.setProperty(name, value);
			else row.style.removeProperty(name);
		});
	};
	const restore = () => {
		settling.current?.();
		settling.current = null;
		for (const [row, before] of saved.current) {
			LIFT.forEach((name, index) => (before[index] ? row.style.setProperty(name, before[index]) : row.style.removeProperty(name)));
			row.removeAttribute(REORDER_DRAGGING_ATTRIBUTE);
		}
		saved.current.clear();
	};

	// The list redraws in its new order once the Action's update lands (a $ui
	// command a render later, a saved Action after its run). Until its rows move,
	// each sits in its new slot, so a drop never paints the old order.
	const holdSettled = (root: HTMLElement, order: string[], session: ReorderSession) => {
		for (const row of reorderRows(root)) {
			const shift = settledShift(session, order, row.getAttribute(TEMPLATE_ROW_ATTRIBUTE) || '');
			lift(row, { transform: shift ? `translateY(${shift}px)` : undefined, transition: 'transform 0.16s ease-out', position: 'relative' });
			row.removeAttribute(REORDER_DRAGGING_ATTRIBUTE);
		}
		const before = session.startIds.join('\n');
		const observer = new MutationObserver(() => {
			if (reorderRows(root).map((row) => row.getAttribute(TEMPLATE_ROW_ATTRIBUTE)).join('\n') !== before) restore();
		});
		observer.observe(root, { childList: true });
		// shortcut: rows go back after 2 s when the Action changed nothing (it failed, or a saved Action is slower); lengthen if slow Actions flicker.
		const timer = setTimeout(restore, 2000);
		settling.current = () => {
			observer.disconnect();
			clearTimeout(timer);
		};
	};

	const { drag, sessionRef, start, onDragStartCapture, onContextMenuCapture } = useHoldReorder({
		element: (id) => (container.current ? reorderRows(container.current).find((row) => row.getAttribute(TEMPLATE_ROW_ATTRIBUTE) === id) : undefined),
		onDrop: (order, session) => {
			const root = container.current;
			const control = button.current;
			const inputs = reorderInputs(parseInputs(latest.current['data-tt-reorder-inputs']), session.startIds, order, session.id);
			if (!root || !control || !inputs) return;
			holdSettled(root, order, session);
			control.setAttribute('data-tt-action-inputs', JSON.stringify(inputs));
			control.click();
		}
	});

	React.useLayoutEffect(() => {
		const root = container.current;
		const session = sessionRef.current;
		if (!drag || !root || !session?.armed) {
			if (!settling.current) restore();
			return;
		}
		for (const row of reorderRows(root)) {
			const id = row.getAttribute(TEMPLATE_ROW_ATTRIBUTE) || '';
			if (id === drag.activeId) {
				lift(row, { transform: `translateY(${drag.delta}px) scale(1.02)`, transition: 'none', position: 'relative', 'z-index': '1', opacity: '0.95', cursor: 'grabbing' });
				row.setAttribute(REORDER_DRAGGING_ATTRIBUTE, 'true');
			} else {
				const shift = reorderShift(session, drag, id);
				lift(row, { transform: shift ? `translateY(${shift}px)` : undefined, transition: 'transform 0.16s ease-out', position: 'relative' });
			}
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps -- repaint per drag frame; lift/restore only touch refs
	}, [drag]);

	// iOS fixes a touch's scrolling at touchstart, so a non-passive listener has
	// to be in place before the hold (as on the native rows); it blocks scrolling
	// only while a row is held.
	React.useEffect(() => {
		addStyle();
		const root = container.current;
		if (!root) return;
		const onTouchMove = (event: TouchEvent) => {
			if (sessionRef.current?.armed) event.preventDefault();
		};
		root.addEventListener('touchmove', onTouchMove, { passive: false });
		return () => {
			root.removeEventListener('touchmove', onTouchMove);
			settling.current?.();
			settling.current = null;
		};
	}, [tag, sessionRef]);

	// With a handle, only the handle loses native link drag and callout on touch,
	// as the native list's handleOnly does. A selector cannot go in the shared
	// stylesheet, so each drawn handle gets it inline.
	React.useLayoutEffect(() => {
		const root = container.current;
		if (!handle || !root || typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) return;
		try {
			for (const element of Array.from(root.querySelectorAll<HTMLElement>(handle))) for (const name of NO_NATIVE_HOLD) element.style.setProperty(name, 'none');
		} catch {
			// an invalid selector has no handle to style
		}
	});

	const setContainer = React.useCallback((element: HTMLElement | null) => {
		container.current = element;
		const outer = latest.current.ref;
		if (typeof outer === 'function') outer(element);
		else if (outer && typeof outer === 'object') outer.current = element;
		rootRef?.(element);
	}, [rootRef]);

	const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
		const root = container.current;
		const row = root && claimHeldRow(root, event.nativeEvent, handle);
		const ids = root && row && reorderIds(root);
		if (!row || !ids) return;
		// A new hold measures the rows where they are drawn, not where they settle.
		if (settling.current) restore();
		start(event, row.getAttribute(TEMPLATE_ROW_ATTRIBUTE)!, ids);
	};

	const rest = { ...props };
	delete rest.ref;
	return React.createElement(
		tag,
		{ ...rest, ref: setContainer, [LIVE_ATTRIBUTE]: '', onPointerDown, onDragStartCapture, onContextMenuCapture },
		children,
		<button ref={button} type="button" hidden aria-hidden tabIndex={-1} data-tt-action={props['data-tt-reorder']} />
	);
}
