import { isUnlimited, type LimitValue } from '../../api/utils/subscriptions/featureLimits';

// Declarative filter, search and sort for a list already on the page. Templates
// name data paths and scope values; nothing here runs authored code. Because it
// reads live page state, changing a filter re-evaluates the list in the same
// frame, without a request or an Apply button.
//
//   where:  [{ path: 'price', op: 'lte', valueArg: 'query.price', any: ['', '0'] }]
//   search: { valueArg: 'query.q', paths: ['title', 'notes'] }
//   sort:   { path: 'price', dir: 'asc' }
//           { valueArg: 'query.sort', options: { low: { path: 'price' }, new: [{ path: 'year', dir: 'desc' }] } }

type Read = (root: any, path: string) => unknown;
type Holds = (spec: Record<string, unknown>, value: unknown, scope: Record<string, unknown>) => boolean;
export type ListSelectionTools = { read: Read; holds: Holds; compare: (a: unknown, b: unknown) => number };

const record = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const blank = (value: unknown) => value === undefined || value === null || value === '';
const ORDERED = new Set(['gt', 'gte', 'lt', 'lte']);

/** A multiple choice arrives from page state as a JSON list. */
const choices = (value: unknown): unknown[] => {
	if (Array.isArray(value)) return value;
	if (typeof value === 'string' && value.startsWith('[')) {
		try {
			const parsed: unknown = JSON.parse(value);
			if (Array.isArray(parsed)) return parsed;
		} catch {}
	}
	return blank(value) ? [] : [value];
};

/** An unset filter, or one set to its "any" choice, does not narrow the list. */
const idle = (spec: Record<string, any>, expected: unknown): boolean => {
	if (typeof spec.valueArg !== 'string') return false;
	if (blank(expected) || (Array.isArray(expected) && !expected.length)) return true;
	const any = Array.isArray(spec.any) ? spec.any : spec.any === undefined ? [] : [spec.any];
	return any.some((entry) => String(entry) === String(expected));
};

const sortKeys = (sort: unknown, scope: Record<string, unknown>, read: Read): { path: string; dir: 1 | -1 }[] => {
	let chosen = sort;
	if (record(sort) && record(sort.options)) {
		const name = typeof sort.valueArg === 'string' ? read(scope, sort.valueArg) : undefined;
		chosen = !blank(name) && own(sort.options, String(name)) ? sort.options[String(name)] : sort.default;
	}
	return (Array.isArray(chosen) ? chosen : [chosen]).flatMap((key) =>
		record(key) && typeof key.path === 'string' ? [{ path: key.path, dir: key.dir === 'desc' ? (-1 as const) : (1 as const) }] : []
	);
};

export const selectsItems = (spec: Record<string, unknown>): boolean => spec.where !== undefined || spec.search !== undefined || spec.sort !== undefined;

export const selectListItems = (list: unknown[], spec: Record<string, unknown>, scope: Record<string, unknown>, tools: ListSelectionTools): unknown[] => {
	if (!selectsItems(spec)) return list;
	const at = (item: unknown, path: unknown) => (typeof path !== 'string' || path === '' ? item : tools.read(item, path));
	const conditions = (Array.isArray(spec.where) ? spec.where : [spec.where]).filter(record).flatMap((condition) => {
		const given = typeof condition.valueArg === 'string' ? tools.read(scope, condition.valueArg) : condition.value;
		const expected = condition.op === 'in' ? choices(given) : given;
		return idle(condition, expected) ? [] : [{ path: condition.path, spec: { op: condition.op ?? 'eq', value: expected } }];
	});
	const search = record(spec.search) ? spec.search : null;
	const words = search ? String((typeof search.valueArg === 'string' ? tools.read(scope, search.valueArg) : search.value) ?? '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean) : [];
	const paths: unknown[] = search && Array.isArray(search.paths) ? search.paths : [];
	const text = (item: unknown) => paths.map((path) => at(item, path)).filter((value) => ['string', 'number', 'boolean'].includes(typeof value)).join('\n').toLocaleLowerCase();
	const kept = conditions.length || words.length
		? list.filter((item) => {
				// An item with no price is not "up to $10k".
				if (!conditions.every((condition) => {
					const value = at(item, condition.path);
					return !(blank(value) && ORDERED.has(String(condition.spec.op))) && tools.holds(condition.spec, value, scope);
				})) return false;
				if (!words.length) return true;
				const haystack = text(item);
				return words.every((word) => haystack.includes(word));
		  })
		: list;
	const keys = sortKeys(spec.sort, scope, tools.read);
	if (!keys.length) return kept;
	// Unknown values sort last in either direction; ties keep their order.
	return kept
		.map((item, index) => ({ item, index, values: keys.map((key) => at(item, key.path)) }))
		.sort((a, b) => {
			for (let index = 0; index < keys.length; index++) {
				const left = a.values[index], right = b.values[index];
				if (blank(left) || blank(right)) {
					if (blank(left) !== blank(right)) return blank(left) ? 1 : -1;
					continue;
				}
				const order = tools.compare(left, right) * keys[index].dir;
				if (order) return order;
			}
			return a.index - b.index;
		})
		.map((entry) => entry.item);
};

/** An author's `max` with the tier's items-per-list. A `max` that is not a
 * positive whole number means "not set". */
export const listLength = (length: number, requested: unknown, limit: LimitValue | undefined): number => {
	const max = Math.trunc(Number(requested) || 0);
	const wanted = max > 0 ? Math.min(length, max) : length;
	return isUnlimited(limit) ? wanted : Math.min(wanted, limit);
};
