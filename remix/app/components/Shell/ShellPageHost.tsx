import React from 'react';
import { createPortal } from 'react-dom';
import { partClickControl } from './shellPartClicks';
import { useBlockMenu } from './BlockMenu';
import type { BlockMenuSpec } from './blockMenuCore';
import { Box } from '@chakra-ui/react';

import { PageActionSurface } from '../Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../Builder/webpageRuntime';
import { useLopu } from '../Lopu/useLopu';
import { runShellCommand, type ShellCommandHandlers } from './shellCommands';
import { COMPONENTS_PAGE_SLOT_NAMES, FEED_PAGE_SLOT_NAMES, FIELDS_SLOT_NAMES, NESTED_SLOT_NAMES, LEGACY_ROW_SLOT_NAMES, LOPU_PAGE_SLOT_NAMES, MESSAGES_PAGE_SLOT_NAMES, NOTIFICATIONS_PAGE_SLOT_NAMES, PASSWORDS_PAGE_SLOT_NAMES, PROFILE_PAGE_SLOT_NAMES, SCHEMAS_PAGE_SLOT_NAMES, SEARCH_PAGE_SLOT_NAMES, ShellCommandContext, ShellPageScopeContext, ShellSlotContext, ShellTrustContext, THING_PAGE_SLOT_NAMES, THINGS_PAGE_SLOT_NAMES, type ShellCommandRunner, type ShellPageScope, type ShellSlots } from './shellContext';
import { COMPONENTS_PAGE_KEY, componentsPageDocumentCacheKey, defaultComponentsPageDocument, defaultFieldsDocument, defaultNestedDocument, fieldsDocumentCacheKey, nestedDocumentCacheKey, FIELDS_PAGE_KEY, NESTED_PAGE_KEY, DOCS_PAGE_KEY, FEED_PAGE_KEY, LOPU_PAGE_KEY, MESSAGES_PAGE_KEY, NOTIFICATIONS_PAGE_KEY, PASSWORDS_PAGE_KEY, PROFILE_PAGE_KEY, SCHEMAS_PAGE_KEY, SEARCH_PAGE_KEY, THINGS_PAGE_KEY, THING_PAGE_KEY, defaultDocsPageDocument, defaultFeedPageDocument, defaultLopuPageDocument, defaultMessagesPageDocument, defaultNotificationsPageDocument, defaultPasswordsPageDocument, defaultProfilePageDocument, defaultSchemasPageDocument, defaultSearchPageDocument, defaultSettingsPageDocument, defaultThingPageDocument, defaultThingsPageDocument, docsPageDocumentCacheKey, feedPageDocumentCacheKey, lopuPageDocumentCacheKey, messagesPageDocumentCacheKey, notificationsPageDocumentCacheKey, passwordsPageDocumentCacheKey, schemasPageDocumentCacheKey, searchPageDocumentCacheKey, profilePageDocumentCacheKey, settingsPageDocumentCacheKey, settingsPageKeyFor, thingPageDocumentCacheKey, thingsPageDocumentCacheKey, type ShellNavDocument } from './shellNavDocument';
import { savedPageAdditions, withSavedPageAdditions } from '~/schemas/thingtimeApp/savedPageAdditions';
import { rememberShellPage } from './shellPageMemory';
import { ShellDrawn } from './ShellDrawn';
import { useShellDocument } from './useShellDocument';
import type { FeatureLimits } from '~/api/utils/subscriptions/featureLimits';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { SETTINGS_PAGE_SLOT_NAMES } from '../Settings/settingsPageItems';
import { SETTINGS_TABS, type SettingsTab } from '../Settings/settingsTabs';

// A Builder page drawn in place of a native page's layout (the Thing page in
// routes/thing.tsx, the profile in Profile/ProfilePage.tsx, the Things library
// in Things/ThingsPage.tsx, the feed in Feed/Feed.tsx, Messages in
// Messenger/MessengerPage.tsx, the schemas browse page in
// Schemas/SchemasBrowsePage.tsx, the Components library in
// ComponentsLibrary/ComponentsBrowsePage.tsx, the Lopu page's chat mode in Lopu/LopuPage.tsx,
// the password manager in Passwords/PasswordManager.tsx, the docs home in
// routes/docs/index.tsx,
// each settings category in
// Settings/SettingsContent.tsx, a viewer's own field rows in
// Thingtime/ThingFields.tsx and ThingNested.tsx): the code-defined
// Component, or the viewer's own saved page for that key. The native page
// keeps loading, caching and permissions, and loads this host lazily in
// Builder Thingtime only.
//
// The page gets, for its own subtree only, its `shell.<page>` scope and a
// command runner for its commands. The native parts are portalled into the
// page's slots from outside its trusted action surface: they keep the native
// page's context, so a previewed Component's controls never run with this
// page's trust, and their clicks never reach its command handler.
//
// A block marked `data-user-shell-menu="<name>"` opens that page's menu of that
// name for the block's `data-user-shell-key` (a channel's Rename): on
// right-click, a touch long-press, the context-menu key or Shift+F10
// (`BlockMenu.tsx`).

type PageRow = {
	className: string;
	pageKey: string;
	cacheKeyFor: (viewerId: string, dataPlane: string) => string;
	fallback: () => ShellNavDocument;
	slotNames: readonly string[];
};

// Each settings category is its own page; they share the settings slots.
const SETTINGS_PAGES = Object.fromEntries(
	SETTINGS_TABS.map(({ id }) => [
		`settings-${id}`,
		{ className: 'ttShellSettingsPage', pageKey: settingsPageKeyFor(id), cacheKeyFor: settingsPageDocumentCacheKey(id), fallback: defaultSettingsPageDocument(id), slotNames: SETTINGS_PAGE_SLOT_NAMES }
	])
) as Record<`settings-${SettingsTab}`, PageRow>;

// Each page: its host class, saved page key, cache key, built-in page and slots.
const PAGES: Record<'thing' | 'profile' | 'things' | 'feed' | 'messages' | 'notifications' | 'search' | 'schemas' | 'components' | 'lopu' | 'passwords' | 'docs' | 'fields' | 'nested' | `settings-${SettingsTab}`, PageRow> = {
	thing: { className: 'ttShellThingPage', pageKey: THING_PAGE_KEY, cacheKeyFor: thingPageDocumentCacheKey, fallback: defaultThingPageDocument, slotNames: THING_PAGE_SLOT_NAMES },
	profile: { className: 'ttShellProfilePage', pageKey: PROFILE_PAGE_KEY, cacheKeyFor: profilePageDocumentCacheKey, fallback: defaultProfilePageDocument, slotNames: PROFILE_PAGE_SLOT_NAMES },
	things: { className: 'ttShellThingsPage', pageKey: THINGS_PAGE_KEY, cacheKeyFor: thingsPageDocumentCacheKey, fallback: defaultThingsPageDocument, slotNames: THINGS_PAGE_SLOT_NAMES },
	feed: { className: 'ttShellFeedPage', pageKey: FEED_PAGE_KEY, cacheKeyFor: feedPageDocumentCacheKey, fallback: defaultFeedPageDocument, slotNames: FEED_PAGE_SLOT_NAMES },
	messages: { className: 'ttShellMessagesPage', pageKey: MESSAGES_PAGE_KEY, cacheKeyFor: messagesPageDocumentCacheKey, fallback: defaultMessagesPageDocument, slotNames: [...MESSAGES_PAGE_SLOT_NAMES, ...LEGACY_ROW_SLOT_NAMES] },
	notifications: { className: 'ttShellNotificationsPage', pageKey: NOTIFICATIONS_PAGE_KEY, cacheKeyFor: notificationsPageDocumentCacheKey, fallback: defaultNotificationsPageDocument, slotNames: [...NOTIFICATIONS_PAGE_SLOT_NAMES, ...LEGACY_ROW_SLOT_NAMES] },
	search: { className: 'ttShellSearchPage', pageKey: SEARCH_PAGE_KEY, cacheKeyFor: searchPageDocumentCacheKey, fallback: defaultSearchPageDocument, slotNames: SEARCH_PAGE_SLOT_NAMES },
	schemas: { className: 'ttShellSchemasPage', pageKey: SCHEMAS_PAGE_KEY, cacheKeyFor: schemasPageDocumentCacheKey, fallback: defaultSchemasPageDocument, slotNames: [...SCHEMAS_PAGE_SLOT_NAMES, ...LEGACY_ROW_SLOT_NAMES] },
	components: { className: 'ttShellComponentsPage', pageKey: COMPONENTS_PAGE_KEY, cacheKeyFor: componentsPageDocumentCacheKey, fallback: defaultComponentsPageDocument, slotNames: [...COMPONENTS_PAGE_SLOT_NAMES, ...LEGACY_ROW_SLOT_NAMES] },
	lopu: { className: 'ttShellLopuPage', pageKey: LOPU_PAGE_KEY, cacheKeyFor: lopuPageDocumentCacheKey, fallback: defaultLopuPageDocument, slotNames: LOPU_PAGE_SLOT_NAMES },
	passwords: { className: 'ttShellPasswordsPage', pageKey: PASSWORDS_PAGE_KEY, cacheKeyFor: passwordsPageDocumentCacheKey, fallback: defaultPasswordsPageDocument, slotNames: PASSWORDS_PAGE_SLOT_NAMES },
	docs: { className: 'ttShellDocsPage', pageKey: DOCS_PAGE_KEY, cacheKeyFor: docsPageDocumentCacheKey, fallback: defaultDocsPageDocument, slotNames: [] },
	fields: { className: 'ttShellFields', pageKey: FIELDS_PAGE_KEY, cacheKeyFor: fieldsDocumentCacheKey, fallback: defaultFieldsDocument, slotNames: FIELDS_SLOT_NAMES },
	nested: { className: 'ttShellNested', pageKey: NESTED_PAGE_KEY, cacheKeyFor: nestedDocumentCacheKey, fallback: defaultNestedDocument, slotNames: NESTED_SLOT_NAMES },
	...SETTINGS_PAGES
};

export type ShellPageName = keyof typeof PAGES;

export type ShellPageHostProps = {
	page: ShellPageName;
	scope: ShellPageScope;
	parts: Partial<Record<string, React.ReactNode>>;
	// Repeated parts: a slot element that carries data-user-shell-key draws the
	// part for that key (one post of a list), so a template can repeat the slot.
	keyedParts?: Partial<Record<string, (key: string) => React.ReactNode>>;
	// Each handler validates its own input; unknown commands go to the app shell.
	handlers: ShellCommandHandlers;
	// Block menus by name: the menu for a key, or none for the browser's own menu.
	menus?: Partial<Record<string, (key: string) => BlockMenuSpec | null>>;
	// Another person's shared page, drawn in place of the viewer's own and never trusted.
	foreign?: { document: ShellNavDocument; limits?: FeatureLimits };
	// The viewer's own page, when the caller already resolved it (Thingtime/CustomRowsHost.tsx).
	own?: ShellNavDocument;
};

// A long-press on a block with a menu opens the menu, not the phone's callout.
const HOST_SX = {
	'& [data-user-shell-menu]': { WebkitTouchCallout: 'none' }
};

// A keyed slot's anchor id: its name and key.
const KEY_SEPARATOR = '\u0000';
const SHELL_KEY_ATTRIBUTE = 'data-user-shell-key';
const SHELL_MENU_ATTRIBUTE = 'data-user-shell-menu';

// A plain click inside a native part reaches the Builder control its slot sits in.
const forwardPartClick = (event: React.MouseEvent) => {
	if (event.defaultPrevented) return;
	const control = partClickControl(event.target instanceof Element ? event.target : null);
	if (control instanceof HTMLElement) control.click();
};

export default function ShellPageHost({ page, scope, parts, keyedParts, handlers, menus, foreign, own }: ShellPageHostProps) {
	const { className, pageKey, cacheKeyFor, fallback, slotNames } = PAGES[page];
	const fallbackDocument = React.useMemo(() => fallback(), [fallback]);
	const ownDocument = useShellDocument(pageKey, cacheKeyFor, fallbackDocument, !foreign && !own);
	const savedDocument = foreign?.document || own || ownDocument;
	// A copy saved before a newer build added something to this page's template
	// draws with it in place; the saved Component is written only when its owner saves.
	const pageDocument = React.useMemo(() => {
		const componentsByRef = withSavedPageAdditions(savedDocument.componentsByRef, savedPageAdditions(pageKey, savedDocument.componentsByRef).renders);
		return componentsByRef === savedDocument.componentsByRef ? savedDocument : { ...savedDocument, componentsByRef };
	}, [savedDocument, pageKey]);
	const lopu = useLopu();
	const outerRun = React.useContext(ShellCommandContext);
	const outerSlots = React.useContext(ShellSlotContext);

	// Each slot draws an empty anchor; the part is portalled into it below, so
	// it renders in the native page's tree and never under this host's trust.
	// A slot with data-user-shell-key gets its own anchor per key.
	// shortcut: one anchor per unkeyed slot name; a saved page that repeats an unkeyed slot shows the part once.
	const [anchors, setAnchors] = React.useState<Partial<Record<string, HTMLElement>>>({});
	// One stable ref per anchor, so a re-render does not detach and re-attach it.
	const anchorRefs = React.useRef(new Map<string, (element: HTMLElement | null) => void>());
	const anchorRef = React.useCallback((id: string) => {
		let ref = anchorRefs.current.get(id);
		if (!ref) {
			const own = (element: HTMLElement | null) => {
				// Forget the ref when its slot unmounts, unless a newer ref already took its place.
				if (!element && anchorRefs.current.get(id) === own) anchorRefs.current.delete(id);
				setAnchors((previous) => {
					if (previous[id] === (element ?? undefined)) return previous;
					const next = { ...previous };
					if (element) next[id] = element;
					else delete next[id];
					return next;
				});
			};
			ref = own;
			anchorRefs.current.set(id, ref);
		}
		return ref;
	}, []);
	const anchorSlots = React.useMemo<ShellSlots>(
		() =>
			Object.fromEntries(
				slotNames.map((name) => [
					name,
					(element: Readonly<Record<string, unknown>>) => {
						const key = element[SHELL_KEY_ATTRIBUTE];
						const id = typeof key === 'string' && key ? `${name}${KEY_SEPARATOR}${key}` : name;
						return <span key={id} style={{ display: 'contents' }} ref={anchorRef(id)} />;
					}
				])
			),
		[slotNames, anchorRef]
	);
	const slots = React.useMemo<ShellSlots>(() => ({ ...outerSlots, ...anchorSlots }), [outerSlots, anchorSlots]);

	const latestRef = React.useRef({ handlers, outerRun, lopu, menus });
	latestRef.current = { handlers, outerRun, lopu, menus };

	const blockMenu = useBlockMenu((target) => {
		const block = target.closest(`[${SHELL_MENU_ATTRIBUTE}]`);
		return block ? latestRef.current.menus?.[block.getAttribute(SHELL_MENU_ATTRIBUTE) || '']?.(block.getAttribute(SHELL_KEY_ATTRIBUTE) || '') ?? null : null;
	});

	// The Builder canvas can show this page's data in place of its example.
	const viewerId = useCurrentUser()?.id;
	React.useEffect(() => {
		if (viewerId && !foreign) rememberShellPage(viewerId, scope);
	}, [viewerId, scope, foreign]);

	// Kept between renders: a long list adds slots a step at a time, and each step
	// renders this host again. Its data reaches the page through the contexts below.
	const { blocks, componentsByRef } = pageDocument;
	const pageBlocks = React.useMemo(
		() => (
			<PageActionSurface actionEnabled>
				<WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive chrome={null} bare />
			</PageActionSurface>
		),
		[blocks, componentsByRef]
	);

	const run = React.useCallback<ShellCommandRunner>((input, origin, trusted) => {
		const current = latestRef.current;
		const name = input.name;
		if (current.outerRun && !(typeof name === 'string' && Object.prototype.hasOwnProperty.call(current.handlers, name))) {
			current.outerRun(input, origin, trusted);
			return;
		}
		runShellCommand(input, origin, { handlers: current.handlers, setPreference: () => {}, trusted: false, notify: (notice) => current.lopu({ ...notice }) });
	}, []);

	return (
		<>
			<Box className={className} data-shell-page={pageDocument.pageId || undefined} width="100%" minW={0} sx={HOST_SX} {...blockMenu.triggerProps}>
				{/* The code-defined page and the viewer's own saved page are trusted like the navbar; another person's page is not. */}
				<ShellTrustContext.Provider value={!foreign}>
					<ShellCommandContext.Provider value={run}>
						<ShellSlotContext.Provider value={slots}>
							<ShellPageScopeContext.Provider value={scope}>
								{foreign ? (
									// The shared runtime of /p/<id>: its sources, Actions and media are authorised through this page and read only.
									// No suite key, so a page cannot read or change filters saved for the viewer's own Thingtime pages.
									<WebpageRuntimeProvider key={`${pageDocument.pageId}:${viewerId || ''}`} pageId={pageDocument.pageId} pageKey={pageKey} suiteKey={null} source="system" shared limits={foreign.limits}>
										{pageBlocks}
									</WebpageRuntimeProvider>
								) : (
									<ShellDrawn document={pageDocument} pageKey={pageKey}>{pageBlocks}</ShellDrawn>
								)}
							</ShellPageScopeContext.Provider>
						</ShellSlotContext.Provider>
					</ShellCommandContext.Provider>
				</ShellTrustContext.Provider>
			</Box>
			{/* React bubbles a part's clicks through here, not through its slot's blocks. */}
			<span style={{ display: 'contents' }} onClick={forwardPartClick}>
				{Object.entries(anchors).map(([id, anchor]) => {
					const cut = id.indexOf(KEY_SEPARATOR);
					const part = cut < 0 ? parts[id] : keyedParts?.[id.slice(0, cut)]?.(id.slice(cut + 1));
					return anchor && part !== null && part !== undefined && part !== false ? <React.Fragment key={id}>{createPortal(part, anchor)}</React.Fragment> : null;
				})}
			</span>
			{blockMenu.menu}
		</>
	);
}
