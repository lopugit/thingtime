// The settings categories' sections, in order: the one list both the native
// settings (Settings/SettingsContent.tsx) and the Builder settings pages
// (schemas/thingtimeApp/settingsPageComponents.ts) draw, so the two never drift.
// A section's title and description live here; its controls are native, or
// (`rows`) its rows are data (settingsRows.ts) both layouts draw.

import type { SettingsTab } from './settingsTabs';

/**
 * A section (its title and description, and native controls), or a part a
 * component draws whole. A section with `rows` draws its rows (label, hint,
 * switch) as blocks in a Builder page; it was a part until the row templates,
 * so a page saved before still draws the whole native section in its slot.
 * `bodySlot`: it was a section, not a part, so a page saved before has its
 * title around the slot, and the slot draws only its rows.
 * `rows: true` sets each row apart by the section's gap; `'packed'` stacks
 * them in one column with no gap; `'dense'` is a compact list of switches
 * under a heading row. `title`: its title changes with the device
 * (`entry.title`), so a Builder page reads it from `shell.settings.title.<id>`.
 */
export type SettingsPageItem =
	| { id: string; eyebrow: string; description: string; summary?: true; anchor?: string; open?: true; rows?: SettingsRowsLayout; title?: true; bodySlot?: true }
	| { id: string; part: string; bare: boolean };

// `bare`: the part's outer element is a settings section, so a section right
// before or after it gets the hairline the native list draws between two
// adjacent sections. A part wrapped in its own box breaks that, as do anchored
// sections (wrapped in their anchor, so a deep link scrolls to them).
export type SettingsRowsLayout = true | 'packed' | 'dense';

const part = (id: string, label: string, bare = true): SettingsPageItem => ({ id, part: label, bare });

export const SETTINGS_PAGE_ITEMS: Record<SettingsTab, SettingsPageItem[]> = {
	account: [
		{ id: 'account', eyebrow: 'Account', description: 'Your signed-in accounts, storage, and session.', summary: true },
		{ id: 'invitations', eyebrow: 'Invitations', description: 'Invite someone to Thingtime and manage your invitations.' },
		{
			id: 'lopuCredits',
			eyebrow: 'Lopu credits & usage 🦄',
			description:
				"What Lopu's turns on Thingtime's own models cost you, in credits (1 credit = 1 USD of list price). Turns on your own Secure Vault providers are free here.",
			anchor: 'lopu-credits'
		},
		{ id: 'plan', eyebrow: 'Plan & features', description: 'Compare account plans, storage, and available features.' },
		{ id: 'domain', eyebrow: 'Your domain', description: 'A web address that stays yours. Point it, and any name under it, at your own servers.' }
	],
	characters: [{ id: 'characters', eyebrow: 'Characters', description: 'Private identities for you and your agents.', open: true }],
	email: [part('email', 'Email', false)],
	profile: [
		{ id: 'privacy', eyebrow: 'Privacy', description: 'Choose what other people can see on your profile and when you view their posts.', summary: true, rows: 'packed', bodySlot: true },
		{ id: 'profile', eyebrow: 'Profile', description: 'How you show up on your profile page and in the feed.' },
		{ id: 'yourBadges', eyebrow: 'Your badges', description: 'Badges given to you, shown beside your name. Hide one to keep it off your name for everyone.' }
	],
	things: [
		{ id: 'builderMode', eyebrow: 'Builder', description: '', summary: true, rows: true },
		{ id: 'thisDevice', eyebrow: 'This Mac', description: 'Local connection, folder access and privacy settings.', rows: true, title: true },
		{
			id: 'mentions',
			eyebrow: 'Mentions',
			description: 'Type @ and a name in posts, comments, rich text, messages and other text fields to tag someone. Preferences for this browser.',
			summary: true,
			rows: true
		},
		{ id: 'comments', eyebrow: 'Comments', description: 'How post conversations appear in your feed, profiles, subspaces and search. Preferences for this browser.', summary: true, rows: true },
		{ id: 'postWidth', eyebrow: 'Post width', description: 'Authors can let a post span the whole page, so a game or wide media gets all the room. Preference for this browser.', summary: true, rows: true },
		{ id: 'postDesigns', eyebrow: 'Post designs', description: 'Authors can choose how a post is drawn. Turn this off to see every post as the standard card. Preference for this browser.', summary: true, rows: true },
		{
			id: 'subspaces',
			eyebrow: 'Subspaces 🪐',
			description: 'Reddit-style communities. Up/down votes are a separate, focused reaction beside the emoji reactions — these switches only change what this browser shows.',
			rows: true
		},
		{
			id: 'algorithms',
			eyebrow: 'Feed algorithms',
			description:
				'Algorithms learn from what you linger on in the feed — the active one trains as you scroll. Keep a few for different moods, branch the ones you like, and switch anytime.'
		},
		part('desktop', 'Desktop app')
	],
	appearance: [
		{ id: 'mediaCache', eyebrow: 'Media & downloads', description: 'Preferences for this browser. Reuse media when revisiting pages and load smaller image previews first.', rows: true },
		{ id: 'filePreviews', eyebrow: 'File previews', description: 'Preferences for this browser. Open untyped and encoded files in place instead of only downloading them.', summary: true, rows: true },
		{
			id: 'linkPreviews',
			eyebrow: 'Link previews',
			description: 'Preferences for this browser. Links in posts, comments and rich text show a preview card, and video links play right in Thingtime.',
			summary: true,
			rows: true
		},
		part('navLogo', 'Navigation logo'),
		{ id: 'appearance', eyebrow: 'Appearance', description: 'Colours, type, shadows, and the look of Thingtime.', summary: true, rows: 'packed', bodySlot: true },
		{ id: 'drawerLayouts', eyebrow: 'Drawer layouts', description: 'Sync your drawer across devices, or switch between saved layouts.' },
		{ id: 'drawer', eyebrow: 'Drawer', description: 'Choose how the navigation menu looks and behaves.', rows: 'packed', bodySlot: true },
		{ id: 'drawerItems', eyebrow: 'Custom drawer items', description: 'Add links and Things to your drawer.' },
		{ id: 'drawerClose', eyebrow: 'Close menu after click', description: 'Choose which navigation items close the drawer on desktop and mobile.', rows: 'dense', bodySlot: true }
	],
	notifications: [
		part('notifications', 'Notifications'),
		{
			id: 'recordings',
			eyebrow: 'Watch recordings 🦄',
			description: 'Turn private Watch recordings into transcripts, notes and todos, with daily reminders you can pause or complete.'
		}
	],
	security: [
		{ id: 'security', eyebrow: 'Security', description: 'Extra checks between a password and a session.', summary: true, rows: 'packed', bodySlot: true },
		{
			id: 'signInAliases',
			eyebrow: 'Sign-in aliases',
			description: 'Extra sign-in names like yourname-dev, so your password manager can tell Thingtime environments apart.'
		},
		{
			id: 'tokens',
			eyebrow: 'Token minter 🪙',
			description:
				'Mint scoped API tokens to hand to an AI, agent, or script — it can push new things, update things, and scan your things, without your password. Expire them by time (1ms to never) or by number of uses, optionally sandbox one to only the things it creates, and revoke anytime.'
		},
		{
			id: 'secureVault',
			eyebrow: 'Secure Vault 🔐',
			description: 'Encrypted passwords, keys, environments, and the AI provider connections Lopu can use for this account.',
			anchor: 'secure-vault'
		}
	],
	passwords: [part('passwords', 'Password manager', false)],
	connections: [
		part('apps', 'Connected apps'),
		part('protections', 'Connector confirmations', false),
		{
			id: 'deployments',
			eyebrow: 'Linked deployments',
			description:
				'Link your account on another Thingtime deployment (production, develop, a fork…) and keep your data in sync — push, pull, two-way, or per-path rules.'
		}
	],
	lopu: [
		{
			id: 'lopu',
			eyebrow: 'Lopu 🦄',
			description:
				'Your Thingtime assistant: the floating bubble, how its chat window sits, whether its builder edits paint live, its voice, and the model it thinks with.',
			anchor: 'lopu',
			rows: 'packed',
			bodySlot: true
		},
		{ id: 'lopuPrompt', eyebrow: 'Lopu prompt', description: 'Shared guidance and your personal instructions.' }
	],
	'ai-waterfalls': [{ id: 'aiWaterfalls', eyebrow: 'Saved AI waterfalls', description: 'Private, reusable AI model and endpoint configurations.' }],
	admin: [{ id: 'admin', eyebrow: 'Admin', description: 'Users, plans, keys and server settings are on their own page.', open: true }]
};

/** Categories whose sections are the page's only children (no column of their own) in the native layout. */
export const SETTINGS_FLAT_TABS: ReadonlySet<SettingsTab> = new Set(['email', 'passwords', 'characters', 'ai-waterfalls']);

/** Categories that show "Sign in to manage these account settings." to a signed-out viewer. */
export const SETTINGS_SIGN_IN_TABS: ReadonlySet<SettingsTab> = new Set(['profile', 'notifications', 'security', 'passwords', 'connections']);

const kebab = (id: string) => id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** The slot a section's controls (or a whole part) fill. */
export const settingsSlotName = (id: string): `settings-${string}` => `settings-${kebab(id)}`;

/**
 * Parts since split into sections, by their old id: a page saved before the
 * split still has the part's slot, which draws those sections whole.
 */
export const SETTINGS_SPLIT_PARTS: Readonly<Record<string, { tab: SettingsTab; sections: readonly string[] }>> = {
	things: { tab: 'things', sections: ['builderMode', 'thisDevice'] }
};

/** A row's native part (no label) and a row's native control, each keyed `<section>~<row>`. */
export const SETTINGS_ROW_SLOT_NAMES = ['settings-row', 'settings-row-control'] as const;

/** Every settings slot, across all categories (a rows section's own slot holds the whole section, for pages saved before). */
export const SETTINGS_PAGE_SLOT_NAMES: readonly `settings-${string}`[] = [...Object.values(SETTINGS_PAGE_ITEMS).flatMap((items) => items.map((item) => settingsSlotName(item.id))), ...Object.keys(SETTINGS_SPLIT_PARTS).map(settingsSlotName), ...SETTINGS_ROW_SLOT_NAMES];

/** Whether a section draws its rows (settingsRows.ts). */
export const hasSettingRows = (item: SettingsPageItem): boolean => !('part' in item) && !!item.rows;

/** A section or part by its id, in any category. */
export const settingsPageItem = (id: string): SettingsPageItem | undefined =>
	Object.values(SETTINGS_PAGE_ITEMS)
		.flat()
		.find((item) => item.id === id);

/** How a section lays out its rows (none: it has no rows). */
export const settingRowsLayout = (id: string): SettingsRowsLayout | undefined => {
	const item = settingsPageItem(id);
	return item && !('part' in item) ? item.rows : undefined;
};

const isBare = (item: SettingsPageItem) => ('part' in item ? item.bare : !item.anchor);

/**
 * Where the native list draws a hairline: above a bare section or part whose
 * previous shown neighbour is bare too (Settings/SettingsSection.tsx `& + &`).
 */
export const settingsHairlines = (tab: SettingsTab, has: Readonly<Record<string, boolean>>): Record<string, boolean> => {
	const lines: Record<string, boolean> = {};
	let previousBare: boolean | null = null;
	for (const item of SETTINGS_PAGE_ITEMS[tab]) {
		if (!has[item.id]) continue;
		lines[item.id] = previousBare === true && isBare(item);
		previousBare = isBare(item);
	}
	return lines;
};
