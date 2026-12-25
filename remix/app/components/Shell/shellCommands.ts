import { BUILTIN_THEMES } from '~/theme/tokens';
import { INTERFACE_MODES, NAV_VARIANTS } from '../Nav/navVariant';

// The closed registry behind the `$ui` op `command`. A template names one of
// these; the app shell supplies the handler. There is no way to name a route,
// a function or a URL: an unknown name only shows a notice.
export const SHELL_COMMANDS = [
	'drawer.toggle',
	'history.back',
	'history.forward',
	'page.reload',
	'search.open',
	'lopu.toggle',
	'home.open',
	'edit.toggle',
	'editor.toggle',
	'notifications.toggle',
	'page-menu.toggle',
	'preference.set',
	// The drawer body (Shell/ShellDrawerHost.tsx). They run only inside the
	// drawer, which knows its surface (panel or hover popup); elsewhere they
	// show the "not available here" notice.
	'drawer.open-item',
	'drawer.select',
	'drawer.group.toggle',
	'drawer.more.toggle',
	'drawer.reorder',
	'settings.open',
	'account.open',
	'page-builder.toggle',
	// The Thing page (Shell/ShellPageHost.tsx). `thing.go` names a place
	// the page already links to (back, page, post), never a URL.
	'thing.copy',
	'thing.retry',
	'thing.view.toggle',
	'thing.go',
	// The profile page: edit, log out, resend the verification email, share,
	// wear or open the owner's theme, the search filters, and its links.
	'profile.edit',
	'profile.logout',
	'profile.resend',
	'profile.share',
	'profile.theme',
	'profile.filters.toggle',
	'profile.go',
	// The Things library. Each names one of the page's own choices (a view, a
	// kind, a selection action, a place it already links to), never a URL.
	'things.archive.toggle',
	'things.import',
	'things.paste',
	'things.download',
	'things.download.folder',
	'things.view',
	'things.display',
	'things.kind',
	'things.clipboard.clear',
	'things.selection',
	'things.more',
	'things.go',
	// The home feed. Each names one of the feed's own controls, never a URL.
	'feed.shared.branch',
	'feed.shared.dismiss',
	'feed.tag.clear',
	'feed.scope.toggle',
	'feed.more',
	// Messages: Spaces or Chats ({mode}), the AI apps dialog, a conversation or
	// channel ({id}), Message requests and New group; in Spaces a community
	// ({id}), a section folding ({id}), Add channel, New message, and Create or
	// Join a community.
	'messages.mode',
	'messages.ai',
	'messages.open',
	'messages.requests',
	'messages.new-group',
	'messages.community',
	'messages.section',
	'messages.add-channel',
	'messages.new-dm',
	'messages.create-community',
	'messages.join-community',
	// The notification history: a category chip ({category}), Unread only, Reset
	// filters, Mark all read, Retry, Load older, Settings and Log in.
	'notifications.category',
	'notifications.unread',
	'notifications.reset',
	'notifications.read-all',
	'notifications.retry',
	'notifications.more',
	'notifications.open',
	// Don't show again, on one notification ({id}).
	'notifications.turn-off',
	'notifications.settings',
	'notifications.login',
	'search.submit',
	'search.add-filter',
	'search.schemas',
	'search.clear',
	'search.schema-sort',
	'search.schema',
	'search.schemas-more',
	'search.open-schemas',
	'search.view',
	'search.more',
	// The schemas browse page: search, the view, sort and show pills, open
	// the Schema builder, the reference docs and Load more; on a card (`id`),
	// open its page, show every field, create a thing and search things.
	'schemas.submit',
	'schemas.view',
	'schemas.sort',
	'schemas.show',
	'schemas.create',
	'schemas.docs',
	'schemas.more',
	'schemas.open',
	'schemas.fields',
	'schemas.create-thing',
	'schemas.search-things',
	// The Components library: search, the Schemas button, the library, view,
	// sort and show pills, and Load more.
	'components.submit',
	'components.schemas',
	'components.lib',
	'components.view',
	'components.sort',
	'components.scope',
	'components.more',
	// One card ({id}, its key): show a design ({design}), toggle a reaction
	// ({token}), add to or remove from the library, open the save-version panel.
	'components.design',
	'components.react',
	'components.library',
	'components.version',
	// The Lopu page: Chat or Voice ({mode}), show or hide the conversations
	// column, open the conversations sheet (mobile), Sign in and Create an account.
	'lopu.mode',
	'lopu.sidebar',
	'lopu.conversations',
	'lopu.login',
	'lopu.register',
	'settings.tab',
	'settings.login',
	'settings.switch',
	// Field rows, for the row ({id}) or section ({section}) named: copy, show or
	// hide, the move and type menu, remove, switch a structured value's editor,
	// add a field or a section, and a dropped row. They change only the open
	// draft, never while it is read only.
	'fields.copy',
	'fields.reveal',
	'fields.menu',
	'fields.remove',
	'fields.json',
	'fields.add',
	'fields.add-section',
	'fields.reorder',
	// A Thing's nested rows: open or close one, its menu, add a field or item, and the toolbar.
	'nested.toggle',
	'nested.menu',
	'nested.add',
	'nested.indent',
	'nested.expand',
	'nested.collapse'
] as const;

export type ShellCommandName = (typeof SHELL_COMMANDS)[number];

export type ShellHandledCommand = Exclude<ShellCommandName, 'preference.set'>;

export type ShellCommandContext = { input: Record<string, unknown>; origin: Element | null };

export type ShellCommandHandler = (context: ShellCommandContext) => void;

export type ShellCommandHandlers = Partial<Record<ShellHandledCommand, ShellCommandHandler>>;

// The profile commands another person's page may run; edit, log out and resend act on the viewer's own account.
const VISITOR_PROFILE_COMMANDS = ['profile.share', 'profile.theme', 'profile.filters.toggle', 'profile.go'] as const;

export const visitorProfileHandlers = (handlers: ShellCommandHandlers): ShellCommandHandlers =>
	Object.fromEntries(VISITOR_PROFILE_COMMANDS.flatMap((name) => (handlers[name] ? [[name, handlers[name]]] : [])));

export const isShellCommandName = (value: unknown): value is ShellCommandName => typeof value === 'string' && (SHELL_COMMANDS as readonly string[]).includes(value);

// Preferences a navbar may change, each with the only values it accepts. They
// are the viewer's own display choices; nothing here reaches account data.
export const SHELL_PREFERENCES = {
	'nav.variant': NAV_VARIANTS as readonly string[],
	'interface.mode': INTERFACE_MODES as readonly string[],
	'theme.preset': BUILTIN_THEMES.map((theme) => theme.name),
	'drawer.direction': ['left', 'right']
} as const satisfies Record<string, readonly string[]>;

export type ShellPreferenceKey = keyof typeof SHELL_PREFERENCES;

export const isShellPreferenceKey = (value: unknown): value is ShellPreferenceKey => typeof value === 'string' && Object.prototype.hasOwnProperty.call(SHELL_PREFERENCES, value);

export type ShellPreferenceCheck = { ok: true; key: ShellPreferenceKey; value: string } | { ok: false; reason: 'key' | 'value' };

export const checkShellPreference = (key: unknown, value: unknown): ShellPreferenceCheck => {
	if (!isShellPreferenceKey(key)) return { ok: false, reason: 'key' };
	if (typeof value !== 'string' || !(SHELL_PREFERENCES[key] as readonly string[]).includes(value)) return { ok: false, reason: 'value' };
	return { ok: true, key, value };
};

export type ShellNotice = { title: string; description?: string; status: 'info' | 'error' };

export type ShellCommandTools = {
	handlers: ShellCommandHandlers;
	setPreference: (key: ShellPreferenceKey, value: string) => void;
	// True only on a surface whose definition the viewer can rely on: the
	// code-defined navbar, a system-seeded copy or the viewer's own saved page.
	trusted: boolean;
	notify: (notice: ShellNotice) => void;
};

export type ShellCommandOutcome = 'ran' | 'unknown' | 'unavailable' | 'refused' | 'invalid';

/** Run one `{op:'command', name, ...}` input. Every outcome other than `ran`
 * shows exactly one notice and changes nothing. */
export const runShellCommand = (input: Record<string, unknown>, origin: Element | null, tools: ShellCommandTools): ShellCommandOutcome => {
	const name = input.name;
	if (!isShellCommandName(name)) {
		tools.notify({ title: 'Unknown command', description: typeof name === 'string' && name ? `“${name.slice(0, 60)}” is not an app command.` : 'This control names no app command.', status: 'info' });
		return 'unknown';
	}
	if (name === 'preference.set') {
		if (!tools.trusted) {
			tools.notify({ title: 'Preference not changed', description: 'Only your own navbar or the built-in one can change your preferences.', status: 'info' });
			return 'refused';
		}
		const check = checkShellPreference(input.key, input.value);
		if (check.ok === false) {
			tools.notify({ title: 'Preference not changed', description: check.reason === 'key' ? 'That preference cannot be set from a page.' : 'That value is not one of the allowed choices.', status: 'info' });
			return 'invalid';
		}
		tools.setPreference(check.key, check.value);
		return 'ran';
	}
	const handler = tools.handlers[name];
	if (!handler) {
		tools.notify({ title: 'Command unavailable', description: 'This command is not available here.', status: 'info' });
		return 'unavailable';
	}
	handler({ input, origin });
	return 'ran';
};
