import assert from 'node:assert/strict';
import test from 'node:test';
import { mapboxMarkerVisual, scaleMapboxMarker, updateMapboxOverlay } from './mapboxOverlay';
import { mapboxColor, mapboxPoints, mapboxRoute, mapboxRouteSegments } from './mapboxData';
import { groupMapboxMarkers, mapboxMarkerOrder } from './mapboxGrouping';

test('moving excluded points stay visible without changing fitted destination bounds', () => {
	const document = markerDocument();
	const fitted: unknown[][] = [];
	let added = 0;
	const map = { getSource: () => null, fitBounds: (bounds: { coordinates: unknown[] }) => fitted.push(bounds.coordinates) };
	const gl = {
		LngLatBounds: class { coordinates: unknown[] = []; extend(value: unknown) { this.coordinates.push(value); } isEmpty() { return !this.coordinates.length; } },
		Marker: class { setLngLat() { return this; } addTo() { added++; return this; } remove() {} }
	};
	for (const latitude of [-37, -38]) {
		const points = mapboxPoints([{ id: 'destination', coordinates: [145, -37], label: 'Destination' }, { id: 'moving', coordinates: [146, latitude], label: 'Moving point', fitBounds: false }]);
		updateMapboxOverlay(map, gl, [], { document, points, route: null, center: [145, -37], zoom: 10, fitBounds: true });
	}
	assert.equal(added, 4, 'every marker is still drawn');
	assert.deepEqual(fitted, [[[145, -37]], [[145, -37]]]);
	updateMapboxOverlay(map, gl, [], { document, points: mapboxPoints([{ coordinates: [146, -39], fitBounds: false }]), route: null, center: [145, -37], zoom: 10, fitBounds: true });
	assert.equal(fitted.length, 2, 'an excluded-only overlay does not move the camera');
});

test('fitPadding reaches the SDK camera; absent keeps the original 42px', () => {
	const fitted: unknown[] = [];
	const map = { getSource: () => null, getContainer: () => ({ clientWidth: 1000, clientHeight: 800 }), fitBounds: (_bounds: unknown, options: { padding: unknown }) => fitted.push(options.padding) };
	const gl = { LngLatBounds: class { extend() {} isEmpty() { return false; } } };
	const data = { document: markerDocument(), points: [], route: null, center: [145, -37] as [number, number], zoom: 10, fitBounds: true };
	updateMapboxOverlay(map, gl, [], data);
	updateMapboxOverlay(map, gl, [], { ...data, fitPadding: { top: 10, right: 20, bottom: 300, left: 40 } });
	assert.deepEqual(fitted, [{ top: 42, right: 42, bottom: 42, left: 42 }, { top: 10, right: 20, bottom: 300, left: 40 }]);
});

class MarkerNode {
	children: MarkerNode[] = []; attributes: Record<string, string> = {}; textContent = ''; title = ''; src = ''; alt = ''; onError?: () => void; parent?: MarkerNode; onclick?: () => void;
	style: Record<string, any> = { setProperty(key: string, value: string) { this[key] = value; } };
	constructor(readonly tag: string, readonly ownerDocument: any) {}
	set innerHTML(_: string) { assert.fail('marker text must never be parsed as HTML'); }
	setAttribute(key: string, value: string) { this.attributes[key] = value; }
	getAttribute(key: string) { return this.attributes[key]; }
	removeAttribute(key: string) { delete this.attributes[key]; }
	append(node: MarkerNode) { this.children.push(node); node.parent = this; }
	contains(node: MarkerNode): boolean { return node === this || this.children.some(child => child.contains(node)); }
	focus() { this.ownerDocument.activeElement = this; }
	addEventListener(name: string, callback: () => void) { if (name === 'error') this.onError = callback; }
	remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); }
}
function markerDocument(nodes: MarkerNode[] = []) {
	const document: any = { activeElement: null, createElement: (tag: string) => { const node = new MarkerNode(tag, document); nodes.push(node); return node; } };
	return document;
}
const markerButton = (anchor: MarkerNode) => anchor.children[0].children[0];

test('changing stops and route updates a loaded map without replacing it', () => {
	const priorDocument = (globalThis as any).document;
	(globalThis as any).document = markerDocument();
	try {
		const calls: string[] = [];
		let source: { setData: (value: unknown) => void } | null = null;
		const map = {
			getSource: () => source,
			addSource: (_id: string, value: unknown) => { calls.push('add-source'); source = { setData: () => calls.push('set-data') }; assert.ok(value); },
			addLayer: () => calls.push('add-layer'),
			removeLayer: () => calls.push('remove-layer'),
			removeSource: () => { calls.push('remove-source'); source = null; },
			fitBounds: () => calls.push('fit-bounds')
		};
		const gl = {
			LngLatBounds: class { count = 0; extend() { this.count++; } isEmpty() { return this.count === 0; } },
			Marker: class { setLngLat() { return this; } addTo() { calls.push('add-pin'); return this; } remove() { calls.push('remove-pin'); } }
		};
		const route = { type: 'Feature' as const, properties: {} as Record<string, never>, geometry: { type: 'LineString' as const, coordinates: [[144, -37], [145, -38]] as [number, number][] } };
		const first = updateMapboxOverlay(map, gl, [], { points: [{ id: 'a', coordinates: [144, -37], label: 'A' }], route, center: [144, -37], zoom: 10, fitBounds: true });
		assert.equal(first.length, 1);
		assert.deepEqual(calls, ['add-source', 'add-layer', 'add-pin', 'fit-bounds']);
		calls.length = 0;
		const second = updateMapboxOverlay(map, gl, first, { points: [{ id: 'b', coordinates: [145, -38], label: 'B' }], route: { ...route, geometry: { ...route.geometry, coordinates: [[144, -37], [146, -38]] } }, center: [144, -37], zoom: 10, fitBounds: true });
		assert.equal(second.length, 1);
		assert.deepEqual(calls, ['remove-pin', 'set-data', 'add-pin', 'fit-bounds']);
		calls.length = 0;
		updateMapboxOverlay(map, gl, second, { points: [], route: null, center: [144, -37], zoom: 10, fitBounds: false });
		assert.deepEqual(calls, ['remove-pin', 'remove-layer', 'remove-source']);
	} finally {
		if (priorDocument === undefined) delete (globalThis as any).document;
		else (globalThis as any).document = priorDocument;
	}
});

test('reconciled marker selection restores keyboard focus to the same point', () => {
	const priorDocument = (globalThis as any).document;
	const doc = markerDocument();
	(globalThis as any).document = doc;
	try {
		const gl = {
			LngLatBounds: class { extend() {} isEmpty() { return true; } },
			Marker: class { node: any; constructor({ element }: any) { this.node = element; } getElement() { return this.node; } setLngLat() { return this; } addTo() { return this; } remove() {} }
		};
		const map = { getSource: () => null };
		const data = { points: [{ id: 'fav', label: 'Favourite', coordinates: [144, -37] as [number, number] }], route: null, center: [144, -37] as [number, number], zoom: 10, fitBounds: false };
		const first = updateMapboxOverlay(map, gl, [], data);
		markerButton(first[0].getElement()).focus();
		const second = updateMapboxOverlay(map, gl, first, { ...data, points: [{ ...data.points[0], selected: true }] });
		assert.equal(doc.activeElement, markerButton(second[0].getElement()));
		assert.match(markerButton(second[0].getElement()).style.cssText, /min-width:44px;min-height:44px/);
	} finally { (globalThis as any).document = priorDocument; }
});

test('route fitting keeps favourites visible, numbered buttons select without HTML injection', () => {
	const priorDocument = (globalThis as any).document;
	const nodes: any[] = [], coordinates: unknown[] = [], selected: string[] = [];
	(globalThis as any).document = markerDocument(nodes);
	try {
		const map = { getSource: () => null, fitBounds: () => {} };
		const gl = {
			LngLatBounds: class { extend(value: unknown) { coordinates.push(value); } isEmpty() { return !coordinates.length; } },
			Marker: class { setLngLat() { return this; } addTo() { return this; } }
		};
		const favourite = { id: 'fav', coordinates: [110, -20] as [number, number], label: '<img onerror=evil>', markerLabel: '•', color: '#167d8d' };
		const stop = { id: 'stop', coordinates: [144, -37] as [number, number], label: 'Stop name', markerLabel: '1', color: '#c4513c', selected: true };
		updateMapboxOverlay(map, gl, [], { points: [favourite, stop], fitPoints: [stop], route: null, center: [144, -37], zoom: 10, fitBounds: true, onSelect: (point) => selected.push(point.id) });
		const buttons = nodes.filter(node => node.tag === 'button');
		assert.equal(buttons.length, 2);
		assert.equal(buttons[0].children[0].textContent, '•');
		assert.match(buttons[0].style.cssText, /background:transparent/);
		assert.match(buttons[0].children[0].style.cssText, /background:/);
		assert.equal(buttons[0].title, '<img onerror=evil>');
		assert.equal(buttons[1].children[0].textContent, '1');
		assert.equal(buttons[1].attributes['aria-pressed'], 'true');
		assert.deepEqual(coordinates, [[144, -37]]);
		buttons[0].onclick!(); buttons[1].onclick!();
		assert.deepEqual(selected, ['fav', 'stop']);
	} finally { (globalThis as any).document = priorDocument; }
});


test('rich marker keeps its stop number and renders labels, icons and avatar through DOM properties', () => {
	const priorDocument = (globalThis as any).document;
	(globalThis as any).document = markerDocument();
	try {
		const gl = {
			LngLatBounds: class { extend() {} isEmpty() { return true; } },
			Marker: class { constructor(readonly options: { element: MarkerNode }) {} setLngLat() { return this; } addTo() { return this; } }
		};
		const label = '<img src=x onerror=evil>';
		const avatarSrc = '/api/v1/attachments/content?id=account-photo';
		const points = [{
			id: 'stop', coordinates: [144, -37] as [number, number], group: 'route' as const, label: 'Pickup', markerLabel: '2',
			appearance: { markerLabelMode: 'both' as const, customLabel: label, markerIcon: '★', markerIcons: ['🚲', '♿'], avatarSrc }
		}];
		const pins = updateMapboxOverlay({ getSource: () => null }, gl, [], {
			points, route: null, center: [144, -37], zoom: 10, fitBounds: false
		});
		const button = markerButton(pins[0].options.element as MarkerNode);
		const [row, icons] = button.children[0].children;
		assert.equal(button.attributes['aria-label'], `Stop 2, Pickup, ${label}, 🚲, ♿`);
		assert.deepEqual(row.children.map((node) => node.textContent), ['2', '', '★', `Pickup · ${label}`]);
		assert.equal(row.children[1].tag, 'img');
		assert.equal(row.children[1].src, avatarSrc);
		assert.equal(row.children[1].alt, '');
		assert.equal(icons.textContent, '🚲 ♿');
		row.children[1].onError?.();
		assert.deepEqual(row.children.map((node) => node.textContent), ['2', '★', `Pickup · ${label}`]);
		const characterPins = updateMapboxOverlay({ getSource: () => null }, gl, [], {
			points, route: null, center: [144, -37], zoom: 10, fitBounds: false, characterId: 'trusted-character'
		});
		const characterAvatar = markerButton(characterPins[0].options.element).children[0].children[0].children[1] as MarkerNode;
		assert.equal(characterAvatar.src, avatarSrc + '&character=trusted-character');
	} finally { (globalThis as any).document = priorDocument; }
});

test('custom marker scaling retains SDK anchor, portal host and actual focused control', () => {
	const document = markerDocument();
	const anchor = document.createElement('div');
	anchor.style.transform = 'translate(160px, 100px)';
	const visual = mapboxMarkerVisual(anchor);
	const button = document.createElement('button'); visual.append(button); button.focus();
	let created = 0, removed = 0;
	const gl = {
		LngLatBounds: class { extend() {} isEmpty() { return true; } },
		Marker: class {
			element: MarkerNode;
			constructor(options: { element: MarkerNode }) { this.element = options.element; created++; }
			getElement() { return this.element; } setLngLat() { return this; } addTo() { return this; } remove() { removed++; }
		}
	};
	const data = { document, markerElements: new Map([['["","fav"]', anchor]]), points: [{ id: 'fav', label: 'Favourite', coordinates: [144, -37] as [number, number] }], route: null, center: [144, -37] as [number, number], zoom: 10, fitBounds: false };
	const pins = updateMapboxOverlay({ getSource: () => null }, gl, [], data);
	scaleMapboxMarker(anchor, 0.5); scaleMapboxMarker(anchor, 1.5);
	assert.equal(created, 1); assert.equal(removed, 0); assert.equal(pins[0].getElement(), anchor);
	assert.equal(mapboxMarkerVisual(anchor), visual); assert.equal(document.activeElement, button);
	assert.equal(anchor.style.transform, 'translate(160px, 100px)'); assert.equal(visual.style.transform, 'scale(1.5)');
	const next = updateMapboxOverlay({ getSource: () => null }, gl, pins, { ...data, markerScale: 0.8 });
	assert.equal(next[0], pins[0]); assert.equal(created, 1); assert.equal(document.activeElement, button);
});

test('default keyed marker retains anchor and focused button when associated members arrive', async () => {
	const { groupMapboxMarkers } = await import('./mapboxGrouping');
	const document = markerDocument(); let created = 0;
	const gl = {
		LngLatBounds: class { extend() {} isEmpty() { return true; } },
		Marker: class { element: MarkerNode; constructor(options: { element: MarkerNode }) { this.element = options.element; created++; } getElement() { return this.element; } setLngLat() { return this; } addTo() { return this; } remove() { assert.fail('stable group must retain anchor'); } }
	};
	const original = { id: 'first', label: 'First', coordinates: [144, -37] as [number, number], item: { association: 'same' } };
	const base = { document, route: null, center: [144, -37] as [number, number], zoom: 10, fitBounds: false };
	const first = updateMapboxOverlay({ getSource: () => null }, gl, [], { ...base, points: groupMapboxMarkers([original], 'item.association') });
	const button = markerButton(first[0].getElement()); button.focus();
	const next = updateMapboxOverlay({ getSource: () => null }, gl, first, { ...base, points: groupMapboxMarkers([original, { ...original, id: 'second' }], 'item.association') });
	assert.equal(created, 1); assert.equal(next[0], first[0]); assert.equal(markerButton(next[0].getElement()), button); assert.equal(document.activeElement, button);
});

function lineMap() {
	const layers: any[] = [], sources = new Map<string, any>(), calls: string[] = [], fitted: unknown[][] = [];
	const canvas = { style: { isolation: '' } };
	return {
		layers, sources, calls, fitted, canvas,
		getCanvasContainer: () => canvas,
		getSource: (id: string) => sources.get(id),
		addSource(id: string, source: any) { assert.ok(!sources.has(id)); calls.push(`add:${id}`); sources.set(id, { ...source, setData(data: unknown) { calls.push(`data:${id}`); this.data = data; } }); },
		addLayer(layer: any) { layers.push({ ...layer, paint: { ...layer.paint } }); },
		removeLayer(id: string) { calls.push(`remove:${id}`); layers.splice(layers.findIndex(layer => layer.id === id), 1); },
		removeSource(id: string) { assert.ok(!layers.some(layer => layer.source === id), 'layer goes before its source'); sources.delete(id); },
		setPaintProperty(id: string, name: string, value: unknown) { calls.push(`paint:${id}:${name}`); layers.find(layer => layer.id === id).paint[name] = value; },
		fitBounds: (bounds: { coordinates: unknown[] }) => fitted.push(bounds.coordinates)
	};
}
const lineGl = {
	LngLatBounds: class { coordinates: unknown[] = []; extend(value: unknown) { this.coordinates.push(value); } isEmpty() { return !this.coordinates.length; } },
	Marker: class { element: MarkerNode; constructor(options: { element: MarkerNode }) { this.element = options.element; } getElement() { return this.element; } setLngLat() { return this; } addTo() { return this; } remove() {} }
};
const line = (...coordinates: [number, number][]) => ({ type: 'Feature' as const, properties: {} as Record<string, never>, geometry: { type: 'LineString' as const, coordinates } });
const lineData = { document: markerDocument(), points: [], route: line([144, -37], [145, -38]), center: [144, -37] as [number, number], zoom: 10, fitBounds: false };

test('route colours accept only plain colours in a form the SDK can parse', () => {
	const variables: Record<string, string> = { '--day': ' #0a7 ', '--bad': 'url(x)' };
	const read = (name: string) => variables[name] ?? '';
	for (const [input, expected] of [
		['#c4513c', '#c4513c'], ['#0A7', '#0A7'], ['#0a7f', 'rgba(0,170,119,1)'], ['#00000080', 'rgba(0,0,0,0.502)'],
		['rgb(1, 2, 3)', 'rgba(1,2,3,1)'], ['rgba(1,2,3,.5)', 'rgba(1,2,3,.5)'], ['rgb(1 2 3 / 50%)', 'rgba(1,2,3,50%)'],
		['hsl(200deg 50% 40%)', 'hsla(200,50%,40%,1)'], ['hsl(200 50 40)', 'hsla(200,50%,40%,1)'], ['var(--day)', '#0a7']
	]) assert.equal(mapboxColor(input, read), expected, input);
	for (const input of [undefined, null, 7, {}, ['#fff'], '', '#12', '#12345', 'url(https://example.test/x)', 'rgb(1,2)', '#fff;background:url(x)', 'expression(1)', 'var(--missing)', 'var(--bad)', 'var(--day, url(x))'])
		assert.equal(mapboxColor(input, read), undefined, String(input));
	assert.equal(mapboxColor('var(--day)'), undefined);
	const long = 'rgb(' + '1'.repeat(50_000), started = performance.now();
	assert.equal(mapboxColor(long), undefined);
	assert.equal(mapboxColor('var(--long)', () => long), undefined);
	assert.ok(performance.now() - started < 100, 'long text is refused without scanning it');
});

test('the single route line keeps its default paint and recolours in place', () => {
	const map = lineMap();
	updateMapboxOverlay(map, lineGl, [], lineData);
	assert.deepEqual(map.layers, [{ id: 'tt-route', type: 'line', source: 'tt-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#2d677a', 'line-width': 5 } }]);
	const color = () => map.layers[0].paint['line-color'];
	updateMapboxOverlay(map, lineGl, [], { ...lineData, lineColor: '#c4513c' });
	assert.equal(color(), '#c4513c');
	updateMapboxOverlay(map, lineGl, [], { ...lineData, lineColor: '#c4513c', routeColor: 'var(--day)', readVariable: () => '#123456' });
	assert.equal(color(), '#123456');
	updateMapboxOverlay(map, lineGl, [], { ...lineData, lineColor: '#c4513c', routeColor: 'url(x)' });
	assert.equal(color(), '#c4513c');
	assert.deepEqual(map.calls.filter(call => !call.startsWith('paint:')), ['add:tt-route'], 'colour changes never touch the source');
	map.calls.length = 0;
	updateMapboxOverlay(map, lineGl, [], { ...lineData, lineColor: '#c4513c' });
	assert.deepEqual(map.calls, []);
});

test('segments normalize author input and skip lines that cannot be drawn', () => {
	const geometry = { type: 'LineString', coordinates: [[144, -37], [145, -38]] };
	assert.deepEqual(mapboxRouteSegments([
		{ id: 'a', geometry, color: '#111111', width: '8', opacity: 0.5, dashed: true },
		{ id: 'a', points: [[1, 2], { coordinates: [3, 4] }, null, ['x', 1]], width: -1, opacity: 'x' },
		{ id: 'short', points: [[1, 2]] }, null, { geometry: line([5, 6], [7, 8]) }
	]), [
		{ route: line([144, -37], [145, -38]), color: '#111111', width: 8, opacity: 0.5, dashed: true },
		{ route: line([1, 2], [3, 4]) },
		{ route: line([5, 6], [7, 8]) }
	]);
	const elevated = { type: 'LineString', coordinates: [[1, 2, 30], [3, 4, 50]] };
	assert.deepEqual(mapboxRoute(elevated), line([1, 2], [3, 4]));
	assert.deepEqual(mapboxRouteSegments([{ geometry: elevated }, { points: [[1, 2, 30], { coordinates: [3, 4, 50] }] }]), [{ route: line([1, 2], [3, 4]) }, { route: line([1, 2], [3, 4]) }]);
	for (const coordinates of [[], [[9, 9]]]) assert.deepEqual(mapboxRouteSegments([{ geometry: { type: 'LineString', coordinates }, points: [[1, 2], [3, 4]] }]), [{ route: line([1, 2], [3, 4]) }], 'short geometry falls back to points');
	assert.deepEqual(mapboxRouteSegments([{ geometry, width: 1e300, opacity: 4 }, { geometry, width: 0.01, opacity: -1 }]).map(({ width, opacity }) => [width, opacity]), [[64, 1], [0.5, 0]]);
	for (const value of [undefined, null, {}, 'x', []]) assert.deepEqual(mapboxRouteSegments(value), []);
	assert.equal(mapboxRouteSegments(Array.from({ length: 500 }, () => ({ geometry }))).length, 500);
});

test('segments share one source and layer, update in place and leave nothing behind', () => {
	const map = lineMap();
	const draw = (value: unknown, extra = {}) => { map.calls.length = 0; updateMapboxOverlay(map, lineGl, [], { ...lineData, routeSegments: mapboxRouteSegments(value), ...extra }); };
	const id = 'tt-route-segments';
	const drawn = () => map.sources.get(id).data.features.map(({ properties }: any) => properties);
	const a = { id: 'a', points: [[1, 2], [3, 4]], color: '#111111' }, b = { id: 'b', points: [[3, 4], [5, 6]], color: 'nope' }, c = { id: 'c', points: [[5, 6], [7, 8]], width: 9, opacity: 0.4, dashed: true };
	draw([]);
	assert.deepEqual([...map.sources.keys()], ['tt-route']);
	draw([a, b], { routeColor: '#222222', fitBounds: true });
	assert.deepEqual(map.calls, ['remove:tt-route', `add:${id}`]);
	assert.deepEqual(map.layers.map(layer => [layer.id, layer.layout['line-sort-key'], layer.paint]), [[id, ['get', 'order'], { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['get', 'opacity'] }]]);
	assert.deepEqual(drawn(), [{ order: 0, color: '#111111', width: 5, opacity: 1, dashed: false }, { order: 1, color: '#222222', width: 5, opacity: 1, dashed: false }]);
	assert.deepEqual(map.fitted, [[[144, -37], [145, -38], [1, 2], [3, 4], [3, 4], [5, 6]]]);
	draw([a, b], { routeColor: '#222222' });
	assert.deepEqual(map.calls, [], 'unchanged segments are left alone');
	draw([c, a, b]);
	assert.deepEqual(map.calls, [`data:${id}`, `paint:${id}:line-dasharray`], 'a new order is one data update');
	assert.deepEqual(drawn().map((line: any) => [line.order, line.color, line.width, line.opacity, line.dashed]), [[0, '#2d677a', 9, 0.4, true], [1, '#111111', 5, 1, false], [2, '#2d677a', 5, 1, false]]);
	draw([a]);
	assert.equal(map.layers[0].paint['line-dasharray'], undefined);
	draw(Array.from({ length: 5000 }, (_, index) => ({ ...a, id: index })));
	assert.equal(map.layers.length, 1); assert.equal(map.sources.size, 1); assert.equal(drawn().length, 5000);
	draw(undefined);
	assert.deepEqual([...map.sources.keys()], ['tt-route']);
	draw(undefined, { route: null });
	assert.equal(map.layers.length + map.sources.size, 0);
});

test('marker order stacks composed and default markers, then clears', () => {
	const map = lineMap(), document = markerDocument();
	const points = [['a', 5], ['b', -2], ['c', undefined], ['d', 1.5], ['e', 5]].map(([id, order]) => ({ id: String(id), label: '', coordinates: [1, 2] as [number, number], ...(order === undefined ? {} : { order: Number(order) }) }));
	const markerElements = new Map(['a', 'b'].map(id => [JSON.stringify(['', id]), document.createElement('div')]));
	const data = { ...lineData, document, route: null, points, markerElements };
	const layers = (pins: any[]) => pins.map(pin => pin.getElement().style.zIndex);
	let pins = updateMapboxOverlay(map, lineGl, [], data);
	assert.deepEqual(layers(pins), ['3', '0', '1', '2', '3']);
	assert.equal(map.canvas.style.isolation, 'isolate');
	pins = updateMapboxOverlay(map, lineGl, pins, { ...data, points: points.map(({ order: _order, ...point }) => ({ ...point, selected: point.id === 'd', ...(point.id === 'e' ? { group: 'route' as const } : {}) })) });
	assert.deepEqual(layers(pins), ['', '', '', '2', '1'], 'today’s stacking without orders');
	assert.equal(map.canvas.style.isolation, '');
});

test('marker order reads the bound path like markerGroupPath', () => {
	const [first, second, plain] = mapboxPoints([
		{ id: 'a', coordinates: [1, 2], place: 'x', zIndex: 2 }, { id: 'b', coordinates: [1, 2], place: 'x', zIndex: '7', selected: true }, { id: 'c', coordinates: [1, 2], zIndex: 'top' }
	]);
	assert.equal(mapboxMarkerOrder(first, 'item.zIndex'), 2);
	assert.equal(mapboxMarkerOrder(second, 'point.selected'), 1);
	assert.equal(mapboxMarkerOrder(plain, 'item.zIndex'), undefined);
	for (const path of [undefined, '', 'zIndex', 'item.__proto__', 'item.missing']) assert.equal(mapboxMarkerOrder(first, path), undefined);
	const [group] = groupMapboxMarkers([first, second], 'item.place');
	assert.equal(mapboxMarkerOrder(group, 'item.zIndex'), 7, 'a shared marker uses its highest member');
	assert.equal(mapboxMarkerOrder(group, 'point.selected'), 1);
});
