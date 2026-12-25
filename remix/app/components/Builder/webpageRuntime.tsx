import React from 'react';
import { INVALID_PAGINATION_CURSOR, MAX_PAGINATION_CURSOR_CHARS, isPaginationCursorKey } from '~/schemas/paginationCursor';
import { isTransientBlockTarget } from './transientBlockActions';
import { SHELL_SLOT_CONTENT_ATTRIBUTE } from '../Shell/shellContext';
import { parseActionJson } from '~/schemas/actionJsonInput';
import { ComponentDragBoundary } from './ComponentDrag';
import { pageRuntimeSearch, type PageEditSession } from './seamlessMode';
import { SharedMediaProvider } from '../Sharing/SharedMedia';
import { useLocation } from 'react-router';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { useCharacterScope } from '../Characters/CharacterScope';
import type { ResolvedWebpageActivation } from '~/schemas/webpageActivation';
import type { ActivationWait } from './activationWait';
import { DEFAULT_FEATURE_LIMITS, exceedsLimit, type FeatureLimits } from '~/api/utils/subscriptions/featureLimits';
import { FeatureLimitsContext } from './featureLimitsContext';
import { isSelectionKey, localQueryParams, reducePageSelection, reducePageState, type PageSelection } from '../Actions/localUiAction';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import type { PageDelegation } from '~/api/utils/actions/delegatedRun';
import type { PageAppData } from '~/api/utils/actions/appDataRun';
import { DrawnContent, type Drawn } from '../Actions/drawn';
import { PageAppDataContext, usePageAppData, type AppDataPress } from './pageAppData';
import { PageDelegationContext, loadsForOwner, pressIsSettled, usePageDelegation } from './pageDelegation';
import { scrollToTarget } from '../Kinds/reveal';
import { beginPageState, keepPageState, notePageState, readPersistedPageState, type KeptPageState, type PersistedPageState } from './persistedPageState';

// The PAGE RUNTIME — what turns a composed page of component things into a
// running app. It is deliberately tiny: a version counter every source-bound
// block subscribes to (any control run on the page bumps it, so every bound
// block refetches and the page reconciles without a reload — the "data
// written by a run appears in the same page" rule from
// claude-todo/21-app-composition-surface.md), the LAST run result (so a
// template can narrate it: "You caught Pikachu!"), the viewer, the URL query
// (deep links into an app page), and the install hook for a seeded app page
// the viewer has not installed yet.
//
// Owned/installed surfaces retain delegated owner-only execution. Shared
// surfaces send the root id and bearer key separately from template scope;
// the server reauthorizes the stored dependency graph and runs read-only.

export type WebpageRuntimeLastRun = {
	action: string;
	ok: boolean;
	result: unknown;
	error: string | null;
	at: number;
};

export type WebpageRuntimeViewer = {
	signedIn: boolean;
	id: string | null;
	username: string | null;
	displayName: string | null;
};

export type WebpageRuntime = {
	// Opaque identity changes before protected state can cross viewer/page/link boundaries.
	identity: { key: number };
	pageId: string | null;
	pageKey: string | null;
	suiteKey: string | null;
	// 'user' = the viewer owns this page (their installed twin); 'system' = the
	// seeded copy (an app the viewer can install); null = not a resolved page
	source: 'user' | 'system' | null;
	viewer: WebpageRuntimeViewer;
	query: Record<string, string>;
	// `persist` ({ persist, persistScope } from the $ui step) stores the keys
	// it changes (persistedPageState.ts).
	setPageQuery: (params: unknown, merge?: boolean, clearSelection?: unknown, persist?: Record<string, unknown>) => void;
	// One `$ui` change with scope 'page'. Every component reads the result as
	// {query.<name>}, so a filter in one redraws a list in another at once.
	updatePageState: (input: Record<string, unknown>) => void;
	selection: PageSelection;
	updatePageSelection: (input: Record<string, unknown>) => void;
	applyActivationQuery: (params: Record<string, string | number | boolean>) => void;
	/** Set on a page whose saved activation runs for this viewer (activationWait.ts). */
	activation?: ActivationWait;
	/** The first run of the activation is over, however it ended. */
	settleActivation: () => void;
	version: number;
	// Explicit Refresh/Retry requests, separate from completed control reports.
	refreshVersion: number;
	last: WebpageRuntimeLastRun | null;
	installing: boolean;
	// bump the version — every source-bound block refetches
	refresh: () => void;
	// record a finished control run (bumps the version too)
	report: (run: Omit<WebpageRuntimeLastRun, 'at'>) => void;
	// install the page's suite for the viewer; resolves true when the page
	// should be re-resolved (the viewer now owns a twin)
	install: (() => Promise<boolean>) | null;
	// SHARED source loads: blocks bound to the same action + inputs at the
	// same version share one request (a page with three cards bound to
	// `today` runs the action once, not three times)
	load: (key: string, fetcher: () => Promise<unknown>) => Promise<unknown>;
	/** `click` marks a person's own press, which may run with the Action owner's authority.
	 * A page load or refresh asks for that only for reads the owner allowed to load,
	 * after this visitor agreed (pageDelegation.tsx). */
	sharedRun?: (action: string, inputs: Record<string, unknown>, options?: { click?: boolean }) => Promise<any>;
	/** A press that uses the visitor's own data folder for somebody else's app. It
	 * answers nothing: no template may learn how it ended (pageAppData.tsx). */
	appDataPress?: (action: string) => AppDataPress | undefined;
	/** Set while the Builder's Edit mode draws this page (seamlessMode.ts). */
	edit?: PageEditSession | null;
	/** Set with `edit`: follow a query link or step in memory, or go back one with
	 * null. In the address it would outlive Edit, and View would then store it. */
	visit?: (params: Record<string, unknown> | null, replace?: boolean) => void;
};

const INERT_VIEWER: WebpageRuntimeViewer = { signedIn: false, id: null, username: null, displayName: null };

// Outside a provider (the builder canvas, gallery thumbnails, /components
// previews) the runtime is inert: nothing fetches, nothing installs.
let nextRuntimeKey = 0;
const INERT_RUNTIME: WebpageRuntime = {
	identity: { key: 0 },
	pageId: null,
	pageKey: null,
	suiteKey: null,
	source: null,
	viewer: INERT_VIEWER,
	query: {},
	setPageQuery: () => {},
	updatePageState: () => {},
	selection: {},
	updatePageSelection: () => {},
	applyActivationQuery: () => {},
	settleActivation: () => {},
	version: 0,
	refreshVersion: 0,
	last: null,
	installing: false,
	refresh: () => {},
	report: () => {},
	install: null,
	load: (_key, fetcher) => fetcher()
};

/** The runtime without what an ordinary page-state change replaces. */
export type StableWebpageRuntime = Omit<WebpageRuntime, 'query' | 'selection'>;
const WebpageRuntimeContext = React.createContext<WebpageRuntime>(INERT_RUNTIME);
const StableWebpageRuntimeContext = React.createContext<StableWebpageRuntime>(INERT_RUNTIME);
const NO_PERSISTED_STATE: PersistedPageState = { values: {}, modes: new Map() };

export const useWebpageRuntime = (): WebpageRuntime => React.useContext(WebpageRuntimeContext);
/** For controls that read no page state: they stay as drawn when it changes. */
export const useStableWebpageRuntime = (): StableWebpageRuntime => React.useContext(StableWebpageRuntimeContext);
/** For a reader that needs page state only sometimes: while it does not, its
 * `query` and `selection` are empty and page state leaves it as drawn. */
export const useRuntimeReading = (pageState: boolean): WebpageRuntime => {
	const stable = useStableWebpageRuntime();
	const whole = pageState ? React.use(WebpageRuntimeContext) : null;
	return React.useMemo(() => whole ?? { ...stable, query: INERT_RUNTIME.query, selection: INERT_RUNTIME.selection }, [whole, stable]);
};
/** For callbacks: one object per page visit and access, holding the page state
 * on screen. A callback kept across a navigation still acts on its own visit. */
export const useVisitRuntime = (): WebpageRuntime => {
	const runtime = useWebpageRuntime();
	const stable = useStableWebpageRuntime();
	// eslint-disable-next-line react-hooks/exhaustive-deps -- page state is written below
	const visit = React.useMemo(() => ({ ...runtime }), [stable]);
	React.useInsertionEffect(() => { Object.assign(visit, { query: runtime.query, selection: runtime.selection }); });
	return visit;
};

const QUERY_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;

// A shared-load entry only earns its keep for the SIBLING blocks that ask for
// the same key in the same beat, and one page draws at most
// MAX_WEBPAGE_BLOCKS of them. The version reset below is not on its own a
// bound: an `interval` source varies its key every tick (and a manual refetch
// on every press) WITHOUT moving the runtime version, so on a page that never
// runs a control — a clock, a live tally — the map would keep one entry, and
// the whole action result it retains, for every tick of the session. Evict
// oldest-first past a full page's worth of live blocks: the burst of loads for
// one version is a single render pass, so no sibling can lose an entry it is
// still waiting on, and the worst case past the cap is one duplicate request.
// Cache retention is independent of authored page size; eviction never removes blocks.
export const MAX_SHARED_SOURCE_LOADS = 120;

export const evictSharedLoads = <T,>(promises: Map<string, T>, max: number = MAX_SHARED_SOURCE_LOADS): void => {
	// Map iterates in insertion order, so the first key is always the oldest
	while (promises.size > max) {
		const oldest = promises.keys().next();
		if (oldest.done) return;
		promises.delete(oldest.value);
	}
};

/** The key of a source read in `runtime.load`. Sources that name the same inputs
 * in another order share the read; `turn` tells a repeated read from the first. */
export const sourceLoadKey = (action: string, inputs: Record<string, unknown>, turn: Record<string, unknown> = {}): string =>
	JSON.stringify({ a: action, i: Object.fromEntries(Object.entries(inputs).sort(([a], [b]) => (a < b ? -1 : 1))), t: 0, l: 0, ...turn });

// URL search params as a string map: templates read `{query.id}`,
// source inputs interpolate `{query.<name>}`. Values are plain strings —
// they only ever become action INPUTS, which the executor validates.
export const queryScopeOf = (search: string, limits: FeatureLimits = DEFAULT_FEATURE_LIMITS): Record<string, string> => {
	const out: Record<string, string> = {};
	let params: URLSearchParams;
	try {
		params = new URLSearchParams(search);
	} catch {
		return out;
	}
	let count = 0;
	params.forEach((value, key) => {
		if (key === 'key' || exceedsLimit(limits.pageStateValues, count + 1) || !QUERY_KEY_PATTERN.test(key)) return;
		// Opaque cursors must survive navigation byte-for-byte. Never turn an
		// oversized token into a valid first-page request by silently dropping it.
		out[key] = isPaginationCursorKey(key)
			? value.length <= MAX_PAGINATION_CURSOR_CHARS ? value : INVALID_PAGINATION_CURSOR
			: value;
		count += 1;
	});
	return out;
};

export const WebpageRuntimeProvider = ({
	enabled = true,
	pageId,
	pageKey,
	suiteKey,
	source,
	onInstall,
	shared = false,
	linkKey,
	limits = DEFAULT_FEATURE_LIMITS,
	delegation: resolvedDelegation,
	appData: resolvedAppData,
	activation: savedActivation,
	edit = null,
	drawn,
	children
}: {
	pageId: string | null;
	pageKey: string | null;
	suiteKey: string | null;
	source: 'user' | 'system' | null;
	onInstall?: () => Promise<boolean>;
	shared?: boolean;
	linkKey?: string;
	// The page owner's tier limits, from the resolve response.
	limits?: FeatureLimits;
	// What this visitor may run for the page's owner, from the resolve response.
	delegation?: PageDelegation | null;
	// Which of the page's Actions use the visitor's own data folder.
	appData?: PageAppData | null;
	// The activation that WebpageActivation runs on this page, if any.
	activation?: ResolvedWebpageActivation | null;
	edit?: PageEditSession | null;
	// What this draws, when it is not the page `pageId` itself, and its statements.
	drawn?: Partial<Drawn>;
	children: React.ReactNode;
	enabled?: boolean;
}) => {
	const user = useCurrentUser();
	const dataPlane = useDataPlane();
	const characterId = useCharacterScope()?.id;
	const location = useLocation();
	const [version, setVersion] = React.useState(0);
	const [refreshVersion, setRefreshVersion] = React.useState(0);
	const [lastRun, setLast] = React.useState<{ identity: object; search: string; run: WebpageRuntimeLastRun } | null>(null);
	const [installing, setInstalling] = React.useState(false);
	const onInstallRef = React.useRef(onInstall);
	onInstallRef.current = onInstall;

	const viewer = React.useMemo<WebpageRuntimeViewer>(
		() => ({
			signedIn: !!user?.id,
			id: user?.id || null,
			username: user?.username || null,
			displayName: (user as { displayName?: string | null } | null)?.displayName || user?.username || null
		}),
		[user]
	);
	// Opening /p/page#section (or following a link to it) lands on the section,
	// waiting a few seconds for rows that draw progressively.
	const hash = location.hash;
	React.useEffect(() => {
		if (!enabled || !hash || hash.length < 2) return;
		let cancelled = false;
		let frames = 0;
		const tick = () => {
			if (cancelled || scrollToTarget(hash, { behavior: 'auto' }) || ++frames > 180) return;
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		return () => { cancelled = true; };
	}, [enabled, hash, location.key]);
	const runtimeSearch = pageRuntimeSearch(location.pathname, location.search);
	const addressQuery = React.useMemo(() => queryScopeOf(runtimeSearch, limits), [runtimeSearch, limits]);
	const delegation = usePageDelegation(shared && viewer.signedIn ? resolvedDelegation : null, pageId, viewer.id ?? null, linkKey);
	const appData = usePageAppData(shared && viewer.signedIn ? resolvedAppData : null, pageId, viewer.id ?? null, linkKey);
	const appDataPress = appData?.pressFor;
	// Agreeing or stopping starts a new identity, so rows never outlive the choice.
	const agreed = !!delegation?.agreed;
	// The bearer key participates only in this private dependency boundary.
	// It is never a template value or a persistent cache key.
	// eslint-disable-next-line react-hooks/exhaustive-deps -- intentional opaque access-context token
	const identity = React.useMemo(() => ({ key: ++nextRuntimeKey }), [viewer.id, characterId, dataPlane, pageId, pageKey, source, shared, linkKey, enabled, agreed]);
	// An explicit route transition (even a back/forward visit to the same
	// URL) starts a new page selection. Local updates leave the route alone.
	// eslint-disable-next-line react-hooks/exhaustive-deps -- opaque route generation
	const queryIdentity = React.useMemo(() => ({}), [identity, location.key, location.pathname, location.search, edit]);
	const activeQueryIdentity = React.useRef(queryIdentity);
	activeQueryIdentity.current = queryIdentity;
	// Persisted page state fills in what the address leaves out; the address
	// always wins. Read again on every visit so another tab's change shows.
	const persisted = React.useMemo<PersistedPageState>(
		() => (enabled && pageId ? readPersistedPageState(viewer.id, pageId, suiteKey) : NO_PERSISTED_STATE),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- queryIdentity is the visit
		[queryIdentity, suiteKey]
	);
	const urlQuery = React.useMemo(() => {
		if (!persisted.modes.size) return addressQuery;
		const merged = localQueryParams({ ...persisted.values, ...addressQuery }, limits);
		return merged ? Object.fromEntries(merged) : addressQuery;
	}, [persisted, addressQuery, limits]);
	const kept = React.useRef<KeptPageState | null>(null);
	if (kept.current?.from !== persisted) kept.current = beginPageState(persisted, urlQuery);
	const [persistTick, setPersistTick] = React.useState(0);
	const notePersist = React.useCallback((input: Record<string, unknown>) => {
		if (kept.current && notePageState(kept.current, input)) setPersistTick((tick) => tick + 1);
	}, []);
	const [localQuery, setLocalQuery] = React.useState<{
		identity: object; values: Record<string, string>; manual: Set<string>;
	} | null>(null);
	const query = localQuery?.identity === queryIdentity ? localQuery.values : urlQuery;
	// Store the persisted keys this tab changed; another tab's changes stay. An
	// Edit session starts from the stored copy and never writes it; `edit` is
	// part of queryIdentity, so its values are gone once it ends.
	const viewerId = viewer.id;
	React.useEffect(() => {
		if (edit || !enabled || !pageId || !kept.current) return;
		keepPageState(kept.current, viewerId, pageId, suiteKey, query);
	}, [edit, enabled, pageId, suiteKey, viewerId, query, persistTick]);
	const [localSelection, setLocalSelection] = React.useState<{ identity: object; values: PageSelection } | null>(null);
	const selection = localSelection?.identity === queryIdentity ? localSelection.values : INERT_RUNTIME.selection;
	const updatePageSelection = React.useCallback((input: Record<string, unknown>) => {
		if (!enabled || !pageId || activeQueryIdentity.current !== queryIdentity) return;
		setLocalSelection((current) => {
			if (activeQueryIdentity.current !== queryIdentity) return current;
			const previous = current?.identity === queryIdentity ? current.values : INERT_RUNTIME.selection;
			const values = reducePageSelection(previous, input);
			return values === previous ? current : { identity: queryIdentity, values };
		});
	}, [enabled, pageId, queryIdentity]);
	const setPageQuery = React.useCallback((params: unknown, merge = false, clearSelection?: unknown, persist?: Record<string, unknown>) => {
		if (!enabled || !pageId || activeQueryIdentity.current !== queryIdentity) return;
		const validated = localQueryParams(params, limits);
		if (!validated) return;
		if (persist) notePersist({ ...persist, op: 'query', params: Object.fromEntries(validated) });
		const values = Object.fromEntries(validated);
		setLocalQuery((current) => {
			if (activeQueryIdentity.current !== queryIdentity) return current;
			const active = current?.identity === queryIdentity ? current : null;
			const base = active?.values ?? urlQuery;
			const next = merge ? localQueryParams({ ...base, ...values }, limits) : validated;
			if (!next) return current;
			const manual = new Set(active?.manual ?? Object.keys(urlQuery));
			// Navigation can carry the current selection through unchanged.
			// Only a change or removal takes manual ownership of that key.
			for (const [key, value] of Object.entries(values)) if (value !== (base[key] ?? '')) manual.add(key);
			if (!merge) for (const [key, value] of Object.entries(base)) {
				if (value !== '' && !Object.prototype.hasOwnProperty.call(values, key)) manual.add(key);
			}
			return { identity: queryIdentity, values: Object.fromEntries(next), manual };
		});
		if (isSelectionKey(clearSelection) && !merge) updatePageSelection({ op: 'clear-selection', key: clearSelection });
	}, [enabled, pageId, queryIdentity, urlQuery, updatePageSelection, limits, notePersist]);
	const currentQuery = React.useRef(query);
	currentQuery.current = query;
	const visited = React.useRef<{ identity: object; trail: Array<Record<string, string>> }>({ identity: queryIdentity, trail: [] });
	const visit = React.useCallback((params: Record<string, unknown> | null, replace = false) => {
		if (visited.current.identity !== queryIdentity) visited.current = { identity: queryIdentity, trail: [] };
		const { trail } = visited.current;
		if (params === null) {
			const before = trail.pop();
			if (before) setPageQuery(before);
			return;
		}
		// Like an address, it leaves the rest to the stored state.
		const next = { ...persisted.values, ...params };
		if (!localQueryParams(next, limits)) return;
		if (!replace) trail.push(currentQuery.current);
		setPageQuery(next);
	}, [queryIdentity, persisted, limits, setPageQuery]);
	const updatePageState = React.useCallback((input: Record<string, unknown>) => {
		if (!enabled || !pageId || activeQueryIdentity.current !== queryIdentity) return;
		notePersist(input);
		setLocalQuery((current) => {
			if (activeQueryIdentity.current !== queryIdentity) return current;
			const active = current?.identity === queryIdentity ? current : null;
			const base = active?.values ?? urlQuery;
			const values = reducePageState(base, input, limits);
			if (values === base) return current;
			const manual = new Set(active?.manual ?? Object.keys(urlQuery));
			for (const key of new Set([...Object.keys(base), ...Object.keys(values)])) if (base[key] !== values[key]) manual.add(key);
			return { identity: queryIdentity, values, manual };
		});
	}, [enabled, pageId, queryIdentity, urlQuery, limits, notePersist]);
	const applyActivationQuery = React.useCallback((params: Record<string, string | number | boolean>) => {
		if (!enabled || !pageId || activeQueryIdentity.current !== queryIdentity || !Object.keys(params).length) return;
		setLocalQuery((current) => {
			if (activeQueryIdentity.current !== queryIdentity) return current;
			const active = current?.identity === queryIdentity ? current : null;
			const manual = active?.manual ?? new Set(Object.keys(urlQuery));
			const values = Object.fromEntries(Object.entries(params).filter(([key]) => !manual.has(key)));
			if (!Object.keys(values).length) return current;
			const next = localQueryParams({ ...(active?.values ?? urlQuery), ...values }, limits);
			return next ? { identity: queryIdentity, values: Object.fromEntries(next), manual } : current;
		});
	}, [enabled, pageId, queryIdentity, urlQuery, limits]);
	// Sources that need the activation's keys wait for its first run on this
	// visit. The same conditions as WebpageActivation's, so a wait always ends.
	const activeIdentity = React.useRef(identity);
	activeIdentity.current = identity;
	const [settledIdentity, setSettledIdentity] = React.useState<object | null>(null);
	const settleActivation = React.useCallback(() => {
		if (activeIdentity.current === identity) setSettledIdentity(identity);
	}, [identity]);
	const armed = !!savedActivation && enabled && !!pageId && !!dataPlane && viewer.signedIn && !shared;
	const activationPending = armed && settledIdentity !== identity;
	// Read while the page opens, so before any of its sources read.
	// eslint-disable-next-line react-hooks/exhaustive-deps -- identity is the opening
	const ensured = React.useMemo(() => readEnsuredThings(viewer.id, pageId), [identity]);
	const isChosen = (key: string) => (localQuery?.identity === queryIdentity ? localQuery.manual.has(key) : Object.prototype.hasOwnProperty.call(urlQuery, key));
	const waitKey = armed ? JSON.stringify([Object.keys(savedActivation.queryResult ?? {}).filter((key) => !isChosen(key)), savedActivation.readAfter ?? []]) : '';
	const activation = React.useMemo<ActivationWait | undefined>(() => {
		if (!waitKey) return undefined;
		const [keys, sources] = JSON.parse(waitKey) as [string[], string[]];
		return { pending: activationPending, keys: new Set(keys), sources: new Set(sources), ensured };
	}, [waitKey, activationPending, ensured]);
	// A press whose answer was lost keeps its id, so pressing again cannot do it twice.
	const unanswered = React.useRef<{ press: string; id: string } | null>(null);
	const [unknownPress, setUnknownPress] = React.useState<{ action: string; id: string } | null>(null);
	React.useEffect(() => setUnknownPress(null), [viewer.id, pageId]);
	const sharedRun = React.useCallback(
		async (action: string, inputs: Record<string, unknown>, options?: { click?: boolean }) => {
			const load = !options?.click && viewer.signedIn && loadsForOwner(delegation, action);
			await requireThingtimeCapability('api.actions-run', load ? '1.50.0' : '1.38.1');
			const press = options?.click && viewer.signedIn ? JSON.stringify([viewer.id, pageId, action, inputs]) : null;
			const requestId = press && (unanswered.current?.press === press ? unanswered.current.id : crypto.randomUUID());
			if (press && requestId) {
				unanswered.current = { press, id: requestId };
				setUnknownPress(null);
			}
			const response = await fetch('/api/v1/actions/run', {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, inputs, sharedRoot: pageId, ...(requestId ? { delegated: true, requestId } : load ? { delegated: true, load: true } : {}), ...(linkKey ? { key: linkKey } : {}) })
			});
			const data = await response.json();
			if (requestId && unanswered.current?.id === requestId) {
				if (pressIsSettled(response.status, data?.reason)) unanswered.current = null;
				else if (data?.reason) setUnknownPress({ action, id: requestId });
			}
			if (!response.ok || !data?.ok) throw Object.assign(new Error(typeof data?.error === 'string' ? data.error : 'Shared control failed'), { status: response.status });
			return data;
		},
		[pageId, linkKey, viewer.id, viewer.signedIn, delegation]
	);
	const shownDelegation = React.useMemo(() => delegation && {
		...delegation,
		unknown: unknownPress && {
			name: delegation.actions.find((entry) => entry.refs.includes(unknownPress.action))?.name ?? 'This',
			sendAgain: () => {
				if (unanswered.current?.id === unknownPress.id) unanswered.current = null;
				setUnknownPress(null);
			}
		}
	}, [delegation, unknownPress]);

	const refresh = React.useCallback(() => {
		setVersion((current) => current + 1);
		setRefreshVersion((current) => current + 1);
	}, []);
	const report = React.useCallback(
		(run: Omit<WebpageRuntimeLastRun, 'at'>) => {
			setLast({ identity, search: runtimeSearch, run: { ...run, at: Date.now() } });
			setVersion((current) => current + 1);
		},
		[identity, runtimeSearch]
	);
	const last = lastRun?.identity === identity && lastRun.search === runtimeSearch ? lastRun.run : null;
	// in-flight + settled promises per (key) — reset whenever the version
	// moves so a refresh always refetches
	const loadsRef = React.useRef<{ identity?: object; version: number; promises: Map<string, Promise<unknown>> }>({
		version: -1,
		promises: new Map()
	});
	const load = React.useCallback(
		(key: string, fetcher: () => Promise<unknown>): Promise<unknown> => {
			const store = loadsRef.current;
			if (store.identity !== identity || store.version !== version) {
				store.identity = identity;
				store.version = version;
				store.promises = new Map();
			}
			const existing = store.promises.get(key);
			if (existing) return existing;
			const promise = fetcher();
			store.promises.set(key, promise);
			evictSharedLoads(store.promises);
			return promise;
		},
		[version, identity]
	);
	const install = React.useCallback(async () => {
		if (!onInstallRef.current || installing) return false;
		setInstalling(true);
		try {
			return await onInstallRef.current();
		} finally {
			setInstalling(false);
		}
	}, [installing]);

	const stable = React.useMemo<StableWebpageRuntime>(
		() => ({
			identity,
			pageId,
			pageKey,
			suiteKey,
			source,
			viewer,
			setPageQuery,
			updatePageState,
			updatePageSelection,
			applyActivationQuery,
			activation,
			settleActivation,
			version,
			refreshVersion,
			last,
			installing,
			refresh,
			report,
			install: onInstall ? install : null,
			load,
			sharedRun: shared && pageId ? sharedRun : undefined,
			appDataPress,
			edit,
			visit: edit ? visit : undefined
		}),
		[
			identity,
			pageId,
			pageKey,
			suiteKey,
			source,
			viewer,
			setPageQuery,
			updatePageState,
			updatePageSelection,
			applyActivationQuery,
			activation,
			settleActivation,
			version,
			refreshVersion,
			last,
			installing,
			refresh,
			report,
			install,
			onInstall,
			load,
			shared,
			sharedRun,
			appDataPress,
			edit,
			visit
		]
	);
	const value = React.useMemo<WebpageRuntime>(() => ({ ...stable, query, selection }), [stable, query, selection]);

	return (
		<FeatureLimitsContext.Provider value={limits}>
		<StableWebpageRuntimeContext.Provider value={enabled ? stable : INERT_RUNTIME}>
		<WebpageRuntimeContext.Provider value={enabled ? value : INERT_RUNTIME}>
		<PageDelegationContext.Provider value={enabled ? shownDelegation : null}>
		<PageAppDataContext.Provider value={enabled ? appData : null}>
			<ComponentDragBoundary resetKey={identity}>
			<DrawnContent root={pageId} reload={refresh} {...drawn}>
			{shared ? (
				<SharedMediaProvider linkKey={linkKey} sharedRoot={pageId || undefined}>
					{children}
				</SharedMediaProvider>
			) : (
				children
			)}
			</DrawnContent>
			</ComponentDragBoundary>
		</PageAppDataContext.Provider>
		</PageDelegationContext.Provider>
		</WebpageRuntimeContext.Provider>
		</StableWebpageRuntimeContext.Provider>
		</FeatureLimitsContext.Provider>
	);
};

// The localStorage tier for source results — optimistic paint on the next
// visit (house rule: never flash a loading state when a last-known value
// exists). Keys are per VIEWER + page + block, so two apps never share a
// cache line AND two people never do.
//
// The viewer segment is the privacy bar, not a nicety. A source result is the
// signed-in viewer's OWN private data — their orders, their expense rows,
// their trainer, a natal chart derived from their birth details — and /p/ is
// a shared public URL. `useThingSource` seeds its state from this cache in a
// lazy initializer, BEFORE it knows whether the viewer is signed in and
// before any fetch can replace it, so a page-scoped key would paint the last
// signed-in viewer's data to whoever opens that page next on the same
// browser: the signed-out visitor, or the next account on a shared machine.
// Keyed by viewer, a cache line is only ever readable by the person who
// filled it; no viewer means no cache line at all (the builder canvas and
// gallery thumbnails render outside a provider and simply fetch).
// Sign-out additionally drops these keys (hooks/useApi logout), the same
// shared-browser rule the tt-activity-/tt-saved- caches follow.
export const SOURCE_CACHE_PREFIX = 'tt-page-source:';

export const sourceCacheKey = (viewerId: string | null, pageId: string | null, blockId: string): string | null =>
	viewerId && pageId && blockId ? `${SOURCE_CACHE_PREFIX}${viewerId}:${pageId}:${blockId}` : null;

// `awaiting` names a source apart from the inputs that a page activation is
// about to set, so its last content can stay on screen until they are known.
export const readSourceCache = (viewerId: string | null, pageId: string | null, blockId: string, binding = '', awaiting?: string): unknown => {
	const key = sourceCacheKey(viewerId, pageId, blockId);
	if (!key || typeof window === 'undefined') return undefined;
	try {
		const raw = window.localStorage.getItem(key);
		const cached = raw ? JSON.parse(raw) : null;
		return cached?.version === 2 && (cached.binding === binding || (awaiting !== undefined && cached.awaiting === awaiting)) ? cached.value : undefined;
	} catch {
		return undefined;
	}
};

export const clearSourceCache = (viewerId: string | null, pageId: string | null, blockId: string): void => {
	const key = sourceCacheKey(viewerId, pageId, blockId);
	if (!key || typeof window === 'undefined') return;
	try {
		window.localStorage.removeItem(key);
	} catch {
		/* storage unavailable */
	}
};

export const writeSourceCache = (viewerId: string | null, pageId: string | null, blockId: string, value: unknown, binding = '', awaiting?: string): void => {
	const key = sourceCacheKey(viewerId, pageId, blockId);
	if (!key || typeof window === 'undefined') return;
	try {
		// One bounded slot per block; navigating records cannot grow storage.
		const encoded = JSON.stringify({ version: 2, binding, awaiting, value });
		if (encoded.length > 256 * 1024) return;
		window.localStorage.setItem(key, encoded);
	} catch {
		// storage full or unavailable — the live fetch still paints
	}
};

// The Things that the last run of a page's activation ensured, kept with the
// page's results: per viewer, dropped at sign-out, one slot per page.
const ENSURED_SLOT = 'activation:ensured';
export const readEnsuredThings = (viewerId: string | null, pageId: string | null): ReadonlySet<string> => {
	const ids = readSourceCache(viewerId, pageId, ENSURED_SLOT);
	return new Set(Array.isArray(ids) ? ids : []);
};
export const writeEnsuredThings = (viewerId: string | null, pageId: string | null, ids: string[]): void => writeSourceCache(viewerId, pageId, ENSURED_SLOT, ids);

// Read one bounded form group. Explicit empty text clears saved values;
// disabled controls and native file/password contents never become action inputs.
export const gatherFormFields = (root: HTMLElement | null, keep: (field: Element) => boolean = () => true): Record<string, unknown> => {
	const out: Record<string, unknown> = {};
	if (!root) return out;
	const fields = root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input[name], select[name], textarea[name]');
	fields.forEach((field) => {
		if (!keep(field)) return;
		// The viewer's own shell slot content (their logo) is not the page's to read.
		if (isTransientBlockTarget(field) || field.closest?.(`[${SHELL_SLOT_CONTENT_ATTRIBUTE}]`)) return;
		const name = field.getAttribute('name') || '';
		if (!name || !QUERY_KEY_PATTERN.test(name) || ['__proto__', 'constructor', 'prototype'].includes(name) || field.matches(':disabled')) return;
		if (field.tagName === 'INPUT') {
			const input = field as HTMLInputElement;
			if (['password', 'file', 'submit', 'button', 'reset'].includes(input.type)) return;
			if (input.type === 'checkbox') {
				out[name] = input.checked;
				return;
			}
			if (input.type === 'radio') {
				if (input.checked) out[name] = input.value;
				return;
			}
		}
		if (field.tagName === 'SELECT' && (field as HTMLSelectElement).multiple) {
			out[name] = Array.from((field as HTMLSelectElement).selectedOptions)
				.filter((option) => !option.matches(':disabled'))
				.map((option) => option.value);
			return;
		}
		if (typeof field.value === 'string') {
			if (field.getAttribute('data-tt-input-type') === 'json') {
				try { out[name] = parseActionJson(field.value); }
				catch { throw new Error(`Check the JSON in ${name} before running this Action`); }
			} else out[name] = field.value;
		}
	});
	return out;
};
