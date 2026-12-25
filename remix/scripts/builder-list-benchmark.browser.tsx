import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';

// Actions run only from content that says what was drawn.
const drawn = { documents: {} };

// Synthetic, account-independent benchmark page for Builder lists: 69 listings
// of about 90 template nodes each, ~1,370 photos, 15 live filters, saved
// filter profiles, a search box, sorting and pagination. Nothing here copies a
// user's saved app; the scale matches a real data-heavy page.
//
//   ?mode=legacy   pagination by duplicating the card in ttMap branches on
//                  {query.pg} (the workaround older templates had to use)
//   ?mode=window   ttEach maxArg/pageArg and an `after` pager (one card template)
//   ?mode=virtual  window mode plus virtualize: true
//   ?mode=select   short rows with Ctrl/Cmd and Shift selection, a sort and a
//                  Select all; &virtualize=1 mounts only the rows near the screen,
//                  &tick=item keeps the tick in the row's own state instead
const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'legacy';
// ?test=1 adds the controls scripts/test-builder-lists-ui.mjs drives: an in-page
// #id link, $ui scroll and focus, data-tt-reveal and per-item state.
const testing = params.has('test');
const COUNT = Number(params.get('cards')) || 69;
const PAGE = 12;

const pick = <T,>(list: T[], index: number, step = 1): T => list[(index * step) % list.length];
const makes = ['Acme', 'Bolt', 'Crest', 'Drift', 'Ember'];
const bodies = ['van', 'cab', 'bus', 'ute'];
const colours = ['white', 'silver', 'black', 'blue', 'red', 'grey'];
const places = ['north', 'south', 'east', 'west', 'central', 'coast'];
let photoTotal = 0;
const items = Array.from({ length: COUNT }, (_, index) => {
	const photos = 12 + ((index * 7) % 17);
	photoTotal += photos;
	return {
		id: `listing-${index}`, title: `Listing ${index}`, make: pick(makes, index), body: pick(bodies, index, 3), col: pick(colours, index, 5),
		fuel: pick(['diesel', 'petrol', 'electric'], index, 2), gear: pick(['auto', 'manual'], index), seats: pick([2, 3, 5, 7, 8], index, 3),
		year: 2012 + ((index * 5) % 11), km: 20_000 + ((index * 9_301) % 240_000), price: 9_000 + ((index * 3_701) % 52_000),
		loc: pick(places, index, 4), doors: pick([3, 4, 5], index, 2), roof: pick(['low', 'high'], index, 3), len: pick(['short', 'mid', 'long'], index, 5),
		tow: index % 3 === 0, cond: pick(['good', 'fair', 'tidy'], index, 2), notes: `Synthetic listing ${index} for list benchmarks.`,
		photos: Array.from({ length: photos }, (_, photo) => ({ id: `p-${index}-${photo}`, card: `listing-${index}`, src: `/photo/${index}/${photo}.svg` }))
	};
});
(window as any).listBenchmark = { runs: 0, photos: photoTotal, mode, api: { v1: { actions: { run: async () => { (window as any).listBenchmark.runs++; return { status: 'ok', result: { items } }; } } } } };

// ── Filters component: 15 page-state selects, search, sort, saved profiles ──
const option = (value: string | number, label?: string) => ({ tag: 'option', props: { value: String(value) }, children: [label ?? String(value)] });
const pageSet = (key: string) => ({ ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key } });
const filterDefs: [string, string, (string | number)[]][] = [
	['make', 'Make', makes], ['body', 'Body', bodies], ['col', 'Colour', colours], ['fuel', 'Fuel', ['diesel', 'petrol', 'electric']], ['gear', 'Gearbox', ['auto', 'manual']],
	['seats', 'Seats', [2, 3, 5, 7, 8]], ['yr', 'From year', [2014, 2016, 2018, 2020]], ['km', 'Max km', [50_000, 100_000, 150_000, 200_000]], ['price', 'Max price', [20_000, 30_000, 40_000, 50_000]],
	['loc', 'Location', places], ['doors', 'Doors', [3, 4, 5]], ['roof', 'Roof', ['low', 'high']], ['len', 'Length', ['short', 'mid', 'long']], ['tow', 'Tow bar', ['true']], ['cond', 'Condition', ['good', 'fair', 'tidy']]
];
const filterKeys = [...filterDefs.map(([key]) => key), 'q', 'sort', 'pg', 'limit'];
const profiles = [
	// 19, 12 and 24 matching listings.
	{ name: 'Family', values: { fuel: 'diesel', price: '50000', pg: '', limit: '' } },
	{ name: 'Work', values: { roof: 'high', len: 'long', pg: '', limit: '' } },
	{ name: 'Cheap', values: { price: '30000', km: '200000', sort: 'cheap', pg: '', limit: '' } }
];
const filters = {
	tag: 'fieldset', props: { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 } }, children: [
		...filterDefs.map(([key, label, values]) => ({
			tag: 'label', children: [label, { tag: 'select', props: { 'aria-label': label, value: `{query.${key}}` }, ...pageSet(key), children: [option('', 'Any'), ...values.map((value) => option(value))] }]
		})),
		{ tag: 'label', children: ['Sort', { tag: 'select', props: { 'aria-label': 'Sort', value: '{query.sort}' }, ...pageSet('sort'), children: [option('', 'Newest'), option('cheap', 'Cheapest'), option('km', 'Lowest km')] }] },
		{ tag: 'input', props: { type: 'search', id: 'search-box', 'aria-label': 'Search', value: '{query.q}', placeholder: 'Search' }, ...pageSet('q') },
		...profiles.map((profile) => ({ tag: 'button', props: { type: 'button', 'data-user-profile': profile.name }, ttAction: '$ui', ttActionInputs: { op: 'patch', scope: 'page', values: profile.values }, children: [`Profile: ${profile.name}`] })),
		{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'reset', scope: 'page', keys: filterKeys }, children: ['Clear'] },
		...(testing
			? [
					{ tag: 'a', props: { href: '#listings', 'data-user-test': 'jump' }, children: ['Jump to listings'] },
					{ tag: 'button', props: { type: 'button', 'data-user-test': 'reveal' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'focus', value: 'listing-11' }, children: ['Reveal listing 11'] },
					{ tag: 'button', props: { type: 'button', 'data-user-test': 'focus' }, ttAction: '$ui', ttActionInputs: { op: 'focus', target: 'search-box' }, children: ['Focus search'] }
			  ]
			: []),
		// Legacy pager (page windows are chosen inside every card in legacy mode).
		...(mode === 'legacy'
			? [
					{ tag: 'button', props: { type: 'button', 'data-user-pager': 'next' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'pg', value: '2' }, children: ['Next page'] },
					{ tag: 'button', props: { type: 'button', 'data-user-pager': 'all' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'pg', value: 'all' }, children: ['Show all'] }
			  ]
			: [])
	]
};

// ── The list component ───────────────────────────────────────────────────────
const eq = (path: string, key: string) => ({ path, valueArg: `query.${key}` });
const where = [
	eq('make', 'make'), eq('body', 'body'), eq('col', 'col'), eq('fuel', 'fuel'), eq('gear', 'gear'), eq('seats', 'seats'),
	{ path: 'year', op: 'gte', valueArg: 'query.yr' }, { path: 'km', op: 'lte', valueArg: 'query.km' }, { path: 'price', op: 'lte', valueArg: 'query.price' },
	eq('loc', 'loc'), eq('doors', 'doors'), eq('roof', 'roof'), eq('len', 'len'), eq('tow', 'tow'), eq('cond', 'cond')
];
const search = { valueArg: 'query.q', paths: ['title', 'make', 'notes'] };
const sort = { valueArg: 'query.sort', options: { cheap: { path: 'price' }, km: { path: 'km' } } };
const spec = (label: string, path: string) => [{ tag: 'dt', children: [label] }, { tag: 'dd', children: [`{item.${path}}`] }];
const card = {
	tag: 'article', props: {
		className: 'card', style: { border: '1px solid #ddd', borderRadius: 12, padding: 10, display: 'grid', gap: 6 },
		...(testing ? { 'data-tt-reveal': { ttIf: { arg: 'item.id', op: 'eq', valueArg: 'query.focus', then: true, else: false } }, 'data-user-id': '{item.id}' } : {})
	}, children: [
		...(testing || mode === 'props'
			? [
					{ tag: 'button', props: { type: 'button', className: 'more-toggle' }, ttAction: '$ui', ttActionInputs: { op: 'toggle', key: 'open', item: '{itemKey}' }, children: ['Details'] },
					{ ttIf: { arg: 'itemState.open', then: { tag: 'p', props: { className: 'more' }, children: ['More about {item.title}'] } } }
			  ]
			: []),
		{ tag: 'h2', props: { style: { fontSize: 18, margin: 0 } }, children: ['{item.title}'] },
		{ tag: 'p', props: { className: 'price' }, children: [{ ttFormat: { arg: 'item.price', kind: 'number' } }] },
		{ tag: 'div', props: { className: 'badges', style: { display: 'flex', gap: 4, flexWrap: 'wrap' } }, children: [
			{ ttIf: { arg: 'item.tow', then: { tag: 'span', children: ['Tow bar'] } } },
			{ ttIf: { arg: 'item.cond', op: 'eq', value: 'good', then: { tag: 'span', children: ['Good condition'] } } },
			{ tag: 'span', children: ['{item.year}'] }, { tag: 'span', children: [{ ttFormat: { arg: 'item.km', kind: 'number' } }, ' km'] }
		] },
		{ tag: 'tt-carousel', props: { name: 'photos-{item.id}', label: '{item.title} photos', preload: 1 }, children: [
			{ ttEach: { arg: 'item.photos', node: { tag: 'img', props: { src: '{item.src}', alt: '', style: { width: '100%', height: 200, objectFit: 'cover' } } } } }
		] },
		// Every photo as a thumbnail, like a photo strip: ~1,370 images in all.
		{ tag: 'div', props: { className: 'thumbs', style: { display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 2 } }, children: [
			{ ttEach: { arg: 'item.photos', node: { tag: 'button', props: { type: 'button', 'aria-label': 'Photo {n}' }, ttAction: '$ui', ttActionInputs: { op: 'slide', carousel: 'photos-{item.card}', to: '{index}' },
				children: [{ tag: 'img', props: { src: '{item.src}?thumb', alt: '', style: { width: '100%', height: 30, objectFit: 'cover' } } }] } } }
		] },
		{ tag: 'dl', props: { style: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 2, margin: 0 } }, children: [
			...spec('Make', 'make'), ...spec('Body', 'body'), ...spec('Colour', 'col'), ...spec('Fuel', 'fuel'), ...spec('Gearbox', 'gear'), ...spec('Seats', 'seats'),
			...spec('Doors', 'doors'), ...spec('Roof', 'roof'), ...spec('Length', 'len'), ...spec('Location', 'loc'), ...spec('Condition', 'cond'), ...spec('Year', 'year')
		] },
		{ tag: 'details', children: [{ tag: 'summary', children: ['Notes'] }, { tag: 'p', children: ['{item.notes}'] }] },
		{ tag: 'a', props: { href: '?id={item.id}' }, children: ['Open {item.title}'] }
	]
};
// The workaround: one copy of the card per page window, chosen by {query.pg}.
const windowed = (from: number, to: number) => ({ ttIf: { arg: 'n', op: 'gt', value: from, then: { ttIf: { arg: 'n', op: 'lte', value: to, then: card } } } });
const legacyRow = { ttMap: { arg: 'query.pg', values: Object.fromEntries<unknown>([...[1, 2, 3, 4, 5, 6].map((page): [string, unknown] => [String(page), windowed((page - 1) * PAGE, page * PAGE)]), ['all', card]]), default: windowed(0, PAGE) } };
const pagerButton = (label: string, inputs: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ tag: 'button', props: { type: 'button', ...extra }, ttAction: '$ui', ttActionInputs: inputs, children: [label] });
const pager = {
	tag: 'nav', props: { className: 'pager', style: { gridColumn: '1 / -1', display: 'flex', gap: 6, alignItems: 'center' } }, children: [
		pagerButton('Previous page', { op: 'set', scope: 'page', key: 'pg', value: '{list.previousPage}' }, { disabled: { ttIf: { arg: 'list.hasPrevious', then: false, else: true } } }),
		{ tag: 'span', props: { role: 'status' }, children: ['Page {list.page} of {list.totalPages} · {list.from}–{list.to} of {list.total}'] },
		pagerButton('Next page', { op: 'set', scope: 'page', key: 'pg', value: '{list.nextPage}' }, { 'data-user-pager': 'next' }),
		pagerButton('Show all {list.total}', { op: 'batch', steps: [{ op: 'patch', scope: 'page', values: { limit: 'all', pg: '' } }, { op: 'scroll', target: 'listings' }] }, { 'data-user-pager': 'all' }),
		pagerButton('Back to top', { op: 'scroll', target: 'top', behavior: 'auto' }, { 'data-user-pager': 'top' })
	]
};
// `props` mode draws the windowed list inside a child template that gets the
// items through ttUse props, as a board Component passes its rows.
const each =
	mode === 'legacy'
		? { ttEach: { arg: 'result.items', where, search, sort, empty: { tag: 'p', children: ['No listings'] }, node: legacyRow } }
		: { ttEach: { arg: mode === 'props' ? 'props.items' : 'result.items', where, search, sort, max: PAGE, maxArg: 'query.limit', pageArg: 'query.pg', after: pager, ...(mode === 'virtual' ? { virtualize: { estimate: 620 } } : {}), empty: { tag: 'p', children: ['No listings'] }, node: card } };
const list = {
	tag: 'section', props: { id: 'listings' }, children: [
		{ tag: 'p', props: { role: 'status', className: 'count' }, children: [{ ttCount: { arg: 'result.items', where, search } }, ' listings'] },
		...(mode === 'props'
			? [{ ttUse: 'grid', props: { items: { ttArg: 'result.items' } } }]
			: [{ tag: 'div', props: { className: 'grid', style: { display: 'grid', gap: 12 } }, children: [each] }])
	],
	...(mode === 'props' ? { ttTemplates: { grid: { tag: 'div', props: { className: 'grid', style: { display: 'grid', gap: 12 } }, children: [each] } } } : {})
};

// ── The selection list: every row reads the page selection for its own tick ──
const memberInputs = { op: 'toggle-member', scope: 'page', key: 'picked', context: 'list', value: '{item.id}' };
const itemTick = params.get('tick') === 'item';
const picked = (then: unknown, otherwise: unknown) => ({ ttIf: itemTick ? { arg: 'itemState.on', then, else: otherwise } : { arg: 'page.selection.picked.items', op: 'includes', valueArg: 'item.id', then, else: otherwise } });
const uiButton = (label: string, inputs: Record<string, unknown>) => ({ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: inputs, children: [label] });
const allIds = { ttExpr: ['map', '{result.items}', '$item.id'] };
const selectionList = { tag: 'section', children: [
	{ tag: 'p', props: { role: 'status', className: 'count' }, children: [{ ttIf: { arg: 'page.selection.picked.count', op: 'gt', value: 0, then: '{page.selection.picked.count} selected', else: 'None selected' } }] },
	{ tag: 'p', props: { className: 'opened' }, children: ['Opened: {query.open}'] },
	uiButton('Select all', { op: 'set-members', scope: 'page', key: 'picked', context: 'list', values: allIds }),
	uiButton('Remove all', { op: 'set-members', scope: 'page', key: 'picked', context: 'list', values: allIds, mode: 'remove' }),
	uiButton('Cheapest first', { op: 'set', scope: 'page', key: 'sort', value: 'cheap' }),
	{ tag: 'ul', props: { style: { listStyle: 'none', margin: 0, padding: 0 } }, children: [{ ttEach: { arg: 'result.items', sort, ...(params.has('virtualize') ? { virtualize: { estimate: 48, overscan: 200 } } : {}), node: { tag: 'li', props: {
		className: 'row', 'data-user-id': '{item.id}', style: { display: 'flex', height: 48 },
		// Rolls again whenever the row is drawn, so a test can count the draws.
		'data-user-draw': { ttExpr: ['random'] }
	}, children: [
		{ tag: 'button', props: { type: 'button', className: 'tick', 'aria-label': 'Select {item.title}', 'aria-pressed': picked('true', 'false'), 'data-tt-modifier-action-inputs': { ...memberInputs, range: true } }, ttAction: '$ui', ttActionInputs: itemTick ? { op: 'toggle', key: 'on', item: '{itemKey}' } : memberInputs, children: [picked('Selected', 'Select')] },
		{ tag: 'button', props: { type: 'button', className: 'open', 'data-tt-modifier-action-inputs': { ...memberInputs, range: true } }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'open', value: '{item.id}' }, children: ['{item.title}'] },
		{ tag: 'span', children: [{ ttFormat: { arg: 'item.price', kind: 'number' } }] }
	] } } }] }
] };

const blocks = [...(mode === 'select' ? [] : [{ id: 'filters', type: 'component', component: 'filters' }]), { id: 'list', type: 'component', component: 'list', source: { action: 'list-listings' } }] as any;
const componentsByRef = { filters: { id: 'filters', crystal: { name: 'Filters', render: filters } }, list: { id: 'list', crystal: { name: 'Listings', render: mode === 'select' ? selectionList : list } } } as any;
const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
	<ChakraProvider>
		<WebpageRuntimeProvider pageId="page" pageKey={null} suiteKey={null} source="user" drawn={drawn}>
			<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive /></PageActionSurface>
		</WebpageRuntimeProvider>
	</ChakraProvider>
) }], { initialEntries: ['/p/page'] });
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
