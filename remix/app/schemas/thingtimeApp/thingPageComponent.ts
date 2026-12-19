// The Thingtime app's Thing page (/thing/:id), as a plain Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// Thing page draws this in place of its native layout. The page keeps loading,
// caching, permissions and every panel it already has; a viewer's own saved
// page (pageKey `thingtime-thing`) replaces the definition here.
//
// Like the navigation and the drawer, every part is an ordinary editable block
// and nothing here reaches app state directly:
//   • it reads `shell.thing.*` (headings, labels, links and which parts have
//     something to show; never the Thing's raw data or its link key);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the menu, sharing
//     and transfer controls, the metadata and storage panels, the folder
//     paths, the file panels, the post, the live preview, the raw data, the
//     scheduled task and the comments. They draw with the native page's own
//     context, so a preview's controls never run with the page's trust.
//
// The sizes and colours match the native page (routes/thing.tsx, Chakra's
// Button, Badge, Switch and Spinner) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: the Thing page loads it in Builder mode.

import { el, icon, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_THING_PAGE_KEY = 'thing';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/** A native part, shown only when it has something to show. */
const slot = (part: string, name: string, className = 'ttt-section'): Node => when(`shell.thing.has.${part}`, el('div', { className, 'data-user-shell-slot': name }));

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const CARD = 'var(--tt-card, #ffffff)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const MONO = 'var(--chakra-fonts-mono, ui-monospace, monospace)';
const HEADING = 'var(--chakra-fonts-heading, system-ui, sans-serif)';
// Chakra's md and sm breakpoints (48em, 30em).
const MD = 768;
const SM = 480;

const RULES: Rule[] = [
	{ selector: '.ttt-page', declarations: { display: 'flex', 'flex-direction': 'column', gap: '20px', width: '100%', 'min-width': '0', 'margin-inline': 'auto', 'padding-top': '16px' } },
	{ selector: '.ttt-page', minWidth: MD, declarations: { 'padding-top': '28px' } },
	// Preview off: one 920px column with side padding.
	{ selector: '.ttt-page[data-user-wide="false"]', declarations: { 'max-width': '920px', 'padding-inline': '16px' } },
	{ selector: '.ttt-page[data-user-wide="false"]', minWidth: MD, declarations: { 'padding-inline': '24px' } },
	// Preview on: each section is up to 920px and a Webpage preview takes the full width.
	{ selector: '.ttt-page[data-user-wide="true"] > :not([data-user-fullwidth="true"])', declarations: { width: 'calc(100% - 32px)', 'max-width': '920px', 'margin-inline': 'auto' } },
	{ selector: '.ttt-section', declarations: { 'min-width': '0' } },
	{ selector: '.ttt-inline', declarations: { display: 'contents' } },

	{ selector: '.ttt-head', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px', 'flex-wrap': 'wrap' } },
	{ selector: '.ttt-head-main', declarations: { 'min-width': '0' } },
	{ selector: '.ttt-eyebrow', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '10px', 'font-weight': '700', 'letter-spacing': '0.12em', 'text-transform': 'uppercase' } },
	// Chakra Heading: line height 1.33 below md, 1.2 from md.
	{ selector: '.ttt-title', declarations: { margin: '4px 0 0', 'font-family': HEADING, 'font-size': '24px', 'font-weight': '700', 'line-height': '1.33', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttt-title', minWidth: MD, declarations: { 'font-size': '30px', 'line-height': '1.2' } },

	// Chakra Button, size sm, in the app's quiet variants (Providers/Chakra/Components/Button.tsx).
	{ selector: '.ttt-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '32px', 'min-width': '32px', padding: '0 12px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttt-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	{ selector: '.ttt-button[aria-disabled="true"]', declarations: { opacity: '0.4', cursor: 'not-allowed' } },
	{ selector: '.ttt-quiet', declarations: { background: WASH, color: INK } },
	{ selector: '.ttt-quiet:hover, .ttt-quiet:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttt-ink', declarations: { background: INK, color: CARD } },
	// Chakra merges its own solid hover (bg ttInk.600, the theme's text colour)
	// with the theme's dimming, so native hover and press both show TEXT.
	{ selector: '.ttt-ink:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttt-ink:active', declarations: { background: TEXT, opacity: '0.75' } },
	{ selector: '.ttt-plain', declarations: { height: '24px', 'min-width': '24px', padding: '0 8px', 'font-size': '12px', background: 'transparent', color: 'var(--tt-text, #5a5a66)' } },
	{ selector: '.ttt-plain:hover', declarations: { background: WASH } },
	{ selector: '.ttt-plain:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttt-icon-start, .ttt-icon-end', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0' } },
	{ selector: '.ttt-icon-start', declarations: { 'margin-right': '8px' } },
	{ selector: '.ttt-icon-end', declarations: { 'margin-left': '8px' } },
	// Only the template's own icons: slot content keeps its native styles.
	{ selector: '.ttt-icon-start .ttn-icon, .ttt-icon-end .ttn-icon', declarations: { display: 'block' } },

	{ selector: '.ttt-card', declarations: { background: CARD, 'border-radius': 'var(--tt-radius-lg, 16px)', 'box-shadow': 'var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))', padding: '20px', 'min-width': '0' } },
	{ selector: '.ttt-card', minWidth: MD, declarations: { padding: '24px' } },
	{ selector: '.ttt-h2', declarations: { margin: '0', 'font-family': HEADING, 'font-size': '16px', 'font-weight': '700', 'line-height': '1.33' } },
	{ selector: '.ttt-h2', minWidth: MD, declarations: { 'line-height': '1.2' } },
	{ selector: '.ttt-h2-lg', declarations: { 'font-size': '18px' } },
	{ selector: '.ttt-small', declarations: { margin: '0', 'font-size': '14px' } },
	{ selector: '.ttt-muted', declarations: { color: MUTED } },

	{ selector: '.ttt-loading', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', padding: '64px 0' } },
	// Chakra Spinner, size md.
	{ selector: '.ttt-spinner', declarations: { display: 'inline-block', width: '24px', height: '24px', border: '2px solid currentColor', 'border-bottom-color': 'transparent', 'border-left-color': 'transparent', 'border-radius': '99999px', color: MUTED, animation: 'spin 0.45s linear infinite' } },
	{ selector: '.ttt-error-message', declarations: { 'margin-top': '8px' } },
	{ selector: '.ttt-retry', declarations: { 'margin-top': '12px' } },

	{ selector: '.ttt-summary', declarations: { display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', gap: '16px', 'flex-wrap': 'wrap' } },
	{ selector: '.ttt-summary-main', declarations: { 'min-width': '0' } },
	{ selector: '.ttt-badges', declarations: { display: 'flex', gap: '8px', 'flex-wrap': 'wrap', 'margin-bottom': '12px' } },
	// Chakra Badge (subtle) with the app's pill shape.
	{ selector: '.ttt-badge', declarations: { display: 'inline-block', padding: '0 8px', 'border-radius': 'var(--tt-radius-pill, 999px)', 'font-size': '12px', 'font-weight': '700', 'text-transform': 'uppercase', 'white-space': 'nowrap', 'vertical-align': 'middle', background: 'var(--chakra-colors-gray-100)', color: 'var(--chakra-colors-gray-800)' } },
	{ selector: '.ttt-yours', declarations: { background: 'var(--chakra-colors-green-100, #c6f6d5)', color: 'var(--chakra-colors-green-800, #22543d)' } },
	{ selector: '.ttt-seeded', declarations: { background: 'var(--chakra-colors-purple-100, #e9d8fd)', color: 'var(--chakra-colors-purple-800, #44337a)' } },
	{ selector: '.ttt-audience', declarations: { margin: '0', 'font-size': '12px', color: MUTED, 'max-width': '100%', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttt-name', declarations: { margin: '0', 'font-weight': '700', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttt-id', declarations: { margin: '8px 0 0', color: MUTED, 'font-family': MONO, 'font-size': '12px', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttt-actions', declarations: { display: 'flex', gap: '8px', 'flex-wrap': 'wrap' } },

	{ selector: '.ttt-views', declarations: { display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', gap: '16px', 'flex-wrap': 'wrap', padding: '16px' } },
	{ selector: '.ttt-views', minWidth: SM, declarations: { 'align-items': 'center' } },
	{ selector: '.ttt-views', minWidth: MD, declarations: { padding: '20px' } },
	{ selector: '.ttt-views-note', declarations: { 'margin-top': '4px' } },
	{ selector: '.ttt-toggles', declarations: { display: 'flex', 'align-items': 'center', gap: '16px', 'flex-wrap': 'wrap' } },
	{ selector: '.ttt-toggle', declarations: { display: 'flex', 'align-items': 'center', gap: '8px' } },
	// Chakra Switch, size md, with the app's colours.
	{ selector: '.ttt-switch', declarations: { display: 'inline-flex', 'justify-content': 'flex-start', 'box-sizing': 'content-box', width: '30px', height: '16px', padding: '2px', 'border-width': '0', 'border-radius': '9999px', background: 'var(--tt-faint, #e0e0e0)', cursor: 'pointer', 'vertical-align': 'middle', 'flex-shrink': '0', outline: 'none', transition: 'background-color .15s' } },
	{ selector: '.ttt-switch[aria-checked="true"]', declarations: { background: 'var(--tt-rainbow-3, #58ca70)' } },
	{ selector: '.ttt-switch:focus-visible', declarations: { 'box-shadow': 'var(--chakra-shadows-outline, 0 0 0 3px rgba(66, 153, 225, 0.6))' } },
	{ selector: '.ttt-thumb', declarations: { width: '16px', height: '16px', 'border-radius': '9999px', background: '#ffffff', transition: 'transform .2s' } },
	{ selector: '.ttt-switch[aria-checked="true"] .ttt-thumb', declarations: { transform: 'translateX(14px)' } },

	{ selector: '.ttt-post', declarations: { display: 'flex', 'flex-direction': 'column', gap: '12px', 'min-width': '0' } },
	{ selector: '.ttt-post-head', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px', 'flex-wrap': 'wrap', padding: '0 4px' } },
	{ selector: '.ttt-preview', declarations: { width: '100%', 'min-width': '0' } },
	{ selector: '.ttt-preview-head', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px', 'margin-bottom': '12px', 'flex-wrap': 'wrap' } },
	{ selector: '.ttt-preview[data-user-fullwidth="true"] .ttt-preview-head', declarations: { width: 'calc(100% - 32px)', 'max-width': '920px', 'margin-inline': 'auto' } },
	{ selector: '.ttt-note', declarations: { margin: '0', 'font-size': '12px', color: MUTED } },

	{ selector: '.ttt-data-card', declarations: { padding: '16px' } },
	{ selector: '.ttt-data-card', minWidth: MD, declarations: { padding: '24px' } },
	{ selector: '.ttt-data-head', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px', 'margin-bottom': '12px' } },
	{ selector: '.ttt-data', declarations: { margin: '0', padding: '12px', 'border-radius': 'var(--tt-radius-lg, 14px)', background: WASH, color: INK, 'font-family': MONO, 'font-size': '11px', 'line-height': '1.65', 'overflow-x': 'auto', 'overflow-wrap': 'anywhere', 'white-space': 'pre-wrap' } },
	{ selector: '.ttt-data', minWidth: MD, declarations: { padding: '16px', 'font-size': '12px' } },

	{ selector: '.ttt-button, .ttt-spinner, .ttt-switch, .ttt-thumb', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const arrowLeft = (): Node => icon([path('m12 19-7-7 7-7'), path('M19 12H5')], 15);
const externalLink = (): Node => icon([path('M15 3h6v6'), path('M10 14 21 3'), path('M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6')], 13);
const copyIcon = (): Node => icon([el('rect', { width: 14, height: 14, x: 8, y: 8, rx: 2, ry: 2 }), path('M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2')], 15);
const iconStart = (svg: Node): Node => el('span', { className: 'ttt-icon-start', 'aria-hidden': 'true' }, [svg]);
const iconEnd = (svg: Node): Node => el('span', { className: 'ttt-icon-end', 'aria-hidden': 'true' }, [svg]);

const header = (): Node =>
	el('div', { className: 'ttt-head' }, [
		el('div', { className: 'ttt-head-main' }, [
			el('p', { className: 'ttt-eyebrow' }, ['Thingtime · {shell.thing.kind}']),
			el('h1', { className: 'ttt-title' }, ['{shell.thing.title}']),
			slot('fork', 'thing-fork', 'ttt-inline'),
			slot('transfer', 'thing-transfer', 'ttt-inline')
		]),
		slot('menu', 'thing-menu', 'ttt-inline'),
		act(el('a', { href: '{shell.thing.back.href}', className: 'ttt-button ttt-quiet', 'data-testid': 'thing-back-link' }, [iconStart(arrowLeft()), '{shell.thing.back.label}']), 'thing.go', { to: 'back' })
	]);

const summary = (): Node =>
	el('div', { className: 'ttt-card' }, [
		el('div', { className: 'ttt-summary' }, [
			el('div', { className: 'ttt-summary-main' }, [
				el('div', { className: 'ttt-badges' }, [
					{ ttEach: { arg: 'shell.thing.kinds', keyField: 'id', node: el('span', { className: 'ttt-badge' }, ['{item.label}']) } },
					when('shell.thing.audience.visible', el('p', { className: 'ttt-audience' }, ['{shell.thing.audience.text}'])),
					when('shell.thing.owner', el('span', { className: 'ttt-badge ttt-yours' }, ['yours']), when('shell.thing.seeded', el('span', { className: 'ttt-badge ttt-seeded' }, ['seeded by Thingtime'])))
				]),
				el('p', { className: 'ttt-name' }, ['{shell.thing.name}']),
				el('p', { className: 'ttt-id' }, ['{shell.thing.id}', when('shell.thing.hasAuthor', ' · by @{shell.thing.author}')])
			]),
			el('div', { className: 'ttt-actions' }, [
				when('shell.thing.open.visible', act(el('a', { href: '{shell.thing.open.href}', className: 'ttt-button ttt-quiet' }, ['{shell.thing.open.label}', iconEnd(externalLink())]), 'thing.go', { to: 'page' })),
				act(el('button', { type: 'button', className: 'ttt-button ttt-ink' }, [iconStart(copyIcon()), 'Copy Thing']), 'thing.copy')
			])
		])
	]);

const toggle = (view: 'preview' | 'data', label: string, text: Node): Node =>
	el('div', { className: 'ttt-toggle' }, [
		act(el('button', { type: 'button', role: 'switch', className: 'ttt-switch', 'aria-label': label, 'aria-checked': pressed(`shell.thing.views.${view}.on`) }, [el('span', { className: 'ttt-thumb', 'aria-hidden': 'true' })]), 'thing.view.toggle', { view }),
		el('p', { className: 'ttt-small' }, [text])
	]);

const views = (): Node =>
	when(
		'shell.thing.views.visible',
		el('div', { className: 'ttt-card ttt-views' }, [
			el('div', {}, [el('h2', { className: 'ttt-h2' }, ['Views']), el('p', { className: 'ttt-small ttt-muted ttt-views-note' }, ['{shell.thing.views.description}'])]),
			el('div', { className: 'ttt-toggles', role: 'group', 'aria-label': 'Thing page views' }, [
				when('shell.thing.views.preview.available', toggle('preview', 'Show rendered preview', '{shell.thing.views.preview.label}')),
				toggle('data', 'Show Thing data', 'Thing data')
			])
		])
	);

const post = (): Node =>
	when(
		'shell.thing.has.post',
		el('div', { className: 'ttt-post' }, [
			el('div', { className: 'ttt-post-head' }, [
				el('h2', { className: 'ttt-h2' }, ['Rendered preview']),
				act(el('a', { href: '{shell.thing.post.href}', className: 'ttt-button ttt-plain' }, ['Open post page', iconEnd(externalLink())]), 'thing.go', { to: 'post' })
			]),
			el('div', { 'data-user-shell-slot': 'thing-post' })
		])
	);

const preview = (): Node =>
	when(
		'shell.thing.has.preview',
		el('div', { className: 'ttt-preview', 'data-user-fullwidth': pressed('shell.thing.preview.fullWidth') }, [
			el('div', { className: 'ttt-preview-head' }, [
				el('h2', { className: 'ttt-h2' }, ['{shell.thing.preview.heading}']),
				when('shell.thing.preview.hasNote', el('p', { className: 'ttt-note' }, ['{shell.thing.preview.note}']))
			]),
			el('div', { 'data-user-shell-slot': 'thing-preview' })
		])
	);

const data = (): Node =>
	when(
		'shell.thing.has.data',
		el('div', { className: 'ttt-card ttt-data-card' }, [
			el('div', { className: 'ttt-data-head' }, [el('h2', { className: 'ttt-h2' }, ['Thing data'])]),
			el('pre', { className: 'ttt-data', 'data-user-shell-slot': 'thing-data' })
		])
	);

export const thingtimeThingPageComponent: ShellComponentDef = {
	key: THINGTIME_THING_PAGE_KEY,
	name: 'Thing page',
	description: 'The Thingtime Thing page: its heading, summary, views and sections, with the menu, panels, preview, data and comments in place.',
	args: [],
	render: el('tt-style', { keyframes: { spin: { to: { transform: 'rotate(1turn)' } } }, rules: RULES }, [
		el('div', { className: 'ttt-page', 'data-user-wide': pressed('shell.thing.wide') }, [
			header(),
			when('shell.thing.loading', el('div', { className: 'ttt-loading' }, [el('span', { className: 'ttt-spinner', role: 'status', 'aria-label': 'Loading' })])),
			when(
				'shell.thing.error.visible',
				el('div', { className: 'ttt-card' }, [
					el('h2', { className: 'ttt-h2 ttt-h2-lg' }, ['{shell.thing.error.heading}']),
					el('p', { className: 'ttt-small ttt-muted ttt-error-message' }, ['{shell.thing.error.message}']),
					act(el('button', { type: 'button', className: 'ttt-button ttt-quiet ttt-retry' }, ['Try again']), 'thing.retry')
				])
			),
			when('shell.thing.ready', [
				summary(),
				slot('metadata', 'thing-metadata'),
				slot('storage', 'thing-storage'),
				views(),
				slot('paths', 'thing-paths'),
				slot('fileLocation', 'thing-file-location'),
				slot('attachment', 'thing-attachment'),
				slot('filePreview', 'thing-file-preview'),
				post(),
				preview(),
				data(),
				slot('scheduled', 'thing-scheduled'),
				slot('comments', 'thing-comments')
			])
		])
	])
};
