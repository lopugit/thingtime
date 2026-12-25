import { formatByteSize } from '../../utils/formatByteSize';
import { formatElapsedTime } from './elapsedTime';
import { copiedMediaRefs, mapResolvedCopiedMedia } from '../Sharing/copiedMediaRefs';
import { DEFAULT_FEATURE_LIMITS, isUnlimited, tighterLimit, type FeatureLimits, type LimitValue } from '../../api/utils/subscriptions/featureLimits';
import { BROWSER_HOLD_MS, createWorkGuard, type WorkGuard } from '../../utils/workGuard';
import { listLength, selectListItems } from './listSelection';
import { listKeys, listWindow, paginates, virtualOptionsOf, type VirtualOptions } from './listWindow';
import { itemStateOf, listIdOf, markRow, readValue, restoreRowKeys, rowDeps, rowKeysOf, sameDeps, templateReads, type RowEntry, type RowOwner, type RowTable, type TemplateRowCache } from './templateRows';
import { TTLET_NAME, TTLET_RESERVED, TemplateExpressionError, memoisedExpression, templateExpressions, type ExpressionMemo } from './templateExpressions';
import { isBooleanHtmlProp } from '../Kinds/htmlRenderPolicy';

export { TemplateRowCache, rowKeyOf, rowItemKeyOf, shareUnchanged } from './templateRows';

// Arg-template resolver for component things. A component's crystal.render is
// an HtmlThingNode/ChakraThingNode TEMPLATE: plain nodes plus tiny wrapper
// objects (ttArg / ttMap / ttIf / ttMerge / ttRepeat / ttEach / ttFormat /
// ttExpr / ttLet — templateExpressions.ts / ttTemplates / ttUse / ttSlot —
// child templates, below) and
// '{argName}' string tokens, resolved here against the tester's current args
// BEFORE the tree is drawn through the sanitising allowlist renderers. The
// canonical semantics twin used to live at scripts/components-db/lib/resolve.mjs
// (the catalog generator, now in the public thingtime-components repo) — keep
// them identical when that generator is updated.
//
// The scope is a plain object. Args stay flat scalars, but a builder page can
// bind a component block to an action ("source") and the page runtime then
// adds NESTED values — `result` (the action's result), `viewer`, `state`,
// `last`, `query` — so tokens and wrappers accept dotted paths ('{result.name}',
// { ttEach: { arg: 'result.items', … } }). Path lookups walk OWN properties
// only, so no template can reach Object.prototype through a scope key.

// SIZE. How many values, characters and list items a component may draw is a
// subscription-tier setting (renderedValues, renderedChars, listItems,
// repeatItems in api/utils/subscriptions/featureLimits.ts) and every tier is
// unlimited. A finite setting is metered by occurrence: keys and shared strings
// count each time, because JSON.stringify copies them out each time.
//
// SPEED. Drawing is progressive instead of capped. A live surface resolves about
// one DRAW_SLICE of values straight away; a list that reaches the end of it
// hands back a DeferredList, whose remaining rows all follow in idle-time steps
// through one page-wide queue (Kinds/ProgressiveRows.tsx), so the first screen
// is quick and the whole list still ends up on the page for find-in-page. Nothing
// is dropped. The slice is a processing batch, not a limit on content: a
// component that fits in it resolves in one go to exactly the tree it always did.
//
// RUNAWAYS. Anyone signed in can publish a component, and nested repeats can ask
// for 24^11 values in a few hundred bytes. Where work cannot be deferred (props,
// Action inputs, server discovery) a time and memory guard stops it.
export const DRAW_SLICE = 4000;
// Text a thumbnail shows. The component's own page always shows all of it.
const PREVIEW_CHARS = 256 * 1024;
// Short lists finish with their row even when the slice has just run out, so a
// row of chips never pops in after its card.
const SHORT_LIST = 24;

const CAROUSEL = 'tt-carousel';
// Parents whose rows may arrive later, and the element that can hold their
// place. Everything else (options, cells, SVG, inline text) draws in one go.
const DEFERRABLE_PARENTS: Record<string, 'div' | 'li' | 'tr'> = {
	...Object.fromEntries(['div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'nav', 'figure', 'fieldset', 'blockquote', 'dl', 'li', 'td', 'details', 'tt-style', 'tt-form', 'tt-drag', 'tt-drop', 'tt-dialog'].map((tag) => [tag, 'div' as const])),
	[CAROUSEL]: 'div', 'chakra:Carousel': 'div', ul: 'li', ol: 'li', tbody: 'tr',
	'chakra:Box': 'div', 'chakra:Flex': 'div', 'chakra:Grid': 'div', 'chakra:SimpleGrid': 'div', 'chakra:Container': 'div', 'chakra:Card': 'div', 'chakra:CardBody': 'div', 'chakra:Style': 'div',
	'chakra:UnorderedList': 'li', 'chakra:OrderedList': 'li', 'chakra:List': 'li', 'chakra:Tbody': 'tr'
};

export const listPlaceholder = (parentTag: string): 'div' | 'li' | 'tr' | undefined => DEFERRABLE_PARENTS[parentTag];

let deferredLists = 0;
/** Rows of a list that have not been resolved yet. Only the resolver can make
 * one, so stored markup cannot forge it. */
export class DeferredList {
	constructor(
		readonly count: number,
		readonly placeholder: 'div' | 'li' | 'tr',
		/** Values one row usually takes, for choosing how many to add at once. */
		readonly rowCost: number,
		/** Throws WorkGuardError when one row holds the tab, unless patient. */
		readonly row: (index: number, patient?: boolean) => unknown,
		/** Each row's React key (its item's identity), when the list is keyed. */
		readonly keys?: readonly (string | undefined)[],
		/** Windowed rendering: only rows near the screen are mounted. */
		readonly virtual?: VirtualOptions | null,
		/** Rows already resolved, from index 0: drawn at once, in the same keyed
		 * container as the rest (see resolveRows). */
		readonly ready?: readonly unknown[]
	) {}
	readonly id = ++deferredLists;
}
export const DEFERRED_LIST_TAG = 'tt-deferred-list';
export const deferredListOf = (node: unknown): DeferredList | null => {
	const list = isPlainObject(node) && node.tag === DEFERRED_LIST_TAG && isPlainObject(node.props) ? node.props.list : null;
	return list instanceof DeferredList ? list : null;
};

/** The names a tt-mapbox gives each marker (ComponentMapbox). Its children read
 * them per point, so everywhere else they are unbound: an outer `item` or an
 * argument called `point` is never the marker's. */
const MARKER_NAMES = ['point', 'item', 'markerGroup', 'map'] as const;
/** What one marker keeps between its draws: its expressions' results, and what
 * it last drew with every value it read for that. */
export type MarkerMemo = { expressions: ExpressionMemo; drawn?: { children: object; deps: unknown[]; output: unknown } };
/** Holds a marker's MarkerMemo in its scope (ComponentMapbox makes it, so it goes
 * with the marker). A symbol: it travels with copies of the scope, and no
 * template path can name it. */
export const MARKER_MEMO = Symbol('marker memo');
export const isMapNode = (node: Record<string, unknown>): boolean => typeof node.tag === 'string' && node.tag.toLowerCase() === 'tt-mapbox';
export const markerScope = (scope: ComponentScope, point: ComponentScope = {}): ComponentScope => {
	const inner: ComponentScope = { ...scope, ...Object.fromEntries(MARKER_NAMES.map((name) => [name, point[name]])) };
	// Slot content drawn in here reads its caller's scope, with this point.
	const closure = hidden<SlotClosure>(scope, SLOTS);
	return closure ? withHidden(inner, [[SLOTS, { ...closure, scope: markerScope(closure.scope, point) } satisfies SlotClosure]]) : inner;
};

/** A map's children, resolved once per point when that marker draws. Only the
 * resolver can make one, so stored markup cannot forge it. */
export class MarkerTemplate {
	constructor(
		/** `key` names the marker, so drawing it again replaces its own count.
		 * Throws WorkGuardError when the map's markers hold the tab, unless patient. */
		readonly draw: (point: ComponentScope, key: string, patient?: boolean) => unknown,
		/** The marker is gone: give back what it used of a finite tier budget. */
		readonly release: (key: string) => void,
		/** Whether a marker has to follow the map's zoom (markerReadsMap). */
		readonly readsMap: boolean
	) {}
}
/** What a map's children become: a MarkerTemplate ('point'), the tree with no
 * point to read ('none': discovery, plain text), or the data an Action sends. */
type MarkerMode = 'point' | 'none' | 'sent';
const MARKER_TEMPLATE_TAG = 'tt-marker-template';
const mapTemplateOf = (node: unknown, name: 'template' | 'overlap'): MarkerTemplate | null => {
	const template = isPlainObject(node) && node.tag === MARKER_TEMPLATE_TAG && isPlainObject(node.props) ? node.props[name] : null;
	return template instanceof MarkerTemplate ? template : null;
};
export const markerTemplateOf = (node: unknown): MarkerTemplate | null => mapTemplateOf(node, 'template');
/** What the map draws in the one marker that stands for several (markerOverlap). */
export const overlapTemplateOf = (node: unknown): MarkerTemplate | null => mapTemplateOf(node, 'overlap');
/** A map's children apart: its marker, and those with `part: "overlap"`. */
export const mapParts = (children: unknown): { marker: unknown; overlap: unknown } => {
	const list = Array.isArray(children) ? children : [children];
	const overlap = list.filter((child) => isPlainObject(child) && child.part === 'overlap');
	if (!overlap.length) return { marker: children, overlap: undefined };
	const marker = list.filter((child) => !overlap.includes(child));
	return { marker: marker.length ? marker : undefined, overlap };
};

/** Keys that make a template node a wrapper rather than an element. */
export const TEMPLATE_WRAPPER_KEYS = ['ttArg', 'ttMap', 'ttIf', 'ttFormat', 'ttCount', 'ttMerge', 'ttRepeat', 'ttEach', 'ttExpr', 'ttLet', 'ttTemplates', 'ttUse', 'ttSlot'] as const;

const TOKEN_PATTERN = /\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;

export type ComponentArgScalar = string | number | boolean;

// An argument a Component takes. Its value is any Thing value (text, number,
// yes/no, a Thing of named values, a list); `type` is an optional input hint
// kept from older descriptors (string/text/number/boolean/enum/color), not a
// list of what an argument may hold. See componentArguments.ts.
export type ComponentArgSpec = {
	name: string;
	type?: string;
	label?: string;
	description?: string;
	default?: unknown;
	values?: string[];
	min?: number;
	max?: number;
	maxLength?: number;
};

export type ComponentArgValues = Record<string, unknown>;
// The full render scope: flat args plus any nested values a trusted surface
// binds (result / viewer / state / last / query / item).
export type ComponentScope = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const BANNED_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

// Scope is a plain object literal, so a bare `scope[name]` also reaches
// Object.prototype: an arg name of `constructor`/`toString`/`valueOf` resolved
// to a native function instead of "undeclared arg". Own-property only, the
// same guard ttMap already applies to its `values` table — and the same walk
// for every dotted segment.
const argValue = (scope: ComponentScope, name: string): unknown => {
	if (!name) return undefined;
	if (!name.includes('.')) return Object.prototype.hasOwnProperty.call(scope, name) ? scope[name] : undefined;
	let current: unknown = scope;
	for (const segment of name.split('.')) {
		if (BANNED_SEGMENTS.has(segment)) return undefined;
		if (current === null || current === undefined) return undefined;
		if (Array.isArray(current)) {
			const index = Number(segment);
			if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
			current = current[index];
			continue;
		}
		if (typeof current !== 'object') return undefined;
		if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
};

export const componentScopeValue = argValue;

export function keyedScopeValue(scope: ComponentScope, path: string, keyArg?: unknown): unknown {
	const value = argValue(scope, path);
	if (keyArg === undefined) return value;
	if (!isPlainObject(value) || typeof keyArg !== 'string') return undefined;
	const key = argValue(scope, keyArg);
	if (!(typeof key === 'string' && key) && !(typeof key === 'number' && Number.isFinite(key))) return undefined;
	const name = String(key);
	return !BANNED_SEGMENTS.has(name) && Object.prototype.hasOwnProperty.call(value, name) ? value[name] : undefined;
}

const scalarText = (value: unknown): string => {
	if (value === undefined || value === null) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	// nested values never interpolate as "[object Object]" — a template that
	// wants structure uses ttEach / ttArg, not a token
	return '';
};

const EXACT_TOKEN = new RegExp(`^${TOKEN_PATTERN.source}$`);
const unboundExactToken = (template: string, scope: ComponentScope): boolean => {
	const name = EXACT_TOKEN.exec(template)?.[1];
	if (name === undefined) return false;
	const value = argValue(scope, name);
	return value === undefined || value === null;
};

const substitute = (template: string, scope: ComponentScope, budget: ResolveBudget): string => {
	let interpolated = 0;
	const out = template.replace(TOKEN_PATTERN, (_match, name: string) => {
		const value = argValue(scope, name);
		if (value === undefined || value === null) return budget.preserveUnboundTokens ? _match : '';
		const text = scalarText(value);
		// A finite budget clamps to what it can still pay for, so an oversized
		// string is never built in the first place.
		const room = isUnlimited(budget.chars) ? Infinity : budget.chars - interpolated;
		if (room <= 0) return budget.preserveUnboundTokens ? _match : '';
		if (budget.preserveUnboundTokens && text.length > room) {
			budget.left = 0;
			return _match;
		}
		interpolated += Math.min(text.length, room);
		budget.guard.step();
		budget.guard.allocate(interpolated * 2);
		return text.length > room ? text.slice(0, room) : text;
	});
	spendChars(budget, out.length);
	return out;
};

const truthy = (value: unknown): boolean => {
	if (value === null || value === undefined) return false;
	if (typeof value === 'string') return value.trim() !== '' && value !== 'false' && value !== '0';
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value === 'object') return Object.keys(value as object).length > 0;
	return !!value;
};

const isNumeric = (value: unknown): boolean =>
	typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));

const compareValues = (a: unknown, b: unknown): number => {
	if (isNumeric(a) && isNumeric(b)) return Number(a) - Number(b);
	const left = scalarText(a);
	const right = scalarText(b);
	return left < right ? -1 : left > right ? 1 : 0;
};

// ttIf conditions: `equals` (legacy, string equality) or `op` + `value`.
const conditionHolds = (spec: Record<string, unknown>, value: unknown, scope: ComponentScope): boolean => {
	if (spec.equals !== undefined) return String(value) === String(spec.equals);
	const op = typeof spec.op === 'string' ? spec.op : '';
	const expected = typeof spec.valueArg === 'string' ? argValue(scope, spec.valueArg) : spec.value;
	if (typeof spec.valueArg === 'string' && expected === undefined) return false;
	switch (op) {
		case 'eq':
			return isNumeric(value) && isNumeric(expected) ? Number(value) === Number(expected) : String(value ?? '') === String(expected ?? '');
		case 'ne':
			return !(isNumeric(value) && isNumeric(expected) ? Number(value) === Number(expected) : String(value ?? '') === String(expected ?? ''));
		case 'gt':
			return compareValues(value, expected) > 0;
		case 'gte':
			return compareValues(value, expected) >= 0;
		case 'lt':
			return compareValues(value, expected) < 0;
		case 'lte':
			return compareValues(value, expected) <= 0;
		case 'in':
			return Array.isArray(expected) ? expected.some((entry) => String(entry) === String(value)) : false;
		case 'includes':
			return Array.isArray(value) ? value.some((entry) => String(entry) === String(expected)) : scalarText(value).includes(scalarText(expected));
		case 'empty':
			return !truthy(value) && value !== 0 && value !== false;
		case 'notEmpty':
			return truthy(value) || value === 0 || value === false;
		default:
			return truthy(value);
	}
};

const ORDINALS = ['th', 'st', 'nd', 'rd'];
const ordinal = (n: number): string => {
	const v = Math.abs(Math.trunc(n)) % 100;
	return `${Math.trunc(n)}${ORDINALS[(v - 20) % 10] || ORDINALS[v] || ORDINALS[0]}`;
};

const formatValue = (spec: Record<string, unknown>, value: unknown): string => {
	const kind = typeof spec.kind === 'string' ? spec.kind : 'text';
	const digits = typeof spec.digits === 'number' ? Math.max(0, Math.min(6, Math.round(spec.digits))) : 0;
	if (kind === 'bytes') return formatByteSize(value);
	if (kind === 'upper') return scalarText(value).toUpperCase();
	if (kind === 'lower') return scalarText(value).toLowerCase();
	if (kind === 'capitalize') {
		const text = scalarText(value);
		return text ? text[0].toUpperCase() + text.slice(1) : text;
	}
	if (kind === 'number' || kind === 'fixed' || kind === 'percent' || kind === 'ordinal') {
		if (!isNumeric(value)) return scalarText(value);
		const num = Number(value);
		if (kind === 'ordinal') return ordinal(num);
		if (kind === 'percent') return `${(num * 100).toFixed(digits)}%`;
		if (kind === 'fixed') return num.toFixed(digits);
		return new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(num);
	}
	if (kind === 'date' || kind === 'time' || kind === 'datetime' || kind === 'weekday') {
		const date = new Date(scalarText(value));
		if (Number.isNaN(date.getTime())) return scalarText(value);
		const timeZone = typeof spec.timeZone === 'string' && spec.timeZone ? spec.timeZone : undefined;
		try {
			const options: Intl.DateTimeFormatOptions =
				kind === 'time'
					? { hour: 'numeric', minute: '2-digit' }
					: kind === 'datetime'
					? { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
					: kind === 'weekday'
					? { weekday: 'long' }
					: { year: 'numeric', month: 'long', day: 'numeric' };
			return new Intl.DateTimeFormat(undefined, { ...options, ...(timeZone ? { timeZone } : {}) }).format(date);
		} catch {
			return date.toISOString();
		}
	}
	if (kind === 'json') {
		try {
			return JSON.stringify(value);
		} catch {
			return '';
		}
	}
	return scalarText(value);
};

type ResolveBudget = {
	// Tier limits counting down; null = unlimited and never counted.
	left: LimitValue;
	chars: LimitValue;
	limits: FeatureLimits;
	guard: WorkGuard;
	// Values left in this drawing slice. null = resolve everything now.
	slice: number | null;
	// > 0 inside props and Action inputs, which are data and cannot arrive later.
	data: number;
	// > 0 inside a prop the renderer draws as elements (DRAWN_PROPS).
	drawn: number;
	// > 0 inside Action inputs and template props, which keep every key.
	inputs: number;
	// > 0 inside a repeated row.
	rows: number;
	parent?: string;
	finish: (tree: unknown) => unknown;
	preserveUnboundTokens?: boolean;
	/** Keyed rows already resolved by this live component instance. */
	rowCache?: TemplateRowCache;
	/** The keys of the rows this resolve is inside, so a nested list keeps one
	 * cache line per outer row. */
	rowPath: string;
	/** The reusable row this resolve is inside: it holds the nested lists' rows. */
	rowOwner?: RowOwner;
	markers: MarkerMode;
	/** The expression results of the map marker being drawn (MARKER_MEMO). */
	memo?: ExpressionMemo;
};

const spent = (budget: ResolveBudget): boolean => (!isUnlimited(budget.left) && budget.left <= 0) || (!isUnlimited(budget.chars) && budget.chars <= 0);
const spendValue = (budget: ResolveBudget): void => {
	budget.guard.step();
	if (!isUnlimited(budget.left)) budget.left -= 1;
	if (budget.slice !== null) budget.slice -= 1;
};
const spendChars = (budget: ResolveBudget, chars: number): void => {
	if (!isUnlimited(budget.chars)) budget.chars -= chars;
};
const asData = <T>(budget: ResolveBudget, work: () => T): T => {
	budget.data += 1;
	try {
		return work();
	} finally {
		budget.data -= 1;
	}
};
const asInputs = <T>(budget: ResolveBudget, work: () => T): T => {
	budget.inputs += 1;
	try {
		return asData(budget, work);
	} finally {
		budget.inputs -= 1;
	}
};
/** Inputs an Action sends: JSON, so a map in them keeps its children as written. */
const asSent = <T>(budget: ResolveBudget, work: () => T): T => {
	const { markers } = budget;
	budget.markers = 'sent';
	try {
		return asInputs(budget, work);
	} finally {
		budget.markers = markers;
	}
};
const asDrawn = <T>(budget: ResolveBudget, work: () => T): T => {
	budget.drawn += 1;
	try {
		return asData(budget, work);
	} finally {
		budget.drawn -= 1;
	}
};

// ── Data never carries an Action ─────────────────────────────────────────────
//
// Which Actions a Component may run is read from its stored template
// (visitStoredTemplateActions): sharing grants them and a collaborator's save is
// checked against them. A value read from the scope (an argument, a result row)
// is not part of that walk, so it must not bring a control of its own. An
// element-shaped value may still be drawn, without its Action, reorder and
// source parts. AUTHORED marks what the template itself wrote, so an element
// passed through ttUse props keeps its control.
const AUTHORED = new WeakSet<object>();
/** A resolved source record to the one its author wrote, whose inputs still
 * name the page state they read. */
const WRITTEN = new WeakMap<object, Record<string, unknown>>();
export const writtenRecord = (value: Record<string, unknown>): Record<string, unknown> => WRITTEN.get(value) ?? value;
/** ttMerge results: free of control keys from data, though not all authored. */
const CLEANED = new WeakSet<object>();
// Attribute names ignore case in a page, so these do too.
const CONTROL_PROP = /^data-tt-(?:action|reorder|modifier-action)/i;
/** The attributes that name the Action a control runs. */
const ACTION_PROP = /^data-tt-(?:action|reorder)$/i;
// Data inside a row template is resolved once more, so there template operators
// are dropped too.
const ROW_CONTROL_PROP = { test: (key: string): boolean => /^tt[A-Z]/.test(key) || CONTROL_PROP.test(key) };
const MAP_SOURCES = ['favouritesSource', 'routeSource', 'pointsSource'];
const SOURCE_PROPS = new Set(['source', ...MAP_SOURCES]);
export const DRAWN_PROPS = new Set(['itemTemplate', 'triggerContent', 'closeContent']);
const isAuthored = (value: unknown): boolean => value === null || typeof value !== 'object' || AUTHORED.has(value);

/** Drop the Action sources of a node's props that came from data. */
const authoredSources = (node: Record<string, unknown>): void => {
	const collection = (typeof node.tag === 'string' && node.tag.toLowerCase() === 'tt-collection') || node.chakra === 'Collection';
	const map = typeof node.tag === 'string' && node.tag.toLowerCase() === 'tt-mapbox';
	if ((collection || map) && isPlainObject(node.props)) node.props = withoutDataSources(node.props, collection ? ['source'] : MAP_SOURCES);
};
export const withoutDataSources = (props: Record<string, unknown>, names: readonly string[] = [...SOURCE_PROPS, ...DRAWN_PROPS]): Record<string, unknown> => {
	if (names.every((name) => isAuthored(props[name]))) return props;
	const { ...kept } = props;
	for (const name of names) if (!isAuthored(kept[name])) delete kept[name];
	return kept;
};
const withoutControls = (props: Record<string, unknown>): Record<string, unknown> => {
	const control = (key: string) => CONTROL_PROP.test(key) || (DRAWN_PROPS.has(key) && !isAuthored(props[key]));
	return Object.keys(props).some(control) ? Object.fromEntries(Object.entries(props).filter(([key]) => !control(key))) : props;
};

// How a keyed ttEach draws its rows: their keys and, on a live surface with
// unlimited tier budgets, the cache that lets an unchanged row be reused.
type RowPlan = {
	items: readonly unknown[];
	keys: readonly (string | undefined)[];
	listId: number;
	memo?: { table: RowTable; reads: readonly string[]; cache: TemplateRowCache };
	virtual?: VirtualOptions | null;
};

const memoised = (budget: ResolveBudget): boolean =>
	!!budget.rowCache && budget.slice !== null && !budget.data && !budget.preserveUnboundTokens && isUnlimited(budget.left) && isUnlimited(budget.chars);

// One row of a keyed list: reuse it while its item and every outside value it
// reads are unchanged, else resolve and remember it. A reused row still counts
// its old cost against the drawing slice, so the first screen and the rows
// that draw later stay where they were (and keep their DOM).
const resolveKeyedRow = (node: unknown, index: number, scope: ComponentScope, budget: ResolveBudget, plan: RowPlan): unknown => {
	const key = plan.keys[index];
	if (key === undefined) return resolveNode(node, scope, budget);
	const reactKey = `${plan.listId}:${key}`;
	const memo = plan.memo;
	const line = `${budget.rowPath}>${reactKey}`;
	const deps = memo ? rowDeps(memo.reads, (path) => argValue(scope, path)) : [];
	const hit = memo?.table.rows.get(line);
	if (memo && hit && Object.is(hit.item, plan.items[index]) && sameDeps(hit.deps, deps)) {
		hit.used = memo.table.draws;
		if (budget.rowPath) restoreRowKeys(hit.output, hit.keys);
		if (budget.slice !== null) budget.slice -= hit.cost;
		return hit.output;
	}
	const { slice: before, rowPath, rowOwner } = budget;
	// A row that resolves again keeps the rows of the lists nested in it.
	const entry: RowEntry | undefined = memo && { item: plan.items[index], deps, output: undefined, keys: [], cost: 0, used: memo.table.draws, tables: hit?.tables };
	budget.rowPath = line;
	if (entry) budget.rowOwner = entry;
	let resolved: unknown;
	try {
		resolved = resolveNode(node, scope, budget);
	} finally {
		budget.rowPath = rowPath;
		budget.rowOwner = rowOwner;
	}
	markRow(resolved, reactKey, String(key));
	if (memo && entry) {
		entry.output = resolved;
		entry.keys = rowKeysOf(resolved);
		if (before !== null && budget.slice !== null) entry.cost = before - budget.slice;
		memo.table.rows.set(line, entry);
	}
	return resolved;
};

// One loop for ttRepeat and ttEach: resolve rows now while the drawing slice
// lasts, then defer the rest.
const resolveRows = (count: number, rowScope: (index: number) => ComponentScope, node: unknown, budget: ResolveBudget, plan?: RowPlan): unknown[] => {
	const out: unknown[] = [];
	const placeholder = budget.slice === null || budget.data || !budget.parent ? undefined : DEFERRABLE_PARENTS[budget.parent];
	const { parent, finish, guard, rows, rowPath, rowOwner } = budget;
	const before = budget.slice;
	const resolveRow = (index: number, rowBudget: ResolveBudget) => (plan ? resolveKeyedRow(node, index, rowScope(index), rowBudget, plan) : resolveNode(node, rowScope(index), rowBudget));
	// A keyed list on a live surface that has to draw progressively keeps all
	// of its rows (the ones resolved now as `ready`) in one keyed container, and
	// keeps doing so, so filtering or sorting never moves a row between the
	// first screen and the rest (which would rebuild its DOM).
	const memo = placeholder ? plan?.memo : undefined;
	const container = memo ? `${rowPath}|${plan!.listId}` : '';
	const resolvedRows: unknown[] | null = memo ? [] : null;
	const contain = (from: number, rowCost: number): unknown[] => {
		memo!.cache.contain(container);
		const ready = resolvedRows!.slice(0, from).map((row) => finish(row));
		const row = (index: number, patient = false) => {
			if (index < ready.length) return ready[index];
			const later: ResolveBudget = { ...budget, guard: patient ? UNGUARDED : guard, slice: DRAW_SLICE, data: 0, rows: rows + 1, parent, rowPath, rowOwner };
			later.guard.resume();
			const resolved = resolveRow(index, later);
			budget.left = later.left;
			budget.chars = later.chars;
			return finish(resolved);
		};
		const keys = plan!.keys.map((key) => (key === undefined ? undefined : `${plan!.listId}:${key}`));
		return [{ tag: DEFERRED_LIST_TAG, props: { list: new DeferredList(count, placeholder!, rowCost, row, keys, from ? null : plan!.virtual, ready) } }];
	};
	const defer = (from: number): unknown[] => {
		const rowCost = from ? Math.max(1, Math.ceil((before! - budget.slice!) / from)) : DRAW_SLICE / 10;
		if (resolvedRows) return contain(from, rowCost);
		// A later row gets its own slice and the component's finite tier budget,
		// if it has one, keeps counting across them.
		const row = (index: number, patient = false) => {
			const later: ResolveBudget = { ...budget, guard: patient ? UNGUARDED : guard, slice: DRAW_SLICE, data: 0, rows: rows + 1, parent, rowPath, rowOwner };
			later.guard.resume();
			const resolved = resolveRow(from + index, later);
			budget.left = later.left;
			budget.chars = later.chars;
			return finish(resolved);
		};
		const keys = plan ? plan.keys.slice(from).map((key) => (key === undefined ? undefined : `${plan.listId}:${key}`)) : undefined;
		out.push({ tag: DEFERRED_LIST_TAG, props: { list: new DeferredList(count - from, placeholder!, rowCost, row, keys, from ? null : plan?.virtual) } });
		return out;
	};
	budget.rows += 1;
	try {
		// A windowed list resolves only the rows that come near the screen.
		if (placeholder && plan?.virtual) return defer(0);
		for (let index = 0; index < count; index++) {
			if (spent(budget)) break;
			// A carousel mounts only the slide on show, so it never needs the rest.
			if (placeholder && (parent === CAROUSEL || parent === 'chakra:Carousel')) return defer(0);
			if (placeholder) {
				const left = budget.slice!;
				const cost = index ? (before! - left) / index : 0;
				const quick = index ? (count - index) * cost <= DRAW_SLICE / 4 : count <= SHORT_LIST;
				if ((index ? left < cost : left <= 0) && (!quick || left < -DRAW_SLICE)) return defer(index);
			}
			const resolved = resolveRow(index, budget);
			resolvedRows?.push(resolved);
			// a nested repeat resolves to a list — flatten it so the renderer sees
			// nodes, never lists of lists (a grid of rows of tiles)
			if (Array.isArray(resolved)) for (const entry of resolved) out.push(entry);
			else if (resolved !== null && resolved !== undefined) out.push(resolved);
		}
		// Once contained, always contained, even when every row fits now.
		if (resolvedRows && memo!.cache.isContained(container)) return contain(count, before === null || budget.slice === null || !count ? DRAW_SLICE / 10 : Math.max(1, Math.ceil((before - budget.slice) / count)));
		return out;
	} finally {
		budget.rows -= 1;
	}
};

/** The list a ttEach, ttCount or template collection reads: an array, or an
 * object's own entries as { key, value } items. */
export const listValues = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw : isPlainObject(raw) ? Object.entries(raw).map(([key, value]) => ({ key, value })) : []);
const selectionTools = { read: (root: any, path: string) => (root !== null && typeof root === 'object' ? argValue(root as ComponentScope, path) : undefined), holds: (spec: Record<string, unknown>, value: unknown, scope: ComponentScope) => conditionHolds(spec, value, scope), compare: (a: unknown, b: unknown) => compareValues(a, b) };
export const selectTemplateItems = (list: unknown[], spec: Record<string, unknown>, scope: ComponentScope): unknown[] => selectListItems(list, spec, scope, selectionTools);

/** A well-formed ttReorder: { action, inputs?, handle? } (plus the ttActionRefs a
 * copy adds). Anything else draws the list without reordering, and cannot be
 * expanded into Builder blocks. */
const REORDER_KEYS = new Set(['action', 'inputs', 'handle', 'ttActionRefs']);
export const isReorderSpec = (value: unknown): value is { action: string; inputs?: Record<string, unknown>; handle?: string; ttActionRefs?: unknown[] } =>
	isPlainObject(value) &&
	Object.keys(value).every((key) => REORDER_KEYS.has(key)) &&
	typeof value.action === 'string' &&
	!!value.action.trim() &&
	(value.inputs === undefined || isPlainObject(value.inputs)) &&
	(value.handle === undefined || typeof value.handle === 'string') &&
	(value.ttActionRefs === undefined || Array.isArray(value.ttActionRefs));

/** The $ui operations a ttSnap stop may run: all but the app-shell commands and
 * native tools, some of which save to the account. Never an Action. */
export const SNAP_RUN_OPS = new Set(['set', 'toggle', 'increment', 'cycle', 'patch', 'reset', 'query', 'back', 'slide', 'copy', 'search', 'toggle-member', 'set-members', 'clear-selection', 'scroll', 'scrollTo', 'focus', 'blur', 'media', 'dialog', 'download', 'toast']);
/** The steps of a stop's `run` (one step, a list or a batch), or null when any may not run. */
export const snapSteps = (run: unknown): Record<string, unknown>[] | null => {
	const steps = Array.isArray(run) ? run : isPlainObject(run) && run.op === 'batch' ? run.steps : [run];
	return Array.isArray(steps) && steps.length > 0 && steps.every((step) => isPlainObject(step) && typeof step.op === 'string' && SNAP_RUN_OPS.has(step.op)) ? steps : null;
};
/** A well-formed ttSnap: { edge, at, handle?, disabled?, stops }. Anything else
 * draws the element without a drag, and cannot be expanded into Builder blocks. */
const SNAP_KEYS = new Set(['edge', 'at', 'handle', 'disabled', 'stops']);
const SNAP_STOP_KEYS = new Set(['name', 'size', 'run']);
export type SnapSpec = { edge: 'bottom' | 'top' | 'left' | 'right'; at: unknown; handle?: string; disabled?: unknown; stops: { name: string; size: string; run: unknown }[] };
export const isSnapSpec = (value: unknown): value is SnapSpec =>
	isPlainObject(value) &&
	Object.keys(value).every((key) => SNAP_KEYS.has(key)) &&
	['bottom', 'top', 'left', 'right'].includes(value.edge as string) &&
	(typeof value.at === 'string' || isPlainObject(value.at)) &&
	(value.handle === undefined || typeof value.handle === 'string') &&
	Array.isArray(value.stops) &&
	value.stops.length > 1 &&
	value.stops.every((stop) => isPlainObject(stop) && Object.keys(stop).every((key) => SNAP_STOP_KEYS.has(key)) && [stop.name, stop.size].every((text) => typeof text === 'string' && !!text.trim()) && !!snapSteps(stop.run)) &&
	new Set(value.stops.map((stop) => stop.name)).size === value.stops.length;

// Forks retain the original argument/template program. Only executable action
// references are rebound, after interpolation; labels and input data are not.
const actionReference = (node: Record<string, unknown>, raw: string): string => {
	const refs = node.ttActionRefs;
	if (!Array.isArray(refs)) return raw;
	// Array pairs also support dotted action keys without introducing Mongo
	// object keys that the render sanitizer correctly rejects.
	const mapped = refs.find((entry) => Array.isArray(entry) && entry[0] === raw)?.[1];
	return typeof mapped === 'string' && mapped.length <= 128 && !/[{}$\s]/.test(mapped) && mapped ? mapped : raw;
};

// With unlimited tier budgets a copy depends only on its source object, so one
// frozen copy per source is shared by every resolve. A list passed through
// ttUse props or a slot bind then keeps its rows' identity while the source is
// unchanged, and keyed rows (templateRows.ts) are reused instead of redrawn.
// Sources are treated as immutable, as the row memo already treats ttEach items.
type CopyMode = 'data' | 'drawn' | 'row' | 'authored';
type ScopeCopies = WeakMap<object, { out: unknown; cost: number }>;
const SCOPE_COPIES: Record<CopyMode, ScopeCopies> = { data: new WeakMap(), drawn: new WeakMap(), row: new WeakMap(), authored: new WeakMap() };
// Cycle cuts depend on the path walked, so a copy that made one is not shared.
let cycleCuts = 0;
// Values copied so far, shared copies included: what a copy costs to draw.
let copiedValues = 0;
const sharesCopies = (budget: ResolveBudget, opaque: boolean): boolean => !opaque && !budget.preserveUnboundTokens && isUnlimited(budget.left) && isUnlimited(budget.chars);

// Bound nested action-result data without interpreting it as template syntax.
// In particular, ttArg and ttFormat must not reopen the expansion bypass that
// was fixed for scalar arguments in the component library.
const resolveScopeValue = (value: unknown, budget: ResolveBudget, depth = 0, ancestors = new Set<object>(), opaque = false, mode: CopyMode = 'data'): unknown => {
	if (spent(budget)) { if (opaque) budget.left = 0; return undefined; }
	const shared = value !== null && typeof value === 'object' && sharesCopies(budget, opaque) ? SCOPE_COPIES[mode].get(value) : undefined;
	if (shared) {
		// Charge the drawing slice what the copy first cost, so progressive
		// drawing splits the page where it did before.
		if (budget.slice !== null) budget.slice -= shared.cost;
		copiedValues += shared.cost;
		return shared.out;
	}
	if (value instanceof MarkerTemplate) return value;
	const before = copiedValues;
	const cuts = cycleCuts;
	spendValue(budget);
	copiedValues += 1;
	if (typeof value === 'string') {
		if (isUnlimited(budget.chars)) return value;
		if (budget.preserveUnboundTokens && value.length > budget.chars) {
			budget.left = 0;
			return undefined;
		}
		const text = value.slice(0, budget.chars);
		spendChars(budget, text.length);
		return text;
	}
	if (value === null || typeof value === 'number' || typeof value === 'boolean' || value === undefined) return value;
	if (typeof value !== 'object' || ancestors.has(value)) {
		if (opaque) budget.left = 0;
		else if (typeof value === 'object') cycleCuts += 1;
		return undefined;
	}
	ancestors.add(value);
	const out: unknown[] | Record<string, unknown> = Array.isArray(value) ? [] : {};
	const authored = mode === 'authored' || AUTHORED.has(value);
	if (authored) AUTHORED.add(out);
	const control = authored || Array.isArray(value) ? null : mode === 'row' ? ROW_CONTROL_PROP : mode === 'drawn' ? CONTROL_PROP : null;
	for (const key of Object.keys(value)) {
		if (spent(budget)) break;
		if (!opaque && BANNED_SEGMENTS.has(key)) continue;
		if (control) {
			const entry = (value as Record<string, unknown>)[key];
			if (control.test(key) || (SOURCE_PROPS.has(key) && isPlainObject(entry) && 'action' in entry && !AUTHORED.has(entry))) continue;
		}
		if (!Array.isArray(out)) {
			if (!isUnlimited(budget.chars) && key.length > budget.chars) { if (opaque) budget.left = 0; break; }
			spendChars(budget, key.length);
		}
		const child = resolveScopeValue((value as Record<string, unknown>)[key], budget, depth + 1, ancestors, opaque, mode);
		if (child !== undefined) {
			if (Array.isArray(out)) out.push(child);
			else Object.defineProperty(out, key, { value: child, enumerable: true, configurable: true, writable: true });
		}
	}
	ancestors.delete(value);
	if (cuts === cycleCuts && sharesCopies(budget, opaque)) {
		SCOPE_COPIES[mode].set(value, { out: Object.freeze(out), cost: copiedValues - before });
	}
	return out;
};
/** A value read from the scope, as the position it lands in may use it. */
const copyScopeValue = (value: unknown, budget: ResolveBudget): unknown =>
	resolveScopeValue(value, budget, 0, new Set<object>(), false, budget.inputs ? 'data' : budget.drawn ? 'row' : budget.data ? 'data' : 'drawn');

// A complete Web Platform program is data for the isolated runtime. Its nested
// arrays, {tokens} and ttArg-shaped literals are never component templates.
// Only an explicit top-level binding selects a program from the current scope.
const resolvePlatformProgram = (raw: unknown, scope: ComponentScope, budget: ResolveBudget): unknown => {
	let value = raw;
	if (isPlainObject(raw) && raw.version === undefined && 'ttArg' in raw) {
		value = argValue(scope, String(raw.ttArg));
		if (value === undefined && typeof raw.fallback === 'string') value = argValue(scope, raw.fallback);
	}
	if (value === undefined) return undefined;
	const bounded = { ...budget, preserveUnboundTokens: true };
	const result = resolveScopeValue(value, bounded, 0, new Set<object>(), true);
	budget.left = bounded.left;
	budget.chars = bounded.chars;
	return spent(budget) ? undefined : result;
};

// ttExpr / ttLet / ttIf.expr: pure calls from the closed expression catalogue
// (templateExpressions.ts). With an unlimited budget a result is memoised on
// the scope values it reads; a finite budget counts every call.
type ExpressionTools = ReturnType<typeof templateExpressions>;
const evaluateInScope = (memoKey: object, expression: unknown, scope: ComponentScope, budget: ResolveBudget, run: (tools: (read?: (path: string) => unknown) => ExpressionTools) => unknown): unknown => {
	const read = (path: string) => argValue(scope, path);
	const counted = !isUnlimited(budget.left);
	const nodes = { nodes: budget.left };
	const evaluate = () => {
		try {
			return run((reader = read) => templateExpressions({ read: reader, limits: budget.limits, guard: budget.guard, nodes }));
		} finally {
			if (counted) budget.left = nodes.nodes;
		}
	};
	return counted || budget.preserveUnboundTokens ? evaluate() : memoisedExpression(memoKey, expression, read, evaluate, budget.memo);
};

// ── Child templates: ttTemplates / ttUse / ttSlot ────────────────────────────
//
// A Component can name parts of its own template and use them like child
// components, with props, slots (children) and render slots:
//
//   { ttTemplates: { card: { tag: 'article', children: [
//       { tag: 'h3', children: ['{props.title}'] },
//       { ttSlot: 'actions', fallback: { tag: 'span', children: ['No actions'] } } ] } },
//     node: { ttEach: { arg: 'result.vans', node:
//       { ttUse: 'card', props: { title: '{item.name}' }, slots: { actions: [ … ] } } } } }
//
// A used template sees only `props` and the page's own context (query, page,
// viewer, last, clock, itemStates) — never the caller's other names — so it
// behaves the same wherever it is used. Slot content is drawn in the CALLER's
// scope, as React children are; `{ ttSlot: 'row', bind: { … } }` also gives
// that content `slot` values from the template (a render prop). Templates may
// use each other and themselves (a tree), to MAX_TEMPLATE_DEPTH levels.
// Names are literal, so stored discovery knows every template a page can draw.

// `ttTemplates` either wraps a `node` or sits on an element or Chakra node
// (a saved render's root must be one): `{ tag: 'div', ttTemplates: { … },
// children: [ … ] }` names templates for that element and everything in it.
export const templatesHost = (node: Record<string, any>): boolean => typeof node.tag === 'string' || typeof node.chakra === 'string';
export const templatesBody = (node: Record<string, any>): unknown => {
	if (!templatesHost(node)) return node.node;
	const { ttTemplates: _definitions, ...element } = node;
	return element;
};

export const MAX_TEMPLATE_DEPTH = 32;
export const TEMPLATE_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const TEMPLATE_CONTEXT = ['query', 'page', 'viewer', 'last', 'clock', 'itemStates', 'shell'] as const;
type TemplateDefinition = { node: unknown; registry: TemplateRegistry };
type TemplateRegistry = Map<string, TemplateDefinition>;
type SlotClosure = { slots: Record<string, unknown>; scope: ComponentScope };
const TEMPLATES = Symbol('ttTemplates');
const SLOTS = Symbol('ttSlots');
const USE_DEPTH = Symbol('ttUseDepth');
// Symbol keys travel with every scope copy ({ ...scope }) but no template path
// can name them: path lookups walk string keys only.
const hidden = <T>(scope: ComponentScope, key: symbol): T | undefined => (scope as Record<symbol, unknown>)[key] as T | undefined;
const withHidden = (scope: ComponentScope, entries: [symbol, unknown][]): ComponentScope => {
	for (const [key, value] of entries) Object.defineProperty(scope, key, { value, enumerable: true, configurable: true, writable: true });
	return scope;
};
export const templateDefinitions = (value: unknown): [string, unknown][] =>
	isPlainObject(value) ? Object.entries(value).filter(([name]) => TEMPLATE_NAME.test(name) && !BANNED_SEGMENTS.has(name)) : [];
/** The scope a used template sees: its props and the page context only. */
export const templateScope = (caller: ComponentScope, props: unknown): ComponentScope => {
	const inner: ComponentScope = {};
	for (const key of TEMPLATE_CONTEXT) if (Object.prototype.hasOwnProperty.call(caller, key)) inner[key] = caller[key];
	inner.props = isPlainObject(props) ? props : {};
	return inner;
};
export const slotsOf = (template: Record<string, unknown>): Record<string, unknown> => {
	const slots: Record<string, unknown> = {};
	for (const [name, content] of templateDefinitions(template.slots)) slots[name] = content;
	if (template.children !== undefined && !Object.prototype.hasOwnProperty.call(slots, 'default')) slots.default = template.children;
	return slots;
};
const USES = new WeakMap<object, { names: string[]; slots: boolean } | null>();
/** The child templates a node names, and whether it draws a slot. Null when it
 * cannot be written out: it may then draw any template. */
const templateUses = (node: object): { names: string[]; slots: boolean } | null => {
	let uses = USES.get(node);
	if (uses === undefined) {
		try {
			const text = JSON.stringify(node);
			uses = { names: [...new Set([...text.matchAll(/"ttUse":"([^"\\]*)"/g)].map((match) => match[1]))], slots: text.includes('"ttSlot"') };
		} catch {
			uses = null;
		}
		USES.set(node, uses);
	}
	return uses;
};
/** The definitions a row can draw. What fills a template's slots is written
 * where the template is used, so only a slot in the row itself, filled from
 * outside it, can draw a template that no name here leads to. */
const drawnTemplates = (node: object, registry: TemplateRegistry): Iterable<TemplateDefinition> => {
	const uses = templateUses(node);
	if (!uses || uses.slots) return registry.values();
	const drawn = new Set<TemplateDefinition>();
	const names = uses.names.map((name) => ({ name, registry }));
	while (names.length) {
		const next = names.pop()!;
		const definition = next.registry.get(next.name);
		if (!definition || drawn.has(definition)) continue;
		drawn.add(definition);
		if (!definition.node || typeof definition.node !== 'object') continue;
		const more = templateUses(definition.node);
		if (!more) return registry.values();
		names.push(...more.names.map((name) => ({ name, registry: definition.registry })));
	}
	return drawn;
};
const rowReads = (node: object, scope: ComponentScope): readonly string[] | null => {
	const reads = templateReads(node);
	const uses = templateUses(node);
	if (!reads || (uses && !uses.names.length)) return reads;
	const registry = hidden<TemplateRegistry>(scope, TEMPLATES);
	if (!registry) return reads;
	const all = new Set(reads);
	// A drawn template sees only props, worked out from this row's own reads,
	// and the page context; its other reads (the list a template walks, say)
	// are not the row's.
	for (const definition of drawnTemplates(node, registry)) {
		const more = templateReads(definition.node);
		if (!more) return null;
		for (const path of more) if ((TEMPLATE_CONTEXT as readonly string[]).includes(path.split('.', 1)[0])) all.add(path);
	}
	return [...all];
};

const quietly = (work: () => unknown): { value?: unknown; failed?: true } => {
	try {
		return { value: work() };
	} catch (error) {
		if (error instanceof TemplateExpressionError) return { failed: true };
		throw error;
	}
};

/** The scope a ttLet gives its node, or undefined when a binding fails. */
const letScope = (spec: Record<string, unknown>, scope: ComponentScope, budget: ResolveBudget): ComponentScope | undefined => {
	const bind = isPlainObject(spec.bind) ? spec.bind : {};
	const outcome = quietly(() =>
		evaluateInScope(bind, bind, scope, budget, (make) => {
			const bound: ComponentScope = { ...scope };
			const values: [string, unknown][] = [];
			const tools = make((path) => argValue(bound, path));
			for (const [name, value] of Object.entries(bind)) {
				if (!TTLET_NAME.test(name) || TTLET_RESERVED.has(name)) throw new TemplateExpressionError(`ttLet cannot bind "${name.slice(0, 40)}"`);
				const result = tools.argument(value);
				Object.defineProperty(bound, name, { value: result, enumerable: true, configurable: true, writable: true });
				values.push([name, result]);
			}
			return values;
		})
	);
	if (outcome.failed) return undefined;
	const inner: ComponentScope = { ...scope };
	for (const [name, value] of outcome.value as [string, unknown][]) Object.defineProperty(inner, name, { value, enumerable: true, configurable: true, writable: true });
	return inner;
};

const resolveMarkers = (children: unknown, scope: ComponentScope, budget: ResolveBudget): unknown => {
	if (children === undefined || children === null || (Array.isArray(children) && !children.length)) return children;
	// A collection's row template is resolved again for each row.
	if (markerTemplateOf(children) || overlapTemplateOf(children)) return children;
	if (budget.markers !== 'point') return resolveNode(children, budget.markers === 'sent' ? scope : markerScope(scope), budget);
	const { marker, overlap } = mapParts(children);
	return { tag: MARKER_TEMPLATE_TAG, props: {
		...(marker === undefined ? {} : { template: markerTemplate(marker, scope, budget) }),
		...(overlap === undefined ? {} : { overlap: markerTemplate(overlap, scope, budget) })
	} };
};

const markerTemplate = (children: unknown, scope: ComponentScope, budget: ResolveBudget): MarkerTemplate => {
	const { guard, finish } = budget;
	// All markers drawn in one go share one time allowance, however many points
	// there are. The next one starts after the tab had its turn.
	let drawing = false;
	const pass: WorkGuard = { ...guard, resume: () => {
		if (drawing) return;
		drawing = true;
		guard.resume();
		queueMicrotask(() => { drawing = false; });
	} };
	// The row cache is keyed by list row, not by point, so markers leave it alone.
	const base: ResolveBudget = { ...budget, slice: DRAW_SLICE, data: 0, drawn: 0, inputs: 0, rows: budget.rows + 1, rowCache: undefined };
	// Markers count on the component's own finite tier budget. Drawing one again
	// (a zoom, a new row) first gives back what it used.
	const used = new Map<string, { left: number; chars: number }>();
	const release = (key: string) => {
		const own = used.get(key);
		used.delete(key);
		if (own && !isUnlimited(budget.left)) budget.left += own.left;
		if (own && !isUnlimited(budget.chars)) budget.chars += own.chars;
	};
	// A marker is kept, as a keyed row is, while everything its template reads is
	// unchanged. Slot content reads another scope, so it is always worked out.
	const reads = children && typeof children === 'object' && isUnlimited(budget.left) && isUnlimited(budget.chars) && templateUses(children)?.slots === false ? rowReads(children, scope) : null;
	const definitions = [...(hidden<TemplateRegistry>(scope, TEMPLATES)?.values() ?? [])].map((definition) => definition.node);
	const draw = (point: ComponentScope, key: string, patient = false) => {
		const inner = markerScope(scope, point);
		const memo = hidden<MarkerMemo>(point, MARKER_MEMO);
		const deps = memo && reads && [...definitions, ...reads.map((path) => readValue(path, (name) => argValue(inner, name)))];
		if (deps && memo.drawn?.children === children && sameDeps(memo.drawn.deps, deps)) return memo.drawn.output;
		release(key);
		const mine = { left: 0, chars: 0 };
		used.set(key, mine);
		const count = (name: 'left' | 'chars', value: LimitValue) => {
			const before = budget[name];
			if (!isUnlimited(before) && !isUnlimited(value)) mine[name] += before - value;
			budget[name] = value;
		};
		const own: ResolveBudget = {
			...base, guard: patient ? UNGUARDED : pass, memo: memo?.expressions,
			get left() { return budget.left; }, set left(value) { count('left', value); },
			get chars() { return budget.chars; }, set chars(value) { count('chars', value); }
		};
		own.guard.resume();
		const output = finish(resolveNode(children, inner, own));
		if (deps) memo.drawn = { children: children as object, deps, output };
		return output;
	};
	return new MarkerTemplate(draw, release, markerReadsMap(children));
};

const resolveNode = (template: unknown, scope: ComponentScope, budget: ResolveBudget): unknown => {
	// A finite tier budget that is used up drops this subtree (arrays skip
	// undefined entries and the object branch skips undefined keys, so the
	// partial tree stays valid).
	if (spent(budget)) return undefined;
	spendValue(budget);

	if (typeof template === 'string') {
		if (template.includes('{')) return substitute(template, scope, budget);
		// Every string that lands in the tree is charged, by occurrence.
		spendChars(budget, template.length);
		return template;
	}
	if (Array.isArray(template)) {
		const out: unknown[] = [];
		for (const entry of template) {
			if (spent(budget)) break;
			const resolved = resolveNode(entry, scope, budget);
			if (resolved === null || resolved === undefined) continue;
			if (Array.isArray(resolved)) for (const node of resolved) out.push(node);
			else out.push(resolved);
		}
		return out;
	}
	if (!isPlainObject(template)) return template;
	// Deferred row templates retain tokens until a paged collection supplies
	// its item scope. Copy through the same node/character budget, never eval.
	if ('ttTemplate' in template) return resolveScopeValue(template.ttTemplate, budget, 0, new Set<object>(), false, 'authored');

	if ('ttArg' in template) {
		const selected = argValue(scope, String(template.ttArg));
		// A fallback is another scope path, never executable template content.
		// Explicit empty strings, false, zero and null remain deliberate values.
		const value = selected === undefined && typeof template.fallback === 'string' ? argValue(scope, template.fallback) : selected;
		if (value === undefined) return undefined;
		return copyScopeValue(value, budget);
	}
	if ('ttMap' in template) {
		const spec = isPlainObject(template.ttMap) ? template.ttMap : {};
		const key = String(argValue(scope, String(spec.arg)));
		const values = isPlainObject(spec.values) ? spec.values : {};
		const picked = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : spec.default;
		return resolveNode(picked, scope, budget);
	}
	if ('ttIf' in template) {
		const spec = isPlainObject(template.ttIf) ? template.ttIf : {};
		// `expr` computes the value to test; a failing expression tests as empty.
		const value = spec.expr !== undefined ? quietly(() => evaluateInScope(spec, spec.expr, scope, budget, (tools) => tools().call(spec.expr))).value : argValue(scope, String(spec.arg));
		const hit = conditionHolds(spec, value, scope);
		const branch = hit ? spec.then : spec.else;
		return branch === undefined ? undefined : resolveNode(branch, scope, budget);
	}
	if ('ttExpr' in template) {
		// A computed value, drawn like a ttArg. `onError` draws instead when the
		// expression is refused or fails (a bad argument, division by zero).
		const outcome = quietly(() => evaluateInScope(template, template.ttExpr, scope, budget, (tools) => tools().call(template.ttExpr)));
		if (outcome.failed) return template.onError === undefined ? undefined : resolveNode(template.onError, scope, budget);
		return outcome.value === undefined ? undefined : copyScopeValue(outcome.value, budget);
	}
	if ('ttLet' in template) {
		// Named derived values for `node`, worked out in order so a later name
		// can read an earlier one: { ttLet: { bind: { name: value }, node } }.
		const spec = isPlainObject(template.ttLet) ? template.ttLet : {};
		const inner = letScope(spec, scope, budget);
		if (!inner) return spec.onError === undefined ? undefined : resolveNode(spec.onError, scope, budget);
		return spec.node === undefined ? undefined : resolveNode(spec.node, inner, budget);
	}
	if ('ttTemplates' in template) {
		// Names for `node` (and for the templates themselves: each may use its
		// siblings and itself). An inner ttTemplates adds to the outer names.
		const registry: TemplateRegistry = new Map(hidden<TemplateRegistry>(scope, TEMPLATES) ?? []);
		for (const [name, node] of templateDefinitions(template.ttTemplates)) registry.set(name, { node, registry });
		const body = templatesBody(template);
		return body === undefined ? undefined : resolveNode(body, withHidden({ ...scope }, [[TEMPLATES, registry]]), budget);
	}
	if ('ttUse' in template) {
		const name = typeof template.ttUse === 'string' ? template.ttUse : '';
		const definition = TEMPLATE_NAME.test(name) ? hidden<TemplateRegistry>(scope, TEMPLATES)?.get(name) : undefined;
		const depth = (hidden<number>(scope, USE_DEPTH) ?? 0) + 1;
		if (depth > MAX_TEMPLATE_DEPTH) return undefined;
		if (!definition) return template.fallback === undefined ? undefined : resolveNode(template.fallback, scope, budget);
		const props = template.props === undefined ? {} : asInputs(budget, () => resolveNode(template.props, scope, budget));
		const inner = withHidden(templateScope(scope, props), [
			[TEMPLATES, definition.registry],
			[SLOTS, { slots: slotsOf(template), scope } satisfies SlotClosure],
			[USE_DEPTH, depth]
		]);
		return resolveNode(definition.node, inner, budget);
	}
	if ('ttSlot' in template) {
		const name = typeof template.ttSlot === 'string' && template.ttSlot ? template.ttSlot : 'default';
		const closure = hidden<SlotClosure>(scope, SLOTS);
		const content = closure && Object.prototype.hasOwnProperty.call(closure.slots, name) ? closure.slots[name] : undefined;
		if (!closure || content === undefined) return template.fallback === undefined ? undefined : resolveNode(template.fallback, scope, budget);
		// Drawn where it was written; `bind` adds `slot` values from here.
		const caller = template.bind === undefined ? closure.scope : { ...closure.scope, slot: asInputs(budget, () => resolveNode(template.bind, scope, budget)) };
		return resolveNode(content, caller, budget);
	}
	if ('ttFormat' in template) {
		const spec = isPlainObject(template.ttFormat) ? template.ttFormat : {};
		const value = resolveScopeValue(argValue(scope, String(spec.arg)), budget);
		return resolveScopeValue(spec.kind === 'elapsed'
			? formatElapsedTime(value, typeof spec.endArg === 'string' ? argValue(scope, spec.endArg) : undefined, argValue(scope, 'clock.now') ?? Date.now())
			: formatValue(spec, value), budget);
	}
	if ('ttCount' in template) {
		const spec = isPlainObject(template.ttCount) ? template.ttCount : {};
		return selectTemplateItems(listValues(keyedScopeValue(scope, String(spec.arg), spec.keyArg)), { where: spec.where, search: spec.search }, scope).length;
	}
	if ('ttMerge' in template) {
		const parts = Array.isArray(template.ttMerge) ? template.ttMerge : [];
		const out: Record<string, unknown> = {};
		let authored = true;
		for (const part of parts) {
			if (spent(budget)) break;
			const resolved = resolveNode(part, scope, budget);
			if (!isPlainObject(resolved)) continue;
			const own = AUTHORED.has(resolved);
			authored &&= own;
			Object.assign(out, own || budget.inputs ? resolved : withoutControls(resolved));
		}
		if (authored) AUTHORED.add(out);
		else if (!budget.inputs) CLEANED.add(out);
		return out;
	}
	if ('ttRepeat' in template) {
		const spec = isPlainObject(template.ttRepeat) ? template.ttRepeat : {};
		const raw = spec.arg !== undefined ? argValue(scope, String(spec.arg)) : spec.count;
		return resolveRows(repeatCount(raw, spec.max, budget.limits.repeatItems), (index) => ({ ...scope, index, n: index + 1 }), spec.node, budget);
	}
	if ('ttEach' in template) {
		// repeat `node` once per element of the list at `arg`, binding `item`
		// (the element), `index`, `n`, `count`, `first`, `last`. A non-list
		// (an object) iterates its own entries as { key, value } items. `where`,
		// `search` and `sort` (listSelection.ts) choose and order the elements.
		// Falls back to `empty` when there is nothing to draw.
		//
		// Keyed: each row carries its item's identity (keyField / key, default
		// id, `key: false` to opt out) so renderers keep its DOM when the list
		// changes, and a live surface reuses a row whose inputs are unchanged
		// (templateRows.ts). Windowed: offset/offsetArg/pageArg with max/maxArg
		// draw one page and bind `list` (listWindow.ts) for the rows and for the
		// optional `before`/`after` nodes, e.g. a pager. `virtualize` mounts only
		// the rows near the screen.
		const spec = isPlainObject(template.ttEach) ? template.ttEach : {};
		const list = selectTemplateItems(listValues(keyedScopeValue(scope, String(spec.arg), spec.keyArg)), spec, scope);
		const { offset, count, info } = listWindow(spec, (path) => argValue(scope, path), list.length, budget.limits.listItems);
		const frame = info ? { ...scope, list: info, total: info.total } : scope;
		const around = (rows: unknown): unknown => {
			if (!info || !info.total || (spec.before === undefined && spec.after === undefined)) return rows;
			const parts: unknown[] = [];
			const add = (resolved: unknown) => {
				if (Array.isArray(resolved)) for (const entry of resolved) parts.push(entry);
				else if (resolved !== null && resolved !== undefined) parts.push(resolved);
			};
			if (spec.before !== undefined) add(resolveNode(spec.before, frame, budget));
			add(rows);
			if (spec.after !== undefined) add(resolveNode(spec.after, frame, budget));
			return parts;
		};
		if (!count) return around(spec.empty === undefined ? undefined : resolveNode(spec.empty, frame, budget));
		const items = offset || count < list.length ? list.slice(offset, offset + count) : list;
		const keys = listKeys(items, spec, 0, count);
		const keyed = keys.some((key) => key !== undefined);
		const virtual = virtualOptionsOf(spec.virtualize);
		const reads = keyed && memoised(budget) && isPlainObject(spec.node) ? rowReads(spec.node, scope) : null;
		// Unkeyed rows can still be windowed; they just fall back to positions.
		const plan: RowPlan | undefined = keyed || virtual
			? {
					items, keys, listId: listIdOf(template),
					...(reads ? { memo: { table: budget.rowCache!.table(spec.node as object, budget.rowOwner), reads, cache: budget.rowCache! } } : {}),
					virtual
			  }
			: undefined;
		return around(resolveRows(count, (index) => ({
			...scope, item: items[index], index, n: index + 1, count, first: index === 0, last: index === count - 1,
			...(spec.keyArg === undefined ? {} : { total: list.length, remaining: list.length - count }),
			...(info ? { list: info, total: info.total, remaining: info.total - info.endIndex, position: offset + index + 1 } : {}),
			...(keys[index] === undefined ? {} : { itemKey: keys[index], itemState: itemStateOf(scope, keys[index]!) })
		}), spec.node, budget, plan));
	}

	const out: Record<string, unknown> = {};
	const parent = budget.parent;
	const tag = typeof template.tag === 'string' ? template.tag.toLowerCase() : typeof template.chakra === 'string' ? `chakra:${template.chakra}` : 'div';
	for (const [key, value] of Object.entries(template)) {
		if (spent(budget)) break;
		// ttAction/ttActionInputs are interactive-intent markers, folded into
		// allowlisted data-* props below — never copied through as node keys
		if (key === 'ttAction' || key === 'ttActionInputs' || key === 'ttActionRefs' || key === 'ttMediaRefs' || key === 'ttReorder' || key === 'ttSnap') continue;
		// An exact binding to a missing value leaves a boolean attribute out, as
		// Webpage blocks do: "" would read as present (checked, disabled, hidden).
		if (typeof value === 'string' && !budget.preserveUnboundTokens && isBooleanHtmlProp(key) && unboundExactToken(value, scope)) continue;
		let resolved: unknown;
		if (key === 'props' && typeof template.tag === 'string' && template.tag.toLowerCase() === 'tt-web-platform' && isPlainObject(value)) {
			// Charge the props container and each key on the same shared budget.
			// Stop before allocating further entries when a program exhausts it.
			spendValue(budget);
			const props: Record<string, unknown> = {};
			for (const [prop, entry] of Object.entries(value)) {
				if (spent(budget) || (!isUnlimited(budget.chars) && budget.chars <= prop.length)) { budget.left = 0; break; }
				spendChars(budget, prop.length);
				const child = asData(budget, () => prop === 'program' ? resolvePlatformProgram(entry, scope, budget) : resolveNode(entry, scope, budget));
				if (child !== undefined) Object.defineProperty(props, prop, { value: child, enumerable: true, configurable: true, writable: true });
			}
			resolved = props;
		} else if (key === 'children' || key === 'rawChildren') {
			budget.parent = tag;
			try {
				resolved = tag === 'tt-mapbox' ? resolveMarkers(value, scope, budget) : resolveNode(value, scope, budget);
			} finally {
				budget.parent = parent;
			}
		} else if (DRAWN_PROPS.has(key) && !budget.inputs) resolved = asDrawn(budget, () => resolveNode(value, scope, budget));
		else if (key === 'data-tt-action-inputs') resolved = asSent(budget, () => resolveNode(value, scope, budget));
		else resolved = asData(budget, () => resolveNode(value, scope, budget));
		if (resolved === undefined) continue;
		if (key === 'props' && (!budget.inputs || 'tag' in template || 'chakra' in template) && isPlainObject(resolved) && !AUTHORED.has(resolved) && !CLEANED.has(resolved)) resolved = withoutControls(resolved);
		spendChars(budget, key.length);
		out[key] = resolved;
	}
	// A copy's ttActionRefs also rebind the Action keys written on the record
	// itself: a control attribute, or a source's `action`.
	if (Array.isArray(template.ttActionRefs))
		for (const key of Object.keys(out)) {
			const raw = out[key];
			if (typeof raw !== 'string' || !(key === 'action' || ACTION_PROP.test(key))) continue;
			const action = actionReference(template, raw.trim());
			if (action === raw.trim()) continue;
			spendChars(budget, action.length);
			out[key] = action;
		}
	// ttAction: '<actionKey-or-id>' on a node marks it as a runnable control.
	// It resolves to data-tt-action / data-tt-action-inputs attributes (the
	// ONLY two data-* props the sanitising renderers allowlist); an
	// onClickCapture wrapper on trusted surfaces reads them and calls the run
	// API AS THE VIEWER — a click grants no authority the viewer didn't
	// already have on /actions, and the executor's capability/budget envelope
	// still bounds the run. '{arg}' tokens substitute inside both.
	//
	// The key and the inputs subtree resolve on the SHARED budget and guard: they
	// are attacker-shaped template like any other.
	if (typeof template.ttAction === 'string' && template.ttAction.trim()) {
		const rawAction = substitute(template.ttAction, scope, budget).trim();
		const action = actionReference(template, rawAction);
		if (action !== rawAction) spendChars(budget, action.length);
		if (action) {
			const props: Record<string, unknown> = isPlainObject(out.props) ? { ...out.props } : {};
			AUTHORED.add(props);
			props['data-tt-action'] = action;
			if (template.ttActionInputs !== undefined) {
				const inputs = asSent(budget, () => resolveNode(template.ttActionInputs, scope, budget));
				if (isPlainObject(inputs)) {
					try {
						props['data-tt-action-inputs'] = JSON.stringify(inputs);
					} catch {}
				}
			}
			out.props = props;
		}
	}
	// ttReorder: { action, inputs?, handle? } on an element whose keyed ttEach
	// rows a visitor may hold and drag. Like ttAction it resolves to inert data-*
	// props; the live renderer (Kinds/TemplateReorder.tsx) runs the action through
	// the ttAction click path with the new order. Copies rebind the action through
	// the spec's own ttActionRefs (the shared walkers below visit the spec).
	const reorder = template.ttReorder;
	if (isReorderSpec(reorder)) {
		const rawAction = substitute(reorder.action, scope, budget).trim();
		const action = actionReference(reorder, rawAction);
		if (action !== rawAction) spendChars(budget, action.length);
		if (action) {
			const props: Record<string, unknown> = isPlainObject(out.props) ? { ...out.props } : {};
			AUTHORED.add(props);
			props['data-tt-reorder'] = action;
			if (reorder.inputs !== undefined) {
				const inputs = asSent(budget, () => resolveNode(reorder.inputs, scope, budget));
				if (isPlainObject(inputs)) {
					try {
						props['data-tt-reorder-inputs'] = JSON.stringify(inputs);
					} catch {}
				}
			}
			if (typeof reorder.handle === 'string' && reorder.handle.trim()) props['data-tt-reorder-handle'] = substitute(reorder.handle, scope, budget).trim();
			out.props = props;
		}
	}
	// ttSnap: a drag between named sizes. It holds $ui steps only, never an Action,
	// and resolves to one inert data-* prop for Kinds/TemplateSnap.tsx.
	if (isSnapSpec(template.ttSnap)) {
		const spec = template.ttSnap;
		const snap = asSent(budget, () => resolveNode(spec, scope, budget));
		if (isPlainObject(snap)) {
			const props: Record<string, unknown> = isPlainObject(out.props) ? { ...out.props } : {};
			AUTHORED.add(props);
			try {
				props['data-tt-snap'] = JSON.stringify({ ...snap, at: snap.at === undefined || snap.at === null ? '' : String(snap.at), disabled: truthy(snap.disabled) });
			} catch {}
			out.props = props;
		}
	}
	// A repeated image waits until it is near the screen unless its author says
	// otherwise. Single images keep the browser default.
	if (budget.slice !== null && budget.rows && (tag === 'img' || tag === 'chakra:Image') && isPlainObject(out.props) && out.props.loading === undefined)
		out.props = { loading: 'lazy', ...(tag === 'img' ? { decoding: 'async' } : {}), ...out.props };
	if (tag === 'tt-mapbox' && isPlainObject(out.props) && 'pointsSource' in out.props) {
		const authoredSource = isPlainObject(template.props) ? template.props.pointsSource : undefined;
		// Only the persisted literal Action may be invoked. The map resolves
		// its ordinary input values against its own live scope.
		out.props = { ...out.props, pointsSource: literalMapSourceAction(authoredSource) ? authoredSource : undefined };
		if (isPlainObject(authoredSource)) AUTHORED.add(authoredSource);
	}
	authoredSources(out);
	if ('action' in template && isPlainObject(template.inputs)) WRITTEN.set(out, writtenRecord(template));
	// Only what a prop or a template argument holds is read again.
	if (budget.data) AUTHORED.add(out);
	return out;
};

const repeatCount = (raw: unknown, max: unknown, limit: LimitValue): number => {
	const wanted = Math.round(Number(raw) || 0);
	return Number.isFinite(wanted) && wanted > 0 ? listLength(wanted, max, limit) : 0;
};

export type TemplateResolverOptions = {
	preserveUnboundTokens?: boolean;
	onExhausted?: () => void;
	/** The page or component owner's tier limits. */
	limits?: FeatureLimits;
	/** Draw a live surface progressively instead of resolving everything now. */
	progressive?: boolean;
	guard?: WorkGuard;
	/** Draw a map's children per point ('point', what progressive does too). */
	markers?: MarkerMode;
	/** Reuse unchanged keyed rows across resolves of one live component. */
	rowCache?: TemplateRowCache;
};

const UNGUARDED: WorkGuard = { step: () => {}, allocate: () => {}, resume: () => {} };
const startBudget = ({ limits = DEFAULT_FEATURE_LIMITS, guard = createWorkGuard({ holdMs: BROWSER_HOLD_MS }), progressive = false, markers = progressive ? 'point' : 'none', preserveUnboundTokens, rowCache }: TemplateResolverOptions): ResolveBudget => ({
	left: limits.renderedValues, chars: limits.renderedChars, limits, guard, slice: progressive ? DRAW_SLICE : null, data: 0, drawn: 0, inputs: 0, rows: 0, finish: (tree) => tree, rowPath: '', markers,
	...(preserveUnboundTokens ? { preserveUnboundTokens } : {}),
	...(rowCache ? { rowCache } : {})
});

// One budget per resolver — nested repeats, ttActionInputs subtrees and sibling
// nodes all share it. Server media discovery resolves several stored render
// positions on ONE budget. Unknown runtime tokens must not collapse into another
// attachment id there; ordinary UI resolution keeps its empty-token behavior.
export const createTemplateResolver = (options: TemplateResolverOptions = {}) => {
	const budget = startBudget(options);
	return (template: unknown, scope: ComponentScope = {}): unknown => {
		const refs = copiedMediaRefs(isPlainObject(template) ? template.ttMediaRefs : undefined);
		budget.finish = (tree) => mapResolvedCopiedMedia(tree, refs, budget);
		budget.memo = hidden<MarkerMemo>(scope, MARKER_MEMO)?.expressions;
		// A caller's own guard measures everything it does; ours measures one resolve.
		if (!options.guard) budget.guard.resume();
		options.rowCache?.nextGeneration();
		const resolved = resolveNode(template, scope, budget);
		if (spent(budget)) options.onExhausted?.();
		return budget.finish(resolved);
	};
};

export const resolveTemplate = (template: unknown, scope: ComponentScope = {}): unknown => createTemplateResolver()(template, scope);

/** resolveTemplate for a value an expanded block draws: a map in it keeps its
 * marker for the renderer to draw per point. */
export const resolveDrawnValue = (template: unknown, scope: ComponentScope = {}): unknown => createTemplateResolver({ markers: 'point' })(template, scope);

/** An expanded ttLet block's scope for its children (undefined: draw onError). */
export const resolveLetScope = (spec: unknown, scope: ComponentScope = {}): ComponentScope | undefined =>
	letScope(isPlainObject(spec) ? spec : {}, scope, { ...startBudget({}), memo: hidden<MarkerMemo>(scope, MARKER_MEMO)?.expressions });

// `query` as a whole word, optionally followed by `.<key>`. A preceding `.`
// means some other value's `query` member (`{item.query}`), not page state.
const QUERY_REFERENCE = /(?:^|[^A-Za-z0-9_$.])query(?![A-Za-z0-9_$])(?:\.([A-Za-z_][A-Za-z0-9_-]*))?/g;
const QUERY_SCAN_NODES = 200_000;

/** The `$ui` steps written on one node: its control's inputs, its tt-effect's
 * `run` or its ttSnap stops' runs, with the steps of a batch. Each step's `op` names an operation. */
export const uiStepsOf = (node: Record<string, unknown>): Record<string, unknown>[] =>
	[node.ttActionInputs, node['data-tt-action-inputs'], node.tag === 'tt-effect' && isPlainObject(node.props) ? node.props.run : undefined,
		...[node.ttSnap, node['data-tt-snap']].flatMap((spec) => (isSnapSpec(spec) ? spec.stops.flatMap((stop) => stop.run) : []))]
		.flat().filter(isPlainObject)
		.flatMap((step) => (step.op === 'batch' && Array.isArray(step.steps) ? step.steps.filter(isPlainObject) : [step]));

/** The page-state keys a template can read, so a change to any other key can
 * leave it as drawn. Null whenever that cannot be shown: `query` read whole,
 * a computed path, the word in authored text, or a template too big to scan.
 * Null only ever costs a redraw, never a stale one. */
export const templateQueryKeys = (template: unknown): Set<string> | null => {
	const keys = new Set<string>();
	const seen = new Set<object>();
	const steps = new Set<object>();
	const stack: unknown[] = [template];
	let visited = 0;
	while (stack.length) {
		const node = stack.pop();
		if (++visited > QUERY_SCAN_NODES) return null;
		if (typeof node === 'string') {
			if (!node.includes('query')) continue;
			for (const match of node.matchAll(QUERY_REFERENCE)) {
				if (!match[1]) return null;
				keys.add(match[1]);
			}
			continue;
		}
		if (!node || typeof node !== 'object' || seen.has(node)) continue;
		seen.add(node);
		if (Array.isArray(node)) for (const child of node) stack.push(child);
		else {
			for (const step of uiStepsOf(node as Record<string, unknown>)) steps.add(step);
			// `op: 'query'` in a $ui step names the operation; it reads nothing.
			for (const [key, value] of Object.entries(node)) if (key !== 'op' || value !== 'query' || !steps.has(node)) stack.push(key, value);
		}
	}
	return keys;
};

const MAP_REFERENCE = /\{map[.}]|^map(?:\.|$)/;
const READS_MAP = new WeakMap<object, boolean>();
/** Whether a marker can read the map's camera (`map.zoom`, `map.markerScale`),
 * so that one that cannot stays as drawn while the map zooms. True whenever
 * that cannot be shown: slot content written outside the marker, a Component
 * that is not at hand, or a template too big to scan. True only ever costs a
 * redraw, never a stale marker. */
export const markerReadsMap = (template: unknown, componentOf?: (ref: string) => unknown): boolean => {
	const cacheable = !componentOf && !!template && typeof template === 'object';
	const cached = cacheable ? READS_MAP.get(template as object) : undefined;
	if (cached !== undefined) return cached;
	const seen = new Set<object>();
	let visited = 0;
	const scan = (root: unknown, inComponent: boolean): boolean => {
		const stack: unknown[] = [root];
		while (stack.length) {
			const node = stack.pop();
			if (++visited > QUERY_SCAN_NODES) return true;
			if (typeof node === 'string' && MAP_REFERENCE.test(node)) return true;
			if (!node || typeof node !== 'object' || seen.has(node)) continue;
			seen.add(node);
			// A list that starts with "map" calls the function of that name.
			if (Array.isArray(node)) for (const child of node[0] === 'map' ? node.slice(1) : node) stack.push(child);
			else {
				const { type, component } = node as Record<string, unknown>;
				if ('ttSlot' in node && !inComponent) return true;
				if (type === 'component' && typeof component === 'string') {
					const found = componentOf?.(component);
					if (!found || scan(found, true)) return true;
				}
				for (const child of Object.values(node)) stack.push(child);
			}
		}
		return false;
	};
	const reads = scan(template, false);
	if (cacheable) READS_MAP.set(template as object, reads);
	return reads;
};

/** Resolve what one component draws, progressively and with the tab guarded.
 * Throws WorkGuardError when data that cannot be deferred holds the tab; a live
 * surface then offers to keep going with `patient`. */
export const resolveDrawing = (template: unknown, scope: ComponentScope = {}, options: { limits?: FeatureLimits; patient?: boolean; holdMs?: number; rowCache?: TemplateRowCache } = {}): unknown =>
	createTemplateResolver({ progressive: true, limits: options.limits, rowCache: options.rowCache, guard: options.patient ? UNGUARDED : createWorkGuard({ holdMs: options.holdMs ?? BROWSER_HOLD_MS }) })(template, scope);

/** A picture of somebody else's component with nothing running: a thumbnail
 * shows the beginning of its text, its own page (`whole`) all of it. One that
 * would hold the tab shows a short note instead. */
export const resolvePreview = (template: unknown, scope: ComponentScope = {}, whole = false): unknown => {
	const limits = whole ? DEFAULT_FEATURE_LIMITS : { ...DEFAULT_FEATURE_LIMITS, renderedChars: tighterLimit(DEFAULT_FEATURE_LIMITS.renderedChars, PREVIEW_CHARS) };
	try {
		return resolveDrawing(template, scope, { limits, holdMs: 1_000 });
	} catch {
		return { tag: 'p', children: ['This component is too busy to preview. Open it to use it.'] };
	}
};

// Stored map sources are executable references; map rows and source inputs are data.
export const literalMapSourceAction = (source: unknown): string | undefined => {
	if (!isPlainObject(source)) return undefined;
	const action = source.action;
	return typeof action === 'string' && action && action.length <= 128 && !/[{}$\s]/.test(action) ? action : undefined;
};

const showsAnyItem = (spec: Record<string, unknown>): boolean => paginates(spec) || ['where', 'search', 'sort'].some((key) => spec[key] !== undefined);
/** The stored items a ttEach can draw. A keyed list whose key is only known at
 * run time can draw the list under any key. */
const storedListValues = (spec: Record<string, unknown>, scope: ComponentScope): unknown[] => {
	const value = argValue(scope, String(spec.arg));
	if (spec.keyArg === undefined || !isPlainObject(value)) return listValues(value);
	const key = argValue(scope, String(spec.keyArg));
	return key === undefined ? Object.values(value).flatMap(listValues) : listValues(keyedScopeValue(scope, String(spec.arg), spec.keyArg));
};

export class StoredReferenceUnsupportedError extends Error {
	declare readonly reference?: string;
	constructor(message: string, reference?: string) {
		super(message); this.name = 'StoredReferenceUnsupportedError';
		// Diagnostic input remains non-enumerable: callers must never log a
		// potentially enormous/private stored value as an Error property.
		Object.defineProperty(this, 'reference', { value: reference, enumerable: false });
	}
}
/** `unshared`: a position that is checked when a collaborator saves and rebound
 * in a copy, but that gives a page's visitors nothing. */
export type StoredTemplateNode = { node: Record<string, any>; scope: ComponentScope; opaque: boolean; unshared: boolean };
/** An Action a stored template can run. `node[key]` holds its text, and `node`
 * is the record whose ttActionRefs rebind it in a copy. */
export type StoredTemplateAction = { action: string; raw: string; node: Record<string, any>; key: string; unshared: boolean };

// The map props that decide which points there are and what each one holds.
const MARKER_DATA = new Set(['points', 'transientRoute', 'markerGroupPath', ...MAP_SOURCES]);
const literalAction = (raw: string): boolean => !!raw && raw.length <= 128 && !/[{}$\s]/.test(raw);
// Data a control sends or a condition compares, never something it draws.
const DATA_KEYS = new Set(['ttSnap', 'data-tt-snap', 'ttActionInputs', 'ttActionRefs', 'ttMediaRefs', 'data-tt-action-inputs', 'data-tt-reorder-inputs']);

/** Action keys the walk below meets that saved arguments do not settle, and the
 * values that can settle them when the page is drawn, by name. */
export type ComputedActions = { keys: { text: string; scope: ComponentScope }[]; feeds: Map<string, unknown[]> };
export const feedComputedActions = (computed: ComputedActions | undefined, values: unknown, whole?: string): void => {
	if (!computed || values === undefined) return;
	const add = (name: string, value: unknown) => { const known = computed.feeds.get(name); if (known) known.push(value); else computed.feeds.set(name, [value]); };
	if (isPlainObject(values)) for (const name of Object.keys(values)) add(name, values[name]);
	// Values handed on through a wrapper have no names of their own.
	if (whole && (!isPlainObject(values) || Object.keys(values).some((name) => name.startsWith('tt')))) add(whole, values);
};

/** The one traversal of a stored template: every place the resolver above reads
 * a control, a source or a drawn node from, in every authored branch, with the
 * same wrapper precedence. Arguments are data, never new template syntax, and
 * values known only at run time stay unbound. It is a walk of the stored
 * program, not a render: iterator frames retain ancestry, not expanded output,
 * and null steps let a disk-backed consumer yield.
 *
 * With a `budget` (server discovery) an Action key that is still bound after the
 * saved arguments are filled in is not a reference, and goes to `computed` when
 * the caller asks for those. Without one (backups) it
 * throws StoredReferenceUnsupportedError, as does output that cannot be known. */
export function* walkStoredTemplate(template: unknown, scope: ComponentScope = {}, { signal, budget, computed }: { signal?: AbortSignal; budget?: ResolveBudget; computed?: ComputedActions } = {}): Generator<StoredTemplateNode | StoredTemplateAction | null> {
	// 'values' is data a template may draw from at any depth (ttUse props, a slot
	// bind); 'props', 'source' and 'action' are what a wrapper there resolves to.
	type Position = 'node' | 'values' | 'props' | 'source' | 'action';
	type Part = { value: any; scope: ComponentScope; position: Position; opaque: boolean; unshared: boolean; holder?: Record<string, any>; key?: string; shares?: readonly string[]; row?: boolean; quiet?: boolean; marker?: boolean };
	// A child template draws its slot inside a map marker, so slot content reads
	// that point. Bodies are walked before the nodes that use them.
	let slotInMarker = false;
	const report = (value: unknown, scope: ComponentScope, holder?: Record<string, any>): void => {
		if (!computed) return;
		const text = typeof value === 'string' ? value : JSON.stringify(value);
		computed.keys.push({ text: holder?.ttActionRefs ? `${text} ${JSON.stringify(holder.ttActionRefs)}` : text, scope });
	};
	// Point data may itself read an argument that has one of the marker's names.
	const feedMarkers = (data: unknown, scope: ComponentScope): void => {
		const values = [data, ...MARKER_NAMES.map((name) => scope[name])];
		feedComputedActions(computed, { point: values, item: values, markerGroup: values });
	};
	const active = new WeakSet<object>();
	const stack: { parts: Iterator<Part>; owner?: object }[] = [{ parts: [{ value: template, scope, position: 'node', opaque: false, unshared: false } as Part].values() }];
	const parts = function* (part: Part): Generator<Part> {
		const { value, scope: current, position, opaque, holder, key, marker } = part;
		let { unshared } = part;
		const next = (child: unknown, childScope = current, more: Partial<Part> = {}): Part => ({ value: child, scope: childScope, position, opaque, unshared, holder, key, marker, ...more });
		// A list, a slot or an expression can draw a key, but none of them is one.
		if (position === 'action' && (Array.isArray(value) || (!opaque && ['ttExpr', 'ttFormat', 'ttCount', 'ttUse', 'ttSlot'].some((name) => name in value)))) report(value, current, holder);
		if (Array.isArray(value)) { if (position === 'node' || position === 'values') for (const child of value) yield next(child); return; }
		if (!opaque) {
			if ('ttTemplate' in value) { yield next(value.ttTemplate, current, { unshared: unshared || !part.row }); return; }
			if ('ttArg' in value) {
				if (position !== 'action' && (budget || position !== 'node')) return;
				const bound = argValue(current, String(value.ttArg));
				const selected = bound ?? (position === 'action' && typeof value.fallback === 'string' ? argValue(current, value.fallback) : undefined);
				// A fallback stands in only until the page is drawn, so it settles nothing.
				if (bound === undefined) report(value, current, holder);
				if (selected === undefined && !budget) throw new StoredReferenceUnsupportedError('Runtime-dependent stored render output');
				yield next(selected, current, { opaque: true }); return;
			}
			if ('ttMap' in value) {
				yield next(value.ttMap?.default);
				if (isPlainObject(value.ttMap?.values)) for (const branch of Object.keys(value.ttMap.values)) yield next(value.ttMap.values[branch]);
				return;
			}
			if ('ttIf' in value) { yield next(value.ttIf?.then); yield next(value.ttIf?.else); return; }
			const formatted = 'ttFormat' in value || 'ttCount' in value;
			unshared ||= formatted;
			if ('ttExpr' in value) { yield next(value.onError); return; }
			if ('ttLet' in value) {
				// Bound names are worked out at run time, so the node is visited with
				// them unbound, like an unknown loop value.
				const names = isPlainObject(value.ttLet?.bind) ? Object.keys(value.ttLet.bind) : [];
				feedComputedActions(computed, value.ttLet?.bind);
				yield next(value.ttLet?.onError);
				yield next(value.ttLet?.node, { ...current, ...Object.fromEntries(names.map((name) => [name, undefined])) });
				return;
			}
			if ('ttTemplates' in value) {
				// A template's props, slot values and page context are run-time
				// values: each body is visited once with them unbound.
				feedComputedActions(computed, value.ttTemplates);
				for (const [, body] of templateDefinitions(value.ttTemplates)) yield next(body, { props: undefined, slot: undefined });
				if (!templatesHost(value)) { yield next(value.node); return; }
			}
			if ('ttUse' in value) {
				feedComputedActions(computed, value.props, 'props');
				feedComputedActions(computed, slotsOf(value));
				yield next(value.fallback);
				for (const content of Object.values(slotsOf(value))) {
					yield next(content, { ...current, slot: undefined });
					if (budget && slotInMarker && MARKER_NAMES.some((name) => current[name] !== undefined)) yield next(content, markerScope({ ...current, slot: undefined }), { unshared: true });
				}
				yield next(value.props, current, { position: 'values', unshared: true });
				return;
			}
			if ('ttSlot' in value) { slotInMarker ||= !!marker; feedComputedActions(computed, value.bind, 'slot'); yield next(value.fallback); yield next(value.bind, current, { position: 'values', unshared: true }); return; }
			if (formatted) return;
			if ('ttMerge' in value) {
				if (!budget && position === 'node') throw new StoredReferenceUnsupportedError('Stored render merge needs an exact output adapter');
				if (Array.isArray(value.ttMerge)) for (const merged of value.ttMerge) yield next(merged);
				return;
			}
			if ('ttRepeat' in value) {
				const spec = isPlainObject(value.ttRepeat) ? value.ttRepeat : {}, raw = spec.arg !== undefined ? argValue(current, String(spec.arg)) : spec.count;
				let count = budget ? repeatCount(raw, spec.max, budget.limits.repeatItems) : Math.max(0, Math.round(Number(raw) || 0));
				if (!budget && Number(spec.max) > 0) count = Math.min(count, Number(spec.max));
				if (!Number.isSafeInteger(count)) throw new StoredReferenceUnsupportedError('Non-finite stored repeat');
				if (!count) yield next(spec.node, { ...current, index: undefined, n: undefined });
				for (let index = 0; index < count; index++) yield next(spec.node, { ...current, index, n: index + 1 });
				return;
			}
			if ('ttEach' in value) {
				const spec = isPlainObject(value.ttEach) ? value.ttEach : {};
				// A window (offsetArg, maxArg, pageArg...) or a selection (where, search,
				// sort) can show any item at run time, so every one is visited, and the
				// pager nodes around them.
				const raw = budget ? storedListValues(spec, current) : keyedScopeValue(current, String(spec.arg), spec.keyArg);
				const keys = isPlainObject(raw) ? Object.keys(raw) : null;
				const total = Array.isArray(raw) ? raw.length : keys?.length ?? 0;
				const count = showsAnyItem(spec) ? total : budget ? listLength(total, spec.max, budget.limits.listItems) : Number(spec.max) > 0 ? Math.min(total, Math.trunc(Number(spec.max))) : total;
				if (computed) {
					const drawn = ['node', 'before', 'after', 'empty'];
					feedComputedActions(computed, { item: Object.entries(spec).filter(([name]) => !drawn.includes(name)) });
				}
				yield next(spec.empty);
				yield next(spec.before, { ...current, list: undefined, total: undefined });
				yield next(spec.after, { ...current, list: undefined, total: undefined });
				if (!count) yield next(spec.node, { ...current, item: undefined, index: undefined, collection: undefined, n: undefined, count: undefined, first: undefined, last: undefined });
				for (let index = 0; index < count; index++) yield next(spec.node, { ...current, item: keys ? { key: keys[index], value: raw[keys[index]] } : raw[index], index, n: index + 1, count, first: index === 0, last: index === count - 1, ...(spec.keyArg === undefined || budget ? {} : { total, remaining: total - count }) });
				return;
			}
		}
		if (position === 'action') return;
		if (position === 'source') { yield next(value.action, current, { position: 'action', holder: value, key: 'action', quiet: true }); return; }
		// A template or a slot can also stand for an element's attributes.
		if (position !== 'node' || !opaque) {
			for (const [name, entry] of Object.entries(value)) {
				if (MARKER_DATA.has(name)) feedMarkers(entry, current);
				if (ACTION_PROP.test(name)) {
					// The same text as the element's ttAction, which draws this attribute.
					if (!opaque && !(typeof entry === 'string' && name === 'data-tt-action' && holder?.ttAction === entry)) yield next(entry, current, { position: 'action', holder: value, key: name, unshared: true });
				}
				else if (SOURCE_PROPS.has(name) && !opaque) yield next(entry, current, { position: 'source', unshared: unshared || !(part.shares?.includes(name) && literalMapSourceAction(entry)) });
				else if (DRAWN_PROPS.has(name) && position !== 'values') {
					// Only a collection resolves its row template a second time, per item.
					const row = !!part.shares?.includes(name);
					yield next(entry, name === 'itemTemplate' ? { ...current, item: undefined, index: undefined, collection: undefined } : current, { position: 'node', unshared: unshared || !row, row });
				}
			}
			if (position === 'props') return;
		}
		if (!opaque && typeof value.ttAction === 'string') yield next(value.ttAction, current, { position: 'action', holder: value, key: 'ttAction' });
		// A ttReorder Action is held by its spec, where the resolver reads its refs.
		if (!opaque && isPlainObject(value.ttReorder) && typeof value.ttReorder.action === 'string') yield next(value.ttReorder.action, current, { position: 'action', holder: value.ttReorder, key: 'action' });
		// A map's children are drawn per point, so its names are unbound there.
		const drawn: [ComponentScope, Partial<Part>] = !opaque && isMapNode(value) ? [markerScope(current), { marker: true }] : [current, {}];
		// Point data can come from anywhere in props that a wrapper works out.
		if (computed && isPlainObject(value.props) && Object.keys(value.props).some((name) => name.startsWith('tt')) && (isMapNode(value) || !templatesHost(value)))
			feedMarkers(value.props, current);
		if (position === 'values') {
			for (const [name, entry] of Object.entries(value)) if (!DATA_KEYS.has(name)) yield name === 'children' || name === 'rawChildren' ? next(entry, ...drawn) : next(entry);
			return;
		}
		yield next(value.props, current, { position: 'props', holder: value, shares: value.tag === 'tt-mapbox' ? MAP_SOURCES : value.tag === 'tt-collection' || value.chakra === 'Collection' ? ['source', 'itemTemplate'] : undefined });
		yield next(value.children, ...drawn);
		yield next(value.rawChildren, ...drawn);
	};
	while (stack.length) {
		signal?.throwIfAborted();
		if (budget && spent(budget)) return;
		const frame = stack[stack.length - 1], step = frame.parts.next();
		if (step.done) { stack.pop(); if (frame.owner) active.delete(frame.owner); continue; }
		const part = step.value, { value, position, holder, key } = part;
		yield null;
		if (position === 'action' && holder && key && (typeof value === 'string' || typeof value === 'number')) {
			const raw = (part.opaque ? String(value) : budget ? substitute(String(value), part.scope, budget) : storedReferenceText(String(value), part.scope)).trim();
			if (raw.includes('{')) report(raw, part.scope, holder);
			if (literalAction(raw)) yield { action: actionReference(holder, raw), raw, node: holder, key, unshared: part.unshared };
			else if (!budget && !part.quiet && (raw.includes('{') || key === 'ttAction' || isReorderSpec(holder))) throw new StoredReferenceUnsupportedError('Runtime-dependent executable Action reference');
			continue;
		}
		if (!value || typeof value !== 'object') continue;
		if (budget) spendValue(budget);
		if (active.has(value)) throw new StoredReferenceUnsupportedError('Cyclic stored template value');
		if (!Array.isArray(value) && (position === 'node' || position === 'values')) yield { node: value, scope: part.scope, opaque: part.opaque, unshared: part.unshared };
		active.add(value);
		stack.push({ parts: parts(part), owner: value });
	}
}

/** Server discovery: the same walk with the renderer's own limits and a guard. */
export const visitStoredTemplate = (template: unknown, scope: ComponentScope, visit: (step: StoredTemplateNode | StoredTemplateAction) => void, guard?: WorkGuard, computed?: ComputedActions): void => {
	for (const step of walkStoredTemplate(template, scope, { budget: startBudget({ guard, preserveUnboundTokens: true }), computed })) if (step) visit(step);
};
export const visitStoredTemplateActions = (template: unknown, scope: ComponentScope, visit: (action: string, node: Record<string, any>, raw: string, found: StoredTemplateAction) => void, guard?: WorkGuard, computed?: ComputedActions): void =>
	visitStoredTemplate(template, scope, (step) => { if ('raw' in step) visit(step.action, step.node, step.raw, step); }, guard, computed);

/** Worker traversals of the same walk; see walkStoredTemplate. */
export function* iterateStoredTemplateNodes(template: unknown, scope: ComponentScope = {}, signal?: AbortSignal): Generator<StoredTemplateNode | null> {
	for (const step of walkStoredTemplate(template, scope, { signal })) {
		if (!step) yield null;
		else if (!('raw' in step)) yield step;
	}
}
export function* iterateStoredTemplateActions(template: unknown, scope: ComponentScope, signal?: AbortSignal): Generator<StoredTemplateAction | null> {
	for (const step of walkStoredTemplate(template, scope, { signal })) {
		if (!step) yield null;
		else if ('raw' in step) yield step;
	}
}

/** Same own-property token rules as rendering. A reference is short; stop
 * before building amplified text that cannot be a valid executable identity. */
export function storedReferenceText(template: string, scope: ComponentScope, maximum = 128): string {
	let text = '', offset = 0;
	for (const match of template.matchAll(TOKEN_PATTERN)) {
		text += template.slice(offset, match.index);
		const value = argValue(scope, match[1]);
		text += value == null ? match[0] : scalarText(value);
		if (text.length > maximum) throw new StoredReferenceUnsupportedError('Stored reference text exceeds its protocol identity size');
		offset = match.index! + match[0].length;
	}
	text += template.slice(offset);
	if (text.length > maximum) throw new StoredReferenceUnsupportedError('Stored reference text exceeds its protocol identity size');
	return text;
}

// ---------------------------------------------------------------------------

export const sanitizeArgSpecs = (raw: unknown): ComponentArgSpec[] => {
	if (!Array.isArray(raw)) return [];
	const specs: ComponentArgSpec[] = [];
	for (const entry of raw) {
		if (!isPlainObject(entry) || typeof entry.name !== 'string' || (entry.type !== undefined && typeof entry.type !== 'string')) continue;
		specs.push(entry as unknown as ComponentArgSpec);
	}
	return specs;
};

export const defaultsFromArgs = (args: ComponentArgSpec[]): ComponentArgValues => {
	const scope: ComponentArgValues = {};
	for (const spec of args) {
		scope[spec.name] = spec.default;
	}
	return scope;
};

/** The older input hints; an argument without one of these holds any Thing value. */
export const ARG_INPUT_HINTS = new Set(['string', 'text', 'number', 'boolean', 'enum', 'color']);
export const hasInputHint = (spec: ComponentArgSpec) => typeof spec.type === 'string' && ARG_INPUT_HINTS.has(spec.type);

// Coerce one tester input back into the arg's space. An argument with no
// input hint keeps the Thing value its editor gives.
export const coerceArgValue = (spec: ComponentArgSpec, raw: unknown): unknown => {
	if (!hasInputHint(spec)) return raw;
	if (spec.type === 'boolean') return typeof raw === 'boolean' ? raw : raw === 'true';
	if (spec.type === 'number') {
		const value = Number(raw);
		if (!Number.isFinite(value)) return typeof spec.default === 'number' ? spec.default : 0;
		const min = typeof spec.min === 'number' ? spec.min : -Infinity;
		const max = typeof spec.max === 'number' ? spec.max : Infinity;
		return Math.min(max, Math.max(min, value));
	}
	const text = typeof raw === 'string' ? raw : String(raw);
	if (spec.type === 'enum') {
		return spec.values?.includes(text) ? text : spec.values?.[0] ?? '';
	}
	return typeof spec.maxLength === 'number' ? text.slice(0, spec.maxLength) : text;
};
