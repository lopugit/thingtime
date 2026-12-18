// The Thingtime app's search page (/search), as a plain Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// page draws this in place of its native layout. The page keeps the query, the
// filter rows, the schema list, running the search, caching and paging; a
// viewer's own saved page (pageKey `thingtime-search`) replaces the definition
// here.
//
// Like the other app pages, every part is an ordinary editable block and
// nothing here reaches app state directly:
//   • it reads `shell.searchPage.*` (whether a search is running, the schema
//     list, the result count, the chosen view and which parts have something
//     to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the query box, the
//     three menus, the schema finder and the filter rows. Subspaces, people and
//     results repeat one slot per item, keyed by `data-user-shell-key`, and
//     each draws the native card.
//
// The sizes and colours match the native page (Search/SearchPage.tsx and
// Chakra's Button) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: the page loads it in Builder mode.

import { el, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_SEARCH_PAGE_KEY = 'search';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/**
 * A native part, shown only when it has something to show. Its label shows in
 * the Builder, where the part itself does not draw, so it stays selectable.
 */
const slot = (part: string, name: string, label: string): Node => when(`shell.searchPage.has.${part}`, el('div', { className: 'ttse-part', 'data-user-shell-slot': name }, [el('p', { className: 'ttse-placeholder' }, [label])]));

/** One native card per item of `list`, keyed by its id. */
const rows = (list: string, name: string, label: string): Node => ({
	ttEach: { arg: list, keyField: 'id', node: el('div', { className: 'ttse-part', 'data-user-shell-slot': name, 'data-user-shell-key': '{item.id}' }, [el('p', { className: 'ttse-placeholder' }, [label])]) }
});

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const MONO = 'var(--tt-font-mono, ui-monospace, Menlo, monospace)';
// Chakra's own solid variant for `colorScheme="pink"`, which native Search
// uses: a fixed pink that no theme changes (Contrast included).
// shortcut: matches native for parity; move both to --tt-accent and
// --tt-accent-contrast once native Search uses the theme's accent.
const PINK = 'var(--chakra-colors-pink-500, #D53F8C)';
const PINK_HOVER = 'var(--chakra-colors-pink-600, #B83280)';
const PINK_ACTIVE = 'var(--chakra-colors-pink-700, #97266D)';
// Chakra's sm breakpoint (30em).
const SM = 480;

// lucide-react's shapes, as the native page draws them.
const svg = (shapes: Node[], size: number, className = 'ttse-icon'): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className }, shapes);
const ICONS = {
	search: (className?: string) => svg([path('m21 21-4.34-4.34'), el('circle', { cx: 11, cy: 11, r: 8 })], 18, className),
	plus: () => svg([path('M5 12h14'), path('M12 5v14')], 14),
	sparkles: () =>
		svg(
			[
				path('M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z'),
				path('M20 2v4'),
				path('M22 4h-4'),
				el('circle', { cx: 4, cy: 20, r: 2 })
			],
			14
		),
	eye: () => svg([path('M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0'), el('circle', { cx: 12, cy: 12, r: 3 })], 13),
	braces: () => svg([path('M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1'), path('M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1')], 13)
};
/** Chakra's leftIcon: the icon before the label, 0.5rem apart. */
const iconStart = (icon: Node): Node => el('span', { className: 'ttse-icon-start', 'aria-hidden': 'true' }, [icon]);

const RULES: Rule[] = [
	// The page column (no PageShell: the search page draws its own).
	{ selector: '.ttse-shell', declarations: { display: 'flex', 'justify-content': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)' } },
	{ selector: '.ttse-column', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '20px', 'column-gap': '20px', width: '100%', 'max-width': '760px', 'padding-inline': '16px', 'padding-bottom': '96px', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 36px)', 'white-space': 'normal' } },
	{ selector: '.ttse-part', declarations: { display: 'contents' } },
	{ selector: '.ttse-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },
	{ selector: '.ttse-icon', declarations: { display: 'block' } },
	{ selector: '.ttse-icon-start', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0', 'margin-right': '8px' } },

	// The query field: one wash, page-sized, with an accent ring while typing.
	{ selector: '.ttse-frame', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '100%', height: '36px', overflow: 'hidden', 'border-radius': 'var(--tt-radius-sm, 8px)' } },
	{ selector: '.ttse-field', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '8px', width: '100%', height: '100%', 'padding-inline': '12px', 'border-radius': 'var(--tt-radius-sm, 8px)', background: WASH } },
	{ selector: '.ttse-field:focus-within', declarations: { 'box-shadow': 'inset 0 0 0 2px var(--tt-accent, hotpink)' } },
	// The icon is the field's own flex item, so like native's it gives up width
	// to the full-width query box (about 16px wide at 1280, 13px at 360).
	{ selector: '.ttse-field-icon', declarations: { color: MUTED } },

	// Chakra Button (Providers/Chakra/Components/Button.tsx), sizes xs and sm.
	{ selector: '.ttse-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '24px', 'min-width': '24px', padding: '0 8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '12px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttse-sm', declarations: { height: '32px', 'min-width': '32px', padding: '0 12px', 'font-size': '14px' } },
	{ selector: '.ttse-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// Chakra's _disabled, which isLoading also sets.
	{ selector: '.ttse-button[aria-disabled="true"]', declarations: { opacity: '0.4', cursor: 'not-allowed', 'box-shadow': 'none' } },
	// solid pink: Chakra's own fill for colorScheme pink.
	{ selector: '.ttse-pink', declarations: { background: PINK, color: CARD } },
	{ selector: '.ttse-pink:hover', declarations: { background: PINK_HOVER } },
	{ selector: '.ttse-pink:active', declarations: { background: PINK_ACTIVE } },
	{ selector: '.ttse-pink[aria-disabled="true"]', declarations: { background: PINK, opacity: '0.4' } },
	// outline: the quiet wash, `border: 0px solid` so its colour follows the text.
	{ selector: '.ttse-quiet', declarations: { 'border-style': 'solid', 'border-color': 'currentColor', background: WASH, color: INK } },
	{ selector: '.ttse-quiet:hover, .ttse-quiet:active', declarations: { background: WASH_HOVER } },
	// ghost: text only.
	{ selector: '.ttse-ghost', declarations: { background: 'transparent', color: TEXT } },
	{ selector: '.ttse-ghost:hover', declarations: { background: WASH } },
	{ selector: '.ttse-ghost:active', declarations: { background: WASH_HOVER } },
	// A toggle that is solid when on and outline otherwise.
	// Pressed, a toggle or pill is Chakra's ink solid. Chakra merges its own
	// solid hover (bg ttInk.600, the theme's text colour) with the theme's
	// dimming, so native hover and press both show TEXT.
	{ selector: '.ttse-toggle[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	{ selector: '.ttse-toggle[aria-pressed="true"]:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttse-toggle[aria-pressed="true"]:active', declarations: { background: TEXT, opacity: '0.75' } },
	// A pill that is solid when on and ghost otherwise.
	{ selector: '.ttse-pill[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	{ selector: '.ttse-pill[aria-pressed="true"]:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttse-pill[aria-pressed="true"]:active', declarations: { background: TEXT, opacity: '0.75' } },
	// A schema: solid pink when chosen, outline otherwise.
	{ selector: '.ttse-schema[aria-pressed="true"]', declarations: { background: PINK, color: CARD } },
	{ selector: '.ttse-schema[aria-pressed="true"]:hover', declarations: { background: PINK_HOVER } },
	{ selector: '.ttse-schema[aria-pressed="true"]:active', declarations: { background: PINK_ACTIVE } },
	{ selector: '.ttse-schema-meta', declarations: { 'margin-left': '6px', color: MUTED, 'font-size': '10px' } },
	// Chakra's isLoading: the label keeps its width, hidden under a spinner.
	{ selector: '.ttse-busy', declarations: { display: 'inline-grid', 'place-items': 'center' } },
	{ selector: '.ttse-busy-label, .ttse-busy-spinner', declarations: { 'grid-area': '1 / 1' } },
	{ selector: '.ttse-busy-label', declarations: { opacity: '0' } },
	{ selector: '.ttse-spinner', declarations: { display: 'inline-block', width: '1em', height: '1em', 'border-width': '2px', 'border-style': 'solid', 'border-color': 'currentColor', 'border-bottom-color': 'transparent', 'border-left-color': 'transparent', 'border-radius': '99999px', animation: 'spin 0.45s linear infinite' } },

	// The controls under the query.
	{ selector: '.ttse-controls', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },

	// The schema browser.
	{ selector: '.ttse-card', declarations: { padding: '16px', 'border-radius': 'var(--tt-radius-lg, 16px)', background: CARD, 'box-shadow': 'var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))' } },
	{ selector: '.ttse-card-head', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px', 'margin-bottom': '12px' } },
	{ selector: '.ttse-label', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '11px', 'font-weight': '700' } },
	{ selector: '.ttse-spacer', declarations: { flex: '1' } },
	{ selector: '.ttse-schemas', declarations: { display: 'flex', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttse-none', declarations: { margin: '0', color: MUTED, 'font-size': '14px' } },
	{ selector: '.ttse-card-foot', declarations: { margin: '12px 0 0', color: MUTED, 'font-size': '12px' } },
	{ selector: '.ttse-link', declarations: { color: 'var(--tt-text, #33333c)', 'text-decoration': 'underline' } },

	// The chosen schema's header.
	{ selector: '.ttse-refine', declarations: { display: 'flex', 'align-items': 'baseline', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttse-refine-title', declarations: { margin: '0', color: INK, 'font-size': '14px', 'font-weight': '700' } },
	{ selector: '.ttse-refine-text', declarations: { margin: '0', color: MUTED, 'font-size': '12px' } },

	// The result count and the Standard / Data switch.
	{ selector: '.ttse-results-head', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'stretch', 'justify-content': 'space-between', 'column-gap': '12px', 'row-gap': '12px' } },
	{ selector: '.ttse-results-head', minWidth: SM, declarations: { 'flex-direction': 'row', 'align-items': 'center' } },
	{ selector: '.ttse-count', declarations: { margin: '0', color: MUTED, 'font-size': '14px' } },
	{ selector: '.ttse-views', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '4px', 'row-gap': '4px', width: '100%', 'margin-left': '0', padding: '4px', 'border-radius': 'var(--tt-radius-sm, 8px)', background: WASH } },
	{ selector: '.ttse-views', minWidth: SM, declarations: { width: 'auto', 'margin-left': 'auto' } },
	{ selector: '.ttse-view', declarations: { flex: '1' } },
	{ selector: '.ttse-view', minWidth: SM, declarations: { flex: 'initial' } },

	// Subspaces, people and results.
	{ selector: '.ttse-section', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '8px', 'column-gap': '8px' } },
	{ selector: '.ttse-results', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '12px', 'column-gap': '12px' } },
	{ selector: '.ttse-empty', declarations: { padding: '32px', 'border-radius': 'var(--tt-radius-lg, 16px)', background: CARD, 'box-shadow': 'var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))', 'text-align': 'center' } },
	{ selector: '.ttse-empty-text', declarations: { margin: '0', color: MUTED } },
	{ selector: '.ttse-more', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center' } },

	{ selector: '.ttse-button, .ttse-spinner', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const button = (className: string, label: Node[], command: string, inputs: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}): Record<string, unknown> =>
	act(el('button', { type: 'button', className: `ttse-button ${className}`, ...attrs }, label), command, inputs);

/** A button that shows a spinner over its label while `busy` is on, like Chakra's isLoading. */
const busyButton = (className: string, label: string, command: string, busy: string): Node =>
	when(
		busy,
		el('button', { type: 'button', className: `ttse-button ${className} ttse-busy`, 'aria-disabled': 'true', 'aria-busy': 'true' }, [el('span', { className: 'ttse-busy-label' }, [label]), el('span', { className: 'ttse-spinner ttse-busy-spinner', 'aria-hidden': 'true' })]),
		button(className, [label], command)
	);

const query = (): Node =>
	el('div', { className: 'ttse-frame' }, [
		el('div', { className: 'ttse-field' }, [
			ICONS.search('ttse-icon ttse-field-icon'),
			slot('query', 'search-query', 'Search every thing…'),
			busyButton('ttse-sm ttse-pink', 'Search', 'search.submit', 'shell.searchPage.busy')
		])
	]);

const controls = (): Node =>
	el('div', { className: 'ttse-controls' }, [
		button('ttse-quiet', [iconStart(ICONS.plus()), 'Add filter'], 'search.add-filter'),
		button('ttse-quiet ttse-toggle', [iconStart(ICONS.sparkles()), 'Search by schema'], 'search.schemas', {}, { 'aria-pressed': pressed('shell.searchPage.schemasOpen') }),
		slot('mode', 'search-mode', 'Match all or any'),
		slot('kind', 'search-kind', 'Kind'),
		slot('sort', 'search-sort', 'Sort'),
		when('shell.searchPage.filtersOn', button('ttse-ghost', ['Clear filters'], 'search.clear'))
	]);

const schemas = (): Node =>
	when(
		'shell.searchPage.schemasOpen',
		el('div', { className: 'ttse-card' }, [
			el('div', { className: 'ttse-card-head' }, [
				el('p', { className: 'ttse-label' }, ['Pick a shape to search by']),
				el('div', { className: 'ttse-spacer' }),
				slot('find', 'search-schema-find', 'Find a schema'),
				button('ttse-ghost ttse-pill', ['Recent'], 'search.schema-sort', { sort: 'newest' }, { 'aria-pressed': pressed('shell.searchPage.schemaSort.recent') }),
				button('ttse-ghost ttse-pill', ['Popular'], 'search.schema-sort', { sort: 'popular' }, { 'aria-pressed': pressed('shell.searchPage.schemaSort.popular') })
			]),
			el('div', { className: 'ttse-schemas' }, [
				{
					ttEach: {
						arg: 'shell.searchPage.schemas',
						keyField: 'key',
						node: button(
							'ttse-sm ttse-quiet ttse-schema',
							['{item.name}', when('item.community', el('span', { className: 'ttse-schema-meta' }, ['{item.meta}']))],
							'search.schema',
							{ key: '{item.key}' },
							{ 'aria-pressed': pressed('item.active'), title: '{item.title}' }
						)
					}
				},
				when('shell.searchPage.schemasEmpty', el('p', { className: 'ttse-none' }, ['No schemas yet.'])),
				when('shell.searchPage.schemasMore.visible', busyButton('ttse-sm ttse-ghost', 'more…', 'search.schemas-more', 'shell.searchPage.schemasMore.busy'))
			]),
			el('p', { className: 'ttse-card-foot' }, ['Browse, fork, and build schemas at ', act(el('a', { href: '/schemas', className: 'ttse-link' }, ['/schemas']), 'search.open-schemas'), ' ✨'])
		])
	);

const refine = (): Node =>
	when(
		'shell.searchPage.refine.visible',
		el('div', { className: 'ttse-refine' }, [
			el('p', { className: 'ttse-refine-title' }, ['Refine {shell.searchPage.refine.name}']),
			when('shell.searchPage.refine.author', el('p', { className: 'ttse-refine-text' }, ['@{shell.searchPage.refine.author}'])),
			el('p', { className: 'ttse-refine-text' }, ['fill only the properties you care about — empty rows are skipped'])
		])
	);

const resultsHead = (): Node =>
	el('div', { className: 'ttse-results-head' }, [
		when('shell.searchPage.total.visible', el('p', { className: 'ttse-count' }, ['{shell.searchPage.total.text}'])),
		el('div', { className: 'ttse-views', role: 'group', 'aria-label': 'Search result view' }, [
			button('ttse-ghost ttse-pill ttse-view', [iconStart(ICONS.eye()), 'Standard'], 'search.view', { view: 'standard' }, { 'aria-pressed': pressed('shell.searchPage.view.standard') }),
			button('ttse-ghost ttse-pill ttse-view', [iconStart(ICONS.braces()), 'Data'], 'search.view', { view: 'data' }, { 'aria-pressed': pressed('shell.searchPage.view.data') })
		])
	]);

const section = (visible: string, label: string, list: string, name: string, example: string): Node =>
	when(visible, el('div', { className: 'ttse-section' }, [el('p', { className: 'ttse-label' }, [label]), el('div', { className: 'ttse-section' }, [rows(list, name, example)])]));

export const thingtimeSearchPageComponent: ShellComponentDef = {
	key: THINGTIME_SEARCH_PAGE_KEY,
	name: 'Search page',
	description: 'The Thingtime search page: the query field, filter controls, schema browser, result count and view switch, with the query box, menus, filter rows and each result in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttse-shell' }, [
			el('div', { className: 'ttse-column' }, [
				query(),
				controls(),
				schemas(),
				refine(),
				slot('filters', 'search-filters', 'Filter rows'),
				resultsHead(),
				section('shell.searchPage.subspaces.visible', 'Subspaces 🪐', 'shell.searchPage.subspaces.rows', 'search-subspace', '🪐 A subspace'),
				section('shell.searchPage.people.visible', 'People', 'shell.searchPage.people.rows', 'search-person', '👤 A person'),
				el('div', { className: 'ttse-results' }, [
					rows('shell.searchPage.results', 'search-result', '✨ A result'),
					when('shell.searchPage.empty.visible', el('div', { className: 'ttse-empty' }, [el('p', { className: 'ttse-empty-text' }, ['{shell.searchPage.empty.text}'])]))
				]),
				when('shell.searchPage.more.visible', el('div', { className: 'ttse-more' }, [busyButton('ttse-sm ttse-quiet', 'Load more', 'search.more', 'shell.searchPage.busy')]))
			])
		])
	])
};
