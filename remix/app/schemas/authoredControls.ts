import { parseSourceInputArgument } from './sourceInputs';

export const COMPONENT_ARGUMENT_BINDING_REQUIREMENTS = {
	'api.things': '1.62.0',
	'api.things-update': '1.27.0',
	'api.webpages-resolve': '1.19.0'
} as const;

export const AUTHORED_CONTROL_REQUIREMENTS = {
	'api.things': '1.50.0',
	'api.things-update': '1.19.0',
	'api.webpages-resolve': '1.12.0',
	'api.actions-run': '1.41.0'
} as const;

export const MAP_POINTS_SOURCE_REQUIREMENTS = {
	'api.things': '1.56.0',
	'api.things-update': '1.22.0',
	'api.webpages-resolve': '1.14.0',
	'api.actions-run': '1.44.0'
} as const;

export const PASSIVE_SOURCE_REQUIREMENTS = {
	'api.things': '1.57.0',
	'api.things-update': '1.23.0',
	'api.webpages-resolve': '1.15.0'
} as const;

export const SOURCE_INPUT_REFERENCE_REQUIREMENTS = {
	'api.things': '1.60.0',
	'api.things-update': '1.25.0',
	'api.webpages-resolve': '1.17.0'
} as const;

function hasAuthoredNode(value: unknown, matches: (node: Record<string, unknown>) => boolean): boolean {
	const pending = [value];
	const seen = new WeakSet<object>();
	while (pending.length) {
		const node = pending.pop();
		if (!node || typeof node !== 'object' || seen.has(node)) continue;
		seen.add(node);
		if (!Array.isArray(node) && matches(node as Record<string, unknown>)) return true;
		for (const child of Object.values(node)) pending.push(child);
	}
	return false;
}

/** tt-mapbox markerOverlap, its part "overlap" and the expression ranges.
 * Older writers refuse the last two; older runtimes draw the part in every marker. */
export const MARKER_OVERLAP_REQUIREMENTS = {
	'api.things': '1.88.0',
	'api.things-update': '1.47.0',
	'api.webpages-resolve': '1.39.0'
} as const;
export function usesMarkerOverlap(value: unknown): boolean {
	return hasAuthoredNode(value, ({ tag, chakra, props, part, ttExpr }) => part === 'overlap' ||
		(Array.isArray(ttExpr) && ttExpr[0] === 'ranges') ||
		((tag === 'tt-mapbox' || chakra === 'Mapbox') && !!props && typeof props === 'object' && 'markerOverlap' in props));
}

/** The runtime that knows the grid order and the labels of markerOverlap; an
 * older one keeps the point order and shows every label. */
export const MARKER_OVERLAP_ORDER_REQUIREMENTS = { 'api.webpages-resolve': '1.41.0' } as const;
export function usesMarkerOverlapOrder(value: unknown): boolean {
	return hasAuthoredNode(value, ({ tag, chakra, props }) => (tag === 'tt-mapbox' || chakra === 'Mapbox') && !!props && typeof props === 'object' &&
		('markerOverlapOrderPath' in props || 'markerOverlapLabels' in props));
}

/** The runtime that places labels (markerOverlapLabels "place"); an older one
 * draws every label where the page put it. */
export const MARKER_LABEL_PLACE_REQUIREMENTS = { 'api.webpages-resolve': '1.50.0' } as const;
export function usesMarkerLabelPlace(value: unknown): boolean {
	return hasAuthoredNode(value, ({ tag, chakra, props }) => (tag === 'tt-mapbox' || chakra === 'Mapbox') && !!props && typeof props === 'object' && (props as Record<string, unknown>).markerOverlapLabels === 'place');
}

/** The runtime that knows tt-mapbox overlayPadding; an older one keeps marker
 * grids inside fitPadding. */
export const OVERLAY_PADDING_REQUIREMENTS = { 'api.webpages-resolve': '1.48.0' } as const;
export function usesOverlayPadding(value: unknown): boolean {
	return hasAuthoredNode(value, ({ tag, chakra, props }) => (tag === 'tt-mapbox' || chakra === 'Mapbox') && !!props && typeof props === 'object' && 'overlayPadding' in props);
}

/** Older writers drop a Webpage's viewport field without an error. */
export const APP_VIEWPORT_REQUIREMENTS = { 'api.things': '1.83.0', 'api.things-update': '1.43.0' } as const;

/** The runtime that draws app pages and knows tt-mapbox fitPadding and
 * onMapClick; an older one ignores all three. */
export const APP_PAGE_RUNTIME_REQUIREMENTS = { 'api.webpages-resolve': '1.34.0' } as const;
export function usesAppPageRuntime(value: unknown): boolean {
	return hasAuthoredNode(value, ({ viewport, tag, chakra, props }) => viewport === 'app' ||
		((tag === 'tt-mapbox' || chakra === 'Mapbox') && !!props && typeof props === 'object' && ('fitPadding' in props || 'onMapClick' in props)));
}

/** Compatibility discovery only. Stored composition still owns access. */
export function usesAuthoredControls(value: unknown): boolean {
	return hasAuthoredNode(value, ({ tag, chakra, props, inputs }) => {
		if (tag === 'tt-rich-text' || tag === 'tt-menu') return true;
		if ((tag === 'tt-mapbox' || chakra === 'Mapbox') && props && typeof props === 'object' &&
			['markerScale', 'markerScaleWithZoom', 'markerScaleReferenceZoom', 'markerGroupPath', 'markerOrderPath', 'routeColor', 'routeSegments'].some(key => key in props)) return true;
		return Array.isArray(inputs) && inputs.length > 16;
	});
}

export function usesMapPointsSource(value: unknown): boolean {
	return hasAuthoredNode(value, ({ tag, props }) => tag === 'tt-mapbox' && !!props && typeof props === 'object' &&
		(props as Record<string, unknown>).pointsSource != null);
}

export function usesPassiveSource(value: unknown): boolean {
	return hasAuthoredNode(value, ({ type, source }) => typeof type === 'string' && type !== 'component' &&
		!!source && typeof source === 'object' && (source as Record<string, unknown>).passive === true);
}

export const PAGE_COLLECTION_REQUIREMENTS = {
	'api.things': '1.58.0',
	'api.things-update': '1.24.0',
	'api.webpages-resolve': '1.16.0',
	'api.actions-run': '1.46.0'
} as const;

export function usesPageCollections(value: unknown): boolean {
	return hasAuthoredNode(value, ({ source, props, ttEach, ttIf, condition, op, ownedFolderId }) =>
		(!!source && typeof source === 'object' && 'collection' in source) ||
		(!!props && typeof props === 'object' && ('data-tt-modifier-action-inputs' in props || 'data-tt-action-batch' in props || 'itemsKeyArg' in props)) ||
		(!!ttEach && typeof ttEach === 'object' && 'keyArg' in ttEach) ||
		([ttIf, condition].some(value => !!value && typeof value === 'object' && 'valueArg' in value)) ||
		(op === 'things.get' && ownedFolderId !== undefined));
}

/** folderId on a things.search step. Older servers drop it without a word, and
 * the saved search would then cover more than its author wrote. */
export const FOLDER_SEARCH_REQUIREMENTS = {
	'api.things': '1.85.0',
	'api.things-update': '1.45.0'
} as const;

export const usesFolderSearch = (crystal: unknown): boolean =>
	hasAuthoredNode((crystal as Record<string, unknown> | null | undefined)?.steps, ({ op, folderId }) => op === 'things.search' && !!folderId);

/** Keyed/windowed ttEach, before/after pagers, virtualize, $ui scroll/focus/
 * batch, per-item state, query merge and component-block reveal props
 * (docs/builder-lists-and-scrolling.md). */
export const LIST_WINDOW_REQUIREMENTS = {
	'api.things': '1.73.0',
	'api.things-update': '1.33.0',
	'api.webpages-resolve': '1.22.0'
} as const;

const LIST_WINDOW_SPEC_KEYS = ['keyField', 'key', 'maxArg', 'offset', 'offsetArg', 'pageArg', 'before', 'after', 'virtualize'];
const LIST_UI_OPS = new Set(['scroll', 'scrollTo', 'focus', 'batch']);
const LOCAL_STATE_OPS = new Set(['set', 'toggle', 'increment', 'cycle', 'patch', 'reset']);

export function usesListWindows(value: unknown): boolean {
	return hasAuthoredNode(value, (node) => {
		const each = node.ttEach;
		if (each && typeof each === 'object' && LIST_WINDOW_SPEC_KEYS.some((key) => key in (each as Record<string, unknown>))) return true;
		if (LIST_UI_OPS.has(String(node.op)) || ('item' in node && LOCAL_STATE_OPS.has(String(node.op))) || (node.op === 'query' && node.merge === true)) return true;
		// A Builder element/collection block or a component block with reveal props.
		const props = node.props;
		if (node.type === 'component' && props && typeof props === 'object') return true;
		if (node.type === 'collection' && props && typeof props === 'object' && ['keyField', 'maxArg', 'offset', 'offsetArg', 'pageArg'].some((key) => key in (props as Record<string, unknown>))) return true;
		return false;
	});
}

/** Child templates (ttTemplates/ttUse/ttSlot), ttExpr/ttLet, tt-effect, $ui
 * blur/media/dialog/download, persisted page state and tt-style conditions or
 * keyframes (docs/builder-react-parity.md). */
export const BUILDER_PARITY_REQUIREMENTS = {
	'api.things': '1.74.0',
	'api.things-update': '1.34.0',
	'api.webpages-resolve': '1.23.0'
} as const;

const PARITY_WRAPPERS = ['ttTemplates', 'ttUse', 'ttSlot', 'ttExpr', 'ttLet'];
const PARITY_UI_OPS = new Set(['blur', 'media', 'dialog', 'download']);
const PARITY_STYLE_KEYS = ['minWidth', 'containerMinWidth', 'containerMaxWidth', 'colorScheme', 'reducedMotion'];
const PARITY_INPUTS = /"op"\s*:\s*"(?:blur|media|dialog|download)"|"persist"\s*:/;

export function usesBuilderParity(value: unknown): boolean {
	return hasAuthoredNode(value, (node) => {
		if (PARITY_WRAPPERS.some((key) => key in node)) return true;
		if (node.ttIf && typeof node.ttIf === 'object' && 'expr' in (node.ttIf as Record<string, unknown>)) return true;
		if (node.tag === 'tt-effect') return true;
		if (typeof node.op === 'string' && (PARITY_UI_OPS.has(node.op) || 'persist' in node)) return true;
		if (typeof node.selector === 'string' && PARITY_STYLE_KEYS.some((key) => key in node)) return true;
		const props = node.props && typeof node.props === 'object' ? (node.props as Record<string, unknown>) : null;
		if (!props) return false;
		if (node.tag === 'tt-style' && ('keyframes' in props || 'container' in props)) return true;
		if (node.tag === 'tt-dialog' && ('id' in props || 'trigger' in props)) return true;
		const inputs = props['data-tt-action-inputs'];
		return typeof inputs === 'string' && PARITY_INPUTS.test(inputs);
	});
}

/** Focus, blur and scroll tt-effect triggers. Older runtimes do not know
 * these `on` values and would treat them as mount. */
export const EFFECT_POINTER_REQUIREMENTS = {
	'api.webpages-resolve': '1.32.0'
} as const;

const EFFECT_POINTER_ONS = new Set(['focus', 'blur', 'scroll']);

export function usesEffectPointerTriggers(value: unknown): boolean {
	return hasAuthoredNode(value, (node) => {
		if (node.tag !== 'tt-effect' || !node.props || typeof node.props !== 'object') return false;
		return EFFECT_POINTER_ONS.has(String((node.props as Record<string, unknown>).on));
	});
}

/** Component → blocks expansion of the React-parity operators: element
 * blocks with value (text runs), part (ttEach before/after/empty, tt-dialog
 * trigger/close) and wrap (ttUse/ttSlot/ttLet), and tt-effect / tt-dialog
 * element blocks. Older writers drop these fields and older runtimes would
 * draw them differently, so saving them needs these versions. */
export const EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS = {
	'api.things': '1.76.0',
	'api.things-update': '1.36.0',
	'api.webpages-resolve': '1.29.0'
} as const;

// Component arguments that hold any Thing value: an argument descriptor with
// no input hint or a Thing/list default, and block args holding a Thing or a
// list. Older writers refuse them (they took only text, numbers and yes/no).
export const THING_ARGUMENT_REQUIREMENTS = {
	'api.things': '1.81.0',
	'api.things-update': '1.41.0'
} as const;

const isThingArgValue = (value: unknown) => !!value && typeof value === 'object';
export function usesThingArguments(value: unknown): boolean {
	return hasAuthoredNode(value, (node) => {
		const args = node.args;
		if (Array.isArray(args)) return args.some((spec) => !!spec && typeof spec === 'object' && (typeof (spec as Record<string, unknown>).type !== 'string' || isThingArgValue((spec as Record<string, unknown>).default)));
		return !!args && typeof args === 'object' && Object.values(args).some(isThingArgValue);
	});
}

export function usesExpandedTemplateBlocks(value: unknown): boolean {
	return hasAuthoredNode(value, (node) => node.type === 'element' || node.type === 'collection' || node.type === 'condition'
		? node.value !== undefined || node.part !== undefined || node.wrap !== undefined || node.tag === 'tt-effect' || node.tag === 'tt-dialog'
		: false);
}

export function usesSourceInputReferences(value: unknown): boolean {
	return hasAuthoredNode(value, ({ source }) => {
		if (!source || typeof source !== 'object' || !('action' in source) || typeof source.action !== 'string' || !('inputs' in source)) return false;
		const { inputs } = source;
		return !!inputs && typeof inputs === 'object' && !Array.isArray(inputs) &&
			Object.values(inputs).some(parseSourceInputArgument);
	});
}

export function usesComponentArgumentBindings(value: unknown): boolean {
	return hasAuthoredNode(value, ({ type, argBindings }) => typeof type === 'string' && !!argBindings &&
		typeof argBindings === 'object' && !Array.isArray(argBindings) && Object.keys(argBindings).length > 0);
}
