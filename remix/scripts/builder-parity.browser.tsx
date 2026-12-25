import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DrawnContent } from '../app/components/Actions/drawn';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';
import { RenderThing } from '../app/components/Kinds/kindRegistry';

// Actions run only from content that says what was drawn.
const seen = { documents: {} };

// Synthetic, account-independent page for the React-parity Builder primitives
// (docs/builder-react-parity.md): child templates with props and slots,
// ttExpr/ttLet, tt-effect (key, visible, interval, change, focus, blur, scroll, loop guards), $ui
// dialog/blur/download, remembered page state and tt-style conditions and
// keyframes. Driven by scripts/test-builder-parity-ui.mjs on a 360px phone.

const items = Array.from({ length: 30 }, (_, index) => ({
	id: `van-${index}`,
	make: ['Acme', 'Bolt', 'Crest'][index % 3],
	price: 40_000 - ((index * 7) % 30) * 1_000
}));
(window as any).parityFixture = { runs: 0, total: items.reduce((sum, item) => sum + item.price, 0), api: { v1: { actions: { run: async () => { (window as any).parityFixture.runs++; return { status: 'ok', result: { items } }; } } } } };

const option = (value: string, label = value) => ({ tag: 'option', props: { value }, children: [label] });
const button = (label: string, test: string, inputs: Record<string, unknown>) => ({ tag: 'button', props: { type: 'button', 'data-user-test': test }, ttAction: '$ui', ttActionInputs: inputs, children: [label] });

// ── Controls: search, a remembered sort, shortcuts and a dialog ─────────────
const controls = {
	tag: 'section', props: { className: 'controls' }, children: [
		{ tag: 'input', props: { type: 'search', id: 'search', 'aria-label': 'Search', value: '{query.q}' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'q' } },
		{ tag: 'select', props: { 'aria-label': 'Sort', value: '{query.sort}' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'sort', persist: 'local' }, children: [option('', 'Newest'), option('cheap', 'Cheapest'), option('make', 'Make')] },
		button('NZD', 'currency', { op: 'set', scope: 'page', key: 'currency', value: 'NZD' }),
		button('Filters', 'open', { op: 'dialog', target: 'filters', action: 'open' }),
		{ tag: 'tt-dialog', props: { id: 'filters', trigger: false, title: 'Filters' }, children: [{ tag: 'p', children: ['Dialog body'] }, button('Done', 'close', { op: 'dialog', target: 'filters', action: 'close' })] },
		{ tag: 'tt-effect', props: { on: 'key', keys: ['mod+k', '/'], preventDefault: true, run: { op: 'focus', target: 'search' } } },
		{ tag: 'tt-effect', props: { on: 'key', keys: ['Escape'], run: { op: 'blur' } } }
	]
};

// ── Effects: interval, change and a runaway change effect ───────────────────
const effects = {
	tag: 'section', props: { className: 'effects' }, children: [
		{ tag: 'tt-effect', props: { on: 'interval', intervalMs: 40, times: 3, run: { op: 'increment', key: 'ticks' } } },
		{ tag: 'tt-effect', props: { on: 'change', deps: '{query.sort}', run: { op: 'increment', key: 'sortChanges' } } },
		{ tag: 'tt-effect', props: { on: 'change', deps: '{loop}', immediate: true, run: { op: 'increment', key: 'loop' } } },
		{ tag: 'p', props: { className: 'ticks' }, children: ['ticks:{ticks}'] },
		{ tag: 'p', props: { className: 'sort-changes' }, children: ['changes:{sortChanges}'] },
		{ tag: 'p', props: { className: 'loop' }, children: ['loop:{loop}'] }
	]
};

// ── The list: child templates, expressions, download, styles ────────────────
const card = {
	tag: 'article', props: { className: 'card', 'data-user-id': '{props.id}' }, children: [
		{ tag: 'h3', children: ['{props.title}'] },
		{ tag: 'p', props: { className: 'price' }, children: ['{props.price} {query.currency}'] },
		{ tag: 'p', props: { className: 'leak' }, children: ['[{item.id}]'] },
		{ ttSlot: 'actions', fallback: 'no actions' },
		{ ttSlot: 'default' }
	]
};
const list = {
	tag: 'section', props: { id: 'results' }, ttTemplates: { card }, children: [{
		tag: 'tt-style', props: {
			container: true,
			keyframes: { pop: { from: { opacity: 0.5 }, to: { opacity: 1 } } },
			rules: [
				{ selector: '.card', declarations: { animation: 'pop 1ms', border: '1px solid #ccc', padding: '4px' } },
				{ selector: '.card h3', declarations: { color: 'rgb(255, 0, 0)' }, containerMaxWidth: 600 },
				{ selector: '.card h3', declarations: { color: 'rgb(0, 0, 255)' }, containerMinWidth: 601 },
				{ selector: '.card h3', declarations: { 'text-decoration': 'underline' }, colorScheme: 'dark' },
				{ selector: '.card h3', declarations: { 'font-style': 'italic' }, colorScheme: 'sepia' }
			]
		}, children: [
			{ ttLet: {
				bind: { total: { ttExpr: ['sum', '{result.items}', '$item.price'] }, count: { ttExpr: ['count', '{result.items}'] } },
				node: { tag: 'p', props: { className: 'total' }, children: ['{count} vans, {total}'] }
			} },
			{ ttIf: { expr: ['gt', { ttExpr: ['count', '{result.items}'] }, 10], then: { tag: 'p', props: { className: 'many' }, children: ['Many vans'] } } },
			{ tag: 'button', props: { type: 'button', 'data-user-test': 'reroll' }, ttAction: '$ui', ttActionInputs: { op: 'increment', key: 'rolls' }, children: ['Roll again'] },
			{ tag: 'p', props: { className: 'random' }, children: ['roll{rolls}:', { ttExpr: ['randomInt', 1, 1000000000], onError: 'refused' }] },
			{ tag: 'button', props: { type: 'button', 'data-user-test': 'download' }, ttAction: '$ui', ttActionInputs: {
				op: 'download', filename: 'vans', type: 'text/csv',
				text: { ttExpr: ['join', { ttExpr: ['map', '{result.items}', { ttExpr: ['concat', '$item.id', ',', '$item.price'] }] }, '\n'] }
			}, children: ['Download CSV'] },
			{ tag: 'div', props: { className: 'grid' }, children: [{ ttEach: {
				arg: 'result.items', keyField: 'id', max: 6,
				sort: { valueArg: 'query.sort', options: { cheap: { path: 'price' }, make: { path: 'make' } } },
				node: {
					ttUse: 'card',
					props: { id: '{item.id}', title: '{item.make} {item.id}', price: '{item.price}' },
					slots: { actions: { tag: 'button', props: { type: 'button', className: 'pick' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'picked', value: '{item.id}' }, children: ['Pick'] } },
					children: [{ tag: 'small', props: { className: 'caller' }, children: ['{item.id}'] }, { tag: 'small', props: { className: 'roll' }, children: [{ ttExpr: ['randomInt', 1, 1000000000] }] }]
				}
			} }] },
			{ tag: 'p', props: { className: 'picked' }, children: ['picked:{query.picked}'] }
		]
	}]
};

// ── A visibility effect far below the fold ───────────────────────────────────
const footer = {
	tag: 'section', children: [
		{ tag: 'div', props: { style: { height: 2400 } }, children: ['Spacer'] },
		{ tag: 'tt-effect', props: { on: 'visible', once: true, run: { op: 'set', scope: 'page', key: 'seen', value: 'yes' } }, children: [{ tag: 'p', props: { className: 'sentinel' }, children: ['End'] }] },
		{ tag: 'p', props: { className: 'seen' }, children: ['seen:{query.seen}'] }
	]
};

// ── Focus, blur and scroll effects ──────────────────────────────────────────
const on = (trigger: string, key: string, props: Record<string, unknown> = {}, children: unknown[] = []) => ({ tag: 'tt-effect', props: { on: trigger, run: { op: 'increment', key }, ...props }, children });
const scroller = (id: string, children: unknown[] = []) => ({ tag: 'div', props: { id, style: { height: 100, overflow: 'auto' } }, children: [{ tag: 'div', props: { id: `${id}-start`, style: { height: 500 } }, children: ['Start'] }, { tag: 'div', props: { id: `${id}-end`, style: { height: 500 } }, children: ['End'] }, ...children] });
const watchers = {
	tag: 'section', props: { className: 'watchers' }, children: [
		on('focus', 'entered', {}, [on('blur', 'left', {}, [{ tag: 'input', props: { id: 'first', 'aria-label': 'First' } }, { tag: 'input', props: { id: 'second', 'aria-label': 'Second' } }])]),
		on('scroll', 'anywhere'),
		on('scroll', 'half', { threshold: 0.5 }),
		on('scroll', 'inner', { target: 'self', threshold: 0.8 }, [scroller('box')]),
		// Scrolls its own box to the other end each time it scrolls.
		{ tag: 'tt-effect', props: { on: 'mount', run: { op: 'set', key: 'to', value: 'runaway-end' } } },
		{ tag: 'tt-effect', props: { on: 'scroll', target: 'self', run: [{ op: 'increment', key: 'runaway' }, { op: 'cycle', key: 'to', values: ['runaway-start', 'runaway-end'] }, { op: 'scroll', target: '{to}', behavior: 'auto', block: 'nearest' }] }, children: [scroller('runaway')] },
		...['entered', 'left', 'anywhere', 'half', 'inner', 'runaway'].map((key) => ({ tag: 'p', props: { className: `count-${key}` }, children: [`{${key}}`] }))
	]
};

const blocks = [
	{ id: 'controls', type: 'component', component: 'controls' },
	{ id: 'effects', type: 'component', component: 'effects' },
	{ id: 'list', type: 'component', component: 'list', source: { action: 'list-vans' } },
	{ id: 'footer', type: 'component', component: 'footer' },
	{ id: 'watchers', type: 'component', component: 'watchers' }
] as any;
const componentsByRef = Object.fromEntries(
	Object.entries({ controls, effects, list, footer, watchers }).map(([id, render]) => [id, { id, crystal: { name: id, render } }])
) as any;
// ── The kind registry: a preview, and the quick look of an own Component ─────
const drawn = { thingtime: ['component'], crystal: { name: 'Card', componentKey: 'card', args: [], render: { tag: 'button', props: { type: 'button' }, ttAction: 'save-card', ttActionInputs: { title: 'made up' }, children: ['Save'] } } };
// All three may run: only `controls` decides whether they do.
const kinds = <DrawnContent root="card" documents={seen.documents}>
	<div id="kind-preview"><RenderThing thing={drawn} context={{ size: 'card' }} /></div>
	<div id="kind-data"><RenderThing thing={{ kind: 'ui-component', render: drawn.crystal.render }} context={{ size: 'card' }} /></div>
	<div id="kind-controls"><RenderThing thing={drawn} context={{ size: 'full', controls: true }} /></div>
</DrawnContent>;
const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
	<ChakraProvider>
		<WebpageRuntimeProvider pageId="parity-page" pageKey={null} suiteKey={null} source="user" drawn={seen}>
			<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive /></PageActionSurface>
		</WebpageRuntimeProvider>
		{kinds}
	</ChakraProvider>
) }], { initialEntries: [`/p/parity-page${location.search}`] });
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
