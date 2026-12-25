import { DEFAULT_NAV_VARIANT, type InterfaceMode, type NavVariant } from '../Nav/navVariant';
import { SETTINGS_PAGE_ITEMS, hasSettingRows, settingRowsLayout, settingsHairlines } from '../Settings/settingsPageItems';
import { settingRowFields, type ShellSettingsRow } from '../Settings/settingsRows';
import { SETTINGS_TABS, settingsTabHref } from '../Settings/settingsTabs';
import { DEFAULT_SHELL_FIELDS, DEFAULT_SHELL_NESTED, type ShellFieldsScope, type ShellNestedScope } from './shellFieldRowsScope';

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

// The Thing page (/thing/:id, Shell/ShellPageHost.tsx). Only its page host
// fills it, from what the native page shows. The Thing's own data, its link
// key and the native panels never enter it: they are slots.
export const THING_PAGE_PARTS = ['fork', 'transfer', 'menu', 'metadata', 'storage', 'paths', 'fileLocation', 'attachment', 'filePreview', 'post', 'preview', 'data', 'scheduled', 'comments'] as const;
export type ThingPagePart = (typeof THING_PAGE_PARTS)[number];

export type ShellThingScope = {
	// The eyebrow's kind ('Thing' until one loads) and the page heading.
	kind: string;
	title: string;
	back: { href: string; label: string };
	// Nothing to show yet: the first load is still running.
	loading: boolean;
	error: { visible: boolean; heading: string; message: string };
	// A Thing is loaded: the summary card shows.
	ready: boolean;
	name: string;
	id: string;
	author: string;
	hasAuthor: boolean;
	kinds: { id: string; label: string }[];
	audience: { visible: boolean; text: string };
	owner: boolean;
	seeded: boolean;
	open: { visible: boolean; href: string; label: string };
	views: { visible: boolean; description: string; preview: { available: boolean; on: boolean; label: string }; data: { on: boolean } };
	// The preview is on: sections take the page width (up to 920px each) and a
	// Webpage's own preview takes the full width.
	wide: boolean;
	preview: { heading: string; note: string; hasNote: boolean; fullWidth: boolean };
	post: { href: string };
	// Which native parts have something to show.
	has: Record<ThingPagePart, boolean>;
};

export const DEFAULT_SHELL_THING: ShellThingScope = Object.freeze({
	kind: 'Thing',
	title: 'Thing',
	back: { href: '/', label: 'Back' },
	loading: false,
	error: { visible: false, heading: '', message: '' },
	ready: false,
	name: '',
	id: '',
	author: '',
	hasAuthor: false,
	kinds: [],
	audience: { visible: false, text: '' },
	owner: false,
	seeded: false,
	open: { visible: false, href: '', label: '' },
	views: { visible: false, description: '', preview: { available: false, on: false, label: 'Rendered preview' }, data: { on: false } },
	wide: false,
	preview: { heading: 'Rendered preview', note: '', hasNote: false, fullWidth: false },
	post: { href: '' },
	has: Object.fromEntries(THING_PAGE_PARTS.map((part) => [part, false])) as Record<ThingPagePart, boolean>
}) as ShellThingScope;

// What the Builder canvas shows while the Thing page is being edited, so every
// section the page can show is there to select. Never used on a real page.
export const EXAMPLE_SHELL_THING: ShellThingScope = Object.freeze({
	...DEFAULT_SHELL_THING,
	kind: 'folder',
	title: 'Example Thing',
	back: { href: '/', label: 'Back to feed' },
	ready: true,
	name: 'Example Thing',
	id: '00000000-0000-4000-8000-000000000000',
	author: 'you',
	hasAuthor: true,
	kinds: [{ id: 'folder', label: 'folder' }],
	audience: { visible: true, text: '🔒 only the author can see this thing' },
	owner: true,
	open: { visible: true, href: '/', label: 'Open page' },
	views: { visible: true, description: 'Choose the human-friendly preview, the raw Thing data, or both.', preview: { available: true, on: true, label: 'Rendered preview' }, data: { on: true } },
	wide: true,
	preview: { heading: 'Rendered preview', note: 'How this Thing looks on its own.', hasNote: true, fullWidth: false },
	has: { ...DEFAULT_SHELL_THING.has, preview: true, data: true }
}) as ShellThingScope;

// The profile page (/profile, /profile/:username; Shell/ShellPageHost.tsx).
// Only its page host fills it. The banner, picture, badges, bio, relationship counts,
// activity, search filters, composer and posts are slots.
export const PROFILE_PAGE_PARTS = ['banner', 'avatar', 'badges', 'bio', 'relationships', 'heatmap', 'filters', 'composer', 'posts'] as const;
export type ProfilePagePart = (typeof PROFILE_PAGE_PARTS)[number];

export type ShellProfileScope = {
	// Exactly one is true: signed out with no username, no such profile, still
	// loading someone else's profile, or a profile to show.
	anonymous: boolean;
	missing: boolean;
	loading: boolean;
	ready: boolean;
	// The username asked for (the not-found text).
	username: string;
	name: string;
	identity: string;
	// The owner's email line, when they show it.
	email: { visible: boolean; text: string };
	// Your own profile with no bio yet.
	bioPlaceholder: boolean;
	meta: { visible: boolean; text: string };
	share: boolean;
	// The owner's public theme chip.
	worn: { visible: boolean; label: string; title: string };
	// Your own temporary profile (log in or create an account) or your own profile.
	claim: { visible: boolean; label: string };
	self: boolean;
	resend: boolean;
	filters: { visible: boolean; open: boolean; active: boolean; label: string };
	has: Record<ProfilePagePart, boolean>;
};

export const DEFAULT_SHELL_PROFILE: ShellProfileScope = Object.freeze({
	anonymous: false,
	missing: false,
	loading: false,
	ready: false,
	username: '',
	name: '',
	identity: '',
	email: { visible: false, text: '' },
	bioPlaceholder: false,
	meta: { visible: false, text: '' },
	share: false,
	worn: { visible: false, label: '', title: '' },
	claim: { visible: false, label: '' },
	self: false,
	resend: false,
	filters: { visible: false, open: false, active: false, label: 'Advanced 🔬' },
	has: Object.fromEntries(PROFILE_PAGE_PARTS.map((part) => [part, false])) as Record<ProfilePagePart, boolean>
}) as ShellProfileScope;

// What the Builder canvas shows while the profile page is being edited.
export const EXAMPLE_SHELL_PROFILE: ShellProfileScope = Object.freeze({
	...DEFAULT_SHELL_PROFILE,
	ready: true,
	username: 'you',
	name: 'Example person',
	identity: '@you',
	email: { visible: true, text: 'you@example.com ✅' },
	bioPlaceholder: true,
	meta: { visible: true, text: 'Joined December 2026 · 3 posts' },
	share: true,
	worn: { visible: true, label: 'Wearing "Midnight" 🌈', title: 'Your active theme — open the Theme Studio' },
	self: true,
	resend: true,
	filters: { visible: true, open: false, active: false, label: 'Advanced 🔬' },
	// Each native part draws its example on the canvas (no bio: the placeholder line shows; the filters start closed).
	has: { ...DEFAULT_SHELL_PROFILE.has, banner: true, avatar: true, relationships: true, heatmap: true, composer: true, posts: true }
}) as ShellProfileScope;

// The Things library (/things; Shell/ShellPageHost.tsx). Only its page host
// fills it. The menus, the search box, the breadcrumbs, the folder tree, the
// pinned Things and the Things themselves are slots.
export const THINGS_PAGE_PARTS = ['settings', 'create', 'search', 'sort', 'group', 'breadcrumbs', 'tree', 'pinned', 'content'] as const;
export type ThingsPagePart = (typeof THINGS_PAGE_PARTS)[number];

export type ShellThingsScope = {
	title: string;
	// The Archived ⇄ Active Things toggle; busy while the archive loads or changes.
	archive: { visible: boolean; on: boolean; label: string };
	busy: { visible: boolean; label: string };
	// Signed in: Import and Paste (not in the archive), Download (a selection).
	transfer: { import: boolean; paste: boolean; download: boolean };
	// Every stored file in the open folder as one ZIP.
	folderArchive: { visible: boolean; label: string };
	view: { grid: boolean; list: boolean; columns: boolean; columnsAvailable: boolean };
	display: { names: boolean; previews: boolean };
	kinds: { id: string; label: string; active: boolean }[];
	// Cut or copied Things waiting to be pasted here.
	clipboard: { visible: boolean; label: string };
	selection: { visible: boolean; label: string };
	mail: boolean;
	search: { active: boolean; status: string };
	loading: { visible: boolean; text: string };
	empty: { visible: boolean; icon: string; text: string };
	more: { visible: boolean; label: string };
	has: Record<ThingsPagePart, boolean>;
};

export const DEFAULT_SHELL_THINGS: ShellThingsScope = Object.freeze({
	title: '',
	archive: { visible: false, on: false, label: '' },
	busy: { visible: false, label: '' },
	transfer: { import: false, paste: false, download: false },
	folderArchive: { visible: false, label: '' },
	view: { grid: false, list: false, columns: false, columnsAvailable: false },
	display: { names: false, previews: false },
	kinds: [],
	clipboard: { visible: false, label: '' },
	selection: { visible: false, label: '' },
	mail: false,
	search: { active: false, status: '' },
	loading: { visible: false, text: '' },
	empty: { visible: false, icon: '', text: '' },
	more: { visible: false, label: '' },
	has: Object.fromEntries(THINGS_PAGE_PARTS.map((part) => [part, false])) as Record<ThingsPagePart, boolean>
}) as ShellThingsScope;

// What the Builder canvas shows while the Things page is being edited: every
// control and message the page can show, so each one is there to select.
export const EXAMPLE_SHELL_THINGS: ShellThingsScope = Object.freeze({
	...DEFAULT_SHELL_THINGS,
	title: 'Things',
	archive: { visible: true, on: false, label: 'Archived' },
	busy: { visible: true, label: 'Loading Things' },
	transfer: { import: true, paste: true, download: true },
	folderArchive: { visible: true, label: 'Download all (3 files · 2 MB)' },
	view: { grid: true, list: false, columns: false, columnsAvailable: true },
	display: { names: true, previews: false },
	kinds: [
		{ id: 'all', label: '🌀 All', active: true },
		{ id: 'folder', label: '📁 Folders', active: false },
		{ id: 'attachment', label: '💾 Files', active: false }
	],
	clipboard: { visible: true, label: '📥 Paste 2 here' },
	selection: { visible: true, label: '2 selected' },
	mail: true,
	search: { active: true, status: '3 results across your things and computers' },
	loading: { visible: true, text: 'Loading your things… 🌀' },
	empty: { visible: true, icon: '🪺', text: 'Nothing here yet — create something with New ✨' },
	more: { visible: true, label: 'Load more' }
}) as ShellThingsScope;

// The home feed (/feed; Shell/ShellPageHost.tsx). Only its page host fills it.
// The algorithm and filter menus, the location and advanced panels, the
// composer, memories, loading cards, the scroll sentinel and each post are slots.
export const FEED_PAGE_PARTS = ['algorithm', 'filters', 'local', 'advanced', 'composer', 'memories', 'loading'] as const;
export type FeedPagePart = (typeof FEED_PAGE_PARTS)[number];

export type ShellFeedScope = {
	// Which feed this is, e.g. "Thingtime · Fresh things first ⏱️".
	eyebrow: string;
	// A shared feed brain (?algorithm=) the viewer can branch.
	shared: { visible: boolean; intro: string; name: string; trained: string; busy: boolean };
	// A tag feed (?tag=).
	tag: { visible: boolean; intro: string; tag: string };
	// The 🪐 My subspaces chip.
	scope: { on: boolean; disabled: boolean; title: string };
	// The posts in order; each one draws in its own `feed-post` slot.
	posts: { id: string }[];
	empty: { visible: boolean; text: string };
	more: boolean;
	has: Record<FeedPagePart, boolean>;
};

export const DEFAULT_SHELL_FEED: ShellFeedScope = Object.freeze({
	eyebrow: '',
	shared: { visible: false, intro: '', name: '', trained: '', busy: false },
	tag: { visible: false, intro: '', tag: '' },
	scope: { on: false, disabled: false, title: '' },
	posts: [],
	empty: { visible: false, text: '' },
	more: false,
	has: Object.fromEntries(FEED_PAGE_PARTS.map((part) => [part, false])) as Record<FeedPagePart, boolean>
}) as ShellFeedScope;

// What the Builder canvas shows while the feed is being edited: every banner,
// control and message the page can show, so each one is there to select.
export const EXAMPLE_SHELL_FEED: ShellFeedScope = Object.freeze({
	...DEFAULT_SHELL_FEED,
	eyebrow: 'Thingtime · Fresh things first ⏱️',
	shared: { visible: true, intro: '@someone shared their feed brain', name: '“Cosy” 🧠', trained: ' — trained on 1,234 scrolls', busy: false },
	tag: { visible: true, intro: 'Posts tagged', tag: '#gardening' },
	scope: { on: false, disabled: false, title: 'Only posts from the subspaces you belong to' },
	posts: [{ id: 'example-post-1' }, { id: 'example-post-2' }],
	empty: { visible: true, text: 'Nothing here yet — be the first to post ✨' },
	more: true,
	// Each native part shows its label in the canvas, so it can be selected and moved.
	has: Object.fromEntries(FEED_PAGE_PARTS.map((part) => [part, true])) as Record<FeedPagePart, boolean>
}) as ShellFeedScope;

// The Messenger (/messages; Messenger/MessengerPage.tsx). Only its page host
// fills it. The Show Lopu chats switch, the people search box and its results,
// the Spaces menus and the open conversation (or message requests) are slots;
// the Chats and Spaces lists draw each conversation and channel as a row
// template.
export const MESSAGES_PAGE_PARTS = ['lopuToggle', 'search', 'results', 'spacesAdd', 'spaceSettings', 'conversation'] as const;
// The whole native list, still filled for pages saved before the row templates.
export const LEGACY_MESSAGES_PAGE_PARTS = ['list'] as const;
export type MessagesPagePart = (typeof MESSAGES_PAGE_PARTS)[number] | (typeof LEGACY_MESSAGES_PAGE_PARTS)[number];

// One conversation in the Chats list (Messenger/chatRowFields.ts), drawn by the
// page's row template one field per block.
export type ShellChatRow = {
	id: string;
	// "👥 Ada, Bo" for an unnamed group, else the chat's name.
	name: string;
	// The other person in a direct message, whose badges follow the name; '' otherwise.
	personId: string;
	// "5m" since the last message ('' with none).
	time: string;
	// "Ada: see you at 6", "Message deleted", "· activity ·" or "Say hi 👋".
	preview: string;
	muted: boolean;
	unread: boolean;
	// The open conversation.
	active: boolean;
	// The avatar: a ChatGPT, Claude or Lopu disc ('source'), one person, two
	// people overlapping, or an empty disc showing `glyph` ('none').
	avatar: 'source' | 'one' | 'two' | 'none';
	source: '' | 'lopu' | 'chatgpt' | 'claude';
	glyph: string;
	sourceLabel: string;
	// Each person shows their photo (a native slot keyed `<id>~1` or `<id>~2`,
	// because a photo keeps its own crop) or their first letter.
	firstPhoto: boolean;
	firstLetter: string;
	secondPhoto: boolean;
	secondLetter: string;
};

export type ShellChatsScope = {
	// Unread message requests ('' for none).
	requests: string;
	rows: ShellChatRow[];
	empty: boolean;
};

// One channel or direct message in the Spaces list (Messenger/spaceRowFields.ts).
export type ShellSpaceRow = {
	id: string;
	// "#" before a channel's name ('' for a direct message).
	prefix: string;
	// The channel's name, or "👥 Ada, Bo" / "🦄 Lopu" for a direct message.
	name: string;
	// The other person in a direct message, whose badges follow the name; '' otherwise.
	personId: string;
	// Unread messages: "3", "99+" or '' for none.
	unread: string;
	// The open conversation.
	active: boolean;
};

export type ShellSpaceSection = {
	// The section's id, or "root" for the Channels section after the others.
	id: string;
	name: string;
	// Unfolded: its channels show.
	open: boolean;
	// Has a ⋯ menu (Rename section, Add channel here): an admin's own section.
	menu: boolean;
	channels: ShellSpaceRow[];
};

export type ShellSpacesScope = {
	// The community switcher: each community's first two letters.
	communities: { id: string; name: string; initials: string; active: boolean }[];
	// The community on show; Add channel shows unless an AI app runs it.
	community: { visible: boolean; name: string; addChannel: boolean };
	sections: ShellSpaceSection[];
	// No communities yet: Create or Join one.
	empty: boolean;
	dms: ShellSpaceRow[];
};

export type ShellMessagesScope = {
	// 'slack' (Spaces) or 'messenger' (Chats).
	mode: 'slack' | 'messenger';
	// What shows: on a phone the list and the conversation take turns, and the
	// list draws Chats or Spaces.
	show: { list: boolean; conversation: boolean; chats: boolean; spaces: boolean };
	// Nothing open yet.
	empty: { visible: boolean; icon: string; text: string };
	chats: ShellChatsScope;
	spaces: ShellSpacesScope;
	has: Record<MessagesPagePart, boolean>;
};

export const DEFAULT_SHELL_MESSAGES: ShellMessagesScope = Object.freeze({
	mode: 'messenger',
	show: { list: false, conversation: false, chats: false, spaces: false },
	empty: { visible: false, icon: '', text: '' },
	chats: { requests: '', rows: [], empty: false },
	spaces: { communities: [], community: { visible: false, name: '', addChannel: false }, sections: [], empty: false, dms: [] },
	has: Object.fromEntries([...MESSAGES_PAGE_PARTS, ...LEGACY_MESSAGES_PAGE_PARTS].map((part) => [part, false])) as Record<MessagesPagePart, boolean>
}) as ShellMessagesScope;

const EXAMPLE_CHAT: ShellChatRow = { id: '', name: '', personId: '', time: '', preview: '', muted: false, unread: false, active: false, avatar: 'one', source: '', glyph: '', sourceLabel: '', firstPhoto: false, firstLetter: '', secondPhoto: false, secondLetter: '' };

// What the Builder canvas shows while Messages is being edited: both columns,
// every native part's label and the empty message.
export const EXAMPLE_SHELL_MESSAGES: ShellMessagesScope = Object.freeze({
	mode: 'messenger',
	// Both lists, so each can be selected and restyled.
	show: { list: true, conversation: true, chats: true, spaces: true },
	empty: { visible: true, icon: '💬', text: 'Pick a conversation, or search for someone to message' },
	// Every kind of row: unread, open, a two-person group, Lopu, a photo and muted.
	chats: {
		requests: '2',
		rows: [
			{ ...EXAMPLE_CHAT, id: 'example-chat-ada', name: 'Ada', personId: 'example-ada', time: '5m', preview: 'Ada: see you at 6 ✨', unread: true, firstLetter: 'A' },
			{ ...EXAMPLE_CHAT, id: 'example-chat-group', name: '👥 Ada, Bo', time: '1h', preview: 'You: 🎉', active: true, avatar: 'two', firstLetter: 'A', secondLetter: 'B' },
			{ ...EXAMPLE_CHAT, id: 'example-chat-lopu', name: 'Lopu', time: '2d', preview: 'Lopu: Done — your reminder is set.', avatar: 'source', source: 'lopu', glyph: '🦄', sourceLabel: 'Lopu' },
			{ ...EXAMPLE_CHAT, id: 'example-chat-photo', name: 'Cy', time: '3w', preview: 'Say hi 👋', muted: true, firstPhoto: true }
		],
		// The empty message shows too, so it can be selected and restyled.
		empty: true
	},
	// Two communities, a section with its ⋯ menu, an open and an unread channel,
	// a folded section, direct messages, and the no-communities message.
	spaces: {
		communities: [
			{ id: 'example-space-crew', name: 'Crew', initials: 'CR', active: true },
			{ id: 'example-space-book', name: 'Book club', initials: 'BO', active: false }
		],
		community: { visible: true, name: 'Crew', addChannel: true },
		sections: [
			{
				id: 'example-section-projects',
				name: 'Projects',
				open: true,
				menu: true,
				channels: [
					{ id: 'example-channel-launch', prefix: '#', name: 'launch', personId: '', unread: '3', active: false },
					{ id: 'example-channel-design', prefix: '#', name: 'design', personId: '', unread: '', active: true }
				]
			},
			{ id: 'example-section-archive', name: 'Archive', open: false, menu: true, channels: [] },
			{ id: 'root', name: 'Channels', open: true, menu: false, channels: [{ id: 'example-channel-general', prefix: '#', name: 'general', personId: '', unread: '', active: false }] }
		],
		empty: true,
		dms: [
			{ id: 'example-dm-ada', prefix: '', name: 'Ada', personId: 'example-ada', unread: '1', active: false },
			{ id: 'example-dm-group', prefix: '', name: '👥 Ada, Bo', personId: '', unread: '', active: false }
		]
	},
	has: Object.fromEntries([...MESSAGES_PAGE_PARTS, ...LEGACY_MESSAGES_PAGE_PARTS].map((part) => [part, true])) as Record<MessagesPagePart, boolean>
}) as ShellMessagesScope;

// The notification history (/notifications; Notifications/NotificationsPage.tsx).
// Only its page host fills it. `shell.notifications` is the bell's own state.
// The search box, the type menu, the two day fields and each notification are
// slots; notifications repeat one keyed slot each.
export const NOTIFICATIONS_PAGE_PARTS = ['search', 'type', 'since', 'until'] as const;
export type NotificationsPagePart = (typeof NOTIFICATIONS_PAGE_PARTS)[number];

// One notification row (Notifications/notificationRowFields.ts), drawn by the
// page's row template one field per block.
export type ShellNotificationRow = {
	id: string;
	// The row's spoken name: "Ada commented on your post (unread)".
	label: string;
	// unread (tinted), read (opens a link) or quiet (read, nothing to open).
	state: 'unread' | 'read' | 'quiet';
	unread: boolean;
	// The avatar: Lopu's ring for system notes, else a photo, else a letter.
	system: boolean;
	photo: string;
	initial: string;
	// The type's emoji on the avatar's corner.
	emoji: string;
	// The headline: the actor in bold, then the text ('' actor: text alone).
	actor: string;
	// The person whose badges follow the actor ('' for system notes and mod teams).
	actorId: string;
	text: string;
	// A rich-text body draws natively in the `notifications-row-body` slot;
	// otherwise `detail` is the plain line under the headline ('' for none).
	rich: boolean;
	detail: string;
	error: boolean;
	image: string;
	// "5m", its full date and time, and the ISO time.
	time: string;
	timeTitle: string;
	createdAt: string;
	// "👥 Social".
	category: string;
	// The row offers "Don't show again", or says this kind is already off.
	canTurnOff: boolean;
	turnedOff: boolean;
};

export type ShellNotificationsPageScope = {
	signedIn: boolean;
	// The category chips after All; `title` is the chip's spoken name.
	categories: { id: string; label: string; title: string; active: boolean }[];
	allCategories: boolean;
	unreadOnly: boolean;
	// Any filter is set (shows Reset filters and Clear filters).
	filtered: boolean;
	// "12 notifications · 3 unread".
	summary: string;
	marking: boolean;
	// Nothing is unread, so Mark all read is off.
	allRead: boolean;
	// busy: loading or refreshing; dimmed: refreshing over rows already shown.
	busy: boolean;
	dimmed: boolean;
	loading: boolean;
	error: { visible: boolean; text: string };
	empty: { visible: boolean; icon: string; title: string; text: string };
	rows: ShellNotificationRow[];
	more: { visible: boolean; busy: boolean };
	has: Record<NotificationsPagePart, boolean>;
};

export const DEFAULT_SHELL_NOTIFICATIONS_PAGE: ShellNotificationsPageScope = Object.freeze({
	signedIn: false,
	categories: [],
	allCategories: true,
	unreadOnly: false,
	filtered: false,
	summary: '',
	marking: false,
	allRead: true,
	busy: false,
	dimmed: false,
	loading: false,
	error: { visible: false, text: '' },
	empty: { visible: false, icon: '', title: '', text: '' },
	rows: [],
	more: { visible: false, busy: false },
	has: Object.fromEntries(NOTIFICATIONS_PAGE_PARTS.map((part) => [part, false])) as Record<NotificationsPagePart, boolean>
}) as ShellNotificationsPageScope;

// What the Builder canvas shows while the page is being edited: the signed-in
// page with every control, message and native part's label.
export const EXAMPLE_SHELL_NOTIFICATIONS_PAGE: ShellNotificationsPageScope = Object.freeze({
	...DEFAULT_SHELL_NOTIFICATIONS_PAGE,
	signedIn: true,
	categories: [
		{ id: 'social', label: '👥 Social', title: 'Social — follows, comments and mentions', active: false },
		{ id: 'system', label: '🦄 System', title: 'System — notes from Lopu', active: false }
	],
	filtered: true,
	summary: '12 notifications · 3 unread',
	allRead: false,
	loading: true,
	error: { visible: true, text: 'Could not load your notifications — try again in a moment.' },
	empty: { visible: true, icon: '🔍', title: 'Nothing matches these filters', text: 'Loosen a filter or clear them all.' },
	rows: [
		{
			id: 'example-notification-1',
			label: 'Ada commented on your post (unread)',
			state: 'unread',
			unread: true,
			system: false,
			photo: '',
			initial: 'A',
			emoji: '💬',
			actor: 'Ada',
			actorId: 'example-ada',
			text: 'commented on your post',
			rich: false,
			detail: 'Love this — the colours are perfect ✨',
			error: false,
			image: '',
			time: '5m',
			timeTitle: '',
			createdAt: '',
			category: '👥 Social',
			canTurnOff: true,
			turnedOff: false
		},
		{
			id: 'example-notification-2',
			label: 'Your test notification',
			state: 'quiet',
			unread: false,
			system: true,
			photo: '',
			initial: '',
			emoji: '🦄',
			actor: '',
			actorId: '',
			text: 'Your test notification',
			rich: true,
			detail: '',
			error: false,
			image: '/notification-test.svg',
			time: '1h',
			timeTitle: '',
			createdAt: '',
			category: '🦄 System',
			canTurnOff: false,
			turnedOff: true
		}
	],
	more: { visible: true, busy: false },
	has: Object.fromEntries(NOTIFICATIONS_PAGE_PARTS.map((part) => [part, true])) as Record<NotificationsPagePart, boolean>
}) as ShellNotificationsPageScope;

// The search page (/search; Search/SearchPage.tsx). Only its page host fills
// it. The query box, the three menus, the schema finder and the filter rows are
// slots; subspaces, people and results repeat one keyed slot each.
export const SEARCH_PAGE_PARTS = ['query', 'mode', 'kind', 'sort', 'find', 'filters'] as const;
export type SearchPagePart = (typeof SEARCH_PAGE_PARTS)[number];

export type ShellSearchPageScope = {
	// A search is running (Search and Load more show their spinner).
	busy: boolean;
	// There are filter rows, so Clear filters shows.
	filtersOn: boolean;
	schemasOpen: boolean;
	schemaSort: { recent: boolean; popular: boolean };
	// The schemas to search by. `title` is the hover text; `meta` the community line.
	schemas: { key: string; name: string; title: string; active: boolean; community: boolean; meta: string }[];
	schemasEmpty: boolean;
	schemasMore: { visible: boolean; busy: boolean };
	refine: { visible: boolean; name: string; author: string };
	// "~42 things · newest first".
	total: { visible: boolean; text: string };
	view: { standard: boolean; data: boolean };
	subspaces: { visible: boolean; rows: { id: string }[] };
	people: { visible: boolean; rows: { id: string }[] };
	results: { id: string }[];
	empty: { visible: boolean; text: string };
	more: { visible: boolean };
	has: Record<SearchPagePart, boolean>;
};

export const DEFAULT_SHELL_SEARCH_PAGE: ShellSearchPageScope = Object.freeze({
	busy: false,
	filtersOn: false,
	schemasOpen: false,
	schemaSort: { recent: true, popular: false },
	schemas: [],
	schemasEmpty: false,
	schemasMore: { visible: false, busy: false },
	refine: { visible: false, name: '', author: '' },
	total: { visible: false, text: '' },
	view: { standard: true, data: false },
	subspaces: { visible: false, rows: [] },
	people: { visible: false, rows: [] },
	results: [],
	empty: { visible: false, text: '' },
	more: { visible: false },
	has: Object.fromEntries(SEARCH_PAGE_PARTS.map((part) => [part, false])) as Record<SearchPagePart, boolean>
}) as ShellSearchPageScope;

// What the Builder canvas shows while the page is being edited: every control,
// the open schema browser, every section and each native part's label.
export const EXAMPLE_SHELL_SEARCH_PAGE: ShellSearchPageScope = Object.freeze({
	...DEFAULT_SHELL_SEARCH_PAGE,
	filtersOn: true,
	schemasOpen: true,
	schemas: [
		{ key: 'post', name: 'Post', title: 'A post', active: true, community: false, meta: '' },
		{ key: 'example-recipe', name: 'Recipe', title: 'A community recipe · 12 things use this', active: false, community: true, meta: '@lopu · 12 · 3❤' }
	],
	schemasEmpty: true,
	schemasMore: { visible: true, busy: false },
	refine: { visible: true, name: 'Post', author: 'lopu' },
	total: { visible: true, text: '~42 things · newest first' },
	subspaces: { visible: true, rows: [{ id: 'example-subspace-1' }] },
	people: { visible: true, rows: [{ id: 'example-person-1' }] },
	results: [{ id: 'example-result-1' }, { id: 'example-result-2' }],
	empty: { visible: true, text: 'Type a few words, add a filter, or pick a schema — then hit Search ✨' },
	more: { visible: true },
	has: Object.fromEntries(SEARCH_PAGE_PARTS.map((part) => [part, true])) as Record<SearchPagePart, boolean>
}) as ShellSearchPageScope;

// The schemas browse page (/schemas; Schemas/SchemasBrowsePage.tsx). Only its
// page host fills it. The query box, the Schema builder and the infinite-scroll
// marker are slots; each schema card is a row template whose live parts (the
// sample render, the reactions, Add to library, Fork) are keyed slots.
export const SCHEMAS_PAGE_PARTS = ['query', 'builder', 'sentinel'] as const;
export type SchemasPagePart = (typeof SCHEMAS_PAGE_PARTS)[number];
export type SchemasPageView = 'feed' | 'grid' | 'columns';

// One schema card (Schemas/schemaCardFields.ts), drawn by the page's row
// template one field per block.
export type ShellSchemasCard = {
	// The card's key: `builtin:<id>` for a platform schema, the shareId for a community one.
	id: string;
	// The schema's name, linking to its own page.
	title: string;
	href: string;
	// "🏛 Platform" or "🌱 Community"; `platform` picks the badge's wash.
	origin: string;
	platform: boolean;
	// How many things use it (0 hides the badge) and whether it is a fork.
	uses: number;
	forked: boolean;
	// The author ('' for platform schemas hides the byline; "anon" with none), a
	// temporary account's detail ('' otherwise) and the age ("5m").
	author: string;
	authorDetail: string;
	time: string;
	description: string;
	// The schemas a thing of this kind inherits; `summary` is the tooltip.
	inherits: { id: string; title: string; summary: string }[];
	// The field chips shown (the first 8 until opened): the dotted path, the
	// type, required (" *") and system-stamped (dimmed, " ⚙").
	fields: { path: string; type: string; required: boolean; system: boolean; description: string }[];
	// "+N more" or "show less" (`schemas.fields`), shown past 8 fields.
	fieldsMore: { visible: boolean; label: string };
	// Not the root Thing schema: the on create and thingtime adds rows, Create a thing and Fork show.
	creatable: boolean;
	// What a create sends: the route it goes through (`via`, which replaces the
	// shape chips), the thingtime ids ('"data"'), whether a targetId is needed
	// and the crystal's field names.
	create: { via: string; thingtime: string; target: boolean; crystal: string };
	// The root Thing schema's system-stamped fields ("thingtime adds").
	adds: { name: string; type: string }[];
	// A community schema: the reactions and Add to library show.
	community: boolean;
	// It has fields to search by: Search things shows.
	searchable: boolean;
	// The reference docs anchor for a platform schema ('' hides Docs).
	docsHref: string;
};

export type ShellSchemasPageScope = {
	// Signed in, so the Show pills (All, Mine, Library) are there.
	signedIn: boolean;
	// The first page is loading (Search shows its spinner).
	busy: boolean;
	// A page is loading (Load more shows its spinner).
	loading: boolean;
	// `name` is the chosen view; the page is wider outside the feed.
	view: { name: SchemasPageView; feed: boolean; grid: boolean; columns: boolean };
	sort: { newest: boolean; popular: boolean; oldest: boolean };
	show: { all: boolean; mine: boolean; library: boolean };
	// The Schema builder is open under the controls.
	creating: boolean;
	// "12 platform · 3 community".
	count: string;
	cards: ShellSchemasCard[];
	empty: { visible: boolean; text: string };
	more: { visible: boolean };
	has: Record<SchemasPagePart, boolean>;
};

export const DEFAULT_SHELL_SCHEMAS_PAGE: ShellSchemasPageScope = Object.freeze({
	signedIn: false,
	busy: false,
	loading: false,
	view: { name: 'feed', feed: true, grid: false, columns: false },
	sort: { newest: true, popular: false, oldest: false },
	show: { all: true, mine: false, library: false },
	creating: false,
	count: '',
	cards: [],
	empty: { visible: false, text: '' },
	more: { visible: false },
	has: Object.fromEntries(SCHEMAS_PAGE_PARTS.map((part) => [part, false])) as Record<SchemasPagePart, boolean>
}) as ShellSchemasPageScope;

const EXAMPLE_SCHEMA_ADDS = [
	{ name: 'shareId', type: 'id' },
	{ name: 'ownerId', type: 'id' },
	{ name: 'createdAt', type: 'date' }
];

// What the Builder canvas shows while the page is being edited: the signed-in
// controls, the open Schema builder, two cards (a community fork with every
// row, and a platform schema with Docs), the empty card and Load more.
export const EXAMPLE_SHELL_SCHEMAS_PAGE: ShellSchemasPageScope = Object.freeze({
	...DEFAULT_SHELL_SCHEMAS_PAGE,
	signedIn: true,
	creating: true,
	count: '24 platform · 7 community',
	cards: [
		{
			id: 'example-schema-1',
			title: 'Bird sighting',
			href: '/schemas/example-schema-1',
			origin: '🌱 Community',
			platform: false,
			uses: 3,
			forked: true,
			author: 'Ada',
			authorDetail: 'guest',
			time: '5m',
			description: 'A bird sighting, with where, when and who saw it.',
			inherits: [
				{ id: 'thing', title: 'Thing', summary: 'Every thing inherits this.' },
				{ id: 'data', title: 'Data', summary: 'A thing that carries data.' }
			],
			fields: [
				{ path: 'species', type: 'text', required: true, system: false, description: 'What was seen' },
				{ path: 'site', type: 'text', required: true, system: false, description: 'Where' },
				{ path: 'count', type: 'number', required: false, system: false, description: '' },
				{ path: 'seenAt', type: 'date', required: false, system: false, description: '' }
			],
			fieldsMore: { visible: true, label: '+6 more' },
			creatable: true,
			create: { via: '', thingtime: '"data"', target: false, crystal: 'schema, species, site, count, seenAt' },
			adds: EXAMPLE_SCHEMA_ADDS,
			community: true,
			searchable: true,
			docsHref: ''
		},
		{
			id: 'example-schema-2',
			title: 'File',
			href: '/schemas/example-schema-2',
			origin: '🏛 Platform',
			platform: true,
			uses: 0,
			forked: false,
			author: '',
			authorDetail: '',
			time: '',
			description: 'An uploaded file.',
			inherits: [{ id: 'thing', title: 'Thing', summary: 'Every thing inherits this.' }],
			fields: [
				{ path: 'name', type: 'text', required: true, system: false, description: '' },
				{ path: 'size', type: 'number', required: false, system: true, description: 'Stamped on upload' }
			],
			fieldsMore: { visible: false, label: '' },
			creatable: true,
			// Made through its own route: the route shows instead of the shape chips.
			create: { via: 'POST /api/v1/files', thingtime: '"file"', target: false, crystal: 'name, size' },
			adds: EXAMPLE_SCHEMA_ADDS,
			community: false,
			searchable: true,
			docsHref: '/docs/schemas#schema-file'
		}
	],
	empty: { visible: true, text: 'No schemas match — try a different search 🌈' },
	more: { visible: true },
	has: Object.fromEntries(SCHEMAS_PAGE_PARTS.map((part) => [part, true])) as Record<SchemasPagePart, boolean>
}) as ShellSchemasPageScope;

// The Components library (/components; ComponentsLibrary/ComponentsBrowsePage.tsx).
// Only its page host fills it. The catalog importer, the query box and the
// infinite-scroll sentinel are slots; each card is a row template whose live
// parts (preview, args and schema, the emoji picker, the save panel) are keyed slots.
export const COMPONENTS_PAGE_PARTS = ['importer', 'query', 'sentinel'] as const;
export type ComponentsPagePart = (typeof COMPONENTS_PAGE_PARTS)[number];
export const COMPONENTS_PAGE_VIEWS = ['grid', 'feed', 'columns'] as const;
export const COMPONENTS_PAGE_SORTS = ['newest', 'popular', 'oldest'] as const;
export const COMPONENTS_PAGE_SCOPES = ['all', 'mine', 'library'] as const;
// The library filters, in the native row's order.
export const COMPONENTS_PAGE_LIBRARIES = ['all', 'antd', 'bootstrap', 'mui', 'shadcn', 'untitled', 'daisyui', 'reactflow', 'thingtime'] as const;

// One component card (ComponentsLibrary/componentCardFields.ts), drawn by the
// page's row template one field per block.
export type ShellComponentsCard = {
	// The card's key: its family, or the component on ungrouped pages.
	id: string;
	// The shown design's name, linking to its page (the owner's own opens in the Builder).
	title: string;
	href: string;
	docsHref: string;
	// "Ant Design"; "🏛 Platform" or "🌱 Community"; "input".
	library: string;
	origin: string;
	category: string;
	// The version past the first (3 draws "v3"; 0 hides it) and how many saved versions (0 hides it).
	version: number;
	versions: number;
	// The author ("Thingtime" for platform components), a temporary account's detail ('' otherwise) and the age ("5m").
	author: string;
	authorDetail: string;
	time: string;
	description: string;
	// The family's designs click-through, shown for two or more; each carries
	// its card's id for `components.design`.
	designs: { visible: boolean; count: number; items: { card: string; id: string; label: string; active: boolean }[] };
	// The reaction pills (`components.react`); `mine` when the viewer reacted.
	reactions: { card: string; token: string; count: number; mine: boolean }[];
	// Attribution tags ("Made by …") first, with a sparkle.
	tags: { tag: string; attribution: boolean }[];
	// In the viewer's library: "In my library" instead of "Add to library".
	saved: boolean;
	// The save-version panel is open (the `components-card-save` slot shows).
	versionOpen: boolean;
};

export type ShellComponentsPageScope = {
	// The first page is loading (the Search button's spinner).
	busy: boolean;
	// Any page is loading (Load more's spinner).
	moreBusy: boolean;
	// Signed in: the All / Mine / Library pills show.
	signedIn: boolean;
	// `name` is the chosen view; the page and the card list style themselves by it.
	view: Record<(typeof COMPONENTS_PAGE_VIEWS)[number], boolean> & { name: string };
	sort: Record<(typeof COMPONENTS_PAGE_SORTS)[number], boolean>;
	scope: Record<(typeof COMPONENTS_PAGE_SCOPES)[number], boolean>;
	lib: Record<(typeof COMPONENTS_PAGE_LIBRARIES)[number], boolean>;
	// "12 components", "3 of yours", "2 in your library".
	count: string;
	cards: ShellComponentsCard[];
	// Nothing to show; one flag per message (it depends on what is shown).
	empty: { visible: boolean; all: boolean; mine: boolean; library: boolean };
	more: { visible: boolean };
	has: Record<ComponentsPagePart, boolean>;
};

/** One flag per key; only `on` is true. */
export const exclusiveFlags = <T extends string>(keys: readonly T[], on: T | null): Record<T, boolean> => Object.fromEntries(keys.map((key) => [key, key === on])) as Record<T, boolean>;

export const DEFAULT_SHELL_COMPONENTS_PAGE: ShellComponentsPageScope = Object.freeze({
	busy: false,
	moreBusy: false,
	signedIn: false,
	view: { ...exclusiveFlags(COMPONENTS_PAGE_VIEWS, 'grid'), name: 'grid' },
	sort: exclusiveFlags(COMPONENTS_PAGE_SORTS, 'newest'),
	scope: exclusiveFlags(COMPONENTS_PAGE_SCOPES, 'all'),
	lib: exclusiveFlags(COMPONENTS_PAGE_LIBRARIES, 'all'),
	count: '',
	cards: [],
	empty: { visible: false, all: false, mine: false, library: false },
	more: { visible: false },
	has: Object.fromEntries(COMPONENTS_PAGE_PARTS.map((part) => [part, false])) as Record<ComponentsPagePart, boolean>
}) as ShellComponentsPageScope;

// What the Builder canvas shows while the page is being edited: every pill,
// the signed-in filters, cards, the empty message, Load more and each native
// part's label.
export const EXAMPLE_SHELL_COMPONENTS_PAGE: ShellComponentsPageScope = Object.freeze({
	...DEFAULT_SHELL_COMPONENTS_PAGE,
	signedIn: true,
	count: '42 components',
	cards: [
		{
			id: 'example-card-1',
			title: 'Toggle',
			href: '/components/toggle',
			docsHref: '/components/toggle/docs',
			library: 'Ant Design',
			origin: '🏛 Platform',
			category: 'input',
			version: 2,
			versions: 3,
			author: 'Thingtime',
			authorDetail: '',
			time: '3d',
			description: 'A switch with a label, drawn three ways.',
			designs: {
				visible: true,
				count: 3,
				items: [
					{ card: 'example-card-1', id: 'example-design-1', label: 'Ant Design', active: true },
					{ card: 'example-card-1', id: 'example-design-2', label: 'Bootstrap', active: false },
					{ card: 'example-card-1', id: 'example-design-3', label: 'MUI', active: false }
				]
			},
			reactions: [
				{ card: 'example-card-1', token: '❤️', count: 3, mine: true },
				{ card: 'example-card-1', token: '✨', count: 1, mine: false }
			],
			tags: [
				{ tag: 'Made by Thingtime', attribution: true },
				{ tag: 'input', attribution: false }
			],
			saved: false,
			versionOpen: true
		},
		{
			id: 'example-card-2',
			title: 'Pricing card',
			href: '/components/pricing-card',
			docsHref: '/components/pricing-card/docs',
			library: 'shadcn/ui',
			origin: '🌱 Community',
			category: 'marketing',
			version: 0,
			versions: 1,
			author: 'Ada',
			authorDetail: 'guest',
			time: '5m',
			description: '',
			designs: { visible: false, count: 1, items: [] },
			reactions: [],
			tags: [],
			saved: true,
			versionOpen: false
		}
	],
	empty: { visible: true, all: true, mine: false, library: false },
	more: { visible: true },
	has: Object.fromEntries(COMPONENTS_PAGE_PARTS.map((part) => [part, true])) as Record<ComponentsPagePart, boolean>
}) as ShellComponentsPageScope;

// The Lopu page's chat mode (/lopu, /lopu/:chatId; Lopu/LopuPage.tsx). Only its
// page host fills it; voice mode stays native. The conversations list and the
// chat (thread, composer, pickers) are slots. `shell.lopu` is the navbar's button.
export const LOPU_PAGE_PARTS = ['conversations', 'chat'] as const;
export type LopuPagePart = (typeof LOPU_PAGE_PARTS)[number];

export type ShellLopuPageScope = {
	signedIn: boolean;
	// The line under the title: the chosen model, or why a locked account cannot chat.
	status: string;
	// Chat and Voice; both keep the open conversation.
	chatHref: string;
	voiceHref: string;
	// The desktop conversations column is showing.
	sidebarOpen: boolean;
	has: Record<LopuPagePart, boolean>;
};

export const DEFAULT_SHELL_LOPU_PAGE: ShellLopuPageScope = Object.freeze({
	signedIn: false,
	status: '',
	chatHref: '/lopu',
	voiceHref: '/lopu/voice',
	sidebarOpen: false,
	has: Object.fromEntries(LOPU_PAGE_PARTS.map((part) => [part, false])) as Record<LopuPagePart, boolean>
}) as ShellLopuPageScope;

// What the Builder canvas shows while the page is being edited: the signed-in
// page with its conversations column and each native part's label.
export const EXAMPLE_SHELL_LOPU_PAGE: ShellLopuPageScope = Object.freeze({
	...DEFAULT_SHELL_LOPU_PAGE,
	signedIn: true,
	status: 'Auto · picks the best model for each message',
	sidebarOpen: true,
	has: Object.fromEntries(LOPU_PAGE_PARTS.map((part) => [part, true])) as Record<LopuPagePart, boolean>
}) as ShellLopuPageScope;

// The password manager (/passwords; Passwords/PasswordManager.tsx). Only its page
// host fills it, and with layout state only: any Component on the page can read
// this, so an entry, a draft, a vault and everything typed or imported stay out.
// Every region is a slot. shellPageMemory.ts never remembers it.
export const PASSWORDS_PAGE_PARTS = ['toolbar', 'setup', 'verification', 'passkey', 'vaults', 'vaultHeader', 'filters', 'list', 'status', 'editor'] as const;
export type PasswordsPagePart = (typeof PASSWORDS_PAGE_PARTS)[number];

export type ShellPasswordsScope = {
	// The server has no encryption key, so an entry cannot be saved.
	unconfigured: boolean;
	// What went wrong last, as the page shows it.
	error: string;
	// 'rail': vaults beside the list. 'entry': an entry is open beside both. 'list': neither.
	view: 'rail' | 'entry' | 'list';
	has: Record<PasswordsPagePart, boolean>;
};

/** The page's scope from the manager's state. It copies nothing out of the open entry. */
export const passwordsPageScope = (state: { configured: boolean | null; error: string; vaultSupport: boolean; rail: boolean; setup: boolean; draft: object | null }): ShellPasswordsScope => ({
	unconfigured: state.configured === false,
	error: state.error,
	view: state.rail ? 'rail' : state.draft ? 'entry' : 'list',
	has: { toolbar: true, setup: state.setup, verification: true, passkey: true, vaults: state.vaultSupport, vaultHeader: state.vaultSupport, filters: true, list: true, status: true, editor: !!state.draft }
});

export const DEFAULT_SHELL_PASSWORDS: ShellPasswordsScope = Object.freeze({
	unconfigured: false,
	error: '',
	view: 'list',
	has: Object.fromEntries(PASSWORDS_PAGE_PARTS.map((part) => [part, false])) as Record<PasswordsPagePart, boolean>
}) as ShellPasswordsScope;

// What the Builder canvas shows while the page is being edited: an open entry,
// both notices and every native part's label.
export const EXAMPLE_SHELL_PASSWORDS: ShellPasswordsScope = Object.freeze({
	unconfigured: true,
	error: 'Passwords could not be loaded. Please try again.',
	view: 'entry',
	has: Object.fromEntries(PASSWORDS_PAGE_PARTS.map((part) => [part, true])) as Record<PasswordsPagePart, boolean>
}) as ShellPasswordsScope;

// The docs home (/docs; routes/docs/index.tsx). Only its page host fills it, with
// the Reference map's live counts. The route reads the registries, so the shell
// does not load them.
export type ShellDocsScope = { endpoints: number; schemas: number; mockups: number; designSystem: number; concepts: number };

export const DEFAULT_SHELL_DOCS: ShellDocsScope = Object.freeze({ endpoints: 0, schemas: 0, mockups: 0, designSystem: 0, concepts: 0 });

// What the Builder canvas shows while the page is being edited.
export const EXAMPLE_SHELL_DOCS: ShellDocsScope = Object.freeze({ endpoints: 300, schemas: 80, mockups: 12, designSystem: 2, concepts: 10 });

// The settings (the /settings page and the drawer's settings popup;
// Settings/SettingsContent.tsx). Only its page host fills it. Section and part
// ids are Settings/settingsPageItems.ts's; each section's controls are a slot.
export type ShellSettingsScope = {
	// The categories the viewer can open (Admin only for administrators).
	tabs: { id: string; label: string; href: string }[];
	// Which sections and parts show, plus `signIn` (the signed-out prompt) and `adminOnly`.
	has: Record<string, boolean>;
	// Where a hairline separates a section from the one before it.
	line: Record<string, boolean>;
	// The short line under a section's description (the account's name, "Email 2FA off"…).
	summary: Record<string, string>;
	// A section's title where it changes with the device ("This Mac", "This device").
	title: Record<string, string>;
	// A rows section's rows (Settings/settingsRows.ts), by section id.
	rows: Record<string, ShellSettingsRow[]>;
};

const SETTINGS_ITEMS = Object.values(SETTINGS_PAGE_ITEMS).flat();
const settingsFlags = (value: boolean): Record<string, boolean> => Object.fromEntries(SETTINGS_ITEMS.map((item) => [item.id, value]));
const settingsSummaries = Object.fromEntries(SETTINGS_ITEMS.flatMap((item) => ('summary' in item && item.summary ? [[item.id, '']] : [])));
const settingsTitles = Object.fromEntries(SETTINGS_ITEMS.flatMap((item) => ('title' in item && item.title ? [[item.id, item.eyebrow]] : [])));
const settingsRows = (rows: (id: string) => ShellSettingsRow[]) => Object.fromEntries(SETTINGS_ITEMS.filter(hasSettingRows).map((item) => [item.id, rows(item.id)]));
// One of each kind of row, so every block is there to select.
const exampleSettingRows = (section: string) =>
	settingRowFields(
		section,
		settingRowsLayout(section) === 'dense'
			? [
					{ id: 'heading', label: 'A list of switches', hint: 'What they change.' },
					{ id: 'on', label: '✨ A switch that is on', switch: { checked: true, onChange: () => undefined } },
					{ id: 'under', label: '↳ One under it', level: 1, switch: { checked: false, onChange: () => undefined } }
				]
			: [
					{ id: 'on', label: 'A switch that is on', hint: 'What it changes.', switch: { checked: true, onChange: () => undefined } },
					{ id: 'off', label: 'A switch that is off and unavailable', switch: { checked: false, disabled: true, onChange: () => undefined } },
					{ id: 'choice', label: 'A choice', hint: 'Its control stays native.', control: null },
					{ id: 'status', node: null }
				]
	);

export const DEFAULT_SHELL_SETTINGS: ShellSettingsScope = Object.freeze({
	tabs: [],
	has: { ...settingsFlags(false), signIn: false, adminOnly: false },
	line: settingsFlags(false),
	summary: settingsSummaries,
	title: settingsTitles,
	rows: settingsRows(() => [])
}) as ShellSettingsScope;

const allSettingsShown = settingsFlags(true);

// What the Builder canvas shows while a settings page is being edited: every
// category, section and message, so each one is there to select.
export const EXAMPLE_SHELL_SETTINGS: ShellSettingsScope = Object.freeze({
	tabs: SETTINGS_TABS.map(({ id, label }) => ({ id, label, href: settingsTabHref(id) })),
	has: { ...allSettingsShown, signIn: true, adminOnly: true },
	line: Object.assign({}, ...SETTINGS_TABS.map(({ id }) => settingsHairlines(id, allSettingsShown))),
	summary: { ...Object.fromEntries(Object.keys(settingsSummaries).map((id) => [id, 'Its short summary'])), account: 'Ada Lovelace', privacy: 'Email hidden · Your name shows on your views', appearance: 'Thingtime', security: 'Email 2FA off' },
	title: settingsTitles,
	rows: settingsRows(exampleSettingRows)
}) as ShellSettingsScope;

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
	thing: ShellThingScope;
	profile: ShellProfileScope;
	things: ShellThingsScope;
	feed: ShellFeedScope;
	messages: ShellMessagesScope;
	notificationsPage: ShellNotificationsPageScope;
	searchPage: ShellSearchPageScope;
	schemasPage: ShellSchemasPageScope;
	componentsPage: ShellComponentsPageScope;
	lopuPage: ShellLopuPageScope;
	passwords: ShellPasswordsScope;
	docs: ShellDocsScope;
	settings: ShellSettingsScope;
	fields: ShellFieldsScope;
	nested: ShellNestedScope;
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
	thing: DEFAULT_SHELL_THING,
	profile: DEFAULT_SHELL_PROFILE,
	things: DEFAULT_SHELL_THINGS,
	feed: DEFAULT_SHELL_FEED,
	messages: DEFAULT_SHELL_MESSAGES,
	notificationsPage: DEFAULT_SHELL_NOTIFICATIONS_PAGE,
	searchPage: DEFAULT_SHELL_SEARCH_PAGE,
	schemasPage: DEFAULT_SHELL_SCHEMAS_PAGE,
	componentsPage: DEFAULT_SHELL_COMPONENTS_PAGE,
	lopuPage: DEFAULT_SHELL_LOPU_PAGE,
	passwords: DEFAULT_SHELL_PASSWORDS,
	docs: DEFAULT_SHELL_DOCS,
	settings: DEFAULT_SHELL_SETTINGS,
	fields: DEFAULT_SHELL_FIELDS,
	nested: DEFAULT_SHELL_NESTED,
	lopu: { open: false, available: false, busy: false },
	notifications: { unread: 0, hasUnread: false, badge: '', label: 'Notifications' },
	pageMenu: { open: false },
	account: { signedIn: false, name: 'Login', initial: 'L', href: '/login' },
	edit: { toggleable: false, active: false, editorAvailable: false, editorActive: false },
	preferences: { navVariant: DEFAULT_NAV_VARIANT, interfaceMode: 'builder', themePreset: 'Thingtime', drawerDirection: 'left' }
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
		thing: DEFAULT_SHELL_THING,
		profile: DEFAULT_SHELL_PROFILE,
		things: DEFAULT_SHELL_THINGS,
		feed: DEFAULT_SHELL_FEED,
		messages: DEFAULT_SHELL_MESSAGES,
		notificationsPage: DEFAULT_SHELL_NOTIFICATIONS_PAGE,
		searchPage: DEFAULT_SHELL_SEARCH_PAGE,
		schemasPage: DEFAULT_SHELL_SCHEMAS_PAGE,
		componentsPage: DEFAULT_SHELL_COMPONENTS_PAGE,
		lopuPage: DEFAULT_SHELL_LOPU_PAGE,
		passwords: DEFAULT_SHELL_PASSWORDS,
		docs: DEFAULT_SHELL_DOCS,
		settings: DEFAULT_SHELL_SETTINGS,
		fields: DEFAULT_SHELL_FIELDS,
		nested: DEFAULT_SHELL_NESTED,
		// The classic badge sits on the Lopu button, which does not draw where Lopu is unavailable.
		lopu: { open: inputs.lopuOpen, available: inputs.lopuAvailable, busy: inputs.lopuAvailable && inputs.lopuBusy },
		notifications: { unread, hasUnread: unread > 0, badge: notificationsBadge(unread), label: notificationsLabel(unread) },
		pageMenu: { open: inputs.pageMenuOpen },
		account: { signedIn, name: label, initial: Array.from(label)[0]?.toUpperCase() || '', href: signedIn ? '/profile' : '/login' },
		edit: shellEditState(inputs.path),
		preferences: { navVariant: inputs.navVariant, interfaceMode: inputs.interfaceMode, themePreset: inputs.themePreset, drawerDirection: inputs.drawerDirection }
	};
};
