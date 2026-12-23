// The Thingtime app's password manager page (/passwords), as a plain Component
// definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// page draws this in place of its native layout. A viewer's own saved page
// (pageKey `thingtime-passwords`) replaces the definition here.
//
// Every region of this page is already a set of editable layouts of its own
// (Settings/SettingsDocumentHost.tsx), which people may have changed, so this
// Component only arranges the regions:
//   • each region is a slot (`data-user-shell-slot`) that draws the native part;
//   • the two notices, the open entry's card and the columns are ordinary blocks;
//   • it reads `shell.passwords.*`, which holds layout state only (which columns
//     show, the error text, which parts have content). No entry, draft or vault
//     ever reaches a template;
//   • it sends no commands: the parts carry their own controls.
//
// Each slot appears once and stays in place in every state. A slot that moved
// would remount its native part and drop what the person is typing, so the
// columns change through `data-user-view` and the rules below.
//
// The sizes and colours match the native page (Passwords/PasswordManager.tsx) so
// switching the interface moves nothing.
//
// Keep this module free of heavy imports: the page loads it in Builder mode.

import { el, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_PASSWORDS_PAGE_KEY = 'passwords';

/** A native part's place. Its label shows only in the Builder. */
const slot = (part: string, name: string, label: string): Node => when(`shell.passwords.has.${part}`, el('div', { className: 'ttpw-part', 'data-user-shell-slot': name }, [el('p', { className: 'ttpw-placeholder' }, [label])]));

// Chakra's md breakpoint (48em).
const MD = 768;

const RULES: Rule[] = [
	{ selector: '.ttpw-page', declarations: { width: '100%', 'max-width': '1100px', 'margin-inline': 'auto', padding: '24px 12px' } },
	{ selector: '.ttpw-page', minWidth: MD, declarations: { 'padding-inline': '24px' } },
	{ selector: '.ttpw-part', declarations: { display: 'contents' } },
	{ selector: '.ttpw-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: 'var(--tt-muted, #9a9aa6)', 'font-size': '12px' } },
	{ selector: '.ttpw-notice', declarations: { margin: '16px 0 0' } },
	{ selector: '.ttpw-error', declarations: { margin: '16px 0 0', color: 'var(--chakra-colors-red-600)' } },
	{ selector: '.ttpw-verification', declarations: { 'margin-top': '16px' } },

	// One column on a phone: vaults, the list, then the open entry.
	{ selector: '.ttpw-columns', declarations: { display: 'grid', 'margin-top': '24px', 'column-gap': '20px', 'row-gap': '0', 'align-items': 'start', 'grid-template-columns': 'minmax(0, 1fr)', 'grid-template-areas': '"nav" "list" "editor"' } },
	// Wider: the vault rail beside the list, or an open entry beside both.
	{ selector: '.ttpw-columns[data-user-view="rail"]', minWidth: MD, declarations: { 'grid-template-columns': '248px minmax(0, 1fr)', 'grid-template-areas': '"nav list"' } },
	{ selector: '.ttpw-columns[data-user-view="entry"]', minWidth: MD, declarations: { 'grid-template-columns': 'minmax(0, 34%) minmax(0, 1fr)', 'grid-template-rows': 'auto 1fr', 'grid-template-areas': '"nav editor" "list editor"' } },
	// The native rail is sticky inside this column, so the column fills its row.
	{ selector: '.ttpw-vaults', declarations: { 'grid-area': 'nav', 'align-self': 'stretch', 'min-width': '0' } },
	{ selector: '.ttpw-list', declarations: { 'grid-area': 'list', 'min-width': '0' } },
	{ selector: '.ttpw-entry', declarations: { 'grid-area': 'editor', 'min-width': '0', 'margin-top': '20px', padding: '16px', 'border-radius': '12px', background: 'var(--tt-card, #fff)', 'box-shadow': 'var(--tt-shadow-card)' } },
	{ selector: '.ttpw-entry', minWidth: MD, declarations: { 'margin-top': '0' } }
];

const page = (): Node =>
	el('div', { className: 'ttpw-page' }, [
		slot('toolbar', 'passwords-toolbar', 'Title, Add password, Import, Export and Hide values'),
		slot('setup', 'passwords-setup', 'An authenticator setup waiting to be added'),
		when('shell.passwords.unconfigured', el('p', { className: 'ttpw-notice' }, ['Password encryption needs deployment configuration before you can save entries.'])),
		el('div', { className: 'ttpw-verification' }, [slot('verification', 'passwords-verification', 'Password confirmation settings')]),
		slot('passkey', 'passwords-passkey', 'Passkey and AutoFill setup'),
		when('shell.passwords.error', el('p', { className: 'ttpw-error', role: 'alert' }, ['{shell.passwords.error}'])),
		el('div', { className: 'ttpw-columns', 'data-user-view': '{shell.passwords.view}' }, [
			el('div', { className: 'ttpw-vaults' }, [slot('vaults', 'passwords-vaults', 'Your vaults and invitations')]),
			el('div', { className: 'ttpw-list' }, [
				slot('vaultHeader', 'passwords-vault-header', 'The chosen vault, with Share & settings'),
				slot('filters', 'passwords-filters', 'Search and sort'),
				slot('list', 'passwords-list', 'Your entries'),
				slot('status', 'passwords-status', 'Loading, empty and Load more')
			]),
			when('shell.passwords.has.editor', el('div', { className: 'ttpw-entry' }, [slot('editor', 'passwords-editor', 'The open entry')]))
		])
	]);

export const thingtimePasswordsPageComponent: ShellComponentDef = {
	key: THINGTIME_PASSWORDS_PAGE_KEY,
	name: 'Passwords page',
	description: 'The password manager page: its notices and columns, with the toolbar, confirmation settings, passkey setup, vaults, list and open entry in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [page()])
};
