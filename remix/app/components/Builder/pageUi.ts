import React from 'react';
import type { Location, NavigateFunction } from 'react-router';
import { exceedsLimit, type FeatureLimits } from '~/api/utils/subscriptions/featureLimits';
import { PAGE_SELECTION_OPS, localQueryHref } from '../Actions/localUiAction';
import { batchSteps, isLocalEffect, isPageInput, runLocalEffect } from '../Actions/localUiEffects';
import type { CarouselPositions } from './ComponentCarousel';
import { componentNavigationState, componentPageHref, hasComponentBackEntry } from './componentNavigation';
import { NOT_RUN_IN_EDIT } from './seamlessMode';
import type { WebpageRuntime } from './webpageRuntime';

type Toast = { title: string; description?: string; status: 'info' | 'success' | 'error' };

export type PageUiTools = {
	runtime: WebpageRuntime;
	carousels: CarouselPositions;
	navigate: NavigateFunction;
	location: Location;
	lopu: (toast: Toast) => void;
	limits: FeatureLimits;
	// The app shell's `command` runner (components/Shell); absent outside it.
	command?: (input: Record<string, unknown>, origin: Element | null) => void;
};

/**
 * Run one `$ui` operation that acts on the page — effects, page state,
 * navigation, carousels, clipboard, toasts — the same way for a saved
 * Component (LiveTemplate) and for expanded Builder blocks (PageActionSurface).
 * `again` runs each step of a batch through the caller, so a batch can also
 * change the caller's own local state. Returns false for an operation on the
 * caller's own local state, which the caller then applies.
 */
export const runPageUi = (input: Record<string, unknown>, origin: Element | null | undefined, tools: PageUiTools, again: (step: Record<string, unknown>, origin?: Element | null) => void): boolean => {
	const { runtime, carousels, navigate, location, lopu, limits } = tools;
	const steps = batchSteps(input);
	if (steps) {
		for (const step of steps) again(step, origin);
		return true;
	}
	if (isLocalEffect(input)) {
		runLocalEffect(input, origin);
		return true;
	}
	// Page state redraws every list that reads it. The control that changed it
	// has already painted; the redraw runs as a transition so taps, selects and
	// typing never wait for it.
	if (isPageInput(input)) {
		React.startTransition(() => {
			if (input.op === 'query') runtime.setPageQuery(input.params, input.merge === true, input.clearSelection, input.persist === undefined ? undefined : input);
			else if (PAGE_SELECTION_OPS.has(String(input.op))) runtime.updatePageSelection(input);
			else runtime.updatePageState(input);
		});
		return true;
	}
	if (input.op === 'slide') {
		carousels.move(input);
		return true;
	}
	if (input.op === 'query' || input.op === 'back') {
		if (runtime.visit) {
			if (input.op === 'back') runtime.visit(null);
			else if (input.params && typeof input.params === 'object' && !Array.isArray(input.params))
				runtime.visit(input.merge === true ? { ...runtime.query, ...input.params } : { ...input.params }, input.replace === true);
			return true;
		}
		if (input.op === 'back' && hasComponentBackEntry(runtime.pageId, location, location.state)) {
			navigate(-1);
			return true;
		}
		// merge: true keeps every other query value and changes only these.
		const params = input.op === 'query' && input.merge === true && input.params && typeof input.params === 'object' && !Array.isArray(input.params) ? { ...runtime.query, ...input.params } : input.params;
		const href = localQueryHref(runtime.pageId, params);
		if (href) {
			const to = componentPageHref(runtime.pageId, location, href);
			// replace: true swaps the history entry instead of adding one.
			navigate(to, { state: input.op === 'query' ? componentNavigationState(runtime.pageId, location, to) : undefined, replace: input.op === 'query' && input.replace === true });
		}
		return true;
	}
	if (input.op === 'copy') {
		if (typeof input.value !== 'string' || exceedsLimit(limits.copyTextChars, input.value.length)) return true;
		if (!navigator.clipboard) {
			lopu({ title: 'Clipboard unavailable', description: 'Copy is available on secure pages.', status: 'info' });
			return true;
		}
		void navigator.clipboard
			.writeText(input.value)
			.then(() => lopu({ title: typeof input.toast === 'string' && input.toast.trim() ? input.toast.trim().slice(0, 120) : 'Copied', status: 'success' }))
			.catch(() => lopu({ title: 'Could not copy', description: 'Your browser did not allow clipboard access.', status: 'error' }));
		return true;
	}
	// $ui toast: the page's own short message through the Lopu notification.
	if (input.op === 'toast') {
		if (typeof input.title !== 'string' || !input.title.trim()) return true;
		const status = input.status === 'success' || input.status === 'error' ? input.status : 'info';
		lopu({ title: input.title.trim().slice(0, 120), ...(typeof input.description === 'string' && input.description.trim() ? { description: input.description.trim().slice(0, 400) } : {}), status });
		return true;
	}
	// These leave the page or change the viewer's app: not from the Builder's Edit mode.
	if (runtime.edit && (input.op === 'search' || input.op === 'command')) {
		lopu(NOT_RUN_IN_EDIT);
		return true;
	}
	if (input.op === 'search') {
		if (typeof input.value === 'string') navigate(`/search?q=${encodeURIComponent(input.value)}`);
		return true;
	}
	// $ui command: a named app-shell command (open the drawer, go back, …).
	if (input.op === 'command') {
		if (tools.command) tools.command(input, origin ?? null);
		else lopu({ title: 'Command unavailable', description: 'App commands run inside the Thingtime app.', status: 'info' });
		return true;
	}
	return false;
};
