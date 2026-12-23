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
//     Schema builder and the infinite-scroll marker;
//   • each schema card is a row template: `ttEach` over `shell.schemasPage.cards`
//     (Schemas/schemaCardFields.ts) draws the title link, the origin, uses and
//     forked badges, the author and time, the description, the inherits,
//     fields ("+N more", `schemas.fields`), on create and thingtime adds chips,
//     Create a thing (`schemas.create-thing`), Search things
//     (`schemas.search-things`) and Docs as their own blocks. Clicking the
//     card's top part opens the schema's page (`schemas.open`), as native
//     does. The live parts stay native in slots keyed by `data-user-shell-key`:
//     the sample render (`schemas-card-sample`), the reactions with their
//     emoji picker (`schemas-card-reactions`), Add to library
//     (`schemas-card-library`) and Fork (`schemas-card-fork`). Pages saved
//     before the template keep their whole-card `schemas-card` slot.
// The card list is one block that lays itself out by the chosen view
// (`data-user-view`): a feed column, a grid or newspaper columns.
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

/** One of a card's live parts, keyed by the card; its label shows in the Builder. */
const cardSlot = (name: string, label: string): Node =>
	el('div', { className: 'ttsc-part', 'data-user-shell-slot': name, 'data-user-shell-key': '{item.id}' }, [el('p', { className: 'ttsc-placeholder' }, [label])]);

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #33333c)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const FAINT = 'var(--tt-faint, #b6b6c0)';
const CARD = 'var(--tt-card, #ffffff)';
const SURFACE = 'var(--tt-surface, #fafafb)';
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
const svg = (shapes: Node[], size: number, className = 'ttsc-icon', stroke = 'currentColor'): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className }, shapes);
const rect = (x: number, y: number, size: number, rx: number): Node => el('rect', { width: size, height: size, x, y, rx });
const SEARCH_SHAPES = (): Node[] => [path('m21 21-4.34-4.34'), el('circle', { cx: 11, cy: 11, r: 8 })];
const BOOK_SHAPES = (): Node[] => [path('M12 7v14'), path('M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z')];
const ICONS = {
	// Native strokes the query icon muted and leaves its colour alone.
	search: () => svg(SEARCH_SHAPES(), 18, 'ttsc-icon', MUTED),
	book: () => svg(BOOK_SHAPES(), 13, 'ttsc-icon ttsc-docs-icon'),
	// A card's Search things and Docs.
	searchSmall: () => svg(SEARCH_SHAPES(), 14),
	bookSmall: () => svg(BOOK_SHAPES(), 14),
	sparkles: () =>
		svg(
			[
				path(
					'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z'
				),
				path('M20 2v4'),
				path('M22 4h-4'),
				el('circle', { cx: 4, cy: 20, r: 2 })
			],
			14
		),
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

	// Chakra Button (Providers/Chakra/Components/Button.tsx), sizes xs and sm.
	{ selector: '.ttsc-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '24px', 'min-width': '24px', padding: '0 8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '12px', 'font-weight': '600', 'line-height': '1.2', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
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
	// a card's ghost Docs: text-coloured.
	{ selector: '.ttsc-plain', declarations: { color: TEXT } },
	// link (a card's "+N more"): bare muted text, underlined on hover.
	{ selector: '.ttsc-link', declarations: { height: 'auto', 'min-width': '0', padding: '0', background: 'transparent', color: MUTED, 'font-size': '11px', 'line-height': 'normal', 'vertical-align': 'baseline' } },
	{ selector: '.ttsc-link:hover', declarations: { 'text-decoration': 'underline' } },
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
	// A pill: the ink fill when chosen, the wash otherwise. Native keeps the
	// chosen pill's ink on hover and dims either pill while pressed.
	{ selector: '.ttsc-pill', declarations: { height: '28px', 'min-width': '32px', padding: '0 12px', 'border-radius': '9999px', background: WASH, color: 'var(--tt-text, #33333c)' } },
	{ selector: '.ttsc-pill:hover', declarations: { background: WASH_HOVER } },
	{ selector: '.ttsc-pill[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	{ selector: '.ttsc-pill:active', declarations: { opacity: '0.75' } },

	// The count line, the cards and the empty card.
	{ selector: '.ttsc-count', declarations: { margin: '0', color: FAINT, 'font-size': '12px', 'line-height': '1.5' } },
	// The card list by view: a feed column, a grid, or newspaper columns. The feed
	// is a plain block: a flex column measures every card again whenever one is added.
	{ selector: '.ttsc-cards', declarations: { display: 'block', 'row-gap': '12px', 'column-gap': '12px' } },
	{ selector: '.ttsc-cards[data-user-view="feed"] .ttsc-card + .ttsc-card', declarations: { 'margin-top': '12px' } },
	{ selector: '.ttsc-cards[data-user-view="grid"]', declarations: { display: 'grid', 'grid-template-columns': 'repeat(auto-fill, minmax(310px, 1fr))' } },
	{ selector: '.ttsc-cards[data-user-view="columns"]', declarations: { display: 'block', 'column-count': '1', 'column-gap': '12px' } },
	{ selector: '.ttsc-cards[data-user-view="columns"]', minWidth: MD, declarations: { 'column-count': '2' } },
	{ selector: '.ttsc-cards[data-user-view="columns"]', minWidth: XL, declarations: { 'column-count': '3' } },
	{ selector: '.ttsc-cards[data-user-view="columns"] .ttsc-card', declarations: { 'margin-bottom': '12px' } },

	// One schema card (SchemasBrowsePage.tsx SchemaCard): a column of rows that
	// never splits across newspaper columns. Its top part opens the schema's page.
	{ selector: '.ttsc-card', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '12px', 'column-gap': '12px', padding: '16px', 'border-radius': 'var(--tt-radius-lg, 16px)', background: CARD, 'box-shadow': 'var(--tt-shadow-card, 0px 1px 2px rgba(22, 22, 26, 0.05))', 'break-inside': 'avoid' } },
	{ selector: '.ttsc-region', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '12px', 'column-gap': '12px', cursor: 'pointer' } },
	{ selector: '.ttsc-card-head', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttsc-card-title', declarations: { margin: '0', color: INK, 'font-size': '16px', 'font-weight': '700', 'line-height': '1.5', 'text-decoration': 'none' } },
	{ selector: '.ttsc-card-title:hover, .ttsc-region:hover .ttsc-card-title', declarations: { 'text-decoration': 'underline' } },
	// Chakra Badge (Providers/Chakra/Components/quiet.ts): the origin and
	// inherited schemas on a wash, the rest faint.
	{ selector: '.ttsc-badge', declarations: { display: 'inline-block', margin: '0', padding: '0 8px', 'border-radius': 'var(--tt-radius-pill, 999px)', background: 'transparent', color: FAINT, 'font-size': '10px', 'font-weight': '700', 'line-height': '1.5', 'white-space': 'nowrap', 'vertical-align': 'middle' } },
	{ selector: '.ttsc-badge-origin', declarations: { 'border-radius': '9999px', background: SURFACE, color: 'var(--tt-text, #5a5a66)' } },
	{ selector: '.ttsc-badge-platform', declarations: { background: WASH } },
	{ selector: '.ttsc-badge-inherit', declarations: { 'border-radius': '9999px', background: SURFACE, color: TEXT } },
	{ selector: '.ttsc-byline', declarations: { margin: '0', color: FAINT, 'font-size': '11px', 'line-height': '1.5' } },
	{ selector: '.ttsc-description', declarations: { margin: '0', color: TEXT, 'font-size': '14px', 'line-height': '1.55' } },
	{ selector: '.ttsc-card-row', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '6px', 'row-gap': '6px' } },
	{ selector: '.ttsc-card-actions', declarations: { display: 'flex', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttsc-card-actions .ttsc-button', declarations: { 'white-space': 'nowrap' } },
	// A field or shape chip: mono name on the wash; system fields and optional shape parts are dimmed.
	{ selector: '.ttsc-chip', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '6px', 'row-gap': '6px', padding: '2px 8px', 'border-radius': 'var(--tt-radius-xs, 6px)', background: WASH } },
	{ selector: '.ttsc-chip-system', declarations: { opacity: '0.7' } },
	{ selector: '.ttsc-chip-dim', declarations: { opacity: '0.66' } },
	{ selector: '.ttsc-chip-name', declarations: { margin: '0', color: INK, 'font-family': MONO, 'font-size': '11px', 'line-height': '1.5' } },
	{ selector: '.ttsc-chip-type', declarations: { margin: '0', color: MUTED, 'font-size': '10px', 'line-height': '1.5' } },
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
		act(el('a', { href: '/docs/schemas', className: 'ttsc-button ttsc-ghost ttsc-docs' }, [ICONS.book(), ' Reference docs']), 'schemas.docs')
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

/** A shape chip: mono text on the wash; `dim` for the optional parts and the stamped fields.
 * One element, not a box around a text: every card repeats about 50 of these. */
const shape = (text: Node[], dim = false): Node => el('p', { className: dim ? 'ttsc-chip ttsc-chip-dim ttsc-chip-name' : 'ttsc-chip ttsc-chip-name' }, text);

// One schema card, each field its own block (see schemaCardFields). Inside the
// inherits, fields and adds lists `item` is the schema, field or stamped field.
const card = (): Node =>
	el('div', { className: 'ttsc-card' }, [
		act(
			el('div', { className: 'ttsc-region' }, [
				el('div', { className: 'ttsc-card-head' }, [
					act(el('a', { href: '{item.href}', className: 'ttsc-card-title' }, ['{item.title}']), 'schemas.open', { id: '{item.id}' }),
					el('span', { className: { ttIf: { arg: 'item.platform', then: 'ttsc-badge ttsc-badge-origin ttsc-badge-platform', else: 'ttsc-badge ttsc-badge-origin' } } }, ['{item.origin}']),
					when('item.uses', el('span', { className: 'ttsc-badge' }, ['{item.uses}', ' thing', { ttIf: { arg: 'item.uses', equals: 1, then: '', else: 's' } }, ' use this'])),
					when('item.forked', el('span', { className: 'ttsc-badge' }, ['forked'])),
					el('div', { className: 'ttsc-spacer' }),
					when('item.author', el('p', { className: 'ttsc-byline' }, ['{item.author}', when('item.authorDetail', ' · {item.authorDetail}'), ' · ', '{item.time}']))
				]),
				when('item.description', el('p', { className: 'ttsc-description' }, ['{item.description}'])),
				when(
					'item.inherits',
					el('div', { className: 'ttsc-card-row' }, [
						label('inherits'),
						{ ttEach: { arg: 'item.inherits', keyField: 'id', node: el('span', { className: 'ttsc-badge ttsc-badge-inherit', title: '{item.summary}' }, ['{item.title}']) } }
					])
				),
				when(
					'item.fields',
					el('div', { className: 'ttsc-card-row' }, [
						label('fields'),
						{
							ttEach: {
								arg: 'item.fields',
								keyField: 'path',
								node: el('div', { className: { ttIf: { arg: 'item.system', then: 'ttsc-chip ttsc-chip-system', else: 'ttsc-chip' } }, title: '{item.description}' }, [
									el('p', { className: 'ttsc-chip-name' }, ['{item.path}']),
									el('p', { className: 'ttsc-chip-type' }, ['{item.type}', when('item.required', ' *'), when('item.system', ' ⚙')])
								])
							}
						},
						when('item.fieldsMore.visible', button('ttsc-link', ['{item.fieldsMore.label}'], 'schemas.fields', { id: '{item.id}' }))
					])
				)
			]),
			'schemas.open',
			{ id: '{item.id}' }
		),
		when(
			'item.creatable',
			el('div', { className: 'ttsc-card-row' }, [
				label('on create'),
				when(
					'item.create.via',
					shape(['via ', '{item.create.via}']),
					[
						shape(['thingtime: [', '{item.create.thingtime}', ']']),
						when('item.create.target', shape(['targetId *'])),
						shape(['crystal: ', '{ ', '{item.create.crystal}', ' }']),
						shape(['acl?'], true),
						shape(['tags?'], true),
						shape(['extended?'], true)
					]
				)
			])
		),
		when(
			'item.creatable',
			el('div', { className: 'ttsc-card-row' }, [
				el('p', { className: 'ttsc-label', title: 'System props stamped by Thingtime — from the root Thing schema every thing inherits' }, ['thingtime adds']),
				{ ttEach: { arg: 'item.adds', keyField: 'name', node: shape(['{item.name}: {item.type}'], true) } }
			])
		),
		cardSlot('schemas-card-sample', '🖼 Sample render'),
		when('item.community', cardSlot('schemas-card-reactions', 'Reactions and + react')),
		el('div', { className: 'ttsc-card-actions' }, [
			when('item.community', cardSlot('schemas-card-library', 'Add to library')),
			when('item.creatable', button('ttsc-quiet', [iconStart(ICONS.sparkles()), 'Create a thing'], 'schemas.create-thing', { id: '{item.id}' })),
			when('item.searchable', button('ttsc-quiet', [iconStart(ICONS.searchSmall()), 'Search things'], 'schemas.search-things', { id: '{item.id}' })),
			when('item.creatable', cardSlot('schemas-card-fork', 'Fork')),
			when('item.docsHref', el('a', { href: '{item.docsHref}', className: 'ttsc-button ttsc-ghost ttsc-plain' }, [iconStart(ICONS.bookSmall()), 'Docs']))
		])
	]);

export const thingtimeSchemasPageComponent: ShellComponentDef = {
	key: THINGTIME_SCHEMAS_PAGE_KEY,
	name: 'Schemas page',
	description:
		'The Thingtime schemas page: the title, the query field, the view, sort and show pills, Create a Schema, the count, the card list in its feed, grid or columns layout, the empty card and Load more, with the query box and the Schema builder in place and each schema card drawn block by block around its sample render, reactions, Add to library and Fork.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttsc-shell' }, [
			el('div', { className: 'ttsc-column', 'data-user-view': '{shell.schemasPage.view.name}' }, [
				header(),
				query(),
				controls(),
				slot('builder', 'schemas-builder', 'The Schema builder'),
				el('p', { className: 'ttsc-count' }, ['{shell.schemasPage.count}']),
				el('div', { className: 'ttsc-cards', 'data-user-view': '{shell.schemasPage.view.name}' }, [{ ttEach: { arg: 'shell.schemasPage.cards', keyField: 'id', node: card() } }]),
				when('shell.schemasPage.empty.visible', el('div', { className: 'ttsc-empty' }, ['{shell.schemasPage.empty.text}'])),
				slot('sentinel', 'schemas-sentinel', 'Loads more as you scroll'),
				when('shell.schemasPage.more.visible', busyButton('ttsc-sm ttsc-quiet ttsc-more', 'Load more', 'schemas.more', 'shell.schemasPage.loading'))
			])
		])
	])
};
