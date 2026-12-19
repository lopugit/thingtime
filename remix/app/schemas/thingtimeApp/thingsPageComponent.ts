// The Thingtime app's Things library (/things), as a plain Component
// definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// Things library draws this in place of its native layout. The page keeps
// loading, caching, selection and permissions; a viewer's own saved page
// (pageKey `thingtime-things`) replaces the definition here.
//
// Like the Thing page and the profile, every part is an ordinary editable
// block and nothing here reaches app state directly:
//   • it reads `shell.things.*` (labels, which view and kind are chosen, which
//     controls and messages apply, and which parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the settings and New
//     menus, the search box, the sort and group menus, the breadcrumbs, the
//     folder tree, the pinned Things and the Things themselves.
//
// The sizes and colours match the native page (Things/ThingsPage.tsx and
// Chakra's Button) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: the Things page loads it in Builder mode.

import { el, icon, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_THINGS_PAGE_KEY = 'things';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/** A native part, shown only when it has something to show. */
const slot = (part: string, name: string, className: string): Node => when(`shell.things.has.${part}`, el('div', { className, 'data-user-shell-slot': name }));

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #26262b)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const FAINT = 'var(--tt-faint, #b6b6c0)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const ACCENT_SOFT = 'var(--tt-accent-soft, rgba(244, 114, 182, 0.12))';
const MONO = 'var(--tt-font-mono, monospace)';
// theme/rainbow.ts RAINBOW_TEXT, on the page's slow 12s loop.
const RAINBOW_TEXT = 'var(--tt-gradient-rainbow-x, linear-gradient(90deg, #f34a4a, #ffbc48, #58ca70, #47b5e6, #a555e8, #f34a4a))';
// Chakra's sm and md breakpoints (30em, 48em).
const SM = 480;
const MD = 768;

const RULES: Rule[] = [
	// The page: full height, one centred column, 1100px from md.
	{ selector: '.ttk-shell', declarations: { display: 'flex', 'justify-content': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))', 'padding-bottom': '64px' } },
	{ selector: '.ttk-column', declarations: { display: 'flex', 'flex-direction': 'column', gap: '16px', width: '100%', 'max-width': '100%', 'min-width': '0', 'box-sizing': 'border-box', 'padding-top': '16px', 'padding-inline': '16px' } },
	{ selector: '.ttk-column', minWidth: SM, declarations: { 'padding-top': '24px' } },
	{ selector: '.ttk-column', minWidth: MD, declarations: { width: '1100px' } },

	{ selector: '.ttk-row', declarations: { display: 'flex', 'flex-wrap': 'wrap', gap: '12px' } },
	{ selector: '.ttk-eyebrow-row', declarations: { 'align-items': 'baseline' } },
	{ selector: '.ttk-title-row', declarations: { 'align-items': 'center' } },
	{ selector: '.ttk-mono', declarations: { margin: '0', color: FAINT, 'font-family': MONO, 'font-size': '10px', 'text-transform': 'uppercase' } },
	{ selector: '.ttk-title', declarations: { margin: '0', 'font-size': '28px', 'font-weight': '800', background: RAINBOW_TEXT, 'background-size': '300% 300%', '-webkit-background-clip': 'text', 'background-clip': 'text', color: 'transparent', '-webkit-text-fill-color': 'transparent', animation: 'moving-rainbow 12s linear infinite' } },
	{ selector: '.ttk-title', minWidth: SM, declarations: { 'font-size': '34px' } },
	{ selector: '.ttk-spacer', declarations: { flex: '1' } },
	{ selector: '.ttk-inline', declarations: { display: 'contents' } },
	// Chakra Spinner, size xs.
	{ selector: '.ttk-spinner', declarations: { display: 'inline-block', width: '12px', height: '12px', 'border-width': '2px', 'border-style': 'solid', 'border-color': 'currentColor', 'border-bottom-color': 'transparent', 'border-left-color': 'transparent', 'border-radius': '99999px', animation: 'spin 0.45s linear infinite' } },

	// Chakra Button, size sm (the app's default), in its quiet variants
	// (Providers/Chakra/Components/Button.tsx).
	{ selector: '.ttk-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '32px', 'min-width': '32px', padding: '0 12px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttk-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	{ selector: '.ttk-ghost', declarations: { background: 'transparent', color: 'var(--tt-text, #5a5a66)' } },
	{ selector: '.ttk-ghost:hover', declarations: { background: WASH } },
	{ selector: '.ttk-ghost:active', declarations: { background: WASH_HOVER } },
	// Chakra's outline variant: `border: 0px solid`, so its colour follows the text.
	{ selector: '.ttk-quiet', declarations: { 'border-style': 'solid', 'border-color': 'currentColor', background: WASH, color: INK } },
	{ selector: '.ttk-quiet:hover, .ttk-quiet:active', declarations: { background: WASH_HOVER } },
	// The page's pills: the outline variant made round and small.
	{ selector: '.ttk-pill', declarations: { height: 'auto', 'min-height': '26px', 'min-width': 'auto', padding: 'var(--tt-things-badge-padding, 3px 8px)', 'border-radius': '999px', background: WASH, color: TEXT, 'font-size': '12px', 'font-weight': '500' } },
	{ selector: '.ttk-pill:hover', declarations: { background: WASH_HOVER } },
	{ selector: '.ttk-pill:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttk-pill[aria-pressed="true"]', declarations: { background: ACCENT_SOFT } },
	{ selector: '.ttk-pill[aria-pressed="true"]:hover', declarations: { background: 'var(--tt-accent-soft, rgba(244, 114, 182, 0.18))' } },
	{ selector: '.ttk-danger', declarations: { color: 'var(--tt-danger, #e5484d)' } },
	{ selector: '.ttk-icon-start', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0', 'margin-right': '8px' } },
	// Only the template's own icons: slot content keeps its native styles.
	{ selector: '.ttk-icon-start .ttn-icon', declarations: { display: 'block' } },

	// The toolbar and its labelled groups.
	{ selector: '.ttk-toolbar', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '16px', 'row-gap': '8px' } },
	{ selector: '.ttk-group', declarations: { display: 'flex', 'align-items': 'center', 'flex-shrink': '0', gap: '8px', 'max-width': '100%', width: 'max-content', 'flex-wrap': 'nowrap' } },
	{ selector: '.ttk-group-wrap', declarations: { 'flex-wrap': 'wrap' } },

	// Shown while Things are selected.
	{ selector: '.ttk-selection', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', gap: '8px', padding: '8px 12px', 'border-radius': '12px', background: 'var(--tt-accent-soft, rgba(244, 114, 182, 0.08))' } },
	{ selector: '.ttk-selection-count', declarations: { margin: '0', 'font-size': '13px', 'font-weight': '600' } },
	{ selector: '.ttk-status', declarations: { margin: '0', color: MUTED, 'font-size': '13px' } },

	// The folder tree beside the Things (desktop, browsing).
	{ selector: '.ttk-body', declarations: { display: 'flex', 'align-items': 'flex-start', gap: '16px' } },
	{ selector: '.ttk-tree', declarations: { 'flex-shrink': '0', 'padding-top': '4px', width: '220px' } },
	{ selector: '.ttk-main', declarations: { flex: '1', 'min-height': '45vh', 'min-width': '0' } },
	{ selector: '.ttk-mail', declarations: { 'justify-content': 'flex-start', 'margin-bottom': '16px' } },
	{ selector: '.ttk-loading', declarations: { margin: '0', padding: '24px 0', color: FAINT, 'font-size': '13px', 'text-align': 'center' } },
	{ selector: '.ttk-empty', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', gap: '8px', padding: '40px 0', color: MUTED } },
	{ selector: '.ttk-empty-icon', declarations: { margin: '0', 'font-size': '28px' } },
	{ selector: '.ttk-empty-text', declarations: { margin: '0', 'font-size': '13px' } },
	{ selector: '.ttk-more', declarations: { display: 'flex', 'justify-content': 'center', padding: '16px 0' } },

	{ selector: '.ttk-button, .ttk-title, .ttk-spinner', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

// lucide-react's shapes, as the native page draws them.
const ICONS = {
	package: () => icon([path('M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z'), path('M12 22V12'), path('M3.29 7 12 12 20.71 7'), path('m7.5 4.27 9 5.15')], 14),
	grid: () => icon([el('rect', { width: 7, height: 7, x: 3, y: 3, rx: 1 }), el('rect', { width: 7, height: 7, x: 14, y: 3, rx: 1 }), el('rect', { width: 7, height: 7, x: 14, y: 14, rx: 1 }), el('rect', { width: 7, height: 7, x: 3, y: 14, rx: 1 })], 13),
	rows: () => icon([el('rect', { width: 18, height: 18, x: 3, y: 3, rx: 2 }), path('M21 9H3'), path('M21 15H3')], 13),
	columns: () => icon([el('rect', { width: 18, height: 18, x: 3, y: 3, rx: 2 }), path('M9 3v18'), path('M15 3v18')], 13),
	tag: () => icon([path('M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z'), el('circle', { cx: 7.5, cy: 7.5, r: 0.5, fill: 'currentColor' })], 13),
	eye: () => icon([path('M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0'), el('circle', { cx: 12, cy: 12, r: 3 })], 13),
	folderDown: () => icon([path('M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'), path('M12 10v6'), path('m15 13-3 3-3-3')], 13),
	folderOpen: () => icon([path('m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2')], 18)
};

const iconStart = (svg: Node): Node => el('span', { className: 'ttk-icon-start', 'aria-hidden': 'true' }, [svg]);

/** One of the page's pills; `on` marks the chosen one. */
const pill = (label: Node[], command: string, inputs: Record<string, unknown> = {}, on?: string, extra = ''): Record<string, unknown> =>
	act(el('button', { type: 'button', className: `ttk-button ttk-pill${extra ? ` ${extra}` : ''}`, ...(on ? { 'aria-pressed': pressed(on) } : {}) }, label), command, inputs);

/** A labelled toolbar group. */
const group = (label: string, children: Node[], wrap = false): Node => el('div', { className: wrap ? 'ttk-group ttk-group-wrap' : 'ttk-group' }, [el('p', { className: 'ttk-mono' }, [label]), ...children]);

const header = (): Node[] => [
	el('div', { className: 'ttk-row ttk-eyebrow-row' }, [
		el('p', { className: 'ttk-mono' }, ['Thingtime · Things']),
		act(el('a', { href: '/things?files=thingtime', className: 'ttk-button ttk-ghost' }, ['Browse files']), 'things.go', { to: 'files' })
	]),
	el('div', { className: 'ttk-row ttk-title-row' }, [
		el('h1', { className: 'ttk-title', tabIndex: '-1' }, ['{shell.things.title}']),
		el('div', { className: 'ttk-spacer' }),
		when('shell.things.archive.visible', pill([iconStart(ICONS.package()), '{shell.things.archive.label}'], 'things.archive.toggle', {}, 'shell.things.archive.on')),
		when('shell.things.busy.visible', el('div', { className: 'ttk-spinner', role: 'status', 'aria-label': '{shell.things.busy.label}' })),
		slot('settings', 'things-settings', 'ttk-inline'),
		slot('create', 'things-create', 'ttk-inline')
	])
];

const toolbar = (): Node =>
	el('div', { className: 'ttk-toolbar' }, [
		when('shell.things.transfer.import', pill(['Import…'], 'things.import')),
		when('shell.things.transfer.paste', pill(['Paste'], 'things.paste')),
		when('shell.things.transfer.download', pill(['Download…'], 'things.download')),
		when(
			'shell.things.folderArchive.visible',
			act(el('button', { type: 'button', className: 'ttk-button ttk-pill', title: 'Every stored file in this folder (and its sub-folders) as one ZIP' }, [iconStart(ICONS.folderDown()), '{shell.things.folderArchive.label}']), 'things.download.folder')
		),
		group('view', [
			pill([iconStart(ICONS.grid()), 'Grid'], 'things.view', { view: 'grid' }, 'shell.things.view.grid'),
			pill([iconStart(ICONS.rows()), 'List'], 'things.view', { view: 'list' }, 'shell.things.view.list'),
			when('shell.things.view.columnsAvailable', pill([iconStart(ICONS.columns()), 'Columns'], 'things.view', { view: 'columns' }, 'shell.things.view.columns'))
		]),
		group('show', [pill([iconStart(ICONS.tag()), 'Names'], 'things.display', { mode: 'name' }, 'shell.things.display.names'), pill([iconStart(ICONS.eye()), 'Previews'], 'things.display', { mode: 'preview' }, 'shell.things.display.previews')]),
		group('arrange', [slot('sort', 'things-sort', 'ttk-inline'), slot('group', 'things-group', 'ttk-inline')]),
		group('kind', [{ ttEach: { arg: 'shell.things.kinds', keyField: 'id', node: pill(['{item.label}'], 'things.kind', { id: '{item.id}' }, 'item.active') } }], true),
		when('shell.things.clipboard.visible', [
			el('div', { className: 'ttk-spacer' }),
			act(el('button', { type: 'button', className: 'ttk-button ttk-pill', 'aria-pressed': 'true' }, ['{shell.things.clipboard.label}']), 'things.paste'),
			act(el('button', { type: 'button', className: 'ttk-button ttk-pill', 'aria-label': 'Clear the Things waiting to be pasted' }, ['✕']), 'things.clipboard.clear')
		])
	]);

const selection = (): Node =>
	when(
		'shell.things.selection.visible',
		el('div', { className: 'ttk-selection' }, [
			el('p', { className: 'ttk-selection-count' }, ['{shell.things.selection.label}']),
			el('div', { className: 'ttk-spacer' }),
			pill(['📁 Move'], 'things.selection', { action: 'move' }),
			pill(['🌐 Share'], 'things.selection', { action: 'share' }),
			pill(['📋 Copy'], 'things.selection', { action: 'copy' }),
			pill(['✂️ Cut'], 'things.selection', { action: 'cut' }),
			pill(['🗑️ Delete'], 'things.selection', { action: 'delete' }, undefined, 'ttk-danger'),
			pill(['✕ Clear'], 'things.selection', { action: 'clear' })
		])
	);

const main = (): Node =>
	// Right-clicking the empty space here opens the page's background menu.
	el('div', { className: 'ttk-main', 'data-user-things-background': 'true' }, [
		when('shell.things.mail', act(el('a', { href: '/things?mail=1', className: 'ttk-button ttk-quiet ttk-mail' }, [iconStart(ICONS.folderOpen()), 'Mail']), 'things.go', { to: 'mail' })),
		slot('pinned', 'things-pinned', 'ttk-part'),
		when('shell.things.loading.visible', el('p', { className: 'ttk-loading' }, ['{shell.things.loading.text}'])),
		slot('content', 'things-content', 'ttk-part'),
		when('shell.things.empty.visible', el('div', { className: 'ttk-empty' }, [el('p', { className: 'ttk-empty-icon' }, ['{shell.things.empty.icon}']), el('p', { className: 'ttk-empty-text' }, ['{shell.things.empty.text}'])])),
		when('shell.things.more.visible', el('div', { className: 'ttk-more' }, [act(el('button', { type: 'button', className: 'ttk-button ttk-quiet' }, ['{shell.things.more.label}']), 'things.more')]))
	]);

export const thingtimeThingsPageComponent: ShellComponentDef = {
	key: THINGTIME_THINGS_PAGE_KEY,
	name: 'Things page',
	description: 'The Thingtime Things library: the title, toolbar, selection actions and messages, with the menus, search, breadcrumbs, folder tree, pinned Things and your Things in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttk-shell' }, [
			el('div', { className: 'ttk-column' }, [
				...header(),
				slot('search', 'things-search', 'ttk-part'),
				toolbar(),
				selection(),
				slot('breadcrumbs', 'things-breadcrumbs', 'ttk-part'),
				when('shell.things.search.active', el('p', { className: 'ttk-status' }, ['{shell.things.search.status}'])),
				el('div', { className: 'ttk-body' }, [slot('tree', 'things-tree', 'ttk-tree'), main()])
			])
		])
	])
};
