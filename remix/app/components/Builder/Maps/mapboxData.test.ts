import assert from 'node:assert/strict';
import test from 'node:test';
import { activeMapboxNavigation, boundMapboxPadding, mapboxFavouritePoints, mapboxFitPadding, mapboxHeight, markerSelection, mapboxOrderedRoutePoints, mapboxOverlayArea, mapboxPaddingOffset, mapboxPoints, mapboxRoute, mapboxStyle, publicMapboxToken, validCoordinates } from './mapboxData';
import { groupMapboxMarkers, orderOverlapMarkers } from './mapboxGrouping';

test('fitPadding accepts one number or sides, clamps each and defaults the rest', () => {
	const every = (side: number) => ({ top: side, right: side, bottom: side, left: side });
	assert.deepEqual(mapboxFitPadding(undefined), every(42));
	assert.deepEqual(mapboxFitPadding(0), every(0));
	assert.deepEqual(mapboxFitPadding('60'), every(60), 'a page-state value arrives as text');
	assert.deepEqual(mapboxFitPadding(-5), every(0));
	assert.deepEqual(mapboxFitPadding(1e9), every(4096));
	for (const invalid of [NaN, Infinity, '', 'wide', null, true, [10]]) assert.deepEqual(mapboxFitPadding(invalid), every(42));
	assert.deepEqual(mapboxFitPadding({ top: 10, bottom: '320', left: -1, right: 'x' }), { top: 10, right: 42, bottom: 320, left: 0 });
});

test('padding larger than the map shrinks in proportion so the SDK can still fit', () => {
	const padding = { top: 100, right: 42, bottom: 800, left: 42 };
	assert.deepEqual(boundMapboxPadding(padding, 360, 1200), padding);
	assert.deepEqual(boundMapboxPadding(padding, 360, 500), { top: 50, right: 42, bottom: 400, left: 42 });
	assert.deepEqual(boundMapboxPadding(padding, 0, 0), padding, 'an unmeasured map keeps the authored value');
});

test('fitPadding takes percentages of the map, per side and beside numbers', () => {
	const mixed = mapboxFitPadding({ top: 10, bottom: '46%', left: ' 12.5% ' });
	assert.deepEqual(mixed, { top: 10, right: 42, bottom: '46%', left: '12.5%' });
	// Top and bottom of the height, left and right of the width, at the size it has then.
	assert.deepEqual(boundMapboxPadding(mixed, 400, 500), { top: 10, right: 42, bottom: 230, left: 50 });
	assert.deepEqual(boundMapboxPadding(mixed, 400, 1000), { top: 10, right: 42, bottom: 460, left: 50 });
	assert.deepEqual(boundMapboxPadding(mapboxFitPadding('10%'), 400, 500), { top: 50, right: 40, bottom: 50, left: 40 });
	assert.deepEqual(mapboxFitPadding({ top: '-5%', bottom: '250%' }), { top: '0%', right: 42, bottom: '100%', left: 42 });
	assert.deepEqual(boundMapboxPadding(mapboxFitPadding({ top: 0, bottom: '100%' }), 400, 500), { top: 0, right: 42, bottom: 450, left: 42 }, 'a tenth of the map stays');
	for (const invalid of ['%', 'x%', '46 px', '4 6%', '46%%', 'calc(46%)']) assert.equal(mapboxFitPadding({ bottom: invalid }).bottom, 42, invalid);
});

test('overlayPadding alone decides the area of marker grids; without it nothing changes', () => {
	const area = (overlay: unknown, fit: unknown) => mapboxOverlayArea(overlay, fit, 400, 500);
	const none = { top: 0, right: 0, bottom: 0, left: 0 }, fit = { top: 0, bottom: '65%' };
	for (const absent of [undefined, null]) {
		assert.deepEqual(area(absent, undefined), none);
		assert.deepEqual(area(absent, null), none);
		for (const value of [fit, 24, '10%', 'wide', 1e9]) assert.deepEqual(area(absent, value), boundMapboxPadding(mapboxFitPadding(value), 400, 500));
	}
	assert.deepEqual(area(0, fit), none);
	const sides = { top: 0, right: 0, left: 0 };
	for (const [bottom, pixels] of [[64, 64], ['64', 64], ['50%', 250], [500, 450], ['100%', 450]]) assert.deepEqual(area({ ...sides, bottom }, fit), { ...none, bottom: pixels }, String(bottom));
	assert.deepEqual(area({ bottom: '50%' }, undefined), { top: 42, right: 42, bottom: 250, left: 42 }, 'a missing side is 42, as in fitPadding');
});

test('a chosen point goes to the middle of what the padding leaves free', () => {
	const offset = (value: unknown) => mapboxPaddingOffset(boundMapboxPadding(mapboxFitPadding(value), 400, 500));
	// Free from 0 to 270 of 500: the middle is 135, which is 115 above the map's.
	assert.deepEqual(offset({ top: 0, bottom: '46%' }), [0, -115]);
	assert.deepEqual(offset({ top: 20, bottom: 120, left: 100, right: 40 }), [30, -50]);
	for (const even of [undefined, 60, '20%', 'wide', 1e9]) assert.deepEqual(offset(even), [0, 0], String(even));
});

test('explicit source ordinals survive omitted invalid-coordinate points and remain authoritative', () => {
	const points = mapboxOrderedRoutePoints({
		items: [{ id: 'one', markerLabel: 1, crystal: { rank: 1 } }, { id: 'missing', markerLabel: 2, crystal: { rank: 2 } }, { id: 'three', markerLabel: 3, crystal: { rank: 3 } }],
		points: [{ id: 'one', coordinates: [144, -37] }, { id: 'missing', coordinates: null }, { id: 'three', coordinates: [145, -38] }]
	}, null);
	assert.deepEqual(points.map(point => point.markerLabel), ['1', '3']);
	assert.equal(mapboxOrderedRoutePoints({ items: [{ id: 'one', markerLabel: 1 }], points: [{ id: 'one', coordinates: [144, -37], markerLabel: 'A' }] }, null)[0].markerLabel, 'A');
});

test('full rank-sorted itinerary ordinals include unresolved rows and do not display arbitrary rank values', () => {
	const result = mapboxOrderedRoutePoints({ items: [
		{ id: 'third', crystal: { rank: 9 } }, { id: 'first', crystal: { rank: 7 } }, { id: 'unresolved', crystal: { rank: 8.5 } }
	], points: [{ id: 'third', coordinates: [145, -38] }, { id: 'first', coordinates: [144, -37] }] }, null);
	assert.deepEqual(result.map(point => [point.id, point.markerLabel]), [['first', '1'], ['third', '3']]);
});

test('a stop carries its overall place in the shown order, and grids can follow it', () => {
	const at = (id: string) => ({ id, coordinates: [144, -37], label: id });
	// Listed out of order, with ranks that are not 1, 2, 3 and one stop without coordinates.
	const ranks: Record<string, number> = { a: 1, b: 2.5, c: 7, d: 8, unresolved: 9, e: 12 };
	const route = { items: ['e', 'c', 'a', 'unresolved', 'd', 'b'].map((id) => ({ id, place: id === 'c' ? 'shared' : undefined, crystal: { rank: ranks[id] } })), points: ['e', 'c', 'a', 'd', 'b'].map(at) };
	const positions = (points: ReturnType<typeof mapboxOrderedRoutePoints>) => Object.fromEntries(points.map(({ id, position }) => [id, position]));
	assert.deepEqual(positions(mapboxOrderedRoutePoints(route, null)), { a: 1, b: 2, c: 3, d: 4, e: 6 }, 'the saved order');
	// A plan over two days lists day 1's stops, then day 2's.
	const days = [['c', 'a'], ['e', 'd', 'b']], suggested = { orderedStopIds: days.flat() };
	assert.deepEqual(positions(mapboxOrderedRoutePoints(route, suggested)), { c: 1, a: 2, e: 3, d: 4, b: 6 }, 'day 2 counts on from day 1');
	assert.equal(mapboxOrderedRoutePoints({ ...route, points: [...route.points, at('other')] }, null).find(({ id }) => id === 'other')!.hasOwnProperty('position'), false, 'not one of the stops');
	const addresses = mapboxPoints(['x', 'y'].map((id) => ({ ...at(id), place: id === 'y' ? 'shared' : undefined })));
	const grid = (navigation: { orderedStopIds: string[] } | null, group?: string) => orderOverlapMarkers(groupMapboxMarkers([...addresses, ...mapboxOrderedRoutePoints(route, navigation)], group), 'point.position')
		.sort((a, b) => a.overlapOrder! - b.overlapOrder!).map(({ id }) => id).join(' ');
	assert.equal(grid(null), 'a b c d e x y', 'addresses last');
	assert.equal(grid(suggested), 'c a e d b x y');
	assert.equal(grid(null, 'item.place'), 'a b y d e x', 'an address joined with stop c stands where c does');
	assert.equal(grid(suggested, 'item.place'), 'y a e d b x');
});

test('Mapbox primitives retain only valid finite coordinates', () => {
	assert.equal(validCoordinates([180, 90]), true);
	assert.equal(validCoordinates([181, 0]), false);
	assert.equal(validCoordinates([1, Number.NaN]), false);
	assert.deepEqual(mapboxPoints([
		{ id: 'one', coordinates: [144.9, -37.8], label: 'Stop one' },
		{ id: 'bad', coordinates: [500, 0], label: 'Bad' }
	]), [{ id: 'one', coordinates: [144.9, -37.8], label: 'Stop one', item: { id: 'one', coordinates: [144.9, -37.8], label: 'Stop one' } }]);
	assert.equal(mapboxRoute({ type: 'LineString', coordinates: [[144.9, -37.8], [145, -37.9]] })?.geometry.coordinates.length, 2);
	assert.equal(mapboxRoute({ type: 'LineString', coordinates: [[144.9, -37.8], [999, 0]] }), null);
});

test('favourite projections validate stored coordinates, keep labels separate from marker text', () => {
	assert.deepEqual(mapboxFavouritePoints([{ id: 'place', crystal: { title: '<script>address</script>', longitude: 144, latitude: -37 } }, { id: 'bad', crystal: { longitude: '144', latitude: -37 } }]), [
		{ id: 'place', coordinates: [144, -37], label: '<script>address</script>', markerLabel: '•', color: '#167d8d', group: 'favourite', item: { id: 'place', crystal: { title: '<script>address</script>', longitude: 144, latitude: -37 } } }
	]);
	assert.equal(mapboxPoints([{ coordinates: [144, -37], color: 'url(evil)' }])[0].color, undefined);
});

test('only the selected route can show transient provider navigation geometry', () => {
	const navigation = { routeId: 'route-a', geometry: { type: 'LineString', coordinates: [[144, -37], [145, -38]] } };
	assert.equal(activeMapboxNavigation(navigation, 'route-a'), navigation);
	assert.equal(activeMapboxNavigation(navigation, 'route-b'), null);
	assert.equal(activeMapboxNavigation(navigation, ''), null);
	assert.equal(activeMapboxNavigation(navigation, undefined), null);
});

test('responsive map heights allow viewport layouts but refuse executable CSS', () => {
	assert.equal(mapboxHeight('calc(100dvh - 64px)'), 'calc(100dvh - 64px)');
	assert.equal(mapboxHeight('100%'), '100%');
	assert.equal(mapboxHeight(1600), 1600);
	assert.equal(mapboxHeight('url(https://other.test)'), 420);
	assert.equal(mapboxHeight(-1), 420);
});

test('route numbering uses global rank across pages until a matching live optimized order is available', () => {
	const result = {
		points: [{ id: 'later', label: 'Later', coordinates: [144, -37] }, { id: 'first', label: 'First', coordinates: [145, -38] }],
		items: [{ id: 'later', crystal: { rank: 20 } }, { id: 'first', crystal: { rank: 1 } }]
	};
	assert.deepEqual(mapboxOrderedRoutePoints(result, null).map((point) => point.id), ['first', 'later']);
	assert.deepEqual(mapboxOrderedRoutePoints(result, { orderedStopIds: ['later', 'first'] }).map((point) => point.id), ['later', 'first']);
});

test('Mapbox style URL stays on the official style origin', () => {
	assert.equal(mapboxStyle('mapbox://styles/mapbox/light-v11'), 'mapbox://styles/mapbox/light-v11');
	assert.equal(mapboxStyle('https://api.mapbox.com/styles/v1/mapbox/streets-v12'), 'https://api.mapbox.com/styles/v1/mapbox/streets-v12');
	assert.equal(mapboxStyle('https://other.test/styles/v1/mapbox/private'), 'mapbox://styles/mapbox/streets-v12');
});

test('browser configuration accepts only public Mapbox tokens', () => {
	assert.equal(publicMapboxToken({ publicToken: 'pk.sample-token' }), 'pk.sample-token');
	assert.equal(publicMapboxToken({ publicToken: 'sk.secret-token' }), null);
	assert.equal(publicMapboxToken({ publicToken: 'pk.bad token' }), null);
});


test('stops inherit favourite marker appearance but can independently clear or override fields', () => {
	const crystal = {
		title: 'Place', longitude: 144, latitude: -37, markerIcon: '★',
		markerLabelMode: 'both', markerLabel: 'Pick-up', markerIcons: '♿, 🚲\n ',
		markerAvatarAttachmentId: 'account-photo'
	};
	const [favourite] = mapboxFavouritePoints([{ id: 'place', crystal }]);
	assert.deepEqual(favourite.appearance, {
		markerIcon: '★', markerLabelMode: 'both', customLabel: 'Pick-up', markerIcons: ['♿', '🚲'],
		avatarSrc: '/api/v1/attachments/content?id=account-photo'
	});
	const [stop] = mapboxOrderedRoutePoints({
		points: [{ id: 'stop', label: 'Stop', coordinates: [144, -37] }],
		items: [{ id: 'stop', favorite: { crystal }, crystal: { rank: 3, markerIcon: '📦', markerIcons: '', markerAvatarAttachmentId: '' } }]
	}, null);
	assert.deepEqual(stop.appearance, { ...favourite.appearance, markerIcon: '📦', markerIcons: [], avatarSrc: '' });
});

test('markers cannot source avatars from a URL or inject attachment query options', () => {
	for (const markerAvatarAttachmentId of ['https://example.com/avatar', 'photo&key=secret', 'javascript:alert(1)']) {
		const [point] = mapboxPoints([{ id: 'point', coordinates: [144, -37], markerAvatarAttachmentId }]);
		assert.equal(point.appearance?.avatarSrc, '');
	}
	const [point] = mapboxPoints([{ id: 'point', coordinates: [144, -37], markerAvatar: 'https://example.com/avatar' }]);
	assert.equal(point.appearance?.avatarSrc, undefined);
});

test('favourite and stop selection can use separate local state without changing query', () => {
	const config = { onSelectState: 'favouriteId', onRouteSelectState: 'stopId', onSelectQuery: 'legacy' };
	const query = { routeId: 'current' };
	assert.deepEqual(markerSelection({ id: 'a', group: 'favourite' }, config, query), { op: 'set', key: 'favouriteId', value: 'a', clear: ['stopId'] });
	assert.deepEqual(markerSelection({ id: 'b', group: 'route' }, config, query), { op: 'set', key: 'stopId', value: 'b', clear: ['favouriteId'] });
	assert.deepEqual(markerSelection({ id: 'a', group: 'favourite' }, { onSelectQuery: 'legacy' }, query), {
		op: 'query', params: { routeId: 'current', legacy: 'a' }
	});
	assert.deepEqual(markerSelection({ id: 'b', group: 'route' }, { onRouteSelectQuery: 'stopId', queryScope: 'page' }, query), {
		op: 'query', scope: 'page', params: { routeId: 'current', stopId: 'b' }
	});
	const both = { onSelectQuery: 'favoriteId', onRouteSelectQuery: 'stopId', queryScope: 'page' };
	assert.deepEqual(markerSelection({ id: 'b', group: 'route' }, both, { ...query, favoriteId: 'a' }), {
		op: 'query', scope: 'page', params: { routeId: 'current', stopId: 'b' }
	});
	assert.deepEqual(markerSelection({ id: 'a', group: 'favourite' }, both, { ...query, stopId: 'b' }), {
		op: 'query', scope: 'page', params: { routeId: 'current', favoriteId: 'a' }
	});
});

test('marker selection can atomically navigate to its related view', () => {
 assert.deepEqual(markerSelection({ group: 'favourite', id: 'item' }, { onSelectQuery: 'favoriteId', onSelectQueryParams: { view: 'favourites' }, queryScope: 'page' }, { view: 'routes' }), { op: 'query', scope: 'page', params: { view: 'favourites', favoriteId: 'item' } });
});

test('transient optimization numbers the full itinerary with unresolved slots and preserves authored labels', () => {
 const source = { items: [{id:'a',crystal:{rank:7}},{id:'missing',crystal:{rank:8}},{id:'c',crystal:{rank:9}}], points: [{id:'a',coordinates:[144,-37]},{id:'c',coordinates:[145,-38]}] };
 const result = mapboxOrderedRoutePoints(source,{orderedStopIds:['c','a']});
 assert.deepEqual(result.map(p=>[p.id,p.markerLabel]),[['c','1'],['a','3']]);
 source.points[0] = {...source.points[0],markerLabel:'Authored'} as any;
 assert.equal(mapboxOrderedRoutePoints(source,{orderedStopIds:['c','a']})[1].markerLabel,'Authored');
});
