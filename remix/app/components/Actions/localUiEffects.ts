import { isPageStateInput } from './localUiAction';
import { focusTarget, scrollToTarget } from '../Kinds/reveal';

// $ui operations that act on the page itself rather than on state, and the
// `batch` wrapper that runs several $ui steps from one control.
//
//   { op: 'scroll', target: 'results' | '#results' | 'top' | 'bottom', behavior?: 'smooth' | 'auto', block?: 'start' | 'center' | 'end' | 'nearest', offset?: px }
//   { op: 'focus', target: 'search', select?: true, preventScroll?: true }
//   { op: 'batch', steps: [{ op: 'set', scope: 'page', key: 'offset', value: 0 }, { op: 'scroll', target: 'results' }] }
//
// Like every $ui operation these change only presentation: they cannot read
// data, run an Action or reach anything outside the page's own elements.

export const SCROLL_OPS = new Set(['scroll', 'scrollTo']);
export const isLocalEffect = (input: Record<string, unknown>): boolean => SCROLL_OPS.has(String(input.op)) || input.op === 'focus';

/** Steps in one control; a batch never nests. */
export const MAX_BATCH_STEPS = 32;

export const batchSteps = (input: Record<string, unknown>): Record<string, unknown>[] | null => {
	if (input.op !== 'batch') return null;
	if (!Array.isArray(input.steps)) return [];
	return input.steps
		.slice(0, MAX_BATCH_STEPS)
		.filter((step): step is Record<string, unknown> => !!step && typeof step === 'object' && !Array.isArray(step) && step.op !== 'batch');
};

/** A change to state every component on the page reads (page state, page
 * query, page selection). These redraw lists, so they run as a transition. */
export const isPageInput = (input: Record<string, unknown>): boolean =>
	(input.op === 'query' && input.scope === 'page') ||
	(input.scope === 'page' && (input.op === 'toggle-member' || input.op === 'clear-selection')) ||
	isPageStateInput(input);

const nextFrame = (then: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => then()) : setTimeout(then, 16));

/**
 * Scroll or focus after the current change has painted. A target that a
 * pending redraw is about to add (a detail panel, the next page) is waited
 * for over a few frames, then given up on quietly.
 */
export const runLocalEffect = (input: Record<string, unknown>, origin?: Element | null): void => {
	const target = input.target ?? input.to ?? input.id;
	const attempt = () =>
		SCROLL_OPS.has(String(input.op))
			? scrollToTarget(target, { behavior: input.behavior, block: input.block, offset: input.offset, origin: origin ?? null })
			: focusTarget(target, { preventScroll: input.preventScroll, select: input.select });
	let frames = 0;
	const tick = () => {
		if (attempt() || ++frames > 45) return;
		nextFrame(tick);
	};
	nextFrame(tick);
};
