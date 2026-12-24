import { pressPatch } from './frameTiming';
import { activityInterval, clearActivityInterval } from '~/activity/activityManager';
import { ComponentDataScope } from './ComponentSelect';
import { ComponentInstanceIdentity } from './componentInstanceIdentity';
import { ComponentDragBoundary } from './ComponentDrag';
import { NativeControlsEnabled, ComponentLocalControl, BuilderEditing } from './NativeComponentControls';
import { sourceFailure } from './sourceFailure';
import { loadMapboxSourcePages, mapboxResultWhileReading } from './Maps/mapboxSource';
import { loadCollectionPages, retainedInputNames, type CollectionSource } from './collectionSource';
import { MAP_POINTS_SOURCE_REQUIREMENTS } from '~/schemas/authoredControls';
import { ComponentUploadEnabled } from './ComponentUpload';
import React from 'react';
import { ownsAuthoredControl } from './authoredControlOwnership';
import { ContentExecutionBoundary, useContentExecutionHeld } from './ContentExecutionHold';
import { useLocation, useNavigate } from 'react-router';
import { useLopu } from '~/components/Lopu/useLopu';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { ITEM_STATES, LOCAL_UI_ACTION, localFieldInput, reduceLocalUi } from '../Actions/localUiAction';
import { isUnlimited } from '~/api/utils/subscriptions/featureLimits';
import { useFeatureLimits } from './featureLimitsContext';
import { CarouselPositions, ComponentCarousels } from './ComponentCarousel';
import { HEAVY, KeepDrawing, drawn } from '../Kinds/KeepDrawing';
import { ActionResult, type ControlResult } from './ActionResult';
import { Box } from '@chakra-ui/react';

import { useApi } from '~/hooks/useApi';
import { useDataPlane } from '~/hooks/useDataPlane';
import { useCharacterScope } from '~/components/Characters/CharacterScope';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { consumeLiveSourceStream, validateLiveSourceStream, type LiveSourceStreamBinding } from './liveSourceStream';
import { DEFAULT_WEBPAGE_SOURCE_INTERVAL_MS, LONGEST_TIMER_MS } from '~/schemas/registry';
import { parseSourceInputArgument, type SourceInputValue } from '~/schemas/sourceInputs';
import { ChakraThingRenderer, isChakraThingNode, type ChakraThingNode } from '../Kinds/ChakraThingRenderer';
import { HtmlThingRenderer, deferredUiFieldAck, type HtmlThingNode } from '../Kinds/HtmlThingRenderer';
import { TemplateRowCache, createTemplateResolver, shareUnchanged, defaultsFromArgs, resolveDrawing, sanitizeArgSpecs, templateQueryKeys, type ComponentArgSpec } from '../ComponentsLibrary/componentTemplate';
import { sameDeps } from '../ComponentsLibrary/templateRows';
import { runPageUi } from './pageUi';
import { WHOLE_LIST, useKeepItemStates, usePersistedItemStates, type WholeList } from './usePersistedItemStates';
import { templateUsesShell, useShellCommand, useShellScope } from '../Shell/shellContext';
import { useCanvasShellScope } from '../Shell/shellPageMemory';
import { EXAMPLE_POST_DESIGN_SCOPE } from '../Feed/postDesign';
import { clickTtActionForEnter, useTtActionClicks, type TtActionConfirmHandler, type TtActionUnownedHandler } from '../Actions/useTtActionClicks';
import { awaitedInputs, withoutInputs, type WrittenSource } from './activationWait';
import { clearSourceCache, readSourceCache, useRuntimeReading, useVisitRuntime, useWebpageRuntime, writeSourceCache } from './webpageRuntime';

// The ONE live-component path. A component thing renders live in exactly
// one way everywhere — inside a builder page (ComponentBlockView), on its own
// dedicated page (/components/:key, /thing/:id), in the demo library — so the
// trust decision, the runtime scope, the data binding, and the click wrapper
// cannot drift between surfaces:
//
// - useThingSource: the data binding. Runs `source.action` AS THE VIEWER
//   (delegated, owner-only — exactly a ttAction click with no click) on load,
//   after every control run on the page (runtime.version), and on an
//   interval when asked; exposes result / state / error / last / viewer /
//   query to the template. Identical sources on one page share ONE request
//   per version (runtime.load); the last result paints from localStorage
//   before the fetch lands (house rule: never a spinner when a last-known
//   value exists). Nothing runs off a trusted surface: `interactive` false
//   keeps it inert with state 'inert'; a signed-out viewer gets 'signed-out'.
// - LiveTemplate: the click wrapper. The resolved template is drawn through
//   the sanitising allowlist renderers, and ONLY when `interactive` is true
//   does onClickCapture read [data-tt-action] controls and run them as the
//   viewer (useTtActionClicks: sign-in gate, confirm gate, install-then-rerun,
//   form gathering, runtime reporting). A surface that passes interactive
//   false renders the exact same markup with no handler — never
//   pointer-events, which would kill legitimate preview interaction.
//
// A shared runtime also makes controls live without sign-in: its separate
// sharedRun path is server-authorized through the stored root, read-only and
// uncached. It never delegates the author's or visitor's account authority.
// Outside that runtime the existing ownership/curation ladder still applies.

export type ThingSourceBinding = {
	action: string;
	inputs?: Record<string, SourceInputValue>;
	// Opt in filter/view inputs whose changes may keep the previous result
	// mounted while the next authorized read is pending. Target IDs stay exact.
	retainOnInputChange?: string[];
	refresh?: 'load' | 'manual' | 'interval' | 'live';
	intervalMs?: number;
	stream?: LiveSourceStreamBinding;
};

export type ThingSourceState = 'inert' | 'signed-out' | 'not-installed' | 'loading' | 'ok' | 'error';

export function resolveThingSourceInputs(inputs: ThingSourceBinding['inputs'], scope: Record<string, unknown>) {
	const resolve = createTemplateResolver();
	return Object.fromEntries(Object.entries(inputs || {}).flatMap(([name, input]) => {
		const value = resolve(typeof input === 'object' ? parseSourceInputArgument(input) : input, scope);
		return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ? [[name, value]] : [];
	}));
}

export type ThingSourceScope = {
	result: unknown;
	state: ThingSourceState;
	refreshing: boolean;
	// Internal draft boundary: excludes only explicitly retained filter inputs.
	targetIdentity: string;
	error: string | null;
	last: unknown;
	viewer: unknown;
	query: Record<string, string>;
	installing: boolean;
	installAvailable: boolean;
	hasSource: boolean;
	[WHOLE_LIST]?: WholeList;
};

/** When each answer was asked for; blocks that share a load share the answer. */
const askedAt = new WeakMap<object, number>();

export const useThingSource = ({
	source,
	cacheId,
	argValues,
	interactive,
	loadAllPages = false,
	cursorPages,
	collectionMinimum,
	resolvedInputs = false,
	written,
	executionHeld = false
}: {
	source: ThingSourceBinding | null | undefined;
	// namespaces the localStorage cache line under the runtime's pageId — a
	// block id inside a page, or the thing's own id on a dedicated page
	cacheId: string;
	argValues: Record<string, unknown>;
	interactive: boolean;
	// Map overlays consume every page, using the same delegated read/cache boundary.
	loadAllPages?: boolean;
	cursorPages?: CollectionSource;
	collectionMinimum?: string;
	resolvedInputs?: boolean;
	// The source as its author wrote it, when `source` alone does not show which
	// page state its inputs read.
	written?: WrittenSource;
	executionHeld?: boolean;
}): { scope: ThingSourceScope; refetch: () => void } => {
	const held = useContentExecutionHeld(executionHeld);
	interactive = interactive && !held;
	// Inputs a map has already resolved read no page state here.
	const runtime = useRuntimeReading(!resolvedInputs);
	const api = useApi();
	const dataPlane = useDataPlane();
	const character = useCharacterScope();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const sourceKey = JSON.stringify(cursorPages ? { source, cursorPages, collectionMinimum } : loadAllPages ? { source: source || null, allPages: true } : source || null);
	const active = !!source && interactive;
	const canRun = runtime.viewer.signedIn || !!runtime.sharedRun;
	const liveStream = source?.refresh === 'live' ? source.stream : undefined;
	const liveSourceValid = !!liveStream && validateLiveSourceStream(liveStream);
	// Only the resolved inputs identify a read. Selecting an unrelated panel
	// or marker leaves this source, its existing result, and its cache intact.
	const resolved = source?.inputs && !resolvedInputs
		? resolveThingSourceInputs(source.inputs, { ...argValues, query: runtime.query })
		: source?.inputs;
	const inputsKey = JSON.stringify(resolved && typeof resolved === 'object' && !Array.isArray(resolved) ? resolved : {});
	const inputs = React.useMemo(() => JSON.parse(inputsKey) as Record<string, unknown>, [inputsKey]);
	// Only explicitly designated filter/view inputs may retain a result across
	// URL changes. An item/task ID remains part of the protected target by
	// default, so opening another record cannot paint the old record's controls.
	const retain = new Set(retainedInputNames(source?.retainOnInputChange));
	const targetInputs = Object.fromEntries(Object.entries(inputs).filter(([name]) => !retain.has(name)));
	// A source that needs a key from the page's activation waits for its first
	// run. Meanwhile its last content stays on screen, under an identity of its
	// own: once the key is known, only content for that key may be shown.
	const awaited = awaitedInputs(runtime.activation, source?.action, written ?? { inputs: source?.inputs });
	const waiting = active && canRun && !!awaited && !!runtime.activation?.pending;
	const target = waiting && awaited.length ? ['awaiting'] : [];
	const awaiting = awaited?.length ? JSON.stringify([source?.action, withoutInputs(inputs, awaited), cacheId, dataPlane, character?.id || null, held]) : undefined;
	const sourceIdentity = JSON.stringify([sourceKey, targetInputs, cacheId, dataPlane, character?.id || null, held, ...target]);
	const binding = JSON.stringify([sourceKey, inputsKey, cacheId, dataPlane, character?.id || null, held, ...target]);
	const initial = React.useMemo(() => {
		const cached = active && canRun && !runtime.sharedRun && (source?.refresh !== 'live' || liveSourceValid)
			? readSourceCache(runtime.viewer.id, runtime.pageId, cacheId, binding, waiting ? awaiting : undefined)
			: undefined;
		return {
			identity: runtime.identity,
			sourceIdentity,
			binding,
			status: (!active ? 'inert' : !canRun ? 'signed-out' : cached === undefined ? 'loading' : 'ok') as ThingSourceState,
			result: cached,
			error: null as string | null,
			wholeList: undefined as WholeList | undefined,
			refreshing: active && canRun
		};
	}, [runtime.identity, sourceIdentity, binding, active, canRun, runtime.sharedRun, runtime.viewer.id, runtime.pageId, cacheId, liveSourceValid, source?.refresh, waiting, awaiting]);
	const [storedState, setState] = React.useState(initial);
	const carry = (current: typeof initial): typeof initial =>
		current.identity === runtime.identity && current.sourceIdentity === sourceIdentity && current.result !== undefined && initial.result === undefined
			? { ...initial, result: current.result, status: 'ok', refreshing: true }
			: initial;
	// A new target must never render the preceding target's controls, even
	// during the render before the effect starts its replacement request.
	const state = storedState.identity === runtime.identity && storedState.binding === binding ? storedState : carry(storedState);
	const currentIdentity = React.useRef({ identity: runtime.identity, binding });
	currentIdentity.current = { identity: runtime.identity, binding };
	const manual = source?.refresh === 'manual';
	const { sourceRefreshesPerMinute } = useFeatureLimits();
	// A tick waits for the read before it, so a fast interval on a slow
	// connection never piles requests up. A read that hangs is given a minute.
	const readingSince = React.useRef(0);
	// 'interval' sources tick on their own clock (paced by the tier) on top
	// of the runtime's version — a clock or live tally refreshes without a
	// click and without touching `last`
	const intervalMs =
		source?.refresh === 'interval'
			? Math.max(isUnlimited(sourceRefreshesPerMinute) ? 1 : 60_000 / sourceRefreshesPerMinute, Math.min(LONGEST_TIMER_MS, Number(source.intervalMs) || DEFAULT_WEBPAGE_SOURCE_INTERVAL_MS))
			: 0;
	const [tick, setTick] = React.useState(0);
	React.useEffect(() => {
		if (!intervalMs || !interactive || !canRun) return;
		const handle = activityInterval('timer:components/Builder/liveComponent:1', 'Live component refresh', () => { if (Date.now() - readingSince.current > 60_000) setTick((current) => current + 1); }, intervalMs, { local: true });
		return () => clearActivityInterval(handle);
	}, [intervalMs, interactive, canRun]);
	const [local, setLocal] = React.useState(0);
	// A manual refetch explicitly reconnects a live stream; action runs do not.
	const runVersion = (source?.refresh === 'live' || manual ? runtime.refreshVersion : runtime.version + tick * 1_000_003) + local * 1_000_000_007;
	// Automatic sources subscribe to the versioned shared loader. Manual
	// sources read the current loader when mounted, rebound, or refetched.
	const automaticLoader = !manual && source?.refresh !== 'live' ? runtime.load : null;
	const signedIn = runtime.viewer.signedIn;
	const viewerId = runtime.viewer.id;
	const pageId = runtime.pageId;

	React.useEffect(() => {
		if (!source || !active || !canRun) {
			setState(initial);
			return;
		}
		if (waiting) return;
		let cancelled = false;
		if (source.refresh === 'live') {
			// Shared-page action execution has its own stored-root authority and
			// must never inherit this viewer's private session through a stream.
			if (runtime.sharedRun || !signedIn || !liveSourceValid || !liveStream) {
				setState({ ...initial, status: runtime.sharedRun ? 'inert' : 'error', result: undefined, error: runtime.sharedRun ? null : 'Live source is unavailable', refreshing: false });
				return;
			}
			const stale = () => cancelled || currentIdentity.current.identity !== runtime.identity || currentIdentity.current.binding !== binding;
			let backoff = 500;
			let forbidden = false;
			const pause = (ms: number) => new Promise<void>((resolve) => {
				const finish = () => {
					window.clearTimeout(timer);
					controller.signal.removeEventListener('abort', finish);
					resolve();
				};
				const timer = window.setTimeout(finish, ms);
				if (controller.signal.aborted) finish();
				else controller.signal.addEventListener('abort', finish, { once: true });
			});
			const controller = new AbortController();
			const receiveSnapshot = (result: unknown) => {
				if (stale()) return;
				writeSourceCache(viewerId, pageId, cacheId, result, binding, awaiting);
				setState((current) => ({ ...initial, status: 'ok', result: shareUnchanged(current.result, result), error: null, refreshing: false }));
				backoff = 500;
			};
			const revoke = () => {
				forbidden = true;
				clearSourceCache(viewerId, pageId, cacheId);
				if (!stale()) setState({ ...initial, status: 'signed-out', result: undefined, error: 'Live source access is no longer available', refreshing: false });
			};
			setState((current) => {
				const next = current.identity === runtime.identity && current.binding === binding ? current : carry(current);
				return { ...next, error: null, refreshing: true, status: next.result === undefined ? 'loading' : 'ok' };
			});
			void (async () => {
				try {
					await requireThingtimeCapability(liveStream.feature, liveStream.minimumVersion);
					while (!stale() && !controller.signal.aborted && !forbidden) {
						try {
							await consumeLiveSourceStream({
								path: liveStream.path,
								inputs,
								dataPlane,
								characterId: character?.id,
								signal: controller.signal,
								onSnapshot: receiveSnapshot,
								onForbidden: revoke
							});
						} catch (error: any) {
							if (stale() || controller.signal.aborted || error?.terminal || forbidden) break;
							setState((current) => current.identity === runtime.identity && current.binding === binding ? { ...current, refreshing: true, error: 'Live source disconnected; reconnecting' } : current);
						}
						if (!stale() && !controller.signal.aborted && !forbidden) {
							await pause(backoff);
							backoff = Math.min(15_000, backoff * 2);
						}
					}
				} catch (error: unknown) {
					if (!stale() && !controller.signal.aborted) {
						const failure = sourceFailure(error, false);
						setState((current) => current.identity === runtime.identity && current.binding === binding
								? { ...current, status: failure.clear || current.result === undefined ? failure.status : 'ok', error: failure.error, refreshing: false, ...(failure.clear ? { result: undefined } : {}) }
							: current);
					}
				}
			})();
			return () => {
				cancelled = true;
				controller.abort();
			};
		}
		// a seeded page the viewer has not installed keeps saying so across
		// refetches (an interval source ticks every few seconds — flipping the
		// Install card to "Loading…" on each tick unmounts the button under the
		// pointer); install itself re-resolves the page, so nothing is stale
		setState((current) => {
			const next = current.identity === runtime.identity && current.binding === binding ? current : carry(current);
			return next.status === 'not-installed' ? next : { ...next, refreshing: true, status: next.result === undefined ? 'loading' : 'ok' };
		});
		const stale = () => cancelled || currentIdentity.current.identity !== runtime.identity || currentIdentity.current.binding !== binding;
		const fail = (error: unknown) => {
			const failure = sourceFailure(error, !!runtime.sharedRun);
			const clear = failure.clear;
			if (clear) clearSourceCache(viewerId, pageId, cacheId);
			setState((current) => current.identity === runtime.identity && current.binding === binding
				? { ...current, status: clear || current.result === undefined ? failure.status : 'ok', error: failure.error, refreshing: false, ...(clear ? { result: undefined } : {}) }
				: current);
		};

		readingSince.current = Date.now();
		(async () => {
			try {
				const run = (cursor?: string) => {
					const pageInputs = cursor ? { ...inputs, [cursorPages?.cursorInput || 'cursor']: cursor } : inputs;
					const shareKey = JSON.stringify({ a: source.action, i: pageInputs, t: tick, l: local });
					return runtime.load(shareKey, async () => {
						const began = Date.now();
						const answer = await (runtime.sharedRun
							? runtime.sharedRun(source.action, pageInputs)
							: apiRef.current.v1.actions.run({ action: source.action, inputs: pageInputs, source: 'component', page: runtime.pageId }));
						if (answer && typeof answer === 'object') askedAt.set(answer, began);
						return answer;
					}) as Promise<any>;
				};
				if (cursorPages) {
					await requireThingtimeCapability('api.webpages-resolve', collectionMinimum || MAP_POINTS_SOURCE_REQUIREMENTS['api.webpages-resolve']);
					await requireThingtimeCapability('api.actions-run', MAP_POINTS_SOURCE_REQUIREMENTS['api.actions-run']);
					if (stale()) return;
				}
				const response: any = cursorPages ? await loadCollectionPages(cursorPages, run, stale, inputs[cursorPages.cursorInput]) : loadAllPages ? await loadMapboxSourcePages(run, stale, inputs.cursor, (page) => {
					if (stale()) return;
					if (page.cache === 'no-store') clearSourceCache(viewerId, pageId, cacheId);
					setState((current) => {
						const result = mapboxResultWhileReading(current.result, page.result);
						return result === current.result ? current : { ...initial, status: 'ok', result: shareUnchanged(current.result, result), error: null, refreshing: true };
					});
				}) : await run();
				if (stale()) return;
				if (response?.status === 'ok') {
					if (!runtime.sharedRun) {
						if (response.cache === 'no-store') clearSourceCache(viewerId, pageId, cacheId);
						else writeSourceCache(viewerId, pageId, cacheId, response.result ?? null, binding, awaiting);
					}
				// Only the Action knows that nothing is missing from its answer, and
				// only for inputs that no visit, filter or argument filled in.
				const began = askedAt.get(response);
				const wholeList = began && response.result?.listComplete === true && inputsKey === JSON.stringify(source.inputs ?? {})
					? { began, from: `${binding}${runtime.sharedRun ? ':shared' : ''}` } : undefined;
				setState((current) => ({ ...initial, status: 'ok', result: shareUnchanged(current.result, response.result ?? null), error: null, refreshing: false, wholeList }));
				} else {
					fail(response);
				}
			} catch (error: unknown) {
				if (stale()) return;
				fail(error);
			} finally {
				if (!cancelled) readingSince.current = 0;
			}
		})();
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- sourceKey/inputsKey are serialized bindings; runVersion includes explicit refreshes; manual sources use the current shared loader without subscribing to Action reports
	}, [
		active,
		signedIn,
		canRun,
		runtime.sharedRun,
		runtime.identity,
		automaticLoader,
		viewerId,
		sourceKey,
		inputsKey,
		runVersion,
		pageId,
		cacheId,
		binding,
		dataPlane,
		character?.id,
		liveSourceValid,
		loadAllPages,
		waiting
	]);

	const scope = React.useMemo<ThingSourceScope>(
		() => ({
			result: active && canRun ? state.result : undefined,
			state: interactive ? state.status : 'inert',
			refreshing: active && canRun && state.refreshing,
			targetIdentity: sourceIdentity,
			error: state.error,
			last: runtime.last,
			viewer: runtime.viewer,
			query: runtime.query,
			installing: runtime.installing,
			installAvailable: !!runtime.install,
			hasSource: !!source,
			[WHOLE_LIST]: state.wholeList
		}),
		[state, sourceIdentity, runtime.last, runtime.viewer, runtime.query, runtime.installing, runtime.install, source, interactive, active, canRun]
	);
	const refetch = React.useCallback(() => setLocal((current) => current + 1), []);
	return { scope, refetch };
};

// The arg values a component renders with: descriptor defaults, then the
// thing's savedArgs, then per-surface overrides (a block's args, a tester's
// live values).
export const useComponentArgValues = (
	crystal: Record<string, unknown> | null | undefined,
	overrides: Record<string, unknown> | null | undefined
): { specs: ComponentArgSpec[]; argValues: Record<string, unknown> } => {
	const specs = React.useMemo(() => sanitizeArgSpecs(crystal?.args), [crystal?.args]);
	const valuesKey = JSON.stringify({ s: crystal?.savedArgs, o: overrides });
	const argValues = React.useMemo(
		() => ({
			...defaultsFromArgs(specs),
			...(crystal?.savedArgs && typeof crystal.savedArgs === 'object' ? (crystal.savedArgs as Record<string, unknown>) : {}),
			...(overrides || {})
		}),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- valuesKey is the serialised form of savedArgs + overrides
		[specs, valuesKey]
	);
	return { specs, argValues };
};

// Only the page-state keys a template reads decide whether it is drawn again.
export const pickQuery = (query: unknown, keys: Set<string>): unknown => {
	if (!query || typeof query !== 'object' || Array.isArray(query)) return query;
	const out: Record<string, unknown> = {};
	for (const key of keys) if (Object.prototype.hasOwnProperty.call(query, key)) out[key] = (query as Record<string, unknown>)[key];
	return out;
};

/** `next`, or the object kept from the last draw while its entries are the same. */
export const useKept = <T extends object>(next: T): T => {
	const kept = React.useRef(next);
	if (!sameDeps(Object.keys(kept.current), Object.keys(next)) || !sameDeps(Object.values(kept.current), Object.values(next))) kept.current = next;
	return kept.current;
};
const RUNTIME_SCOPE_KEYS = new Set(['result', 'state', 'refreshing', 'targetIdentity', 'error', 'last', 'viewer', 'query', 'shell', 'installing', 'installAvailable', 'hasSource', 'pending', 'pendingAction', 'page']);

// Resolve + draw + (optionally) arm. Keep every args/tester UI OUTSIDE this
// element: the click wrapper reads named fields from the control's closest
// <fieldset>, else from this whole element.
export const LiveTemplate = ({
	localFooter,
	localPanel,
	render,
	scope,
	argumentKey,
	stateId = 'component',
	suiteStateId = stateId ?? '',
	resolved: alreadyResolved = false,
	interactive,
	onUnowned,
	confirm,
	onDoubleClickCapture,
	executionHeld = false,
	children
}: {
	render: unknown;
	localPanel?: string;
	localFooter?: (values: Record<string, unknown>, close: () => void) => React.ReactNode;
	resolved?: boolean;
	scope: Record<string, unknown>;
	argumentKey?: string;
	/** Names this place on its page, and across its suite, for item state that
	 * a step persists. Null: it has no name that survives a reload. */
	stateId?: string | null;
	suiteStateId?: string;
	interactive: boolean;
	onUnowned?: TtActionUnownedHandler;
	confirm?: TtActionConfirmHandler;
	onDoubleClickCapture?: (event: React.MouseEvent) => void;
	executionHeld?: boolean;
	children?: React.ReactNode;
}) => {
	const held = useContentExecutionHeld(executionHeld);
	interactive = interactive && !held;
	const runtime = useWebpageRuntime();
	const limits = useFeatureLimits();
	const [carousels] = React.useState(() => new CarouselPositions());
	// Keyed list rows this instance has resolved, reused while unchanged.
	const [rowCache] = React.useState(() => new TemplateRowCache());
	const instanceIdentity = React.useContext(ComponentInstanceIdentity);
	const user = useCurrentUser();
	const navigate = useNavigate();
	const location = useLocation();
	const lopu = useLopu();
	// Page state and the page arrive apart, so a change to either leaves the
	// rest of the scope the same object and nothing below is worked out again.
	const { page: inheritedPage, query: pageQuery, ...withoutPage } = scope;
	const inheritedScope = useKept(withoutPage);
	const baseScope = React.useMemo(() => Object.fromEntries(Object.entries(inheritedScope).filter(([key]) => !RUNTIME_SCOPE_KEYS.has(key))), [inheritedScope]);
	// A query visit stays in this page and must not remount its inputs or
	// selection. Page, viewer, component, and argument changes still retire drafts.
	const draftKey = React.useMemo(
		() => JSON.stringify([user?.id, runtime.pageId, inheritedScope.targetIdentity, alreadyResolved ? null : render, instanceIdentity ?? baseScope, argumentKey]),
		[user?.id, runtime.pageId, inheritedScope, alreadyResolved, render, instanceIdentity, baseScope, argumentKey]
	);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- opaque local state generation
	const identity = React.useMemo(() => ({}), [runtime.identity, draftKey, runtime.edit]);
	const itemStates = usePersistedItemStates(identity, stateId, suiteStateId);
	const { values: initialValues, note: noteItemState } = itemStates;
	const [local, setLocal] = React.useState<{ identity: object; values: Record<string, unknown>; outcome?: ControlResult }>({ identity, values: initialValues });
	const active = local.identity === identity ? local : { identity, values: initialValues, outcome: undefined };
	const listed = React.useMemo(() => [render, baseScope, inheritedScope.result], [render, baseScope, inheritedScope.result]);
	useKeepItemStates(itemStates, active.values[ITEM_STATES], (scope as { [WHOLE_LIST]?: WholeList })[WHOLE_LIST], listed);
	const [pending, setPending] = React.useState<{ identity: object; action: string | null }>({ identity, action: null });
	React.useEffect(() => { if (held) setPending({ identity, action: null }); }, [held, identity]);
	const heldRef = React.useRef(held);
	heldRef.current = held;
	// The app shell's scope, read only by templates that mention `shell`.
	const usesShell = React.useMemo(() => !alreadyResolved && templateUsesShell(render), [render, alreadyResolved]);
	const liveShell = useShellScope(usesShell);
	const editing = React.useContext(BuilderEditing);
	const shell = useCanvasShellScope(liveShell, editing, user?.id);
	// While editing, a post design's `post` bindings show an example post.
	const examplePost = React.useMemo(() => (editing && !alreadyResolved && /\bpost\./.test(JSON.stringify(render) || '') ? { post: EXAMPLE_POST_DESIGN_SCOPE } : null), [editing, alreadyResolved, render]);
	const command = useShellCommand();
	const visitRuntime = useVisitRuntime();
	const onLocal = React.useCallback(function run(input: Record<string, unknown>, origin?: Element | null) {
		// Native adapters may retain a callback across an async event.
		if (heldRef.current) return;
		if (runPageUi(input, origin, { runtime: visitRuntime, carousels, navigate, location, lopu, limits, command }, run)) return;
		noteItemState(input);
		setLocal((previous) => {
			const current = previous.identity === identity ? previous : { identity, values: initialValues };
			return { ...current, values: reduceLocalUi(current.values, baseScope, input, limits) };
		});
	}, [visitRuntime, carousels, navigate, location, lopu, limits, command, identity, initialValues, noteItemState, baseScope]);
	const onTtAction = useTtActionClicks({
		identity,
		executionHeld: held,
		onUnowned,
		confirm,
		onLocal,
		onPending: (action) => setPending((previous) => action !== null || previous.identity === identity ? { identity, action } : previous),
		onResult: (outcome) => setLocal((previous) => ({ ...(previous.identity === identity ? previous : { identity, values: initialValues }), outcome }))
	});
	const pendingAction = pending.identity === identity ? pending.action : null;
	const pressed = React.useRef<Element | null>(null);
	const onPress = (event: React.PointerEvent<HTMLElement>) => {
		pressed.current = null;
		if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
		const control = (event.target as Element).closest('button[type="button"][data-tt-action="$ui"]');
		if (!control || !ownsAuthoredControl(event.currentTarget, control) || control.matches(':disabled,[aria-disabled="true"]')) return;
		const input = pressPatch(control.getAttribute('data-tt-action-inputs'));
		if (!input) return;
		pressed.current = control;
		event.preventDefault();
		event.stopPropagation();
		onLocal(input, control);
	};
	const panelOpen = !!localPanel && interactive && active.values[localPanel] === true;
	const onComponentAction = interactive ? (event: React.MouseEvent) => {
		if (event.type === 'click' && event.detail && pressed.current?.contains(event.target as Node)) {
			pressed.current = null;
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (!(event.target as Element).closest?.('[data-tt-native-upload], [data-tt-discussion]')) onTtAction(event);
	} : undefined;
	const collections = (inheritedPage as { collections?: unknown } | undefined)?.collections;
	const page = React.useMemo(() => ({ id: runtime.pageId, selection: runtime.selection, ...(collections ? { collections } : {}) }),
		[runtime.pageId, runtime.selection, collections]);
	// Page state is shared by every component on the page. Typing into one
	// field must not redraw a component that never reads that key.
	const queryKeys = React.useMemo(() => (render && !alreadyResolved ? templateQueryKeys(render) : null), [render, alreadyResolved]);
	// Native controls also read page state through the scope, by paths that an
	// argument or local state may supply. Child blocks may read any key.
	// shortcut: a path that only a source result supplies is not seen here, as
	// in ttEach; scan inheritedScope.result too if one is ever needed.
	const hasChildren = React.Children.toArray(children).length > 0;
	const scopeKeys = React.useMemo(() => {
		const supplied = queryKeys && !hasChildren ? templateQueryKeys([baseScope, active.values]) : null;
		return queryKeys && supplied ? new Set([...queryKeys, ...supplied]) : null;
	}, [queryKeys, hasChildren, baseScope, active.values]);
	const hasQuery = 'query' in scope;
	const readQuery = useKept(scopeKeys ? { ...(pickQuery(pageQuery, scopeKeys) as object) } : { query: pageQuery });
	const serialScope = React.useMemo<Record<string, unknown>>(
		() => ({ ...examplePost, ...inheritedScope, ...(hasQuery ? { query: pageQuery } : {}), ...(usesShell ? { shell } : {}), ...active.values, pending: pendingAction !== null, pendingAction }),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- readQuery changes with every key of pageQuery that is read
		[examplePost, inheritedScope, hasQuery, readQuery, usesShell, shell, active.values, pendingAction]
	);
	const liveScope = React.useMemo(() => ({ ...serialScope, page }), [serialScope, page]);
	const scopeKey = React.useMemo(() => JSON.stringify(queryKeys ? { ...serialScope, query: pickQuery(serialScope.query, queryKeys) } : serialScope), [serialScope, queryKeys]);
	// Long lists draw as they come near the screen. Only data that must be
	// worked out in one go can hold the tab; then the viewer may keep going.
	const [patient, setPatient] = React.useState(false);
	const resolved = React.useMemo(
		() => (render ? (alreadyResolved ? render : drawn(() => resolveDrawing(render, liveScope, { limits, patient, rowCache }))) : null),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- scopeKey is the serialised scope
		[render, scopeKey, alreadyResolved, page, limits, patient]
	);
	if (!resolved) return null;
	return (
		<ContentExecutionBoundary held={executionHeld}>
		<NativeControlsEnabled.Provider key={`${runtime.identity.key}:${draftKey}`} value={interactive}>
			<ComponentDragBoundary>
			<ComponentCarousels.Provider value={carousels}>
			<ComponentLocalControl.Provider value={interactive ? onLocal : null}>
				<ComponentDataScope.Provider value={liveScope}>
					<ComponentUploadEnabled.Provider value={interactive && !runtime.sharedRun && !editing}>
						<Box
							// Contains authored margins and floats, and may shrink in a row.
							display={panelOpen ? 'none' : 'flow-root'}
							minWidth={0}
							onPointerDownCapture={interactive ? onPress : undefined}
							onClickCapture={onComponentAction}
							onMouseDownCapture={onComponentAction}
							onContextMenuCapture={onComponentAction}
							onChangeCapture={
								interactive
									? (event) => {
											const field = event.target as HTMLInputElement;
											if (!ownsAuthoredControl(event.currentTarget, field)) return;
											if (field.getAttribute('data-tt-action') !== LOCAL_UI_ACTION) return;
											try {
												const input = localFieldInput(field, JSON.parse(field.getAttribute('data-tt-action-inputs') || '{}'));
												// The field already shows what was typed; redrawing what
												// depends on it must not hold up the next key.
												const applied = deferredUiFieldAck(field);
												if (applied) React.startTransition(() => { onLocal(input); applied(); });
												else onLocal(input);
											} catch {}
									  }
									: undefined
							}
							onKeyDownCapture={
								interactive
										? (event) => clickTtActionForEnter(event)
									: undefined
							}
							onDoubleClickCapture={onDoubleClickCapture}
							width="100%"
							data-live={interactive ? 'true' : 'false'}
						>
							{resolved === HEAVY ? (
								<KeepDrawing onContinue={() => setPatient(true)} />
							) : isChakraThingNode(resolved) ? (
								<ChakraThingRenderer node={resolved as ChakraThingNode} />
							) : (
								<HtmlThingRenderer node={resolved as HtmlThingNode} />
							)}
							{interactive && active.outcome ? <ActionResult outcome={active.outcome} /> : null}
							{children}
						</Box>
					</ComponentUploadEnabled.Provider>
				</ComponentDataScope.Provider>
			</ComponentLocalControl.Provider>
			</ComponentCarousels.Provider>
			</ComponentDragBoundary>
		</NativeControlsEnabled.Provider>
		{interactive && localFooter?.(active.values, () => { if (localPanel) onLocal({ op: 'set', key: localPanel, value: false }); })}
		</ContentExecutionBoundary>
	);
};
