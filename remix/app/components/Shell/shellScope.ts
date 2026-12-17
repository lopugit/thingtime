import { DEFAULT_NAV_VARIANT, type NavVariant } from '../Nav/navVariant';

// The `shell` template scope: what an app-shell navbar needs to draw itself.
// Every field is plain data. Outside the app shell (a test, an embed, a
// server render) templates read DEFAULT_SHELL_SCOPE, so `{shell.*}` never
// resolves to undefined.

export type DrawerDirection = 'left' | 'right';

export type ShellScope = {
	path: string;
	// First path segment; '' at /.
	section: string;
	// Short name of the place (the page menu's subtitle), e.g. 'Builder'.
	place: string;
	title: string;
	mobile: boolean;
	electron: boolean;
	drawer: { open: boolean; direction: DrawerDirection };
	lopu: { open: boolean; available: boolean };
	notifications: { unread: number; hasUnread: boolean };
	account: { signedIn: boolean; name: string; initial: string; href: string };
	edit: { toggleable: boolean; active: boolean; editorAvailable: boolean; editorActive: boolean };
	preferences: { navVariant: NavVariant; themePreset: string; drawerDirection: DrawerDirection };
};

export const DEFAULT_SHELL_SCOPE: ShellScope = Object.freeze({
	path: '/',
	section: '',
	place: 'Thingtime',
	title: '',
	mobile: false,
	electron: false,
	drawer: { open: false, direction: 'left' },
	lopu: { open: false, available: false },
	notifications: { unread: 0, hasUnread: false },
	account: { signedIn: false, name: 'Login', initial: 'L', href: '/login' },
	edit: { toggleable: false, active: false, editorAvailable: false, editorActive: false },
	preferences: { navVariant: DEFAULT_NAV_VARIANT, themePreset: 'Thingtime', drawerDirection: 'left' }
}) as ShellScope;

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
	unread: number;
	// The signed-in (claimed) viewer's display name, or null when signed out.
	accountName: string | null;
	navVariant: NavVariant;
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
		drawer: { open: inputs.drawerOpen, direction: inputs.drawerDirection },
		lopu: { open: inputs.lopuOpen, available: inputs.lopuAvailable },
		notifications: { unread, hasUnread: unread > 0 },
		account: { signedIn, name: label, initial: Array.from(label)[0]?.toUpperCase() || '', href: signedIn ? '/profile' : '/login' },
		edit: shellEditState(inputs.path),
		preferences: { navVariant: inputs.navVariant, themePreset: inputs.themePreset, drawerDirection: inputs.drawerDirection }
	};
};
