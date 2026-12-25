// data-tt-keep-scroll="<name>": a scrolling element remembers where it was
// scrolled to, and an element with the same name drawn later on the same page,
// for the same viewer, goes back there. The memory is this module's own map: it
// lasts as long as the tab, is never stored, and is no page state, so
// remembering redraws nothing.

type Position = readonly [top: number, left: number];

const kept = new Map<string, Position>();
// The name each drawn element last had, to tell a renamed list from a new one.
const named = new WeakMap<Element, string>();
// Elements still being put back, each with the way to stop.
const restoring = new Map<Element, () => void>();

/** How long a list may take to grow as far as its remembered position. */
export const KEEP_SCROLL_WAIT_MS = 3000;
const PERSON_EVENTS = ['wheel', 'touchstart', 'pointerdown'];

/** One memory per viewer, page and name: a position never follows a change of account. */
export const keptScrollKey = (viewerId: string | null | undefined, pageId: string, name: string): string =>
	JSON.stringify([viewerId || 'anonymous', pageId, name]);

/** An explicit scroll wins: stop putting a position back in every list around `target`. */
export const stopKeptScroll = (target: Element | null | undefined): void => {
	if (target) for (const [element, stop] of [...restoring]) if (element.contains(target)) stop();
};

const restore = (element: Element, [top, left]: Position): void => {
	restoring.get(element)?.();
	const stop = () => {
		if (restoring.get(element) !== stop) return;
		restoring.delete(element);
		clearTimeout(timer);
		grown?.disconnect();
		added?.disconnect();
		for (const type of PERSON_EVENTS) element.removeEventListener(type, stop);
		window.removeEventListener('keydown', stop, true);
	};
	const put = () => {
		// Instant, also where CSS asks for smooth scrolling. The browser stops at the end of a list
		// that is still too short, so each try goes as far as the rows drawn so far allow.
		element.scrollTo({ top, left, behavior: 'instant' });
		if (Math.abs(element.scrollTop - top) <= 1 && Math.abs(element.scrollLeft - left) <= 1) stop();
	};
	// Rows that come later make a child taller or add one. Each is a reason to try again.
	const grown = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(put);
	const added = typeof MutationObserver === 'undefined' ? null : new MutationObserver((records) => {
		for (const record of records) for (const node of Array.from(record.addedNodes)) if (node.nodeType === 1) grown?.observe(node as Element);
		put();
	});
	const timer = setTimeout(stop, KEEP_SCROLL_WAIT_MS);
	restoring.set(element, stop);
	// The person's own scroll, press or key ends it at once. Their position is then remembered as usual.
	for (const type of PERSON_EVENTS) element.addEventListener(type, stop, { passive: true });
	window.addEventListener('keydown', stop, true);
	for (const child of Array.from(element.children)) grown?.observe(child);
	added?.observe(element, { childList: true });
	put();
};

/**
 * Remember where `element` is scrolled to under `key` (keptScrollKey), and put back what was
 * remembered there. Call it when the element is drawn, and the returned function when it leaves.
 * A second call for the same element and key moves nothing, so a ref that React attaches again is safe.
 */
export const keepScroll = (element: Element, key: string): (() => void) => {
	const before = named.get(element);
	named.set(element, key);
	const remember = () => {
		// An element that has left the page reads 0, and one on its way back is not yet where the person left it.
		if (element.isConnected && !restoring.has(element)) kept.set(key, [element.scrollTop, element.scrollLeft]);
	};
	// The browser sends at most one scroll event per frame.
	element.addEventListener('scroll', remember, { passive: true });
	// A list that takes a new name while it stays drawn (the name holds a filter value) starts at the top.
	const position = before === key ? undefined : kept.get(key) ?? (before === undefined ? undefined : ([0, 0] as const));
	if (position) restore(element, position);
	// A restore under way ends by itself: it must outlive a ref that is attached again.
	return () => element.removeEventListener('scroll', remember);
};
