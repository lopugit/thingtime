import React from 'react';
import { thingReferenceOf } from '~/api/utils/things/urlNameRules';
import { useThingAddress } from '../Sharing/useThingAddress';
import { ContentExecutionBoundary, useContentExecutionHeld } from './ContentExecutionHold';
import { Box, Button, Flex, Text } from '@chakra-ui/react';
import { Link, useNavigate, useParams, useSearchParams, useLocation, useRouteLoaderData } from 'react-router';

import { useApi } from '~/hooks/useApi';
import { useLopu } from '~/components/Lopu/useLopu';
import { useCurrentUser } from '~/hooks/useCurrentUser';
// the REGISTRY module (not just the lookups): importing it registers the app
// suites, so a cold load of /p/pokeworld knows the page belongs to an app
import { ALL_SUITES } from '~/schemas/appSuites/index';
import { isSafeCssText } from '../Kinds/safeUrl';
import { APP_PAGE_CHAIN_SX, APP_PAGE_SURFACE_SX, AppPageFrame } from '../Layout/AppPageFrame';
import { PageShell } from '../Layout/PageShell';
import { WebpageBlocksRenderer, type BuilderChrome } from './WebpageBlocksRenderer';
import { ReleasedBuilderCapability } from './ReleasedBuilderCapability';
import { installSuite, installSuiteOnServer, suiteKeyFromActionKey, suiteKeyOfPage } from './installSuite';
import { useWebpageDraft, type UseWebpageDraft } from './useWebpage';
import { DrawnNotice } from '../Actions/drawn';
import { PageAppDataNotice } from './pageAppData';
import { PageDelegationNotice } from './pageDelegation';
import { WebpageRuntimeProvider } from './webpageRuntime';
import { useSharedMediaUrl } from '../Sharing/SharedMedia';
import { mapCssMediaUrls } from '../Sharing/renderMediaCore';
import { getNativeSection, NativeSectionView } from './nativeSections';
import { BuilderViewport, type BuilderViewportSize } from './BuilderViewport';
import { type PageEditSession, type SeamlessMode, isSeamlessMode, showsStructure, usesPageRuntime } from './seamlessMode';
import { useCopyPage } from './useCopyPage';
import { PageActionSurface } from './PageActionSurface';
import { ShellTrustContext } from '../Shell/shellContext';
import { useNavPageActions, useNavThingEditAction } from '../Nav/navPageActions';
import { THING_ACTIONS } from '~/schemas/thingActions';
import { openCopyApp } from './copyApp';
import { builderThingMenuSections } from '../Thingtime/ContextMenu/builderThingMenu';
import { RefreshWebpageActivationSchedule, WebpageActivation, type ActivationSession } from './WebpageActivation';
import { isPrivateActivationPage, parseWebpageActivation } from '~/schemas/webpageActivation';

const SeamlessPageEditor = React.lazy(() => import('./SeamlessPageEditor'));
// Edit draws the page as Edit before its editor has loaded. Without this the
// page would mount again, and run its mount effects again, when it has.
const nothing = () => {};
const editChrome: BuilderChrome = { seamlessMode: 'edit', hoverId: null, selectedId: null, onHover: nothing, onSelect: nothing, onInsert: nothing, onMove: nothing };
const filledEditChrome: BuilderChrome = { ...editChrome, fillScreen: true };

// /p/:id — a published block-based webpage, rendered exactly as the builder
// composed it. ttAction interactivity follows the PreviewModal trust rule:
// live for the page owner viewing their own page, inert for everyone else —
// with one addition: a SYSTEM-seeded page that belongs to a behaviour suite
// (the demo library's suites and the installable APP suites — Pokeworld,
// StarsAlign) is platform-curated, so its controls are live for any
// signed-in viewer. The executor still resolves those clicks owner-only, so
// a control can only run the viewer's own program; when they have none, the
// page installs the suite into their things and re-runs the same click.
//
// `:id` may be a shareId OR a pageKey: the resolver answers with the viewer's
// own twin of a keyed page ahead of the seeded copy, so an installed app's
// links (/p/pokeworld, /p/pokeworld-pokedex) serve everyone the right page.
// The page runtime (WebpageRuntimeProvider) is what makes source-bound
// blocks fetch and refetch after every control run.

// Consume the page runtime's media context inside its provider, including the
// outer page background rather than only media inside individual blocks.
const SharedPageSurface = ({ background, ...props }: React.ComponentProps<typeof Flex>) => {
	const mediaUrl = useSharedMediaUrl();
	return <Flex {...props} background={typeof background === 'string' ? mapCssMediaUrls(background, mediaUrl) : background} />;
};

export default function LiveWebpage({ builderPageId }: { builderPageId?: string } = {}) {
 const [searchParams] = useSearchParams();
 const refresh = React.useRef<() => void>(() => undefined);
 const { reference: id, onOpen } = useThingAddress(builderPageId, () => refresh.current()); const linkKey = (searchParams.get('key') || '').trim();
 const runMode = useLocation().pathname.startsWith('/t/') || ['run', 'visit'].includes(searchParams.get('mode') || '');
 const draft = useWebpageDraft(React.useMemo(() => id ? { kind: 'id' as const, id, ...(linkKey ? { key: linkKey } : {}) } : null, [id, linkKey]), { editable: !runMode });
 refresh.current = draft.refresh;
 const page = draft.resolved?.page;
 React.useEffect(() => onOpen(page, draft.dirty), [onOpen, page, draft.dirty]);
 return <LiveWebpageView builderPageId={builderPageId} draft={draft} />;
}

const renderNativeSection = (key: string) => (getNativeSection(key) ? <NativeSectionView sectionKey={key} /> : null);

export function LiveWebpageView({ builderPageId, draft }: { builderPageId?: string; draft: UseWebpageDraft }) {
	const params = useParams();
	const id = builderPageId || thingReferenceOf(params);
	const [searchParams, setSearchParams] = useSearchParams();
	const requestedMode = searchParams.get('mode') || (builderPageId ? 'edit' : null);
	const pathname = useLocation().pathname;
	const standalone = pathname.startsWith('/t/');
	const rootData = useRouteLoaderData('root') as { titlePrefix?: string } | undefined;
	const runMode = !draft.branch && (standalone || requestedMode === 'run' || requestedMode === 'visit');
	const linkKey = (searchParams.get('key') || '').trim();
	const user = useCurrentUser();
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const lopu = useLopu();
	const navigate = useNavigate();

	const [viewport, setViewport] = React.useState<BuilderViewportSize>(() =>
		requestedMode === 'container' ? { width: 960, height: 0, presentation: 'container' } : null
	);
	const surface = React.useRef<HTMLDivElement>(null);
	const [surfaceDocument, setSurfaceDocument] = React.useState<Document | null>(null);
	const setSurface = React.useCallback((node: HTMLDivElement | null) => {
		surface.current = node;
		setSurfaceDocument(node?.ownerDocument || null);
	}, []);
	const [editorChrome, setEditorChrome] = React.useState<BuilderChrome | null>(null);
	const page = draft.resolved?.page || null;
	const executionHeld = useContentExecutionHeld(page?.executionHeld);
	const isOwner = !!user?.id && page?.author?.id === user.id;
	// The Builder's tick box previews in View mode before the page is saved.
	const [fillScreenDraft, setFillScreenDraft] = React.useState<{ pageId?: string; value: boolean } | null>(null);
	const fillScreen = !draft.branch && fillScreenDraft && fillScreenDraft.pageId === page?.id ? fillScreenDraft.value : page?.crystal?.viewport === 'app';
	const changeFillScreen = (value: boolean) =>
		draft.branch ? draft.branch.updateMetadata({ viewport: value ? 'app' : null }) : setFillScreenDraft({ pageId: page?.id, value });
	// A save, here or elsewhere, that changes the stored choice replaces the draft.
	React.useEffect(() => setFillScreenDraft(null), [page?.crystal?.viewport]);
	// The navigation logo's page menu offers this page's Edit: its Builder, as
	// any saved webpage's own menu offers it (owner only, thingBuilderHref).
	useNavThingEditAction(
		page?.id && !builderPageId && !standalone
			? { sections: builderThingMenuSections({ id: page.id, thingtime: ['webpage'], author: page.author?.id ? { id: page.author.id } : null }, user?.id) }
			: null
	);
	const copy = useCopyPage({ id: page?.id, linkKey, name: page?.crystal?.name });
	const editorMode =
		!!builderPageId && (isOwner || !!user?.id) && !runMode
			? isSeamlessMode(requestedMode)
				? requestedMode
				: requestedMode === 'container'
				? 'builder'
				: 'view'
			: null;
	// Edit and View draw the live page; Layout and Builder draw its parts.
	const livePage = !editorMode || !showsStructure(editorMode);
	const activationSession = React.useRef<ActivationSession['current']>(null);
	const editSession = React.useMemo<PageEditSession | null>(() => (editorMode === 'edit' ? { interacting: { current: false } } : null), [editorMode]);
	// An app page keeps the ordinary scrolling canvas in Layout and Builder,
	// which draw its parts, and in the padded container preview. A device-size
	// preview fills its own frame; only the page itself resizes the page frame.
	const appPage = fillScreen && livePage && !(editorMode && viewport?.presentation === 'container');
	const appFrame = appPage && !(editorMode && viewport);
	const changeMode = (mode: SeamlessMode) => {
		setSearchParams(
			(previous) => {
				const next = new URLSearchParams(previous);
				next.set('mode', mode);
				return next;
			},
			{ replace: true, preventScrollReset: true }
		);
	};
	// system docs project no author; the seeded suite pages are exactly the
	// reserved-prefix ids (user creates refuse webpage-), so the id is the test
	const suiteKey = suiteKeyOfPage(page?.crystal as { suiteKey?: unknown; pageKey?: unknown } | null);
	const isSeeded =
		typeof page?.id === 'string' &&
		page.id.startsWith('webpage-') &&
		!!suiteKey &&
		!!ALL_SUITES.some((suite) => suite.key === suiteKey) &&
		draft.resolved?.source !== 'user';
	// Anyone who can read the page may ask for its whole app. A built-in page is installed instead.
	useNavPageActions(
		page?.id && !builderPageId && !standalone && !isSeeded ? { id: 'page-copy', actions: [THING_ACTIONS['copy-app']] } : null,
		() => openCopyApp({ id: page?.id || '', key: linkKey })
	);
	// /p/ renders ANOTHER user's page, so previewBg is untrusted here. The write
	// gate only bounds it (length, no <>, no javascript:); isSafeCssText is the
	// shared render-time screen the component previews already apply to this
	// same field, and the only thing blocking @import / expression().
	const previewBg =
		typeof page?.crystal?.previewBg === 'string' && isSafeCssText(page.crystal.previewBg) ? page.crystal.previewBg : 'var(--tt-surface, #fafafb)';

	React.useEffect(() => {
		if (typeof document !== 'undefined' && page?.crystal?.name) {
			document.title = `${rootData?.titlePrefix ? rootData.titlePrefix + ' ' : ''}${page.crystal.name} · Thingtime`;
		}
	}, [page?.crystal?.name, rootData?.titlePrefix]);

	// The post-install hand-off is deferred so the "installed ✨" toast is
	// readable before the page moves. That timer OUTLIVES this component if the
	// viewer navigates away inside the delay, and it would then yank them off
	// whatever they opened next (or reload it). Held in a ref so unmount — and
	// a second install — cancels the pending hand-off.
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

	// Install the page's suite for the viewer. App suites go through the
	// one-request idempotent server install (every page keeps its key, so the
	// current URL now serves the viewer's own copy); the demo suites keep the
	// part-by-part client install and open the personal copy by id.
	const installForViewer = React.useCallback(
		async (key: string): Promise<{ href: string | null } | null> => {
			const suite = ALL_SUITES.find((entry) => entry.key === key) || null;
			if (!suite) return null;
			if (!user?.id) {
				lopu({ title: 'Sign in to install this 🗝️', description: 'Installing it makes the programs — and the data — yours.', status: 'info' });
				navigate('/login');
				return null;
			}
			lopu({
				type: 'toast:installing', title: `Installing ${suite.emoji} ${suite.title}…`,
				description: 'Your own schemas, controls, actions, and pages.',
				status: 'info',
				duration: 4000
			});
			if (suite.app) {
				const installed = await installSuiteOnServer(suite.key);
				lopu({
					type: 'toast:installed', title: `${suite.emoji} ${suite.title} installed ✨`,
					description: `${installed.created} things created · ${installed.updated} refreshed — this page is yours now.`,
					status: 'success',
					duration: 6000
				});
				return { href: `/p/${encodeURIComponent(installed.entryPageKey)}` };
			}
			const installed = await installSuite((payload) => apiRef.current.v1.things.create(payload), suite, { seeded: true });
			lopu({
				type: 'toast:installed', title: `${suite.emoji} ${suite.title} installed ✨`,
				description: 'Opening your own copy of this page.',
				status: 'success',
				duration: 6000,
				link: { label: 'Open my page', href: `/p/${encodeURIComponent(installed.pageId)}` }
			});
			return { href: `/p/${encodeURIComponent(installed.pageId)}` };
		},
		[lopu, navigate, user?.id]
	);

	// a seeded suite control the viewer has no program for: install the suite
	// (their own schemas/controls/actions/data/page), let the click re-run,
	// then take them to their own copy where every control is theirs
	const onUnowned = React.useCallback(
		async (action: string): Promise<boolean> => {
			const key = suiteKeyFromActionKey(action, ALL_SUITES) || suiteKey;
			if (!key) return false;
			try {
				const outcome = await installForViewer(key);
				if (!outcome) return false;
				if (outcome.href) {
					const target = outcome.href;
					scheduleHandoff(() => {
						// same URL for app suites — a reload re-resolves the viewer's twin
						if (target === window.location.pathname) window.location.reload();
						else navigate(target);
					}, 1200);
				}
				return true;
			} catch (err: any) {
				lopu({ title: err?.error || 'Couldn’t install — try again 🌈', status: 'error' });
				return false;
			}
		},
		[installForViewer, lopu, navigate, scheduleHandoff, suiteKey]
	);

	const onInstall = React.useCallback(async (): Promise<boolean> => {
		if (!suiteKey) return false;
		try {
			const outcome = await installForViewer(suiteKey);
			if (!outcome) return false;
			if (outcome.href) {
				const target = outcome.href;
				if (target === window.location.pathname) window.location.reload();
				else navigate(target);
			}
			return true;
		} catch (err: any) {
			lopu({ title: err?.error || 'Couldn’t install — try again 🌈', status: 'error' });
			return false;
		}
	}, [installForViewer, lopu, navigate, suiteKey]);

	if (draft.error && !page) {
		return (
			<PageShell width={680}>
				<Flex role="alert" flexDirection="column" rowGap={3} paddingTop={12} alignItems="center" textAlign="center">
					<Text fontFamily="heading" fontSize="xl" fontWeight={800}>
						This page couldn’t load
					</Text>
					<Text fontSize="sm">There was a connection or server problem. Please try again.</Text>
					<Button size="sm" onClick={draft.refresh} isDisabled={draft.loading}>
						{draft.loading ? 'Retrying…' : 'Retry loading page'}
					</Button>
				</Flex>
			</PageShell>
		);
	}

	if (!draft.loading && !page) {
		return (
			<PageShell width={680}>
				<Flex flexDirection="column" rowGap={2} paddingTop={12} alignItems="center" textAlign="center">
					<Text fontSize="3xl">🫧</Text>
					<Text color="var(--tt-ink, #16161a)" fontFamily="heading" fontSize="xl" fontWeight={800}>
						This page isn’t here
					</Text>
					<Text color="var(--tt-text, #5a5a66)" fontSize="sm">
						It may be private, moved, or never have existed. Build your own in the builder 🧱
					</Text>
					<Button as={Link} to="/builder" size="sm" marginTop={2}>
						Open the builder
					</Button>
				</Flex>
			</PageShell>
		);
	}

	const shared = !isOwner && (!isSeeded || !user?.id);
	const interactive = !executionHeld && (isOwner || isSeeded || shared);
	// Only the saved page of its full-account owner can activate: at its own
	// address, or in the Builder's Edit and View, which draw the live page.
	// Layout, Builder and any other preview are intentionally inert.
	const savedActivation = page?.updatedAt && isOwner && user?.accountKind === 'user' && !user.temporary && !user.isCharacter &&
		!draft.branch && !executionHeld && !linkKey && !page.crystal.siteRoute &&
		isPrivateActivationPage(page.acl) &&
		(builderPageId ? !!editorMode && !showsStructure(editorMode)
			: /^\/(p|t)\//.test(pathname) && (!requestedMode || requestedMode === 'run' || requestedMode === 'visit'))
		? parseWebpageActivation(page.crystal.activationAction) : null;
	const sourcedCutoff = typeof savedActivation?.cutoffTime === 'object';
	const schedule = sourcedCutoff ? draft.resolved?.activationSchedule : undefined;
	const activation = savedActivation && (!sourcedCutoff || schedule) ? {
		...savedActivation, cutoffTime: typeof savedActivation.cutoffTime === 'string' ? savedActivation.cutoffTime : schedule?.cutoffTime
	} : null;

	return (
		<WebpageRuntimeProvider
			enabled={!executionHeld && !draft.branch && usesPageRuntime(editorMode)}
			key={`${page?.id || ''}:${user?.id || ''}:${linkKey}`}
			pageId={page?.id || null}
			drawn={{ documents: draft.drawn, needsSave: draft.needsSave, refresh: draft.refresh, notice: 'slot' }}
			shared={shared}
			linkKey={linkKey}
			pageKey={typeof page?.crystal?.pageKey === 'string' ? page.crystal.pageKey : null}
			suiteKey={suiteKey}
			source={draft.resolved?.source || null}
			limits={draft.resolved?.featureLimits}
			delegation={draft.resolved?.delegation}
			appData={draft.resolved?.appData}
			activation={activation}
			edit={editSession}
			onInstall={executionHeld || draft.branch ? undefined : isSeeded ? onInstall : page && !isOwner ? copy.requestCopy : undefined}
		>
			{!draft.branch && copy.dialog}
			<SharedPageSurface
				className={appFrame && editorMode === 'edit' ? 'ttAppCanvas' : undefined}
				flexDirection="column"
				width="100%"
				minWidth={0}
				boxSizing="border-box"
				minHeight={appFrame ? 0 : '100vh'}
				// A /t/ page has no page frame around it to take its height from.
				{...(appFrame ? (standalone ? { height: '100dvh' } : { flex: '1 1 0' }) : {})}
				background={previewBg}
				paddingTop={standalone ? (appFrame ? 'var(--thingtime-safe-area-top, 0px)' : 0) : 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))'}
				paddingBottom={standalone ? '22px' : editorMode ? 'var(--tt-builder-toolbar-clearance, 160px)' : 0}
				whiteSpace="normal"
			>
				{appFrame ? <AppPageFrame /> : null}
				<Box width="100%" minWidth={0} boxSizing="border-box" flex="1" sx={appFrame ? APP_PAGE_CHAIN_SX : undefined}>
					{sourcedCutoff ? <RefreshWebpageActivationSchedule refresh={draft.refresh} /> : null}
					{activation && page?.updatedAt ? <WebpageActivation binding={activation} revision={page.updatedAt} scheduleRevision={schedule?.revision} session={editorMode ? activationSession : undefined}
						refreshPage={draft.refresh} landedReads={draft.landedReads} refreshSchedule={sourcedCutoff ? draft.refresh : undefined} /> : sourcedCutoff && !draft.loading ? (
						<Flex align="center" gap={2} px={3} py={1} wrap="wrap">
							<Text role="status" fontSize="sm">Page setup needs its saved schedule.</Text>
							<Button size="xs" variant="ghost" onClick={draft.refresh}>Retry</Button>
						</Flex>
					) : null}
					{draft.branch ? (
						<Flex role="status" px={4} pr={editorMode ? { base: 4, md: '344px' } : 4} py={2} gap={2} wrap="wrap" bg="var(--tt-surface)">
							<Text fontWeight="600" overflowWrap="anywhere">Branch: {draft.branch.name}</Text>
							{draft.branch.setUseCurrentComponents ? <Button size="xs" variant="outline" aria-pressed={draft.branch.useCurrentComponents} onClick={() => draft.branch?.setUseCurrentComponents?.(!draft.branch.useCurrentComponents)}>{draft.branch.useCurrentComponents ? 'Use recorded components' : 'Preview current components'}</Button> : null}
							<Text flexBasis="100%" fontSize="sm">{draft.branch.componentNotice} Live data and actions are paused.</Text>
						</Flex>
					) : null}
					{draft.error && (
						<Flex
							role="alert"
							gap={3}
							alignItems="center"
							flexWrap="wrap"
							marginBottom={4}
							padding={3}
							background="var(--tt-surface, #fafafb)"
							color="var(--tt-ink, #16161a)"
							borderRadius="md"
						>
							<Text fontSize="sm">Couldn’t refresh this page. Showing the last loaded version.</Text>
							<Button size="sm" onClick={draft.refresh} isDisabled={draft.loading}>
								{draft.loading ? 'Retrying…' : 'Retry loading page'}
							</Button>
						</Flex>
					)}
					{livePage ? <><DrawnNotice /><PageDelegationNotice /><PageAppDataNotice /></> : null}
					<ContentExecutionBoundary held={executionHeld}>
					<BuilderViewport size={editorMode ? viewport : null}>
						{/* The viewer's own page or a Thingtime app page may change the
						    viewer's display preferences (`$ui` command preference.set). */}
						<ShellTrustContext.Provider value={isOwner || isSeeded}>
						<PageActionSurface
							surfaceRef={setSurface}
							actionEnabled={!draft.branch && interactive && livePage}
							onUnowned={!draft.branch && isSeeded ? onUnowned : undefined}
							background={previewBg}
							width="100%"
							minHeight={standalone ? 'calc(100dvh - 22px)' : 'calc(100dvh - var(--tt-nav-clearance, 54px))'}
							{...(appPage ? {
								...(appFrame ? { flex: '1 1 0', minHeight: 0 } : { height: 'calc(100dvh - var(--tt-nav-clearance, 54px))', minHeight: 0 }),
								display: 'flex', flexDirection: 'column' as const, overflow: 'auto', sx: APP_PAGE_SURFACE_SX
							} : {})}
							marginX="auto"
							minWidth={0}
							data-testid="seamless-page"
							data-builder-mode={editorMode || (runMode ? 'run' : 'view')}
						>
							<ReleasedBuilderCapability
								page={!draft.branch && !draft.dirty && !executionHeld && !linkKey ? page : null}
								enabled={!draft.branch && interactive && usesPageRuntime(editorMode) && (!editorMode || editorMode === 'view')}
							>
								<WebpageBlocksRenderer
									renderNative={builderPageId && !draft.branch ? renderNativeSection : undefined}
									seamless={!runMode}
									blocks={draft.blocks}
									componentsByRef={draft.componentsByRef}
									chrome={editorMode && !draft.branch?.locked ? editorChrome || (editorMode === 'edit' ? (fillScreen ? filledEditChrome : editChrome) : null) : null}
									interactive={!draft.branch && interactive && usesPageRuntime(editorMode)}
									onTtActionUnowned={!draft.branch && isSeeded ? onUnowned : undefined}
								/>
							</ReleasedBuilderCapability>
						</PageActionSurface>
						</ShellTrustContext.Provider>
					</BuilderViewport>
					</ContentExecutionBoundary>
					{editorMode && (
						<React.Suspense fallback={null}>
							<SeamlessPageEditor
								key={page?.id}
								draft={draft}
								mode={editorMode}
								onMode={changeMode}
								surface={surface}
								surfaceDocument={surfaceDocument}
								onChrome={setEditorChrome}
								viewport={viewport}
								onViewport={setViewport}
								fillScreen={fillScreen}
								onFillScreen={changeFillScreen}
							/>
						</React.Suspense>
					)}
				</Box>
				{standalone && (
					<Box
						as="a"
						href={`/p/${(id || '').split('/').map(encodeURIComponent).join('/')}${linkKey ? `?key=${encodeURIComponent(linkKey)}` : ''}`}
						position="fixed"
						bottom={0}
						left={0}
						right={0}
						height="22px"
						display="flex"
						alignItems="center"
						justifyContent="center"
						background="white"
						color="#777"
						fontSize="10px"
						lineHeight="1"
						zIndex={10000}
						data-testid="thingtime-credit"
					>
						Made with Thingtime
					</Box>
				)}
			</SharedPageSurface>
		</WebpageRuntimeProvider>
	);
}
