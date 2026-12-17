import { DEFAULT_NAV_VARIANT, type InterfaceMode, type NavVariant } from '../Nav/navVariant';

// The `shell` template scope: what an app-shell navbar needs to draw itself.
// Every field is plain data. Outside the app shell (a test, an embed, a
// server render) templates read DEFAULT_SHELL_SCOPE, so `{shell.*}` never
// resolves to undefined.

export type DrawerDirection = 'left' | 'right';

export type ShellDrawerItem = { id: string; label: string; icon: string; href: string; selected: boolean; hasBadge: boolean; badge: string; busy: boolean };
export type ShellDrawerSubItem = { id: string; label: string; icon: string; href: string; active: boolean };

// The drawer body (Shell/shellDrawerScope.ts). Only the drawer host fills the
// menu fields; everywhere else they keep the empty defaults below.
export type ShellDrawerScope = {
	open: boolean;
	direction: DrawerDirection;
	variant: 'panel' | 'popup';
	// The top-level sections, filtered, ordered and limited by the viewer's settings.
	top: ShellDrawerItem[];
	// label: "More (3)" or "Less".
	more: { available: boolean; expanded: boolean; label: string };
	// The second level: where you are (separator '' for the first crumb, ' / ' after) and Back's target.
	level: { visible: boolean; id: string; nested: boolean; backId: string; crumbs: { id: string; label: string; current: boolean; separator: string }[] };
	sections: { key: string; label: string; grouped: boolean; expanded: boolean; items: ShellDrawerSubItem[] }[];
	// The page-layout Builder toggle (the panel only).
	builder: { available: boolean; active: boolean };
	// The footer account link, worded and linked as the native footer's.
	account: { label: string; href: string };
};

export const DEFAULT_SHELL_DRAWER: ShellDrawerScope = Object.freeze({
	open: false,
	direction: 'left',
	variant: 'panel',
	top: [],
	more: { available: false, expanded: false, label: '' },
	level: { visible: false, id: '', nested: false, backId: '', crumbs: [] },
	sections: [],
	builder: { available: false, active: false },
	account: { label: 'Log in', href: '/login' }
}) as ShellDrawerScope;

export type ShellScope = {
	path: string;
	// First path segment; '' at /.
	section: string;
	// Short name of the place (the page menu's subtitle), e.g. 'Builder'.
	place: string;
	title: string;
	mobile: boolean;
	electron: boolean;
	drawer: ShellDrawerScope;
	// busy: one of Lopu's turns is still running (the classic button's activity badge).
	lopu: { open: boolean; available: boolean; busy: boolean };
	// badge: the classic bell's badge text; label: its spoken name.
	notifications: { unread: number; hasUnread: boolean; badge: string; label: string };
	// open: the page menu opened through `page-menu.toggle` is showing.
	pageMenu: { open: boolean };
	account: { signedIn: boolean; name: string; initial: string; href: string };
	edit: { toggleable: boolean; active: boolean; editorAvailable: boolean; editorActive: boolean };
	preferences: { navVariant: NavVariant; interfaceMode: InterfaceMode; themePreset: string; drawerDirection: DrawerDirection };
};

export const DEFAULT_SHELL_SCOPE: ShellScope = Object.freeze({
	path: '/',
	section: '',
	place: 'Thingtime',
	title: '',
	mobile: false,
	electron: false,
	drawer: DEFAULT_SHELL_DRAWER,
	lopu: { open: false, available: false, busy: false },
	notifications: { unread: 0, hasUnread: false, badge: '', label: 'Notifications' },
	pageMenu: { open: false },
	account: { signedIn: false, name: 'Login', initial: 'L', href: '/login' },
	edit: { toggleable: false, active: false, editorAvailable: false, editorActive: false },
	preferences: { navVariant: DEFAULT_NAV_VARIANT, interfaceMode: 'native', themePreset: 'Thingtime', drawerDirection: 'left' }
}) as ShellScope;

/** The classic bell's badge text: '' at 0, the count, "9+" past nine. */
export const notificationsBadge = (unread: number): string => (unread > 9 ? '9+' : unread > 0 ? String(unread) : '');

/** The classic bell's spoken label, with the count when there is one. */
export const notificationsLabel = (unread: number): string => (unread > 0 ? `Notifications — ${unread} unread` : 'Notifications');

export const shellSection = (path: string): string => path.split('/').filter(Boolean)[0] || '';

// The classic navbar's 🎨 / 👀 rules (Nav.tsx), as data.
export const shellEditState = (path: string): ShellScope['edit'] => {
	const active = path.startsWith('/edit');
	return { toggleable: /^\/(things|edit|editor)\/.+/.test(path), active, editorAvailable: active, editorActive: path.startsWith('/editor') };
};

/** Where 🎨 goes: /things ⇄ /edit, /editor → /things, and a Thing URL page into
 * /edit when one is showing. Null when it does nothing here. */
export const shellEditTarget = (path: string, thingUrlPageVisible: boolean): string | null => {
	if (path.startsWith('/things')) return path.replace('/things', '/edit');
	if (path.startsWith('/editor')) return path.replace('/editor', '/things');
	if (path.startsWith('/edit')) return path.replace('/edit', '/things');
	return thingUrlPageVisible ? path.replace('/', '/edit/') : null;
};

/** Where 👀 goes: /edit ⇄ /editor. */
export const shellEditorTarget = (path: string): string | null => {
	if (path.startsWith('/editor')) return path.replace('/editor', '/edit');
	if (path.startsWith('/edit')) return path.replace('/edit', '/editor');
	return null;
};

export type ShellScopeInputs = {
	path: string;
	place: string;
	title: string;
	mobile: boolean;
	electron: boolean;
	drawerOpen: boolean;
	drawerDirection: DrawerDirection;
	lopuOpen: boolean;
	lopuAvailable: boolean;
	// One of Lopu's turns is still streaming or running in the background.
	lopuBusy: boolean;
	unread: number;
	pageMenuOpen: boolean;
	// The signed-in (claimed) viewer's display name, or null when signed out.
	accountName: string | null;
	navVariant: NavVariant;
	interfaceMode: InterfaceMode;
	themePreset: string;
};

export const buildShellScope = (inputs: ShellScopeInputs): ShellScope => {
	const unread = Number.isFinite(inputs.unread) && inputs.unread > 0 ? Math.floor(inputs.unread) : 0;
	const name = inputs.accountName?.trim() || '';
	const signedIn = inputs.accountName !== null;
	const label = signedIn ? name || 'Account' : 'Login';
	return {
		path: inputs.path,
		section: shellSection(inputs.path),
		place: inputs.place,
		title: inputs.title,
		mobile: inputs.mobile,
		electron: inputs.electron,
		drawer: { ...DEFAULT_SHELL_DRAWER, open: inputs.drawerOpen, direction: inputs.drawerDirection },
		// The classic badge sits on the Lopu button, which does not draw where Lopu is unavailable.
		lopu: { open: inputs.lopuOpen, available: inputs.lopuAvailable, busy: inputs.lopuAvailable && inputs.lopuBusy },
		notifications: { unread, hasUnread: unread > 0, badge: notificationsBadge(unread), label: notificationsLabel(unread) },
		pageMenu: { open: inputs.pageMenuOpen },
		account: { signedIn, name: label, initial: Array.from(label)[0]?.toUpperCase() || '', href: signedIn ? '/profile' : '/login' },
		edit: shellEditState(inputs.path),
		preferences: { navVariant: inputs.navVariant, interfaceMode: inputs.interfaceMode, themePreset: inputs.themePreset, drawerDirection: inputs.drawerDirection }
	};
};
