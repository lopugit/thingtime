import React from 'react';
import { useContentExecutionHeld } from './ContentExecutionHold';
import { Box } from '@chakra-ui/react';
import { useLocation, useNavigate } from 'react-router';
import { useLopu } from '~/components/Lopu/useLopu';
import { exceedsLimit } from '~/api/utils/subscriptions/featureLimits';
import { useFeatureLimits } from './featureLimitsContext';
import { CarouselPositions, ComponentCarousels } from './ComponentCarousel';
import { LOCAL_UI_ACTION, localFieldInput, localQueryHref, reduceLocalUi } from '../Actions/localUiAction';
import { batchSteps, isLocalEffect, isPageInput, runLocalEffect } from '../Actions/localUiEffects';
import { componentNavigationState, componentPageHref, hasComponentBackEntry } from './componentNavigation';
import { ownsAuthoredControl } from './authoredControlOwnership';
import { ComponentDataScope } from './ComponentSelect';
import { ComponentLocalControl } from './NativeComponentControls';
import { deferredUiFieldAck } from '../Kinds/HtmlThingRenderer';
import { useWebpageRuntime } from './webpageRuntime';
import {
	clickTtActionForEnter,
	useTtActionClicks,
	type TtActionConfirmHandler,
	type TtActionUnownedHandler
} from '../Actions/useTtActionClicks';

/** A saved Component already handles its own controls inside its LiveTemplate. */
export const isExpandedPageControl = (target: { closest: (selector: string) => Element | null } | null): boolean =>
	!!target && !target.closest('[data-live], [data-tt-native-upload], [data-tt-discussion]');

export const isExpandedPageAction = (target: { closest: (selector: string) => Element | null } | null): boolean =>
	isExpandedPageControl(target) && !!target?.closest('[data-tt-action]');

/** A page-level fallback must never collect fields from unrelated rows. */
export const expandedActionGroup = (control: HTMLElement, boundary: HTMLElement): HTMLElement => {
	const group = control.closest<HTMLElement>('[data-tt-action-group]');
	return group && ownsAuthoredControl(boundary, group) ? group : control;
};

export const PageActionSurface = ({
	actionEnabled,
	onUnowned,
	confirm,
	surfaceRef,
	...props
}: React.ComponentProps<typeof Box> & {
	actionEnabled: boolean;
	onUnowned?: TtActionUnownedHandler;
	confirm?: TtActionConfirmHandler;
	surfaceRef?: React.Ref<HTMLDivElement>;
}) => {
	const held = useContentExecutionHeld();
	actionEnabled = actionEnabled && !held;
	const runtime = useWebpageRuntime();
	const limits = useFeatureLimits();
	const [carousels] = React.useState(() => new CarouselPositions());
	const parentScope = React.useContext(ComponentDataScope);
	const navigate = useNavigate();
	const location = useLocation();
	const lopu = useLopu();
	// eslint-disable-next-line react-hooks/exhaustive-deps -- opaque local state generation
	const identity = React.useMemo(() => ({}), [runtime.identity, location.key]);
	const [local, setLocal] = React.useState<{ identity: object; values: Record<string, unknown> }>({ identity, values: {} });
	const values = local.identity === identity ? local.values : {};
	const heldRef = React.useRef(held);
	heldRef.current = held;
	const onLocal = (input: Record<string, unknown>, origin?: Element | null) => {
		// Native adapters may retain a callback across an async event.
		if (heldRef.current) return;
		const steps = batchSteps(input);
		if (steps) {
			for (const step of steps) onLocal(step, origin);
			return;
		}
		if (isLocalEffect(input)) {
			runLocalEffect(input, origin);
			return;
		}
		// The same transition as LiveTemplate: the control paints first, the
		// lists that read page state redraw behind it.
		if (isPageInput(input)) {
			React.startTransition(() => {
				if (input.op === 'query') runtime.setPageQuery(input.params, input.merge === true, input.clearSelection);
				else if (input.op === 'toggle-member' || input.op === 'clear-selection') runtime.updatePageSelection(input);
				else runtime.updatePageState(input);
			});
			return;
		}
		if (input.op === 'slide') {
			carousels.move(input);
			return;
		}
		if (input.op === 'query' || input.op === 'back') {
			if (input.op === 'back' && hasComponentBackEntry(runtime.pageId, location, location.state)) {
				navigate(-1);
				return;
			}
			const params = input.op === 'query' && input.merge === true && input.params && typeof input.params === 'object' && !Array.isArray(input.params) ? { ...runtime.query, ...input.params } : input.params;
			const href = localQueryHref(runtime.pageId, params);
			if (href) {
				const to = componentPageHref(runtime.pageId, location, href);
				navigate(to, { state: input.op === 'query' ? componentNavigationState(runtime.pageId, location, to) : undefined, replace: input.op === 'query' && input.replace === true });
			}
			return;
		}
		if (input.op === 'copy' && typeof input.value === 'string' && !exceedsLimit(limits.copyTextChars, input.value.length)) {
			if (!navigator.clipboard) lopu({ title: 'Clipboard unavailable', description: 'Copy is available on secure pages.', status: 'info' });
			else void navigator.clipboard.writeText(input.value)
				.then(() => lopu({ title: 'Copied', status: 'success' }))
				.catch(() => lopu({ title: 'Could not copy', description: 'Your browser did not allow clipboard access.', status: 'error' }));
			return;
		}
		// $ui toast: the page's own short message through the Lopu notification.
		if (input.op === 'toast' && typeof input.title === 'string' && input.title.trim()) {
			const status = input.status === 'success' || input.status === 'error' ? input.status : 'info';
			lopu({ title: input.title.trim().slice(0, 120), ...(typeof input.description === 'string' && input.description.trim() ? { description: input.description.trim().slice(0, 400) } : {}), status });
			return;
		}
		if (input.op === 'search' && typeof input.value === 'string') {
			navigate(`/search?q=${encodeURIComponent(input.value)}`);
			return;
		}
		setLocal((previous) => ({ identity, values: reduceLocalUi(previous.identity === identity ? previous.values : {}, parentScope, input, limits) }));
	};
	const onAction = useTtActionClicks({ onUnowned, confirm, onLocal, fallbackGroup: expandedActionGroup });
	const onPageAction = actionEnabled ? (event: React.MouseEvent<HTMLDivElement>) => {
		if (isExpandedPageAction(event.target as Element)) onAction(event);
	} : undefined;
	return <ComponentCarousels.Provider value={carousels}><ComponentLocalControl.Provider value={actionEnabled ? onLocal : null}>
		<ComponentDataScope.Provider value={{ ...parentScope, ...values, ...(runtime.pageId ? { query: runtime.query, last: runtime.last, viewer: runtime.viewer, page: { id: runtime.pageId, selection: runtime.selection } } : {}) }}>
		<Box key={runtime.identity.key}
		{...props}
		ref={surfaceRef}
		onClickCapture={onPageAction}
		onMouseDownCapture={onPageAction}
		onContextMenuCapture={onPageAction}
		onChangeCapture={actionEnabled ? (event: React.ChangeEvent<HTMLDivElement>) => {
			const field = event.target as HTMLInputElement;
			if (!isExpandedPageControl(field) || field.getAttribute('data-tt-action') !== LOCAL_UI_ACTION) return;
			try {
				const input = localFieldInput(field, JSON.parse(field.getAttribute('data-tt-action-inputs') || '{}'));
				const applied = deferredUiFieldAck(field);
				if (applied) React.startTransition(() => { onLocal(input); applied(); });
				else onLocal(input);
			} catch {}
		} : undefined}
		onKeyDownCapture={actionEnabled ? (event: React.KeyboardEvent<HTMLDivElement>) => {
			if (isExpandedPageControl(event.target as Element)) clickTtActionForEnter(event, true);
		} : undefined}
		/>
		</ComponentDataScope.Provider>
	</ComponentLocalControl.Provider></ComponentCarousels.Provider>;
};
