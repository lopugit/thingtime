import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ChakraProvider } from '@chakra-ui/react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';
import type { WebpageBlock } from '../app/components/Builder/webpageBlocks';

// One synthetic map with a flat projection in place of the SDK. ?overlap=group
// turns the option on, ?slot draws numbers in the fixed marker, ?count=<n>
// spreads n markers, ?pins has no authored marker, ?dark sets a dark theme,
// ?at=left puts the tight group by the right edge, ?at=near where
// only a narrow fixed marker leaves room on its right. ?wide makes the fixed marker
// as wide as its count says, ?zoom=<z> starts there, ?four has two pairs and
// ?other adds a child with a part no map reads. ?plan is a full map: 51 numbered
// stops, one selected, among 100 small addresses; ?pad keeps its edges clear.
// ?spot puts the tight group on one point, ?max=<z> is the closest zoom and
// ?named is a map of made-up stops with a name under each pin, out of order; ?labels
// and ?order set markerOverlapLabels and markerOverlapOrderPath;
// ?focus centres on Place 1, ?percent keeps the sides of a sheet clear in percent;
// ?scale sets markerScale and puts Place 4 beside Place 1, inside its box;
// ?plain draws markers without a button, with a title and a :hover rule;
// ?sheet fits the points above a sheet over 65% of the map, setOverlay sets overlayPadding;
// ?controls draws zoom buttons and an attribution as the SDK does.
// ?named=<n> is n named stops over the whole map, some so close that they form
// sets; ?setname gives the fixed marker a name of its own, ?setname=tall one that
// scrolls; ?joined joins some stops into one marker with markerGroupPath; ?box
// makes every name a box of three lines, 180 by 56 pixels; ?compact gives that
// box a compact form of 96 by 24 pixels through the page's own tt-style rules
// (?compact=slow with a transition between the two; ?compact=hover draws a
// compact name in full under the pointer, with the focus and when selected),
// and the marker's button then takes its name from what it holds.
const search = new URLSearchParams(window.location.search);
const DEGREE = 1024; // pixels per degree at zoom 10
type Listener = () => void;

class FlatMap {
	center: [number, number]; zoom: number; listeners = new Map<string, Set<Listener>>(); fits: unknown[] = [];
	canvas = document.createElement('div');
	constructor({ container, center, zoom }: { container: HTMLElement; center: [number, number]; zoom: number }) {
		Object.assign(this, { container, center, zoom });
		this.canvas.className = 'mapboxgl-canvas-container';
		container.append(this.canvas);
		// As the SDK does, so that projecting never makes the browser lay out.
		this.size = { width: container.clientWidth, height: container.clientHeight };
		fixture.map = this;
		if (search.has('controls')) {
			const corner = (name: string, content: string) => `<div class="mapboxgl-ctrl-${name}"><div class="mapboxgl-ctrl">${content}</div></div>`;
			const controls = document.createElement('div');
			controls.className = 'mapboxgl-control-container';
			controls.innerHTML = corner('top-right', '<button aria-label="Zoom in">+</button><button aria-label="Zoom out">\u2212</button>') + corner('bottom-right', 'Map stand-in');
			container.append(controls);
		}
		// As the SDK does: a wheel that reaches the map zooms it.
		this.canvas.addEventListener('wheel', ({ deltaY }) => this.step({ zoom: this.zoom - Math.sign(deltaY) / 4 }, true));
		this.canvas.addEventListener('click', (originalEvent) => (this.listeners.get('click') ?? new Set()).forEach((run: any) => run({ originalEvent })));
	}
	container!: HTMLElement; size: { width: number; height: number };
	addControl() {}
	on(event: string, run: Listener) { if (event === 'load') return queueMicrotask(run); this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(run)); }
	off(event: string, run: Listener) { this.listeners.get(event)?.delete(run); }
	fire(event: string) { this.listeners.get(event)?.forEach((run) => run()); }
	getContainer() { return this.container; }
	getCanvasContainer() { return this.canvas; }
	getZoom() { return this.zoom; }
	getMaxZoom() { return Number(search.get('max') || 22); }
	getBearing() { return 0; }
	getPitch() { return 0; }
	get scale() { return DEGREE * 2 ** (this.zoom - 10); }
	project([lng, lat]: [number, number]) { return { x: (lng - this.center[0]) * this.scale + this.size.width / 2, y: (this.center[1] - lat) * this.scale + this.size.height / 2 }; }
	unproject([x, y]: [number, number]): [number, number] { return [this.center[0] + (x - this.size.width / 2) / this.scale, this.center[1] - (y - this.size.height / 2) / this.scale]; }
	/** One camera step: the events of a zoom or a pan. */
	step({ zoom = this.zoom, center = this.center }: { zoom?: number; center?: [number, number] }, last = false) {
		const zoomed = zoom !== this.zoom;
		Object.assign(this, { zoom, center });
		if (zoomed) this.fire('zoom');
		this.fire('move');
		if (last) this.fire('moveend');
	}
	/** What a zoom gesture does before its first step; step(view, true) ends it. */
	startZoom() { this.fire('zoomstart'); }
	jumpTo(view: { zoom?: number; center?: [number, number] }) { this.step(view, true); }
	cameraForBounds(bounds: Bounds, options: { maxZoom: number }): { zoom: number; center: [number, number] } {
		const xs = bounds.at.map(([lng]) => lng), ys = bounds.at.map(([, lat]) => lat);
		const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
		return { zoom: Math.min(options.maxZoom, this.getMaxZoom(), 10 + Math.log2((this.size.width * 0.6) / span / DEGREE)), center: [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2] };
	}
	/** Without a duration only: the point lands beside the middle by the offset. */
	easeTo({ center: [lng, lat], zoom, offset: [x, y] }: { center: [number, number]; zoom: number; offset: [number, number] }) { const scale = DEGREE * 2 ** (zoom - 10); this.step({ zoom, center: [lng - x / scale, lat + y / scale] }, true); }
	fitBounds(bounds: Bounds, options: { maxZoom: number }) { this.fits.push(options); this.step(this.cameraForBounds(bounds, options), true); }
	getSource() {}
	resize() {}
	remove() { this.canvas.remove(); }
}
class Bounds { at: [number, number][] = []; extend(at: [number, number]) { this.at.push(at); return this; } isEmpty() { return !this.at.length; } }
/** Positions its element as the SDK does: absolute, with an inline translate, and
 * with the pointer-events: auto that Mapbox GL 3.30 writes when none is set. */
class FlatMarker {
	element: HTMLElement; at!: [number, number]; map?: FlatMap;
	constructor({ element }: { element: HTMLElement }) { this.element = element; element.classList.add('mapboxgl-marker'); element.setAttribute('role', 'img'); element.setAttribute('aria-label', 'Map marker'); }
	update = () => {
		if (!this.map) return;
		const { x, y } = this.map.project(this.at);
		this.element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
		if (!this.element.style.pointerEvents) this.element.style.pointerEvents = 'auto';
	};
	setLngLat(at: [number, number]) { this.at = at; this.update(); return this; }
	getLngLat() { return this.at; }
	addTo(map: FlatMap) { this.map = map; map.canvas.append(this.element); map.on('move', this.update); map.on('moveend', this.update); this.update(); return this; }
	getElement() { return this.element; }
	remove() { this.map?.off('move', this.update); this.map?.off('moveend', this.update); this.map = undefined; this.element.remove(); }
}

// Counts what layout costs: every animation frame's callbacks, timed.
const frames: number[] = [];
const nextFrame = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (run) => nextFrame((time) => { const start = performance.now(); run(time); frames.push(performance.now() - start); });
const fixture: { map?: FlatMap; gl: unknown; frames: number[]; commits: number; setPoints?: (points: unknown[]) => void; setOverlay?: (overlay: unknown) => void; points: any[]; markers?: number; mapClicks: number } =
	{ gl: { Map: FlatMap, Marker: FlatMarker, LngLatBounds: Bounds, NavigationControl: class {} }, frames, commits: 0, points: [], mapClicks: 0 };
(window as any).overlapFixture = fixture;

const colors = ['#2f6f5e', '#b4552d', '#3b5b92', '#7a4a78'];
const place = (id: number, x: number, y: number, more = {}) => ({ id: `p${id}`, label: `Place ${id}`, markerLabel: String(id), color: colors[id % 4], coordinates: [145 + x / DEGREE, -37 - y / DEGREE], ...more });
const count = Number(search.get('count') || 0);
let state = 9;
const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
const edge = { left: window.innerWidth / 2 - 40, near: window.innerWidth / 2 - 160 }[search.get('at') ?? ''] ?? 0;
const tight = Number(search.get('tight') || 4);
// Spread over the whole map with a little disorder, so only some of them meet.
const spread = (total: number, columns: number, first: number, more = {}) => Array.from({ length: total }, (_, index) => {
	const rows = Math.ceil(total / columns), width = window.innerWidth - 40, height = Math.min(640, window.innerHeight) - 40;
	return place(first + index, ((index % columns) + 0.2 + random() * 0.6) / columns * width - width / 2, (Math.floor(index / columns) + 0.2 + random() * 0.6) / rows * height - height / 2, more);
});
const across = window.innerWidth < 600 ? [6, 9] : [11, 16];
// Six stops share a corner and some neighbours stand so close that their names meet.
const names = ['Harbour', 'Old Mill', 'Station Square', 'Rose Garden', 'North Gate', 'Bakery Lane', 'Museum', 'Ferry Steps', 'Upper Meadow', 'Market Hall', 'Chapel Hill', 'Lighthouse', 'Willow Bend', 'Clock Tower', 'Quarry Road', 'Fountain Court', 'East Pier', 'Orchard Way', 'Stone Bridge', 'Library'];
const narrow = window.innerWidth < 600;
const named = () => { let last = [0, 0]; return names.map((name, index) => {
	const at = index + 1, corner = [3, 6, 9, 10, 12, 17].indexOf(at), column = index % (narrow ? 4 : 5), row = Math.floor(index / (narrow ? 4 : 5));
	const [x, y] = corner >= 0 ? [(narrow ? -70 : -60) + (corner % 3) * 9, 20 + Math.floor(corner / 3) * 9] : index % 4 === 3 ? [last[0] + 46, last[1] + 12] : narrow ? [-140 + column * 84 + random() * 22, -260 + row * 116 + random() * 40] : [-440 + column * 200 + (row % 2) * 90 + random() * 60, -230 + row * 124 + random() * 60];
	last = [x, y];
	return place(at, x, y, { label: name, selected: at === 14 });
}).filter(({ markerLabel }) => !narrow || markerLabel !== '11').sort((a, b) => (Number(a.markerLabel) * 7) % 23 - (Number(b.markerLabel) * 7) % 23); };
// As many as asked for: every tenth stands beside the one before it, and some share a site.
const many = (total: number) => {
	const width = window.innerWidth - 40, height = Math.min(640, window.innerHeight) - 40, columns = Math.max(3, Math.round(Math.sqrt(total * width / height))), rows = Math.ceil(total / columns);
	let last = [0, 0];
	return Array.from({ length: total }, (_, index) => {
		last = index % 10 === 3 || index % 20 === 4 ? [last[0] + 9, last[1] + 6] : [((index % columns) + 0.2 + random() * 0.6) / columns * width - width / 2, (Math.floor(index / columns) + 0.2 + random() * 0.6) / rows * height - height / 2];
		return place(index + 1, last[0], last[1], { label: `${names[index % 20]}${index < 20 ? '' : ` ${Math.floor(index / 20) + 1}`}`, selected: index === 13, site: index % 15 === 7 || index % 15 === 8 ? `site ${Math.floor(index / 15)}` : '' });
	});
};
fixture.points = Number(search.get('named')) ? many(Number(search.get('named'))) : search.has('named') ? named() : search.has('plan') ? [...spread(51, across[0], 1).map((point, index) => ({ ...point, selected: index === 20 })), ...spread(100, across[1], 101, { markerLabel: '\u00b7', color: '#7d8597' }).map((point, index) => ({ ...point, label: `Address ${index + 1}` }))] : search.has('four') ? [place(1, -200, 0), place(2, -180, 0), place(3, 0, 0), place(4, 300, 0)] : count ? Array.from({ length: count }, (_, index) => place(index + 1, (random() - 0.5) * 1100, (random() - 0.5) * 560)) : [
	// The tight group is numbered 11 and up; the others stand alone.
	...Array.from({ length: tight }, (_, index) => place(11 + index, edge + (search.has('spot') ? 0 : (index % 3) * 9 - 9), search.has('spot') ? 0 : Math.floor(index / 3) * 9 - 9)),
	place(1, -140, -150), place(2, 110, 160), place(3, -120, 170, { markerLabel: 'A' }), ...(search.has('scale') ? [place(4, -126, -150)] : [])
];
if (search.has('joined')) fixture.markers = new Set(fixture.points.map(({ id, site }) => site || id)).size;

const pin = { id: 'pin', type: 'element', tag: 'button', props: { type: 'button', 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'query', params: { place: '{point.id}' } }, ...(search.has('compact') ? {} : { 'aria-label': '{point.label}' }), ...(search.get('compact') === 'hover' ? { 'aria-pressed': '{point.selected}' } : {}), className: 'pin', style: { background: '{point.color}' } }, children: [{ id: 'pin-text', type: 'element', tag: 'span', text: '{point.markerLabel}' }, ...(search.has('named') ? [search.has('box') ? { id: 'pin-name', type: 'element', tag: 'span', props: { 'data-tt-map-overlap-label': 'true', className: 'name box' }, children: [{ id: 'box-name', type: 'element', tag: 'b', text: '{point.label}' }, { id: 'box-when', type: 'element', tag: 'span', text: 'Stop {point.markerLabel}, 25 minutes' }, { id: 'box-note', type: 'element', tag: 'span', text: 'Ring the bell twice' }] } : { id: 'pin-name', type: 'element', tag: 'span', props: { 'data-tt-map-overlap-label': 'true', className: 'name' }, text: '{point.label}' }] : [])] };
const plain = { id: 'plain', type: 'element', tag: 'div', text: '{point.markerLabel}', props: { title: '{point.label}', className: 'pin plain', style: { background: '{point.color}' } } };
const draft = { id: 'draft', type: 'element', tag: 'input', props: { name: 'draft', 'aria-label': 'Draft for {point.label}', className: 'draft' } };
// 220 px for four markers and 44 for two; other counts lie between.
const wide = { id: 'wide', type: 'element', tag: 'span', part: 'overlap', text: '{markerGroup.count}', props: { style: { display: 'block', width: { ttExpr: ['if', { ttExpr: ['eq', '{markerGroup.count}', 4] }, '220px', { ttExpr: ['if', { ttExpr: ['eq', '{markerGroup.count}', 2] }, '20px', { ttExpr: ['concat', { ttExpr: ['add', 30, { ttExpr: ['mul', 13, { ttExpr: ['mod', '{markerGroup.count}', 7] }] }] }, 'px'] }] }] } } } };
const other = { id: 'other', type: 'element', tag: 'i', part: 'before', text: 'note {point.markerLabel}' };
const slot = { id: 'slot', type: 'element', tag: 'span', part: 'overlap', value: { ttExpr: ['coalesce', { ttExpr: ['ranges', '{markerGroup.rows}', '$item.point.markerLabel'] }, '{markerGroup.count}'] } };
const tall = search.get('setname') === 'tall';
const setName = { id: 'slot', type: 'element', tag: 'span', part: 'overlap', props: { className: 'set' }, children: [
	{ id: 'set-range', type: 'element', tag: 'span', value: slot.value },
	{ id: 'set-name', type: 'element', tag: 'span', props: { 'data-tt-map-overlap-label': 'true', className: tall ? 'name tall' : search.has('box') ? 'name box' : 'name' }, text: tall ? 'Places {markerGroup.first.point.markerLabel} to {markerGroup.last.point.markerLabel} are all here, one under the other, in a list that is long enough to scroll inside itself' : '{markerGroup.count} places' }
] };
const long = { id: 'long', type: 'element', tag: 'span', part: 'overlap', text: 'Places {markerGroup.first.point.markerLabel} to {markerGroup.last.point.markerLabel} are all here' };
// What a page writes for the compact form: a smaller box, and every line but the first hidden from the eye only.
// With ?compact=hover the full form comes back under the pointer, with the focus and when selected, but not while the map measures.
const lively = search.get('compact') === 'hover', compactName = (rest = '') => `[data-label-form="compact"] ${lively ? '.pin:not(:hover):not(:focus-visible):not([aria-pressed="true"]) > ' : ''}.name.box${rest}${lively ? `, [data-tt-map-measuring] [data-label-form="compact"] .pin:not([aria-pressed="true"]) > .name.box${rest}` : ''}`;
const compactRules = [
	{ selector: compactName(), declarations: { width: '96px', height: '24px' } },
	{ selector: compactName(' > :not(:first-child)'), declarations: { height: '1px', margin: '-1px 0 0', overflow: 'hidden', 'clip-path': 'inset(50%)' } },
	...(search.get('compact') === 'slow' ? [{ selector: '.name.box', declarations: { transition: 'width 0.2s, height 0.2s' } }] : [])
];
const pageRules = [...(search.has('styled') ? [{ selector: '.tt-map-overlap-face', declarations: { background: '#2f6f5e', padding: '10px 14px' } }, { selector: '.tt-map-overlap-grid .pin', declarations: { height: '24px' } }] : []), ...(search.has('compact') ? compactRules : [])];
const styled = (map: unknown) => (pageRules.length ? [{ id: 'style', type: 'element', tag: 'tt-style', props: { rules: pageRules }, children: map }] : map);
const blocks = (points: unknown[], overlay?: unknown) => styled([
	{ id: 'map', type: 'element', tag: 'tt-mapbox', props: { title: 'Places', vaultId: 'synthetic-vault', height: Math.min(640, window.innerHeight), center: [145, -37], zoom: Number(search.get('zoom') || 10), fitBounds: false, points, ...(search.has('focus') ? { focusPoint: place(1, -140, -150).coordinates, focusZoom: 11 } : {}), ...(search.has('percent') ? { fitPadding: { top: '10%', bottom: '46%' } } : {}), ...(search.has('sheet') ? { fitBounds: true, fitPadding: { top: 0, bottom: '65%' }, ...(overlay === undefined ? {} : { overlayPadding: overlay }) } : {}), ...(search.has('pad') ? { fitPadding: { top: 90, right: 20, bottom: 120, left: 20 } } : {}),
		...(search.has('scale') ? { markerScale: Number(search.get('scale')) } : {}), ...(search.has('overlap') ? { markerOverlap: search.get('overlap') } : {}), ...(search.has('labels') ? { markerOverlapLabels: search.get('labels') } : {}), ...(search.has('order') ? { markerOverlapOrderPath: search.get('order') } : {}), ...(search.has('joined') ? { markerGroupPath: 'item.site' } : {}), onMapClick: [{ op: 'query', params: { place: 'none' } }] },
	children: [...(search.has('pins') ? [] : [search.has('plain') ? plain : pin, ...(search.has('draft') ? [draft] : [])]), ...(search.has('other') ? [other] : []), ...(search.has('wide') ? [wide] : []), ...(search.has('setname') ? [setName] : search.has('slot') ? [slot] : []), ...(search.has('long') ? [long] : [])] }
]) as unknown as WebpageBlock[];

const refs = {};
const Fixture = () => {
	const [points, setPoints] = React.useState(fixture.points);
	fixture.setPoints = (next) => flushSync(() => setPoints(next));
	const [overlay, setOverlay] = React.useState<unknown>();
	fixture.setOverlay = (next) => flushSync(() => setOverlay(next));
	const drawn = React.useMemo(() => blocks(points, overlay), [points, overlay]);
	return <ChakraProvider><WebpageRuntimeProvider pageId="overlap" pageKey={null} suiteKey={null} source="user" shared={false}>
		<PageActionSurface actionEnabled><React.Profiler id="page" onRender={() => { fixture.commits++; }}><WebpageBlocksRenderer blocks={drawn} componentsByRef={refs} interactive /></React.Profiler></PageActionSurface>
	</WebpageRuntimeProvider></ChakraProvider>;
};
if (search.has('dark')) document.documentElement.classList.add('dark');
const router = createBrowserRouter([{ id: 'root', path: '/p/:id', element: <Fixture />, loader: () => ({ dataPlane: 'home', user: { id: 'synthetic-owner' } }) }]);
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
