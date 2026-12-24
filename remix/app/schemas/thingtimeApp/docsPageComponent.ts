// The Thingtime app's docs home (/docs), as a plain Component definition.
//
// In Builder Thingtime the page draws this in place of its native layout
// (routes/docs/index.tsx). The docs navigation, the docs search and every other
// docs page stay native. A viewer's own saved page (pageKey `thingtime-docs`)
// replaces the definition here.
//
// Everything on it is an ordinary editable block: the header, one card per
// topic, the Reference map's rows and "On this page". It reads `shell.docs.*`,
// the five live counts in the Reference map, and sends no commands: every
// control is a link, which the renderer follows inside the app.
//
// The card ids are the anchors that "On this page" and other pages link to, so
// they match the native page's. "On this page" links are written `/docs#id`,
// not `#id`: a plain `#id` link replaces the history entry, and Back would then
// leave the docs home.
//
// "On this page" does not stick while the page scrolls, and neither does the
// native one: DocsLayout.tsx and Layout/Main.tsx both clip their overflow. The
// native `top: 96px` still moves it down by 96px, which the padding here copies.
//
// The sizes and colours match the native page and Chakra's Button so the switch
// from the native layout moves nothing.
//
// Keep this module free of heavy imports: the page loads it in Builder mode.

import { el, path, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_DOCS_PAGE_KEY = 'docs';

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const BORDER = 'var(--tt-border, #ececef)';
const ACCENT = 'var(--tt-docs-accent, #008060)';
const HEADING = "var(--tt-font-heading, 'Space Grotesk', system-ui, sans-serif)";
const MONO = "var(--tt-font-mono, 'JetBrains Mono', ui-monospace, Menlo, monospace)";
// Chakra's md (48em) and 2xl (96em) breakpoints.
const MD = 768;
const XXL = 1536;

const RULES: Rule[] = [
	{ selector: '.ttdo-page', declarations: { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)', 'column-gap': '32px', 'row-gap': '32px', color: INK } },
	{ selector: '.ttdo-page', minWidth: XXL, declarations: { 'grid-template-columns': 'minmax(0, 1fr) 260px' } },
	{ selector: '.ttdo-main', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '32px', 'min-width': '0' } },

	{ selector: '.ttdo-header', declarations: { 'padding-bottom': '32px', 'border-bottom': `1px solid ${BORDER}` } },
	{ selector: '.ttdo-tags', declarations: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', 'column-gap': '8px', 'row-gap': '8px', 'margin-bottom': '16px' } },
	{ selector: '.ttdo-badge', declarations: { padding: '0 8px', 'border-radius': '9999px', background: 'var(--tt-docs-accent-soft, #d7f5df)', color: 'var(--tt-docs-accent-ink, #0f5132)', 'font-size': '12px', 'font-weight': '700', 'line-height': '1.5', 'text-transform': 'uppercase' } },
	{ selector: '.ttdo-path', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '14px', 'line-height': '1.5' } },
	{ selector: '.ttdo-title', declarations: { margin: '0', 'max-width': '760px', color: INK, 'font-family': HEADING, 'font-size': '30px', 'font-weight': '700', 'letter-spacing': '-0.02em', 'line-height': '1.02' } },
	{ selector: '.ttdo-title', minWidth: MD, declarations: { 'font-size': '48px' } },
	{ selector: '.ttdo-intro', declarations: { margin: '20px 0 0', 'max-width': '760px', color: TEXT, 'font-size': '16px', 'line-height': '1.7' } },
	{ selector: '.ttdo-intro', minWidth: MD, declarations: { 'font-size': '18px' } },

	{ selector: '.ttdo-cards', declarations: { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)', 'column-gap': '16px', 'row-gap': '16px' } },
	{ selector: '.ttdo-card, .ttdo-map', declarations: { 'border-radius': 'var(--tt-radius-lg, 16px)', background: 'var(--tt-card, #ffffff)', 'box-shadow': 'var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))' } },
	// An "On this page" link scrolls to a card; keep its heading below the navbar.
	{ selector: '.ttdo-card', declarations: { padding: '20px', 'scroll-margin-top': 'calc(var(--tt-nav-clearance, 54px) + 16px)' } },
	{ selector: '.ttdo-card-head', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '12px', 'margin-bottom': '16px' } },
	{ selector: '.ttdo-icon', declarations: { 'flex-shrink': '0', color: ACCENT } },
	{ selector: '.ttdo-heading', declarations: { margin: '0', 'font-family': HEADING, 'font-size': '18px', 'font-weight': '700', 'line-height': '1.33' } },
	{ selector: '.ttdo-heading', minWidth: MD, declarations: { 'line-height': '1.2' } },
	{ selector: '.ttdo-text', declarations: { margin: '0 0 20px', color: TEXT, 'font-size': '14px', 'line-height': '1.6' } },

	// Chakra's Button, size sm, in the docs accent.
	{ selector: '.ttdo-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', height: '32px', 'min-width': '32px', padding: '0 12px', 'border-radius': 'var(--tt-radius-sm, 8px)', background: ACCENT, color: 'white', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'vertical-align': 'middle', 'text-decoration': 'none', transition: 'background-color .2s, opacity .2s' } },
	{ selector: '.ttdo-button:hover', declarations: { background: 'var(--tt-docs-accent-hover, #006e52)' } },
	{ selector: '.ttdo-button:active', declarations: { opacity: '0.75' } },
	{ selector: '.ttdo-button-icon', declarations: { 'flex-shrink': '0', 'margin-left': '8px' } },

	{ selector: '.ttdo-map', declarations: { overflow: 'hidden' } },
	{ selector: '.ttdo-map-head', declarations: { padding: '16px 20px' } },
	{ selector: '.ttdo-divider', declarations: { margin: '0', 'border-width': '0 0 1px', 'border-style': 'solid', opacity: '0.6' } },
	{ selector: '.ttdo-row', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '16px', padding: '16px 20px', color: 'inherit', 'text-decoration': 'none', transition: 'background 140ms ease' } },
	{ selector: '.ttdo-row:hover', declarations: { background: 'var(--tt-surface-hover, #ececee)' } },
	{ selector: '.ttdo-row-text', declarations: { 'min-width': '0' } },
	{ selector: '.ttdo-row-label', declarations: { margin: '0', 'font-weight': '650' } },
	{ selector: '.ttdo-row-detail', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '14px', 'line-height': '1.5', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttdo-row-icon', declarations: { 'flex-shrink': '0', 'margin-left': 'auto' } },

	{ selector: '.ttdo-aside', declarations: { display: 'none', padding: '96px 0 0 24px', 'border-left': `1px solid ${BORDER}` } },
	{ selector: '.ttdo-aside', minWidth: XXL, declarations: { display: 'block' } },
	{ selector: '.ttdo-aside-label', declarations: { margin: '0 0 16px', color: MUTED, 'font-family': MONO, 'font-size': '11px', 'font-weight': '600', 'letter-spacing': '0.14em', 'line-height': '1.5', 'text-transform': 'uppercase' } },
	{ selector: '.ttdo-contents', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '12px', 'font-size': '14px' } },
	{ selector: '.ttdo-contents-link', declarations: { color: TEXT, 'text-decoration': 'none' } },
	{ selector: '.ttdo-contents-link:hover', declarations: { 'text-decoration': 'underline' } },

	// The native rows and "On this page" links show nothing when a keyboard
	// reaches them. A row's ring sits inside it, because the map clips.
	{ selector: '.ttdo-button:focus-visible, .ttdo-row:focus-visible, .ttdo-contents-link:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px' } },
	{ selector: '.ttdo-row:focus-visible', declarations: { 'outline-offset': '-2px' } },
	{ selector: '.ttdo-button, .ttdo-row', reducedMotion: true, declarations: { transition: 'none' } }
];

// lucide-react's shapes, as the native page draws them.
const svg = (shapes: Node[], size: number, className: string): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className }, shapes);
const circle = (cx: number, cy: number, r: number): Node => el('circle', { cx, cy, r });
const arrow = (className: string): Node => svg([path('M5 12h14'), path('m12 5 7 7-7 7')], 16, className);
const ICONS = {
	sparkles: [path('M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z'), path('M20 2v4'), path('M22 4h-4'), circle(4, 20, 2)],
	serverCog: ['m10.852 14.772-.383.923', 'M13.148 14.772a3 3 0 1 0-2.296-5.544l-.383-.923', 'm13.148 9.228.383-.923', 'm13.53 15.696-.382-.924a3 3 0 1 1-2.296-5.544', 'm14.772 10.852.923-.383', 'm14.772 13.148.923.383', 'M4.5 10H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-.5', 'M4.5 14H4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2h-.5', 'M6 18h.01', 'M6 6h.01', 'm9.228 10.852-.923-.383', 'm9.228 13.148-.923.383'].map(path),
	gem: ['M10.5 3 8 9l4 13 4-13-2.5-6', 'M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z', 'M2 9h20'].map(path),
	boxes: ['M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z', 'm7 16.5-4.74-2.85', 'm7 16.5 5-3', 'M7 16.5v5.17', 'M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z', 'm17 16.5-5-3', 'm17 16.5 4.74-2.85', 'M17 16.5v5.17', 'M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8Z', 'M12 8 7.26 5.15', 'm12 8 4.74-2.85', 'M12 13.5V8'].map(path),
	component: ['M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z', 'M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z', 'M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z', 'M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z'].map(path),
	shapes: [path('M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z'), el('rect', { x: 3, y: 14, width: 7, height: 7, rx: 1 }), circle(17.5, 17.5, 3.5)]
};

const card = (id: string, icon: keyof typeof ICONS, title: string, text: string, href: string, label: string): Node =>
	el('div', { id, className: 'ttdo-card' }, [
		el('div', { className: 'ttdo-card-head' }, [svg(ICONS[icon], 20, 'ttdo-icon'), el('h3', { className: 'ttdo-heading' }, [title])]),
		el('p', { className: 'ttdo-text' }, [text]),
		el('a', { href, className: 'ttdo-button' }, [label, arrow('ttdo-button-icon')])
	]);

const detail = (text: string): Node => el('p', { className: 'ttdo-row-detail' }, [text]);
const row = (label: string, href: string, about: Node): Node =>
	el('a', { href, className: 'ttdo-row' }, [el('div', { className: 'ttdo-row-text' }, [el('p', { className: 'ttdo-row-label' }, [label]), about]), arrow('ttdo-row-icon')]);

const contentsLink = (id: string, label: string): Node => el('a', { href: `/docs#${id}`, className: 'ttdo-contents-link' }, [label]);

const page = (): Node =>
	el('div', { className: 'ttdo-page' }, [
		el('div', { className: 'ttdo-main' }, [
			el('div', { className: 'ttdo-header' }, [
				el('div', { className: 'ttdo-tags' }, [el('span', { className: 'ttdo-badge' }, ['Docs']), el('p', { className: 'ttdo-path' }, ['/docs'])]),
				el('h2', { className: 'ttdo-title' }, ['Thingtime documentation']),
				el('p', { className: 'ttdo-intro' }, ['A browser documentation surface for product reference pages and design artifacts.'])
			]),
			el('div', { className: 'ttdo-cards' }, [
				card('limitless-mcp-lab', 'sparkles', 'Limitless MCP Lab', 'Explore the live MCP contract through five composable workflows, then interact with the exact shipped review App using synthetic, non-mutating preview data.', '/docs/mcp', 'Open the lab'),
				card('api-reference', 'serverCog', 'API reference', 'Browse every Thingtime API endpoint with request steps, payload examples, response shapes, and curl, wget, Node.js, Python, and Ruby snippets generated from the live docs registry.', '/docs/api', 'Browse API'),
				card('thingtime-schemas', 'gem', 'Thingtime Schemas', 'Everything is a thing: browse the root Thing schema, the crystal sub-schemas applied via the thingtime array, and every collection schema — with fields tables, examples, and versions from the live registry.', '/docs/schemas', 'Browse schemas'),
				card('design-browser', 'boxes', 'Design browser', 'Navigate the design exports, load each standalone HTML bundle, and open multiple previews at once.', '/docs/design', 'Browse mockups'),
				card('design-system', 'component', 'Design system', 'Storybook-style component library: live stories, API reference, usage guidelines, accessibility notes, and theme tokens for Thingtime components — starting with the Thing Context Menu.', '/docs/design-system', 'Browse components'),
				card('data-viewer-concepts', 'shapes', 'Data viewer concepts', 'Live, interactive concepts for making nested data friendly — Focus cards, Finder-style columns, document and form views, an orbiting galaxy — plus the kind-renderer gallery and the JSON-to-page pipeline, each with desktop and phone frames.', '/docs/concepts', 'Browse concepts')
			]),
			el('div', { className: 'ttdo-map' }, [
				el('div', { className: 'ttdo-map-head' }, [el('h3', { className: 'ttdo-heading' }, ['Reference map'])]),
				el('hr', { className: 'ttdo-divider' }),
				row('Limitless MCP Lab', '/docs/mcp', detail('Live contract, five workflows, embedded review UI')),
				row('API reference', '/docs/api', detail('{shell.docs.endpoints} endpoints with JSON -docs routes')),
				row('Login with Thingtime', '/docs/embed', detail('Embed SDK, permission scopes, SSO userinfo')),
				row('Thingtime Schemas', '/docs/schemas', detail('{shell.docs.schemas} schemas across root, crystal, and collection kinds')),
				row('Design mockups', '/docs/design', detail('{shell.docs.mockups} standalone bundles')),
				row('Design system', '/docs/design-system', { ttIf: { arg: 'shell.docs.designSystem', op: 'eq', value: 1, then: detail('{shell.docs.designSystem} component entry'), else: detail('{shell.docs.designSystem} component entries') } }),
				row('Data viewer concepts', '/docs/concepts', detail('{shell.docs.concepts} live concepts + kind renderers'))
			])
		]),
		el('aside', { className: 'ttdo-aside' }, [
			el('p', { className: 'ttdo-aside-label' }, ['On this page']),
			el('div', { className: 'ttdo-contents' }, [
				contentsLink('api-reference', 'API reference'),
				contentsLink('thingtime-schemas', 'Thingtime Schemas'),
				contentsLink('design-browser', 'Design browser'),
				contentsLink('design-system', 'Design system'),
				contentsLink('data-viewer-concepts', 'Data viewer concepts')
			])
		])
	]);

export const thingtimeDocsPageComponent: ShellComponentDef = {
	key: THINGTIME_DOCS_PAGE_KEY,
	name: 'Docs home',
	description: 'The docs home: its header, one card per topic, the Reference map with its live counts, and On this page.',
	args: [],
	render: el('tt-style', { rules: RULES }, [page()])
};
