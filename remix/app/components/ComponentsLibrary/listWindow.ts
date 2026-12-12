import { isUnlimited, type LimitValue } from '../../api/utils/subscriptions/featureLimits';

// Which part of a ttEach list is drawn, and what a pager needs to say about it.
// Everything here is plain data read from the template and the scope: page
// state ({query.offset}), a component argument (pageSize) or a $ui value. No
// authored code runs.
//
//   ttEach: { arg: 'result.items', where, sort,
//             maxArg: 'query.limit', offsetArg: 'query.offset',   // or pageArg: 'query.page'
//             before: pager, after: pager, node: card }
//
// A window is opt-in. A ttEach without offset, offsetArg, maxArg, pageArg,
// before or after draws exactly what it always drew.

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** The template keys that turn a ttEach into a paged window. */
export const LIST_WINDOW_KEYS = ['offset', 'offsetArg', 'maxArg', 'pageArg', 'before', 'after'] as const;

export const paginates = (spec: Record<string, unknown>): boolean => LIST_WINDOW_KEYS.some((key) => spec[key] !== undefined);

/** A whole number from a template literal or a scope value ("12", 12, 12.7). */
export const wholeNumber = (value: unknown): number | undefined => {
	const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
	return Number.isFinite(number) ? Math.trunc(number) : undefined;
};

/** How many rows a window shows: a positive whole number, null for all, or
 * undefined for "not set" (use `max`). Like an empty filter, an empty value is
 * not set; "all", false and 0 show everything. */
const pageSizeOf = (value: unknown): number | null | undefined => {
	if (value === undefined || value === null || value === '') return undefined;
	if (value === 'all' || value === false) return null;
	const size = wholeNumber(value);
	return size === undefined ? undefined : size > 0 ? size : null;
};

export type ListInfo = {
	/** Items after where/search/sort, before the window. */
	total: number;
	/** Items drawn in this window. */
	count: number;
	/** Items skipped before the window (0-based index of the first drawn item). */
	offset: number;
	/** Rows per page; equals total when the window shows everything. */
	pageSize: number;
	/** True when a page size applies (maxArg / max is set). */
	limited: boolean;
	/** 1-based page number and page count (0 when the list is empty). */
	page: number;
	totalPages: number;
	/** 0-based, end exclusive, like Array.slice: items[startIndex..endIndex). */
	startIndex: number;
	endIndex: number;
	/** 1-based, inclusive, for "Showing 13–24 of 69" (0 when nothing shows). */
	from: number;
	to: number;
	hasMore: boolean;
	hasPrevious: boolean;
	nextOffset: number;
	previousOffset: number;
	nextPage: number;
	previousPage: number;
	/** Every matching item is drawn. */
	showingAll: boolean;
};

export type ListWindow = { offset: number; count: number; paged: boolean; info?: ListInfo };

/**
 * The slice of a selected list that a ttEach draws. `read` resolves a scope
 * path (page state, an argument, a $ui value); `tierLimit` is the plan's
 * listItems. Without a window key this is exactly the old `max` behaviour.
 */
export const listWindow = (spec: Record<string, unknown>, read: (path: string) => unknown, total: number, tierLimit: LimitValue | undefined): ListWindow => {
	const cap = (wanted: number) => (isUnlimited(tierLimit) ? wanted : Math.min(wanted, tierLimit as number));
	if (!paginates(spec)) {
		const max = Math.trunc(Number(spec.max) || 0);
		return { offset: 0, count: cap(max > 0 ? Math.min(total, max) : total), paged: false };
	}
	const argued = typeof spec.maxArg === 'string' ? pageSizeOf(read(spec.maxArg)) : undefined;
	// maxArg set to a value wins (including "all"); unset falls back to max.
	const pageSize = argued !== undefined ? argued : pageSizeOf(spec.max) ?? null;
	let offset = 0;
	const fromArg = typeof spec.offsetArg === 'string' ? wholeNumber(read(spec.offsetArg)) : undefined;
	const fromPage = typeof spec.pageArg === 'string' ? wholeNumber(read(spec.pageArg)) : undefined;
	if (fromArg !== undefined) offset = fromArg;
	else if (fromPage !== undefined && pageSize) offset = (Math.max(1, fromPage) - 1) * pageSize;
	else if (spec.offset !== undefined) offset = wholeNumber(spec.offset) ?? 0;
	offset = Math.max(0, offset);
	// A filter that shrinks the list never strands the viewer on an empty page:
	// an offset past the end shows the last page instead.
	if (total > 0 && offset >= total) offset = pageSize ? Math.floor((total - 1) / pageSize) * pageSize : 0;
	if (total === 0) offset = 0;
	const count = cap(Math.max(0, Math.min(total - offset, pageSize ?? Infinity)));
	const size = pageSize ?? total;
	const page = pageSize ? Math.floor(offset / pageSize) + 1 : total ? 1 : 0;
	const totalPages = pageSize ? Math.ceil(total / pageSize) : total ? 1 : 0;
	const endIndex = offset + count;
	const hasMore = endIndex < total;
	return {
		offset,
		count,
		paged: true,
		info: {
			total, count, offset, pageSize: size, limited: pageSize !== null, page, totalPages,
			startIndex: offset, endIndex, from: count ? offset + 1 : 0, to: endIndex,
			hasMore, hasPrevious: offset > 0,
			nextOffset: hasMore ? endIndex : offset,
			previousOffset: Math.max(0, offset - (pageSize ?? offset)),
			nextPage: hasMore ? page + 1 : page,
			previousPage: Math.max(page ? 1 : 0, page - 1),
			showingAll: offset === 0 && count === total
		}
	};
};

// ── Row keys ────────────────────────────────────────────────────────────────

const BANNED = new Set(['__proto__', 'constructor', 'prototype']);
const scalarKey = (value: unknown): string | undefined =>
	(typeof value === 'string' && value !== '') || (typeof value === 'number' && Number.isFinite(value)) ? String(value) : undefined;
const ownPath = (root: unknown, path: string): unknown => {
	let current = root;
	for (const segment of path.split('.')) {
		if (BANNED.has(segment) || !record(current) || !Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
		current = current[segment];
	}
	return current;
};

/** The field that identifies an item: keyField, else key, else the default
 * (null = keying is switched off with key: false). */
export const keyFieldOf = (spec: Record<string, unknown>): string | null | undefined => {
	if (spec.keyField === false || spec.key === false) return null;
	if (typeof spec.keyField === 'string' && spec.keyField) return spec.keyField;
	if (typeof spec.key === 'string' && spec.key) return spec.key;
	return undefined;
};

/** One item's identity: the named field, else `id`, else an object entry's
 * `key`, else a plain string or number item itself. */
export const itemKeyOf = (item: unknown, field: string | null | undefined): string | undefined => {
	if (field === null) return undefined;
	if (field) return scalarKey(ownPath(item, field));
	if (record(item)) return scalarKey(ownPath(item, 'id')) ?? scalarKey(ownPath(item, 'key'));
	return scalarKey(item);
};

/** Stable, unique keys for the drawn rows. A repeated identity gets a suffix so
 * siblings never share a key; undefined means "fall back to position". */
export const listKeys = (items: readonly unknown[], spec: Record<string, unknown>, offset = 0, count = items.length): (string | undefined)[] => {
	const field = keyFieldOf(spec);
	if (field === null) return new Array(count).fill(undefined);
	const seen = new Map<string, number>();
	const keys: (string | undefined)[] = [];
	for (let index = 0; index < count; index++) {
		const key = itemKeyOf(items[offset + index], field);
		if (key === undefined) {
			keys.push(undefined);
			continue;
		}
		const repeats = seen.get(key) ?? 0;
		seen.set(key, repeats + 1);
		keys.push(repeats ? `${key}~${repeats}` : key);
	}
	return keys;
};

export type VirtualOptions = { estimate: number; overscan: number };

/** `virtualize: true` or `{ estimate, overscan }` in pixels. */
export const virtualOptionsOf = (value: unknown): VirtualOptions | null => {
	if (value !== true && !record(value)) return null;
	const options = record(value) ? value : {};
	const estimate = wholeNumber(options.estimate);
	const overscan = wholeNumber(options.overscan);
	return {
		estimate: estimate !== undefined && estimate > 0 ? Math.min(estimate, 20_000) : 320,
		overscan: overscan !== undefined && overscan >= 0 ? Math.min(overscan, 20_000) : 1200
	};
};
