// The Thingtime app's schemas browse page (/schemas), as a plain Component
// definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// page draws this in place of its native layout. The page keeps the query, the
// view, sort and show choices, browsing, caching, paging and every schema
// card's own controls; a viewer's own saved page (pageKey `thingtime-schemas`)
// replaces the definition here.
//
// Like the other app pages, every part is an ordinary editable block and
// nothing here reaches app state directly:
//   • it reads `shell.schemasPage.*` (the chosen view, sort and show, whether a
//     page is loading, the count line, which parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the query box, the
//     Schema builder and the infinite-scroll marker. Each schema card repeats
//     one slot keyed by `data-user-shell-key` and draws the native card, with
//     its live sample render, reactions, library, fork and create controls.
// The feed, grid and columns containers are blocks, so a person can change the
// gaps, the grid's column width or the column count.
//
// The sizes and colours match the native page (Schemas/SchemasBrowsePage.tsx
// and Chakra's Button) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: the page loads it in Builder mode.

import { el, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_SCHEMAS_PAGE_KEY = 'schemas';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/**
 * A native part, shown only when it has something to show. Its label shows in
 * the Builder, where the part itself does not draw, so it stays selectable.
 */
const slot = (part: string, name: string, label: string): Node => when(`shell.schemasPage.has.${part}`, el('div', { className: 'ttsc-part', 'data-user-shell-slot': name }, [el('p', { className: 'ttsc-placeholder' }, [label])]));

/** One native schema card, keyed by its schema; `className` wraps it in a cell. */
const card = (className = 'ttsc-part'): Node => el('div', { className, 'data-user-shell-slot': 'schemas-card', 'data-user-shell-key': '{item.id}' }, [el('p', { className: 'ttsc-placeholder' }, ['🧬 A schema'])]);
const cards = (node: Node): Node => ({ ttEach: { arg: 'shell.schemasPage.cards', keyField: 'id', node } });

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const FAINT = 'var(--tt-faint, #b6b6c0)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const MONO = 'var(--tt-font-mono, monospace)';
// Chakra's own solid variant for `colorScheme="pink"`, which native Search
// and Create a Schema use: a fixed pink that no theme changes.
// shortcut: matches native for parity; move both to --tt-accent and
// --tt-accent-contrast once the native page uses the theme's accent.
const PINK = 'var(--chakra-colors-pink-500, #D53F8C)';
const PINK_HOVER = 'var(--chakra-colors-pink-600, #B83280)';
const PINK_ACTIVE = 'var(--chakra-colors-pink-700, #97266D)';
// Chakra's md (48em) and xl (80em) breakpoints: the columns view's 2 and 3 columns.
const MD = 768;
const XL = 1280;

// lucide-react's shapes, as the native page draws them.
const svg = (shapes: Node[], size: number, className = 'ttsc-icon'): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className }, shapes);
const rect = (x: number, y: number, size: number, rx: number): Node => el('rect', { width: size, height: size, x, y, rx });
const ICONS = {
	search: () => svg([path('m21 21-4.34-4.34'), el('circle', { cx: 11, cy: 11, r: 8 })], 18, 'ttsc-icon ttsc-field-icon'),
	book: () => svg([path('M12 7v14'), path('M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z')], 13, 'ttsc-icon ttsc-docs-icon'),
	feed: () => svg([rect(3, 3, 18, 2), path('M21 9H3'), path('M21 15H3')], 13),
	grid: () => svg([rect(3, 3, 7, 1), rect(14, 3, 7, 1), rect(14, 14, 7, 1), rect(3, 14, 7, 1)], 13),
	columns: () => svg([rect(3, 3, 18, 2), path('M9 3v18'), path('M15 3v18')], 13),
	library: () => svg([path('m16 6 4 14'), path('M12 6v14'), path('M8 8v12'), path('M4 4v16')], 13),
	plus: () => svg([path('M5 12h14'), path('M12 5v14')], 14)
};
/** Chakra's leftIcon: the icon before the label, 0.5rem apart. */
const iconStart = (icon: Node): Node => el('span', { className: 'ttsc-icon-start', 'aria-hidden': 'true' }, [icon]);

const RULES: Rule[] = [
	// The page column: 760px for the feed, 1180px for the grid and columns.
	{ selector: '.ttsc-shell', declarations: { display: 'flex', 'justify-content': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)' } },
	{ selector: '.ttsc-column', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '20px', 'column-gap': '20px', width: '100%', 'max-width': '1180px', 'padding-inline': '16px', 'padding-bottom': '96px', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 36px)' } },
	{ selector: '.ttsc-column[data-user-view="feed"]', declarations: { 'max-width': '760px' } },
	{ selector: '.ttsc-part', declarations: { display: 'contents' } },
	{ selector: '.ttsc-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },
	{ selector: '.ttsc-icon', declarations: { display: 'block' } },
	{ selector: '.ttsc-icon-start', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0', 'margin-right': '8px' } },

	// The title row.
	{ selector: '.ttsc-head', declarations: { display: 'flex', 'align-items': 'baseline', 'flex-wrap': 'wrap', 'column-gap': '12px', 'row-gap': '12px' } },
	{ selector: '.ttsc-title', declarations: { margin: '0', color: INK, 'font-size': '24px', 'font-weight': '800', 'line-height': '1.5' } },
	{ selector: '.ttsc-subtitle', declarations: { margin: '0', color: MUTED, 'font-size': '14px', 'line-height': '1.5' } },
	{ selector: '.ttsc-spacer', declarations: { flex: '1' } },
	{ selector: '.ttsc-docs', declarations: { color: MUTED } },
	{ selector: '.ttsc-docs-icon', declarations: { 'margin-right': '6px' } },

	// The query field: one wash, page-sized, with an accent ring while typing.
	{ selector: '.ttsc-frame', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '100%', height: '36px', overflow: 'hidden', 'border-radius': 'var(--tt-radius-sm, 8px)' } },
	{ selector: '.ttsc-field', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '8px', width: '100%', height: '100%', 'padding-inline': '12px', 'border-radius': 'var(--tt-radius-sm, 8px)', background: WASH } },
	{ selector: '.ttsc-field:focus-within', declarations: { 'box-shadow': 'inset 0 0 0 2px var(--tt-accent, hotpink)' } },
	{ selector: '.ttsc-field-icon', declarations: { color: MUTED } },

	// Chakra Button (Providers/Chakra/Components/Button.tsx), sizes xs and sm.
	{ selector: '.ttsc-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '24px', 'min-width': '24px', padding: '0 8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '12px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttsc-sm', declarations: { height: '32px', 'min-width': '32px', padding: '0 12px', 'font-size': '14px' } },
	{ selector: '.ttsc-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// Chakra's _disabled, which isLoading also sets.
	{ selector: '.ttsc-button[aria-disabled="true"]', declarations: { opacity: '0.4', cursor: 'not-allowed', 'box-shadow': 'none' } },
	// solid pink: Chakra's own fill for colorScheme pink.
	{ selector: '.ttsc-pink', declarations: { background: PINK, color: CARD } },
	{ selector: '.ttsc-pink:hover', declarations: { background: PINK_HOVER } },
	{ selector: '.ttsc-pink:active', declarations: { background: PINK_ACTIVE } },
	{ selector: '.ttsc-pink[aria-disabled="true"]', declarations: { background: PINK, opacity: '0.4' } },
	// outline: the quiet wash, `border: 0px solid` so its colour follows the text.
	{ selector: '.ttsc-quiet', declarations: { 'border-style': 'solid', 'border-color': 'currentColor', background: WASH, color: INK } },
	{ selector: '.ttsc-quiet:hover, .ttsc-quiet:active', declarations: { background: WASH_HOVER } },
	// ghost: text only.
	{ selector: '.ttsc-ghost', declarations: { background: 'transparent' } },
	{ selector: '.ttsc-ghost:hover', declarations: { background: WASH } },
	{ selector: '.ttsc-ghost:active', declarations: { background: WASH_HOVER } },
	// Chakra's isLoading: the label keeps its width, hidden under a spinner.
	{ selector: '.ttsc-busy', declarations: { display: 'inline-grid', 'place-items': 'center' } },
	{ selector: '.ttsc-busy-label, .ttsc-busy-spinner', declarations: { 'grid-area': '1 / 1' } },
	{ selector: '.ttsc-busy-label', declarations: { opacity: '0' } },
	{ selector: '.ttsc-spinner', declarations: { display: 'inline-block', width: '1em', height: '1em', 'border-width': '2px', 'border-style': 'solid', 'border-color': 'currentColor', 'border-bottom-color': 'transparent', 'border-left-color': 'transparent', 'border-radius': '99999px', animation: 'spin 0.45s linear infinite' } },

	// The view, sort and show pills, and Create a Schema at the end.
	{ selector: '.ttsc-controls', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttsc-group', declarations: { display: 'contents' } },
	{ selector: '.ttsc-gap', declarations: { width: '8px' } },
	{ selector: '.ttsc-label', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '11px', 'letter-spacing': '0.08em', 'text-transform': 'uppercase', 'line-height': '1.5' } },
	// A pill: the ink fill when chosen, the wash otherwise. Native hovers dim it.
	{ selector: '.ttsc-pill', declarations: { height: '28px', 'min-width': '32px', padding: '0 12px', 'border-radius': '9999px', background: WASH, color: 'var(--tt-text, #33333c)' } },
	{ selector: '.ttsc-pill:hover', declarations: { background: WASH_HOVER, opacity: '0.85' } },
	{ selector: '.ttsc-pill[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	{ selector: '.ttsc-pill:active', declarations: { background: TEXT, opacity: '0.75' } },

	// The count line, the cards and the empty card.
	{ selector: '.ttsc-count', declarations: { margin: '0', color: FAINT, 'font-size': '12px', 'line-height': '1.5' } },
	{ selector: '.ttsc-feed', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '12px', 'column-gap': '12px' } },
	{ selector: '.ttsc-grid', declarations: { display: 'grid', 'grid-template-columns': 'repeat(auto-fill, minmax(310px, 1fr))', 'row-gap': '12px', 'column-gap': '12px' } },
	{ selector: '.ttsc-columns', declarations: { 'column-count': '1', 'column-gap': '12px' } },
	{ selector: '.ttsc-columns', minWidth: MD, declarations: { 'column-count': '2' } },
	{ selector: '.ttsc-columns', minWidth: XL, declarations: { 'column-count': '3' } },
	{ selector: '.ttsc-cell', declarations: { 'margin-bottom': '12px', 'break-inside': 'avoid' } },
	{ selector: '.ttsc-empty', declarations: { padding: '40px', border: '1px dashed var(--tt-border, #ececef)', 'border-radius': 'var(--tt-radius-lg, 16px)', color: MUTED, 'text-align': 'center' } },
	{ selector: '.ttsc-more', declarations: { 'align-self': 'center' } },

	{ selector: '.ttsc-button, .ttsc-spinner', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const button = (className: string, label: Node[], command: string, inputs: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}): Record<string, unknown> =>
	act(el('button', { type: 'button', className: `ttsc-button ${className}`, ...attrs }, label), command, inputs);

/** A button that shows a spinner over its label while `busy` is on, like Chakra's isLoading. */
const busyButton = (className: string, label: string, command: string, busy: string): Node =>
	when(
		busy,
		el('button', { type: 'button', className: `ttsc-button ${className} ttsc-busy`, 'aria-disabled': 'true', 'aria-busy': 'true' }, [el('span', { className: 'ttsc-busy-label' }, [label]), el('span', { className: 'ttsc-spinner ttsc-busy-spinner', 'aria-hidden': 'true' })]),
		button(className, [label], command)
	);

const label = (text: string): Node => el('p', { className: 'ttsc-label' }, [text]);
const pill = (text: string, command: string, inputs: Record<string, string>, on: string, icon?: Node): Node =>
	button('ttsc-pill', icon ? [iconStart(icon), text] : [text], command, inputs, { 'aria-pressed': pressed(on) });

const header = (): Node =>
	el('div', { className: 'ttsc-head' }, [
		el('p', { className: 'ttsc-title' }, ['Schemas']),
		el('p', { className: 'ttsc-subtitle' }, ['shapes for every thing — browse, fork, build your own']),
		el('div', { className: 'ttsc-spacer' }),
		act(el('a', { href: '/docs/schemas', className: 'ttsc-button ttsc-ghost ttsc-docs' }, [ICONS.book(), 'Reference docs']), 'schemas.docs')
	]);

const query = (): Node =>
	el('div', { className: 'ttsc-frame' }, [
		el('div', { className: 'ttsc-field' }, [ICONS.search(), slot('query', 'schemas-query', 'Search every schema…'), busyButton('ttsc-sm ttsc-pink', 'Search', 'schemas.submit', 'shell.schemasPage.busy')])
	]);

const controls = (): Node =>
	el('div', { className: 'ttsc-controls' }, [
		label('view'),
		pill('Feed', 'schemas.view', { view: 'feed' }, 'shell.schemasPage.view.feed', ICONS.feed()),
		pill('Grid', 'schemas.view', { view: 'grid' }, 'shell.schemasPage.view.grid', ICONS.grid()),
		pill('Columns', 'schemas.view', { view: 'columns' }, 'shell.schemasPage.view.columns', ICONS.columns()),
		el('div', { className: 'ttsc-gap' }),
		label('sort'),
		pill('Newest', 'schemas.sort', { sort: 'newest' }, 'shell.schemasPage.sort.newest'),
		pill('Popular', 'schemas.sort', { sort: 'popular' }, 'shell.schemasPage.sort.popular'),
		pill('Oldest', 'schemas.sort', { sort: 'oldest' }, 'shell.schemasPage.sort.oldest'),
		// Mine and Library need an account.
		when(
			'shell.schemasPage.signedIn',
			el('div', { className: 'ttsc-group' }, [
				el('div', { className: 'ttsc-gap' }),
				label('show'),
				pill('All', 'schemas.show', { show: 'all' }, 'shell.schemasPage.show.all'),
				pill('Mine', 'schemas.show', { show: 'mine' }, 'shell.schemasPage.show.mine'),
				pill('Library', 'schemas.show', { show: 'library' }, 'shell.schemasPage.show.library', ICONS.library())
			])
		),
		el('div', { className: 'ttsc-spacer' }),
		button('ttsc-sm ttsc-pink', [iconStart(ICONS.plus()), 'Create a Schema'], 'schemas.create', {}, { 'aria-expanded': pressed('shell.schemasPage.creating') })
	]);

export const thingtimeSchemasPageComponent: ShellComponentDef = {
	key: THINGTIME_SCHEMAS_PAGE_KEY,
	name: 'Schemas page',
	description: 'The Thingtime schemas page: the title, the query field, the view, sort and show pills, Create a Schema, the count, the feed, grid and columns layouts, the empty card and Load more, with the query box, the Schema builder and each schema card in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttsc-shell' }, [
			el('div', { className: 'ttsc-column', 'data-user-view': '{shell.schemasPage.view.name}' }, [
				header(),
				query(),
				controls(),
				slot('builder', 'schemas-builder', 'The Schema builder'),
				el('p', { className: 'ttsc-count' }, ['{shell.schemasPage.count}']),
				when('shell.schemasPage.view.feed', el('div', { className: 'ttsc-feed' }, [cards(card())])),
				when('shell.schemasPage.view.grid', el('div', { className: 'ttsc-grid' }, [cards(card())])),
				when('shell.schemasPage.view.columns', el('div', { className: 'ttsc-columns' }, [cards(card('ttsc-cell'))])),
				when('shell.schemasPage.empty.visible', el('div', { className: 'ttsc-empty' }, ['{shell.schemasPage.empty.text}'])),
				slot('sentinel', 'schemas-sentinel', 'Loads more as you scroll'),
				when('shell.schemasPage.more.visible', busyButton('ttsc-sm ttsc-quiet ttsc-more', 'Load more', 'schemas.more', 'shell.schemasPage.loading'))
			])
		])
	])
};
