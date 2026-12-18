import type { ThingContextAction, ThingContextMenuModel, ThingContextSection } from '../Thingtime/ContextMenu/contextMenuModel';
import { NAV_VARIANTS, NAV_VARIANT_LABELS, isBuilderNavVariant, type NavPreference } from './navVariant';

// The navigation logo's page menu: what you can do on the page you are on.
// One pure model, built from the current route, the viewer and the actions
// the open page registered for itself (navPageActions.ts). Links are
// navigation hints only — every destination rechecks read/edit authority.

export type NavPageMenuContext = {
	pathname: string;
	search?: string;
	signedIn: boolean;
	username?: string | null;
	admin?: boolean;
	/** The current-page Builder (drawer footer toggle): is it switched on for this page? */
	pageBuilderActive?: boolean;
	/** The browser offers a native share sheet. */
	canShare?: boolean;
	/** Sections the open page registered (owner-only edits and other state the route cannot know). */
	registered?: ThingContextSection[];
	/** The interface mode and navbar; omitted in the desktop app, which always draws Classic. */
	navigation?: NavPreference | null;
};

type RouteMenu = {
	test: RegExp;
	/** Short name of the place, shown under the page title in the menu header. */
	place: string;
	actions?: (match: RegExpMatchArray, context: NavPageMenuContext, query: URLSearchParams) => ThingContextAction[];
};

const link = (id: string, label: string, icon: string, href: string, hint?: string): ThingContextAction => ({
	id,
	command: 'navigate',
	label,
	icon,
	href,
	...(hint ? { hint } : {})
});

const segment = (value: string) => encodeURIComponent(decodeURIComponent(value));

// First match wins, so specific routes sit above their prefixes.
const ROUTES: RouteMenu[] = [
	{
		test: /^\/builder\/demos(?:\/|$)/,
		place: 'Builder demos',
		actions: () => [link('builder-home', 'Your Builder pages', '🧱', '/builder'), link('builder-docs', 'Builder docs', '📖', '/builder/docs')]
	},
	{
		test: /^\/builder\/docs(?:\/|$)/,
		place: 'Builder docs',
		actions: () => [link('builder-home', 'Your Builder pages', '🧱', '/builder'), link('builder-demos', 'Browse demo pages', '✨', '/builder/demos')]
	},
	{
		test: /^\/builder\/?$/,
		place: 'Builder',
		actions: (_match, _context, query) => {
			const page = query.get('page');
			if (page) {
				return [
					link('open-live', 'Open live page', '🌐', `/p/${encodeURIComponent(page)}`, 'See it as visitors do'),
					link('builder-home', 'All Builder pages', '🧱', '/builder'),
					link('components', 'Component library', '🧩', '/components'),
					link('builder-docs', 'Builder docs', '📖', '/builder/docs')
				];
			}
			return [
				...(query.get('thing') || query.get('folder') || query.get('app') ? [link('builder-home', 'All Builder pages', '🧱', '/builder')] : []),
				link('builder-demos', 'Browse demo pages', '✨', '/builder/demos'),
				link('components', 'Component library', '🧩', '/components'),
				link('builder-docs', 'Builder docs', '📖', '/builder/docs')
			];
		}
	},
	// /p/:id — the page registers "Edit in Builder" itself, for its owner only.
	{ test: /^\/p\/[^/]+/, place: 'Live page', actions: () => [link('builder-home', 'Your Builder pages', '🧱', '/builder')] },
	// /things/<path> is a path in this browser's own Thingtime tree, not a saved
	// Thing id: its viewer may always edit it (the tree's own menu always offers
	// edit mode). Saved Things register their Edit (navThingEditSection).
	{
		test: /^\/things\/(.+)/,
		place: 'Thing',
		actions: (match) => [
			link('edit-thing', 'Edit this Thing', '🎨', `/edit/${match[1]}`),
			link('things-home', 'All Things', '📦', '/things')
		]
	},
	{
		test: /^\/edit\/(.+)/,
		place: 'Editing a Thing',
		actions: (match) => [
			link('view-thing', 'Done editing', '👀', `/things/${match[1]}`),
			link('raw-editor', 'Open the raw editor', '📐', `/editor/${match[1]}`)
		]
	},
	{
		test: /^\/editor\/(.+)/,
		place: 'Raw editor',
		actions: (match) => [link('visual-editor', 'Back to the visual editor', '🎨', `/edit/${match[1]}`), link('view-thing', 'Done editing', '👀', `/things/${match[1]}`)]
	},
	{ test: /^\/things\/?$/, place: 'Things', actions: () => [link('saved', 'Saved', '⭐', '/saved'), link('history', 'History', '⏰', '/history')] },
	{ test: /^\/(?:post|thing|media|t)\/[^/]+/, place: 'Thing', actions: () => [link('things-home', 'All Things', '📦', '/things')] },
	{
		test: /^\/profile(?:\/([^/]+))?\/?$/,
		place: 'Profile',
		actions: (match, context) => {
			const own = context.signedIn && (!match[1] || (!!context.username && decodeURIComponent(match[1]).toLowerCase() === context.username.toLowerCase()));
			return own ? [link('edit-profile', 'Edit your profile', '✏️', '/settings/profile'), link('account', 'Account settings', '👤', '/settings/account')] : [];
		}
	},
	{
		test: /^\/settings(?:\/|$)/,
		place: 'Settings',
		actions: () => [link('customise-logo', 'Customise this logo', '🎨', '/settings/appearance#nav-logo'), link('themes', 'Theme studio', '🌈', '/themes')]
	},
	{ test: /^\/themes(?:\/|$)/, place: 'Themes', actions: () => [link('theme-gallery', 'Theme gallery', '🖼️', '/themes/gallery'), link('appearance', 'Appearance settings', '⚙️', '/settings/appearance')] },
	{
		test: /^\/lopu(?:\/|$)/,
		place: 'Lopu',
		actions: () => [
			link('lopu-new', 'New chat', '➕', '/lopu'),
			link('lopu-tasks', 'Tasks', '✅', '/lopu/tasks'),
			link('lopu-voice', 'Voice', '🎵', '/lopu/voice'),
			link('lopu-settings', 'Lopu settings', '⚙️', '/settings/lopu')
		]
	},
	{ test: /^\/messages(?:\/|$)/, place: 'Messages', actions: () => [link('notification-settings', 'Notification settings', '⚙️', '/settings/notifications')] },
	{ test: /^\/notifications(?:\/|$)/, place: 'Notifications', actions: () => [link('notification-settings', 'Notification settings', '⚙️', '/settings/notifications')] },
	{
		test: /^\/s\/([^/]+)\/?$/,
		place: 'Subspace',
		actions: (match, context) => [
			link('all-subspaces', 'All subspaces', '👥', '/s'),
			...(context.signedIn ? [link('subspace-moderation', 'Moderation', '🔒', `/s/${segment(match[1])}/mod`, 'For moderators')] : [])
		]
	},
	{ test: /^\/s(?:\/|$)/, place: 'Subspaces' },
	{
		test: /^\/components\/([^/]+)\/?$/,
		place: 'Component',
		actions: (match) => [link('component-docs', 'Component docs', '📖', `/components/${segment(match[1])}/docs`), link('components', 'Component library', '🧩', '/components')]
	},
	{ test: /^\/components(?:\/|$)/, place: 'Components', actions: () => [link('builder-home', 'Your Builder pages', '🧱', '/builder')] },
	{ test: /^\/(?:schemas|actions)(?:\/|$)/, place: 'Library', actions: () => [link('components', 'Component library', '🧩', '/components'), link('api-docs', 'API reference', '📖', '/docs/api')] },
	{
		test: /^\/docs(?:\/|$)/,
		place: 'Docs',
		actions: () => [link('api-docs', 'API reference', '📖', '/docs/api'), link('design-system', 'Design system', '🎨', '/docs/design-system'), link('builder-docs', 'Builder docs', '🧱', '/builder/docs')]
	},
	{ test: /^\/passwords(?:\/|$)/, place: 'Password manager', actions: () => [link('password-settings', 'Password manager settings', '⚙️', '/settings/passwords')] },
	{ test: /^\/connections(?:\/|$)/, place: 'Connections', actions: () => [link('connection-settings', 'Connection settings', '⚙️', '/settings/connections')] },
	{ test: /^\/admin(?:\/|$)/, place: 'Admin' },
	{ test: /^\/(?:feed|explore|search|algorithms)(?:\/|$)/, place: 'Feed', actions: () => [link('explore', 'Explore', '🌍', '/explore'), link('algorithms', 'Feed algorithms', '🔮', '/algorithms'), link('saved', 'Saved', '⭐', '/saved')] },
	{ test: /^\/$/, place: 'Home', actions: (_match, context) => (context.signedIn ? [link('explore', 'Explore', '🌍', '/explore'), link('algorithms', 'Feed algorithms', '🔮', '/algorithms'), link('saved', 'Saved', '⭐', '/saved')] : [link('explore', 'Explore', '🌍', '/explore')]) }
];

/** Pages nobody edits a layout on: sign-in, pairing and consent screens, and live pages. */
const NO_PAGE_BUILDER = /^\/(?:login|register|reset-password|verify-email|authorize|invite|welcome|share|pair|watch|p)(?:\/|$)/;

export const navPagePlace = (pathname: string): string => ROUTES.find((route) => route.test.test(pathname))?.place || 'Thingtime';

/** The page menu's Edit for the Thing a page shows: the edit its own context
 * menu offers (an in-place editor, else its Builder), with that menu's command,
 * destination and gating. No edit there means no Edit here. */
export function navThingEditSection(model: ThingContextMenuModel | null | undefined): ThingContextSection | null {
	const actions = (model?.sections || []).flatMap((section) => section.actions);
	const edit = actions.find((action) => action.id === 'edit' && !action.disabled) || actions.find((action) => action.id === 'open-builder' && !!action.href);
	if (!edit) return null;
	return { id: 'thing-edit', actions: [{ ...edit, id: 'edit-thing', label: 'Edit', icon: '✏️', lucide: 'pen-line', hint: edit.id === 'edit' ? edit.hint : edit.label }] };
}

export function buildNavPageMenu(context: NavPageMenuContext): ThingContextMenuModel {
	const { pathname, signedIn } = context;
	const query = new URLSearchParams(context.search || '');
	const route = ROUTES.find((candidate) => candidate.test.test(pathname));
	const match = route ? pathname.match(route.test) : null;

	// Registered actions lead: the page itself knows them. The first
	// registration of an id wins, and a route action with the same id gives
	// way, so a page can replace a generic link.
	const taken = new Set<string>();
	const registered = (context.registered || [])
		.map((section) => ({ ...section, actions: section.actions.filter((action) => !taken.has(action.id) && !!taken.add(action.id)) }))
		.filter((section) => section.actions.length);
	const routeActions = (route?.actions && match ? route.actions(match, context, query) : []).filter(
		(action) => !taken.has(action.id) && (signedIn || !/^\/(?:settings|saved|history|lopu)(?:\/|$)/.test(action.href || ''))
	);

	const page: ThingContextAction[] = [
		// Browser history: a Builder navbar may not draw its own arrows, and on a
		// phone the menu is often the only Back control in reach.
		{ id: 'back', command: 'back', label: 'Back', icon: '←', lucide: 'arrow-left' },
		{ id: 'forward', command: 'forward', label: 'Forward', icon: '→', lucide: 'arrow-right' },
		{ id: 'copy-link', command: 'copy-link', label: 'Copy link to this page', icon: '🔗' },
		...(context.canShare ? [{ id: 'share', command: 'share', label: 'Share this page…', icon: '↗', lucide: 'share-2' }] : []),
		// A page open in the Builder editor (and a live page) is already a Builder
		// document; a second layout editor on top of it would only confuse.
		...(signedIn && !NO_PAGE_BUILDER.test(pathname) && !(pathname === '/builder' && query.get('page'))
			? [
					{
						id: 'page-builder',
						command: 'toggle-page-builder',
						label: context.pageBuilderActive ? 'Stop editing this page' : "Edit this page's layout",
						icon: '🧱',
						hint: context.pageBuilderActive ? 'Leave Builder mode' : 'Rearrange and restyle it with Builder blocks'
					}
			  ]
			: []),
		{ id: 'refresh', command: 'refresh', label: 'Refresh', icon: '🌀', lucide: 'rotate-cw' }
	];

	const thingtime: ThingContextAction[] = [
		...(pathname === '/' ? [] : [link('home', 'Home', '🦄', '/')]),
		{ id: 'search', command: 'open-search', label: 'Search everything', icon: '🔍' },
		...(signedIn && !/^\/settings(?:\/|$)/.test(pathname) ? [link('settings', 'Settings', '⚙️', '/settings'), link('customise-logo', 'Customise this logo', '🎨', '/settings/appearance#nav-logo')] : []),
		...(context.admin && !/^\/admin(?:\/|$)/.test(pathname) ? [link('admin', 'Admin', '🔒', '/admin')] : []),
		...(signedIn ? [] : [link('login', 'Log in', '🌈', '/login')])
	];

	// The interface switch and the navbar picker are two views of one
	// preference (useNavVariant): each hint names what the choice draws.
	const { navigation } = context;
	if (navigation) {
		thingtime.push(
			navigation.mode === 'native'
				? { id: 'toggle-interface-mode', command: 'toggle-interface-mode', label: 'Switch to Builder Thingtime', icon: '🧱', hint: `Uses ${NAV_VARIANT_LABELS[navigation.builderVariant]} navigation` }
				: { id: 'toggle-interface-mode', command: 'toggle-interface-mode', label: 'Switch to native Thingtime', icon: '⚛️', lucide: 'app-window', hint: `Uses Classic navigation. Keeps ${NAV_VARIANT_LABELS[navigation.variant]}` }
		);
	}
	const navigationActions: ThingContextAction[] = navigation
		? NAV_VARIANTS.map((variant) => ({
				id: `nav-variant-${variant}`,
				command: 'set-nav-variant',
				payload: variant,
				label: NAV_VARIANT_LABELS[variant],
				...(isBuilderNavVariant(variant) ? { icon: '🧱', hint: 'Builder Thingtime' } : { icon: '⚛️', lucide: 'app-window', hint: 'Native Thingtime' }),
				selected: variant === navigation.variant
		  }))
		: [];

	return {
		sections: [
			...registered,
			...(routeActions.length ? [{ id: 'route', actions: routeActions }] : []),
			{ id: 'page', label: 'This page', actions: page },
			{ id: 'thingtime', label: 'Thingtime', actions: thingtime },
			...(navigationActions.length ? [{ id: 'navigation', label: 'Navigation', actions: navigationActions }] : [])
		]
	};
}
