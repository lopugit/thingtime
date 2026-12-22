import React from 'react';

// Scroll-to-element helpers shared by template nodes, Builder blocks, in-page
// #id links and the $ui scroll operation. Nothing here navigates, polls,
// changes focus without being asked, or reads anything but the page's own DOM.

export type ScrollBehaviorChoice = 'smooth' | 'auto';
export type ScrollBlock = 'start' | 'center' | 'end' | 'nearest';

const prefersReducedMotion = (): boolean => {
	try {
		return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
	} catch {
		return false;
	}
};

/** "smooth" unless the visitor asked the system for reduced motion. */
export const scrollBehavior = (requested: unknown, fallback: ScrollBehaviorChoice = 'smooth'): ScrollBehavior => {
	const wanted = requested === 'auto' || requested === 'instant' ? 'auto' : requested === 'smooth' ? 'smooth' : fallback;
	return wanted === 'smooth' && prefersReducedMotion() ? 'auto' : wanted;
};

export const scrollBlock = (value: unknown, fallback: ScrollBlock): ScrollBlock =>
	value === 'start' || value === 'center' || value === 'end' || value === 'nearest' ? value : fallback;

/** An element id from "#results" or "results". Ids are the page's own; a
 * value with whitespace or nothing after "#" is not one. */
export const targetId = (value: unknown): string | null => {
	if (typeof value !== 'string') return null;
	let id = value.startsWith('#') ? value.slice(1) : value;
	try {
		id = decodeURIComponent(id);
	} catch {}
	return id && id.length <= 512 && !/\s/.test(id) ? id : null;
};

/** The element a page-relative scroll moves: the nearest scrolling ancestor,
 * else the document. */
export const scrollingAncestor = (from: Element | null): Element | null => {
	for (let node = from?.parentElement ?? null; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
		const style = getComputedStyle(node);
		if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) return node;
	}
	return null;
};

/**
 * Scroll to an element id, or to the top or bottom of the page (or of the
 * scrolling panel the control sits in). Returns false when nothing could be
 * scrolled, e.g. an id that is not on the page.
 */
export const scrollToTarget = (
	target: unknown,
	options: { behavior?: unknown; block?: unknown; origin?: Element | null; offset?: unknown } = {}
): boolean => {
	if (typeof document === 'undefined') return false;
	const behavior = scrollBehavior(options.behavior);
	if (target === 'top' || target === 'bottom') {
		const panel = scrollingAncestor(options.origin ?? null);
		const top = target === 'top' ? 0 : (panel ?? document.scrollingElement ?? document.documentElement).scrollHeight;
		if (panel) panel.scrollTo({ top, behavior });
		else window.scrollTo({ top, behavior });
		return true;
	}
	const id = targetId(target);
	const element = id ? document.getElementById(id) : null;
	if (!element) return false;
	const offset = typeof options.offset === 'number' && Number.isFinite(options.offset) ? Math.max(-10_000, Math.min(10_000, options.offset)) : 0;
	if (offset) {
		const panel = scrollingAncestor(element);
		const box = element.getBoundingClientRect();
		if (panel) panel.scrollTo({ top: panel.scrollTop + box.top - panel.getBoundingClientRect().top - offset, behavior });
		else window.scrollTo({ top: window.scrollY + box.top - offset, behavior });
	} else element.scrollIntoView({ behavior, block: scrollBlock(options.block, 'start'), inline: 'nearest' });
	return true;
};

/** Move keyboard focus to an element id (a $ui focus step). */
export const focusTarget = (target: unknown, options: { preventScroll?: unknown; select?: unknown } = {}): boolean => {
	const id = targetId(target);
	const element = id && typeof document !== 'undefined' ? document.getElementById(id) : null;
	if (!element || typeof (element as HTMLElement).focus !== 'function') return false;
	(element as HTMLElement).focus({ preventScroll: options.preventScroll === true });
	if (options.select === true && typeof (element as HTMLInputElement).select === 'function') (element as HTMLInputElement).select();
	return true;
};

/** A bound reveal value asks to be shown: a non-empty id, a finite number or
 * true. A template token turns false into the text "false", which does not. */
export const revealRequested = (value: unknown): boolean =>
	(typeof value === 'string' && value !== '' && value !== 'false') || (typeof value === 'number' && Number.isFinite(value)) || value === true;

/**
 * data-tt-reveal: when the bound value changes to a selected value, scroll the
 * element into the nearest visible area. An unchanged value leaves scrolling
 * alone, so background refreshes never pull the page around.
 */
export const useReveal = (ref: React.RefObject<Element | null>, value: unknown, enabled: boolean, options: { behavior?: unknown; block?: unknown } = {}): void => {
	const behavior = options.behavior;
	const block = options.block;
	React.useLayoutEffect(() => {
		if (!enabled || !revealRequested(value)) return;
		ref.current?.scrollIntoView({ behavior: behavior === undefined ? 'auto' : scrollBehavior(behavior), block: scrollBlock(block, 'nearest'), inline: 'nearest' });
		// eslint-disable-next-line react-hooks/exhaustive-deps -- ref is stable; reveal again only when the bound value changes
	}, [enabled, value]);
};

/** Measure an element by id and return its bounding rect rounded to whole pixels, or null if missing. */
export const measureTarget = (target: unknown): { width: number; height: number; top: number; left: number; bottom: number; right: number; x: number; y: number } | null => {
	if (typeof document === 'undefined') return null;
	const id = targetId(target);
	const element = id ? document.getElementById(id) : null;
	if (!element || typeof element.getBoundingClientRect !== 'function') return null;
	const rect = element.getBoundingClientRect();
	const round = (n: number) => Math.round(n);
	return {
		width: round(rect.width),
		height: round(rect.height),
		top: round(rect.top),
		left: round(rect.left),
		bottom: round(rect.bottom),
		right: round(rect.right),
		x: round(rect.x),
		y: round(rect.y)
	};
};
