import { useWorkspaceRefresh } from '~/local-workspace/useWorkspaceRefresh';
import { useCharacterContentPath } from '~/components/Characters/CharacterScope';
import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { thingAudienceDisplay } from '~/components/Sharing/audienceCore';
import React from 'react';
import { ContentExecutionBoundary, ContentExecutionScope, useContentExecutionHeld } from '~/components/Builder/ContentExecutionHold';
import { ComponentDisplayOnly } from '~/components/Builder/NativeComponentControls';
import { ChatArchivePage } from '~/components/Things/ChatArchivePage';
import { SharedMediaProvider } from '~/components/Sharing/SharedMedia';
import { Badge, Box, Button, Center, Flex, Heading, Spinner, Stack, Switch, Text } from '@chakra-ui/react';
import { ArrowLeft, Copy, ExternalLink } from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';

import { ActionChip } from '~/components/Actions/ActionChip';
import { useActionRunConfirm } from '~/components/Actions/ActionRunConfirm';
import { ACTION_LIMIT_LABELS, actionEffectsOf, actionLimitsOf, displayRef, runInputDescriptorsOf, type ActionCrystal } from '~/components/Actions/actionInspect';
import { LiveTemplate, useComponentArgValues, useThingSource, type ThingSourceBinding } from '~/components/Builder/liveComponent';
import { useWebpageDraft } from '~/components/Builder/useWebpage';
import type { WebpageBlock } from '~/components/Builder/webpageBlocks';
import { WebpageBlocksRenderer } from '~/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '~/components/Builder/webpageRuntime';
import { ForkSharedThingButton } from '~/components/Sharing/ForkSharedThingButton';
import { ThingTransferControls } from '~/components/Things/ThingTransferControls';
import { canForkThing } from '~/components/Sharing/forkThingCore';
import { readThingSchema } from '~/components/Things/readThingSchema';
import { useWorkspaceScope } from '~/hooks/useWorkspaceScope';
import { useLocalApiView } from '~/local-workspace/LocalApiView';
import { PostCard } from '~/components/Feed/PostCard';
import { mergeReactionOverlay } from '~/components/Feed/reactionOverlay';
import type { PostChange, PublicPost } from '~/components/Feed/feedTypes';
import { useViewTracking } from '~/components/Feed/useViewTracking';
import { useLopu } from '~/components/Lopu/useLopu';
import { ThingRenderComponent } from '~/components/Thingtime/ThingRenderComponent';
import { ThingView } from '~/components/Thingtime/ThingView';
import {
	SensitiveThingReveal,
	type SensitiveThingRevealDescriptor
} from '~/components/Things/SensitiveThingReveal';
import { isSourceActionKey } from '~/components/ComponentsLibrary/componentBrowseTypes';
import { parseThingsReferrer, schemaIdOf, schemaRenderOf, thingDisplayName, thingLink, thingRenameCrystal } from '~/components/Things/thingsCore';
import type { ThingsReferrer } from '~/components/Things/thingsCore';
import { apiErrorMessage } from '~/hooks/apiFailure';
import { clearLocalCache, pruneCacheNamespace, readStampedCache, writeStampedCache } from '~/hooks/localCache';
import { rootIdentity } from '~/utils/rootIdentity';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { isDataPlane, scopedThingCacheKey } from '~/utils/dataPlane';
import type * as InstallSuite from '~/components/Builder/installSuite';
import type { BehaviourSuite } from '~/schemas/behaviourSuites';
import { CARD_STYLES } from '~/theme/card';
import { ThingMetadataPanel } from '~/components/Things/ThingMetadataPanel';
import { ThingStoragePanel } from '~/components/Things/ThingStoragePanel';
import { thingStorageHref } from '~/components/Things/thingStorageNavigation';
import { isThingMetadataReference, THING_METADATA_KIND } from '~/utils/thingMetadata';
import { ThingParentPaths } from '~/components/Things/ThingParentPaths';
import { ThingFileLocation } from '~/components/Things/ThingFileLocation';
import { ThingAttachmentDetail } from '~/components/Things/ThingAttachmentDetail';
import { ThingComments } from '~/components/Things/ThingComments';
import { PersistedThingMenu } from '~/components/Thingtime/ContextMenu/PersistedThingMenu';
import { ThingHistorySection } from '~/components/Timeline/TimelineHost';
import { ScheduledTaskPanel } from '~/components/Lopu/ScheduledTaskPanel';
import { attachmentFromThing, canEditLocalFileDetails, directAttachmentReferences } from '~/components/Things/thingAttachmentDetailCore';
import { canKeepThingAfterReadFailure, thingDetailSections } from '~/components/Things/thingDetailSectionsCore';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import { isElectronDesktop } from '~/utils/electronBridge';

const DIAGNOSTIC_ID_PATTERN = /^migration-diagnostic-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// The Builder Thing page (Builder Thingtime only). Fetching starts as this file
// loads when the saved interface is Builder Thingtime.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

const MUTED = 'var(--tt-muted, #9a9aa6)';
const MONO = 'var(--tt-font-mono, ui-monospace, monospace)';

// Where the back link goes: the surface that sent the viewer here
// (?from=things|actions|feed — thingsCore.thingOpenHref stamps it), the feed
// when nothing did. The param is narrowed by parseThingsReferrer, never used
// as a raw index: a plain record lookup resolves inherited Object.prototype
// keys, so `?from=toString` would answer with a function and leave the back
// link label-less and pointing nowhere.
const REFERRERS: Record<ThingsReferrer, { to: string; label: string }> = {
	things: { to: '/things', label: 'Back to things' },
	actions: { to: '/actions', label: 'Back to actions' },
	feed: { to: '/feed', label: 'Back to feed' }
};

// The trust ladder for the live surfaces below (component + webpage):
// - the viewer's OWN thing → live, no confirm (they composed it);
// - a SEEDED platform thing → live for a signed-in viewer behind the confirm
//   gate, run-or-install on an unowned action. System-owned is a NULL author
//   (ownerId 'system' is never a real user, so the things projection resolves
//   no profile) AND a reserved id prefix, the same two-part test
//   componentBrowseTypes.componentTrustFor uses. The prefix alone is not
//   enough: the executor mints `action-run-<uuid>` run records under the
//   reserved `action-` prefix owned by the viewer who ran them, so the author
//   check is what keeps a user's thing from ever reading as platform-curated.
//   A part that looks like a suite part (`component-demo-<suite>-…`,
//   `action-app-<suite>-…`) must also resolve through the suite catalog, a
//   keyed page through its crystal (installSuite.suiteKeyOfPage);
// - anyone else's thing → inert, with a visible label saying why.
// Nothing in the thing's markup can widen this: the decision reads only the
// id, the author and the catalog.
const RESERVED_ID = /^(component|webpage|schema|action)-/;
const SUITE_PART_ID = /^(component|webpage|schema|action)-(demo|app)-/;

// `?source=<actionKey>` binds a component to a data source for this view.
// The key is validated with the SAME `isSourceActionKey` the /components/:key
// binding uses, which reads the registry's canonical ACTION_KEY_PATTERN /
// MAX_ACTION_KEY_CHARS — a second, looser pattern here would confirm and then
// run keys the executor always rejects.
const MAX_CACHED_THING_CHARS = 256 * 1024;

// One cache entry per viewed thing, so this namespace is bounded and stamped
// through the shared localCache helpers (pruneCacheNamespace): past the cap
// the oldest entries go, otherwise a long browsing session fills localStorage
// and every OTHER tt-* optimistic cache starts losing its write silently,
// because writeLocalCache swallows the quota error by design.
const THING_CACHE_PREFIX = 'tt-thing-';
const MAX_CACHED_THINGS = 40;

// The suite catalog + installer are the whole demo/app library (behaviourSuites
// pulls the 300-page demo catalog with it). This route ships in the eager
// bundle (routes.tsx: permalinks), so both load on demand — and ONLY through
// the registry module: importing it registers the app suites, so the lookups
// see Pokeworld/StarsAlign parts, never just the demo suites. Until it lands a
// reserved-prefix thing renders inert (fail closed), then flips live.
type LiveKit = { suites: BehaviourSuite[]; install: typeof InstallSuite };
const loadLiveKit = (): Promise<LiveKit> =>
	Promise.all([import('~/schemas/appSuites/index'), import('~/components/Builder/installSuite')]).then(([registry, install]) => ({
		suites: registry.ALL_SUITES,
		install
	}));

type MigrationDiagnostic = {
	id: string;
	migrationId: string;
	status: number;
	outcome: 'rejected' | 'unknown';
	summary: string;
	capturedAt: string;
	expiresAt: string;
	detail: string;
	redactions: number;
	truncated: boolean;
	revealables: SensitiveThingRevealDescriptor[];
};

type ThingViewData =
	| { kind: 'diagnostic'; diagnostic: MigrationDiagnostic }
	| { kind: 'thing'; thing: Record<string, any>; post: PublicPost | null; discussion?: PublicPost | null; parent: PublicPost | null };

type ThingLoadState = {
	key: string;
	loading: boolean;
	data: ThingViewData | null;
	error: string | null;
};

const diagnosticFromResponse = (response: any): MigrationDiagnostic => {
	const diagnostic = response?.diagnostic;
	const rawRevealables = diagnostic?.revealables == null ? [] : diagnostic.revealables;
	if (
		!diagnostic ||
		typeof diagnostic !== 'object' ||
		typeof diagnostic.id !== 'string' ||
		typeof diagnostic.detail !== 'string' ||
		!Array.isArray(rawRevealables) ||
		rawRevealables.length > 32
	) {
		throw new Error('The diagnostic response was incomplete.');
	}
	const references = new Set<string>();
	const revealables = rawRevealables.map((value: unknown) => {
		if (!value || typeof value !== 'object') throw new Error('The diagnostic response was incomplete.');
		const descriptor = value as Record<string, unknown>;
		const reference = typeof descriptor.reference === 'string' ? descriptor.reference : '';
		const referenceMatch = reference.match(/^mongodb-object-id-([1-9]|[12][0-9]|3[0-2])$/);
		const index = referenceMatch ? Number(referenceMatch[1]) : 0;
		if (
			!referenceMatch ||
			descriptor.kind !== 'mongodb-object-id' ||
			descriptor.label !== `MongoDB ObjectId #${index}` ||
			descriptor.placeholder !== `[redacted MongoDB ObjectId #${index}]` ||
			references.has(reference)
		) {
			throw new Error('The diagnostic response was incomplete.');
		}
		references.add(reference);
		return {
			reference,
			kind: descriptor.kind,
			label: descriptor.label,
			placeholder: descriptor.placeholder
		} as SensitiveThingRevealDescriptor;
	});
	return { ...diagnostic, revealables } as MigrationDiagnostic;
};

const thingFromResponse = (response: any): Record<string, any> => {
	const thing = response?.thing;
	if (!thing || typeof thing !== 'object' || typeof thing.id !== 'string') {
		throw new Error('The Thing response was incomplete.');
	}
	return thing as Record<string, any>;
};

const readableDate = (value: string) => {
	const date = new Date(value);
	return Number.isFinite(date.getTime()) ? date.toLocaleString() : value;
};

const kindsOf = (thing: Record<string, any> | null): string[] => (Array.isArray(thing?.thingtime) ? thing!.thingtime.filter((kind: unknown) => typeof kind === 'string') : []);

// A component thing, live: the ONE live-component path (liveComponent.tsx) —
// useThingSource binds the optional data source, LiveTemplate resolves and,
// only when `interactive`, arms the ttAction click wrapper. Every trust input
// (interactive / confirm / onUnowned) is decided by the page, never here.
const ComponentLive = ({
	thing,
	source,
	interactive,
	confirm,
	onUnowned
}: {
	thing: Record<string, any>;
	source: ThingSourceBinding | null;
	interactive: boolean;
	confirm: React.ComponentProps<typeof LiveTemplate>['confirm'];
	onUnowned: React.ComponentProps<typeof LiveTemplate>['onUnowned'];
}) => {
	const held = useContentExecutionHeld(thing.executionHeld);
	interactive = interactive && !held;
	const crystal = (thing.crystal || {}) as Record<string, unknown>;
	const { argValues } = useComponentArgValues(crystal, null);
	const { scope } = useThingSource({ source, cacheId: thing.id, argValues, interactive, executionHeld: held });
	const templateScope = React.useMemo(() => ({ ...argValues, ...scope }), [argValues, scope]);
	if (!crystal.render) return <ThingView thing={crystal} />;
	return (
		<Box data-testid="thing-component-live" minW={0}>
			<LiveTemplate executionHeld={held} render={crystal.render} scope={templateScope} interactive={interactive} confirm={confirm} onUnowned={onUnowned} />
			{source && scope.state === 'not-installed' ? (
				<Text color={MUTED} fontSize="xs" mt={2}>
					No action you own matches <Box as="code" fontFamily={MONO}>{source.action}</Box> — install the suite it belongs to, or pick one of yours.
				</Text>
			) : null}
			{source && scope.state === 'error' && scope.error ? (
				<Text color="var(--tt-danger, #e5484d)" fontSize="xs" mt={2}>
					Source failed: {scope.error}
				</Text>
			) : null}
		</Box>
	);
};

// Only the detail page arms schema controls; list/grid thumbnails stay inert.
// The surrounding runtime chooses inherited read-only execution unless both
// the data and its freshly fetched schema are owned by the viewer.
const SchemaTemplateLive = ({ template, crystal, id, interactive }: { template: Record<string, unknown>; crystal: Record<string, unknown>; id: string; interactive: boolean }) => {
	const displayOnly = React.useContext(ComponentDisplayOnly);
	const held = useContentExecutionHeld();
	interactive = interactive && !held;
	const { scope } = useThingSource({ source: null, cacheId: id, argValues: crystal, interactive });
	return <ContentExecutionScope blocked={!interactive}><ComponentDisplayOnly.Provider value={displayOnly || !interactive}><LiveTemplate render={template} scope={{ ...crystal, ...scope }} interactive={interactive} /></ComponentDisplayOnly.Provider></ContentExecutionScope>;
};

// Why the controls are off: a stranger's thing (ownership is the only thing
// that arms it), or a platform thing whose programs aren't installable — a
// reserved-prefix demo page/component that resolves to no suite.
const InertLabel = ({ kind, author, platform }: { kind: string; author: string | null; platform: boolean }) => (
	<Text color={MUTED} fontSize="xs" mt={3} data-testid="thing-inert-label">
		🔒 Controls are off here —{' '}
		{platform
			? `this ${kind} is a Thingtime demo with no installable program behind it.`
			: `this ${kind} belongs to ${author ? `@${author}` : 'someone else'}. Only your own things and Thingtime’s seeded demos run live;`}{' '}
		open it in the builder to compose your own copy.
	</Text>
);

// /thing/:id — the universal live page for any persisted Thing. Kinds with
// a page of their own (post/action/webpage/schema) still open here from a
// pasted id and link out prominently; components render live through the
// shared live-component path, data draws through its schema's template,
// everything keeps the raw JSON view. Migration diagnostics use their
// stricter home-plane/current-admin reader; every other id rides the normal
// ACL-aware Things API.
export default function ThingPage() {
	const [params] = useSearchParams();
	const dataPlane = useDataPlane(); const user = useWorkspaceUser(); const api = useApi();
	const [busy, setBusy] = React.useState(false); const [error, setError] = React.useState('');
	const expected = params.get('dataPlane'); const expectedOwner = params.get('historyOwner');
	const invalid = params.getAll('dataPlane').length > 1 || params.getAll('historyOwner').length > 1 || (expected !== null && !isDataPlane(expected));
	const wrongOwner = expectedOwner !== null && expectedOwner !== user?.id;
	if (invalid || wrongOwner || (expected !== null && expected !== dataPlane)) return <Flex width="100%" align="center" flexDir="column" px={4} pt="100px"><Box {...CARD_STYLES} p={6} width="100%" maxW="720px">
		<Heading as="h1" size="md">Open the matching Thing</Heading>
		<Text mt={3}>{invalid ? 'This history link has an invalid database location.' : wrongOwner ? 'This history link belongs to another account. Switch to that account to continue.' : expected === 'home' ? 'This Thing lives in your home account. Open it there to keep its content, components and edits together.' : 'This Thing belongs to a different database. Select the matching database to continue.'}</Text>
		{!invalid && !wrongOwner && expected === 'home' ? <Button mt={4} isLoading={busy} onClick={async () => {
			setBusy(true); setError('');
			try { await api.v1.mongodb.endpoint.set({ reset: true }); }
			catch (cause) { setError(apiErrorMessage(cause, 'Could not switch to your home database.')); }
			finally { setBusy(false); }
		}}>Open in home account</Button> : <Button as={Link} to={wrongOwner ? '/profile' : '/mongodb-status'} mt={4}>{wrongOwner ? 'Open account' : 'Choose database'}</Button>}
		{error ? <Text role="status" mt={3}>{error}</Text> : null}
	</Box></Flex>;
	return params.get('archive') === 'true' ? <ChatArchivePage /> : <GenericThingPage key={dataPlane ?? 'unknown'} />;
}

function GenericThingPage() {
	const contentPath = useCharacterContentPath();
	const { id = '' } = useParams();
	const [searchParams] = useSearchParams();
	const linkKey = (searchParams.get('key') || '').trim();
	const navigate = useNavigate();
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const { v1 } = api;
	// Content ownership follows the active workspace, including restored IDs
	// and offline account copies. The projection's author must still match;
	// account/data-plane gates above continue to require real authentication.
	const currentUser = useWorkspaceUser();
	const dataPlane = useDataPlane();
	const identity = React.useSyncExternalStore(rootIdentity.subscribe, rootIdentity.read, rootIdentity.read);
	const lopu = useLopu();
	const lopuRef = React.useRef(lopu);
	lopuRef.current = lopu;
	const loadDiagnostic = v1.admin.migrationDiagnostic;
	const loadThing = v1.things.get;
	const { observeView } = useViewTracking();
	const { mode: interfaceMode } = useNavVariant();
	const electron = useElectronDesktop();
	const diagnosticRoute = DIAGNOSTIC_ID_PATTERN.test(id);
	const requestKey = `${dataPlane ?? 'unknown'}\u0000${id}\u0000${currentUser?.id || 'anonymous'}\u0000${currentUser?.isAdmin ? 'admin' : 'user'}\u0000${linkKey}`;
	const referrer = REFERRERS[parseThingsReferrer(searchParams.get('from'))];
	const back = {...referrer,to:contentPath(referrer.to)};

	// Optimistic-render house rule: the last-known projection of this thing
	// paints on the very first render (per viewer, per id — never another
	// account's read), the fetch reconciles behind it. Diagnostics are never
	// cached: they are admin-only and short-lived.
	// A bearer-key response must never become the optimistic no-key paint on a
	// later visit. Metadata references also recheck the source ACL on every visit.
	const cacheKey = linkKey || isThingMetadataReference(id) ? null : scopedThingCacheKey(currentUser?.id ?? null, dataPlane, id);
	const seedState = React.useCallback(
		(key: string): ThingLoadState => {
			if (diagnosticRoute) return { key, loading: true, data: null, error: null };
			if (!cacheKey) return { key, loading: true, data: null, error: null };
			const cached = readStampedCache<ThingViewData>(cacheKey);
			const data = cached?.kind === 'thing' && (cached.thing?.id === id || ((cached.thing as any)?.localOnly === true && (cached.thing as any)?.accountFileId === id)) ? cached : null;
			return { key, loading: true, data, error: null };
		},
		[cacheKey, diagnosticRoute, id]
	);
	const [loadState, setLoadState] = React.useState<ThingLoadState>(() => seedState(requestKey));
	const [historyRefresh, setHistoryRefresh] = React.useState(0);
	const refreshThing = React.useCallback(() => setHistoryRefresh(value => value + 1), []);
	useWorkspaceRefresh(refreshThing, !diagnosticRoute && !linkKey);
	React.useEffect(() => {
		const applied = (event: Event) => {
			if ((event as CustomEvent).detail?.thingId === id) setHistoryRefresh(value => value + 1);
		};
		window.addEventListener('thingtime:timeline-applied', applied);
		return () => window.removeEventListener('thingtime:timeline-applied', applied);
	}, [id]);
	// Both representations are useful on a permalink: the preview is the
	// human-facing surface, while the full JSON remains available for people
	// inspecting a Thing's exact shape. They are independent so either one (or
	// both) can stay visible without another route or mode switch.
	const [showPreview, setShowPreview] = React.useState(true);
	const [showData, setShowData] = React.useState(false);

	// Hide prior-account data synchronously during the render that observes an
	// identity change; the effect below then aborts the old request and refetches.
	const visibleState: ThingLoadState = loadState.key === requestKey ? loadState : seedState(requestKey);

	React.useLayoutEffect(() => {
		setShowData(false);
		window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
	}, [requestKey]);

	React.useEffect(() => {
		const controller = new AbortController();
		// Restore/merge refetches in place. Keep the last projection visible,
		// including large Things that intentionally exceed the local cache cap.
		setLoadState(current => current.key === requestKey && current.data
			? { ...current, loading: true, error: null } : seedState(requestKey));

		if (diagnosticRoute && !currentUser?.isAdmin) {
			setLoadState({
				key: requestKey,
				loading: false,
				data: null,
				error: 'This private diagnostic is available only to the admin account that created it.'
			});
			return () => controller.abort();
		}

		const startedAt = Date.now();
		const request = diagnosticRoute
			? loadDiagnostic({ id }, { signal: controller.signal }).then((response: any) => ({
					kind: 'diagnostic' as const,
					diagnostic: diagnosticFromResponse(response)
			  }))
			: loadThing({ id, ...(linkKey ? { key: linkKey } : {}) }, { signal: controller.signal }).then((response: any) => ({
					kind: 'thing' as const,
					thing: thingFromResponse(response),
					post: response?.post ? mergeReactionOverlay(startedAt, response.post as PublicPost) : null,
					discussion: response?.discussion ? mergeReactionOverlay(startedAt, response.discussion as PublicPost) : null,
					parent: response?.parent ? mergeReactionOverlay(startedAt, response.parent as PublicPost) : null
			  }));

		request
			.then((next) => {
				if (controller.signal.aborted) return;
				setLoadState({ key: requestKey, loading: false, data: next, error: null });
				if (next.kind === 'thing') {
					try {
						if (cacheKey && JSON.stringify(next).length <= MAX_CACHED_THING_CHARS) {
							pruneCacheNamespace(THING_CACHE_PREFIX, cacheKey, MAX_CACHED_THINGS);
							writeStampedCache(cacheKey, next);
						}
					} catch {
						// unserialisable — the live fetch still painted
					}
				}
			})
			.catch((cause) => {
				if (controller.signal.aborted || (cause instanceof Error && cause.name === 'AbortError')) return;
				if (cacheKey && !canKeepThingAfterReadFailure(cause)) clearLocalCache(cacheKey);
				setLoadState(current => ({
					key: requestKey,
					loading: false,
					data: !diagnosticRoute && current.key === requestKey && current.data?.kind === 'thing' && canKeepThingAfterReadFailure(cause) ? current.data : null,
					error: apiErrorMessage(cause, 'This Thing is missing, private, or no longer available.')
				}));
			});

		return () => controller.abort();
	}, [cacheKey, currentUser?.isAdmin, diagnosticRoute, historyRefresh, id, linkKey, loadDiagnostic, loadThing, requestKey, seedState]);

	const diagnostic = visibleState.data?.kind === 'diagnostic' ? visibleState.data.diagnostic : null;
	const thing = visibleState.data?.kind === 'thing' ? visibleState.data.thing : null;
	const kinds = kindsOf(thing);
	const isMetadataThing = kinds.includes(THING_METADATA_KIND);
	const sourceLinkParams = new URLSearchParams();
	if (linkKey) sourceLinkParams.set('key', linkKey);
	if (dataPlane) sourceLinkParams.set('dataPlane', dataPlane);
	if (searchParams.get('archiveSource') === 'true') sourceLinkParams.set('archive', 'true');
	const metadataSourceHref = isMetadataThing && typeof thing?.targetId === 'string'
		? `/thing/${encodeURIComponent(thing.targetId)}${sourceLinkParams.size ? `?${sourceLinkParams}` : ''}`
		: '';
	const isComponent = kinds.includes('component');
	const isWebpage = kinds.includes('webpage');
	const isAction = kinds.includes('action');
	const isSchema = kinds.includes('schema');
	const isData = kinds.includes('data');
	const attachment = attachmentFromThing(thing);
	const fileMedia = thing ? fileMediaReference(thing as MediaThing) : null;
	// The API's attachment post projection exists for the interaction-focused
	// `/media/:id` route. It is the attachment coerced into a post-shaped
	// projection, not the attachment's parent post, so it must never become a
	// blank "Post view" on this generic Thing permalink.
	const post = visibleState.data?.kind === 'thing' && !attachment ? visibleState.data.post : null;
	// Generic Things omit the post's display embed. Only use the companion
	// projection when both the Thing and its subspace match; cached or missing
	// context must never turn a resolved public ACL into a public-access claim.
	const audienceDisplay = thing ? thingAudienceDisplay({
		id: thing.id, acl: thing.acl, audience: thing.audience,
		...(typeof thing.crystal?.subspaceId === 'string' && thing.crystal.subspaceId ?
			post?.id === thing.id && post.subspace?.id === thing.crystal.subspaceId
				? { subspace: post.subspace }
				: { subspaceContextMissing: true as const } : {})
	}, 'thing') : null;
	const references = attachment && visibleState.data?.kind === 'thing' ? directAttachmentReferences(visibleState.data.parent) : [];
	const { error, loading } = visibleState;
	const isThingOwner = !!thing && !!currentUser?.id && thing.author?.id === currentUser.id;
	const authorName: string | null = typeof thing?.author?.username === 'string' ? thing.author.username : null;

	// ---------------------------------------------------------------- trust

	const [kit, setKit] = React.useState<LiveKit | null>(null);
	const isPlatform = !!thing && RESERVED_ID.test(thing.id);
	const needsKit = !!thing && !isThingOwner && isPlatform && (isComponent || isWebpage);
	// fail closed while the catalog loads — inert, but not yet labelled as
	// someone else's: the label would be wrong for the seeded thing it usually is
	const trustPending = needsKit && !kit;
	React.useEffect(() => {
		if (!needsKit || kit) return;
		let cancelled = false;
		loadLiveKit()
			.then((loaded) => {
				if (!cancelled) setKit(loaded);
			})
			.catch(() => {
				// the catalog failed to load — the thing simply stays inert
			});
		return () => {
			cancelled = true;
		};
	}, [needsKit, kit]);

	// the page's suite, when it is a suite part: pages carry it in the
	// crystal, every other part encodes it in its id
	const suiteKey = React.useMemo<string | null>(() => {
		if (!thing || !kit) return null;
		if (isWebpage) return kit.install.suiteKeyOfPage(thing.crystal as { suiteKey?: unknown; pageKey?: unknown } | null);
		if (!RESERVED_ID.test(thing.id)) return null;
		return kit.install.suiteKeyFromActionKey(thing.id.replace(RESERVED_ID, ''), kit.suites);
	}, [thing, kit, isWebpage]);
	const suiteResolves = !!suiteKey && !!kit && kit.suites.some((suite) => suite.key === suiteKey);

	// the inline page render (webpage kind) — the same resolve /p/ uses, so
	// the viewer's own twin of a keyed page wins over the seeded copy
	const webpageTarget = React.useMemo(() => (isWebpage && thing ? { kind: 'id' as const, id: thing.id } : null), [isWebpage, thing]);
	const webpage = useWebpageDraft(webpageTarget);
	const page = webpage.resolved?.page || null;

	const seeded =
		!!thing &&
		!isThingOwner &&
		!thing.author?.id &&
		RESERVED_ID.test(thing.id) &&
		(isWebpage ? suiteResolves && webpage.resolved?.source !== 'user' : !SUITE_PART_ID.test(thing.id) || suiteResolves);
	const shared = !isThingOwner && (isComponent || isWebpage) && (!seeded || !currentUser?.id);
	const executionHeld = useContentExecutionHeld(thing?.executionHeld === true || page?.executionHeld === true);
	const interactive = !executionHeld && (isThingOwner || seeded || shared);

	// The catalog-side confirm: a seeded thing's controls name what will run
	// before anything executes. The viewer's own thing skips it — except for
	// a URL-supplied source (below), which is nobody's authored markup.
	const { confirm, dialog } = useActionRunConfirm({ enabled: true });
	const confirmRef = React.useRef(confirm);
	confirmRef.current = confirm;

	// ?source=<actionKey>: bind the component to a data source for this view.
	// It runs AS THE VIEWER on load, so it is gated behind the same confirm as
	// a control — a pasted link must never run a program by surprise — and
	// only on a surface that is live for this viewer at all.
	const sourceParam = searchParams.get('source');
	const requestedSource = React.useMemo<ThingSourceBinding | null>(
		() => (sourceParam && isSourceActionKey(sourceParam) ? { action: sourceParam, refresh: 'load' } : null),
		[sourceParam]
	);
	const [approvedSource, setApprovedSource] = React.useState<ThingSourceBinding | null>(null);
	const requestedAction = requestedSource?.action || null;
	React.useEffect(() => {
		if (!requestedAction || !isComponent || !interactive || !thing) {
			setApprovedSource(null);
			return;
		}
		let cancelled = false;
		// Drop the PREVIOUS approval before asking about this one. Without this
		// the old binding keeps running while the dialog for the new one is on
		// screen: navigating /thing/A?source=x → /thing/B?source=y repaints B
		// instantly from the tt-thing- cache, so `thing` is already non-null and
		// this effect skips the clearing branch above — and `x` would run against
		// B, a surface the viewer never approved it for. Same order as the
		// sibling /components/:key binding (ComponentDetailPage).
		setApprovedSource(null);
		Promise.resolve(confirmRef.current({ action: requestedAction, inputs: {} })).then((approved) => {
			if (!cancelled) setApprovedSource(approved ? { action: requestedAction, refresh: 'load' } : null);
		});
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- re-ask only when the source, the thing or its trust changes
	}, [requestedAction, isComponent, interactive, thing?.id]);

	// ---------------------------------------------------------------- install

	// The post-install hand-off is deferred so the "installed ✨" toast is
	// readable before the page moves. Held in a ref so unmount — and a second
	// install — cancels the pending hand-off (p.tsx).
	const handoffRef = React.useRef<number | null>(null);
	const scheduleHandoff = React.useCallback((run: () => void, delayMs: number) => {
		if (handoffRef.current !== null) window.clearTimeout(handoffRef.current);
		handoffRef.current = window.setTimeout(() => {
			handoffRef.current = null;
			run();
		}, delayMs);
	}, []);
	React.useEffect(
		() => () => {
			if (handoffRef.current !== null) {
				window.clearTimeout(handoffRef.current);
				handoffRef.current = null;
			}
		},
		[]
	);

	// App and demo suites share the same atomic local installation and
	// receipt-dependent account reconciliation as the gallery and /p/.
	const installForViewer = React.useCallback(
		async (key: string): Promise<{ href: string | null } | null> => {
			if (!kit) return null;
			const suite = kit.suites.find((entry) => entry.key === key) || null;
			if (!suite) return null;
			if (!currentUser?.id) {
				lopuRef.current({ title: 'Sign in to install this 🗝️', description: 'Installing it makes the programs — and the data — yours.', status: 'info' });
				navigate('/login');
				return null;
			}
			lopuRef.current({ title: `Installing ${suite.emoji} ${suite.title}…`, description: 'Your own schemas, controls, actions, and pages.', status: 'info', duration: 4000 });
			const installed = await kit.install.installSuiteForWorkspace(suite.key);
			const href = `/p/${encodeURIComponent(installed.entryPageKey)}`;
			lopuRef.current({
				title: `${suite.emoji} ${suite.title} installed ✨`,
				description: `${installed.created} things created · ${installed.updated} refreshed — its controls run as you now.`,
				status: 'success',
				duration: 6000,
				link: { label: 'Open my page', href }
			});
			return { href };
		},
		[currentUser?.id, kit, navigate]
	);

	// a seeded control the viewer has no program for: install the suite, let
	// the same click run again. A seeded PAGE then hands off to the viewer's
	// own twin (p.tsx); a component page stays put — the viewer now owns the
	// programs its controls name, so this very page keeps working.
	const onUnowned = React.useCallback(
		async (action: string): Promise<boolean> => {
			if (!kit) return false;
			const key = kit.install.suiteKeyFromActionKey(action, kit.suites) || suiteKey;
			if (!key) return false;
			try {
				const outcome = await installForViewer(key);
				if (!outcome) return false;
				if (outcome.href && isWebpage) {
					const target = outcome.href;
					scheduleHandoff(() => navigate(target), 1200);
				}
				return true;
			} catch (err: any) {
				lopuRef.current({ title: err?.error || 'Couldn’t install — try again 🌈', status: 'error' });
				return false;
			}
		},
		[installForViewer, isWebpage, kit, navigate, scheduleHandoff, suiteKey]
	);

	// the `$install` pseudo-action a seeded page's own button names
	const onInstall = React.useCallback(async (): Promise<boolean> => {
		if (!suiteKey) return false;
		try {
			const outcome = await installForViewer(suiteKey);
			if (!outcome) return false;
			if (outcome.href && isWebpage) navigate(outcome.href);
			return true;
		} catch (err: any) {
			lopuRef.current({ title: err?.error || 'Couldn’t install — try again 🌈', status: 'error' });
			return false;
		}
	}, [installForViewer, isWebpage, navigate, suiteKey]);

	// ---------------------------------------------------------------- data kind

	// a data thing's schema render template: the /things Previews cache paints
	// it instantly, the schema fetch reconciles (null = fetched, has none)
	const schemaId = thing && isData ? schemaIdOf({ thingtime: kinds, crystal: thing.crystal || {} }) : null;
	const schemaWorkspace = useWorkspaceScope();
	const schemaView = useLocalApiView();
	const schemaContext = schemaId && thing && !identity.pending ? JSON.stringify([window.location.origin, requestKey, schemaId, identity.generation, schemaWorkspace, schemaView.localPlane]) : null;
	const [schemaRender, setSchemaRender] = React.useState<{ context: string; generation: number; template: Record<string, unknown> | null; owned: boolean; verified: boolean; executionHeld: boolean; error?: string } | null>(null);
	React.useEffect(() => {
		if (!schemaId || !schemaContext || !thing?.id) return;
		const controller = new AbortController();
		// The list cache carries no origin/plane/root authorization provenance.
		// Only a live template verified in this exact scope may survive refresh.
		// Keep this scope's live template and its hold while the new read is
		// pending. Reseeding from the list cache would replace drafts/controls.
		setSchemaRender(current => current?.context === schemaContext
			? { ...current, generation: historyRefresh, verified: false }
			: { context: schemaContext, generation: historyRefresh, template: null, owned: false, verified: false, executionHeld: false });
		let cancelled = false;
		void readThingSchema(apiRef.current.v1.things.get, { schemaId, rootId: thing.id, owned: isThingOwner, linkKey }, controller.signal)
			.then((response: any) => {
				if (!cancelled) setSchemaRender({ context: schemaContext, generation: historyRefresh, template: schemaRenderOf(response?.thing), verified: true, executionHeld: response?.thing?.executionHeld === true, owned: !!currentUser?.id && response?.thing?.author?.id === currentUser.id });
			})
			.catch((failure) => {
				if (!cancelled) setSchemaRender((current) => current?.context === schemaContext && canKeepThingAfterReadFailure(failure) ? { ...current, generation: historyRefresh, verified: false, error: apiErrorMessage(failure, 'Could not load this schema preview.') } : { context: schemaContext, generation: historyRefresh, template: null, owned: false, verified: false, executionHeld: false, error: apiErrorMessage(failure, 'Could not load this schema preview.') });
			});
		return () => { cancelled = true; controller.abort(); };
	}, [schemaId, schemaContext, thing?.id, currentUser?.id, linkKey, isThingOwner, historyRefresh]);
	const dataTemplate = schemaContext && schemaRender?.context === schemaContext ? schemaRender.template : null;
	// Invalidate synchronously on refresh, before the effect/old request can
	// run. A late response from a prior generation can never arm callbacks.
	const schemaVerified = schemaRender?.context === schemaContext && schemaRender?.generation === historyRefresh && schemaRender?.verified === true;
	const previewHeld = executionHeld || (schemaRender?.context === schemaContext && schemaRender?.executionHeld === true);

	// ---------------------------------------------------------------- view

	const genericDetail = thing
		? JSON.stringify(
				{
					id: thing.id,
					thingtime: thing.thingtime,
					visibility: thing.visibility,
					acl: thing.acl,
					targetId: thing.targetId,
					crystal: thing.crystal,
					extended: thing.extended,
					tags: thing.tags,
					createdAt: thing.createdAt,
					updatedAt: thing.updatedAt
				},
				null,
				2
		  )
		: '';
	const detail = diagnostic?.detail || genericDetail;
	const sections = thingDetailSections({ hasThing: !!thing, showPreview: showPreview && !isMetadataThing, showData });
	const primaryKind = kinds[0] || 'thing';
	const displayName = thing ? thingDisplayName({ thingtime: kinds, crystal: thing.crystal || {} }) : '';
	const ownPage = thing ? contentPath(thingLink({ id: thing.id, thingtime: kinds })) : null;
	const actionCrystal = isAction ? ((thing?.crystal || {}) as ActionCrystal) : null;
	const actionEffects = actionCrystal ? actionEffectsOf(actionCrystal) : null;
	const actionLimits = actionCrystal ? actionLimitsOf(actionCrystal) : null;
	const actionInputs = actionCrystal ? runInputDescriptorsOf(actionCrystal) : [];
	const schemaFields: Record<string, unknown>[] = isSchema && Array.isArray(thing?.crystal?.fields) ? thing!.crystal.fields.filter((field: unknown) => field && typeof field === 'object') : [];

	const copyDetail = async () => {
		try {
			await navigator.clipboard.writeText(detail);
			lopu({ title: diagnostic ? 'Error copied' : 'Thing copied', status: 'success' });
		} catch {
			lopu({ title: 'Could not copy this Thing', description: 'Select the text and copy it manually.', status: 'error' });
		}
	};

	const handlePostChanged = React.useCallback(
		(postId: string, change: PostChange) => {
			setLoadState((current) => {
				if (current.key !== requestKey || current.data?.kind !== 'thing' || !current.data.post) return current;
				if (current.data.post.id !== postId) return current;
				const next = typeof change === 'function' ? change(current.data.post) : change;
				if (!next) {
					navigate(back.to);
					return current;
				}
				return { ...current, data: { ...current.data, post: next } };
			});
		},
		[back.to, navigate, requestKey]
	);

	const previewBody = thing ? (
		isComponent ? (
			<>
				<ComponentLive
					thing={thing}
					source={approvedSource}
					interactive={interactive}
					confirm={isThingOwner ? undefined : confirm}
					onUnowned={seeded ? onUnowned : undefined}
				/>
				{!interactive && !executionHeld && !trustPending ? <InertLabel kind="component" author={authorName} platform={isPlatform} /> : null}
			</>
		) : isWebpage ? (
			<Stack spacing={3} minW={0}>
				<Flex align="center" gap={2} wrap="wrap">
					<Button as={Link} to={ownPage || '/'} size="sm" rightIcon={<ExternalLink size={13} />} data-testid="thing-open-page">
						Open {ownPage}
					</Button>
					{isThingOwner ? (
						<Button as={Link} to={contentPath(`/builder?page=${encodeURIComponent(thing.id)}`)} size="sm" variant="outline">
							✏️ Edit in builder
						</Button>
					) : null}
				</Flex>
				{page ? (
					<Box data-testid="thing-webpage-live" minW={0}>
						<WebpageBlocksRenderer
							blocks={(page.crystal?.blocks as WebpageBlock[]) || []}
							componentsByRef={webpage.componentsByRef}
							interactive={interactive}
							onTtActionUnowned={seeded ? onUnowned : undefined}
						/>
					</Box>
				) : webpage.loading ? null : (
					<Text color={MUTED} fontSize="sm">
						This page can’t be resolved for you here — open it on its own page.
					</Text>
				)}
				{!interactive && !executionHeld && !trustPending ? <InertLabel kind="page" author={authorName} platform={isPlatform} /> : null}
			</Stack>
		) : isAction && actionCrystal ? (
			<Stack spacing={3} minW={0}>
				<Flex align="center" gap={2} minW={0} wrap="wrap">
					<Text fontSize="17px">⚡</Text>
					<Text color="var(--tt-ink, #16161a)" fontSize="17px" fontWeight="600" overflowWrap="anywhere">
						{typeof actionCrystal.name === 'string' && actionCrystal.name ? actionCrystal.name : 'Action'}
					</Text>
					{typeof actionCrystal.actionKey === 'string' && actionCrystal.actionKey ? (
						<Text color={MUTED} fontFamily={MONO} fontSize="11px" letterSpacing="0.08em" overflowWrap="anywhere">
							{actionCrystal.actionKey}
						</Text>
					) : null}
				</Flex>
				{typeof actionCrystal.description === 'string' && actionCrystal.description ? (
					<Text color="var(--tt-text, #33333c)" fontSize="sm">
						{actionCrystal.description}
					</Text>
				) : null}
				{actionInputs.length ? (
					<Flex gap={1.5} wrap="wrap">
						{actionInputs.map((input, index) => (
							<ActionChip dot={false} key={`${String(input.name)}-${index}`} size="md">
								{String(input.name)}: {String(input.type || 'string')}
								{input.required ? ' *' : ''}
							</ActionChip>
						))}
					</Flex>
				) : null}
				<Flex gap={1.5} wrap="wrap">
					{actionEffects?.creates.map((schema) => (
						<ActionChip key={`c-${schema}`} size="md" tone="create">
							creates {displayRef(schema)}
						</ActionChip>
					))}
					{actionEffects?.reads.map((schema) => (
						<ActionChip key={`r-${schema}`} size="md" tone="read">
							reads {schema === '*' ? 'things' : displayRef(schema)}
						</ActionChip>
					))}
					{actionEffects?.updates ? (
						<ActionChip size="md" tone="write">
							updates things
						</ActionChip>
					) : null}
					{actionEffects?.invokes.map((key) => (
						<ActionChip key={`i-${key}`} size="md" tone="invoke">
							⚡ {key}
						</ActionChip>
					))}
					{actionLimits ? (
						<ActionChip dot={false} size="md">
							{ACTION_LIMIT_LABELS.timeoutMs(actionLimits.timeoutMs)} · {ACTION_LIMIT_LABELS.maxOperations(actionLimits.maxOperations)}
						</ActionChip>
					) : null}
				</Flex>
				<Box>
					<Button as={Link} to={ownPage || '/actions'} size="sm" rightIcon={<ExternalLink size={13} />} data-testid="thing-open-page">
						Run it on {ownPage}
					</Button>
				</Box>
				<Text color={MUTED} fontSize="xs">
					The inspector shows every step, capability and run record, and is the only place a program runs by hand.
				</Text>
			</Stack>
		) : isSchema ? (
			<Stack spacing={3} minW={0}>
				<Flex align="center" gap={2} minW={0} wrap="wrap">
					<Text fontSize="17px">💎</Text>
					<Text color="var(--tt-ink, #16161a)" fontSize="17px" fontWeight="600" overflowWrap="anywhere">
						{displayName}
					</Text>
				</Flex>
				{typeof thing.crystal?.description === 'string' && thing.crystal.description ? (
					<Text color="var(--tt-text, #33333c)" fontSize="sm">
						{thing.crystal.description}
					</Text>
				) : null}
				{schemaFields.length ? (
					<Flex gap={1.5} wrap="wrap" data-testid="thing-schema-fields">
						{schemaFields.map((field, index) => (
							<ActionChip dot={false} key={`${String(field.name)}-${index}`} size="md">
								{String(field.name)} · {String(field.type || 'string')}
								{field.required ? ' *' : ''}
							</ActionChip>
						))}
					</Flex>
				) : (
					<Text color={MUTED} fontSize="xs">
						No crystal fields — this schema’s presence in thingtime is the whole payload.
					</Text>
				)}
				<Box>
					<Button as={Link} to={ownPage || '/schemas'} size="sm" rightIcon={<ExternalLink size={13} />} data-testid="thing-open-page">
						Open {ownPage}
					</Button>
				</Box>
			</Stack>
		) : embeddedApp(thing) && !previewHeld ? (
			<PostInteractiveThing thing={thing as ThingsThing} />
		) : isData && dataTemplate ? (
			<Box data-testid="thing-data-template" minW={0}>
				<SchemaTemplateLive interactive={schemaVerified && !previewHeld} template={dataTemplate} crystal={(thing.crystal || {}) as Record<string, unknown>} id={thing.id} />
			</Box>
		) : (
			<ThingView subjectId={thing.id} thing={thing.crystal} />
		)
	) : null;

	// Each native part once, drawn by the native layout below or, in Builder
	// Thingtime, by the Builder Thing page (Shell/ShellPageHost.tsx) in its slots.
	const forkPart = thing && !isMetadataThing && !isThingOwner && canForkThing(thing) ? <ForkSharedThingButton id={thing.id} linkKey={linkKey} webpage={isWebpage} /> : null;
	const transferPart = thing && !isMetadataThing ? <ThingTransferControls id={thing.id} linkKey={linkKey} /> : null;
	const menuPart = thing && !isMetadataThing && !diagnosticRoute ? <PersistedThingMenu id={thing.id} initialThing={{ id: thing.id, thingtime: kinds,
		author: thing.author, acl: thing.acl, crystal: thing.crystal, tags: thing.tags, targetId: thing.targetId, linkKey: thing.linkKey }} openHref={ownPage || undefined} onChanged={refreshThing}
		onRenamed={title => setLoadState(current => {
			if (current.key !== requestKey || current.data?.kind !== 'thing' || current.data.thing.id !== id) return current;
			const previous = current.data.thing;
			return { ...current, data: { ...current.data, thing: { ...previous,
				crystal: { ...previous.crystal, ...thingRenameCrystal({ thingtime: kindsOf(previous), crystal: previous.crystal || {} }, title) } } } };
		})} /> : null;
	const metadataPart = thing && isMetadataThing ? (
		<ThingRenderComponent thing={{ ...thing.crystal, sourceHref: metadataSourceHref }} />
	) : thing ? (
		<ThingMetadataPanel id={thing.id} revision={String(thing.updatedAt || '')} sourceVerified={!loading && !error} sourceLoading={loading} linkKey={linkKey}
			storageHref={thingStorageHref(thing.id, { dataPlane, key: linkKey, fromThings: searchParams.get('from') === 'things' })} />
	) : diagnostic ? (
		<ThingMetadataPanel id={diagnostic.id} sourceVerified={false} unavailable="This diagnostic is a protected report. Thing data and file data sizes are unavailable." />
	) : null;
	const storagePart = thing && !isMetadataThing ? <ThingStoragePanel id={thing.id} ownerId={thing.author?.id}
		kind={kinds.includes('file') ? 'file' : primaryKind} revision={String(thing.updatedAt || '')}
		sourceVerified={!loading && !error} sourceLoading={loading} /> : null;
	const pathsPart = thing && !isMetadataThing ? <ThingParentPaths thing={thing as any} /> : null;
	const fileLocationPart = sections.preview && thing && (attachment || thing.thingtime?.includes('file')) ? <ThingFileLocation key={thing.id} thing={thing as any} /> : null;
	const attachmentPart = sections.preview && attachment ? <ThingAttachmentDetail attachment={attachment} references={references} /> : null;
	const filePreviewPart = sections.preview && fileMedia && thing ? <ThingFilePreview thing={thing as MediaThing} /> : null;
	const postPart = sections.preview && post ? (
		<Box ref={(element: HTMLDivElement | null) => observeView(element, post.id)}>
			<PostCard post={post} onChanged={handlePostChanged} defaultCommentsOpen />
		</Box>
	) : null;
	const livePreview = interactive && (isComponent || isWebpage);
	const previewHeading = livePreview ? 'Live preview' : 'Rendered preview';
	const previewNote = seeded && (isComponent || isWebpage) ? `Controls run as you — each one asks first${suiteKey ? ', and installs the suite if you don’t own its program yet' : ''}.` : '';
	// The page runtime is what makes a live surface live: sources load and
	// refetch after every run, `$refresh`/`$install` work. Its source is the
	// viewer's ownership; its installer exists only for a seeded suite thing.
	const previewSection = (head: React.ReactNode) => sections.preview && thing && !post && !attachment && !fileMedia ? (
		<WebpageRuntimeProvider
			enabled={!previewHeld}
			key={`${thing.id}:${currentUser?.id || ''}:${linkKey}`}
			pageId={thing.id}
			shared={shared || (isData && !(isThingOwner && schemaRender?.context === schemaContext && schemaRender.owned))}
			linkKey={linkKey}
			pageKey={isWebpage && typeof thing.crystal?.pageKey === 'string' ? thing.crystal.pageKey : null}
			suiteKey={suiteKey ?? null}
			source={isThingOwner ? 'user' : 'system'}
			onInstall={!previewHeld && seeded && suiteKey ? onInstall : undefined}
		>
			<Box width="100%" minW={0} data-live={interactive ? 'true' : 'false'} data-preview-fullwidth={isWebpage ? 'true' : undefined}>
				{head}
				<ContentExecutionBoundary held={previewHeld}><Box minW={0} width="100%">{previewBody}</Box></ContentExecutionBoundary>
			</Box>
		</WebpageRuntimeProvider>
	) : null;
	const scheduledPart = thing && isThingOwner && ['scheduled-task', 'reminder'].includes(thing.crystal?.type) ? <ScheduledTaskPanel key={`${currentUser?.id}:${thing.id}`} thingId={thing.id} /> : null;
	const commentsPart = thing && !isMetadataThing && (!post || !sections.preview) ? dataPlane?.startsWith('custom-')
		? <Text color={MUTED} fontSize="sm">Comments are available in your home database.</Text>
		: <ThingComments collectionControls thingId={thing.id} linkKey={linkKey} initialPost={visibleState.data?.kind === 'thing' ? visibleState.data.discussion || visibleState.data.post : null} /> : null;
	const viewsDescription = isMetadataThing ? 'Inspect the saved metadata fields.' : `Choose the ${livePreview ? 'live' : 'human-friendly'} preview, the raw Thing data, or both.`;
	const openVisible = !!ownPage && !ownPage.startsWith('/thing/');
	const postHref = post ? `/post/${encodeURIComponent(post.id)}` : '';
	const audienceText = thing?.visibility ? `${THING_AUDIENCE_META[audienceOfAcl(thing.audience?.acl || thing.acl)].emoji} ${audienceDescription(thing.audience?.acl || thing.acl, 'thing', !!thing.audience && thing.audience.sourceId !== thing.id)}` : '';

	const nativePage = (
		<Stack spacing={5} width="100%" sx={sections.preview ? { '& > :not([data-preview-fullwidth="true"])': { width: 'calc(100% - 32px)', maxWidth: '920px', marginInline: 'auto' } } : undefined} maxW={sections.preview ? undefined : "920px"} px={sections.preview ? 0 : { base: 4, md: 6 }} pt={{ base: 4, md: 7 }} minW={0}>
			<Flex align="center" justify="space-between" gap={3} wrap="wrap">
				<Box minW={0}>
					<Text color={MUTED} fontFamily="mono" fontSize="10px" fontWeight="700" letterSpacing="0.12em" textTransform="uppercase">
						Thingtime · {diagnosticRoute ? 'Private admin diagnostic' : thing ? primaryKind : 'Thing'}
					</Text>
					<Heading as="h1" mt={1} fontSize={{ base: '2xl', md: '3xl' }} overflowWrap="anywhere">
						{diagnostic ? `Migration error · ${diagnostic.migrationId}` : diagnosticRoute ? 'Migration error' : displayName || 'Thing'}
					</Heading>
					{forkPart}
					{transferPart}
				</Box>
				{menuPart}
				<Button
					as={Link}
					to={diagnosticRoute ? '/migrations' : back.to}
					size="sm"
					variant="outline"
					leftIcon={<ArrowLeft size={15} />}
					borderRadius="var(--tt-radius-sm, 8px)"
					data-testid="thing-back-link"
				>
					{diagnosticRoute ? 'Back to migrations' : back.label}
				</Button>
			</Flex>

			{loading && !diagnostic && !thing ? (
				<Center py={16}>
					<Spinner color={MUTED} />
				</Center>
			) : null}

			{!loading && error ? (
				<Box {...CARD_STYLES} p={{ base: 5, md: 6 }}>
					<Heading as="h2" fontSize="lg">
						{thing ? 'Could not refresh this Thing' : 'This Thing cannot be opened'}
					</Heading>
					<Text mt={2} color={MUTED} fontSize="sm">
						{error}
					</Text>
					<Button mt={3} size="sm" variant="outline" onClick={refreshThing}>Try again</Button>
				</Box>
			) : null}

			{diagnostic || thing ? (
				<>
					<Box {...CARD_STYLES} p={{ base: 5, md: 6 }}>
						<Flex align="flex-start" justify="space-between" gap={4} wrap="wrap">
							<Box minW={0}>
								<Flex gap={2} wrap="wrap" mb={3}>
									{diagnostic ? <Badge colorScheme="purple">admin only</Badge> : null}
									{diagnostic ? <Badge colorScheme="orange">HTTP {diagnostic.status}</Badge> : null}
									{diagnostic ? <Badge>{diagnostic.outcome}</Badge> : null}
									{kinds.map((kind) => (
										<Badge key={kind} variant="subtle">
											{kind}
										</Badge>
									))}
									{thing?.visibility ? <Text fontSize="xs" color={MUTED} maxW="100%" overflowWrap="anywhere">
                      {audienceText}
                    </Text> : null}
									{isThingOwner ? <Badge colorScheme="green">yours</Badge> : seeded ? <Badge colorScheme="purple">seeded by Thingtime</Badge> : null}
								</Flex>
								<Text fontWeight="700" overflowWrap="anywhere">
									{diagnostic?.summary || displayName || thing?.id}
								</Text>
								<Text mt={2} color={MUTED} fontFamily="mono" fontSize="xs" overflowWrap="anywhere">
									{diagnostic?.id || thing?.id}
									{authorName ? ` · by @${authorName}` : ''}
								</Text>
								{diagnostic ? (
									<Stack spacing={1} mt={3} color={MUTED} fontSize="xs">
										<Text>Captured {readableDate(diagnostic.capturedAt)}</Text>
										<Text>Expires {readableDate(diagnostic.expiresAt)}</Text>
										<Text>
											{diagnostic.redactions} sensitive pattern{diagnostic.redactions === 1 ? '' : 's'} redacted
											{diagnostic.truncated ? ' · output truncated to its safety limit' : ''}
										</Text>
									</Stack>
								) : null}
							</Box>
							<Flex gap={2} wrap="wrap">
								{openVisible ? (
									<Button as={Link} to={ownPage!} size="sm" variant="outline" rightIcon={<ExternalLink size={13} />}>
										{isAction ? 'Run on /actions' : 'Open page'}
									</Button>
								) : null}
								<Button size="sm" leftIcon={<Copy size={15} />} onClick={copyDetail} isDisabled={!detail}>
									Copy {diagnostic ? 'error' : 'Thing'}
								</Button>
							</Flex>
						</Flex>
					</Box>

					{metadataPart}

					{storagePart}

					{sections.viewToggles ? (
						<Flex
							{...CARD_STYLES}
							align={{ base: 'flex-start', sm: 'center' }}
							gap={4}
							justify="space-between"
							p={{ base: 4, md: 5 }}
							wrap="wrap"
						>
							<Box>
								<Heading as="h2" fontSize="md">
									Views
								</Heading>
								<Text color={MUTED} fontSize="sm" mt={1}>
									{viewsDescription}
								</Text>
							</Box>
							<Flex align="center" gap={4} role="group" aria-label="Thing page views" wrap="wrap">
								{!isMetadataThing && <Flex align="center" gap={2}>
									<Switch aria-label="Show rendered preview" isChecked={showPreview} onChange={(event) => setShowPreview(event.target.checked)} />
									<Text fontSize="sm">{previewHeading}</Text>
								</Flex>}
								<Flex align="center" gap={2}>
									<Switch aria-label="Show Thing data" isChecked={showData} onChange={(event) => setShowData(event.target.checked)} />
									<Text fontSize="sm">Thing data</Text>
								</Flex>
							</Flex>
						</Flex>
					) : null}

					{pathsPart}
					{fileLocationPart}
					{attachmentPart}

					{filePreviewPart}

					{postPart ? (
						<Stack spacing={3} minW={0}>
							<Flex align="center" justify="space-between" gap={3} wrap="wrap" px={1}>
								<Heading as="h2" fontSize="md">
									Rendered preview
								</Heading>
								<Button
									as={Link}
									to={postHref}
									size="xs"
									variant="ghost"
									rightIcon={<ExternalLink size={13} />}
								>
									Open post page
								</Button>
							</Flex>
							{postPart}
						</Stack>
					) : null}

					{previewSection(
						<Flex align="center" justify="space-between" gap={3} mb={3} wrap="wrap" width={isWebpage ? 'calc(100% - 32px)' : undefined} maxW={isWebpage ? '920px' : undefined} mx={isWebpage ? 'auto' : undefined}>
							<Heading as="h2" fontSize="md">
								{previewHeading}
							</Heading>
							{previewNote ? (
								<Text color={MUTED} fontSize="xs">
									{previewNote}
								</Text>
							) : null}
						</Flex>
					)}

					{/* `thingDetailSectionsCore` owns why a diagnostic ignores the
					    `Thing data` switch: it renders no Views card, so a remembered
					    `false` would hide the redacted error with no control left to
					    bring it back. */}
					{sections.detail ? (
						<Box {...CARD_STYLES} p={{ base: 4, md: 6 }} minW={0}>
							<Flex align="center" justify="space-between" gap={3} mb={3}>
								<Heading as="h2" fontSize="md">
									{diagnostic ? 'Full redacted error' : 'Thing data'}
								</Heading>
							</Flex>
							<Box
								as="pre"
								m={0}
								p={{ base: 3, md: 4 }}
								borderRadius="var(--tt-radius-lg, 14px)"
								bg="var(--tt-surface-alt, #f5f5f7)"
								color="var(--tt-ink, #16161a)"
								fontFamily="mono"
								fontSize={{ base: '11px', md: '12px' }}
								lineHeight="1.65"
								overflowX="auto"
								overflowWrap="anywhere"
								whiteSpace="pre-wrap"
							>
								{detail}
							</Box>
						</Box>
					) : null}

					{scheduledPart}
					{commentsPart}

					{diagnostic?.revealables.length ? (
						<SensitiveThingReveal
							key={requestKey}
							thingId={diagnostic.id}
							identityKey={currentUser?.id || 'anonymous'}
							revealables={diagnostic.revealables}
						/>
					) : null}
				</>
			) : null}
		</Stack>
	);

	// Builder Thingtime: the same parts in the viewer's Thing page layout. The
	// admin diagnostic and the desktop app keep the native layout.
	const builderPage = interfaceMode === 'builder' && !electron && !diagnosticRoute && !diagnostic;
	const pageLayout = builderPage ? (
		// Until its module arrives the native layout shows, so the page is never empty.
		<React.Suspense fallback={nativePage}>
			<ShellPageHost
				page="thing"
				scope={{ thing: {
					kind: thing ? primaryKind : 'Thing',
					title: displayName || 'Thing',
					back: { href: back.to, label: back.label },
					loading: loading && !thing,
					error: { visible: !loading && !!error, heading: thing ? 'Could not refresh this Thing' : 'This Thing cannot be opened', message: error ? String(error) : '' },
					ready: !!thing,
					name: displayName || thing?.id || '',
					id: thing?.id || '',
					author: authorName || '',
					hasAuthor: !!authorName,
					kinds: kinds.map((kind) => ({ id: kind, label: kind })),
					audience: { visible: !!thing?.visibility, text: audienceText },
					owner: isThingOwner,
					seeded: !isThingOwner && !!seeded,
					open: { visible: openVisible, href: ownPage || '', label: isAction ? 'Run on /actions' : 'Open page' },
					views: { visible: sections.viewToggles, description: viewsDescription, preview: { available: !isMetadataThing, on: showPreview, label: previewHeading }, data: { on: showData } },
					wide: sections.preview,
					preview: { heading: previewHeading, note: previewNote, hasNote: !!previewNote, fullWidth: isWebpage },
					post: { href: postHref },
					has: {
						fork: !!forkPart,
						transfer: !!transferPart,
						menu: !!menuPart,
						metadata: !!metadataPart,
						storage: !!storagePart,
						paths: !!pathsPart,
						fileLocation: !!fileLocationPart,
						attachment: !!attachmentPart,
						filePreview: !!filePreviewPart,
						post: !!postPart,
						preview: !!(sections.preview && thing && !post && !attachment && !fileMedia),
						data: sections.detail,
						scheduled: !!scheduledPart,
						comments: !!commentsPart
					}
				} }}
				parts={{
					'thing-fork': forkPart,
					'thing-transfer': transferPart,
					'thing-menu': menuPart,
					'thing-metadata': metadataPart,
					'thing-storage': storagePart,
					'thing-paths': pathsPart,
					'thing-file-location': fileLocationPart,
					'thing-attachment': attachmentPart,
					'thing-file-preview': filePreviewPart,
					'thing-post': postPart,
					'thing-preview': previewSection(null),
					'thing-data': sections.detail ? detail : null,
					'thing-scheduled': scheduledPart,
					'thing-comments': commentsPart
				}}
				handlers={{
					'thing.copy': () => void copyDetail(),
					'thing.retry': () => refreshThing(),
					'thing.view.toggle': ({ input }) => {
						if (input.view === 'preview') setShowPreview(!showPreview);
						else if (input.view === 'data') setShowData(!showData);
					},
					'thing.go': ({ input }) => {
						const target = input.to === 'back' ? back.to : input.to === 'page' ? (openVisible ? ownPage : null) : input.to === 'post' && postPart ? postHref : null;
						if (target) navigate(target);
					}
				}}
			/>
		</React.Suspense>
	) : nativePage;

	return (
		<Flex
			justify="center"
			width="100%"
			minHeight="100vh"
			background="var(--tt-surface, #fafafb)"
			paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))"
			paddingBottom={16}
		>
			<SharedMediaProvider linkKey={thing?.audience?.linkKey || thing?.linkKey || linkKey} sharedRoot={thing && !isMetadataThing && !isThingOwner && canForkThing(thing) ? thing.id : undefined}><Stack spacing={5} width="100%" sx={sections.preview ? { '& > :not([data-preview-fullwidth="true"])': { width: 'calc(100% - 32px)', maxWidth: '920px', marginInline: 'auto' } } : undefined} maxW={sections.preview ? undefined : "920px"} px={sections.preview ? 0 : { base: 4, md: 6 }} pt={{ base: 4, md: 7 }} minW={0}>
				<Flex align="center" justify="space-between" gap={3} wrap="wrap">
					<Box minW={0}>
						<Text color={MUTED} fontFamily="mono" fontSize="10px" fontWeight="700" letterSpacing="0.12em" textTransform="uppercase">
							Thingtime · {diagnosticRoute ? 'Private admin diagnostic' : thing ? primaryKind : 'Thing'}
						</Text>
						<Heading as="h1" mt={1} fontSize={{ base: '2xl', md: '3xl' }} overflowWrap="anywhere">
							{diagnostic ? `Migration error · ${diagnostic.migrationId}` : diagnosticRoute ? 'Migration error' : displayName || 'Thing'}
						</Heading>
						{thing && !isMetadataThing && !isThingOwner && canForkThing(thing) ? <ForkSharedThingButton id={thing.id} linkKey={linkKey} webpage={isWebpage} /> : null}
						{thing && !isMetadataThing && <ThingTransferControls id={thing.id} linkKey={linkKey} />}
					</Box>
					{thing && !isMetadataThing && !diagnosticRoute ? <PersistedThingMenu id={thing.id} initialThing={{ id: thing.id, thingtime: kinds,
						author: thing.author, acl: thing.acl, crystal: thing.crystal, tags: thing.tags, targetId: thing.targetId, linkKey: thing.linkKey }} openHref={ownPage || undefined} onChanged={refreshThing}
						onRenamed={title => setLoadState(current => {
							if (current.key !== requestKey || current.data?.kind !== 'thing' || current.data.thing.id !== id) return current;
							const previous = current.data.thing;
							return { ...current, data: { ...current.data, thing: { ...previous,
								crystal: { ...previous.crystal, ...thingRenameCrystal({ thingtime: kindsOf(previous), crystal: previous.crystal || {} }, title) } } } };
						})} /> : null}
					<Button
						as={Link}
						to={diagnosticRoute ? '/migrations' : back.to}
						size="sm"
						variant="outline"
						leftIcon={<ArrowLeft size={15} />}
						borderRadius="999px"
						data-testid="thing-back-link"
					>
						{diagnosticRoute ? 'Back to migrations' : back.label}
					</Button>
				</Flex>

				{loading && !diagnostic && !thing ? (
					<Center py={16}>
						<Spinner color={MUTED} />
					</Center>
				) : null}

				{!loading && error ? (
					<Box {...CARD_STYLES} p={{ base: 5, md: 6 }}>
						<Heading as="h2" fontSize="lg">
							{thing ? 'Could not refresh this Thing' : 'This Thing cannot be opened'}
						</Heading>
						<Text mt={2} color={MUTED} fontSize="sm">
							{error}
						</Text>
						<Button mt={3} size="sm" variant="outline" onClick={refreshThing}>Try again</Button>
					</Box>
				) : null}

				{diagnostic || thing ? (
					<>
						<Box {...CARD_STYLES} p={{ base: 5, md: 6 }}>
							<Flex align="flex-start" justify="space-between" gap={4} wrap="wrap">
								<Box minW={0}>
									<Flex gap={2} wrap="wrap" mb={3}>
										{diagnostic ? <Badge colorScheme="purple">admin only</Badge> : null}
										{diagnostic ? <Badge colorScheme="orange">HTTP {diagnostic.status}</Badge> : null}
										{diagnostic ? <Badge>{diagnostic.outcome}</Badge> : null}
										{kinds.map((kind) => (
											<Badge key={kind} variant="subtle">
												{kind}
											</Badge>
										))}
										{thing?.visibility && audienceDisplay ? <Text data-testid="thing-audience" fontSize="xs" color={MUTED} maxW="100%" overflowWrap="anywhere">
                      {audienceDisplay.emoji} {audienceDisplay.description}
                    </Text> : null}
										{isThingOwner ? <Badge colorScheme="green">yours</Badge> : seeded ? <Badge colorScheme="purple">seeded by Thingtime</Badge> : null}
									</Flex>
									<Text fontWeight="700" overflowWrap="anywhere">
										{diagnostic?.summary || displayName || thing?.id}
									</Text>
									<Text mt={2} color={MUTED} fontFamily="mono" fontSize="xs" overflowWrap="anywhere">
										{diagnostic?.id || thing?.id}
										{authorName ? ` · by @${authorName}` : ''}
									</Text>
									{diagnostic ? (
										<Stack spacing={1} mt={3} color={MUTED} fontSize="xs">
											<Text>Captured {readableDate(diagnostic.capturedAt)}</Text>
											<Text>Expires {readableDate(diagnostic.expiresAt)}</Text>
											<Text>
												{diagnostic.redactions} sensitive pattern{diagnostic.redactions === 1 ? '' : 's'} redacted
												{diagnostic.truncated ? ' · output truncated to its safety limit' : ''}
											</Text>
										</Stack>
									) : null}
								</Box>
								<Flex gap={2} wrap="wrap">
									{ownPage && !ownPage.startsWith('/thing/') ? (
										<Button as={Link} to={ownPage} size="sm" variant="outline" rightIcon={<ExternalLink size={13} />}>
											{isAction ? 'Run on /actions' : 'Open page'}
										</Button>
									) : null}
									<Button size="sm" leftIcon={<Copy size={15} />} onClick={copyDetail} isDisabled={!detail}>
										Copy {diagnostic ? 'error' : 'Thing'}
									</Button>
								</Flex>
							</Flex>
						</Box>

						{thing && isMetadataThing ? (
							<ThingRenderComponent thing={{ ...thing.crystal, sourceHref: metadataSourceHref }} />
						) : thing ? (
							<ThingMetadataPanel id={thing.id} revision={String(thing.updatedAt || '')} sourceVerified={!loading && !error} sourceLoading={loading} linkKey={linkKey}
								storageHref={thingStorageHref(thing.id, { dataPlane, key: linkKey, fromThings: searchParams.get('from') === 'things' })} />
						) : diagnostic ? (
							<ThingMetadataPanel id={diagnostic.id} sourceVerified={false} unavailable="This diagnostic is a protected report. Thing data and file data sizes are unavailable." />
						) : null}

						{thing && !isMetadataThing ? <ThingStoragePanel id={thing.id} ownerId={thing.author?.id}
							kind={kinds.includes('file') ? 'file' : primaryKind} revision={String(thing.updatedAt || '')}
							sourceVerified={!loading && !error} sourceLoading={loading} /> : null}

						{sections.viewToggles ? (
							<Flex
								{...CARD_STYLES}
								align={{ base: 'flex-start', sm: 'center' }}
								gap={4}
								justify="space-between"
								p={{ base: 4, md: 5 }}
								wrap="wrap"
							>
								<Box>
									<Heading as="h2" fontSize="md">
										Views
									</Heading>
									<Text color={MUTED} fontSize="sm" mt={1}>
										{isMetadataThing ? 'Inspect the saved metadata fields.' : `Choose the ${interactive && (isComponent || isWebpage) ? 'live' : 'human-friendly'} preview, the raw Thing data, or both.`}
									</Text>
								</Box>
								<Flex align="center" gap={4} role="group" aria-label="Thing page views" wrap="wrap">
									{!isMetadataThing && <Flex align="center" gap={2}>
										<Switch aria-label="Show rendered preview" isChecked={showPreview} onChange={(event) => setShowPreview(event.target.checked)} />
										<Text fontSize="sm">{interactive && (isComponent || isWebpage) ? 'Live preview' : 'Rendered preview'}</Text>
									</Flex>}
									<Flex align="center" gap={2}>
										<Switch aria-label="Show Thing data" isChecked={showData} onChange={(event) => setShowData(event.target.checked)} />
										<Text fontSize="sm">Thing data</Text>
									</Flex>
								</Flex>
							</Flex>
						) : null}

						{attachment && (thing as any)?.localRetentionError ? <Text role="status" color="orange.700" fontSize="sm">{(thing as any).localRetentionError}</Text> : null}
						{thing && !isMetadataThing ? <ThingParentPaths thing={thing as any} /> : null}
						{sections.preview && thing && (attachment || thing.thingtime?.includes('file')) ? <ThingFileLocation key={thing.id} thing={thing as any} /> : null}
						{sections.preview && attachment ? <ThingAttachmentDetail key={requestKey} attachment={attachment} references={references} onSaveDetails={canEditLocalFileDetails(thing, currentUser?.id, linkKey) ? async details => { await api.v1.attachments.annotate({ id: attachment.id, ...details }); refreshThing(); } : undefined} /> : null}

						{sections.preview && post ? (
							<Stack spacing={3} minW={0}>
								<Flex align="center" justify="space-between" gap={3} wrap="wrap" px={1}>
									<Heading as="h2" fontSize="md">
										Rendered preview
									</Heading>
									<Button
										as={Link}
										to={contentPath(`/post/${encodeURIComponent(post.id)}`)}
										size="xs"
										variant="ghost"
										rightIcon={<ExternalLink size={13} />}
									>
										Open post page
									</Button>
								</Flex>
								<Box ref={(element: HTMLDivElement | null) => observeView(element, post.id)}>
									<PostCard post={post} onChanged={handlePostChanged} defaultCommentsOpen />
								</Box>
							</Stack>
						) : null}

						{sections.preview && thing && !post && !attachment ? (
							// The page runtime is what makes a live surface live: sources
							// load and refetch after every run, `$refresh`/`$install` work.
							// Its source is the viewer's ownership; its installer exists only
							// for a seeded suite thing.
							<WebpageRuntimeProvider
								enabled={!previewHeld}
								key={`${thing.id}:${currentUser?.id || ''}:${linkKey}`}
								pageId={thing.id}
								shared={shared || (isData && (!isThingOwner || (!!dataTemplate && !(schemaRender?.context === schemaContext && schemaRender.owned))))}
								linkKey={linkKey}
								pageKey={isWebpage && typeof thing.crystal?.pageKey === 'string' ? thing.crystal.pageKey : null}
								suiteKey={suiteKey ?? null}
								source={isThingOwner ? 'user' : 'system'}
								onInstall={!previewHeld && seeded && suiteKey ? onInstall : undefined}
							>
								<Box width="100%" minW={0} data-live={interactive ? 'true' : 'false'} data-preview-fullwidth={isWebpage ? 'true' : undefined}>
									<Flex align="center" justify="space-between" gap={3} mb={3} wrap="wrap" width={isWebpage ? 'calc(100% - 32px)' : undefined} maxW={isWebpage ? '920px' : undefined} mx={isWebpage ? 'auto' : undefined}>
										<Heading as="h2" fontSize="md">
											{interactive && (isComponent || isWebpage) ? 'Live preview' : 'Rendered preview'}
										</Heading>
										{seeded && (isComponent || isWebpage) ? (
											<Text color={MUTED} fontSize="xs">
												Controls run as you — each one asks first{suiteKey ? ', and installs the suite if you don’t own its program yet' : ''}.
											</Text>
										) : null}
									</Flex>
									{isData && schemaContext && schemaRender?.context === schemaContext && schemaRender.error ? (
										<Flex role="alert" align="center" gap={3} wrap="wrap" mb={3}>
											<Text fontSize="sm">Schema preview unavailable: {schemaRender.error}</Text>
											<Button size="xs" onClick={refreshThing}>Retry schema preview</Button>
										</Flex>
									) : null}
									<ContentExecutionBoundary held={previewHeld}><Box minW={0} width="100%">{previewBody}</Box></ContentExecutionBoundary>
								</Box>
							</WebpageRuntimeProvider>
						) : null}

						{/* `thingDetailSectionsCore` owns why a diagnostic ignores the
						    `Thing data` switch: it renders no Views card, so a remembered
						    `false` would hide the redacted error with no control left to
						    bring it back. */}
						{sections.detail ? (
							<Box {...CARD_STYLES} p={{ base: 4, md: 6 }} minW={0}>
								<Flex align="center" justify="space-between" gap={3} mb={3}>
									<Heading as="h2" fontSize="md">
										{diagnostic ? 'Full redacted error' : 'Thing data'}
									</Heading>
								</Flex>
								<Box
									as="pre"
									m={0}
									p={{ base: 3, md: 4 }}
									borderRadius="var(--tt-radius-lg, 14px)"
									bg="var(--tt-surface-alt, #f5f5f7)"
									color="var(--tt-ink, #16161a)"
									fontFamily="mono"
									fontSize={{ base: '11px', md: '12px' }}
									lineHeight="1.65"
									overflowX="auto"
									overflowWrap="anywhere"
									whiteSpace="pre-wrap"
								>
									{detail}
								</Box>
							</Box>
						) : null}

						{/* Owner-only: the collapsed section mounts no Timeline panel (and so no polls) until "Show history" opens it. */}
						{thing && isThingOwner && !diagnosticRoute ? <ThingHistorySection key={`${currentUser?.id}:${thing.id}`} thingId={thing.id} thingtime={kinds} /> : null}
						{thing && isThingOwner && ['scheduled-task', 'reminder'].includes(thing.crystal?.type) ? <ScheduledTaskPanel key={`${currentUser?.id}:${thing.id}`} thingId={thing.id} /> : null}
						{thing && !isMetadataThing && (!post || !sections.preview) ? dataPlane?.startsWith('custom-')
							? <Text color={MUTED} fontSize="sm">Comments are available in your home database.</Text>
							: <ThingComments collectionControls thingId={(thing as any).accountFileId || thing.id} linkKey={linkKey} initialPost={visibleState.data?.kind === 'thing' ? visibleState.data.discussion || visibleState.data.post : null} /> : null}

						{diagnostic?.revealables.length ? (
							<SensitiveThingReveal
								key={requestKey}
								thingId={diagnostic.id}
								identityKey={currentUser?.id || 'anonymous'}
								revealables={diagnostic.revealables}
							/>
						) : null}
					</>
				) : null}
			</Stack>
			{dialog}</SharedMediaProvider>
		</Flex>
	);
}


// Optional public fallback copy; actual content still requires anonymous access.
export const socialPreview = { title: 'A thing on Thingtime', pageTitle: 'Thing' } as const;
