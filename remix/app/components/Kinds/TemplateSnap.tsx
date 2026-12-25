import React from 'react';
import { effectInput } from '../Actions/effectTriggers';
import { ComponentLocalControl } from '../Builder/NativeComponentControls';
import { isSnapSpec, snapSteps, type SnapSpec } from '../ComponentsLibrary/componentTemplate';
import { swallowNextClick } from '../Nav/Drawer/ReorderableList';
import { prefersReducedMotion } from './reveal';
import { claimPress, PRESS_FIELDS } from './TemplateReorder';

// ttSnap on a live page (componentTemplate.ts resolves it to data-tt-snap): an
// element fixed to one edge is dragged between named sizes, as a bottom sheet
// or a side drawer is. The page's own styles hold the size at rest. During a
// move this writes only a transform and one attribute on the element, so no
// Component draws again. The element has its largest size while it moves, and
// the transform hides the part that is not out yet.

export const SNAP_MOVING_ATTRIBUTE = 'data-tt-snap-moving';
export const SNAP_START_PX = 8;
const FLICK_PX_PER_MS = 0.4;
const FLICK_WINDOW_MS = 100;
const PAST_END = 1 / 3;
const SETTLE_MS = 220;
// How long a stop's run may take to change `at` before the element goes back.
const ANSWER_MS = 2000;

type Snap = Omit<SnapSpec, 'at' | 'disabled'> & { at: string; disabled: boolean };
type Sample = { time: number; at: number };

/** The resolved spec in data-tt-snap, or null. Checked again here, because an
 * author can write the attribute by hand and tokens in `run` are filled by now. */
export const parseSnap = (value: unknown): Snap | null => {
	try {
		const spec = typeof value === 'string' ? JSON.parse(value) : null;
		return isSnapSpec(spec) && typeof spec.at === 'string' ? { ...spec, at: spec.at, disabled: spec.disabled === true } : null;
	} catch {
		return null;
	}
};

/** Past an end stop the element follows a third of the distance. */
export const pulledSize = (size: number, min: number, max: number): number =>
	size < min ? min - (min - size) * PAST_END : size > max ? max + (size - max) * PAST_END : size;
/** The pointer distance that draws `size`, so a caught element does not jump. */
export const unpulledSize = (size: number, min: number, max: number): number =>
	size < min ? min - (min - size) / PAST_END : size > max ? max + (size - max) / PAST_END : size;

/** Pixels per ms over the last moment before `now`; 0 after a pause. */
export const snapVelocity = (samples: readonly Sample[], now: number): number => {
	const recent = samples.filter((sample) => now - sample.time <= FLICK_WINDOW_MS);
	if (recent.length < 2) return 0;
	const [first, last] = [recent[0], recent[recent.length - 1]];
	return (last.at - first.at) / Math.max(1, now - first.time);
};

/** The stop a release goes to: the next one the way of a flick, else the
 * nearest. `sizes` are smallest first; `velocity` is positive while growing. */
export const snapStop = (sizes: readonly number[], size: number, velocity: number): number => {
	const last = sizes.length - 1;
	if (velocity > FLICK_PX_PER_MS) {
		const next = sizes.findIndex((stop) => stop > size);
		return next < 0 ? last : next;
	}
	if (velocity < -FLICK_PX_PER_MS) {
		const above = sizes.findIndex((stop) => stop >= size);
		return above < 0 ? last : Math.max(0, above - 1);
	}
	return sizes.reduce((best, stop, index) => (Math.abs(stop - size) < Math.abs(sizes[best] - size) ? index : best), 0);
};

const handlesOf = (element: HTMLElement, selector?: string): HTMLElement[] => {
	if (!selector) return [element];
	try {
		return Array.from(element.querySelectorAll<HTMLElement>(selector));
	} catch {
		return []; // an invalid selector matches nothing
	}
};

const pressedHandle = (element: HTMLElement, target: Element, selector?: string): HTMLElement | null => {
	// A press in a text field selects text, as everywhere else.
	if (!element.contains(target) || target.closest(PRESS_FIELDS)) return null;
	return handlesOf(element, selector).find((handle) => handle.contains(target)) ?? null;
};

/** The element between taking its largest size and giving it back to the page. */
type Hold = {
	stops: SnapSpec['stops'];
	sizes: number[];
	full: number;
	/** The transform the page itself gives the element. */
	base: string;
	/** Inline styles as the page has them, and as set here. */
	page: Map<string, string>;
	own: Map<string, string>;
	scrolled: { node: Element; top: number; left: number; heldTop: number; heldLeft: number }[];
};
type Press = { id: number; handle: HTMLElement; start: number; from: number; dragging: boolean; samples: Sample[] };

/** Moves one element. `latest` reads the spec and the $ui dispatcher as last drawn. */
const createSnap = (element: HTMLElement, latest: () => { snap: Snap | null; run: ((input: Record<string, unknown>, origin?: Element | null) => void) | null }) => {
	let at: string | undefined; // the stop the page names
	let goal: string | undefined; // the stop it moves to
	let size = 0; // as drawn while held
	let hold: Hold | null = null;
	let press: Press | null = null;
	let motion: { animation: Animation; from: number; to: number } | null = null;
	let answer: ReturnType<typeof setTimeout> | undefined;
	const touched = new Map<HTMLElement, string>();

	const edge = () => latest().snap?.edge ?? 'bottom';
	const vertical = () => edge() === 'bottom' || edge() === 'top';
	// Which way along the axis makes the element larger.
	const growth = () => (edge() === 'bottom' || edge() === 'right' ? -1 : 1);
	const property = () => (vertical() ? 'height' : 'width');
	const position = (event: PointerEvent) => (vertical() ? event.clientY : event.clientX);

	// Held values are !important, so that a page writing the very same value still
	// shows: that clears the mark. Not transform: !important would beat the settle.
	const put = (name: string, value: string) => {
		if (!hold!.page.has(name)) hold!.page.set(name, element.style.getPropertyValue(name));
		element.style.setProperty(name, value, name === 'transform' ? '' : 'important');
		hold!.own.set(name, element.style.getPropertyValue(name));
	};
	const giveBack = (name: string) => element.style.setProperty(name, hold!.page.get(name) ?? '');
	const transform = (drawn: number) => `translate${vertical() ? 'Y' : 'X'}(${growth() * (drawn - hold!.full)}px)${hold!.base}`;
	const draw = (drawn: number) => {
		size = drawn;
		put('transform', transform(drawn));
	};

	// Empty copies of the element beside it, so lengths, variables and limits
	// count as they do for the element. They never paint.
	const measure = (stops: SnapSpec['stops']): number[] | null => {
		if (!stops.every((stop) => CSS.supports(property(), stop.size))) return null;
		const copies = stops.map((stop) => {
			const copy = element.cloneNode(false) as HTMLElement;
			// A copy is no link target, no snap element and no control.
			for (const name of ['id', 'data-tt-snap', 'data-tt-action']) copy.removeAttribute(name);
			for (const [name, value] of [[property(), stop.size], ['flex', 'none'], ['transform', 'none'], ['transition', 'none'], ['animation', 'none'], ['visibility', 'hidden']]) copy.style.setProperty(name, value);
			return copy;
		});
		element.after(...copies);
		const sizes = copies.map((copy) => copy.getBoundingClientRect()[property()]);
		copies.forEach((copy) => copy.remove());
		return sizes;
	};

	/** Take the largest size, drawn as `from` (default: as it is now). */
	const take = (from?: string): boolean => {
		const { snap } = latest();
		if (!snap) return false;
		const now = element.getBoundingClientRect()[property()];
		const base = getComputedStyle(element).transform;
		const scrolled = [element, ...Array.from(element.querySelectorAll('*'))].filter((node) => node.scrollTop || node.scrollLeft).map((node) => ({ node, top: node.scrollTop, left: node.scrollLeft }));
		const sizes = measure(snap.stops);
		if (!sizes) return false;
		const index = snap.stops.findIndex((stop) => stop.name === from);
		if (from !== undefined && index < 0) return false;
		hold = { stops: snap.stops, sizes, full: Math.max(...sizes), base: base && base !== 'none' ? ` ${base}` : '', page: new Map(), own: new Map(), scrolled: [] };
		put('transition', 'none');
		put('will-change', 'transform');
		put(property(), `${hold.full}px`);
		draw(from === undefined ? now : sizes[index]);
		element.setAttribute(SNAP_MOVING_ATTRIBUTE, '');
		hold.scrolled = scrolled.map((entry) => ({ ...entry, heldTop: entry.node.scrollTop, heldLeft: entry.node.scrollLeft }));
		return true;
	};

	/** Hand the element back to the page's own size. */
	const letGo = () => {
		clearTimeout(answer);
		answer = undefined;
		motion?.animation.cancel();
		motion = null;
		goal = undefined;
		if (!hold) return;
		for (const name of hold.page.keys()) if (name !== 'transition') giveBack(name);
		element.removeAttribute(SNAP_MOVING_ATTRIBUTE);
		// Lay out before the page's own transition is back, or it would animate this.
		void element.offsetHeight;
		// Only what the size change moved; a scroll made meanwhile stays.
		for (const { node, top, left, heldTop, heldLeft } of hold.scrolled) {
			if (heldTop !== top && node.scrollTop === heldTop) node.scrollTop = top;
			if (heldLeft !== left && node.scrollLeft === heldLeft) node.scrollLeft = left;
		}
		giveBack('transition');
		hold = null;
	};

	const freeze = () => {
		if (!motion) return;
		const { animation, from, to } = motion;
		const progress = animation.effect?.getComputedTiming().progress ?? 1;
		motion = null;
		draw(from + (to - from) * progress);
		animation.cancel();
	};

	const settle = (name: string | undefined) => {
		const index = hold ? hold.stops.findIndex((stop) => stop.name === name) : -1;
		if (!hold || index < 0) { letGo(); return; }
		freeze();
		clearTimeout(answer);
		answer = undefined;
		goal = name;
		const from = size;
		const to = hold.sizes[index];
		draw(to);
		if (from === to || prefersReducedMotion()) { rest(); return; }
		const animation = element.animate([{ transform: transform(from) }, { transform: transform(to) }], { duration: SETTLE_MS, easing: 'ease-out' });
		motion = { animation, from, to };
		animation.onfinish = () => {
			if (motion?.animation !== animation) return;
			motion = null;
			rest();
		};
	};

	const rest = () => {
		if (goal === at) { letGo(); return; }
		const { snap, run } = latest();
		const steps = snapSteps(snap?.stops.find((stop) => stop.name === goal)?.run);
		if (!steps || !run) { settle(at); return; }
		// The page draws its new size a moment later (drawn() lets go then).
		answer = setTimeout(() => {
			answer = undefined;
			settle(at);
		}, ANSWER_MS);
		run(effectInput(steps), element);
	};

	const endPress = () => {
		press = null;
		window.removeEventListener('pointermove', onMove);
		window.removeEventListener('pointerup', onUp);
		window.removeEventListener('pointercancel', onCancel);
		window.removeEventListener('lostpointercapture', onLost, true);
	};

	const onMove = (event: PointerEvent) => {
		if (!press || event.pointerId !== press.id) return;
		const now = position(event);
		press.samples = [...press.samples.filter((sample) => event.timeStamp - sample.time <= FLICK_WINDOW_MS), { time: event.timeStamp, at: now }];
		if (!press.dragging) {
			if (Math.abs(now - press.start) < SNAP_START_PX) return;
			if (motion) {
				freeze();
				press.start = now;
			}
			if (!hold && !take()) { endPress(); return; }
			clearTimeout(answer);
			answer = undefined;
			press.from = unpulledSize(size, Math.min(...hold!.sizes), hold!.full);
			press.dragging = true;
			press.handle.setPointerCapture(press.id);
		}
		draw(pulledSize(press.from + growth() * (now - press.start), Math.min(...hold!.sizes), hold!.full));
	};

	/** After a tap that caught it on its way. */
	const carryOn = () => {
		if (hold && !motion && (answer === undefined || goal === at)) settle(goal);
	};

	const onUp = (event: PointerEvent) => {
		if (!press || event.pointerId !== press.id) return;
		const { dragging, samples } = press;
		endPress();
		if (dragging) {
			swallowNextClick();
			const velocity = growth() * snapVelocity([...samples, { time: event.timeStamp, at: position(event) }], event.timeStamp);
			settle(hold!.stops[snapStop(hold!.sizes, size, velocity)].name);
		} else carryOn();
	};

	const stopPress = () => {
		const dragging = press?.dragging;
		endPress();
		if (dragging) settle(at);
		else carryOn();
	};
	const onCancel = (event: PointerEvent) => {
		if (press && event.pointerId === press.id) stopPress();
	};
	// Touch gives the capture up from the pressed child first; only the handle's own loss counts.
	const onLost = (event: PointerEvent) => {
		if (press?.dragging && event.pointerId === press.id && !press.handle.hasPointerCapture(press.id)) stopPress();
	};

	const onPointerDown = (event: PointerEvent) => {
		const { snap } = latest();
		if (!snap || snap.disabled || press || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
		const handle = pressedHandle(element, event.target as Element, snap.handle);
		if (!handle || !claimPress(event)) return;
		freeze();
		const start = position(event);
		press = { id: event.pointerId, handle, start, from: 0, dragging: false, samples: [{ time: event.timeStamp, at: start }] };
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
		window.addEventListener('lostpointercapture', onLost, true);
	};

	// A link or picture in the handle would start the browser's own drag, and
	// text a selection; either ends the pointer's events.
	const keepPointer = (event: Event) => {
		if (press) event.preventDefault();
	};
	element.addEventListener('dragstart', keepPointer);
	element.addEventListener('selectstart', keepPointer);

	// The handle leaves scrolling along the drag to nobody, so a touch reaches us.
	const setTouchAction = () => {
		const { snap } = latest();
		const handles = new Set(snap && !snap.disabled ? handlesOf(element, snap.handle) : []);
		for (const [handle, before] of touched) {
			if (handles.has(handle)) continue;
			handle.style.touchAction = before;
			touched.delete(handle);
		}
		for (const handle of handles) {
			if (!touched.has(handle)) touched.set(handle, handle.style.touchAction);
			handle.style.touchAction = vertical() ? 'pan-x' : 'pan-y';
		}
	};
	// Handles inside other Components can be drawn later than this element.
	const observer = new MutationObserver(setTouchAction);
	observer.observe(element, { childList: true, subtree: true });

	return {
		onPointerDown,
		/** After each draw of the element. */
		drawn: () => {
			const { snap } = latest();
			setTouchAction();
			// A redraw may write the page's own inline styles: keep them for later.
			if (hold)
				for (const [name, own] of hold.own) {
					const now = element.style.getPropertyValue(name);
					const marked = name === 'transform' || element.style.getPropertyPriority(name) === 'important';
					if (now === own && marked) continue;
					hold.page.set(name, now);
					element.style.setProperty(name, own, name === 'transform' ? '' : 'important');
				}
			const before = at;
			at = snap && !snap.disabled ? snap.at : undefined;
			if (at === undefined) {
				if (press) endPress();
				letGo();
				return;
			}
			if (before === undefined || before === at || press?.dragging) return;
			if (hold && goal === at) {
				if (!motion && !press) letGo(); // the page has the size it was asked for
			} else if (hold) settle(at);
			else if (!prefersReducedMotion() && take(before)) settle(at);
		},
		destroy: () => {
			if (press) endPress();
			letGo();
			observer.disconnect();
			element.removeEventListener('dragstart', keepPointer);
			element.removeEventListener('selectstart', keepPointer);
			for (const [handle, before] of touched) handle.style.touchAction = before;
		}
	};
};

export function TemplateSnap({ tag, props, rootRef, children }: {
	tag: string;
	props: Record<string, any>;
	rootRef?: (element: Element | null) => void;
	children?: React.ReactNode;
}) {
	const run = React.useContext(ComponentLocalControl);
	const spec = props['data-tt-snap'];
	const snap = React.useMemo(() => parseSnap(spec), [spec]);
	const latest = React.useRef({ snap, run });
	latest.current = { snap, run };
	const forwarded = React.useRef(props.ref);
	forwarded.current = props.ref;
	const element = React.useRef<HTMLElement | null>(null);
	const mover = React.useRef<ReturnType<typeof createSnap> | null>(null);

	React.useLayoutEffect(() => {
		if (!element.current) return;
		const own = createSnap(element.current, () => latest.current);
		mover.current = own;
		return () => {
			mover.current = null;
			own.destroy();
		};
	}, [tag]);
	React.useLayoutEffect(() => { mover.current?.drawn(); });

	const setElement = React.useCallback((node: HTMLElement | null) => {
		element.current = node;
		const outer = forwarded.current;
		if (typeof outer === 'function') outer(node);
		else if (outer && typeof outer === 'object') outer.current = node;
		rootRef?.(node);
	}, [rootRef]);

	const rest = { ...props };
	delete rest.ref;
	return React.createElement(tag, { ...rest, ref: setElement, onPointerDown: (event: React.PointerEvent) => mover.current?.onPointerDown(event.nativeEvent) }, children);
}
