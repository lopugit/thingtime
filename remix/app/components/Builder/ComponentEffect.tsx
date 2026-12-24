import { nextFrameDeadline } from './frameTiming';
import React from 'react';
import { activityInterval, clearActivityInterval } from '~/activity/activityManager';
import { chordMatches, effectBurstStopped, effectInput, effectSpec, focusStayedInside, scrollCrossed, scrollRatio, stepsScroll, typingTarget } from '../Actions/effectTriggers';
import { ComponentLocalControl, NativeControlsEnabled } from './NativeComponentControls';
import { useStableWebpageRuntime } from './webpageRuntime';

const propsKey = (props: Record<string, unknown> | undefined): string => {
	try {
		return JSON.stringify(props ?? null) ?? '';
	} catch {
		return '';
	}
};

const CHANGE_LOOP_RUNS = 50;

/** How long after a touch, wheel or key scrolling is still the visitor's: a
 * fling keeps going after the finger lifts. Also the window the loop guard
 * counts a scroll effect's own runs in. */
const VISITOR_SCROLL_MS = 3000;
const VISITOR_INPUTS = ['wheel', 'touchmove', 'pointerdown', 'keydown'];

const applePlatform = (): boolean => {
	if (typeof navigator === 'undefined') return false;
	const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || navigator.userAgent;
	return /mac|iphone|ipad|ipod/i.test(platform);
};

/**
 * tt-effect (see ../Actions/effectTriggers for the syntax): runs $ui steps on
 * mount, when bound values change, on an interval, when it scrolls into or
 * out of view, when focus enters or leaves its children, when it scrolls, or
 * on a key press. It renders its children unchanged; visibility, focus, blur,
 * scroll and `target: "self"` key triggers wrap them in one block (or a 1px
 * marker when there are none) to observe.
 */
export function ComponentEffect({ props, children }: { props?: Record<string, unknown>; children?: React.ReactNode }) {
	const enabled = React.useContext(NativeControlsEnabled);
	const local = React.useContext(ComponentLocalControl);
	const { edit } = useStableWebpageRuntime();
	const key = propsKey(props);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- props are compared by value
	const spec = React.useMemo(() => effectSpec(props), [key]);
	const box = React.useRef<HTMLDivElement>(null);
	const active = enabled && !!local && !!spec;
	// The latest steps and dispatcher, so timers and observers are not
	// restarted each time the template redraws.
	const run = React.useRef<() => void>(() => {});
	run.current = () => {
		if (spec && local) local(effectInput(spec.steps), box.current);
	};
	const on = spec?.on;

	React.useEffect(() => {
		if (active && on === 'mount') run.current();
	}, [active, on]);

	// A change effect that changes its own dependencies would loop forever (as
	// a React effect that sets its own deps does). Past CHANGE_LOOP_RUNS runs in
	// one second it stops until the page reloads.
	const lastDeps = React.useRef<string | null>(null);
	const recent = React.useRef<number[]>([]);
	const looping = React.useRef(false);
	const deps = spec?.deps;
	const debounceMs = spec?.debounceMs ?? 0;
	const immediate = !!spec?.immediate;
	React.useEffect(() => {
		if (!active || on !== 'change' || deps === undefined) return;
		const previous = lastDeps.current;
		lastDeps.current = deps;
		if (looping.current || (previous === null ? !immediate : previous === deps)) return;
		const fire = () => {
			const now = Date.now();
			recent.current = [...recent.current.filter((at) => now - at < 1000), now];
			if (recent.current.length > CHANGE_LOOP_RUNS) {
				looping.current = true;
				console.warn('tt-effect stopped: its own steps keep changing its deps');
				return;
			}
			run.current();
		};
		if (!debounceMs) {
			fire();
			return;
		}
		const timer = setTimeout(fire, debounceMs);
		return () => clearTimeout(timer);
	}, [active, on, deps, debounceMs, immediate]);

	const intervalMs = spec?.intervalMs ?? 0;
	const times = spec?.times ?? null;
	const frame = props?.frame === true;
	const skipRepeat = props?.ignoreRepeat === true;
	React.useEffect(() => {
		if (!active || on !== 'interval') return;
		let count = 0;
		if (frame) {
			let due = performance.now() + intervalMs;
			let handle = 0;
			const paint = (now: number) => {
				if (document.hidden) due = now + intervalMs;
				else if (now >= due) {
					due = nextFrameDeadline(now, due, intervalMs);
					run.current();
					if (times !== null && ++count >= times) return;
				}
				handle = requestAnimationFrame(paint);
			};
			const reset = () => { due = performance.now() + intervalMs; };
			document.addEventListener('visibilitychange', reset);
			handle = requestAnimationFrame(paint);
			return () => {
				cancelAnimationFrame(handle);
				document.removeEventListener('visibilitychange', reset);
			};
		}
		const token = activityInterval(
			'timer:components/Builder/ComponentEffect',
			'Page effect',
			() => {
				run.current();
				if (times !== null && ++count >= times) clearActivityInterval(token);
			},
			intervalMs,
			{ local: true }
		);
		return () => clearActivityInterval(token);
	}, [active, on, intervalMs, times, frame]);

	const rootMargin = spec?.rootMargin;
	const threshold = spec?.threshold ?? 0;
	const once = !!spec?.once;
	React.useEffect(() => {
		const element = box.current;
		if (!active || (on !== 'visible' && on !== 'hidden') || !element || typeof IntersectionObserver !== 'function') return;
		let seen = false;
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const visible = entry.isIntersecting;
					const fire = on === 'visible' ? visible && !seen : !visible && seen;
					seen = visible;
					if (!fire) continue;
					run.current();
					if (once) observer.disconnect();
				}
			},
			{ rootMargin, threshold }
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [active, on, rootMargin, threshold, once]);

	const scope = spec?.scope ?? 'page';

	React.useEffect(() => {
		const element = box.current;
		if (!active || (on !== 'focus' && on !== 'blur') || !element) return;
		const name = on === 'focus' ? 'focusin' : 'focusout';
		let ran = false;
		let stopped = false;
		const recent: number[] = [];
		const listener = (event: Event) => {
			if (stopped) return;
			if (focusStayedInside(element, (event as FocusEvent).relatedTarget as Node | null)) return;
			if (once && ran) return;
			if (effectBurstStopped(recent, Date.now())) {
				stopped = true;
				element.removeEventListener(name, listener);
				console.warn('tt-effect stopped: focus kept firing its own steps');
				return;
			}
			ran = true;
			run.current();
			if (once) element.removeEventListener(name, listener);
		};
		element.addEventListener(name, listener);
		return () => element.removeEventListener(name, listener);
	}, [active, on, once]);

	const scrolls = !!spec && stepsScroll(spec.steps);
	React.useEffect(() => {
		const element = box.current;
		if (!active || on !== 'scroll' || !element) return;
		const page = scope !== 'self';
		const target: EventTarget = page ? window : element;
		const measure = (node: Element, before: boolean) =>
			scrollCrossed(
				before,
				page
					? scrollRatio(window.scrollY, document.documentElement.scrollHeight - window.innerHeight)
					: scrollRatio(node.scrollTop, node.scrollHeight - node.clientHeight),
				threshold
			);
		// Where each scroller already is. One added later starts at its top.
		const past = new WeakMap<Element, boolean>();
		if (threshold > 0) for (const node of page ? [element] : [element, ...element.querySelectorAll('*')]) past.set(node, measure(node, false).next);
		const moved = new Set<Element>();
		const recent: number[] = [];
		let visitorAt = -Infinity;
		let painting = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const fire = () => {
			// Only steps that scroll count as a loop. Any others run at most once
			// a frame, as an interval effect may.
			const now = Date.now();
			if (scrolls && now - visitorAt > VISITOR_SCROLL_MS && effectBurstStopped(recent, now, 50, VISITOR_SCROLL_MS)) {
				stop();
				console.warn('tt-effect stopped: scrolling kept firing its own steps');
				return;
			}
			run.current();
			if (once) stop();
		};
		const paint = () => {
			painting = 0;
			let crossed = false;
			for (const node of moved) {
				const { next, fire: crosses } = measure(node, past.get(node) ?? false);
				past.set(node, next);
				if (crosses) crossed = true;
			}
			moved.clear();
			if (!crossed) return;
			if (!debounceMs) {
				fire();
				return;
			}
			clearTimeout(timer);
			timer = setTimeout(fire, debounceMs);
		};
		const listener = (event: Event) => {
			moved.add(page ? element : (event.target as Element));
			if (!painting) painting = requestAnimationFrame(paint);
		};
		const visitor = () => {
			visitorAt = Date.now();
		};
		const stop = () => {
			clearTimeout(timer);
			cancelAnimationFrame(painting);
			target.removeEventListener('scroll', listener, !page);
			for (const name of VISITOR_INPUTS) window.removeEventListener(name, visitor, true);
		};
		// Scroll events do not bubble, so a scroller inside the wrapper is heard
		// in the capture phase. The window must not hear those.
		target.addEventListener('scroll', listener, { passive: true, capture: !page });
		if (scrolls) for (const name of VISITOR_INPUTS) window.addEventListener(name, visitor, { passive: true, capture: true });
		return stop;
	}, [active, on, scope, threshold, once, debounceMs, scrolls]);

	const chords = spec?.keys;
	const preventDefault = !!spec?.preventDefault;
	const inFields = !!spec?.inFields;
	React.useEffect(() => {
		if (!active || on !== 'key' || !chords?.length) return;
		const target: EventTarget | null = scope === 'self' ? box.current : typeof window === 'undefined' ? null : window;
		if (!target) return;
		const apple = applePlatform();
		const listener = (event: Event) => {
			const press = event as KeyboardEvent;
			if (press.defaultPrevented || press.isComposing) return;
			// In the Builder's Edit mode a key belongs to the editor unless the person interacts with the page.
			if (edit && !edit.interacting.current) return;
			if (!inFields && press.key !== 'Escape' && typingTarget(press.target)) return;
			if (!chords.some((chord) => chordMatches(chord, press, apple))) return;
			if (preventDefault) press.preventDefault();
			if (skipRepeat && press.repeat) return;
			run.current();
		};
		target.addEventListener('keydown', listener);
		return () => target.removeEventListener('keydown', listener);
	}, [active, on, scope, chords, preventDefault, inFields, skipRepeat, edit]);

	const wraps = on === 'visible' || on === 'hidden' || on === 'focus' || on === 'blur' || on === 'scroll' || (on === 'key' && scope === 'self');
	if (!wraps) return <>{children}</>;
	const empty = children === undefined || children === null || (Array.isArray(children) && children.length === 0);
	return (
		<div ref={box} data-tt-effect={on} {...(empty ? { 'aria-hidden': true, style: { height: 1 } } : {})}>
			{empty ? null : children}
		</div>
	);
}
