import { featureLimitsFromWire, type FeatureLimits } from '~/api/utils/subscriptions/featureLimits';
import type { PageAppData } from '~/api/utils/actions/appDataRun';
import type { PageDelegation } from '~/api/utils/actions/delegatedRun';
import { isCivilTime } from '~/schemas/civilDates';
import { CONTENT_EXECUTION_READ_REQUIREMENTS } from '~/backups/contentCreation';
import { requiresCollectionPagingContract } from './savedCollectionContract';
import { MARKER_LABEL_PLACE_REQUIREMENTS, usesMarkerLabelPlace, OVERLAY_PADDING_REQUIREMENTS, usesOverlayPadding, MARKER_OVERLAP_ORDER_REQUIREMENTS, usesMarkerOverlapOrder, MARKER_OVERLAP_REQUIREMENTS, usesMarkerOverlap, APP_PAGE_RUNTIME_REQUIREMENTS, usesAppPageRuntime, APP_VIEWPORT_REQUIREMENTS, AUTHORED_CONTROL_REQUIREMENTS, COMPONENT_ARGUMENT_BINDING_REQUIREMENTS, PAGE_COLLECTION_REQUIREMENTS, LIST_WINDOW_REQUIREMENTS, usesListWindows, BUILDER_PARITY_REQUIREMENTS, usesBuilderParity, EFFECT_POINTER_REQUIREMENTS, usesEffectPointerTriggers, EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS, usesExpandedTemplateBlocks, THING_ARGUMENT_REQUIREMENTS, usesThingArguments, PASSIVE_SOURCE_REQUIREMENTS, SOURCE_INPUT_REFERENCE_REQUIREMENTS, usesAuthoredControls, usesComponentArgumentBindings, usesPageCollections, usesPassiveSource, usesSourceInputReferences } from '~/schemas/authoredControls';
import { hasLiveSourceBinding } from '~/schemas/liveSources';
import { BUILDER_SAVE_REQUIREMENTS, requiresEditableBlockContract, requiresEditableIntrinsicContract } from './webpageBlocks';
import { bindingsForBlocks } from '../../timeline/componentBindings';
import React from 'react';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { readWebpageAnswer, readWebpageTogether, type WebpageReader } from './webpageReads';

import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { ACL_OWNER, MAX_WEBPAGE_ROUTE_CHARS, WEBPAGE_ROUTE_PATTERN } from '~/schemas/registry';
import {
	focusWebpageDraft,
	notifyWebpageDraftChange,
	registerWebpageDraft,
	type LopuDraftHandle,
	type LopuSavedThingLike
} from '../Lopu/lopuBuildBridge';
import { buildComponentsByRef, type ComponentsByRef, type ComponentThingLike } from './WebpageBlocksRenderer';
import type { WebpageBlock, WebpageCrystal, WebpageSaveOptions } from './webpageBlocks';
import { useTimelineDraft } from '~/timeline/useTimelineDraft';
import { repairAppLayoutBlocks } from '~/schemas/thingtimeApp/appLayout';
import { canEditComponent } from './componentElements';
import { savedPageAdditions, withSavedPageAdditions } from '~/schemas/thingtimeApp/savedPageAdditions';
import type { DrawnDocuments } from '~/utils/contentReview';
import type { TimelineEvent } from '~/timeline/contract';
import { useTimelineSession } from '~/timeline/TimelineProvider';

// Data layer for webpage surfaces: resolve a page (+ its referenced
// components) through GET /api/v1/webpages/resolve, hold an editable block
// draft, and save through the ordinary things write path — a viewer-owned
// page updates in place, a system/site doc forks into the viewer's own twin
// (same pageKey/siteRoute, forkOf provenance) so shared defaults are never
// mutated. Optimistic-render house rule: resolves never gate a first paint —
// callers render last-known state and reconcile when data lands.

export type WebpageTarget =
	| { kind: 'id'; id: string; key?: string }
	| { kind: 'path'; path: string }
	| { kind: 'global' };

export type ResolvedWebpage = {
	page: { id: string; executionHeld?: boolean; crystal: WebpageCrystal; author?: { id?: string; username?: string } | null; updatedAt?: string; acl?: string[]; linkKey?: string; urlName?: string; timelineHeadId?: string } | null;
	source: 'user' | 'system' | null;
	componentsByRef: ComponentsByRef;
	activationSchedule?: { cutoffTime: string; revision: string };
	featureLimits?: FeatureLimits;
	delegation?: PageDelegation;
	appData?: PageAppData;
	/** The statements of what was read, for a run from it (Actions/drawn.tsx). */
	drawn?: DrawnDocuments;
};

const targetQuery = (target: WebpageTarget): string => {
	if (target.kind === 'id') {
		const id = `id=${encodeURIComponent(target.id)}`;
		return target.key ? `${id}&key=${encodeURIComponent(target.key)}` : id;
	}
	if (target.kind === 'path') return `path=${encodeURIComponent(target.path)}`;
	return 'global=1';
};

export type WebpageLoadResult =
	| { status: 'ready'; data: ResolvedWebpage }
	| { status: 'missing' }
	| { status: 'error' };

/** `together` is for the pages of the app shell: the read shares one request with
 * the others that are asked for at the same moment (webpageReads.ts). A page that
 * a person opened leaves it out and never waits for the shell. */
export const loadWebpageClient = async (target: WebpageTarget, signal?: AbortSignal, together?: WebpageReader & { ahead?: boolean }): Promise<WebpageLoadResult> => {
	// SiteBlocksHost resolves EVERY route a signed-in viewer lands on, and many
	// of them can never be a siteRoute: /post/<id>, /docs/api/<group>/<docId>
	// and the `*` thing-tree catch-all routinely carry characters the server
	// gate refuses. Screening with the SAME bounds turns a guaranteed 400 round
	// trip into the null a refused resolve already returns — identical
	// behaviour, one less request per navigation.
	if (target.kind === 'path' && (target.path.length > MAX_WEBPAGE_ROUTE_CHARS || !WEBPAGE_ROUTE_PATTERN.test(target.path))) return { status: 'missing' };
	try {
		await requireThingtimeCapability('api.webpages-resolve', CONTENT_EXECUTION_READ_REQUIREMENTS['api.webpages-resolve']);
		const { status, body: data } = together && target.kind === 'id' && !target.key
			? await readWebpageTogether(target.id, together, { signal, ahead: together.ahead })
			: await fetch(`/api/v1/webpages/resolve?${targetQuery(target)}`, { credentials: 'include', signal }).then(readWebpageAnswer);
		if ([400, 401, 403, 404].includes(status)) return { status: 'missing' };
		if (status < 200 || status > 299) return { status: 'error' };
		if (data?.ok !== true || !Object.prototype.hasOwnProperty.call(data, 'page')) return { status: 'error' };
		if (usesSourceInputReferences(data)) await requireThingtimeCapability('api.webpages-resolve', SOURCE_INPUT_REFERENCE_REQUIREMENTS['api.webpages-resolve']);
		if (usesComponentArgumentBindings(data)) await requireThingtimeCapability('api.webpages-resolve', COMPONENT_ARGUMENT_BINDING_REQUIREMENTS['api.webpages-resolve']);
		return {
			status: 'ready',
			data: {
				page: data.page || null,
				source: data.source || null,
				componentsByRef: buildComponentsByRef(data),
				...(isCivilTime(data.activationSchedule?.cutoffTime) && typeof data.activationSchedule?.revision === 'string'
					? { activationSchedule: data.activationSchedule } : {}),
				...(data.featureLimits === undefined ? {} : { featureLimits: featureLimitsFromWire(data.featureLimits) }),
				...(Array.isArray(data.delegation?.actions) ? { delegation: data.delegation as PageDelegation } : {}),
				...(Array.isArray(data.appData?.actions) ? { appData: data.appData as PageAppData } : {}),
				...(data.drawn && data.drawn.root === data.page?.id ? { drawn: data.drawn.documents as DrawnDocuments } : {})
			}
		};
	} catch {
		return { status: 'error' };
	}
};

// Optional site decorations retain their nullable fallback contract. The page
// viewer/draft uses the discriminated result so outages never mean "not found".
export const resolveWebpageClient = async (target: WebpageTarget): Promise<ResolvedWebpage | null> => {
	const result = await loadWebpageClient(target);
	return result.status === 'ready' ? result.data : null;
};

// The /p/ viewer only DISPLAYS its draft (p.tsx renders the resolved page
// blocks, never the editable tree). Drafts mounted there register with the
// Lopu bridge as read-only so a streamed builder patch can never target them;
// everything else (BuilderCanvas, SiteBlocksEditor — which the host never
// mounts under /p/) is editable. Callers can always say so explicitly.
export const isReadOnlyWebpageViewerRoute = (pathname: string): boolean => /^\/(p|t)\//.test(pathname);

export type UseWebpageDraftOptions = {
	// whether Lopu may paint live builder patches into this draft
	// (default: true everywhere except the /p/ viewer route)
	editable?: boolean;
};

// A save adopted through markSaved (Lopu persisted a patch) can outrun a
// resolve that was already in flight for the SAME page. Applying that older
// answer would rewind updatedAt (so the next save's expectedUpdatedAt 409s)
// and the blocks, so such a landing is skipped.
export const isStaleWebpageLanding = (
	saved: { id: string; updatedAt: string } | null,
	landing: { id?: string; updatedAt?: string } | null | undefined
): boolean =>
	!!saved && !!landing && landing.id === saved.id && typeof landing.updatedAt === 'string' && landing.updatedAt < saved.updatedAt;

/** An external save has no authority over edits made after its input snapshot.
 * Only an exact content acknowledgment can clear a dirty editor. */
export const canAdoptSavedWebpage = (dirty: boolean, blocks: WebpageBlock[], thing: LopuSavedThingLike): boolean => {
	if (!dirty) return true;
	const saved = thing?.crystal?.blocks;
	return Array.isArray(saved) && JSON.stringify(saved) === JSON.stringify(blocks);
};

// Fold a saved webpage thing into the resolved page: the save is the viewer's
// own row (source 'user'), fields the save does not carry are kept.
export const mergeSavedWebpage = (prev: ResolvedWebpage | null, thing: LopuSavedThingLike): ResolvedWebpage | null => {
	const id = typeof thing?.id === 'string' && thing.id ? thing.id : prev?.page?.id || null;
	if (!id) return prev;
	const crystal =
		thing?.crystal && typeof thing.crystal === 'object' && !Array.isArray(thing.crystal)
			? (thing.crystal as unknown as WebpageCrystal)
			: prev?.page?.crystal || null;
	if (!crystal) return prev;
	const updatedAt = typeof thing?.updatedAt === 'string' ? thing.updatedAt : prev?.page?.updatedAt;
	const acl = Array.isArray(thing?.acl) ? thing.acl.filter((entry): entry is string => typeof entry === 'string') : prev?.page?.acl;
	const savedAclPresent = Array.isArray(thing?.acl);
	const linkKey =
		typeof (thing as { linkKey?: unknown })?.linkKey === 'string'
			? (thing as { linkKey: string }).linkKey
			: savedAclPresent
				? undefined
				: prev?.page?.linkKey;
	const author = thing?.author && typeof thing.author === 'object' ? thing.author : prev?.page?.author;
	const timelineHeadId = typeof thing.timelineHeadId === 'string' ? thing.timelineHeadId : id === prev?.page?.id ? prev.page.timelineHeadId : undefined;
	// Drop the previous linkKey from the carried-over base: `linkKey` above has
	// already decided whether it survives (a save that carries an acl is the
	// authoritative sharing state, so a key it omits was revoked). Spreading
	// `{ linkKey: undefined }` over the base would clear it too, but it also
	// materialises an own `linkKey` key, which deepStrictEqual reports as a
	// difference from an unshared page that never had one.
	const { linkKey: _supersededLinkKey, timelineHeadId: _supersededHead, ...carried } = prev?.page || {};
	return {
		page: {
			...carried,
			id,
			crystal,
			...(typeof thing.executionHeld === 'boolean' ? { executionHeld: thing.executionHeld } : {}),
			...(author !== undefined ? { author } : {}),
			...(updatedAt ? { updatedAt } : {}),
			...(timelineHeadId ? { timelineHeadId } : {}),
			...(acl ? { acl } : {}),
			...(linkKey ? { linkKey } : {})
		},
		source: 'user',
		componentsByRef: prev?.componentsByRef || {},
		// The save brought no statement, so its first run reads the page again.
		...(prev?.drawn ? { drawn: { ...prev.drawn, [id]: null } } : {})
	};
};

/** A pending change to a Component Thing's crystal from the page editor. */
export type ComponentCrystalEdit = { render?: unknown; args?: unknown[] };

export type UseWebpageDraft = {
	editorScope?: string;
	branch?: { id: string; name: string; locked: boolean; notice: string; canRefresh: () => boolean; componentNotice?: string; useCurrentComponents?: boolean; setUseCurrentComponents?: (value: boolean) => void; retryComponents?: () => void; updateMetadata: (patch: WebpageSaveOptions) => void };
	history?: { error: string; saving: boolean; recoverable: TimelineEvent[]; recover: (event: TimelineEvent) => Promise<void>; dismiss: (event: TimelineEvent) => Promise<void> };
	loading: boolean;
	error: boolean;
	resolved: ResolvedWebpage | null;
	blocks: WebpageBlock[];
	setBlocks: (next: WebpageBlock[]) => void;
	dirty: boolean;
	componentsByRef: ComponentsByRef;
	/** The statements of the page and of each Component drawn on it. */
	drawn?: DrawnDocuments;
	/** The draft holds what somebody else's hand put into it, such as Lopu's: nothing
	 * runs from it until the person saves it or the saved page is read again. */
	needsSave?: boolean;
	// Edits to Components on this page (their template and the arguments they
	// take), keyed by Component Thing ID. Save writes each one to its
	// Component Thing. Absent on drafts that cannot write Components, such as
	// a branch.
	componentEdits?: Record<string, ComponentCrystalEdit>;
	editComponentRender?: (componentId: string, render: unknown) => void;
	editComponentArgs?: (componentId: string, args: unknown[]) => void;
	// make a just-inserted component renderable without a refetch
	addComponent: (ref: string, component: ComponentThingLike | null) => void;
	ensureComponent: (ref: string) => Promise<void>;
	// Adopt an external save in a clean editor or when it acknowledges the exact
	// dirty content. Divergent local edits retain their content and version fence.
	markSaved: (thing: LopuSavedThingLike) => void;
	// App layout regions the saved copy lacks, shown in place until the viewer
	// saves (a newer build added them); Save stays enabled while any are listed.
	repaired?: string[];
	save: (options?: WebpageSaveOptions) => Promise<{ ok: boolean; id?: string; thing?: Record<string, any>; error?: string }>;
	// discard the viewer's personalised site doc (site targets only)
	resetToDefault: () => Promise<{ ok: boolean; error?: string }>;
	discardDraft: () => void;
	refresh: () => void;
	/** Counts the page reads that ended, whatever they brought. Only a saved page has it: only that runs an activation. */
	landedReads?: number;
};

// The blocks the editor opens a saved page with: the saved ones, except that a
// saved app layout missing a region gets it in place (written only on Save).
const openedBlocks = (crystal: Record<string, any> | null | undefined): WebpageBlock[] => repairAppLayoutBlocks(crystal)?.blocks || (crystal?.blocks as WebpageBlock[]) || [];

// A page with clean blocks still needs a save when the owner renamed it, changed
// who can see it, or opened a layout copy that gained missing regions on load.
export const pageNeedsSave = (page: { crystal: WebpageCrystal; acl?: string[] }, options?: WebpageSaveOptions) =>
	(!!options?.name && options.name !== page.crystal.name) ||
	(!!options?.acl && JSON.stringify(options.acl) !== JSON.stringify(page.acl)) ||
	(options?.viewport !== undefined && (options.viewport || undefined) !== page.crystal.viewport) ||
	!!repairAppLayoutBlocks(page.crystal)?.added.length;

// Unsaved Component template edits count as a dirty draft: a background refresh
// must not adopt a newer save fence while they are pending.
// The save fence of a Component edit is the version the edit started from.
// A newer copy that arrives while the edit is pending must not move it, or
// the old template would be saved over the newer one without a conflict.
export const withComponentFence = (fences: Record<string, string | undefined>, componentId: string, storedUpdatedAt: unknown) =>
	Object.prototype.hasOwnProperty.call(fences, componentId)
		? fences
		: { ...fences, [componentId]: typeof storedUpdatedAt === 'string' ? storedUpdatedAt : undefined };

export const componentWrites = (edits: Record<string, ComponentCrystalEdit>, fences: Record<string, string | undefined>) =>
	Object.entries(edits).map(([componentId, edit]) => ({ componentId, edit, expectedUpdatedAt: fences[componentId] }));

/** What Save writes to Components: the owner's edits, and for a Component they
 * did not edit, what a newer build added to its template (savedPageAdditions),
 * fenced on the copy it was added to. An edit of the `render` already holds the
 * addition, because it was made on the Component as shown. One Component is one
 * write, so after an edit of another field alone the addition waits for the next Save.
 * Only the viewer's own Components are written. */
export const componentWritesWithAdditions = (
	edits: Record<string, ComponentCrystalEdit>,
	fences: Record<string, string | undefined>,
	additions: Record<string, Record<string, unknown>>,
	stored: Record<string, { id: string; updatedAt?: string; author?: { id?: string } | null } | null | undefined>,
	viewerId: string | null | undefined
) => {
	const storedById = (componentId: string) => Object.values(stored).find((component) => component?.id === componentId);
	return [
		...componentWrites(edits, fences),
		...Object.entries(additions)
			// Another author's Component is drawn with the addition but never written:
			// the server refuses that write, and the refusal would stop the whole Save.
			.filter(([componentId]) => !Object.prototype.hasOwnProperty.call(edits, componentId) && canEditComponent(storedById(componentId), viewerId))
			.map(([componentId, render]) => ({ componentId, edit: { render } as ComponentCrystalEdit, expectedUpdatedAt: storedById(componentId)?.updatedAt }))
	];
};

// A background refresh replaces the draft only when nothing is pending. A
// pending draft keeps its content and its original save fence.
export const adoptsRefresh = (state: { hasPage: boolean; targetChanged: boolean; dirty: boolean; componentEdits: Record<string, unknown> }) =>
	!state.hasPage || state.targetChanged || !hasPendingEdits(state.dirty, state.componentEdits);

// The page that is open, now read by its id because its name went away: the same
// page for the same viewer, so it stays as it is while the read runs. A copy that
// the viewer `made` here opens without the hidden-link key of the page it came from.
export const isOpenPageById = (from: string, to: string, openId: string | undefined, made = false): boolean => {
	const [was, ...before] = JSON.parse(from), [is, ...after] = JSON.parse(to);
	if (!openId || !was || !is || JSON.stringify(before) !== JSON.stringify(after)) return false;
	const old = JSON.parse(was), next = JSON.parse(is);
	return old.kind === 'id' && next.kind === 'id' && (old.key === next.key || (made && !next.key)) && next.id === openId;
};

export const hasPendingEdits = (dirty: boolean, componentEdits: Record<string, unknown>) => dirty || Object.keys(componentEdits).length > 0;

// One Component write. A refusal, a conflict or a network error comes back as a
// result, never as a rejection, so Save can stop and show it.
export const COMPONENT_CONFLICT_MESSAGE = 'Component not saved: it changed somewhere else after you started editing. Discard your draft to load the newer version.';

/** Refuses a save whose page or edited Components need a newer page runtime than
 * the selected origin has. */
export const requireAppPageRuntime = async (viewport: 'app' | null | undefined, authored: unknown): Promise<void> => {
	if (viewport || usesAppPageRuntime(authored)) await requireThingtimeCapability('api.webpages-resolve', APP_PAGE_RUNTIME_REQUIREMENTS['api.webpages-resolve']);
};

export const saveComponentEdit = async (
	update: (body: Record<string, unknown>) => Promise<any>,
	componentId: string,
	edit: ComponentCrystalEdit,
	expectedUpdatedAt?: unknown
): Promise<{ ok: true; thing: any; drawn?: { documents: DrawnDocuments } } | { ok: false; error: string }> => {
	try {
		const resp = await update({ id: componentId, crystal: edit, ...(typeof expectedUpdatedAt === 'string' ? { expectedUpdatedAt } : {}) });
		if (resp?.ok) return { ok: true, thing: resp.thing, ...(resp.drawn ? { drawn: resp.drawn } : {}) };
		if (resp?.status === 409) return { ok: false, error: COMPONENT_CONFLICT_MESSAGE };
		return { ok: false, error: resp?.error ? `Component not saved: ${resp.error}` : 'Component not saved.' };
	} catch (err: any) {
		if (err?.status === 409) return { ok: false, error: COMPONENT_CONFLICT_MESSAGE };
		const reason = err?.error || err?.message;
		return { ok: false, error: reason ? `Component not saved: ${reason}` : 'Component not saved.' };
	}
};

export const useWebpageDraft = (target: WebpageTarget | null, options?: UseWebpageDraftOptions): UseWebpageDraft => {
	const api = useApi();
	const user = useCurrentUser();
	const timelineSession = useTimelineSession();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const editableOption = options?.editable;
	const historyEditable = editableOption ?? !(typeof window !== 'undefined' && isReadOnlyWebpageViewerRoute(window.location.pathname));

	const [resolved, setResolved] = React.useState<ResolvedWebpage | null>(null);
	const [loading, setLoading] = React.useState(!!target);
	const [error, setError] = React.useState(false);
	const [blocks, setBlocksState] = React.useState<WebpageBlock[]>([]);
	const [dirty, setDirty] = React.useState(false);
	const [needsSave, setNeedsSave] = React.useState(false);
	const [extraComponents, setExtraComponents] = React.useState<ComponentsByRef>({});
	// Statements of what was added or saved here after the page was read.
	const [extraDrawn, setExtraDrawn] = React.useState<DrawnDocuments>({});
	const [componentEdits, setComponentEdits] = React.useState<Record<string, ComponentCrystalEdit>>({});
	const componentEditsRef = React.useRef(componentEdits); componentEditsRef.current = componentEdits;
	const componentFencesRef = React.useRef<Record<string, string | undefined>>({});
	const clearComponentEdits = () => { componentFencesRef.current = {}; setComponentEdits({}); };
	const [refreshTick, setRefreshTick] = React.useState(0);
	const [landedReads, setLandedReads] = React.useState(0);
	const history = useTimelineDraft(user?.id && historyEditable ? resolved?.page?.id ?? null : null, 'webpage-draft', resolved?.page?.timelineHeadId ?? null);
	const historyRef = React.useRef(history); historyRef.current = history;
	const blocksRef = React.useRef(blocks); blocksRef.current = blocks;
	const resolvedRef = React.useRef(resolved); resolvedRef.current = resolved;
	const draftSnapshot = (value: WebpageBlock[]) => ({ crystal: { ...(resolvedRef.current?.page?.crystal ?? {}), blocks: value }, baseUpdatedAt: resolvedRef.current?.page?.updatedAt ?? null });

	const targetKey = target ? JSON.stringify(target) : null;
	const scopeKey = JSON.stringify([targetKey, user?.id || null, timelineSession.identity]);
	const scopeRef = React.useRef(scopeKey);
	scopeRef.current = scopeKey;
	const [stateScope, setStateScope] = React.useState(scopeKey);

	// dirtyRef mirrors dirty for async landings: a background re-resolve (the
	// post-save refresh) must never clobber keystrokes typed while it was in
	// flight — only a target change or an explicitly-clean draft applies
	// server blocks wholesale.
	const dirtyRef = React.useRef(false);
	const appliedTargetRef = React.useRef<string | null>(null);
	// the newest save adopted through markSaved for the current target — a
	// resolve that was in flight when it landed must not rewind it
	const savedRef = React.useRef<{ id: string; updatedAt: string } | null>(null);
	const savedTargetRef = React.useRef<string | null>(null);
	// The page that the first save made, until a read or the move to its address
	// brings it. An unsaved edit refuses that read, and the next save must update
	// this page, not make a second one.
	const madeRef = React.useRef<ResolvedWebpage | null>(null);
	// the live handle registered with the Lopu build bridge (created once)
	const handleRef = React.useRef<LopuDraftHandle | null>(null);
	const generationRef = React.useRef(0);
	const editRevisionRef = React.useRef(0);

	// Reset before children commit, not in an effect after a stale private page
	// has already painted under another user, target or hidden-link key.
	if (stateScope !== scopeKey && isOpenPageById(stateScope, scopeKey, (madeRef.current ?? resolved)?.page?.id, !!madeRef.current)) {
		setStateScope(scopeKey);
		if (madeRef.current) { setResolved(madeRef.current); if (!dirtyRef.current) setNeedsSave(false); }
		// The same page, so the read by id must not replace unsaved edits.
		appliedTargetRef.current = targetKey;
	} else if (stateScope !== scopeKey) {
		generationRef.current++;
		setStateScope(scopeKey);
		setResolved(null);
		setBlocksState([]);
		setExtraComponents({});
		setExtraDrawn({});
		clearComponentEdits();
		setDirty(false);
		setNeedsSave(false);
		setError(false);
		setLoading(!!target);
		dirtyRef.current = false;
		appliedTargetRef.current = null;
		savedRef.current = null;
		savedTargetRef.current = null;
		madeRef.current = null;
	}

	React.useEffect(() => {
		if (!targetKey) return;
		if (savedTargetRef.current !== targetKey) {
			savedTargetRef.current = targetKey;
			savedRef.current = null;
		}
		let cancelled = false;
		const generation = generationRef.current;
		setLoading(true);
		(async () => {
			const result = await loadWebpageClient(JSON.parse(targetKey) as WebpageTarget);
			if (cancelled || generation !== generationRef.current) return;
			setLandedReads((count) => count + 1);
			if (result.status === 'error') {
				setError(true);
				setLoading(false);
				return;
			}
			setError(false);
			const data = result.status === 'ready' ? result.data : null;
			if (isStaleWebpageLanding(savedRef.current, data?.page)) {
				setLoading(false);
				return;
			}
			const targetChanged = appliedTargetRef.current !== targetKey;
			appliedTargetRef.current = targetKey;
			if (adoptsRefresh({ hasPage: !!data?.page, targetChanged, dirty: dirtyRef.current, componentEdits: componentEditsRef.current })) {
				setResolved(data);
				if (data?.source === 'user') madeRef.current = null;
				setBlocksState(openedBlocks(data?.page?.crystal));
				setDirty(false);
				setNeedsSave(false);
				dirtyRef.current = false;
				setExtraComponents({});
				setExtraDrawn({});
			} else for (const [ref, component] of Object.entries(componentsRef.current)) {
				// The draft stays, so a part added here that still waits is read again by itself.
				if (component && extraDrawnRef.current[component.id] === null && !componentEditsRef.current[component.id]) void readComponent(ref, component.id);
			}
			// A dirty draft retains both its content AND its original save fence.
			// Adopting a newer updatedAt alone would authorize a silent overwrite.
			setLoading(false);
		})();
		return () => {
			cancelled = true;
		};
	}, [targetKey, scopeKey, refreshTick]);

	React.useEffect(() => {
		const applied = (event: Event) => {
			if ((event as CustomEvent).detail?.thingId === resolvedRef.current?.page?.id) setRefreshTick(value => value + 1);
		};
		window.addEventListener('thingtime:timeline-applied', applied);
		return () => window.removeEventListener('thingtime:timeline-applied', applied);
	}, []);

	const setBlocks = React.useCallback((next: WebpageBlock[]) => {
		if (scopeRef.current !== scopeKey) return;
		editRevisionRef.current++;
		if (user?.id && resolvedRef.current?.page && historyEditable) void historyRef.current.record(draftSnapshot(blocksRef.current), draftSnapshot(next), 'Edit page', bindingsForBlocks(next, componentsRef.current)).catch(() => {});
		blocksRef.current = next;
		setBlocksState(next);
		setDirty(true);
		dirtyRef.current = true;
		// an edit makes this the draft Lopu's 'active' patches go to
		if (handleRef.current) focusWebpageDraft(handleRef.current);
	}, [scopeKey, historyEditable]);

	/** For blocks that the person did not write here: what Lopu adds, and a stored draft that may hold it. */
	const putBlocks = React.useCallback((next: WebpageBlock[]) => {
		if (scopeRef.current === scopeKey) setNeedsSave(true);
		setBlocks(next);
	}, [scopeKey, setBlocks]);

	const componentsRef = React.useRef<ComponentsByRef>({});
	const extraDrawnRef = React.useRef(extraDrawn); extraDrawnRef.current = extraDrawn;
	const drawn = React.useMemo(() => resolved?.drawn && { ...resolved.drawn, ...extraDrawn }, [resolved?.drawn, extraDrawn]);
	// A viewer's saved app page opens with what a newer build added to its
	// Components' templates, as the app draws it; written only on Save.
	const additionsPageKey = resolved?.source === 'user' ? resolved.page?.crystal?.pageKey : undefined;
	const additions = React.useMemo(
		() => savedPageAdditions(additionsPageKey, { ...(resolved?.componentsByRef || {}), ...extraComponents }),
		[additionsPageKey, resolved?.componentsByRef, extraComponents]
	);
	const additionsRef = React.useRef(additions); additionsRef.current = additions;
	const viewerIdRef = React.useRef(user?.id); viewerIdRef.current = user?.id;
	const componentsByRef = React.useMemo(() => {
		const all: ComponentsByRef = withSavedPageAdditions({ ...(resolved?.componentsByRef || {}), ...extraComponents }, additions.renders);
		if (!Object.keys(componentEdits).length) return all;
		return Object.fromEntries(Object.entries(all).map(([ref, component]) => [ref,
			component && Object.prototype.hasOwnProperty.call(componentEdits, component.id)
				? { ...component, crystal: { ...component.crystal, ...componentEdits[component.id] } }
				: component]));
	}, [resolved?.componentsByRef, extraComponents, componentEdits, additions]);
	const editComponent = React.useCallback((componentId: string, edit: ComponentCrystalEdit) => {
		if (scopeRef.current !== scopeKey) return;
		const stored = Object.values(componentsRef.current).find((component) => component?.id === componentId);
		componentFencesRef.current = withComponentFence(componentFencesRef.current, componentId, stored?.updatedAt);
		setComponentEdits((prev) => ({ ...prev, [componentId]: { ...prev[componentId], ...edit } }));
	}, [scopeKey]);
	const editComponentRender = React.useCallback((componentId: string, render: unknown) => editComponent(componentId, { render }), [editComponent]);
	const editComponentArgs = React.useCallback((componentId: string, args: unknown[]) => editComponent(componentId, { args }), [editComponent]);

	// Page edits are kept in draft history; Component edits are not, so a
	// reload or a closed tab asks first.
	const hasComponentEdits = Object.keys(componentEdits).length > 0;
	React.useEffect(() => {
		if (!hasComponentEdits) return;
		const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
		window.addEventListener('beforeunload', warn);
		return () => window.removeEventListener('beforeunload', warn);
	}, [hasComponentEdits]);

	componentsRef.current = componentsByRef;
	/** One Component with its statement, from the same read. */
	const readComponent = React.useCallback(async (ref: string, id: string): Promise<boolean> => {
		const generation = generationRef.current;
		const resp: any = await apiRef.current.v1.things.get({ id }).catch(() => null);
		const thing = resp?.thing || resp?.things?.[0];
		if (generation !== generationRef.current || !thing?.crystal?.render) return false;
		componentsRef.current = { ...componentsRef.current, [ref]: thing };
		setExtraComponents((prev) => ({ ...prev, [ref]: thing }));
		setExtraDrawn((prev) => ({ ...prev, [thing.id]: resp.drawn?.documents?.[thing.id] ?? null }));
		return true;
	}, []);
	const addComponent = React.useCallback((ref: string, component: ComponentThingLike | null) => {
		if (scopeRef.current !== scopeKey) return;
		componentsRef.current = { ...componentsRef.current, [ref]: component };
		setExtraComponents((prev) => ({ ...prev, [ref]: component }));
		if (component?.id) {
			setExtraDrawn((prev) => ({ [component.id]: null, ...prev }));
			void readComponent(ref, component.id);
		}
	}, [scopeKey, readComponent]);

	const ensureComponent = React.useCallback(
		async (ref: string) => {
			if (scopeRef.current !== scopeKey) return;
			const generation = generationRef.current;
			if (componentsByRef[ref]) return;
			// exact shareId first, then the seeded platform doc
			for (const id of [ref, `component-${ref}`]) {
				if (await readComponent(ref, id) || generation !== generationRef.current) return;
			}
			setExtraComponents((prev) => ({ ...prev, [ref]: prev[ref] ?? null }));
		},
		[componentsByRef, scopeKey, readComponent]
	);

	// Saves announce themselves so caches elsewhere (SiteBlocksHost's per-path
	// and global-blocks caches) can invalidate without coupling to this hook.
	const announceSave = (crystal: WebpageCrystal) => {
		try {
			window.dispatchEvent(
				new CustomEvent('thingtime:webpage-saved', {
					detail: { pageKey: crystal.pageKey || null, siteRoute: crystal.siteRoute || null }
				})
			);
		} catch {
			// non-browser runtimes
		}
	};

	const save = React.useCallback(
		async (options?: WebpageSaveOptions) => {
			if (scopeRef.current !== scopeKey) return { ok: false, error: 'Page or account changed' };
			const generation = generationRef.current;
			const editRevision = editRevisionRef.current;
			// An edit that React has not drawn yet is in blocksRef, not in the blocks
			// that this save sends, so the draft stays unsaved.
			const sentAll = () => editRevision === editRevisionRef.current && blocksRef.current === blocks;
			const draftHistory = historyRef.current;
			if (!targetKey) return { ok: false, error: 'Nothing to save' };
			const target = JSON.parse(targetKey) as WebpageTarget;
			const made = madeRef.current;
			const current = made ?? resolved;
			const page = current?.page || null;
			// Component template edits save to their own Component Things first;
			// a refused write leaves the page and the rest of the draft unsaved.
			const componentEdits = componentWritesWithAdditions(componentEditsRef.current, componentFencesRef.current, additionsRef.current.renders, componentsRef.current, viewerIdRef.current);
			const viewport = options?.viewport === undefined ? page?.crystal?.viewport : options.viewport;
			// Checked before the first write, so a refusal leaves nothing half saved.
			try {
				await requireAppPageRuntime(viewport, [blocks, componentEdits]);
			} catch (err: any) {
				return { ok: false, error: err?.error || err?.message || 'Save failed' };
			}
			if (generation !== generationRef.current) return { ok: false, error: 'Page or account changed while preparing the save.' };
			for (const { componentId, edit, expectedUpdatedAt } of componentEdits) {
				const stored = Object.values(componentsRef.current).find((component) => component?.id === componentId);
				const update = async (body: Record<string, unknown>) => {
					if (usesThingArguments(edit)) await requireThingtimeCapability('api.things-update', THING_ARGUMENT_REQUIREMENTS['api.things-update']);
					return apiRef.current.v1.things.update(body as any);
				};
				const resp = await saveComponentEdit(update, componentId, edit, expectedUpdatedAt);
				if (!resp.ok) return resp;
				if (generation !== generationRef.current) return { ok: false, error: 'Page or account changed while saving.' };
				const saved = { ...stored, id: componentId, crystal: { ...stored?.crystal, ...resp.thing?.crystal, ...edit }, updatedAt: resp.thing?.updatedAt ?? stored?.updatedAt };
				const refs = Object.entries(componentsRef.current).filter(([, component]) => component?.id === componentId).map(([ref]) => ref);
				setExtraComponents((prev) => ({ ...prev, ...Object.fromEntries(refs.map((ref) => [ref, saved])) }));
				setExtraDrawn((prev) => ({ ...prev, [componentId]: resp.drawn?.documents[componentId] ?? null }));
				// The saved copy is the new base: a later edit, or one typed during
				// this save, fences on it.
				componentFencesRef.current = { ...componentFencesRef.current, [componentId]: saved.updatedAt };
				setComponentEdits((prev) => {
					if (prev[componentId] !== edit) return prev;
					const { [componentId]: _done, ...rest } = prev;
					const { [componentId]: _fence, ...fences } = componentFencesRef.current;
					componentFencesRef.current = fences;
					return rest;
				});
			}
			// Nothing on the page changed (Visit, Deploy, or only Components did): it
			// needs no new version. A rename, a new audience or a repaired layout
			// still writes the page.
			if (!dirtyRef.current && current?.source === 'user' && page && !pageNeedsSave(page, options)) {
				return { ok: true, id: page.id, thing: page };
			}
			const crystalBase: Partial<WebpageCrystal> = page?.crystal || {};
			// site/global targets must stamp their binding even when no seed doc
			// existed to inherit it from (fresh deployments before the admin seed)
			const siteRoute = crystalBase.siteRoute || (target.kind === 'path' ? target.path : undefined);
			const pageKey = crystalBase.pageKey || (target.kind === 'global' ? 'site-global' : undefined);
			const crystal: WebpageCrystal = {
				name: options?.name || crystalBase.name || 'Untitled page',
				...(crystalBase.description ? { description: crystalBase.description } : {}),
				...(pageKey ? { pageKey } : {}),
				...(siteRoute ? { siteRoute } : {}),
				...(crystalBase.previewBg ? { previewBg: crystalBase.previewBg } : {}),
				...(viewport ? { viewport } : {}),
				...(current?.source === 'user' && crystalBase.activationAction ? { activationAction: crystalBase.activationAction } : {}),
				version: (Number(crystalBase.version) || 0) + 1,
				...(current?.source === 'user'
					? crystalBase.forkOf
						? { forkOf: crystalBase.forkOf }
						: {}
					: page
						? { forkOf: page.id }
						: {}),
				blocks
			};
			try {
				// Empty/cleared blocks and complete text must reach a compatible write gate.
				const writeFeature = current?.source === 'user' && page ? 'api.things-update' : 'api.things';
				await requireThingtimeCapability(writeFeature, BUILDER_SAVE_REQUIREMENTS[writeFeature]);
				if (viewport) await requireThingtimeCapability(writeFeature, APP_VIEWPORT_REQUIREMENTS[writeFeature]);
				if (usesComponentArgumentBindings(blocks)) await requireThingtimeCapability('api.webpages-resolve', COMPONENT_ARGUMENT_BINDING_REQUIREMENTS['api.webpages-resolve']);
				else if (usesSourceInputReferences(blocks)) await requireThingtimeCapability('api.webpages-resolve', SOURCE_INPUT_REFERENCE_REQUIREMENTS['api.webpages-resolve']);
				else if (usesPageCollections(blocks)) await requireThingtimeCapability('api.webpages-resolve', PAGE_COLLECTION_REQUIREMENTS['api.webpages-resolve']);
				else if (usesPassiveSource(blocks)) await requireThingtimeCapability('api.webpages-resolve', PASSIVE_SOURCE_REQUIREMENTS['api.webpages-resolve']);
				// Keyed/windowed lists, pagers and component-block reveal render only
				// on a 1.22 runtime; older origins would draw every item.
				if (usesListWindows(blocks)) await requireThingtimeCapability('api.webpages-resolve', LIST_WINDOW_REQUIREMENTS['api.webpages-resolve']);
				// Child templates, expressions, tt-effect, persisted state and the new
				// $ui/tt-style options draw only on a 1.23 runtime.
				if (usesBuilderParity(blocks)) await requireThingtimeCapability('api.webpages-resolve', BUILDER_PARITY_REQUIREMENTS['api.webpages-resolve']);
				if (usesEffectPointerTriggers(blocks)) await requireThingtimeCapability('api.webpages-resolve', EFFECT_POINTER_REQUIREMENTS['api.webpages-resolve']);
				// Expanded child templates, slots, text runs, parts, tt-effect and
				// tt-dialog blocks: older writers drop them, older runtimes misdraw them.
				if (usesExpandedTemplateBlocks(blocks)) {
					await requireThingtimeCapability(writeFeature, EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS[writeFeature]);
					await requireThingtimeCapability('api.webpages-resolve', EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS['api.webpages-resolve']);
				}
				if (usesMarkerOverlap(blocks)) {
					await requireThingtimeCapability(writeFeature, MARKER_OVERLAP_REQUIREMENTS[writeFeature]);
					await requireThingtimeCapability('api.webpages-resolve', MARKER_OVERLAP_REQUIREMENTS['api.webpages-resolve']);
				}
				if (usesOverlayPadding(blocks)) await requireThingtimeCapability('api.webpages-resolve', OVERLAY_PADDING_REQUIREMENTS['api.webpages-resolve']);
				if (usesMarkerOverlapOrder(blocks)) await requireThingtimeCapability('api.webpages-resolve', MARKER_OVERLAP_ORDER_REQUIREMENTS['api.webpages-resolve']);
				if (usesMarkerLabelPlace(blocks)) await requireThingtimeCapability('api.webpages-resolve', MARKER_LABEL_PLACE_REQUIREMENTS['api.webpages-resolve']);
				// Argument values that are Things or lists, and untyped arguments.
				if (usesThingArguments(blocks)) await requireThingtimeCapability(writeFeature, THING_ARGUMENT_REQUIREMENTS[writeFeature]);
				if (usesAuthoredControls(blocks)) {
					await requireThingtimeCapability('api.things', AUTHORED_CONTROL_REQUIREMENTS['api.things']);
					await requireThingtimeCapability('api.webpages-resolve', AUTHORED_CONTROL_REQUIREMENTS['api.webpages-resolve']);
					if (current?.source === 'user' && page) await requireThingtimeCapability('api.things-update', AUTHORED_CONTROL_REQUIREMENTS['api.things-update']);
				} else if (requiresCollectionPagingContract(blocks)) {
					await requireThingtimeCapability('api.things', '1.49.0');
					if (current?.source === 'user' && page) await requireThingtimeCapability('api.things-update', '1.18.0');
				} else if (requiresEditableIntrinsicContract(blocks, ['tt-upload'])) {
					await requireThingtimeCapability('api.things', '1.47.0');
					if (current?.source === 'user' && page) await requireThingtimeCapability('api.things-update', '1.16.0');
				} else if (requiresEditableIntrinsicContract(blocks)) {
					await requireThingtimeCapability('api.things', '1.44.0');
					if (current?.source === 'user' && page) await requireThingtimeCapability('api.things-update', '1.14.0');
				}
				else if (hasLiveSourceBinding(blocks)) await requireThingtimeCapability('api.things', '1.37.0');
				else if (requiresEditableBlockContract(blocks)) await requireThingtimeCapability('api.things', '1.36.0');
				const draftEventId = page && user?.id && historyEditable ? await draftHistory.flush() : null;
				if (generation !== generationRef.current) return { ok: false, error: 'Page or account changed while preparing the save.' };
				if (current?.source === 'user' && page) {
					const resp: any = await apiRef.current.v1.things.update({
						id: page.id,
						crystal,
						// refuse to silently overwrite a save made from another tab or
						// device since this draft loaded (server answers 409)
						...(page.updatedAt ? { expectedUpdatedAt: page.updatedAt } : {}),
						...(options?.acl ? { acl: options.acl } : {}),
						// The person saves what somebody else's hand put here, so it waits for their review.
						...(needsSave ? { needsReview: true } : {})
					});
					if (!resp?.ok) return { ok: false, error: resp?.error || 'Save failed' };
					await draftHistory.release(draftEventId);
					if (generation !== generationRef.current) return { ok: false, error: 'Page or account changed while saving. Reopen the saved page to continue.' };
					if (sentAll()) { setDirty(false); setNeedsSave(false); dirtyRef.current = false; }
					const nextUpdatedAt = typeof resp?.thing?.updatedAt === 'string' ? resp.thing.updatedAt : page.updatedAt;
					const nextAcl = Array.isArray(resp?.thing?.acl) ? (resp.thing.acl as string[]) : page.acl;
					const nextLinkKey = typeof resp?.thing?.linkKey === 'string' ? resp.thing.linkKey : undefined;
					madeRef.current = null;
					setResolved((latest) => {
						const prev = made ?? latest;
						return prev
							? {
								...prev,
								page: {
									...prev.page!,
									crystal,
									updatedAt: nextUpdatedAt,
									timelineHeadId: resp?.thing?.timelineHeadId ?? page.timelineHeadId,
									acl: nextAcl,
									...(nextLinkKey ? { linkKey: nextLinkKey } : { linkKey: undefined })
								},
								...(prev.drawn ? { drawn: { ...prev.drawn, [page.id]: resp.drawn?.documents?.[page.id] ?? null } } : {})
							}
							: prev;
					});
					announceSave(crystal);
					return { ok: true, id: page.id, thing: resp?.thing };
				}
				// forking a system/site default or creating a brand-new page —
				// personal site docs stay private, standalone pages honour the toggle
				const resp: any = await apiRef.current.v1.things.create({
					thingtime: ['webpage'],
					crystal,
					acl: options?.acl || [ACL_OWNER],
					...(needsSave ? { needsReview: true } : {})
				});
				if (!resp?.ok) return { ok: false, error: resp?.error || 'Save failed' };
				await draftHistory.release(draftEventId);
				if (generation !== generationRef.current) return { ok: false, error: 'Page or account changed while saving. Find the saved page in your Things.' };
				const id = resp?.thing?.id || resp?.id;
				madeRef.current = mergeSavedWebpage(current && { ...current, page: null }, { ...resp?.thing, id, crystal });
				// `drawn` is still that of the page before it, so `needsSave` stays until the new page is here.
				if (sentAll()) { setDirty(false); dirtyRef.current = false; }
				// re-resolve so source flips to 'user' and future saves update in place;
				// an id goes on meaning the page that was copied
				if (target.kind !== 'id') setRefreshTick((tick) => tick + 1);
				announceSave(crystal);
				return { ok: true, id, thing: resp?.thing };
			} catch (err: any) {
				return { ok: false, error: err?.error || err?.message || 'Save failed' };
			}
		},
		[targetKey, resolved, blocks, needsSave, scopeKey, historyEditable]
	);

	const resetToDefault = React.useCallback(async () => {
		if (scopeRef.current !== scopeKey) return { ok: false, error: 'Page or account changed' };
		const generation = generationRef.current;
		const page = resolved?.page;
		if (!page || resolved?.source !== 'user') return { ok: false, error: 'Nothing to reset' };
		try {
			const resp: any = await apiRef.current.v1.things.remove({ id: page.id });
			if (!resp?.ok) return { ok: false, error: resp?.error || 'Reset failed' };
			if (generation !== generationRef.current) return { ok: false, error: 'Page or account changed while resetting.' };
			madeRef.current = null;
			// an explicit reset means the refresh SHOULD replace any local edits
			clearComponentEdits();
			setDirty(false);
			dirtyRef.current = false;
			setRefreshTick((tick) => tick + 1);
			announceSave((page.crystal || {}) as WebpageCrystal);
			return { ok: true };
		} catch (err: any) {
			return { ok: false, error: err?.error || err?.message || 'Reset failed' };
		}
	}, [resolved, scopeKey]);

	const discardDraft = React.useCallback(() => {
		if (scopeRef.current !== scopeKey) return;
		const next = openedBlocks((madeRef.current ?? resolved)?.page?.crystal);
		const draftHistory = historyRef.current;
		if (resolved?.page && user?.id && historyEditable) void draftHistory.record(draftSnapshot(blocksRef.current), draftSnapshot(next), 'Discard local draft').then(id => draftHistory.release(id)).catch(() => {});
		editRevisionRef.current++;
		blocksRef.current = next;
		setBlocksState(next);
		clearComponentEdits();
		setDirty(false);
		dirtyRef.current = false;
		setRefreshTick(tick => tick + 1);
	}, [resolved, scopeKey, historyEditable]);

	const refresh = React.useCallback(() => setRefreshTick((tick) => tick + 1), []);

	// External saves may arrive after further typing or out of order. Preserve
	// divergent drafts and their original save fence; History holds both versions.
	const markSaved = React.useCallback((thing: LopuSavedThingLike) => {
		if (scopeRef.current !== scopeKey) return;
		const current = resolvedRef.current?.page;
		const latest = current?.updatedAt ? { id: current.id, updatedAt: current.updatedAt } : savedRef.current;
		if (isStaleWebpageLanding(latest, thing) || !canAdoptSavedWebpage(dirtyRef.current, blocksRef.current, thing)) return;
		// flush captures the exact authored id synchronously. Later edits cannot
		// be released by this acknowledgment, including while IndexedDB is busy.
		if (dirtyRef.current && current && user?.id && historyEditable) {
			const captured = historyRef.current;
			void captured.flush().then(id => captured.release(id)).catch(() => {});
		}
		const id = typeof thing?.id === 'string' && thing.id ? thing.id : null;
		const updatedAt = typeof thing?.updatedAt === 'string' ? thing.updatedAt : null;
		if (id && updatedAt) savedRef.current = { id, updatedAt };
		const savedBlocks =
			thing?.crystal && Array.isArray((thing.crystal as { blocks?: unknown }).blocks)
				? ((thing.crystal as unknown as WebpageCrystal).blocks as WebpageBlock[])
				: null;
		if (savedBlocks) { blocksRef.current = savedBlocks; setBlocksState(savedBlocks); }
		setDirty(false);
		setNeedsSave(false);
		dirtyRef.current = false;
		madeRef.current = null;
		const next = mergeSavedWebpage(resolvedRef.current, thing);
		resolvedRef.current = next; setResolved(next);
	}, [scopeKey, historyEditable]);

	// ——— Lopu build bridge registration ————————————————————————————————
	// One LIVE handle per mount: getters read the latest state through refs,
	// so the registry never sees a stale tree; the methods are the stable
	// callbacks above. Editability and the target are fixed per registration.
	const stateRef = React.useRef({ resolved, blocks, dirty, componentsByRef, loading, error });
	stateRef.current = { resolved, blocks, dirty, componentsByRef, loading, error };
	const metaRef = React.useRef<{ editable: boolean; target: WebpageTarget | null }>({ editable: true, target: null });
	const handle = React.useMemo<LopuDraftHandle>(
		() => ({
			get ready() { return !!stateRef.current.resolved || !stateRef.current.loading && !stateRef.current.error; },
			get id() {
				return stateRef.current.resolved?.page?.id ?? null;
			},
			get source() {
				return stateRef.current.resolved?.source ?? null;
			},
			get pageKey() {
				const value = stateRef.current.resolved?.page?.crystal?.pageKey;
				// mirror save(): an unseeded global doc still binds to site-global
				return typeof value === 'string' && value ? value : metaRef.current.target?.kind === 'global' ? 'site-global' : null;
			},
			get siteRoute() {
				const value = stateRef.current.resolved?.page?.crystal?.siteRoute;
				return typeof value === 'string' && value ? value : metaRef.current.target?.kind === 'path' ? metaRef.current.target.path : null;
			},
			get updatedAt() {
				return stateRef.current.resolved?.page?.updatedAt ?? null;
			},
			get name() {
				const value = stateRef.current.resolved?.page?.crystal?.name;
				return typeof value === 'string' && value ? value : null;
			},
			get blocks() {
				return stateRef.current.blocks;
			},
			get dirty() {
				return stateRef.current.dirty;
			},
			get editable() {
				return metaRef.current.editable;
			},
			get target() {
				return metaRef.current.target;
			},
			get componentsByRef() {
				return stateRef.current.componentsByRef;
			},
			setBlocks: putBlocks,
			addComponent,
			markSaved
		}),
		[putBlocks, addComponent, markSaved]
	);
	handleRef.current = handle;

	React.useEffect(() => {
		if (!targetKey) return;
		metaRef.current = {
			target: JSON.parse(targetKey) as WebpageTarget,
			editable: editableOption ?? !(typeof window !== 'undefined' && isReadOnlyWebpageViewerRoute(window.location.pathname))
		};
		return registerWebpageDraft(handle);
	}, [handle, targetKey, editableOption]);

	// the context chip (page name, dirty) follows the resolved page
	React.useEffect(() => {
		notifyWebpageDraftChange();
	}, [resolved, dirty]);

	const savedCrystal = resolved?.page?.crystal;
	const repaired = React.useMemo(() => [...(repairAppLayoutBlocks(savedCrystal)?.added || []), ...additions.added], [savedCrystal, additions]);

	return {
		editorScope: scopeKey,
		history: {
			error: history.error, saving: history.saving, recoverable: history.recoverable,
			dismiss: history.dismissRecovery,
			recover: async event => {
				const value = event.after?.value as any;
				if (event.after?.adapter !== 'webpage-draft' || !Array.isArray(value?.crystal?.blocks)) throw new Error('This draft cannot be opened in the page editor.');
				if (value.baseUpdatedAt !== (resolvedRef.current?.page?.updatedAt ?? null)) throw new Error('The saved page changed since this draft. Open History to compare before merging it.');
				putBlocks(value.crystal.blocks); await historyRef.current.flush(); await historyRef.current.dismissRecovery(event);
			}
		},
		loading,
		error,
		resolved,
		blocks,
		setBlocks,
		dirty: hasPendingEdits(dirty, componentEdits),
		repaired,
		componentsByRef,
		drawn,
		needsSave,
		componentEdits,
		editComponentRender,
		editComponentArgs,
		addComponent,
		ensureComponent,
		markSaved,
		save,
		resetToDefault,
		discardDraft,
		refresh,
		landedReads
	};
};
