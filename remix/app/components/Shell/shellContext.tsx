import React from 'react';

import { SETTINGS_PAGE_SLOT_NAMES } from '../Settings/settingsPageItems';
import { DEFAULT_SHELL_SCOPE, type ShellDrawerScope, type ShellScope } from './shellScope';

// The app shell publishes one `shell` scope for the whole window. Templates
// read it through a store rather than a context so a template that never
// mentions `shell` does not redraw when the drawer opens or a notification
// arrives: it keeps reading the frozen default.

let current: ShellScope = DEFAULT_SHELL_SCOPE;
let currentKey = '';
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const publishShellScope = (next: ShellScope | null): void => {
	const key = next ? JSON.stringify(next) : '';
	if (key === currentKey) return;
	currentKey = key;
	current = next || DEFAULT_SHELL_SCOPE;
	for (const listener of listeners) listener();
};

const readDefault = () => DEFAULT_SHELL_SCOPE;
const readCurrent = () => current;

// The drawer host fills `shell.drawer` for its own subtree only, so the
// navbar and pages keep the cheap defaults and do not redraw with the menu.
export const ShellDrawerScopeContext = React.createContext<ShellDrawerScope | null>(null);
// Likewise `shell.thing`, `shell.profile`, `shell.things`, `shell.feed`, `shell.messages`, `shell.notificationsPage`, `shell.searchPage`, `shell.schemasPage`, `shell.componentsPage`, `shell.lopuPage`, `shell.passwords`, `shell.docs`, `shell.settings`, `shell.fields` and `shell.nested`, filled by their page host only.
export type ShellPageScope = Partial<Pick<ShellScope, 'thing' | 'profile' | 'things' | 'feed' | 'messages' | 'notificationsPage' | 'searchPage' | 'schemasPage' | 'componentsPage' | 'lopuPage' | 'passwords' | 'docs' | 'settings' | 'fields' | 'nested'>>;
export const ShellPageScopeContext = React.createContext<ShellPageScope | null>(null);

/** The live `shell` scope; the default when `enabled` is false. */
export const useShellScope = (enabled = true): ShellScope => {
	const scope = React.useSyncExternalStore(subscribe, enabled ? readCurrent : readDefault, readDefault);
	const drawer = React.useContext(ShellDrawerScopeContext);
	const page = React.useContext(ShellPageScopeContext);
	return React.useMemo(() => (enabled && (drawer || page) ? { ...scope, ...(drawer ? { drawer } : {}), ...page } : scope), [enabled, drawer, page, scope]);
};

/** Whether a template refers to the `shell` scope at all. */
export const templateUsesShell = (render: unknown): boolean => {
	if (!render || typeof render !== 'object') return false;
	try {
		return /\bshell\b/.test(JSON.stringify(render));
	} catch {
		return false;
	}
};

// Shell slots: an authored element with data-user-shell-slot="<name>" draws the
// app shell's content for that slot in place of its own children, which stay
// the fallback. The content is the viewer's own (their saved navigation logo,
// their drawer items, their avatar), so it lives only in this context: never
// in a template scope or Action input. The drawer slots are provided only
// inside the drawer host (ShellDrawerHost.tsx), the thing-* slots only inside
// the Thing page's host, the profile-* slots only inside the profile page's,
// the things-* slots only inside the Things page's and the feed-* slots only
// inside the feed's (ShellPageHost.tsx). `icon` draws the app's Icon
// for the element's own data-user-icon, so the theme's icon style applies.
export const THING_PAGE_SLOT_NAMES = [
	'thing-fork',
	'thing-transfer',
	'thing-menu',
	'thing-metadata',
	'thing-storage',
	'thing-paths',
	'thing-file-location',
	'thing-attachment',
	'thing-file-preview',
	'thing-post',
	'thing-preview',
	'thing-data',
	'thing-scheduled',
	'thing-comments'
] as const;
export const PROFILE_PAGE_SLOT_NAMES = ['profile-banner', 'profile-avatar', 'profile-badges', 'profile-bio', 'profile-relationships', 'profile-heatmap', 'profile-filters', 'profile-composer', 'profile-posts'] as const;
export const THINGS_PAGE_SLOT_NAMES = ['things-settings', 'things-create', 'things-search', 'things-sort', 'things-group', 'things-breadcrumbs', 'things-tree', 'things-pinned', 'things-content'] as const;
// The feed's; `feed-post` repeats, one per post, keyed by data-user-shell-key.
export const FEED_PAGE_SLOT_NAMES = ['feed-algorithm', 'feed-filters', 'feed-local', 'feed-advanced', 'feed-composer', 'feed-memories', 'feed-post', 'feed-loading', 'feed-sentinel'] as const;
// Messages'; `messages-chat-photo` repeats inside Chats rows, keyed `<chat id>~1`
// or `~2`, `messages-chat-badges` beside a direct message's name in either list,
// keyed by chat, and `messages-section-menu` inside Spaces sections, keyed by section.
export const MESSAGES_PAGE_SLOT_NAMES = ['messages-lopu-toggle', 'messages-search', 'messages-search-results', 'messages-chat-photo', 'messages-chat-badges', 'messages-spaces-add', 'messages-space-settings', 'messages-section-menu', 'messages-conversation'] as const;
// The notification history's; the actor's badges and a rich-text body repeat, one per notification, keyed by data-user-shell-key.
export const NOTIFICATIONS_PAGE_SLOT_NAMES = ['notifications-search', 'notifications-type', 'notifications-since', 'notifications-until', 'notifications-row-badges', 'notifications-row-body'] as const;
// Whole native rows or lists, filled only for Builder pages saved before their
// row templates; the default pages draw each row's fields as blocks instead.
export const LEGACY_ROW_SLOT_NAMES = ['notifications-row', 'messages-list', 'schemas-card', 'components-card'] as const;
export const SEARCH_PAGE_SLOT_NAMES = ['search-query', 'search-mode', 'search-kind', 'search-sort', 'search-schema-find', 'search-filters', 'search-subspace', 'search-person', 'search-result'] as const;
// The schemas browse page's; the `schemas-card-*` parts repeat, one per schema card, keyed by data-user-shell-key.
export const SCHEMAS_PAGE_SLOT_NAMES = ['schemas-query', 'schemas-builder', 'schemas-sentinel', 'schemas-card-sample', 'schemas-card-reactions', 'schemas-card-library', 'schemas-card-fork'] as const;
// The Components library's. Each card is a row template; its live parts repeat,
// one per card, keyed by data-user-shell-key: the preview, the args and schema
// expanders, the emoji picker and the save-version panel.
export const COMPONENTS_PAGE_SLOT_NAMES = ['components-importer', 'components-query', 'components-sentinel', 'components-card-preview', 'components-card-editor', 'components-card-react', 'components-card-save'] as const;
// The Lopu page's chat mode: its conversations list and the chat itself.
export const LOPU_PAGE_SLOT_NAMES = ['lopu-conversations', 'lopu-chat'] as const;
// The password manager's, one per region. Each holds its own editable layouts.
export const PASSWORDS_PAGE_SLOT_NAMES = ['passwords-toolbar', 'passwords-setup', 'passwords-verification', 'passwords-passkey', 'passwords-vaults', 'passwords-vault-header', 'passwords-filters', 'passwords-list', 'passwords-status', 'passwords-editor'] as const;
// The field rows' (Thingtime/ThingFields.tsx, ThingNested.tsx): every saved value and every
// input that holds one. Most repeat, one per row, keyed by data-user-shell-key.
export const FIELDS_SLOT_NAMES = ['fields-leading', 'fields-title', 'fields-chips', 'fields-section', 'fields-value', 'fields-open', 'fields-label', 'fields-input', 'fields-detail'] as const;
export const NESTED_SLOT_NAMES = ['nested-root-type', 'nested-name', 'nested-value', 'nested-type'] as const;
export const SHELL_SLOT_NAMES = ['logo', 'icon', 'drawer-status', 'drawer-custom-top', 'drawer-custom-level', 'drawer-editor', 'account-avatar', ...THING_PAGE_SLOT_NAMES, ...PROFILE_PAGE_SLOT_NAMES, ...THINGS_PAGE_SLOT_NAMES, ...FEED_PAGE_SLOT_NAMES, ...MESSAGES_PAGE_SLOT_NAMES, ...NOTIFICATIONS_PAGE_SLOT_NAMES, ...LEGACY_ROW_SLOT_NAMES, ...SEARCH_PAGE_SLOT_NAMES, ...SCHEMAS_PAGE_SLOT_NAMES, ...COMPONENTS_PAGE_SLOT_NAMES, ...LOPU_PAGE_SLOT_NAMES, ...PASSWORDS_PAGE_SLOT_NAMES, ...FIELDS_SLOT_NAMES, ...NESTED_SLOT_NAMES, ...SETTINGS_PAGE_SLOT_NAMES] as const;
export type ShellSlotName = (typeof SHELL_SLOT_NAMES)[number];
/** A slot's content, or content drawn from the slot element's own rendered attributes. */
export type ShellSlotContent = React.ReactNode | ((element: Readonly<Record<string, unknown>>) => React.ReactNode);
export type ShellSlots = Partial<Record<ShellSlotName, ShellSlotContent>>;
export const NO_SHELL_SLOTS: ShellSlots = Object.freeze({});
export const ShellSlotContext = React.createContext<ShellSlots>(NO_SHELL_SLOTS);
/** On the wrapper around drawn slot content: page form gathering skips it. */
export const SHELL_SLOT_CONTENT_ATTRIBUTE = 'data-tt-shell-slot-content';

/** The shell's content for an authored slot name; undefined for an unknown name. */
export const shellSlotContent = (slots: ShellSlots, name: unknown, element: Readonly<Record<string, unknown>> = {}): React.ReactNode => {
	if (typeof name !== 'string' || !(SHELL_SLOT_NAMES as readonly string[]).includes(name)) return undefined;
	const content = slots[name as ShellSlotName];
	return typeof content === 'function' ? content(element) : content;
};

// Runs one `$ui` `command` input. Supplied by the app shell (ShellProvider).
export type ShellCommandRunner = (input: Record<string, unknown>, origin: Element | null, trusted: boolean) => void;

export const ShellCommandContext = React.createContext<ShellCommandRunner | null>(null);

// True only inside the app-shell navbar host when the navbar's definition is
// the code default, a system-seeded copy or the viewer's own saved page. It
// gates `preference.set`; every other command is a plain navigation gesture.
export const ShellTrustContext = React.createContext(false);

/** The `command` runner for this surface, with its trust level applied. */
export const useShellCommand = (): ((input: Record<string, unknown>, origin: Element | null) => void) | undefined => {
	const run = React.useContext(ShellCommandContext);
	const trusted = React.useContext(ShellTrustContext);
	return React.useMemo(() => (run ? (input: Record<string, unknown>, origin: Element | null) => run(input, origin, trusted) : undefined), [run, trusted]);
};
