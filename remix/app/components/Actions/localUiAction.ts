// Local controls use the same declarative binding as server Actions, but can
// only change plain presentation values: in this component instance, or with
// `scope: 'page'` in the page state every component reads as {query.<name>}.
// How many values and how long they may be are tier settings.
// They cannot overwrite the page runtime, resolve a path, or execute code.
import { MAX_PAGINATION_CURSOR_CHARS, isPaginationCursorKey } from '~/schemas/paginationCursor';
import { DEFAULT_FEATURE_LIMITS, exceedsLimit, type FeatureLimits } from '../../api/utils/subscriptions/featureLimits';

export const LOCAL_UI_ACTION = '$ui';
/** Per-item state of one component instance: { [itemKey]: { key: value } }.
 * A keyed ttEach row reads its own entry as {itemState.<key>}. */
export const ITEM_STATES = 'itemStates';
const BANNED_ITEMS = new Set(['__proto__', 'constructor', 'prototype']);
/** The name an item's state is held under, or null when it may not have any. */
export const itemName = (value: unknown): string | null =>
	(typeof value === 'string' && value !== '' && value.length <= 512 && !BANNED_ITEMS.has(value)) || (typeof value === 'number' && Number.isFinite(value)) ? String(value) : null;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype', 'result', 'last', 'viewer', 'query', 'state', 'refreshing', 'targetIdentity', 'error', 'installing', 'installAvailable', 'hasSource', 'pending', 'pendingAction', 'page', ITEM_STATES]);
const scalar = (value: unknown, limits: FeatureLimits): value is string | number | boolean =>
	typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && !exceedsLimit(limits.stateValueChars, value.length));
const validKey = (key: string) => /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(key) && !RESERVED.has(key);
export const reduceLocalUi = (
	current: Record<string, unknown>,
	defaults: Record<string, unknown>,
	input: Record<string, unknown>,
	limits: FeatureLimits = DEFAULT_FEATURE_LIMITS
): Record<string, unknown> => {
	const fits = (values: Record<string, unknown>) => !exceedsLimit(limits.stateValues, Object.keys(values).length);
	// `item: "{itemKey}"` scopes any operation to one row of a keyed list: the
	// useState of that card (expanded, selected tab, photo index…).
	if (input.item !== undefined) {
		const name = itemName(input.item);
		if (name === null) return current;
		const states = current[ITEM_STATES] && typeof current[ITEM_STATES] === 'object' && !Array.isArray(current[ITEM_STATES]) ? (current[ITEM_STATES] as Record<string, Record<string, unknown>>) : {};
		const previous = Object.prototype.hasOwnProperty.call(states, name) ? states[name] : {};
		const { item: _item, scope: _scope, ...step } = input;
		const next = reduceLocalUi(previous, {}, step, limits);
		if (next === previous) return current;
		const copy: Record<string, Record<string, unknown>> = { ...states };
		Object.defineProperty(copy, name, { value: next, enumerable: true, configurable: true, writable: true });
		return { ...current, [ITEM_STATES]: copy };
	}
	if (input.op === 'reset') return {};
	if (input.op === 'patch') {
		if (!input.values || typeof input.values !== 'object' || Array.isArray(input.values)) return current;
		const entries = Object.entries(input.values);
		if (!entries.length || entries.some(([key, value]) => !validKey(key) || !scalar(value, limits))) return current;
		const next = { ...current, ...input.values };
		return fits(next) ? next : current;
	}
	const key = typeof input.key === 'string' ? input.key : '';
	if (!validKey(key)) return current;
	const previous = Object.prototype.hasOwnProperty.call(current, key)
		? current[key]
		: Object.prototype.hasOwnProperty.call(defaults, key)
		? defaults[key]
		: undefined;
	let value: unknown;
	if (input.op === 'set') value = input.value;
	else if (input.op === 'toggle') value = !(previous === true || previous === 'true');
	else if (input.op === 'increment') {
		const step = Number(input.step ?? 1);
		if (!Number.isFinite(step)) return current;
		value = Math.max(
			Number.isFinite(Number(input.min)) ? Number(input.min) : -1e6,
			Math.min(Number.isFinite(Number(input.max)) ? Number(input.max) : 1e6, (Number(previous) || 0) + step)
		);
	} else if (input.op === 'cycle' && Array.isArray(input.values) && input.values.length && input.values.every((entry) => scalar(entry, limits))) {
		value = input.values[(input.values.findIndex((entry) => String(entry) === String(previous)) + 1) % input.values.length];
	} else return current;
	if (!scalar(value, limits)) return current;
	const clears = input.clear === undefined ? [] : input.clear;
	if (!Array.isArray(clears) || clears.some((entry) => typeof entry !== 'string' || !validKey(entry) || entry === key))
		return current;
	const next = { ...current, ...Object.fromEntries(clears.map((entry) => [entry, ''])), [key]: value };
	return fits(next) ? next : current;
};

const PAGE_STATE_OPS = new Set(['set', 'toggle', 'increment', 'cycle', 'patch', 'reset']);
export const isPageStateInput = (input: Record<string, unknown>): boolean => input.scope === 'page' && PAGE_STATE_OPS.has(String(input.op));

/** One change to the page state shared by every component on a page. `reset`
 * with `keys` clears only those, so "Clear filters" leaves other state alone. */
export const reducePageState = (current: Record<string, string>, input: Record<string, unknown>, limits: FeatureLimits = DEFAULT_FEATURE_LIMITS): Record<string, string> => {
	let next: Record<string, unknown>;
	if (input.op === 'reset' && Array.isArray(input.keys)) next = Object.fromEntries(Object.entries(current).filter(([key]) => !(input.keys as unknown[]).includes(key)));
	else {
		const values = Array.isArray(input.value) && input.value.every((entry) => typeof entry === 'string') ? { ...input, value: JSON.stringify(input.value) } : input;
		next = reduceLocalUi(current, {}, values, { ...limits, stateValues: limits.pageStateValues });
		if (next === current) return current;
	}
	const query = localQueryParams(next, limits);
	return query ? Object.fromEntries(query) : current;
};

/** What a field says now. An emptied number in page state means "not set". */
export const localFieldInput = (field: HTMLInputElement, input: Record<string, unknown>): Record<string, unknown> => {
	const numeric = field.type === 'number' || field.type === 'range';
	return { ...input, op: 'set', value: field.type === 'checkbox' ? field.checked : numeric && (input.scope !== 'page' || field.value !== '') ? Number(field.value) : field.value };
};

export const MODIFIER_ACTION_INPUTS = 'data-tt-modifier-action-inputs';

/** A $ui link with an href runs its operation on a plain primary click (or
 * Enter) instead of navigating; a modified or non-primary click leaves the
 * browser to open the href (new tab, window or download). Saved-Action links
 * always run their Action: their href may be only a placeholder. */
export const linkOpensNatively = (
	event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean },
	control: { tagName: string; hasAttribute(name: string): boolean; getAttribute(name: string): string | null }
): boolean =>
	control.tagName === 'A' && control.hasAttribute('href') && control.getAttribute('data-tt-action') === LOCAL_UI_ACTION &&
	(event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

type SelectionMember = string | number;
/** `anchor` is the member toggled last: where a Shift range starts. */
export type PageSelection = Record<string, { items: SelectionMember[]; count: number; context?: SelectionMember; anchor?: SelectionMember }>;
export const PAGE_SELECTION_OPS = new Set(['toggle-member', 'set-members', 'clear-selection']);
export const isSelectionKey = (key: unknown): key is string => typeof key === 'string' && validKey(key);
const isSelectionMember = (value: unknown): value is string | number =>
	(typeof value === 'string' && value.trim() !== '') || (typeof value === 'number' && Number.isFinite(value));

export function reducePageSelection(current: PageSelection, input: Record<string, unknown>): PageSelection {
	const { key, value } = input;
	const context = isSelectionMember(input.context) ? input.context : undefined;
	if (input.context !== undefined && context === undefined) return current;
	if (!isSelectionKey(key)) return current;
	if (input.op === 'clear-selection') {
		if (!Object.prototype.hasOwnProperty.call(current, key) || (context !== undefined && current[key].context !== context)) return current;
		const next = { ...current };
		delete next[key];
		return next;
	}
	const entry = Object.prototype.hasOwnProperty.call(current, key) && current[key].context === context ? current[key] : undefined;
	const previous = entry?.items ?? [];
	const keep = (items: SelectionMember[], anchor: SelectionMember | undefined): PageSelection => ({
		...current, [key]: { items, count: items.length, ...(context === undefined ? {} : { context }), ...(anchor === undefined ? {} : { anchor }) }
	});
	if (input.op === 'set-members') {
		const { values, mode = 'replace' } = input;
		if (!Array.isArray(values) || !values.every(isSelectionMember)) return current;
		const given = new Set(values);
		let items: SelectionMember[];
		if (mode === 'replace') items = [...given];
		else if (mode === 'add') items = [...new Set([...previous, ...values])];
		else if (mode === 'remove') items = previous.filter((member) => !given.has(member));
		else return current;
		return entry && items.length === previous.length && items.every((member, index) => member === previous[index]) ? current : keep(items, entry?.anchor);
	}
	if (input.op !== 'toggle-member' || !isSelectionMember(value)) return current;
	const items = previous.includes(value) ? previous.filter((member) => member !== value) : [...previous, value];
	return keep(items, value);
}

type ModifierSelection = { op: 'toggle-member'; scope: 'page'; key: string; value: SelectionMember; context?: SelectionMember };
const readModifierSelection = (value: string | null): (ModifierSelection & { range: boolean }) | null => {
	try {
		const input = JSON.parse(value || 'null');
		if (input?.op === 'toggle-member' && input.scope === 'page' && isSelectionKey(input.key) && isSelectionMember(input.value) &&
			(input.context === undefined || isSelectionMember(input.context))) {
			return { op: input.op, scope: input.scope, key: input.key, value: input.value, context: input.context, range: input.range === true };
		}
	} catch {}
	return null;
};

/** The one page-state change a Shift gesture makes: add the rows from the
 * member toggled last to this one, in the order they are on the page. `rows`
 * holds each drawn row's modifier input, and null for a virtualized row that is
 * not drawn. When an end or a row between is out of sight (nothing toggled yet,
 * filtered out, not drawn) it toggles this row only and never guesses. */
export function rangeSelectionInput(toggle: ModifierSelection, rows: (string | null)[], selection: PageSelection): Record<string, unknown> {
	const entry = Object.prototype.hasOwnProperty.call(selection, toggle.key) ? selection[toggle.key] : undefined;
	if (entry?.anchor === undefined || entry.context !== toggle.context) return toggle;
	const order = rows.flatMap((attribute) => {
		if (attribute === null) return [null];
		const row = readModifierSelection(attribute);
		return row?.range && row.key === toggle.key && row.context === toggle.context ? [row.value] : [];
	});
	const from = order.indexOf(entry.anchor), to = order.indexOf(toggle.value);
	// A row may carry the gesture on two controls.
	const values = [...new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1))];
	if (from < 0 || to < 0 || values.includes(null)) return toggle;
	return { op: 'set-members', scope: 'page', key: toggle.key, context: toggle.context, values, mode: 'add' };
}

export function modifierSelectionInput(
	event: { type: string; button: number; detail: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean },
	value: string | null
): { input: ModifierSelection; range: boolean } | null {
	if (!value || event.button !== 0 || event.altKey) return null;
	// Shift with a click, or with Space or Enter on the focused row (detail 0).
	const range = event.type === 'click' && event.shiftKey;
	if (event.shiftKey && !range) return null;
	const modified = event.type === 'contextmenu' ? event.ctrlKey : event.type === 'click' && event.detail > 0 && (event.ctrlKey || event.metaKey);
	if (!modified && !range) return null;
	const row = readModifierSelection(value);
	if (!row || (range && !row.range)) return null;
	const { range: _range, ...input } = row;
	return { input, range };
}

// In-page selection uses the same reserved keys as navigation. List fields
// use a JSON string so each option value survives the scalar query binding.
export function localQueryParams(params: unknown, limits: FeatureLimits = DEFAULT_FEATURE_LIMITS): URLSearchParams | null {
	if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
	const values = Object.entries(params);
	if (exceedsLimit(limits.pageStateValues, values.length)) return null;
	const query = new URLSearchParams();
	for (const [key, value] of values) {
		if (!/^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(key) || ['key', 'mode', '__proto__', 'constructor', 'prototype'].includes(key)) return null;
		if (isPaginationCursorKey(key) && (typeof value !== 'string' || value.length > MAX_PAGINATION_CURSOR_CHARS)) return null;
		if (typeof value === 'string' || scalar(value, limits)) query.set(key, String(value));
		else if (Array.isArray(value) && value.every(entry => typeof entry === 'string')) query.set(key, JSON.stringify(value));
		else return null;
	}
	return query;
}

// Explicit user navigation stays on the current Builder page.
export function localQueryHref(pageId: string | null, params: unknown): string | null {
	if (!pageId || !/^[A-Za-z0-9_-]{1,160}$/.test(pageId)) return null;
	const query = localQueryParams(params);
	return query ? `/p/${encodeURIComponent(pageId)}?${query.toString()}` : null;
}

// Form navigation is opt-in and only collects explicitly declared parameter
// names. The caller uses gatherFormFields, which excludes credentials/files.
// Empty text wins; untouched or excluded fields preserve authored defaults.
export function localQueryFormInput(input: Record<string, unknown>, fields: Record<string, unknown>): Record<string, unknown> {
	if (input.op !== 'query' || input.form !== true || !input.params || typeof input.params !== 'object' || Array.isArray(input.params)) return input;
	return { ...input, params: Object.fromEntries(Object.entries(input.params).map(([key, value]) => [key,
		Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : value
	])) };
}
