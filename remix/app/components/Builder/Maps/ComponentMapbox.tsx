import React from 'react';
import { createPortal, flushSync } from 'react-dom';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { CHARACTER_HEADER, useCharacterScope } from '../../Characters/CharacterScope';
import { characterMediaUrl } from '../../Characters/characterMedia';
import { effectInput, effectSteps } from '../../Actions/effectTriggers';
import { ComponentLocalControl, NativeControlsEnabled } from '../NativeComponentControls';
import { ComponentDataScope, PAGE_QUERY } from '../ComponentSelect';
import { ComponentInstanceIdentity } from '../componentInstanceIdentity';
import { pickQuery, useKept, useThingSource } from '../liveComponent';
import { useRuntimeReading } from '../webpageRuntime';
import { collectionSource } from '../collectionSource';
import { MARKER_MEMO, resolveTemplate, templateQueryKeys, writtenRecord, type MarkerMemo } from '~/components/ComponentsLibrary/componentTemplate';
import { sameDrawing } from '~/components/ComponentsLibrary/templateRows';
import { loadMapbox } from './mapboxSdk';
import { mapboxPointsSource } from './mapboxSource';
import { activeMapboxNavigation, boundMapboxPadding, mapboxFavouritePoints, mapboxFitPadding, mapboxHeight, markerSelection, mapboxOrderedRoutePoints, mapboxOverlayArea, mapboxPaddingOffset, mapboxPoints, mapboxRoute, mapboxRouteSegments, mapboxStyle, publicMapboxToken, validCoordinates, type LngLat, type MapboxPoint } from './mapboxData';
import { mapboxPointKey, mapboxMarkerVisual, scaleMapboxMarker, updateMapboxOverlay, type MapboxOverlayData } from './mapboxOverlay';
import { groupMapboxMarkers, mapboxMarkerOrder, orderOverlapMarkers, overlapMemberOrder } from './mapboxGrouping';
import { createMapboxOverlap, overlapLabelStyles, overlapStyles, type MapboxOverlap, type ShownOverlap } from './mapboxOverlap';
import { mapboxMarkerScale, observeMapboxZoom } from './mapboxScale';
import { observeMapboxContainer } from './mapboxResize';

/** What the markers read besides their own point: the map's camera, and, for
 * marker blocks on a page, the page-state keys (null: they may read any). */
export type MarkerReads = { map: boolean; query?: Set<string> | null };

type MapProps = {
	markerContent?: React.ReactNode;
	/** Drawn inside the marker that stands for several (markerOverlap "group"). */
	overlapContent?: React.ReactNode;
	markerOverlap?: unknown;
	markerOverlapOrderPath?: unknown;
	markerOverlapLabels?: unknown;
	markerReads?: MarkerReads;
	markerGroupPath?: unknown;
	markerOrderPath?: unknown;
	markerScale?: unknown; markerScaleWithZoom?: unknown; markerScaleReferenceZoom?: unknown;
	vaultId?: unknown;
	styleUrl?: unknown;
	center?: unknown;
	zoom?: unknown;
	points?: unknown;
	pointsSource?: unknown;
	route?: unknown;
	routeColor?: unknown;
	routeSegments?: unknown;
	fitBounds?: unknown;
	fitPadding?: unknown;
	/** Kept clear by marker grids alone; the camera never reads it. */
	overlayPadding?: unknown;
	onMapClick?: unknown;
	height?: unknown;
	title?: unknown;
	favouritesSource?: unknown;
	routeSource?: unknown;
	showFavourites?: unknown;
	selectedFavouriteId?: unknown;
	selectedRoutePointId?: unknown;
	onSelectQuery?: unknown;
	onRouteSelectQuery?: unknown;
	onSelectQueryParams?: unknown;
	onRouteSelectQueryParams?: unknown;
	onSelectState?: unknown;
	onRouteSelectState?: unknown;
	queryScope?: unknown;
	focusPoint?: unknown;
	focusZoom?: unknown;
	transientRoute?: unknown;
	routeId?: unknown;
};

// The SDK positions the unscaled anchor. Its empty area can overlap another
// marker or the map after scaling. What the marker draws takes the pointer; a
// template that turns it off keeps it on its interaction targets.
// Mapbox GL writes an inline pointer-events: auto on the anchor, hence !important.
const markerHitTargets = `
	div[data-tt-map-point] { pointer-events: none !important; }
	:where(div[data-tt-map-point] > [data-tt-map-marker-visual] > *) { pointer-events: auto; }
	div[data-tt-map-point] :where(
		button, a[href], input, select, textarea, label, summary,
		audio[controls], video[controls], [data-tt-menu-slot="target"],
		[contenteditable]:not([contenteditable="false"]),
		[data-tt-action], [draggable="true"], [tabindex]:not([tabindex="-1"]),
		[role="button"], [role="link"], [role="menuitem"],
		:popover-open, dialog[open]
	) { pointer-events: auto; }
`;

const number = (value: unknown, min: number, max: number, fallback: number) =>
	typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;

const writtenSource = (value: unknown) => (value && typeof value === 'object' ? writtenRecord(value as Record<string, unknown>) : {});

/** One marker's scope. It stays the same object, and the marker as drawn, until
 * its own point, the map's scope or the camera it reads changes. */
function MapMarker({ scope, map, point, children }: { scope: Record<string, unknown>; map: Record<string, unknown>; point: Record<string, unknown>; children: React.ReactNode }) {
	// The map makes its points again whenever it draws.
	const kept = React.useRef(point);
	if (!sameDrawing(kept.current, point)) kept.current = point;
	const own = kept.current;
	const [memo] = React.useState<MarkerMemo>(() => ({ expressions: new WeakMap() }));
	const value = React.useMemo(() => ({ ...scope, [MARKER_MEMO]: memo, map, ...own }), [scope, memo, map, own]);
	return <ComponentDataScope.Provider value={value}>{children}</ComponentDataScope.Provider>;
}

type OverlapSets = { current: ShownOverlap[]; show: (sets: ShownOverlap[]) => void };
/** Follows the overlap sets apart from the map, so a new set while zooming
 * redraws neither the map component nor its markers. */
function OverlapSlots({ sets, children }: { sets: OverlapSets; children: (set: ShownOverlap) => React.ReactNode }) {
	const [shown, setShown] = React.useState(sets.current);
	React.useLayoutEffect(() => {
		sets.show = setShown;
		setShown(sets.current);
		return () => { sets.show = () => {}; };
	}, [sets]);
	return <>{shown.map(children)}</>;
}

export function ComponentMapbox(props: MapProps) {
	const user = useCurrentUser();
	// A changed account unmounts the old map before a new token can be requested.
	return <MapboxViewport key={user?.id || 'anonymous'} {...props} />;
}

function MapboxViewport({ vaultId, styleUrl, center, zoom, points, pointsSource, route, routeColor, routeSegments, fitBounds, fitPadding, overlayPadding, onMapClick, height, title, markerContent, overlapContent, markerOverlap, markerOverlapOrderPath, markerOverlapLabels, markerReads, markerGroupPath, markerOrderPath, markerScale, markerScaleWithZoom, markerScaleReferenceZoom,
	favouritesSource, routeSource, showFavourites, selectedFavouriteId, selectedRoutePointId,
	onSelectQuery, onRouteSelectQuery, onSelectQueryParams, onRouteSelectQueryParams, onSelectState, onRouteSelectState, queryScope, focusPoint, focusZoom, transientRoute, routeId }: MapProps) {
	const enabled = React.useContext(NativeControlsEnabled);
	const scope = React.useContext(ComponentDataScope);
	const instanceId = React.useId();
	const local = React.useContext(ComponentLocalControl);
	const sourceKeys = React.useMemo(() => templateQueryKeys([favouritesSource, routeSource, pointsSource]), [favouritesSource, routeSource, pointsSource]);
	const needsQuery = (keys: Set<string> | null | undefined) => keys === null || !!keys?.size;
	const runtime = useRuntimeReading(needsQuery(sourceKeys) || needsQuery(markerReads?.query) || !!onSelectQuery || !!onRouteSelectQuery);
	const markerKeys = (scope as Record<symbol, unknown>)[PAGE_QUERY] === true ? markerReads?.query : undefined;
	const markerQuery = useKept(markerKeys ? pickQuery(runtime.query, markerKeys) as Record<string, string> : {});
	const markerScope = React.useMemo(() => (markerKeys ? { ...scope, [PAGE_QUERY]: markerQuery } : scope), [scope, markerKeys, markerQuery]);
	const characterId = useCharacterScope()?.id;
	const composedMarkers = markerContent !== undefined && markerContent !== null;
	const [compositionReady, setCompositionReady] = React.useState(false);
	const sourcesEnabled = enabled && (!composedMarkers || compositionReady);
	const source = (value: unknown) => {
		try { return { binding: collectionSource(resolveTemplate(value, { ...scope, query: runtime.query })), error: '' }; }
		catch { return { binding: null, error: 'Map source configuration is invalid.' }; }
	};
	const favouriteConfig = source(favouritesSource), routeConfig = source(routeSource);
	const pointConfig = (() => {
		try { return { binding: mapboxPointsSource(pointsSource, { ...scope, query: runtime.query }), error: '' }; }
		catch { return { binding: null, error: 'Map points source configuration is invalid.' }; }
	})();
	const favouriteBinding = favouriteConfig.binding;
	const rawRouteBinding = routeConfig.binding;
	const routeBinding = rawRouteBinding && ('routeId' in rawRouteBinding.inputs) && !rawRouteBinding.inputs.routeId ? null : rawRouteBinding;
	const favourites = useThingSource({ source: favouriteBinding, cacheId: `map:favourites:${favouriteBinding?.action || ''}`, argValues: {}, interactive: sourcesEnabled, loadAllPages: true, resolvedInputs: true, written: writtenSource(favouritesSource) });
	const selectedRoute = useThingSource({ source: routeBinding, cacheId: `map:route:${routeBinding?.action || ''}`, argValues: {}, interactive: sourcesEnabled, loadAllPages: true, resolvedInputs: true, written: writtenSource(routeSource) });
	const extraPoints = useThingSource({ source: pointConfig.binding, cacheId: `map:points:${pointConfig.binding?.action || ''}`, argValues: {},
		interactive: sourcesEnabled, cursorPages: pointConfig.binding ?? undefined, resolvedInputs: true, written: writtenSource(pointsSource) });
	const host = React.useRef<HTMLDivElement>(null);
	const mapRef = React.useRef<any>(null);
	const glRef = React.useRef<any>(null);
	const pinsRef = React.useRef<any[]>([]);
	const markerHosts = React.useRef(new Map<string, HTMLElement>());
	const [portalHosts, setPortalHosts] = React.useState(new Map<string, HTMLElement>());
	const readyRef = React.useRef(false);
	const viewportRef = React.useRef<{ center: LngLat; zoom: number } | null>(null);
	const boundsKeyRef = React.useRef('');
	const focusRef = React.useRef({ value: focusPoint, zoom: focusZoom, key: '' });
	focusRef.current = { ...focusRef.current, value: focusPoint, zoom: focusZoom };
	const [error, setError] = React.useState('');
	// The pins follow the camera directly. React follows it only for markers
	// that read it, as a transition, so a pinch never waits for them.
	const readsMap = markerReads?.map !== false;
	const zoomRef = React.useRef(number(zoom, 0, 22, 11));
	const [shownZoom, setShownZoom] = React.useState(zoomRef.current);
	const markerMap = React.useMemo(() => ({ zoom: shownZoom, ...mapboxMarkerScale(markerScale, markerScaleWithZoom, markerScaleReferenceZoom, shownZoom) }), [shownZoom, markerScale, markerScaleWithZoom, markerScaleReferenceZoom]);
	const pinScaleRef = React.useRef(markerMap.markerScale);
	const groupsOverlaps = markerOverlap === 'group';
	const slotted = groupsOverlaps && overlapContent !== undefined && overlapContent !== null;
	const labelMode = groupsOverlaps && (markerOverlapLabels === 'hide' || markerOverlapLabels === 'place') ? markerOverlapLabels : null;
	const labelModeRef = React.useRef<'hide' | 'place' | null>(labelMode);
	labelModeRef.current = labelMode;
	const areaRef = React.useRef([overlayPadding, fitPadding]);
	areaRef.current = [overlayPadding, fitPadding];
	const slottedRef = React.useRef(slotted);
	slottedRef.current = slotted;
	const overlapRef = React.useRef<MapboxOverlap | null>(null);
	const [overlapSets] = React.useState<OverlapSets>(() => ({ current: [], show: () => {} }));
	const scaleAt = (at: number) => mapboxMarkerScale(markerScale, markerScaleWithZoom, markerScaleReferenceZoom, at).markerScale;
	const scaleAtRef = React.useRef(scaleAt);
	scaleAtRef.current = scaleAt;
	const scalePins = () => {
		const next = scaleAt(zoomRef.current);
		if (next === pinScaleRef.current) return;
		pinScaleRef.current = next;
		overlapRef.current?.refresh();
		for (const pin of pinsRef.current) { const anchor = pin.getElement?.(); if (anchor) scaleMapboxMarker(anchor, next); }
	};
	const onZoomRef = React.useRef<(zoom: number) => void>(() => {});
	onZoomRef.current = (next) => {
		zoomRef.current = next;
		scalePins();
		if (readsMap) React.startTransition(() => setShownZoom(next));
	};
	const id = typeof vaultId === 'string' ? vaultId.trim() : '';
	const style = mapboxStyle(styleUrl);
	const origin = validCoordinates(center) ? center : [144.9631, -37.8136] as LngLat;
	const scale = number(zoom, 0, 22, 11);
	const favouriteResult = favourites.scope.result as { items?: unknown } | undefined;
	const routeResult = selectedRoute.scope.result as { points?: unknown } | undefined;
	const navigation = activeMapboxNavigation(transientRoute, routeId ?? routeBinding?.inputs.routeId);
	const stops = mapboxOrderedRoutePoints(routeResult, navigation);
	const routePoints: MapboxPoint[] = stops.map((point, index) => ({ ...point, group: 'route', markerLabel: point.markerLabel ?? String(index + 1), color: '#c4513c', selected: point.id === selectedRoutePointId }));
	const favouritePoints = showFavourites === false || showFavourites === 'false' ? [] : mapboxFavouritePoints(favouriteResult?.items).map((point) => ({ ...point, selected: point.id === selectedFavouriteId }));
	const originalMarkers = [...favouritePoints, ...mapboxPoints(points), ...mapboxPoints(extraPoints.scope.result), ...routePoints];
	const associated = groupMapboxMarkers(originalMarkers, markerGroupPath);
	const markers = groupsOverlaps ? orderOverlapMarkers(associated, markerOverlapOrderPath) : associated;
	const line = mapboxRoute(navigation?.geometry ?? route);
	// This component renders often; large segment lists must not be reworked.
	const segments = React.useMemo(() => mapboxRouteSegments(routeSegments), [routeSegments]);
	const segmentsKey = React.useMemo(() => JSON.stringify(segments), [segments]);
	// Original rows belong to the authored portal scope. The SDK overlay only
	// needs normalized fields and should not refresh for unrelated row changes.
	const overlayPoint = ({ item: _item, markerGroup: _group, ...point }: MapboxPoint) => point;
	const authoredPoint = ({ overlapOrder: _order, ...point }: MapboxPoint) => overlayPoint(point);
	const dataKey = JSON.stringify({ points: markers.map(point => ({ ...overlayPoint(point), order: mapboxMarkerOrder(point, markerOrderPath) })), route: line, ...(typeof routeColor === 'string' ? { routeColor } : {}), center: origin, zoom: scale, fitBounds: fitBounds !== false, fitPadding: mapboxFitPadding(fitPadding), fitPoints: (routePoints.length ? routePoints : originalMarkers).filter(point => point.fitBounds !== false).map(overlayPoint), ...(routePoints.length || navigation ? { lineColor: '#c4513c' } : {}) });
	// The load callback always reads the newest data, even if props change while the SDK loads.
	const data = React.useMemo<MapboxOverlayData>(() => ({ ...JSON.parse(dataKey), ...(segments.length ? { routeSegments: segments } : {}) }), [dataKey, segments]);
	const dataRef = React.useRef(data);
	dataRef.current = data;
	const label = typeof title === 'string' && title.trim() ? title : 'Map';
	const onSelectRef = React.useRef<(point: MapboxPoint) => void>(() => {});
	onSelectRef.current = (point) => {
		const selection = markerSelection(point, { onSelectState, onRouteSelectState, onSelectQuery, onRouteSelectQuery, onSelectQueryParams, onRouteSelectQueryParams, queryScope }, runtime.query);
		if (selection) local?.(selection);
	};
	const onMapClickRef = React.useRef<() => void>(() => {});
	onMapClickRef.current = () => {
		const steps = effectSteps(onMapClick, 'key'); // the visitor's own gesture
		if (steps.length) local?.(effectInput(steps), host.current);
	};
	const applyData = () => {
		if (!readyRef.current || !mapRef.current || !glRef.current || !host.current) return;
		const document = host.current.ownerDocument;
		const data = dataRef.current;
		const hosts = new Map<string, HTMLElement>();
		if (composedMarkers) for (const point of data.points) {
			const key = mapboxPointKey(point);
			hosts.set(key, markerHosts.current.get(key) ?? document.createElement('div'));
		}
		markerHosts.current = hosts;
		const visualHosts = new Map([...hosts].map(([key, anchor]) => [key, mapboxMarkerVisual(anchor)]));
		setPortalHosts(previous => previous.size === visualHosts.size && [...visualHosts].every(([key, visual]) => previous.get(key) === visual) ? previous : visualHosts);
		if (!groupsOverlaps) { overlapRef.current?.destroy(); overlapRef.current = null; }
		const element = host.current;
		const readVariable = (name: string) => document.defaultView?.getComputedStyle(element).getPropertyValue(name) ?? '';
		const boundsKey = JSON.stringify({ points: (data.fitPoints ?? data.points).map((point) => point.coordinates), route: data.route, segments: data.routeSegments?.map(segment => segment.route), fit: data.fitBounds, padding: data.fitPadding });
		pinsRef.current = updateMapboxOverlay(mapRef.current, glRef.current, pinsRef.current, { ...data, readVariable, markerScale: pinScaleRef.current, characterId, document, markerElements: hosts, fitBounds: data.fitBounds && boundsKey !== boundsKeyRef.current, onSelect: (point) => onSelectRef.current(point) });
		boundsKeyRef.current = boundsKey;
		const padding = () => boundMapboxPadding(dataRef.current.fitPadding ?? mapboxFitPadding(undefined), element.clientWidth, element.clientHeight);
		if (groupsOverlaps) {
			const map = mapRef.current;
			overlapRef.current ??= createMapboxOverlap({
				map, gl: glRef.current, scale: (at = map.getZoom?.() ?? zoomRef.current) => scaleAtRef.current(at),
				padding,
				area: () => mapboxOverlayArea(areaRef.current[0], areaRef.current[1], element.clientWidth, element.clientHeight),
				slotted: () => slottedRef.current,
				labels: () => labelModeRef.current,
				// At once, so a fixed marker is measured with its own content. The empty
				// list also comes from an effect's cleanup, where React cannot flush.
				onChange: (sets) => { overlapSets.current = sets; if (sets.length) flushSync(() => overlapSets.show(sets)); else overlapSets.show(sets); }
			});
			overlapRef.current.update(data.points.map((point, index) => ({ key: mapboxPointKey(point), pin: pinsRef.current[index], selected: point.selected || point.markerGroup?.selected, order: point.overlapOrder })));
		}
		const prior = viewportRef.current;
		if ((!data.fitBounds || (!data.points.length && !data.route && !data.routeSegments)) &&
			(!prior || prior.zoom !== data.zoom || prior.center[0] !== data.center[0] || prior.center[1] !== data.center[1])) {
			mapRef.current.jumpTo({ center: data.center, zoom: data.zoom });
		}
		viewportRef.current = { center: data.center, zoom: data.zoom };
		const focus = focusRef.current;
		const focusKey = JSON.stringify([focus.value, focus.zoom]);
		if (validCoordinates(focus.value) && focus.key !== focusKey) {
			const camera = { center: focus.value, zoom: number(focus.zoom, 0, 22, 15) }, offset = mapboxPaddingOffset(padding());
			// jumpTo takes no offset, and a padding given to it would stay on the map.
			if (offset[0] || offset[1]) mapRef.current.easeTo({ ...camera, offset, duration: 0 });
			else mapRef.current.jumpTo(camera);
		}
		focusRef.current.key = focusKey;
	};
	const applyDataRef = React.useRef(applyData);
	applyDataRef.current = applyData;

	React.useEffect(() => {
		if (!enabled || !id || !host.current) return;
		const abort = new AbortController();
		let live = true;
		let stopObservingResize = () => {};
		let stopObservingZoom = () => {};
		setError('');
		void (async () => {
			try {
				if (composedMarkers) {
					try {
						await requireThingtimeCapability('api.webpages-resolve', '1.10.0');
						await requireThingtimeCapability('api.actions-run', '1.39.0');
					}
					catch {
						if (live) setError('This Thingtime origin does not support authored map markers.');
						return;
					}
					if (!live) return;
					setCompositionReady(true);
				}
				await requireThingtimeCapability('api.maps', '1.2.0');
				if (!live) return;
				const response = await fetch('/api/v1/maps', {
					method: 'POST', credentials: 'same-origin', cache: 'no-store',
					headers: { 'Content-Type': 'application/json', ...(characterId ? { [CHARACTER_HEADER]: characterId } : {}) },
					body: JSON.stringify({ operation: 'browser-config', vaultId: id }), signal: abort.signal
				});
				if (!response.ok) throw new Error('Map configuration is unavailable.');
				const config = await response.json();
				const publicToken = config?.ok ? publicMapboxToken(config) : null;
				if (!publicToken) throw new Error('Map configuration is unavailable.');
				if (!live || !host.current) return;
				const gl = await loadMapbox(host.current.ownerDocument);
				if (!live || !host.current) return;
				const current = dataRef.current;
				const map = new gl.Map({
					container: host.current, accessToken: publicToken, style,
					center: current.center, zoom: current.zoom, attributionControl: true
				});
				mapRef.current = map;
				glRef.current = gl;
				const view = host.current.ownerDocument.defaultView;
				if (view) stopObservingZoom = observeMapboxZoom(map, view, (next) => onZoomRef.current(next));
				stopObservingResize = observeMapboxContainer(host.current, map);
				viewportRef.current = { center: current.center, zoom: current.zoom };
				map.addControl(new gl.NavigationControl({ showCompass: false }), 'top-right');
				map.on('load', () => {
					if (!live) return;
					readyRef.current = true;
					setError('');
					applyDataRef.current();
				});
				// A press on a marker reaches the map too; it selects, it does not dismiss.
				// The path is fixed when the press starts: selecting may already have
				// redrawn the marker and detached the pressed element.
				map.on('click', (event: { originalEvent?: Event }) => {
					const onMarker = event.originalEvent?.composedPath().some((node) => (node as Partial<Element>).hasAttribute?.('data-tt-map-point') || (node as Partial<Element>).hasAttribute?.('data-tt-map-overlap'));
					if (live && !onMarker) onMapClickRef.current();
				});
				map.on('error', () => { if (live) setError('Map tiles could not load.'); });
			} catch {
				if (live) setError('Map could not load. Check the vault connection and this page’s access.');
			}
		})();
		return () => {
			live = false;
			abort.abort();
			stopObservingResize();
			stopObservingZoom();
			readyRef.current = false;
			overlapRef.current?.destroy();
			overlapRef.current = null;
			for (const pin of pinsRef.current) pin.remove();
			pinsRef.current = [];
			markerHosts.current.clear();
			setPortalHosts(new Map());
			mapRef.current?.remove();
			mapRef.current = null;
			glRef.current = null;
			viewportRef.current = null;
			boundsKeyRef.current = '';
			focusRef.current.key = '';
		};
	}, [enabled, id, style, characterId, composedMarkers]);

	React.useEffect(() => { applyDataRef.current(); }, [dataKey, segmentsKey, composedMarkers, groupsOverlaps, labelMode]);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- the camera itself calls scalePins
	React.useLayoutEffect(scalePins, [markerScale, markerScaleWithZoom, markerScaleReferenceZoom]);
	const overlayKey = JSON.stringify(overlayPadding);
	React.useEffect(() => { overlapRef.current?.refresh(); }, [overlayKey]);
	// The fixed markers' template or the page state it reads changed.
	React.useEffect(() => { overlapRef.current?.remeasure(); }, [overlapContent, markerScope]);
	// Markers that start to read the camera begin where it is now.
	React.useLayoutEffect(() => { if (readsMap) setShownZoom(zoomRef.current); }, [readsMap]);
	const focusKey = JSON.stringify(focusPoint);
	React.useEffect(() => {
		applyDataRef.current();
		// eslint-disable-next-line react-hooks/exhaustive-deps -- serialized coordinate tuple
	}, [focusKey, focusZoom]);

	const markerPoint = (point: MapboxPoint) => {
		const representative = point.markerGroup?.members[0].point ?? point;
		const boundPoint = { ...authoredPoint(representative), ...(point.appearance ? { appearance: { ...point.appearance, avatarSrc: characterMediaUrl(point.appearance.avatarSrc, characterId) ?? '' } } : {}) };
		return { markerGroup: point.markerGroup ?? null, point: boundPoint, item: point.item ?? boundPoint };
	};
	const pointByKey = new Map(slotted ? markers.map((point) => [mapboxPointKey(point), point]) : []);
	/** The fixed marker reads as a group of the markers it stands for. */
	const overlapPoint = (set: ShownOverlap) => {
		const points = set.members.flatMap((key) => pointByKey.get(key) ?? []);
		if (!points.length) return null;
		const members = points.map(markerPoint);
		const rows = points.flatMap((point, index) => point.markerGroup?.members ?? [{ point: members[index].point, item: members[index].item }]);
		const compare = overlapMemberOrder(markerOverlapOrderPath);
		if (compare) rows.sort(compare);
		return { point: members[0].point, item: members[0].item, markerGroup: { key: set.key, count: members.length, selected: points.some((point) => point.selected), members, rows, first: members[0], last: members[members.length - 1] } };
	};

	if (!enabled) return <div><p role="note">{label} is available on the interactive page.</p>{composedMarkers ? <div aria-label="Map marker template"><ComponentInstanceIdentity.Provider value={instanceId}>{markerContent}</ComponentInstanceIdentity.Provider></div> : null}</div>;
	if (!id) return <p role="note">Choose a Mapbox vault connection to display the map.</p>;
	const sourceError = favouriteConfig.error || routeConfig.error || pointConfig.error || favourites.scope.error || selectedRoute.scope.error ||
		(pointConfig.binding?.showError !== false && extraPoints.scope.error);
	return <div style={{ width: '100%', minWidth: 0, ...(height === '100%' ? { height: '100%' } : {}) }}>
		<style>{markerHitTargets}{groupsOverlaps ? overlapStyles : null}{labelMode ? overlapLabelStyles : null}</style>
		{error ? <p role="alert" style={{ color: 'var(--tt-muted, #5a5a66)' }}>{error}</p> : null}
		{sourceError ? <p role="alert">Map records could not refresh. {sourceError}</p> : null}
		<div ref={host} role="region" aria-label={label} tabIndex={0}
			style={{ width: '100%', height: mapboxHeight(height), minWidth: 0, borderRadius: 'var(--tt-radius-md, 12px)', overflow: 'hidden', border: '1px solid var(--tt-border, #e0e0e0)' }} />
		{composedMarkers && markers.map(point => {
			const key = mapboxPointKey(point), target = portalHosts.get(key);
			if (!target) return null;
			return createPortal(<ComponentInstanceIdentity.Provider value={`${instanceId}:${key}`}><MapMarker scope={markerScope} map={markerMap} point={markerPoint(point)}>{markerContent}</MapMarker></ComponentInstanceIdentity.Provider>, target, key);
		})}
		{slotted ? <OverlapSlots sets={overlapSets}>{(set) => {
			const point = overlapPoint(set);
			return point && createPortal(<ComponentInstanceIdentity.Provider value={`${instanceId}:overlap:${set.key}`}><MapMarker scope={markerScope} map={markerMap} point={point}>{overlapContent}</MapMarker></ComponentInstanceIdentity.Provider>, set.host, set.key);
		}}</OverlapSlots> : null}
	</div>;
}
