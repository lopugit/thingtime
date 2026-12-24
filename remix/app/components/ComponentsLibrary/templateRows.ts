// Keyed, memoised ttEach rows — the React `key` + `React.memo` practice for
// templates.
//
// KEYS. Every row a keyed ttEach resolves is tagged with its item's identity
// (keyField / key, default `id`). The tag lives in a WeakMap, not on the node,
// so stored markup cannot forge one and resolved trees keep their exact shape.
// The renderers use it as the React key: when a filter removes a card or a
// sort moves it, React moves its DOM instead of rewriting every card after it
// (no image reloads, no lost scroll position inside a card).
//
// MEMO. A TemplateRowCache (one per live component instance) remembers what
// each keyed row resolved to. A row is reused, as the same object, while its
// item is the same object and every value its template reads from outside the
// row (found once per template by templateReads) is unchanged. The renderers
// memoise on node identity, so an unchanged card is neither resolved nor
// rendered again when a filter, a sort or an unrelated page-state key changes.
// A row owns the caches of the lists nested in it, so they live as long as it
// does: also through draws that reuse the row without looking inside.

const ROW_KEYS = new WeakMap<object, string>();

/** Where a component instance keeps per-item $ui state ({ [itemKey]: {...} }),
 * and what a row without any reads: one shared empty object, so an untouched
 * row's inputs never look changed. */
export const ITEM_STATES_SCOPE = 'itemStates';
const NO_ITEM_STATE: Readonly<Record<string, unknown>> = Object.freeze({});
export const itemStateOf = (scope: Record<string, unknown>, key: string): Readonly<Record<string, unknown>> => {
	const states = Object.prototype.hasOwnProperty.call(scope, ITEM_STATES_SCOPE) ? scope[ITEM_STATES_SCOPE] : undefined;
	if (!states || typeof states !== 'object' || Array.isArray(states) || !Object.prototype.hasOwnProperty.call(states, key)) return NO_ITEM_STATE;
	const state = (states as Record<string, unknown>)[key];
	return state && typeof state === 'object' && !Array.isArray(state) ? (state as Record<string, unknown>) : NO_ITEM_STATE;
};

export const rowKeyOf = (node: unknown): string | undefined => (node && typeof node === 'object' ? ROW_KEYS.get(node as object) : undefined);

// The bare ttEach item key of a row that resolved to a single node, for
// ttReorder (Kinds/TemplateReorder.tsx), which reports the new order by it.
const ITEM_KEYS = new WeakMap<object, string>();
export const rowItemKeyOf = (node: unknown): string | undefined => (node && typeof node === 'object' ? ITEM_KEYS.get(node as object) : undefined);

/** Carry a row's key onto a copy of its node (copied-media remapping). */
export const copyRowKey = <T>(from: unknown, to: T): T => {
	const key = rowKeyOf(from);
	if (key !== undefined && to && typeof to === 'object') ROW_KEYS.set(to as unknown as object, key);
	const item = rowItemKeyOf(from);
	if (item !== undefined && to && typeof to === 'object') ITEM_KEYS.set(to as unknown as object, item);
	return to;
};

/** Tag a freshly resolved row. A row that resolves to several nodes tags each;
 * a nested keyed list keeps its own key under the outer one. */
export const markRow = (resolved: unknown, key: string, itemKey?: string): void => {
	const tag = (node: unknown, suffix: string) => {
		if (!node || typeof node !== 'object' || Array.isArray(node)) return;
		const inner = ROW_KEYS.get(node);
		ROW_KEYS.set(node, `${key}${suffix}${inner === undefined ? '' : `/${inner}`}`);
	};
	if (!Array.isArray(resolved)) {
		if (itemKey !== undefined && resolved && typeof resolved === 'object') ITEM_KEYS.set(resolved, itemKey);
		return tag(resolved, '');
	}
	let position = 0;
	for (const node of resolved) if (node && typeof node === 'object') tag(node, position++ ? `#${position - 1}` : '');
};

const rowNodes = (resolved: unknown): object[] => (Array.isArray(resolved) ? resolved : [resolved]).filter((node): node is object => !!node && typeof node === 'object');
/** The keys a row's own nodes carry before an enclosing row adds its key. */
export const rowKeysOf = (resolved: unknown): (string | undefined)[] => rowNodes(resolved).map(rowKeyOf);
/** Give a reused row those keys back, so an enclosing row that resolves again
 * adds its key once more instead of on top of the last time. */
export const restoreRowKeys = (resolved: unknown, keys: readonly (string | undefined)[]): void =>
	rowNodes(resolved).forEach((node, index) => { if (keys[index] !== undefined) ROW_KEYS.set(node, keys[index]!); });

// A short, stable number per ttEach template node, so two lists in one parent
// never share a React key.
let lists = 0;
const LIST_IDS = new WeakMap<object, number>();
export const listIdOf = (node: object): number => {
	let id = LIST_IDS.get(node);
	if (id === undefined) LIST_IDS.set(node, (id = ++lists));
	return id;
};

// ── What a row template reads from outside the row ──────────────────────────

// Names each loop binds for its own rows. Inside a nested loop these names
// belong to the inner row, so they are not reads of the outer one.
export const EACH_ROW_NAMES = ['item', 'index', 'n', 'count', 'first', 'last', 'total', 'remaining', 'list', 'position', 'itemKey', 'itemState'];
const REPEAT_ROW_NAMES = ['index', 'n'];
const WINDOW_NAMES = ['list', 'total'];
const TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
const MAX_SCAN = 100_000;
const READS = new WeakMap<object, readonly string[] | null>();

/** Template keys whose string value is a scope path. Every path-valued key in
 * the template language is `arg`, `ttArg`, `fallback` or ends in `Arg`
 * (valueArg, keyArg, endArg, offsetArg, maxArg, pageArg…). */
const isPathKey = (key: string) => key === 'arg' || key === 'ttArg' || key === 'fallback' || (key.length > 3 && key.endsWith('Arg'));

// "Is this row in that list?" (a tick over a page selection) is one yes or no
// per row, so the row depends on the answer and not on the list: ticking one
// row leaves the others as they are. Written as one read, `list∋item.id`.
const MEMBER = '∋';
const ROW_VALUES = ['item', 'itemKey'];
const membership = (spec: unknown, shadowed: ReadonlySet<string>): string | undefined => {
	const { arg, op, valueArg, equals, keyArg } = (spec ?? {}) as Record<string, unknown>;
	if (op !== 'includes' || equals !== undefined || keyArg !== undefined || typeof arg !== 'string' || typeof valueArg !== 'string') return undefined;
	const list = arg.split('.', 1)[0], value = valueArg.split('.', 1)[0];
	return ROW_VALUES.includes(value) && !ROW_VALUES.includes(list) && !shadowed.has(value) && !shadowed.has(list) ? `${arg}${MEMBER}${valueArg}` : undefined;
};
/** The value of one read of templateReads. */
export const readValue = (path: string, read: (path: string) => unknown): unknown => {
	const at = path.indexOf(MEMBER);
	if (at < 0) return read(path);
	const list = read(path.slice(0, at)), value = String(read(path.slice(at + 1)));
	if (Array.isArray(list)) return list.some((entry) => String(entry) === value);
	// No list yet (nothing was ever ticked) answers as an empty one does.
	return (list === undefined || list === null) && value && value !== 'null' ? false : list;
};

/**
 * The scope paths a row template can read, outside names its own loops bind.
 * Null when the template is too big to scan: such a row is simply not reused.
 * Over-reporting only costs a redraw, never a stale row.
 */
export const templateReads = (template: unknown): readonly string[] | null => {
	if (!template || typeof template !== 'object') {
		return typeof template === 'string' ? [...new Set([...template.matchAll(TOKEN)].map((match) => match[1]))] : [];
	}
	const cached = READS.get(template);
	if (cached !== undefined) return cached;
	const paths = new Set<string>();
	let visited = 0;
	// A ttLet that binds `item` again: the row's own item then answers nothing.
	let rebound = false;
	const add = (path: string, shadowed: ReadonlySet<string>) => {
		const root = path.split('.', 1)[0];
		if (!shadowed.has(root)) paths.add(path);
		// A nested row's own state comes from the component's item states.
		else if (root === 'itemState') paths.add(ITEM_STATES_SCOPE);
	};
	const stack: { value: unknown; shadowed: ReadonlySet<string> }[] = [{ value: template, shadowed: new Set() }];
	const seen = new Set<object>();
	while (stack.length) {
		const { value, shadowed } = stack.pop()!;
		if (++visited > MAX_SCAN) {
			READS.set(template, null);
			return null;
		}
		if (typeof value === 'string') {
			if (value.includes('{')) for (const match of value.matchAll(TOKEN)) add(match[1], shadowed);
			continue;
		}
		if (!value || typeof value !== 'object' || seen.has(value)) continue;
		seen.add(value);
		if (Array.isArray(value)) {
			for (const child of value) stack.push({ value: child, shadowed });
			continue;
		}
		const node = value as Record<string, unknown>;
		const loop = (spec: unknown, names: string[], rowKeys: string[], windowKeys: string[] = []) => {
			if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return;
			const inner = new Set([...shadowed, ...names]);
			const framed = new Set([...shadowed, ...WINDOW_NAMES]);
			for (const [key, child] of Object.entries(spec)) {
				if (rowKeys.includes(key)) stack.push({ value: child, shadowed: inner });
				else if (windowKeys.includes(key)) stack.push({ value: child, shadowed: framed });
				else if (typeof child === 'string' && isPathKey(key)) add(child, shadowed);
				else stack.push({ value: child, shadowed });
			}
		};
		if ('ttEach' in node) {
			loop(node.ttEach, EACH_ROW_NAMES, ['node'], ['before', 'after']);
			continue;
		}
		if ('ttRepeat' in node) {
			loop(node.ttRepeat, REPEAT_ROW_NAMES, ['node']);
			continue;
		}
		if ('ttFormat' in node && node.ttFormat && typeof node.ttFormat === 'object' && (node.ttFormat as Record<string, unknown>).kind === 'elapsed') add('clock.now', shadowed);
		const bound = (node.ttLet as Record<string, unknown> | undefined)?.bind;
		if (bound && typeof bound === 'object' && ROW_VALUES.some((name) => name in bound)) rebound = true;
		const member = membership(node.ttIf, shadowed);
		if (member) {
			paths.add(member);
			const { arg: _arg, valueArg, ...rest } = node.ttIf as Record<string, unknown>;
			add(valueArg as string, shadowed);
			stack.push({ value: rest, shadowed });
		}
		for (const [key, child] of Object.entries(node)) {
			if (member && key === 'ttIf') continue;
			if (typeof child === 'string' && isPathKey(key)) add(child, shadowed);
			else stack.push({ value: child, shadowed });
		}
	}
	const result = rebound ? [...new Set([...paths].map((path) => path.split(MEMBER, 1)[0]))] : [...paths];
	READS.set(template, result);
	return result;
};

// ── The cache ───────────────────────────────────────────────────────────────

/** The rows of one list: `draws` counts the resolves that reached the list. */
type RowTable = { swept: number; draws: number; rows: Map<string, RowEntry> };
/** What holds row caches: the component's cache, or the row a list is nested in. */
type RowOwner = { tables?: WeakMap<object, RowTable> };
type RowEntry = RowOwner & { item: unknown; deps: unknown[]; output: unknown; keys: (string | undefined)[]; cost: number; used: number };

export class TemplateRowCache implements RowOwner {
	private generation = 0;
	tables?: WeakMap<object, RowTable>;
	// Lists that have drawn progressively at least once. They keep every row in
	// one keyed container from then on, so a row can move between the first
	// screen and the rest without being rebuilt.
	private contained = new Set<string>();
	isContained(list: string): boolean {
		return this.contained.has(list);
	}
	contain(list: string): void {
		this.contained.add(list);
	}
	/** One resolve of the component. */
	nextGeneration(): void {
		this.generation += 1;
	}
	/** The rows of the list drawn from `node`. Those unused for two draws of
	 * this list are dropped, with every list nested in them. */
	table(node: object, owner: RowOwner = this): RowTable {
		const tables = (owner.tables ??= new WeakMap());
		let table = tables.get(node);
		if (!table) tables.set(node, (table = { swept: this.generation, draws: 0, rows: new Map() }));
		if (table.swept < this.generation) {
			table.swept = this.generation;
			table.draws += 1;
			for (const [key, entry] of table.rows) if (entry.used < table.draws - 1) table.rows.delete(key);
		}
		return table;
	}
}

export type { RowEntry, RowOwner, RowTable };

/** The outside values a row depends on, in templateReads order. */
export const rowDeps = (reads: readonly string[], read: (path: string) => unknown): unknown[] => {
	const deps: unknown[] = [];
	for (const path of reads) if (path !== 'item' && !path.startsWith('item.')) deps.push(readValue(path, read));
	return deps;
};

/**
 * `next` with every part that deep-equals `previous` replaced by the previous
 * object (structural sharing, as React Query's replaceEqualDeep). A refetched
 * source then keeps the identity of the rows it did not change, so the row memo
 * redraws only the changed ones. Plain objects and arrays only.
 */
export const shareUnchanged = (previous: unknown, next: unknown, depth = 0): unknown => {
	if (Object.is(previous, next)) return previous;
	const plain = (value: unknown) => !!value && typeof value === 'object' && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
	// Deeper than any real source result; past it the value is simply not shared.
	if (depth > 64 || !plain(previous) || !plain(next) || Array.isArray(previous) !== Array.isArray(next)) return next;
	const before = previous as Record<string, unknown>;
	const after = next as Record<string, unknown>;
	const keys = Object.keys(after);
	let same = keys.length === Object.keys(before).length;
	const out: Record<string, unknown> | unknown[] = Array.isArray(next) ? [] : {};
	for (const key of keys) {
		const value = Object.prototype.hasOwnProperty.call(before, key) ? shareUnchanged(before[key], after[key], depth + 1) : after[key];
		if (!Object.is(value, before[key]) || !Object.prototype.hasOwnProperty.call(before, key)) same = false;
		Object.defineProperty(out, key, { value, enumerable: true, configurable: true, writable: true });
	}
	return same ? previous : out;
};

/** Whether two resolved trees, or the data of two map points, draw the same:
 * equal parts, and rows of the same items. Anything that is not plain data (a
 * deferred list) only equals itself. */
export const sameDrawing = (a: unknown, b: unknown): boolean => {
	if (Object.is(a, b)) return true;
	if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
	const kind = Object.getPrototypeOf(a);
	if (kind !== Object.getPrototypeOf(b)) return false;
	if (Array.isArray(a)) {
		if (a.length !== (b as unknown[]).length) return false;
		for (let index = 0; index < a.length; index++) if (!sameDrawing(a[index], (b as unknown[])[index])) return false;
		return true;
	}
	if (kind !== Object.prototype || rowKeyOf(a) !== rowKeyOf(b) || rowItemKeyOf(a) !== rowItemKeyOf(b)) return false;
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return false;
	for (const key of keys) if (!Object.prototype.hasOwnProperty.call(b, key) || !sameDrawing((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
	return true;
};

export const sameDeps = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
