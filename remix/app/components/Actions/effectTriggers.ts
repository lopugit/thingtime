import { isGestureOnly, MAX_BATCH_STEPS, SCROLL_OPS } from './localUiEffects';

// tt-effect: run $ui steps when something happens, the way useEffect,
// timers, IntersectionObserver and keyboard shortcuts do in React.
//
//   { tag: 'tt-effect', props: { on: 'mount', run: { op: 'focus', target: 'search' } } }
//   { tag: 'tt-effect', props: { on: 'change', deps: '{query.sort}', debounceMs: 300, run: { op: 'scroll', target: 'results' } } }
//   { tag: 'tt-effect', props: { on: 'interval', intervalMs: 5000, times: 10, run: { op: 'slide', carousel: 'hero', direction: 'next' } } }
//   { tag: 'tt-effect', props: { on: 'visible', once: true, rootMargin: '400px', run: { op: 'set', scope: 'page', key: 'max', value: 'all' } } }
//   { tag: 'tt-effect', props: { on: 'key', keys: ['Escape', 'mod+k'], run: { op: 'focus', target: 'search' } } }
//   { tag: 'tt-effect', props: { on: 'focus', run: { op: 'set', scope: 'page', key: 'editing', value: true } } }
//   { tag: 'tt-effect', props: { on: 'scroll', threshold: 0.8, once: true, run: { op: 'set', scope: 'page', key: 'more', value: true } } }
//
// `run` is one $ui step or a list of them (run in order, like a batch). Steps
// are only $ui operations: an effect never runs an Action, so nothing runs as
// the visitor without their gesture. Automatic triggers (mount, change,
// interval, visible, hidden, focus, blur, scroll) also skip gesture-only
// steps — clipboard, downloads, toasts and leaving the page. A key press is
// the visitor's own gesture, so `on: 'key'` may run every $ui step. Effects
// stop when their node leaves the page, and never run in the Builder's
// Layout and Builder modes or in a display-only render.

export const EFFECT_TRIGGERS = ['mount', 'change', 'interval', 'visible', 'hidden', 'focus', 'blur', 'scroll', 'key'] as const;
export type EffectTrigger = (typeof EFFECT_TRIGGERS)[number];

/** The shortest repeat: one animation frame. */
export const MIN_INTERVAL_MS = 16;

export type EffectSpec = {
	on: EffectTrigger;
	steps: Record<string, unknown>[];
	/** A stable key for the dependency values (`change`). */
	deps: string;
	immediate: boolean;
	debounceMs: number;
	intervalMs: number;
	times: number | null;
	once: boolean;
	rootMargin: string | undefined;
	threshold: number;
	keys: KeyChord[];
	preventDefault: boolean;
	inFields: boolean;
	scope: 'page' | 'self';
};

const finite = (value: unknown, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number => {
	const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
	return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

const ROOT_MARGIN = /^-?\d{1,5}(?:\.\d+)?(?:px|%)(?:\s+-?\d{1,5}(?:\.\d+)?(?:px|%)){0,3}$/;

const stableKey = (value: unknown): string => {
	if (value === undefined) return '';
	try {
		return JSON.stringify(value) ?? '';
	} catch {
		return String(value);
	}
};

/** How far through a scroll range `position` is, from 0 to 1. A range that
 * cannot scroll is 0. */
export const scrollRatio = (position: number, span: number): number =>
	!Number.isFinite(position) || !Number.isFinite(span) || span <= 0 ? 0 : Math.min(1, Math.max(0, position / span));

/** `threshold` 0 fires whenever it scrolls. Above that, the steps run once
 * when the ratio crosses the threshold going forward. */
export const scrollCrossed = (previous: boolean, ratio: number, threshold: number): { next: boolean; fire: boolean } => {
	if (!(threshold > 0)) return { next: true, fire: true };
	const past = ratio + 1e-9 >= threshold;
	return { next: past, fire: past && !previous };
};

/** Steps that can scroll something themselves, so may fire a scroll effect again. */
export const stepsScroll = (steps: Record<string, unknown>[]): boolean =>
	steps.some((step) => SCROLL_OPS.has(String(step.op)) || step.op === 'slide' || (step.op === 'focus' && step.preventScroll !== true));

/** True when focus moved to a node still inside the effect. */
export const focusStayedInside = (root: { contains: (node: Node) => boolean } | null, next: Node | null): boolean =>
	!!root && !!next && root.contains(next);

/** True once `recent` has recorded more than `limit` runs in the last `windowMs`. */
export const effectBurstStopped = (recent: number[], now: number, limit = 50, windowMs = 1000): boolean => {
	const kept = recent.filter((at) => now - at < windowMs);
	kept.push(now);
	recent.length = 0;
	recent.push(...kept);
	return kept.length > limit;
};

/** The $ui steps an effect may run for a trigger. */
export const effectSteps = (run: unknown, on: EffectTrigger): Record<string, unknown>[] => {
	const list = Array.isArray(run) ? run : run && typeof run === 'object' ? [run] : [];
	const steps: Record<string, unknown>[] = [];
	for (const step of list) {
		if (!step || typeof step !== 'object' || Array.isArray(step)) continue;
		const input = step as Record<string, unknown>;
		if (typeof input.op !== 'string' || input.op === 'batch') continue;
		if (on !== 'key' && isGestureOnly(input)) continue;
		steps.push(input);
		if (steps.length >= MAX_BATCH_STEPS) break;
	}
	return steps;
};

/** Normalise tt-effect props, or null when there is nothing to run. */
export const effectSpec = (props: Record<string, unknown> | undefined): EffectSpec | null => {
	if (!props) return null;
	const on = (EFFECT_TRIGGERS as readonly string[]).includes(String(props.on)) ? (props.on as EffectTrigger) : 'mount';
	const steps = effectSteps(props.run, on);
	if (!steps.length) return null;
	const keys = on === 'key' ? (Array.isArray(props.keys) ? props.keys : [props.keys]).map(parseChord).filter((chord): chord is KeyChord => !!chord) : [];
	if (on === 'key' && !keys.length) return null;
	const timesValue = finite(props.times, NaN, 1);
	return {
		on,
		steps,
		deps: stableKey(props.deps),
		immediate: props.immediate === true,
		debounceMs: finite(props.debounceMs, 0, 0),
		intervalMs: finite(props.intervalMs, 1000, MIN_INTERVAL_MS),
		times: Number.isFinite(timesValue) ? Math.floor(timesValue) : null,
		once: props.once === true,
		rootMargin: typeof props.rootMargin === 'string' && ROOT_MARGIN.test(props.rootMargin.trim()) ? props.rootMargin.trim() : undefined,
		threshold: finite(props.threshold, 0, 0, 1),
		keys,
		preventDefault: props.preventDefault === true,
		inFields: props.inFields === true,
		scope: props.target === 'self' ? 'self' : 'page'
	};
};

/** One step list as a single $ui input. */
export const effectInput = (steps: Record<string, unknown>[]): Record<string, unknown> => (steps.length === 1 ? steps[0] : { op: 'batch', steps });

export type KeyChord = { key: string; mod: boolean; ctrl: boolean; meta: boolean; alt: boolean; shift: boolean | null };

const KEY_NAMES: Record<string, string> = {
	esc: 'escape',
	space: ' ',
	spacebar: ' ',
	up: 'arrowup',
	down: 'arrowdown',
	left: 'arrowleft',
	right: 'arrowright',
	return: 'enter',
	del: 'delete',
	plus: '+'
};

/** "Escape", "mod+k", "shift+?", "ctrl+alt+ArrowUp". `mod` is ⌘ on Apple
 * devices and Ctrl elsewhere. Unnamed modifiers must not be held; Shift is
 * ignored for a punctuation key unless named, since it often types it. */
export const parseChord = (value: unknown): KeyChord | null => {
	if (typeof value !== 'string') return null;
	const text = value.trim();
	if (!text || text.length > 40) return null;
	const parts = text === '+' ? ['+'] : text.split('+').map((part) => part.trim());
	const rawKey = parts.pop();
	if (!rawKey) return null;
	const chord: KeyChord = { key: '', mod: false, ctrl: false, meta: false, alt: false, shift: false };
	for (const part of parts) {
		const name = part.toLowerCase();
		if (name === 'mod') chord.mod = true;
		else if (name === 'ctrl' || name === 'control') chord.ctrl = true;
		else if (name === 'meta' || name === 'cmd' || name === 'command') chord.meta = true;
		else if (name === 'alt' || name === 'option') chord.alt = true;
		else if (name === 'shift') chord.shift = true;
		else return null;
	}
	const lower = rawKey.toLowerCase();
	chord.key = KEY_NAMES[lower] ?? lower;
	if (!chord.shift && chord.key.length === 1 && !/[a-z0-9]/.test(chord.key)) chord.shift = null;
	return chord;
};

export type KeyEventLike = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

export const chordMatches = (chord: KeyChord, event: KeyEventLike, apple: boolean): boolean => {
	if (typeof event.key !== 'string' || event.key.toLowerCase() !== chord.key) return false;
	const wantCtrl = chord.ctrl || (chord.mod && !apple);
	const wantMeta = chord.meta || (chord.mod && apple);
	if (event.ctrlKey !== wantCtrl || event.metaKey !== wantMeta || event.altKey !== chord.alt) return false;
	return chord.shift === null || event.shiftKey === chord.shift;
};

/** A key press inside a text field belongs to the field, except Escape. */
export const typingTarget = (target: unknown): boolean => {
	const element = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown } | null;
	if (!element || typeof element.tagName !== 'string') return false;
	const tag = element.tagName.toUpperCase();
	if (tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable === true) return true;
	return tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(String(element.type).toLowerCase());
};
