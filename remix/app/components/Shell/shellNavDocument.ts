import type { DrawnDocuments } from '~/utils/contentReview';
import { clearLocalCache, readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { thingtimeDocsPageComponent } from '~/schemas/thingtimeApp/docsPageComponent';
import { thingtimeDrawerComponent } from '~/schemas/thingtimeApp/drawerComponent';
import { thingtimeFeedPageComponent } from '~/schemas/thingtimeApp/feedPageComponent';
import { thingtimeFieldsComponent, thingtimeNestedComponent } from '~/schemas/thingtimeApp/fieldRowsComponents';
import { thingtimeLopuPageComponent } from '~/schemas/thingtimeApp/lopuPageComponent';
import { thingtimePasswordsPageComponent } from '~/schemas/thingtimeApp/passwordsPageComponent';
import { thingtimeMessagesPageComponent } from '~/schemas/thingtimeApp/messagesPageComponent';
import { thingtimeNotificationsPageComponent } from '~/schemas/thingtimeApp/notificationsPageComponent';
import { THINGTIME_PROFILE_SECTIONS, profilePageBlocks } from '~/schemas/thingtimeApp/profilePageComponent';
import { thingtimeSchemasPageComponent } from '~/schemas/thingtimeApp/schemasPageComponent';
import { thingtimeSearchPageComponent } from '~/schemas/thingtimeApp/searchPageComponent';
import { thingtimeComponentsPageComponent } from '~/schemas/thingtimeApp/componentsPageComponent';
import { thingtimeSettingsPageComponents } from '~/schemas/thingtimeApp/settingsPageComponents';
import { thingtimeThingsPageComponent } from '~/schemas/thingtimeApp/thingsPageComponent';
import { thingtimeThingPageComponent } from '~/schemas/thingtimeApp/thingPageComponent';
import { thingtimeComponentKey, thingtimeNavComponents, type ShellComponentDef } from '~/schemas/thingtimeApp/navComponents';
import type { BuilderNavVariant } from '../Nav/navVariant';
import type { SettingsTab } from '../Settings/settingsTabs';
import type { ComponentThingLike, ComponentsByRef } from '../Builder/WebpageBlocksRenderer';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import { audienceOfAcl } from '../Sharing/audienceCore';

// What an app-shell surface (the navbar, the drawer body) draws: a Builder
// page document (blocks plus the Components they reference). With no saved
// copy it is one Component block over the code-defined Component, so the
// first frame needs no request. The viewer's own saved page (pageKey
// thingtime-nav-<variant> or thingtime-drawer, created by installing the
// thingtime app) replaces it once resolved, and is cached per viewer and data
// plane so the next load paints it straight away.

export type ShellNavDocument = {
	// The saved page's id; null for the code-defined default.
	pageId: string | null;
	blocks: WebpageBlock[];
	componentsByRef: ComponentsByRef;
	// The statements of the saved page's read (Actions/drawn.tsx), cached with its content.
	drawn?: DrawnDocuments;
};

/** One Component block over a code-defined Thingtime app Component. */
export const shellComponentDocument = (definition: ShellComponentDef, blockId: string): ShellNavDocument => {
	const ref = thingtimeComponentKey(definition.key);
	const component: ComponentThingLike = {
		id: ref,
		crystal: { name: definition.name, description: definition.description, componentKey: ref, args: definition.args, render: definition.render }
	};
	return { pageId: null, blocks: [{ id: blockId, type: 'component', component: ref } as WebpageBlock], componentsByRef: { [ref]: component } };
};

export const navComponentRef = (variant: BuilderNavVariant): string => thingtimeComponentKey(`nav-${variant}`);

export const defaultNavDocument = (variant: BuilderNavVariant): ShellNavDocument => shellComponentDocument(thingtimeNavComponents[variant], `shell-nav-${variant}`);

// The drawer body's page: suiteAppPageKey('thingtime', 'drawer').
export const DRAWER_PAGE_KEY = 'thingtime-drawer';

export const defaultDrawerDocument = (): ShellNavDocument => shellComponentDocument(thingtimeDrawerComponent, 'shell-drawer');

// The Thing page's: suiteAppPageKey('thingtime', 'thing').
export const THING_PAGE_KEY = 'thingtime-thing';

export const defaultThingPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeThingPageComponent, 'shell-thing');

// The profile page's: suiteAppPageKey('thingtime', 'profile').
export const PROFILE_PAGE_KEY = 'thingtime-profile';

// One Component block per section, so a block can sit between any two.
export const defaultProfilePageDocument = (): ShellNavDocument => ({
	pageId: null,
	blocks: profilePageBlocks((name) => `shell-profile-${name}`, thingtimeComponentKey) as WebpageBlock[],
	componentsByRef: Object.assign({}, ...THINGTIME_PROFILE_SECTIONS.map((definition) => shellComponentDocument(definition, '').componentsByRef))
});

// The Things library's: suiteAppPageKey('thingtime', 'things').
export const THINGS_PAGE_KEY = 'thingtime-things';

export const defaultThingsPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeThingsPageComponent, 'shell-things');

// The home feed's: suiteAppPageKey('thingtime', 'feed').
export const FEED_PAGE_KEY = 'thingtime-feed';

export const defaultFeedPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeFeedPageComponent, 'shell-feed');

// Messages': suiteAppPageKey('thingtime', 'messages').
export const MESSAGES_PAGE_KEY = 'thingtime-messages';

export const defaultMessagesPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeMessagesPageComponent, 'shell-messages');

// The notification history's: suiteAppPageKey('thingtime', 'notifications').
export const NOTIFICATIONS_PAGE_KEY = 'thingtime-notifications';

export const defaultNotificationsPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeNotificationsPageComponent, 'shell-notifications');

// The search page's: suiteAppPageKey('thingtime', 'search').
export const SEARCH_PAGE_KEY = 'thingtime-search';

export const defaultSearchPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeSearchPageComponent, 'shell-search');

// The schemas browse page's: suiteAppPageKey('thingtime', 'schemas').
export const SCHEMAS_PAGE_KEY = 'thingtime-schemas';

export const defaultSchemasPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeSchemasPageComponent, 'shell-schemas');

// The Components library's: suiteAppPageKey('thingtime', 'components').
export const COMPONENTS_PAGE_KEY = 'thingtime-components';

export const defaultComponentsPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeComponentsPageComponent, 'shell-components');

// The Lopu page's: suiteAppPageKey('thingtime', 'lopu').
export const LOPU_PAGE_KEY = 'thingtime-lopu';

export const defaultLopuPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeLopuPageComponent, 'shell-lopu');

// The password manager's: suiteAppPageKey('thingtime', 'passwords').
export const PASSWORDS_PAGE_KEY = 'thingtime-passwords';

export const defaultPasswordsPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimePasswordsPageComponent, 'shell-passwords');

// The docs home's: suiteAppPageKey('thingtime', 'docs').
export const DOCS_PAGE_KEY = 'thingtime-docs';

export const defaultDocsPageDocument = (): ShellNavDocument => shellComponentDocument(thingtimeDocsPageComponent, 'shell-docs');

// The field rows': suiteAppPageKey('thingtime', 'fields') and suiteAppPageKey('thingtime', 'nested').
export const FIELDS_PAGE_KEY = 'thingtime-fields';
export const NESTED_PAGE_KEY = 'thingtime-nested';

export const defaultFieldsDocument = (): ShellNavDocument => shellComponentDocument(thingtimeFieldsComponent, 'shell-fields');
export const defaultNestedDocument = (): ShellNavDocument => shellComponentDocument(thingtimeNestedComponent, 'shell-nested');

// Each settings category's: suiteAppPageKey('thingtime', 'settings-<category>').
export const settingsPageKeyFor = (tab: SettingsTab): string => `thingtime-settings-${tab}`;

export const defaultSettingsPageDocument = (tab: SettingsTab) => (): ShellNavDocument => shellComponentDocument(thingtimeSettingsPageComponents[tab], `shell-settings-${tab}`);

type ResolvedNavPage = {
	drawn?: DrawnDocuments;
	page: { id?: unknown; executionHeld?: boolean; crystal?: { pageKey?: unknown; blocks?: unknown } | null; author?: { id?: string } | null } | null;
	source: 'user' | 'system' | null;
	componentsByRef: ComponentsByRef;
};

const acceptPageBy = (resolved: ResolvedNavPage | null, authorId: string, pageKey: string): ShellNavDocument | null => {
	const page = resolved?.page;
	if (!page || page.executionHeld) return null;
	if (!authorId || page.author?.id !== authorId || typeof page.id !== 'string' || page.crystal?.pageKey !== pageKey) return null;
	const blocks = page.crystal.blocks;
	if (!Array.isArray(blocks)) return null;
	return { pageId: page.id, blocks: blocks as WebpageBlock[], componentsByRef: resolved.componentsByRef || {}, ...(resolved.drawn ? { drawn: resolved.drawn } : {}) };
};

/** The resolved page, only when it is the viewer's own copy of this surface.
 * A system-seeded copy, someone else's page or a held page returns null and
 * the code-defined Component stays. */
export const acceptResolvedNav = (resolved: ResolvedNavPage | null, viewerId: string, pageKey: string): ShellNavDocument | null =>
	resolved?.source === 'user' ? acceptPageBy(resolved, viewerId, pageKey) : null;

/** Another person's profile page, only when that person wrote it. The resolver
 * answers source 'system' for any page the viewer does not own, so the author
 * decides: a system-seeded page has none. */
export const acceptOwnerProfile = (resolved: ResolvedNavPage | null, ownerId: string): ShellNavDocument | null => acceptPageBy(resolved, ownerId, PROFILE_PAGE_KEY);

/** Who the viewer's own profile page is shared with, as its settings switch
 * shows it. An inherited audience is not known here, so it counts as custom. */
export const profilePageSharing = (acl: readonly string[] | undefined): 'public' | 'private' | 'custom' => {
	if (acl?.includes('tt:inherit')) return 'custom';
	const audience = audienceOfAcl(acl);
	return audience === 'public' || audience === 'private' ? audience : 'custom';
};

export const navDocumentCacheKey = (viewerId: string, dataPlane: string, variant: BuilderNavVariant): string => `tt-shell-nav:${dataPlane}:${viewerId}:${variant}`;

export const drawerDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-drawer:${dataPlane}:${viewerId}`;

export const thingPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-thing:${dataPlane}:${viewerId}`;
export const profilePageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-profile:${dataPlane}:${viewerId}`;
// Another person's profile page, as this viewer may read it.
export const OWNER_PROFILE_CACHE_PREFIX = 'tt-shell-profile-of:';
export const ownerProfileDocumentCacheKey = (viewerId: string | null, ownerId: string, dataPlane: string): string => `${OWNER_PROFILE_CACHE_PREFIX}${dataPlane}:${viewerId || 'anon'}:${ownerId}`;
export const thingsPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-things:${dataPlane}:${viewerId}`;
export const feedPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-feed:${dataPlane}:${viewerId}`;
export const messagesPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-messages:${dataPlane}:${viewerId}`;
export const notificationsPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-notifications:${dataPlane}:${viewerId}`;
export const searchPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-search:${dataPlane}:${viewerId}`;
export const schemasPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-schemas:${dataPlane}:${viewerId}`;
export const componentsPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-components:${dataPlane}:${viewerId}`;
export const lopuPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-lopu:${dataPlane}:${viewerId}`;
export const passwordsPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-passwords:${dataPlane}:${viewerId}`;
export const docsPageDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-docs:${dataPlane}:${viewerId}`;
export const fieldsDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-fields:${dataPlane}:${viewerId}`;
export const nestedDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-nested:${dataPlane}:${viewerId}`;
export const settingsPageDocumentCacheKey =
	(tab: SettingsTab) =>
	(viewerId: string, dataPlane: string): string =>
		`tt-shell-settings-${tab}:${dataPlane}:${viewerId}`;

const isDocument = (value: unknown): value is ShellNavDocument =>
	!!value &&
	typeof value === 'object' &&
	typeof (value as ShellNavDocument).pageId === 'string' &&
	Array.isArray((value as ShellNavDocument).blocks) &&
	!!(value as ShellNavDocument).componentsByRef &&
	typeof (value as ShellNavDocument).componentsByRef === 'object';

export const readNavDocumentCache = (key: string): ShellNavDocument | null => {
	const cached = readLocalCache<unknown>(key);
	return isDocument(cached) ? cached : null;
};

export const writeNavDocumentCache = (key: string, document: ShellNavDocument | null): void => {
	if (document) writeLocalCache(key, document);
	else clearLocalCache(key);
};
