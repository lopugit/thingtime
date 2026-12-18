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
//     whole (notifications, connected apps…) are one slot each;
//   • a section with rows (link previews, privacy, appearance…) draws each row
//     from `shell.settings.rows.<section>`: its label, hint and switch are
//     blocks (`settings.switch`), another control (a select) is a native slot
//     keyed `<section>~<row>`, and a row with no label (a status line, the
//     passkeys list) is one too. Rows are set apart, packed in one column, or
//     a dense list of switches under a heading (Close menu after click);
//   • a section whose title changes with the device (This Mac / This device)
//     reads it from `shell.settings.title.<section>`.
//
// The sections come from Settings/settingsPageItems.ts, the same list the
// native settings draw, so the two never drift. The sizes and colours match Settings/SettingsSection.tsx, theme/quiet.ts and
// Chakra's Button so switching the interface moves nothing.

import { SETTINGS_PAGE_ITEMS, SETTINGS_SIGN_IN_TABS, settingsSlotName, type SettingsPageItem, type SettingsRowsLayout } from '~/components/Settings/settingsPageItems';
import { SETTINGS_TABS, type SettingsTab } from '~/components/Settings/settingsTabs';
import { QUIET, quietStateRules } from '~/theme/quiet';
import { el, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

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
	// A row: Settings/SettingsSection.tsx SettingRow.
	{ selector: '.ttsp-row', declarations: { display: 'flex', 'align-items': 'center', gap: '12px', 'flex-wrap': 'wrap', padding: '8px 0', 'white-space': 'normal', 'min-width': '0' } },
	{ selector: '.ttsp-row-copy', declarations: { 'min-width': '0', flex: '1 1 220px', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttsp-row-label', declarations: { margin: '0', 'font-size': '14px', color: INK } },
	{ selector: '.ttsp-row-hint', declarations: { margin: '0', 'font-size': '12px', color: MUTED } },
	{ selector: '.ttsp-row-end', declarations: { 'margin-left': 'auto', 'min-width': '0', 'max-width': '100%', flex: '0 1 auto' } },
	// Packed rows: one column with no gap between them.
	{ selector: '.ttsp-rows', declarations: { display: 'flex', 'flex-direction': 'column', 'min-width': '0' } },
	// A dense list of switches (Settings/SettingsSection.tsx DenseRows): a heading, then compact rows, a level-1 row indented under the one before.
	{ selector: '.ttsp-dense', declarations: { display: 'flex', 'flex-direction': 'column', padding: '8px 0', 'min-width': '0' } },
	{ selector: '.ttsp-dense-heading', declarations: { 'padding-bottom': '8px' } },
	{ selector: '.ttsp-dense-label', declarations: { margin: '0', 'font-size': '14px' } },
	{ selector: '.ttsp-dense-hint', declarations: { margin: '0', 'font-size': '12px', opacity: '0.55' } },
	{ selector: '.ttsp-dense-row', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '16px', padding: '4px 0' } },
	{ selector: '.ttsp-dense-row-1', declarations: { padding: '2px 0 2px 16px' } },
	{ selector: '.ttsp-dense-row-1 .ttsp-dense-label', declarations: { 'font-size': '12px', opacity: '0.8' } },
	{ selector: '.ttsp-dense-row .ttsp-switch-root', declarations: { 'margin-left': 'auto' } },
	// Chakra's Switch, size md, with the theme's track colours (Providers/Chakra/theme.tsx).
	{ selector: '.ttsp-switch-root', declarations: { display: 'inline-block', position: 'relative', 'vertical-align': 'middle', 'line-height': '0' } },
	{ selector: '.ttsp-switch', declarations: { display: 'inline-flex', 'justify-content': 'flex-start', 'box-sizing': 'content-box', width: '30px', height: '16px', padding: '2px', 'border-width': '0', 'border-radius': '9999px', background: 'var(--tt-faint, #e0e0e0)', cursor: 'pointer', 'flex-shrink': '0', outline: 'none', transition: 'background-color .15s' } },
	{ selector: '.ttsp-switch[aria-checked="true"]', declarations: { background: 'var(--tt-rainbow-3, #58ca70)' } },
	{ selector: '.ttsp-switch:disabled', declarations: { opacity: '0.4', cursor: 'not-allowed' } },
	{ selector: '.ttsp-switch:focus-visible', declarations: { 'box-shadow': 'var(--chakra-shadows-outline, 0 0 0 3px rgba(66, 153, 225, 0.6))' } },
	{ selector: '.ttsp-thumb', declarations: { width: '16px', height: '16px', 'border-radius': '9999px', background: '#ffffff', transition: 'transform .2s' } },
	{ selector: '.ttsp-switch[aria-checked="true"] .ttsp-thumb', declarations: { transform: 'translateX(14px)' } },
	// Chakra's Switch, size sm.
	{ selector: '.ttsp-switch-sm', declarations: { width: '22px', height: '12px' } },
	{ selector: '.ttsp-switch-sm .ttsp-thumb', declarations: { width: '12px', height: '12px' } },
	{ selector: '.ttsp-switch-sm[aria-checked="true"] .ttsp-thumb', declarations: { transform: 'translateX(10px)' } },
	{ selector: '.ttsp-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },
	// Chakra's Button, default size and variant.
	{ selector: '.ttsp-login', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', 'align-self': 'flex-start', position: 'relative', height: '40px', 'min-width': '40px', padding: '0 16px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', background: INK, color: CARD, 'font-family': 'inherit', 'font-size': '16px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttsp-login:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttsp-login:active', declarations: { background: TEXT, opacity: '0.75' } },
	{ selector: '.ttsp-login:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px' } },
	{ selector: '.ttsp-text', declarations: { margin: '0' } },
	{ selector: '.ttsp-button, .ttsp-chevron, .ttsp-login, .ttsp-switch, .ttsp-thumb', reducedMotion: true, declarations: { transition: 'none' } }
];

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

// lucide's ChevronRight, as Settings/SettingsSection.tsx draws it.
const chevron = (): Node =>
	el('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className: 'ttsp-chevron' }, [path('m9 18 6-6-6-6')]);

const summary = (eyebrow: string, description: string, summaryArg?: string): Node =>
	el('summary', { className: 'ttsp-summary' }, [
		el('div', { className: 'ttsp-copy' }, [
			el('span', { className: 'ttsp-eyebrow' }, [eyebrow]),
			...(description ? [el('span', { className: 'ttsp-description' }, [description])] : []),
			...(summaryArg ? [el('span', { className: 'ttsp-summary-text' }, [`{${summaryArg}}`])] : [])
		]),
		chevron()
	]);

/** A native part, or a section's native controls. Its label shows in the Builder, where the part does not draw. */
const slot = (id: string, label: string): Node => el('div', { className: 'ttsp-part', 'data-user-shell-slot': settingsSlotName(id) }, [el('p', { className: 'ttsp-placeholder' }, [label])]);

/** A row's native control or part, keyed `<section>~<row>`. */
const rowSlot = (name: string, label: string): Node => el('div', { className: 'ttsp-part', 'data-user-shell-slot': name, 'data-user-shell-key': '{item.key}' }, [el('p', { className: 'ttsp-placeholder' }, [label])]);

// A row's switch: Chakra's, size md (or sm in a dense list).
const rowSwitch = (section: string, className = 'ttsp-switch'): Node =>
	el('span', { className: 'ttsp-switch-root' }, [
		act(
			el(
				'button',
				{ type: 'button', role: 'switch', className, 'aria-label': '{item.switchLabel}', 'aria-checked': pressed('item.checked'), disabled: { ttIf: { arg: 'item.disabled', then: 'disabled' } } },
				[el('span', { className: 'ttsp-thumb', 'aria-hidden': 'true' })]
			),
			'settings.switch',
			{ section, id: '{item.id}' }
		)
	]);

// One row of a section's rows (Settings/settingsRows.ts): a label and hint,
// then its switch (blocks) or its native control; a row with no label is a
// native part.
const row = (section: string): Node =>
	when(
		'item.native',
		rowSlot('settings-row', '{item.id}'),
		el('div', { className: 'ttsp-row', id: { ttIf: { arg: 'item.anchor', then: '{item.anchor}' } } }, [
			el('div', { className: 'ttsp-row-copy' }, [el('p', { className: 'ttsp-row-label' }, ['{item.label}']), when('item.hint', el('p', { className: 'ttsp-row-hint' }, ['{item.hint}']))]),
			el('div', { className: 'ttsp-row-end' }, [when('item.switch', rowSwitch(section)), when('item.control', rowSlot('settings-row-control', '{item.label}'))])
		])
	);

// One row of a dense list: a switch row (indented by its level), or the
// list's heading (a row without a switch).
const denseRow = (section: string): Node =>
	when(
		'item.native',
		rowSlot('settings-row', '{item.id}'),
		when(
			'item.switch',
			el('div', { className: 'ttsp-dense-row ttsp-dense-row-{item.level}' }, [el('p', { className: 'ttsp-dense-label' }, ['{item.label}']), rowSwitch(section, 'ttsp-switch ttsp-switch-sm')]),
			el('div', { className: 'ttsp-dense-heading' }, [el('p', { className: 'ttsp-dense-label' }, ['{item.label}']), when('item.hint', el('p', { className: 'ttsp-dense-hint' }, ['{item.hint}']))])
		)
	);

// A section's rows, laid out as settingsPageItems.ts says.
const rows = (id: string, layout: SettingsRowsLayout): Node => {
	const each = { ttEach: { arg: `shell.settings.rows.${id}`, keyField: 'id', node: layout === 'dense' ? denseRow(id) : row(id) } };
	return layout === true ? each : el('div', { className: layout === 'dense' ? 'ttsp-dense' : 'ttsp-rows' }, [each]);
};

const hairline = (id: string): Node => when(`shell.settings.line.${id}`, el('div', { className: 'ttsp-line' }));

const item = (entry: SettingsPageItem): Node => {
	if ('part' in entry) return when(`shell.settings.has.${entry.id}`, [hairline(entry.id), slot(entry.id, entry.part)]);
	const body = entry.rows ? rows(entry.id, entry.rows) : slot(entry.id, entry.eyebrow);
	const details = el('details', { className: 'ttsp-section', ...(entry.open ? { open: 'open' } : {}) }, [
		summary(entry.title ? `{shell.settings.title.${entry.id}}` : entry.eyebrow, entry.description, entry.summary ? `shell.settings.summary.${entry.id}` : undefined),
		el('div', { className: 'ttsp-body' }, [body])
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
