// The Thingtime app's Components library (/components), as a plain Component
// definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// page draws this in place of its native layout. The page keeps the query, the
// filters, loading, caching, paging and every card; a viewer's own saved page
// (pageKey `thingtime-components`) replaces the definition here.
//
// Like the other app pages, every part is an ordinary editable block and
// nothing here reaches app state directly:
//   • it reads `shell.componentsPage.*` (whether a page is loading, which
//     library, view, sort and scope are chosen, the count line, the card ids,
//     the empty message and which parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the live parts are slots (`data-user-shell-slot`): the admins' catalog
//     importer, the query box and the infinite-scroll sentinel;
//   • each card is a row template: `ttEach` over `shell.componentsPage.cards`
//     (ComponentsLibrary/componentCardFields.ts) draws the title link, the
//     library, origin, version and saved-versions badges, author and time, the
//     description, the designs click-through (`components.design`), the
//     reaction pills (`components.react`), the tags, Add to library
//     (`components.library`), Save version (`components.version`) and Docs as
//     their own blocks. The live parts stay native in slots keyed by
//     `data-user-shell-key`: the preview (`components-card-preview`), the args
//     and schema expanders (`components-card-editor`), the emoji picker
//     (`components-card-react`) and the save-version panel
//     (`components-card-save`). Pages saved before the template keep their
//     whole-card `components-card` slot.
//   • the card list is one block that lays itself out by the chosen view
//     (`data-user-view`): a grid, a feed column or newspaper columns.
//
// The sizes and colours match the native page (ComponentsLibrary/
// ComponentsBrowsePage.tsx and Chakra's Button) so switching the interface
// moves nothing.
//
// Keep this module free of heavy imports: the page loads it in Builder mode.

import { el, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_COMPONENTS_PAGE_KEY = 'components';

// ComponentsLibrary/componentBrowseTypes.ts COMPONENT_LIBRARY_LABELS, in the
// native row's order (a test keeps the two in step).
export const COMPONENTS_PAGE_LIBRARY_PILLS: [string, string][] = [
	['all', 'All'],
	['antd', 'Ant Design'],
	['bootstrap', 'Bootstrap'],
	['mui', 'MUI'],
	['shadcn', 'shadcn/ui'],
	['untitled', 'Untitled UI'],
	['daisyui', 'daisyUI'],
	['reactflow', 'React Flow'],
	['thingtime', 'Thingtime']
];

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/**
 * A native part, shown only when it has something to show. Its label shows in
 * the Builder, where the part itself does not draw, so it stays selectable.
 */
const slot = (part: string, name: string, label: string): Node => when(`shell.componentsPage.has.${part}`, el('div', { className: 'ttco-part', 'data-user-shell-slot': name }, [el('p', { className: 'ttco-placeholder' }, [label])]));

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #33333c)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const FAINT = 'var(--tt-faint, #b6b6c0)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const MONO = 'var(--tt-font-mono, monospace)';
// Chakra's neutral solid hover: the theme's text colour (darkButtonHover.test.ts).
const SOLID_HOVER = 'var(--tt-text, #5a5a66)';
// Chakra's own solid variant for `colorScheme="pink"`, which native Search
// uses: a fixed pink that no theme changes.
// shortcut: matches native for parity; move both to --tt-accent once native uses the theme's accent.
const PINK = 'var(--chakra-colors-pink-500, #D53F8C)';
const PINK_HOVER = 'var(--chakra-colors-pink-600, #B83280)';
const PINK_ACTIVE = 'var(--chakra-colors-pink-700, #97266D)';
// Chakra's md (48em) and xl (80em) breakpoints.
const MD = 768;
const XL = 1280;

// lucide-react's shapes, as the native page draws them.
const svg = (shapes: Node[], size: number, className = 'ttco-icon'): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className }, shapes);
const ICONS = {
	search: (className?: string) => svg([path('m21 21-4.34-4.34'), el('circle', { cx: 11, cy: 11, r: 8 })], 18, className),
	grid: () =>
		svg(
			[
				el('rect', { width: 7, height: 7, x: 3, y: 3, rx: 1 }),
				el('rect', { width: 7, height: 7, x: 14, y: 3, rx: 1 }),
				el('rect', { width: 7, height: 7, x: 14, y: 14, rx: 1 }),
				el('rect', { width: 7, height: 7, x: 3, y: 14, rx: 1 })
			],
			13
		),
	rows: () => svg([el('rect', { width: 18, height: 18, x: 3, y: 3, rx: 2 }), path('M21 9H3'), path('M21 15H3')], 13),
	columns: () => svg([el('rect', { width: 18, height: 18, x: 3, y: 3, rx: 2 }), path('M9 3v18'), path('M15 3v18')], 13),
	library: (size = 13) => svg([path('m16 6 4 14'), path('M12 6v14'), path('M8 8v12'), path('M4 4v16')], size),
	save: () =>
		svg(
			[
				path('M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z'),
				path('M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7'),
				path('M7 3v4a1 1 0 0 0 1 1h7')
			],
			14
		),
	book: () => svg([path('M12 7v14'), path('M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z')], 14),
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
			10
		)
};
/** Chakra's leftIcon: the icon before the label, 0.5rem apart. */
const iconStart = (icon: Node): Node => el('span', { className: 'ttco-icon-start', 'aria-hidden': 'true' }, [icon]);

const RULES: Rule[] = [
	// The page column (no PageShell: the library draws its own). The feed view reads narrower.
	{ selector: '.ttco-shell', declarations: { display: 'flex', 'justify-content': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)' } },
	{ selector: '.ttco-column', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '20px', 'column-gap': '20px', width: '100%', 'max-width': '1180px', 'padding-inline': '16px', 'padding-bottom': '96px', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 36px)', 'white-space': 'normal' } },
	{ selector: '.ttco-column[data-user-view="feed"]', declarations: { 'max-width': '760px' } },
	{ selector: '.ttco-part', declarations: { display: 'contents' } },
	{ selector: '.ttco-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },
	{ selector: '.ttco-icon', declarations: { display: 'block' } },
	{ selector: '.ttco-icon-start', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0', 'margin-right': '8px' } },

	// The header: title, intro and the Schemas link on one baseline.
	{ selector: '.ttco-header', declarations: { display: 'flex', 'align-items': 'baseline', 'flex-wrap': 'wrap', 'column-gap': '12px', 'row-gap': '12px' } },
	{ selector: '.ttco-title', declarations: { margin: '0', color: INK, 'font-size': '24px', 'font-weight': '800' } },
	{ selector: '.ttco-intro', declarations: { margin: '0', color: MUTED, 'font-size': '14px' } },
	{ selector: '.ttco-spacer', declarations: { flex: '1' } },

	// The query field: one wash, page-sized, with an accent ring while typing.
	{ selector: '.ttco-frame', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '100%', height: '36px', overflow: 'hidden', 'border-radius': 'var(--tt-radius-sm, 8px)' } },
	{ selector: '.ttco-field', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '8px', width: '100%', height: '100%', 'padding-inline': '12px', 'border-radius': 'var(--tt-radius-sm, 8px)', background: WASH } },
	{ selector: '.ttco-field:focus-within', declarations: { 'box-shadow': 'inset 0 0 0 2px var(--tt-accent, hotpink)' } },
	// The icon is the field's own flex item, so like native's it gives up width to the query box.
	{ selector: '.ttco-field-icon', declarations: { color: MUTED } },

	// Chakra Button (Providers/Chakra/Components/Button.tsx), sizes xs and sm.
	{ selector: '.ttco-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '24px', 'min-width': '24px', padding: '0 8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '12px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttco-sm', declarations: { height: '32px', 'min-width': '32px', padding: '0 12px', 'font-size': '14px' } },
	{ selector: '.ttco-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// Chakra's _disabled, which isLoading also sets.
	{ selector: '.ttco-button[aria-disabled="true"]', declarations: { opacity: '0.4', cursor: 'not-allowed', 'box-shadow': 'none' } },
	// solid pink: Chakra's own fill for colorScheme pink.
	{ selector: '.ttco-pink', declarations: { background: PINK, color: CARD } },
	{ selector: '.ttco-pink:hover', declarations: { background: PINK_HOVER } },
	{ selector: '.ttco-pink:active', declarations: { background: PINK_ACTIVE } },
	{ selector: '.ttco-pink[aria-disabled="true"]', declarations: { background: PINK, opacity: '0.4' } },
	// outline: the quiet wash, `border: 0px solid` so its colour follows the text.
	{ selector: '.ttco-quiet', declarations: { 'border-style': 'solid', 'border-color': 'currentColor', background: WASH, color: INK } },
	{ selector: '.ttco-quiet:hover, .ttco-quiet:active', declarations: { background: WASH_HOVER } },
	// ghost: text only (the Schemas link is muted).
	{ selector: '.ttco-ghost', declarations: { background: 'transparent', color: MUTED } },
	{ selector: '.ttco-ghost:hover', declarations: { background: WASH } },
	{ selector: '.ttco-ghost:active', declarations: { background: WASH_HOVER } },
	// plain ghost (Docs): text-coloured.
	{ selector: '.ttco-plain', declarations: { background: 'transparent', color: TEXT } },
	{ selector: '.ttco-plain:hover', declarations: { background: WASH } },
	{ selector: '.ttco-plain:active', declarations: { background: WASH_HOVER } },
	// solid: ink fill. Chakra merges its own solid hover (bg ttInk.600, the
	// theme's text colour) with the theme's dimming, so hover and press show it.
	{ selector: '.ttco-solid', declarations: { background: INK, color: CARD } },
	{ selector: '.ttco-solid:hover', declarations: { background: SOLID_HOVER, opacity: '0.85' } },
	{ selector: '.ttco-solid:active', declarations: { background: SOLID_HOVER, opacity: '0.75' } },
	// The filter pills: ink when chosen, the wash otherwise. Native's own hover
	// background replaces the theme's hover dimming, so only pressing dims them.
	{ selector: '.ttco-pill', declarations: { height: '28px', 'min-width': '32px', padding: '0 12px', 'border-radius': '9999px', background: WASH, color: TEXT } },
	{ selector: '.ttco-pill:hover', declarations: { background: WASH_HOVER } },
	{ selector: '.ttco-pill:active', declarations: { opacity: '0.75' } },
	{ selector: '.ttco-pill[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	// Chakra's isLoading: the label keeps its width, hidden under a spinner.
	{ selector: '.ttco-busy', declarations: { display: 'inline-grid', 'place-items': 'center' } },
	{ selector: '.ttco-busy-label, .ttco-busy-spinner', declarations: { 'grid-area': '1 / 1' } },
	{ selector: '.ttco-busy-label', declarations: { opacity: '0' } },
	{ selector: '.ttco-spinner', declarations: { display: 'inline-block', width: '1em', height: '1em', 'border-width': '2px', 'border-style': 'solid', 'border-color': 'currentColor', 'border-bottom-color': 'transparent', 'border-left-color': 'transparent', 'border-radius': '99999px', animation: 'spin 0.45s linear infinite' } },

	// The filter rows.
	{ selector: '.ttco-row', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttco-group', declarations: { display: 'contents' } },
	{ selector: '.ttco-label', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '11px', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } },
	{ selector: '.ttco-gap', declarations: { width: '8px' } },
	{ selector: '.ttco-count', declarations: { margin: '0', color: FAINT, 'font-size': '12px' } },

	// The cards, laid out by the chosen view.
	{ selector: '.ttco-cards', declarations: { display: 'grid', 'grid-template-columns': 'repeat(auto-fill, minmax(340px, 1fr))', 'row-gap': '12px', 'column-gap': '12px' } },
	{ selector: '.ttco-cards[data-user-view="feed"]', declarations: { display: 'flex', 'flex-direction': 'column' } },
	{ selector: '.ttco-cards[data-user-view="columns"]', declarations: { display: 'block', 'column-count': '1', 'column-gap': '12px' } },
	{ selector: '.ttco-cards[data-user-view="columns"]', minWidth: MD, declarations: { 'column-count': '2' } },
	{ selector: '.ttco-cards[data-user-view="columns"]', minWidth: XL, declarations: { 'column-count': '3' } },
	// One card (ComponentsBrowsePage.tsx ComponentCard): a column of rows that
	// never splits across newspaper columns.
	{ selector: '.ttco-card', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '12px', 'column-gap': '12px', padding: '16px', 'border-radius': 'var(--tt-radius-lg, 16px)', background: CARD, 'box-shadow': 'var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))', 'break-inside': 'avoid', 'white-space': 'pre-wrap' } },
	{ selector: '.ttco-cards[data-user-view="columns"] .ttco-card', declarations: { 'margin-bottom': '12px' } },
	{ selector: '.ttco-card-head', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttco-card-title', declarations: { margin: '0', color: INK, 'font-size': '16px', 'font-weight': '700', 'text-decoration': 'none' } },
	{ selector: '.ttco-card-title:hover', declarations: { 'text-decoration': 'underline' } },
	// Chakra Badge: the library on the wash, the rest faint.
	{ selector: '.ttco-badge', declarations: { display: 'inline-block', margin: '0', padding: '0 8px', 'border-radius': '999px', color: FAINT, 'font-size': '10px', 'font-weight': '700', 'white-space': 'nowrap', 'vertical-align': 'middle' } },
	{ selector: '.ttco-badge-library', declarations: { 'border-radius': '9999px', background: WASH, color: TEXT } },
	{ selector: '.ttco-byline', declarations: { margin: '0', color: FAINT, 'font-size': '11px' } },
	{ selector: '.ttco-description', declarations: { margin: '0', color: TEXT, 'font-size': '14px', 'line-height': '1.55' } },
	{ selector: '.ttco-card-row', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '6px', 'row-gap': '6px' } },
	{ selector: '.ttco-card-actions', declarations: { display: 'flex', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	// Chakra's unstyled Button, as native draws the design and reaction pills: no padding, the inherited line height.
	{ selector: '.ttco-chip', declarations: { 'min-width': '0', margin: '0', padding: '0', 'border-width': '0', 'border-radius': '9999px', background: WASH, color: 'inherit', 'font-family': 'inherit', 'line-height': 'inherit', 'white-space': 'nowrap', 'vertical-align': 'middle', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttco-chip:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// The designs click-through: ink on the shown design.
	{ selector: '.ttco-design', declarations: { height: '22px', color: TEXT, 'font-size': '10px', 'font-weight': '600' } },
	{ selector: '.ttco-design:hover', declarations: { background: WASH_HOVER } },
	{ selector: '.ttco-design[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	// A reaction: the emoji and its count; the viewer's own sits on the darker wash.
	{ selector: '.ttco-reaction', declarations: { height: '26px', 'font-size': '12px', 'font-weight': '600' } },
	{ selector: '.ttco-reaction[aria-pressed="true"]', declarations: { background: WASH_HOVER } },
	{ selector: '.ttco-reaction-face', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '4px' } },
	{ selector: '.ttco-reaction-token', declarations: { margin: '0', 'font-size': '13px' } },
	{ selector: '.ttco-reaction-count', declarations: { margin: '0', color: MUTED, 'font-size': '11px' } },
	// A tag; attribution ("Made by …") is darker and bolder, with a sparkle.
	{ selector: '.ttco-tag', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '4px', padding: '1px 8px', 'border-radius': '9999px', background: WASH, color: TEXT, 'font-weight': '400' } },
	{ selector: '.ttco-tag-attribution', declarations: { background: WASH_HOVER, color: INK, 'font-weight': '600' } },
	{ selector: '.ttco-tag-text', declarations: { margin: '0', 'font-size': '10px' } },
	{ selector: '.ttco-empty', declarations: { padding: '40px', color: MUTED, 'text-align': 'center' } },
	{ selector: '.ttco-empty-text', declarations: { margin: '0' } },
	{ selector: '.ttco-more', declarations: { 'align-self': 'center' } },

	{ selector: '.ttco-button, .ttco-spinner', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const button = (className: string, label: Node[], command: string, inputs: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}): Record<string, unknown> =>
	act(el('button', { type: 'button', className: `ttco-button ${className}`, ...attrs }, label), command, inputs);

/** A button that shows a spinner over its label while `busy` is on, like Chakra's isLoading. */
const busyButton = (className: string, label: string, command: string, busy: string): Node =>
	when(
		busy,
		el('button', { type: 'button', className: `ttco-button ${className} ttco-busy`, 'aria-disabled': 'true', 'aria-busy': 'true' }, [el('span', { className: 'ttco-busy-label' }, [label]), el('span', { className: 'ttco-spinner ttco-busy-spinner', 'aria-hidden': 'true' })]),
		button(className, [label], command)
	);

/** One filter pill: ink while `group.key` is chosen. */
const pill = (group: string, key: string, label: string, command: string, icon?: Node): Node =>
	button('ttco-pill', icon ? [iconStart(icon), label] : [label], command, { [group]: key }, { 'aria-pressed': pressed(`shell.componentsPage.${group}.${key}`) });

const header = (): Node =>
	el('div', { className: 'ttco-header' }, [
		el('p', { className: 'ttco-title' }, ['Components']),
		el('p', { className: 'ttco-intro' }, ['living UI pieces — tweak the args, watch them render, save your versions']),
		el('div', { className: 'ttco-spacer' }),
		button('ttco-ghost', ['💎 Schemas'], 'components.schemas')
	]);

const query = (): Node =>
	el('div', { className: 'ttco-frame' }, [
		el('div', { className: 'ttco-field' }, [
			ICONS.search('ttco-icon ttco-field-icon'),
			slot('query', 'components-query', 'Search every component…'),
			busyButton('ttco-sm ttco-pink', 'Search', 'components.submit', 'shell.componentsPage.busy')
		])
	]);

const libraries = (): Node =>
	el('div', { className: 'ttco-row' }, [el('p', { className: 'ttco-label' }, ['library']), ...COMPONENTS_PAGE_LIBRARY_PILLS.map(([key, label]) => pill('lib', key, label, 'components.lib'))]);

const views = (): Node =>
	el('div', { className: 'ttco-row' }, [
		el('p', { className: 'ttco-label' }, ['view']),
		pill('view', 'grid', 'Grid', 'components.view', ICONS.grid()),
		pill('view', 'feed', 'Feed', 'components.view', ICONS.rows()),
		pill('view', 'columns', 'Columns', 'components.view', ICONS.columns()),
		el('div', { className: 'ttco-gap' }),
		el('p', { className: 'ttco-label' }, ['sort']),
		pill('sort', 'newest', 'Newest', 'components.sort'),
		pill('sort', 'popular', 'Popular', 'components.sort'),
		pill('sort', 'oldest', 'Oldest', 'components.sort'),
		// Signed in: yours and your library.
		when(
			'shell.componentsPage.signedIn',
			el('div', { className: 'ttco-group' }, [
				el('div', { className: 'ttco-gap' }),
				el('p', { className: 'ttco-label' }, ['show']),
				pill('scope', 'all', 'All', 'components.scope'),
				pill('scope', 'mine', 'Mine', 'components.scope'),
				pill('scope', 'library', 'Library', 'components.scope', ICONS.library())
			])
		)
	]);

/** One of a card's live parts, keyed by the card; its label shows in the Builder. */
const cardSlot = (name: string, label: string): Node =>
	el('div', { className: 'ttco-part', 'data-user-shell-slot': name, 'data-user-shell-key': '{item.id}' }, [el('p', { className: 'ttco-placeholder' }, [label])]);

// One component card, each field its own block (see componentCardFields).
// Inside the designs and reactions lists `item` is the design or reaction;
// each carries its card's id as `card`.
const card = (): Node =>
	el('div', { className: 'ttco-card' }, [
		el('div', { className: 'ttco-card-head' }, [
			el('a', { href: '{item.href}', className: 'ttco-card-title' }, ['{item.title}']),
			el('span', { className: 'ttco-badge ttco-badge-library' }, ['{item.library}']),
			el('span', { className: 'ttco-badge' }, ['{item.origin}', ' · ', '{item.category}']),
			when('item.version', el('span', { className: 'ttco-badge' }, ['v', '{item.version}'])),
			when('item.versions', el('span', { className: 'ttco-badge' }, ['{item.versions}', ' saved version', { ttIf: { arg: 'item.versions', equals: 1, then: '', else: 's' } }])),
			el('div', { className: 'ttco-spacer' }),
			el('p', { className: 'ttco-byline' }, ['{item.author}', when('item.authorDetail', ' · {item.authorDetail}'), ' · ', '{item.time}'])
		]),
		when('item.description', el('p', { className: 'ttco-description' }, ['{item.description}'])),
		when(
			'item.designs.visible',
			el('div', { className: 'ttco-card-row' }, [
				el('p', { className: 'ttco-label' }, ['designs ({item.designs.count})']),
				{
					ttEach: {
						arg: 'item.designs.items',
						keyField: 'id',
						node: act(el('button', { type: 'button', className: 'ttco-chip ttco-design', 'aria-pressed': pressed('item.active') }, ['{item.label}']), 'components.design', { id: '{item.card}', design: '{item.id}' })
					}
				}
			])
		),
		cardSlot('components-card-preview', '🖼 Live preview'),
		cardSlot('components-card-editor', 'Args and schema'),
		el('div', { className: 'ttco-card-row' }, [
			{
				ttEach: {
					arg: 'item.reactions',
					keyField: 'token',
					node: act(
						el('button', { type: 'button', className: 'ttco-chip ttco-reaction', 'aria-pressed': pressed('item.mine') }, [
							el('div', { className: 'ttco-reaction-face' }, [el('p', { className: 'ttco-reaction-token' }, ['{item.token}']), el('p', { className: 'ttco-reaction-count' }, ['{item.count}'])])
						]),
						'components.react',
						{ id: '{item.card}', token: '{item.token}' }
					)
				}
			},
			cardSlot('components-card-react', '+ react')
		]),
		when(
			'item.tags',
			el('div', { className: 'ttco-card-row' }, [
				el('p', { className: 'ttco-label' }, ['tags']),
				{
					ttEach: {
						arg: 'item.tags',
						keyField: 'tag',
						node: el('div', { className: { ttIf: { arg: 'item.attribution', then: 'ttco-tag ttco-tag-attribution', else: 'ttco-tag' } } }, [
							when('item.attribution', ICONS.sparkles()),
							el('p', { className: 'ttco-tag-text' }, ['{item.tag}'])
						])
					}
				}
			])
		),
		el('div', { className: 'ttco-card-actions' }, [
			act(
				el('button', { type: 'button', className: { ttIf: { arg: 'item.saved', then: 'ttco-button ttco-solid', else: 'ttco-button ttco-quiet' } } }, [
					iconStart(ICONS.library(14)),
					when('item.saved', 'In my library', 'Add to library')
				]),
				'components.library',
				{ id: '{item.id}' }
			),
			button('ttco-quiet', [iconStart(ICONS.save()), 'Save version'], 'components.version', { id: '{item.id}' }),
			el('a', { href: '{item.docsHref}', className: 'ttco-button ttco-plain' }, [iconStart(ICONS.book()), 'Docs'])
		]),
		when('item.versionOpen', cardSlot('components-card-save', 'Version name, audience and Save to my Things'))
	]);

const cards = (): Node => el('div', { className: 'ttco-cards', 'data-user-view': '{shell.componentsPage.view.name}' }, [{ ttEach: { arg: 'shell.componentsPage.cards', keyField: 'id', node: card() } }]);

const empty = (): Node =>
	when(
		'shell.componentsPage.empty.visible',
		el('div', { className: 'ttco-empty' }, [
			when('shell.componentsPage.empty.library', el('p', { className: 'ttco-empty-text' }, ['Nothing saved yet — browse All and tap “Add to library” 📚'])),
			when('shell.componentsPage.empty.mine', el('p', { className: 'ttco-empty-text' }, ['You haven’t saved a component version yet — tap “Save version” on any card ✨'])),
			when('shell.componentsPage.empty.all', el('p', { className: 'ttco-empty-text' }, ['No components match — try a different search or library 🌈']))
		])
	);

export const thingtimeComponentsPageComponent: ShellComponentDef = {
	key: THINGTIME_COMPONENTS_PAGE_KEY,
	name: 'Components page',
	description:
		'The Thingtime Components library: the header, the query field, the library, view, sort and show pills, the count and the card list, each card drawn block by block around its live preview, args and schema, emoji picker and save panel.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttco-shell' }, [
			el('div', { className: 'ttco-column', 'data-user-view': '{shell.componentsPage.view.name}' }, [
				header(),
				slot('importer', 'components-importer', 'Catalog importer (administrators)'),
				query(),
				libraries(),
				views(),
				el('p', { className: 'ttco-count' }, ['{shell.componentsPage.count}']),
				cards(),
				empty(),
				slot('sentinel', 'components-sentinel', 'Loads more while scrolling'),
				when('shell.componentsPage.more.visible', busyButton('ttco-sm ttco-quiet ttco-more', 'Load more', 'components.more', 'shell.componentsPage.moreBusy'))
			])
		])
	])
};
