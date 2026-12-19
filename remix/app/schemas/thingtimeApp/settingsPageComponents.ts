// The Thingtime app's settings (the /settings page and the drawer's settings
// popup), one plain Component definition per settings category.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu)
// each category draws its own page in place of its native layout, in the page
// and in the popup alike. A viewer's own saved page (pageKey
// `thingtime-settings-<category>`) replaces the definition here.
//
// Like the other rebuilt pages, every part is an ordinary editable block and
// nothing here reaches app state directly:
//   • it reads `shell.settings.*` (the category list, which sections show, the
//     short summaries, and where a hairline separates two sections);
//   • each control sends a shell command (`$ui` op `command`);
//   • a section's title, description and summary are blocks; its controls are
//     a native slot (`data-user-shell-slot`). Sections that a component draws
//     whole (media cache, link previews, notifications…) are one slot each.
//
// The sections come from Settings/settingsPageItems.ts, the same list the
// native settings draw, so the two never drift. The sizes and colours match Settings/SettingsSection.tsx, theme/quiet.ts and
// Chakra's Button so switching the interface moves nothing.

import { SETTINGS_PAGE_ITEMS, SETTINGS_SIGN_IN_TABS, settingsSlotName, type SettingsPageItem } from '~/components/Settings/settingsPageItems';
import { SETTINGS_TABS, type SettingsTab } from '~/components/Settings/settingsTabs';
import { QUIET, quietStateRules } from '~/theme/quiet';
import { el, path, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const settingsPageKey = (tab: SettingsTab) => `settings-${tab}`;

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const HAIRLINE = 'var(--tt-border-light, #f0f0f2)';

const RULES: Rule[] = [
	{ selector: '.ttsp-root', declarations: { display: 'flex', 'flex-direction': 'column', gap: '16px', width: '100%', 'min-width': '0', 'white-space': 'normal' } },
	{ selector: '.ttsp-nav', declarations: { display: 'flex', 'flex-wrap': 'wrap', gap: '8px' } },
	// Chakra's Button, size sm.
	{ selector: '.ttsp-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '32px', 'min-width': '32px', padding: '0 12px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttsp-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// The theme's outline variant (`border: 0px solid`, so its colour follows the text); the current category is solid.
	{ selector: '.ttsp-tab', declarations: { background: WASH, color: INK, 'border-color': 'currentColor', 'border-style': 'solid' } },
	{ selector: '.ttsp-tab:hover, .ttsp-tab:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttsp-tab[aria-current="page"]', declarations: { background: INK, color: CARD } },
	// Chakra merges its own solid hover (bg ttInk.600, the theme's text colour)
	// with the theme's dimming, so native hover and press both show TEXT.
	{ selector: '.ttsp-tab[aria-current="page"]:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttsp-tab[aria-current="page"]:active', declarations: { background: TEXT, opacity: '0.75' } },
	{ selector: '.ttsp-list', declarations: { display: 'flex', 'flex-direction': 'column', gap: '16px', 'min-width': '0' } },
	{ selector: '.ttsp-anchor', declarations: { width: '100%', 'scroll-margin-top': 'calc(var(--tt-nav-clearance, 54px) + 16px)' } },
	// The hairline between two sections: it takes back one gap so the next section sits where the native one does.
	{ selector: '.ttsp-line', declarations: { height: '0', 'border-top': `1px solid ${HAIRLINE}`, 'margin-bottom': '-16px' } },
	{ selector: '.ttsp-section', declarations: { display: 'block', width: '100%', 'min-width': '0', 'white-space': 'normal' } },
	{ selector: '.ttsp-summary', declarations: { ...QUIET.disclosure, 'align-items': 'flex-start', padding: '12px 0', 'padding-inline': '8px' } },
	...quietStateRules('disclosure', '.ttsp-summary'),
	{ selector: '.ttsp-copy', declarations: { flex: '1 1 0%', 'min-width': '0' } },
	{ selector: '.ttsp-eyebrow', declarations: { display: 'block', 'font-size': '14px', 'font-weight': '600', color: INK, 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttsp-description', declarations: { display: 'block', 'font-size': '12px', color: TEXT, 'margin-top': '4px', 'line-height': '1.6', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttsp-summary-text', declarations: { display: 'block', 'font-size': '12px', 'font-weight': '500', color: 'var(--tt-muted, #777783)', 'margin-top': '8px', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttsp-chevron', declarations: { ...QUIET.chevron, 'margin-top': '2px' } },
	{ selector: '.ttsp-section[open] > .ttsp-summary .ttsp-chevron', declarations: { ...QUIET.chevronOpen } },
	{ selector: '.ttsp-body', declarations: { display: 'flex', 'flex-direction': 'column', gap: '12px', 'min-width': '0', 'padding-top': '4px', 'padding-bottom': '16px' } },
	{ selector: '.ttsp-part', declarations: { display: 'contents' } },
	{ selector: '.ttsp-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },
	// Chakra's Button, default size and variant.
	{ selector: '.ttsp-login', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', 'align-self': 'flex-start', position: 'relative', height: '40px', 'min-width': '40px', padding: '0 16px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', background: INK, color: CARD, 'font-family': 'inherit', 'font-size': '16px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttsp-login:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttsp-login:active', declarations: { background: TEXT, opacity: '0.75' } },
	{ selector: '.ttsp-login:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px' } },
	{ selector: '.ttsp-text', declarations: { margin: '0' } },
	{ selector: '.ttsp-button, .ttsp-chevron, .ttsp-login', reducedMotion: true, declarations: { transition: 'none' } }
];

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

// lucide's ChevronRight, as Settings/SettingsSection.tsx draws it.
const chevron = (): Node =>
	el('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className: 'ttsp-chevron' }, [path('m9 18 6-6-6-6')]);

const summary = (eyebrow: string, description: string, summaryArg?: string): Node =>
	el('summary', { className: 'ttsp-summary' }, [
		el('div', { className: 'ttsp-copy' }, [
			el('span', { className: 'ttsp-eyebrow' }, [eyebrow]),
			el('span', { className: 'ttsp-description' }, [description]),
			...(summaryArg ? [el('span', { className: 'ttsp-summary-text' }, [`{${summaryArg}}`])] : [])
		]),
		chevron()
	]);

/** A native part, or a section's native controls. Its label shows in the Builder, where the part does not draw. */
const slot = (id: string, label: string): Node => el('div', { className: 'ttsp-part', 'data-user-shell-slot': settingsSlotName(id) }, [el('p', { className: 'ttsp-placeholder' }, [label])]);

const hairline = (id: string): Node => when(`shell.settings.line.${id}`, el('div', { className: 'ttsp-line' }));

const item = (entry: SettingsPageItem): Node => {
	if ('part' in entry) return when(`shell.settings.has.${entry.id}`, [hairline(entry.id), slot(entry.id, entry.part)]);
	const details = el('details', { className: 'ttsp-section', ...(entry.open ? { open: 'open' } : {}) }, [
		summary(entry.eyebrow, entry.description, entry.summary ? `shell.settings.summary.${entry.id}` : undefined),
		el('div', { className: 'ttsp-body' }, [slot(entry.id, entry.eyebrow)])
	]);
	return when(`shell.settings.has.${entry.id}`, [hairline(entry.id), entry.anchor ? el('div', { className: 'ttsp-anchor', id: entry.anchor }, [details]) : details]);
};

// The native page titles this with the category's id.
const signIn = (tab: SettingsTab): Node =>
	when(
		'shell.settings.has.signIn',
		el('details', { className: 'ttsp-section' }, [
			summary(tab, 'Sign in to manage these account settings.'),
			el('div', { className: 'ttsp-body' }, [act(el('button', { type: 'button', className: 'ttsp-login' }, ['Log in']), 'settings.login')])
		])
	);

const settingsPage = (tab: SettingsTab, label: string): ShellComponentDef => ({
	key: settingsPageKey(tab),
	name: `Settings: ${label}`,
	description: `The ${label} settings, in the settings page and popup: the categories and each section's title, with its controls in place.`,
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttsp-root' }, [
			el('nav', { className: 'ttsp-nav', 'aria-label': 'Settings categories' }, [
				{
					ttEach: {
						arg: 'shell.settings.tabs',
						keyField: 'id',
						node: act(
							el('a', { href: '{item.href}', className: 'ttsp-button ttsp-tab', 'aria-current': { ttIf: { arg: 'item.id', equals: tab, then: 'page' } } }, ['{item.label}']),
							'settings.tab',
							{ id: '{item.id}' }
						)
					}
				}
			]),
			el('section', { className: 'ttsp-list', 'aria-label': `${label} settings` }, [
				...SETTINGS_PAGE_ITEMS[tab].map(item),
				...(SETTINGS_SIGN_IN_TABS.has(tab) ? [signIn(tab)] : []),
				...(tab === 'admin' ? [when('shell.settings.has.adminOnly', el('p', { className: 'ttsp-text' }, ['Admin settings are available to administrators.']))] : [])
			])
		])
	])
});

/** Each category's page Component. */
export const thingtimeSettingsPageComponents = Object.fromEntries(SETTINGS_TABS.map(({ id, label }) => [id, settingsPage(id, label)])) as Record<SettingsTab, ShellComponentDef>;
