import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { templateToBlocks } from '../app/components/Builder/templateBlocks';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { useWebpageRuntime, WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';
import { resolveTemplate } from '../app/components/ComponentsLibrary/componentTemplate';

// Actions run only from content that says what was drawn.
const drawn = { documents: {} };

// Synthetic map page for how often the markers of a tt-mapbox draw. Driven by
// scripts/test-map-marker-redraws-ui.mjs, which counts, per marker, the
// `tt-rich-text` probe and the evaluations of its `ttExpr` nodes.
//   ?count=50    how many points
//   &camera=1    the marker reads {map.zoom}
//   &expanded=1  the map as Builder blocks instead of one Component
//   &mixed=1     markers that read their point, page state, item state, a child
//                template and an expression, over points an Action answers with
//   &whole=1     and that read page state whole, so no key can be singled out
const params = new URLSearchParams(location.search);
const count = Number(params.get('count') || 50);
const visits = Array.from({ length: 40 }, (_, index) => ({ minutes: (index * 7) % 60 }));
const points = Array.from({ length: count }, (_, index) => ({
	id: `s${index}`, title: `Stop ${index}`, coordinates: [144.9 + (index % 25) / 100, -37.8 - Math.floor(index / 25) / 100], visits
}));

const button = (className: string, inputs: Record<string, unknown>) => ({ tag: 'button', props: { type: 'button', className }, ttAction: '$ui', ttActionInputs: inputs, children: [className] });
const marker = [
	{ tag: 'tt-rich-text', props: { name: '{point.id}' } },
	{ tag: 'strong', children: ['{item.title}'] },
	{ tag: 'p', children: [{ ttExpr: ['concat', { ttExpr: ['sum', { ttExpr: ['map', '{item.visits}', '$item.minutes'] }] }, ' minutes'] }] },
	{ ttIf: { arg: 'point.id', op: 'eq', value: 's7', then: { tag: 'em', props: { className: 'only' }, children: ['Only {query.only}'] } } },
	{ tag: 'div', children: [{ ttIf: { expr: ['eq', '{query.stop}', '{point.id}'], then: { tag: 'em', props: { className: 'chosen' }, children: ['Chosen'] } } }] },
	...(params.has('camera') ? [{ tag: 'small', props: { className: 'zoom' }, children: ['{map.zoom}'] }] : [])
];
// What the last draw of a mixed marker must equal is worked out apart from the
// page, with nothing remembered (fixture.fresh).
const mixedMarker = { tag: 'div', props: { className: 'mixed' }, children: [
	'{item.title}|{item.note}|',
	{ ttIf: { expr: ['eq', '{query.stop}', '{point.id}'], then: 'chosen {query.only}', else: 'idle' } }, '|',
	{ ttExpr: ['concat', { ttExpr: ['sum', { ttExpr: ['map', '{item.visits}', '$item.minutes'] }] }, ' minutes'] }, '|',
	{ ttLet: { bind: { more: { ttExpr: ['add', '{item.rank}', 0.5] } }, node: '{more}' } }, '|',
	{ ttEach: { arg: 'item.tags', node: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'toggle', key: 'open', item: '{itemKey}' }, children: ['{item.name}', { ttIf: { arg: 'itemState.open', then: '+', else: '-' } }] } } }, '|',
	...(params.has('camera') ? ['{map.zoom}|'] : []),
	...(params.has('whole') ? [{ ttExpr: ['length', { ttExpr: ['keys', '{query}'] }] }, '|'] : [])
] };
const render = params.has('mixed') ? { tag: 'section', children: [
	{ tag: 'tt-mapbox', props: { title: 'Stops', height: 300, vaultId: 'synthetic-vault', points: { ttArg: 'result.stops' } }, children: [mixedMarker] }
] } : { tag: 'section', children: [
	{ tag: 'p', props: { className: 'shown' }, children: ['{draft}|{query.stop}|{query.only}'] },
	{ tag: 'input', props: { className: 'draft', name: 'draft', value: '{draft}', 'aria-label': 'Draft' }, ttAction: '$ui', ttActionInputs: { op: 'set', key: 'draft' } },
	{ tag: 'tt-mapbox', props: { title: 'Stops', height: 300, vaultId: 'synthetic-vault', points: params.has('expanded') ? points : { ttArg: 'stops' } }, children: marker }
] };
const controls = { tag: 'nav', children: [
	button('other', { op: 'increment', scope: 'page', key: 'other' }), button('only', { op: 'increment', scope: 'page', key: 'only' }),
	button('stop', { op: 'cycle', scope: 'page', key: 'stop', values: ['s3', 's4'] })
] };
let ids = 0;
const blocks = [
	{ id: 'controls-block', type: 'component', component: 'controls' },
	...(params.has('mixed') ? (params.has('expanded')
		? [{ id: 'map-block', type: 'container', direction: 'column', source: { action: 'stops', passive: true }, children: templateToBlocks(render, (kind) => `${kind}-${++ids}`) }]
		: [{ id: 'map-block', type: 'component', component: 'map', source: { action: 'stops' } }]) : params.has('expanded') ? templateToBlocks(render, (kind) => `${kind}-${++ids}`) : [{ id: 'map-block', type: 'component', component: 'map', args: { stops: points } }])
];
const crystal = (render: unknown, args: unknown[] = []) => ({ crystal: { render, args } });
const componentsByRef = { controls: { id: 'controls', ...crystal(controls) }, map: { id: 'map', ...crystal(render, [{ name: 'stops' }]) } };

// The map SDK: only what a marker needs. zoomTo is one camera frame.
const cameras: { zoom: number; listeners: (() => void)[] }[] = [];
class FakeMap {
	container: HTMLElement; zoom: number; listeners: (() => void)[] = [];
	constructor(options: { container: HTMLElement; zoom: number }) { this.container = options.container; this.zoom = options.zoom; cameras.push(this); }
	getZoom() { return this.zoom; }
	on(event: string, run: () => void) { if (event === 'load') queueMicrotask(run); if (event === 'zoom') this.listeners.push(run); }
	off() {} addControl() {} fitBounds() {} jumpTo() {} resize() {} getSource() {} remove() {}
}
class FakeMarker {
	element: HTMLElement;
	constructor({ element }: { element: HTMLElement }) { this.element = element; }
	setLngLat() { return this; }
	addTo(map: FakeMap) { map.container.append(this.element); return this; }
	getElement() { return this.element; }
	remove() { this.element.remove(); }
}
const fixture = {
	gl: { Map: FakeMap, Marker: FakeMarker, NavigationControl: class {}, LngLatBounds: class { extend() {} isEmpty() { return false; } } },
	stops: [] as any[], runtime: null as any,
	api: { v1: { actions: { run: async () => ({ status: 'ok', result: { stops: structuredClone(fixture.stops) } }) } } },
	/** The text one marker must show, from a template and values never seen before. */
	fresh(id: string, scope: Record<string, unknown>) {
		const item = fixture.stops.find((stop) => stop.id === id);
		const text = (node: any): string => (Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.children) : String(node ?? ''));
		return text(resolveTemplate(structuredClone(mixedMarker), structuredClone({ ...scope, item, point: { id } })));
	},
	draws: {} as Record<string, number>, evaluations: 0, reactMs: 0, lastAt: 0,
	draw(id: string) { fixture.draws[id] = (fixture.draws[id] || 0) + 1; },
	zoomTo(zoom: number) { const camera = cameras[cameras.length - 1]; camera.zoom = zoom; for (const run of camera.listeners) run(); },
	reset() { fixture.draws = {}; fixture.evaluations = 0; fixture.reactMs = 0; }
};
(window as any).markerFixture = fixture;
window.fetch = (async () => new Response(JSON.stringify({ ok: true, publicToken: 'pk.fixture' }))) as typeof fetch;

const Runtime = () => { fixture.runtime = useWebpageRuntime(); return null; };
const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
	<ChakraProvider>
		<React.Profiler id="page" onRender={(_id, _phase, ms) => { fixture.reactMs += ms; fixture.lastAt = performance.now(); }}>
			<WebpageRuntimeProvider pageId="page" pageKey={null} suiteKey={null} source="user" drawn={drawn}>
				<PageActionSurface actionEnabled><Runtime /><WebpageBlocksRenderer blocks={blocks as any} componentsByRef={componentsByRef as any} interactive /></PageActionSurface>
			</WebpageRuntimeProvider>
		</React.Profiler>
	</ChakraProvider>
) }], { initialEntries: ['/p/page'] });
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
