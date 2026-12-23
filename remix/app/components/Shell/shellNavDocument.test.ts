import assert from 'node:assert/strict';
import { test } from 'node:test';

import { THINGTIME_APP_KEY, THINGTIME_NAV_VARIANTS } from '~/schemas/thingtimeApp/navComponents';
import { thingtimeDrawerComponent } from '~/schemas/thingtimeApp/drawerComponent';
import { APP_SUITE_LIST } from '~/schemas/appSuites/index';
import { suiteAppPageKey } from '~/schemas/behaviourSuites';
import { defaultSettingsPageDocument, settingsPageDocumentCacheKey, settingsPageKeyFor } from './shellNavDocument';
import { COMPONENTS_PAGE_KEY, componentsPageDocumentCacheKey, defaultComponentsPageDocument } from './shellNavDocument';
import { FIELDS_PAGE_KEY, NESTED_PAGE_KEY, defaultFieldsDocument, defaultNestedDocument, fieldsDocumentCacheKey, nestedDocumentCacheKey } from './shellNavDocument';
import { thingtimeFieldsComponent, thingtimeNestedComponent } from '../../schemas/thingtimeApp/fieldRowsComponents';
import { acceptOwnerProfile, ownerProfileDocumentCacheKey, profilePageSharing } from './shellNavDocument';
import { DOCS_PAGE_KEY, defaultDocsPageDocument, docsPageDocumentCacheKey } from './shellNavDocument';
import { DRAWER_PAGE_KEY, FEED_PAGE_KEY, LOPU_PAGE_KEY, MESSAGES_PAGE_KEY, NOTIFICATIONS_PAGE_KEY, PASSWORDS_PAGE_KEY, PROFILE_PAGE_KEY, SCHEMAS_PAGE_KEY, SEARCH_PAGE_KEY, THINGS_PAGE_KEY, THING_PAGE_KEY, acceptResolvedNav, defaultDrawerDocument, defaultFeedPageDocument, defaultLopuPageDocument, defaultMessagesPageDocument, defaultNavDocument, defaultNotificationsPageDocument, defaultPasswordsPageDocument, defaultProfilePageDocument, defaultSchemasPageDocument, defaultSearchPageDocument, defaultThingPageDocument, defaultThingsPageDocument, drawerDocumentCacheKey, feedPageDocumentCacheKey, lopuPageDocumentCacheKey, messagesPageDocumentCacheKey, navComponentRef, notificationsPageDocumentCacheKey, navDocumentCacheKey, passwordsPageDocumentCacheKey, profilePageDocumentCacheKey, schemasPageDocumentCacheKey, searchPageDocumentCacheKey, thingPageDocumentCacheKey, thingsPageDocumentCacheKey } from './shellNavDocument';
import { thingtimeDocsPageComponent } from '../../schemas/thingtimeApp/docsPageComponent';
import { thingtimeFeedPageComponent } from '../../schemas/thingtimeApp/feedPageComponent';
import { thingtimeLopuPageComponent } from '../../schemas/thingtimeApp/lopuPageComponent';
import { thingtimeMessagesPageComponent } from '../../schemas/thingtimeApp/messagesPageComponent';
import { thingtimeNotificationsPageComponent } from '../../schemas/thingtimeApp/notificationsPageComponent';
import { thingtimePasswordsPageComponent } from '../../schemas/thingtimeApp/passwordsPageComponent';
import { thingtimeSchemasPageComponent } from '../../schemas/thingtimeApp/schemasPageComponent';
import { thingtimeSearchPageComponent } from '../../schemas/thingtimeApp/searchPageComponent';
import { thingtimeComponentsPageComponent } from '../../schemas/thingtimeApp/componentsPageComponent';
import { settingsPageKey, thingtimeSettingsPageComponents } from '../../schemas/thingtimeApp/settingsPageComponents';
import { SETTINGS_TABS } from '../Settings/settingsTabs';
import { THINGTIME_PROFILE_SECTIONS } from '../../schemas/thingtimeApp/profilePageComponent';
import { thingtimeThingsPageComponent } from '../../schemas/thingtimeApp/thingsPageComponent';
import { thingtimeThingPageComponent } from '../../schemas/thingtimeApp/thingPageComponent';

test('the default document is one Component block over the code-defined navbar', () => {
	for (const variant of THINGTIME_NAV_VARIANTS) {
		const document = defaultNavDocument(variant);
		const ref = navComponentRef(variant);
		assert.equal(document.pageId, null);
		assert.equal(document.blocks.length, 1);
		assert.equal(document.blocks[0].type, 'component');
		assert.equal((document.blocks[0] as { component?: string }).component, ref);
		assert.ok(document.componentsByRef[ref]?.crystal?.render, variant);
	}
});

const resolved = (overrides: Record<string, unknown> = {}, page: Record<string, unknown> = {}) => ({
	source: 'user' as const,
	componentsByRef: {},
	page: { id: 'page-1', author: { id: 'viewer' }, crystal: { pageKey: 'thingtime-nav-halo', blocks: [{ id: 'a', type: 'component' }] }, ...page },
	...overrides
});

test("only the viewer's own copy of that navbar replaces the default", () => {
	assert.equal(acceptResolvedNav(resolved(), 'viewer', 'thingtime-nav-halo')?.pageId, 'page-1');
	// The system-seeded copy or another person's shared page.
	assert.equal(acceptResolvedNav(resolved({ source: 'system' }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(resolved({}, { author: { id: 'someone-else' } }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(resolved({}, { author: null }), 'viewer', 'thingtime-nav-halo'), null);
	// A different page that happened to match the id.
	assert.equal(acceptResolvedNav(resolved(), 'viewer', 'thingtime-nav-orbit'), null);
	assert.equal(acceptResolvedNav(resolved({}, { executionHeld: true }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(resolved({}, { crystal: { pageKey: 'thingtime-nav-halo' } }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(null, 'viewer', 'thingtime-nav-halo'), null);
});

test('cached copies are keyed by data plane, viewer and style', () => {
	assert.notEqual(navDocumentCacheKey('a', 'home', 'halo'), navDocumentCacheKey('b', 'home', 'halo'));
	assert.notEqual(navDocumentCacheKey('a', 'home', 'halo'), navDocumentCacheKey('a', 'eu', 'halo'));
	assert.notEqual(navDocumentCacheKey('a', 'home', 'halo'), navDocumentCacheKey('a', 'home', 'orbit'));
});

test('the drawer document is one Component block over the code-defined drawer, on the suite\'s drawer page', () => {
	const document = defaultDrawerDocument();
	assert.equal(document.pageId, null);
	assert.equal(document.blocks.length, 1);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-drawer');
	assert.equal(document.componentsByRef['app-thingtime-drawer']?.crystal?.render, thingtimeDrawerComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'drawer'), DRAWER_PAGE_KEY);
	assert.ok(suite.pages?.some((page) => page.key === 'drawer'));
	assert.ok(suite.components?.some((component) => component.key === thingtimeDrawerComponent.key));
	// Only the viewer's own copy of the drawer page replaces it.
	const page = { id: 'page-2', author: { id: 'viewer' }, crystal: { pageKey: DRAWER_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', DRAWER_PAGE_KEY)?.pageId, 'page-2');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', 'thingtime-nav-halo'), null);
	assert.notEqual(drawerDocumentCacheKey('a', 'home'), drawerDocumentCacheKey('b', 'home'));
	assert.notEqual(drawerDocumentCacheKey('a', 'home'), navDocumentCacheKey('a', 'home', 'halo'));
});

test('the Thing page document is one Component block over the code-defined page, on the suite\'s thing page', () => {
	const document = defaultThingPageDocument();
	assert.equal(document.pageId, null);
	assert.equal(document.blocks.length, 1);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-thing');
	assert.equal(document.componentsByRef['app-thingtime-thing']?.crystal?.render, thingtimeThingPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'thing'), THING_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeThingPageComponent.key));
	const page = { id: 'page-3', author: { id: 'viewer' }, crystal: { pageKey: THING_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', THING_PAGE_KEY)?.pageId, 'page-3');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', DRAWER_PAGE_KEY), null);
	assert.notEqual(thingPageDocumentCacheKey('a', 'home'), drawerDocumentCacheKey('a', 'home'));
});

test('the profile document is one Component block per section over the code-defined sections, on the suite\'s profile page', () => {
	const document = defaultProfilePageDocument();
	assert.equal(document.pageId, null);
	assert.deepEqual(document.blocks.map((block) => (block as { component?: string }).component), THINGTIME_PROFILE_SECTIONS.map((section) => `app-thingtime-${section.key}`));
	assert.equal(new Set(document.blocks.map((block) => block.id)).size, THINGTIME_PROFILE_SECTIONS.length);
	for (const section of THINGTIME_PROFILE_SECTIONS) assert.equal(document.componentsByRef[`app-thingtime-${section.key}`]?.crystal?.render, section.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'profile'), PROFILE_PAGE_KEY);
	for (const section of THINGTIME_PROFILE_SECTIONS) assert.ok(suite.components?.some((component) => component.key === section.key));
	const page = { id: 'page-4', author: { id: 'viewer' }, crystal: { pageKey: PROFILE_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', PROFILE_PAGE_KEY)?.pageId, 'page-4');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', THING_PAGE_KEY), null);
	assert.notEqual(profilePageDocumentCacheKey('a', 'home'), thingPageDocumentCacheKey('a', 'home'));
});

test('the Things document is one Component block over the code-defined page, on the suite\'s things page', () => {
	const document = defaultThingsPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-things');
	assert.equal(document.componentsByRef['app-thingtime-things']?.crystal?.render, thingtimeThingsPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'things'), THINGS_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeThingsPageComponent.key));
	const page = { id: 'page-5', author: { id: 'viewer' }, crystal: { pageKey: THINGS_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', THINGS_PAGE_KEY)?.pageId, 'page-5');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', PROFILE_PAGE_KEY), null);
	assert.notEqual(thingsPageDocumentCacheKey('a', 'home'), profilePageDocumentCacheKey('a', 'home'));
});

test('the feed document is one Component block over the code-defined page, on the suite\'s feed page', () => {
	const document = defaultFeedPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-feed');
	assert.equal(document.componentsByRef['app-thingtime-feed']?.crystal?.render, thingtimeFeedPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'feed'), FEED_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeFeedPageComponent.key));
	const page = { id: 'page-6', author: { id: 'viewer' }, crystal: { pageKey: FEED_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', FEED_PAGE_KEY)?.pageId, 'page-6');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', THINGS_PAGE_KEY), null);
	assert.notEqual(feedPageDocumentCacheKey('a', 'home'), thingsPageDocumentCacheKey('a', 'home'));
});

test('the Messages document is one Component block over the code-defined page, on the suite\'s messages page', () => {
	const document = defaultMessagesPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-messages');
	assert.equal(document.componentsByRef['app-thingtime-messages']?.crystal?.render, thingtimeMessagesPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'messages'), MESSAGES_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeMessagesPageComponent.key));
	const page = { id: 'page-8', author: { id: 'viewer' }, crystal: { pageKey: MESSAGES_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', MESSAGES_PAGE_KEY)?.pageId, 'page-8');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', FEED_PAGE_KEY), null);
	assert.notEqual(messagesPageDocumentCacheKey('a', 'home'), feedPageDocumentCacheKey('a', 'home'));
});

test('each settings category\'s document is one Component block over its code-defined page, on the suite\'s page for it', () => {
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	const cacheKeys = new Set<string>();
	for (const { id } of SETTINGS_TABS) {
		const document = defaultSettingsPageDocument(id)();
		const ref = `app-thingtime-settings-${id}`;
		assert.equal(document.pageId, null);
		assert.equal((document.blocks[0] as { component?: string }).component, ref);
		assert.equal(document.componentsByRef[ref]?.crystal?.render, thingtimeSettingsPageComponents[id].render);
		assert.equal(suiteAppPageKey(suite, settingsPageKey(id)), settingsPageKeyFor(id));
		assert.ok(suite.components?.some((component) => component.key === settingsPageKey(id)));
		cacheKeys.add(settingsPageDocumentCacheKey(id)('a', 'home'));
	}
	assert.equal(cacheKeys.size, SETTINGS_TABS.length);
	assert.ok(!cacheKeys.has(feedPageDocumentCacheKey('a', 'home')));
	const page = { id: 'page-7', author: { id: 'viewer' }, crystal: { pageKey: settingsPageKeyFor('security'), blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', settingsPageKeyFor('security'))?.pageId, 'page-7');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', settingsPageKeyFor('account')), null);
});

test('the notifications document is one Component block over the code-defined page, on the suite\'s notifications page', () => {
	const document = defaultNotificationsPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-notifications');
	assert.equal(document.componentsByRef['app-thingtime-notifications']?.crystal?.render, thingtimeNotificationsPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'notifications'), NOTIFICATIONS_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeNotificationsPageComponent.key));
	const page = { id: 'page-9', author: { id: 'viewer' }, crystal: { pageKey: NOTIFICATIONS_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', NOTIFICATIONS_PAGE_KEY)?.pageId, 'page-9');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', MESSAGES_PAGE_KEY), null);
	assert.notEqual(notificationsPageDocumentCacheKey('a', 'home'), messagesPageDocumentCacheKey('a', 'home'));
});

test('the search document is one Component block over the code-defined page, on the suite\'s search page', () => {
	const document = defaultSearchPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-search');
	assert.equal(document.componentsByRef['app-thingtime-search']?.crystal?.render, thingtimeSearchPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'search'), SEARCH_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeSearchPageComponent.key));
	const page = { id: 'page-10', author: { id: 'viewer' }, crystal: { pageKey: SEARCH_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', SEARCH_PAGE_KEY)?.pageId, 'page-10');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', NOTIFICATIONS_PAGE_KEY), null);
	assert.notEqual(searchPageDocumentCacheKey('a', 'home'), notificationsPageDocumentCacheKey('a', 'home'));
});

test('the schemas document is one Component block over the code-defined page, on the suite\'s schemas page', () => {
	const document = defaultSchemasPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-schemas');
	assert.equal(document.componentsByRef['app-thingtime-schemas']?.crystal?.render, thingtimeSchemasPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'schemas'), SCHEMAS_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeSchemasPageComponent.key));
	const page = { id: 'page-11', author: { id: 'viewer' }, crystal: { pageKey: SCHEMAS_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', SCHEMAS_PAGE_KEY)?.pageId, 'page-11');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', SEARCH_PAGE_KEY), null);
	assert.notEqual(schemasPageDocumentCacheKey('a', 'home'), searchPageDocumentCacheKey('a', 'home'));
});

test('the Components document is one Component block over the code-defined page, on the suite\'s components page', () => {
	const document = defaultComponentsPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-components');
	assert.equal(document.componentsByRef['app-thingtime-components']?.crystal?.render, thingtimeComponentsPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'components'), COMPONENTS_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeComponentsPageComponent.key));
	const page = { id: 'page-11', author: { id: 'viewer' }, crystal: { pageKey: COMPONENTS_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', COMPONENTS_PAGE_KEY)?.pageId, 'page-11');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', SEARCH_PAGE_KEY), null);
	assert.notEqual(componentsPageDocumentCacheKey('a', 'home'), searchPageDocumentCacheKey('a', 'home'));
});

test('the Lopu document is one Component block over the code-defined page, on the suite\'s lopu page', () => {
	const document = defaultLopuPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-lopu');
	assert.equal(document.componentsByRef['app-thingtime-lopu']?.crystal?.render, thingtimeLopuPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'lopu'), LOPU_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeLopuPageComponent.key));
	const page = { id: 'page-11', author: { id: 'viewer' }, crystal: { pageKey: LOPU_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', LOPU_PAGE_KEY)?.pageId, 'page-11');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', SEARCH_PAGE_KEY), null);
	assert.notEqual(lopuPageDocumentCacheKey('a', 'home'), searchPageDocumentCacheKey('a', 'home'));
});

test('the passwords document is one Component block over the code-defined page, on the suite\'s passwords page', () => {
	const document = defaultPasswordsPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-passwords');
	assert.equal(document.componentsByRef['app-thingtime-passwords']?.crystal?.render, thingtimePasswordsPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'passwords'), PASSWORDS_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimePasswordsPageComponent.key));
	const page = { id: 'page-11', author: { id: 'viewer' }, crystal: { pageKey: PASSWORDS_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', PASSWORDS_PAGE_KEY)?.pageId, 'page-11');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', SEARCH_PAGE_KEY), null);
	assert.notEqual(passwordsPageDocumentCacheKey('a', 'home'), searchPageDocumentCacheKey('a', 'home'));
});

test("another person's profile page is accepted only from its owner", () => {
	const crystal = { pageKey: PROFILE_PAGE_KEY, blocks: [{ id: 'a', type: 'component' }] };
	// The resolver reports source 'system' for a page the viewer does not own.
	const shared = (page: Record<string, unknown> = {}) => resolved({ source: 'system' }, { author: { id: 'owner' }, crystal, ...page });
	assert.deepEqual(acceptOwnerProfile(shared(), 'owner'), { pageId: 'page-1', blocks: crystal.blocks, componentsByRef: {} });
	assert.equal(acceptOwnerProfile(shared({ author: { id: 'someone-else' } }), 'owner'), null);
	// A system-seeded page has no author.
	assert.equal(acceptOwnerProfile(shared({ author: null }), 'owner'), null);
	assert.equal(acceptOwnerProfile(shared({ author: { id: '' } }), ''), null);
	assert.equal(acceptOwnerProfile(shared({ crystal: { ...crystal, pageKey: THING_PAGE_KEY } }), 'owner'), null);
	assert.equal(acceptOwnerProfile(shared({ executionHeld: true }), 'owner'), null);
	assert.equal(acceptOwnerProfile(shared({ crystal: { pageKey: PROFILE_PAGE_KEY } }), 'owner'), null);
	assert.equal(acceptOwnerProfile(shared({ id: undefined }), 'owner'), null);
	assert.equal(acceptOwnerProfile(null, 'owner'), null);
	// It never passes as the visitor's own page.
	assert.equal(acceptResolvedNav(shared(), 'viewer', PROFILE_PAGE_KEY), null);
});

test("another person's cached profile page is keyed by viewer, owner and data plane, apart from the viewer's own", () => {
	const key = ownerProfileDocumentCacheKey('viewer', 'owner', 'home');
	assert.equal(key, 'tt-shell-profile-of:home:viewer:owner');
	assert.equal(ownerProfileDocumentCacheKey(null, 'owner', 'home'), 'tt-shell-profile-of:home:anon:owner');
	const others = [ownerProfileDocumentCacheKey('b', 'owner', 'home'), ownerProfileDocumentCacheKey('viewer', 'b', 'home'), ownerProfileDocumentCacheKey('viewer', 'owner', 'eu'), profilePageDocumentCacheKey('viewer', 'home'), profilePageDocumentCacheKey('owner', 'home')];
	assert.ok(!others.includes(key));
});

test('the profile sharing switch reads the page audience', () => {
	assert.equal(profilePageSharing(['tt:user']), 'private');
	assert.equal(profilePageSharing(['tt:all']), 'public');
	assert.equal(profilePageSharing(['tt:hidden', 'tt:user']), 'custom');
	assert.equal(profilePageSharing(['-tt:all', 'tt:userFriends', 'tt:user']), 'custom');
	assert.equal(profilePageSharing(['tt:custom', 'tt:all']), 'custom');
	assert.equal(profilePageSharing(['tt:inherit']), 'custom');
});

test('the docs home document is one Component block over the code-defined page, on the suite\'s docs page', () => {
	const document = defaultDocsPageDocument();
	assert.equal(document.pageId, null);
	assert.equal((document.blocks[0] as { component?: string }).component, 'app-thingtime-docs');
	assert.equal(document.componentsByRef['app-thingtime-docs']?.crystal?.render, thingtimeDocsPageComponent.render);
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	assert.equal(suiteAppPageKey(suite, 'docs'), DOCS_PAGE_KEY);
	assert.ok(suite.components?.some((component) => component.key === thingtimeDocsPageComponent.key));
	const page = { id: 'page-12', author: { id: 'viewer' }, crystal: { pageKey: DOCS_PAGE_KEY, blocks: [] } };
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', DOCS_PAGE_KEY)?.pageId, 'page-12');
	assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', SEARCH_PAGE_KEY), null);
	assert.notEqual(docsPageDocumentCacheKey('a', 'home'), searchPageDocumentCacheKey('a', 'home'));
});

test('the field rows are two Component pages of the suite, drawn only from the viewer\'s own copy', () => {
	const suite = APP_SUITE_LIST.find((entry) => entry.key === THINGTIME_APP_KEY)!;
	for (const [document, component, key, id] of [
		[defaultFieldsDocument(), thingtimeFieldsComponent, FIELDS_PAGE_KEY, 'fields'],
		[defaultNestedDocument(), thingtimeNestedComponent, NESTED_PAGE_KEY, 'nested']
	] as const) {
		assert.equal(document.pageId, null);
		assert.equal((document.blocks[0] as { component?: string }).component, `app-thingtime-${id}`);
		assert.equal(document.componentsByRef[`app-thingtime-${id}`]?.crystal?.render, component.render);
		assert.equal(suiteAppPageKey(suite, id), key);
		assert.ok(suite.components?.some((entry) => entry.key === component.key));
		const page = { id: 'page-12', author: { id: 'viewer' }, crystal: { pageKey: key, blocks: [] } };
		assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'viewer', key)?.pageId, 'page-12');
		assert.equal(acceptResolvedNav({ source: 'user', componentsByRef: {}, page }, 'someone-else', key), null);
	}
	assert.notEqual(fieldsDocumentCacheKey('a', 'home'), nestedDocumentCacheKey('a', 'home'));
});
