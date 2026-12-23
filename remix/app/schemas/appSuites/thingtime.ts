// The Thingtime app: Thingtime's own interface, rebuilt as Builder Components
// and pages so every part of it can be edited.
//
// This is the entry point for that migration. It starts with the navigation
// (three styles, each a separate Component), the drawer body, the Thing page,
// the profile page, the Things library, the home feed, Messages, the
// notification history, every settings
// category and the appearance settings; posts join as they are rebuilt.
//
// The `app` page is the app's whole layout (thingtimeApp/appLayout.ts):
// one native block per region, which the root draws in Builder Thingtime.
// The `nav-<style>` pages and the `drawer`, `thing`, `profile`, `things`,
// `feed`, `messages`, `notifications`, `search`, `schemas`, `components`, `lopu`, `passwords`, `docs`, `fields`, `nested` and `settings-<category>` pages are what the app shell
// draws in place of the classic navigation, the native drawer body, the native
// Thing page, the native profile, the native Things library, the native feed,
// the native Messenger, the native notification history, the native search page, the native schemas page, the native Components library, the native Lopu chat page, the native password manager's layout, the native docs home and the native settings (components/Shell): each holds one Component block (the profile page one per section, so blocks can go between them), so a viewer who installs
// the app can open the page in the Builder, change its arguments, expand it
// into blocks or replace it. Keep those pages to that one surface's blocks
// only; the showcase lives on the entry page.

import type { BehaviourSuite, SuiteRefs } from '../behaviourSuites';
import type { DemoBlock, DemoBlockCtx } from '../webpageDemos';
import { thingtimeDrawerComponent } from '../thingtimeApp/drawerComponent';
import { thingtimeFeedPageComponent } from '../thingtimeApp/feedPageComponent';
import { thingtimeFieldRowsComponents, thingtimeFieldsComponent, thingtimeNestedComponent } from '../thingtimeApp/fieldRowsComponents';
import { thingtimeMessagesPageComponent } from '../thingtimeApp/messagesPageComponent';
import { thingtimeNotificationsPageComponent } from '../thingtimeApp/notificationsPageComponent';
import { thingtimeSchemasPageComponent } from '../thingtimeApp/schemasPageComponent';
import { thingtimeSearchPageComponent } from '../thingtimeApp/searchPageComponent';
import { thingtimeComponentsPageComponent } from '../thingtimeApp/componentsPageComponent';
import { thingtimeLopuPageComponent } from '../thingtimeApp/lopuPageComponent';
import { thingtimePasswordsPageComponent } from '../thingtimeApp/passwordsPageComponent';
import { thingtimeDocsPageComponent } from '../thingtimeApp/docsPageComponent';
import { THINGTIME_APP_KEY, THINGTIME_NAV_LABELS, THINGTIME_NAV_VARIANTS, thingtimeNavComponents, type ThingtimeNavVariant } from '../thingtimeApp/navComponents';
import { thingtimeSettingsComponent } from '../thingtimeApp/settingsComponent';
import { settingsPageKey, thingtimeSettingsPageComponents } from '../thingtimeApp/settingsPageComponents';
import { SETTINGS_TABS } from '../../components/Settings/settingsTabs';
import { THINGTIME_PROFILE_PAGE_KEY, THINGTIME_PROFILE_SECTIONS, profilePageBlocks } from '../thingtimeApp/profilePageComponent';
import { thingtimeThingsPageComponent } from '../thingtimeApp/thingsPageComponent';
import { thingtimeThingPageComponent } from '../thingtimeApp/thingPageComponent';
import { appLayoutBlocks } from '../thingtimeApp/appLayout';

type Css = Record<string, string>;

// Page structure uses plain `div` elements (the Builder's Column and Row are
// presets of a div), so every wrapper is an ordinary editable element.
const div = (ctx: DemoBlockCtx, name: string, css: Css, children: DemoBlock[]): DemoBlock => ({ id: ctx.id(name), type: 'element', tag: 'div', css, children });
const column = (ctx: DemoBlockCtx, name: string, children: DemoBlock[], css: Css = {}): DemoBlock => div(ctx, name, { display: 'flex', 'flex-direction': 'column', gap: '16px', ...css }, children);
const text = (ctx: DemoBlockCtx, name: string, tag: string, content: string, css: Css): DemoBlock => ({ id: ctx.id(name), type: 'element', tag, text: content, css });
const component = (ctx: DemoBlockCtx, refs: SuiteRefs, name: string, key: string): DemoBlock => ({ id: ctx.id(name), type: 'component', component: refs.component(key) });

const EYEBROW: Css = { margin: '0', 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)', 'font-size': '11px', 'letter-spacing': '0.12em', 'text-transform': 'uppercase', color: 'var(--tt-muted, #5e6070)' };
const HEADING: Css = { margin: '0', 'font-family': 'var(--tt-font-heading, system-ui, sans-serif)', 'line-height': '1.1', 'letter-spacing': '-0.02em', color: 'var(--tt-ink, #15151c)' };
const BODY: Css = { margin: '0', 'font-size': '16px', 'line-height': '1.5', color: 'var(--tt-text, #4a4a55)', 'max-width': '62ch' };
const PAGE: Css = { width: '100%', 'max-width': '980px', 'margin-inline': 'auto', padding: '24px 16px 96px', 'box-sizing': 'border-box', gap: '24px' };
const CARD: Css = { background: 'var(--tt-card, #fff)', border: '1px solid var(--tt-border, #e4e4eb)', 'border-radius': 'var(--tt-radius-xl, 18px)', padding: '20px', gap: '12px' };
const PILL: Css = { display: 'inline-flex', 'align-items': 'center', 'min-height': '44px', padding: '0 16px', 'border-radius': 'var(--tt-radius-pill, 999px)', 'font-weight': '600', 'font-size': '14px', 'text-decoration': 'none', cursor: 'pointer', 'white-space': 'nowrap' };

const navPageKey = (variant: ThingtimeNavVariant) => `nav-${variant}`;

/** One navigation style on the entry page: the live Component, then its two actions. */
const navCard = (ctx: DemoBlockCtx, refs: SuiteRefs, variant: ThingtimeNavVariant): DemoBlock =>
	column(
		ctx,
		`${variant}-card`,
		[
			text(ctx, `${variant}-name`, 'h2', THINGTIME_NAV_LABELS[variant].label, { ...HEADING, 'font-size': '24px' }),
			text(ctx, `${variant}-blurb`, 'p', THINGTIME_NAV_LABELS[variant].blurb, BODY),
			// The live Component, in a frame that plays the part of the screen.
			div(ctx, `${variant}-stage`, { 'border-radius': '14px', border: '1px solid var(--tt-border, #e4e4eb)', background: 'var(--tt-page-bg, #f4f4f7)', overflow: 'hidden', 'min-width': '0' }, [component(ctx, refs, `${variant}-live`, navPageKey(variant))]),
			div(ctx, `${variant}-actions`, { display: 'flex', 'flex-wrap': 'wrap', gap: '10px' }, [
				{
					id: ctx.id(`${variant}-use`),
					type: 'element',
					tag: 'button',
					text: `Use ${THINGTIME_NAV_LABELS[variant].label}`,
					props: { type: 'button', 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'command', name: 'preference.set', key: 'nav.variant', value: variant } },
					css: { ...PILL, border: '0', background: 'var(--tt-ink, #15151c)', color: 'var(--tt-card, #fff)' }
				},
				{
					id: ctx.id(`${variant}-open`),
					type: 'element',
					tag: 'a',
					text: 'Open its page',
					props: { href: `/p/${THINGTIME_APP_KEY}-${navPageKey(variant)}` },
					css: { ...PILL, border: '1px solid var(--tt-border, #e4e4eb)', color: 'var(--tt-ink, #15151c)' }
				}
			])
		],
		CARD
	);

export const thingtimeSuite: BehaviourSuite = {
	key: THINGTIME_APP_KEY,
	title: 'Thingtime',
	emoji: '🦄',
	tone: 'paper',
	description: 'Thingtime rebuilt in its own Builder: navigation styles, the drawer, the Thing page, the profile page, the Things library, the home feed, Messages, the notification history, the search page, the schemas page, the Components library, the Lopu page, the password manager, the docs home, every settings category and the appearance choices as editable Components.',
	story: [
		'Each navigation style is a Component made of ordinary blocks. Pick one in Settings, Appearance, then open its page in the Builder to change it.',
		'Controls send shell commands (drawer, search, Lopu, notifications, page menu), so a rebuilt bar does everything the classic one does.'
	],
	// Pages follow the viewer's theme, like the rest of Thingtime.
	app: { tagline: 'Thingtime, built in its own Builder', entry: 'home', background: 'var(--tt-page-bg, #fafafb)' },
	schemas: [],
	actions: [],
	data: [],
	components: [
		...THINGTIME_NAV_VARIANTS.map((variant) => {
			const definition = thingtimeNavComponents[variant];
			return { key: definition.key, name: definition.name, description: definition.description, args: [], render: () => definition.render };
		}),
		{ key: thingtimeDrawerComponent.key, name: thingtimeDrawerComponent.name, description: thingtimeDrawerComponent.description, args: [], render: () => thingtimeDrawerComponent.render },
		{ key: thingtimeThingPageComponent.key, name: thingtimeThingPageComponent.name, description: thingtimeThingPageComponent.description, args: [], render: () => thingtimeThingPageComponent.render },
		...THINGTIME_PROFILE_SECTIONS.map((definition) => ({ key: definition.key, name: definition.name, description: definition.description, args: [], render: () => definition.render })),
		{ key: thingtimeThingsPageComponent.key, name: thingtimeThingsPageComponent.name, description: thingtimeThingsPageComponent.description, args: [], render: () => thingtimeThingsPageComponent.render },
		{ key: thingtimeFeedPageComponent.key, name: thingtimeFeedPageComponent.name, description: thingtimeFeedPageComponent.description, args: [], render: () => thingtimeFeedPageComponent.render },
		{ key: thingtimeMessagesPageComponent.key, name: thingtimeMessagesPageComponent.name, description: thingtimeMessagesPageComponent.description, args: [], render: () => thingtimeMessagesPageComponent.render },
		{ key: thingtimeNotificationsPageComponent.key, name: thingtimeNotificationsPageComponent.name, description: thingtimeNotificationsPageComponent.description, args: [], render: () => thingtimeNotificationsPageComponent.render },
		{ key: thingtimeSearchPageComponent.key, name: thingtimeSearchPageComponent.name, description: thingtimeSearchPageComponent.description, args: [], render: () => thingtimeSearchPageComponent.render },
		{ key: thingtimeSchemasPageComponent.key, name: thingtimeSchemasPageComponent.name, description: thingtimeSchemasPageComponent.description, args: [], render: () => thingtimeSchemasPageComponent.render },
		{ key: thingtimeComponentsPageComponent.key, name: thingtimeComponentsPageComponent.name, description: thingtimeComponentsPageComponent.description, args: [], render: () => thingtimeComponentsPageComponent.render },
		{ key: thingtimeLopuPageComponent.key, name: thingtimeLopuPageComponent.name, description: thingtimeLopuPageComponent.description, args: [], render: () => thingtimeLopuPageComponent.render },
		{ key: thingtimePasswordsPageComponent.key, name: thingtimePasswordsPageComponent.name, description: thingtimePasswordsPageComponent.description, args: [], render: () => thingtimePasswordsPageComponent.render },
		{ key: thingtimeDocsPageComponent.key, name: thingtimeDocsPageComponent.name, description: thingtimeDocsPageComponent.description, args: [], render: () => thingtimeDocsPageComponent.render },
		...thingtimeFieldRowsComponents.map((definition) => ({ key: definition.key, name: definition.name, description: definition.description, args: [], render: () => definition.render })),
		...SETTINGS_TABS.map(({ id }) => {
			const definition = thingtimeSettingsPageComponents[id];
			return { key: definition.key, name: definition.name, description: definition.description, args: [], render: () => definition.render };
		}),
		{ key: thingtimeSettingsComponent.key, name: thingtimeSettingsComponent.name, description: thingtimeSettingsComponent.description, args: [], render: () => thingtimeSettingsComponent.render }
	],
	pages: [
		{
			key: 'home',
			name: 'Thingtime app',
			description: 'The Thingtime interface as Builder Components: navigation styles and appearance settings.',
			blocks: (ctx, refs) => [
				column(
					ctx,
					'page',
					[
						column(ctx, 'intro', [
							text(ctx, 'eyebrow', 'p', 'Thingtime app', EYEBROW),
							text(ctx, 'title', 'h1', 'Thingtime, built in its own Builder', { ...HEADING, 'font-size': 'clamp(32px, 6vw, 48px)' }),
							text(ctx, 'lede', 'p', 'The navigation and the appearance settings below are Components made of ordinary blocks. Choose a navigation style, then open its page in the Builder to change any part of it.', BODY)
						], { gap: '10px' }),
						component(ctx, refs, 'settings', 'settings'),
						...THINGTIME_NAV_VARIANTS.map((variant) => navCard(ctx, refs, variant))
					],
					PAGE
				)
			]
		},
		...THINGTIME_NAV_VARIANTS.map((variant) => ({
			key: navPageKey(variant),
			name: `${THINGTIME_NAV_LABELS[variant].label} navigation`,
			description: `The ${THINGTIME_NAV_LABELS[variant].label} navigation as the app shell draws it. Edit this page to change your navigation.`,
			blocks: (ctx: DemoBlockCtx, refs: SuiteRefs) => [component(ctx, refs, 'nav', navPageKey(variant))]
		})),
		{
			key: thingtimeDrawerComponent.key,
			name: 'Drawer',
			description: 'The drawer body as the app shell draws it inside the drawer panel and its hover preview. Edit this page to change your drawer.',
			blocks: (ctx, refs) => [component(ctx, refs, 'drawer', thingtimeDrawerComponent.key)]
		},
		{
			key: thingtimeThingPageComponent.key,
			name: 'Thing page',
			description: 'Every Thing page (/thing/…) as the app shell draws it. Edit this page to change how your Thing pages look.',
			blocks: (ctx, refs) => [component(ctx, refs, 'thing', thingtimeThingPageComponent.key)]
		},
		{
			key: THINGTIME_PROFILE_PAGE_KEY,
			name: 'Profile page',
			description: 'Every profile (/profile, /profile/…) as the app shell draws it: one block per section (page states, header, activity, composer, posts). Add your own blocks above, below or between them; they span the full width. Edit this page to change how profiles look to you.',
			blocks: (ctx, refs) => profilePageBlocks(ctx.id, refs.component) as DemoBlock[]
		},
		{
			key: 'app',
			name: 'App layout',
			description: 'The whole app as the root draws it: every host, the navigation, the page, the footer and the drawer, in order. Select a region and move it up or down, or add your own blocks beside them. Your layout applies in Builder Thingtime.',
			blocks: (ctx) => appLayoutBlocks(ctx.id) as DemoBlock[]
		},
		{
			key: thingtimeThingsPageComponent.key,
			name: 'Things page',
			description: 'The Things library (/things) as the app shell draws it. Edit this page to change how your Things page looks.',
			blocks: (ctx, refs) => [component(ctx, refs, 'things', thingtimeThingsPageComponent.key)]
		},
		{
			key: thingtimeFeedPageComponent.key,
			name: 'Feed page',
			description: 'The home feed (/feed) as the app shell draws it. Edit this page to change how your feed looks; each post stays the native post card.',
			blocks: (ctx, refs) => [component(ctx, refs, 'feed', thingtimeFeedPageComponent.key)]
		},
		{
			key: thingtimeMessagesPageComponent.key,
			name: 'Messages page',
			description: 'Messages (/messages) as the app shell draws it. Edit this page to change how Spaces and Chats look; the lists and conversations stay native.',
			blocks: (ctx, refs) => [component(ctx, refs, 'messages', thingtimeMessagesPageComponent.key)]
		},
		{
			key: thingtimeNotificationsPageComponent.key,
			name: 'Notifications page',
			description: 'The notification history (/notifications) as the app shell draws it. Edit this page to change how it looks; the search box, the type menu, the day fields and each notification stay native.',
			blocks: (ctx, refs) => [component(ctx, refs, 'notifications', thingtimeNotificationsPageComponent.key)]
		},
		{
			key: thingtimeSearchPageComponent.key,
			name: 'Search page',
			description: 'The search page (/search) as the app shell draws it. Edit this page to change how it looks; the query box, the menus, the filter rows and each result stay native.',
			blocks: (ctx, refs) => [component(ctx, refs, 'search', thingtimeSearchPageComponent.key)]
		},
		{
			key: thingtimeSchemasPageComponent.key,
			name: 'Schemas page',
			description: 'The schemas page (/schemas) as the app shell draws it. Edit this page to change how it looks; the query box, the Schema builder and each schema card stay native.',
			blocks: (ctx, refs) => [component(ctx, refs, 'schemas', thingtimeSchemasPageComponent.key)]
		},
		{
			key: thingtimeComponentsPageComponent.key,
			name: 'Components page',
			description: 'The Components library (/components) as the app shell draws it. Edit this page to change how it looks; the query box, the catalog importer and each component card stay native.',
			blocks: (ctx, refs) => [component(ctx, refs, 'components', thingtimeComponentsPageComponent.key)]
		},
		{
			key: thingtimeLopuPageComponent.key,
			name: 'Lopu page',
			description: 'The Lopu chat page (/lopu) as the app shell draws it. Edit this page to change how it looks; the conversations list and the chat itself stay native, and voice mode keeps its native page.',
			blocks: (ctx, refs) => [component(ctx, refs, 'lopu', thingtimeLopuPageComponent.key)]
		},
		{
			key: thingtimePasswordsPageComponent.key,
			name: 'Passwords page',
			description: 'The password manager (/passwords) as the app shell draws it. Edit this page to move its parts and add your own blocks; each part keeps its own layout, which you edit on /passwords itself, and no block here can read an entry.',
			blocks: (ctx, refs) => [component(ctx, refs, 'passwords', thingtimePasswordsPageComponent.key)]
		},
		{
			key: thingtimeDocsPageComponent.key,
			name: 'Docs home',
			description: 'The docs home (/docs) as the app shell draws it. Edit this page to change its cards, the Reference map and On this page; the docs navigation, the docs search and every other docs page stay native.',
			blocks: (ctx, refs) => [component(ctx, refs, 'docs', thingtimeDocsPageComponent.key)]
		},
		{
			key: thingtimeFieldsComponent.key,
			name: 'Field rows',
			description: 'The labelled rows of a password entry, reading and editing. Edit this page to change how your entries look; each value and its inputs stay native, so nothing here can read them.',
			blocks: (ctx, refs) => [component(ctx, refs, 'fields', thingtimeFieldsComponent.key)]
		},
		{
			key: thingtimeNestedComponent.key,
			name: 'Thing data rows',
			description: "A Thing's data as nested rows, wherever Thingtime shows or edits it. Edit this page to change how the rows look, for every field or for one schema, type or name; each value and its inputs stay native.",
			blocks: (ctx, refs) => [component(ctx, refs, 'nested', thingtimeNestedComponent.key)]
		},
		...SETTINGS_TABS.map(({ id, label }) => ({
			key: settingsPageKey(id),
			name: `Settings: ${label}`,
			description: `The ${label} settings (/settings/${id} and the settings popup) as the app shell draws them. Edit this page to change how they look; each section's controls stay native.`,
			blocks: (ctx: DemoBlockCtx, refs: SuiteRefs) => [component(ctx, refs, 'page', settingsPageKey(id))]
		})),
		{
			key: 'settings',
			name: 'Thingtime settings',
			description: 'Appearance settings built from editable blocks.',
			blocks: (ctx, refs) => [
				column(
					ctx,
					'page',
					[
						column(ctx, 'intro', [text(ctx, 'eyebrow', 'p', 'Thingtime app', EYEBROW), text(ctx, 'title', 'h1', 'Settings', { ...HEADING, 'font-size': 'clamp(32px, 6vw, 44px)' })], { gap: '10px' }),
						component(ctx, refs, 'settings', 'settings')
					],
					PAGE
				)
			]
		}
	]
};
