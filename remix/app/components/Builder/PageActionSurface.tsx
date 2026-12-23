import React from 'react';
import { useContentExecutionHeld } from './ContentExecutionHold';
import { Box } from '@chakra-ui/react';
import { useLocation, useNavigate } from 'react-router';
import { useLopu } from '~/components/Lopu/useLopu';
import { useFeatureLimits } from './featureLimitsContext';
import { CarouselPositions, ComponentCarousels } from './ComponentCarousel';
import { ITEM_STATES, LOCAL_UI_ACTION, localFieldInput, reduceLocalUi } from '../Actions/localUiAction';
import { runPageUi } from './pageUi';
import { useKeepItemStates, usePersistedItemStates } from './usePersistedItemStates';
import { useShellCommand, useShellScope } from '../Shell/shellContext';
import { ownsAuthoredControl } from './authoredControlOwnership';
import { MAP_POINT_ATTRIBUTE } from './componentFormFields';
import { ComponentDataScope, PAGE_QUERY, PageQueryScope } from './ComponentSelect';
import { ComponentLocalControl } from './NativeComponentControls';
import { deferredUiFieldAck } from '../Kinds/HtmlThingRenderer';
import { useVisitRuntime, useWebpageRuntime } from './webpageRuntime';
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

/** A page-level fallback must never collect fields from unrelated rows. A map
 * marker is its own form, as it is inside a Component. */
export const expandedActionGroup = (control: HTMLElement, boundary: HTMLElement): HTMLElement => {
	for (const selector of ['[data-tt-action-group]', `[${MAP_POINT_ATTRIBUTE}]`]) {
		const group = control.closest<HTMLElement>(selector);
		if (group && ownsAuthoredControl(boundary, group)) return group;
	}
	return control;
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
	const visitRuntime = useVisitRuntime();
	const limits = useFeatureLimits();
	const [carousels] = React.useState(() => new CarouselPositions());
	const parentScope = React.useContext(ComponentDataScope);
	const navigate = useNavigate();
	const location = useLocation();
	const lopu = useLopu();
	const shell = useShellScope();
	const command = useShellCommand();
	// eslint-disable-next-line react-hooks/exhaustive-deps -- opaque local state generation
	const identity = React.useMemo(() => ({}), [runtime.identity, location.key]);
	const itemStates = usePersistedItemStates(identity, 'page', 'page');
	const { values: initialValues, note: noteItemState } = itemStates;
	const [local, setLocal] = React.useState<{ identity: object; values: Record<string, unknown> }>({ identity, values: initialValues });
	const values = local.identity === identity ? local.values : initialValues;
	// Lists from several sources can meet here, so no single load proves that
	// an item is gone: entries stay until they are cleared or the viewer signs out.
	useKeepItemStates(itemStates, values[ITEM_STATES]);
	const heldRef = React.useRef(held);
	heldRef.current = held;
	const onLocal = React.useCallback(function run(input: Record<string, unknown>, origin?: Element | null) {
		// Native adapters may retain a callback across an async event.
		if (heldRef.current) return;
		if (runPageUi(input, origin, { runtime: visitRuntime, carousels, navigate, location, lopu, limits, command }, run)) return;
		noteItemState(input);
		setLocal((previous) => ({ identity, values: reduceLocalUi(previous.identity === identity ? previous.values : initialValues, parentScope, input, limits) }));
	}, [visitRuntime, carousels, navigate, location, lopu, limits, command, identity, initialValues, noteItemState, parentScope]);
	const onAction = useTtActionClicks({ onUnowned, confirm, onLocal, fallbackGroup: expandedActionGroup });
	const onPageAction = actionEnabled ? (event: React.MouseEvent<HTMLDivElement>) => {
		if (isExpandedPageAction(event.target as Element)) onAction(event);
	} : undefined;
	const { pageId, last, viewer, selection, query } = runtime;
	const scope = React.useMemo(
		() => ({ ...parentScope, shell, ...values, ...(pageId ? { [PAGE_QUERY]: true, last, viewer, page: { id: pageId, selection } } : {}) }),
		[parentScope, shell, values, pageId, last, viewer, selection]
	);
	const parentQuery = React.useContext(PageQueryScope);
	return <ComponentCarousels.Provider value={carousels}><ComponentLocalControl.Provider value={actionEnabled ? onLocal : null}>
		<PageQueryScope.Provider value={pageId ? query : parentQuery}><ComponentDataScope.Provider value={scope}>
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
		</ComponentDataScope.Provider></PageQueryScope.Provider>
	</ComponentLocalControl.Provider></ComponentCarousels.Provider>;
};
