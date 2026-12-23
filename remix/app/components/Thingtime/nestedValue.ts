// The nested layout's model: a Thing's value as a tree of typed fields. Pure data
// helpers only; the renderer (ThingNested.tsx) holds no rules of its own.
import type { ThingtimeSchemaField } from '~/schemas/registry';

export type NestedValue = null | boolean | number | string | NestedValue[] | { [key: string]: NestedValue };
export type NestedPath = readonly (string | number)[];

/** The value types a field can take. A value is another Thing (`thing`, `list`) or an atomic primitive. */
export type NestedType = 'text' | 'number' | 'boolean' | 'empty' | 'thing' | 'list';

/** Key order is the order of every type menu. */
export const NESTED_TYPES: Record<NestedType, { label: string; hint: string }> = {
	text: { label: 'Text', hint: 'Words, links, code' },
	number: { label: 'Number', hint: 'A whole or decimal number' },
	boolean: { label: 'Yes / No', hint: 'On or off' },
	thing: { label: 'Thing', hint: 'Named fields of its own' },
	list: { label: 'List', hint: 'Ordered items' },
	empty: { label: 'Empty', hint: 'No value yet' }
};
export const NESTED_TYPE_IDS = Object.keys(NESTED_TYPES) as NestedType[];

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/** A field name that could reach the object prototype is never written. */
export const nestedKeyAllowed = (key: string) => key !== '' && !FORBIDDEN_KEYS.has(key);

const isRecord = (value: unknown): value is { [key: string]: NestedValue } => !!value && typeof value === 'object' && !Array.isArray(value);

export const nestedTypeOf = (value: unknown): NestedType =>
	value === null || value === undefined ? 'empty' : Array.isArray(value) ? 'list' : typeof value === 'object' ? 'thing'
		: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'text';

export const nestedIsContainer = (value: unknown): value is NestedValue[] | { [key: string]: NestedValue } => !!value && typeof value === 'object';

export const nestedEmptyValue = (type: NestedType): NestedValue =>
	type === 'text' ? '' : type === 'number' ? 0 : type === 'boolean' ? false : type === 'thing' ? {} : type === 'list' ? [] : null;

const parseJson = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };

/** Change a value's type and keep as much of it as the new type can hold. */
export function convertNestedValue(value: NestedValue, type: NestedType): NestedValue {
	const from = nestedTypeOf(value);
	if (from === type) return value;
	if (type === 'empty') return null;
	// A list of one plain value turns back into that value, so text → list → text is a round trip.
	if (Array.isArray(value) && value.length === 1 && !nestedIsContainer(value[0]) && type !== 'thing') return convertNestedValue(value[0], type);
	if (type === 'text') return from === 'empty' ? '' : nestedIsContainer(value) ? JSON.stringify(value, null, 2) : String(value);
	if (type === 'number') {
		if (typeof value === 'boolean') return value ? 1 : 0;
		const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
		return Number.isFinite(parsed) ? parsed : 0;
	}
	if (type === 'boolean') {
		if (typeof value === 'number') return value !== 0;
		if (typeof value === 'string') return ['true', 'yes', 'on', '1'].includes(value.trim().toLowerCase());
		return nestedIsContainer(value) ? Object.keys(value).length > 0 : false;
	}
	if (type === 'thing') {
		if (Array.isArray(value)) return Object.fromEntries(value.map((item, index) => [String(index + 1), item]));
		const parsed = typeof value === 'string' ? parseJson(value) : undefined;
		if (isRecord(parsed)) return Object.fromEntries(Object.entries(parsed).filter(([key]) => nestedKeyAllowed(key)));
		return from === 'empty' || value === '' ? {} : { value };
	}
	// list
	if (isRecord(value)) return Object.values(value);
	const parsed = typeof value === 'string' ? parseJson(value) : undefined;
	if (Array.isArray(parsed)) return parsed as NestedValue[];
	return from === 'empty' || value === '' ? [] : [value];
}

export const nestedValueAt = (root: NestedValue, path: NestedPath): NestedValue | undefined => {
	let current: any = root;
	for (const step of path) {
		if (!nestedIsContainer(current) || !Object.prototype.hasOwnProperty.call(current, step)) return undefined;
		current = current[step as any];
	}
	return current;
};

/** Copy-on-write: only the containers on the path are new, so untouched rows keep their identity. */
function updateAt(root: NestedValue, path: NestedPath, patch: (value: NestedValue) => NestedValue): NestedValue {
	if (!path.length) return patch(root);
	const [step, ...rest] = path;
	if (Array.isArray(root)) {
		const index = Number(step);
		if (!Number.isInteger(index) || index < 0 || index >= root.length) return root;
		const child = updateAt(root[index], rest, patch);
		return child === root[index] ? root : root.map((item, at) => at === index ? child : item);
	}
	if (!isRecord(root) || !Object.prototype.hasOwnProperty.call(root, step)) return root;
	const child = updateAt(root[step], rest, patch);
	return child === root[step] ? root : { ...root, [step]: child };
}

export const setNestedValue = (root: NestedValue, path: NestedPath, value: NestedValue) => updateAt(root, path, () => value);

export const removeNestedValue = (root: NestedValue, path: NestedPath): NestedValue => {
	if (!path.length) return root;
	const key = path[path.length - 1];
	return updateAt(root, path.slice(0, -1), parent => Array.isArray(parent) ? parent.filter((_, index) => index !== Number(key))
		: isRecord(parent) ? Object.fromEntries(Object.entries(parent).filter(([name]) => name !== key)) : parent);
};

/** A free name in `parent`: `base`, then `base 2`, `base 3`… */
export const freeNestedKey = (parent: { [key: string]: NestedValue }, base = 'field'): string => {
	let name = base, count = 1;
	while (Object.prototype.hasOwnProperty.call(parent, name)) name = `${base} ${++count}`;
	return name;
};

/** Add a field to a Thing (named, at the end) or an item to a List (at `index`, default the end). Returns the new path too. */
export function addNestedValue(root: NestedValue, path: NestedPath, value: NestedValue, name?: string, index?: number): { root: NestedValue; path: NestedPath | null } {
	let added: string | number | null = null;
	const next = updateAt(root, path, parent => {
		if (Array.isArray(parent)) {
			const at = index === undefined ? parent.length : Math.max(0, Math.min(parent.length, index));
			added = at;
			return [...parent.slice(0, at), value, ...parent.slice(at)];
		}
		if (!isRecord(parent)) return parent;
		const key = name && nestedKeyAllowed(name) && !Object.prototype.hasOwnProperty.call(parent, name) ? name : freeNestedKey(parent, name && nestedKeyAllowed(name) ? name : 'field');
		added = key;
		return { ...parent, [key]: value };
	});
	return { root: next, path: added === null ? null : [...path, added] };
}

/** Why a field cannot take this name, or '' when it can. */
export const nestedRenameProblem = (parent: unknown, from: string, to: string): string =>
	to === from ? '' : !to ? 'A field needs a name.' : !nestedKeyAllowed(to) ? 'This name is reserved.'
		: isRecord(parent) && Object.prototype.hasOwnProperty.call(parent, to) ? 'Another field already has this name.' : '';

/** Rename a field in place: its position among its siblings stays the same. */
export const renameNestedKey = (root: NestedValue, path: NestedPath, to: string): NestedValue => {
	const from = String(path[path.length - 1]);
	return updateAt(root, path.slice(0, -1), parent => !isRecord(parent) || nestedRenameProblem(parent, from, to) || from === to ? parent
		: Object.fromEntries(Object.entries(parent).map(([key, value]) => [key === from ? to : key, value])));
};

/** Move a field or item one step among its siblings. Field order is the order a Thing's fields are stored in. */
export const moveNestedValue = (root: NestedValue, path: NestedPath, delta: -1 | 1): NestedValue => {
	const key = path[path.length - 1];
	return updateAt(root, path.slice(0, -1), parent => {
		const entries: [string | number, NestedValue][] | null = Array.isArray(parent) ? parent.map((value, index) => [index, value]) : isRecord(parent) ? Object.entries(parent) : null;
		if (!entries) return parent;
		const index = entries.findIndex(([name]) => String(name) === String(key)), target = index + delta;
		if (index < 0 || target < 0 || target >= entries.length) return parent;
		const next = [...entries];
		[next[index], next[target]] = [next[target], next[index]];
		return Array.isArray(parent) ? next.map(([, value]) => value) : Object.fromEntries(next);
	});
};

/** Copy a field or item next to itself. Containers are deep-copied so the two never share a child. */
export const duplicateNestedValue = (root: NestedValue, path: NestedPath): NestedValue => {
	const key = path[path.length - 1];
	return updateAt(root, path.slice(0, -1), parent => {
		if (Array.isArray(parent)) {
			const index = Number(key);
			return index >= 0 && index < parent.length ? [...parent.slice(0, index + 1), structuredClone(parent[index]), ...parent.slice(index + 1)] : parent;
		}
		if (!isRecord(parent) || !Object.prototype.hasOwnProperty.call(parent, key)) return parent;
		const copy = freeNestedKey(parent, `${key} copy`);
		return Object.fromEntries(Object.entries(parent).flatMap(([name, value]) => name === key ? [[name, value], [copy, structuredClone(value)]] : [[name, value]]));
	});
};

export const nestedChildCount = (value: unknown): number => nestedIsContainer(value) ? Object.keys(value).length : 0;

/** Bounded: stops at `cap`, so a huge Thing costs at most `cap` steps to recognise as large. */
export const nestedNodeCount = (value: unknown, cap: number): number => {
	let count = 0;
	const stack: unknown[] = [value];
	while (stack.length && count < cap) {
		const current = stack.pop();
		count += 1;
		if (nestedIsContainer(current)) for (const child of Object.values(current)) stack.push(child);
	}
	return count;
};

// ---------------------------------------------------------------- schema hints

/** What a schema says about one field. The editor offers it; the server still validates the saved Thing. */
export type NestedHint = {
	/** The schema's own type name, shown beside the value type. */
	schemaType: string;
	type: NestedType;
	required: boolean;
	description: string;
	/** Closed choices (an enum field, or the items of a list of choices). */
	values?: readonly string[];
	/** A date value is text with a date picker. */
	date?: boolean;
	/** The fields of a Thing, or of each item of a List. */
	children?: readonly ThingtimeSchemaField[];
};

const HINT_TYPES: Record<string, NestedType> = {
	string: 'text', id: 'text', date: 'text', enum: 'text', number: 'number', boolean: 'boolean', object: 'thing', record: 'thing', array: 'list', 'string[]': 'list'
};

const hintOf = (field: ThingtimeSchemaField): NestedHint => ({
	schemaType: field.type, type: HINT_TYPES[field.type] || 'text', required: field.required === true, description: field.description || '',
	...(field.type === 'enum' && field.values?.length ? { values: field.values } : {}),
	...(field.type === 'date' ? { date: true } : {}),
	...(field.children?.length ? { children: field.children } : {})
});

/** The schema's hint for the value at `path`, or null where the schema says nothing (open records, unknown fields). */
export function nestedHintAt(fields: readonly ThingtimeSchemaField[] | undefined, path: NestedPath): NestedHint | null {
	let scope = fields, hint: NestedHint | null = null;
	for (const step of path) {
		if (hint?.type === 'list') {
			// A list item: its shape is the list field's children; a plain list of text has none.
			if (typeof step !== 'number') return null;
			hint = hint.children ? { schemaType: 'object', type: 'thing', required: false, description: '', children: hint.children }
				: hint.schemaType === 'string[]' ? { schemaType: 'string', type: 'text', required: false, description: '' } : null;
			if (!hint) return null;
			scope = hint.children;
			continue;
		}
		const field = scope?.find(entry => entry.name === step);
		if (!field) return null;
		hint = hintOf(field);
		scope = field.children;
	}
	return hint;
}

/** Schema fields a Thing does not have yet, offered as "add field" shortcuts. System fields are set by Thingtime, never by hand. */
export const missingNestedFields = (fields: readonly ThingtimeSchemaField[] | undefined, value: unknown): ThingtimeSchemaField[] =>
	isRecord(value) ? (fields || []).filter(field => !field.system && !Object.prototype.hasOwnProperty.call(value, field.name)) : [];

/** The starting value for a schema field added from the shortcut list. */
export const nestedSchemaDefault = (field: ThingtimeSchemaField): NestedValue =>
	field.type === 'enum' && field.values?.length ? field.values[0] : nestedEmptyValue(HINT_TYPES[field.type] || 'text');

/** "componentKey" and "max-items" read as "Component key" and "Max items". */
export const nestedFieldWords = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/^./, letter => letter.toUpperCase());

/** A stable address for a row: the path as JSON, so "a.b" and ["a","b"] never collide. */
export const nestedPathKey = (path: NestedPath) => JSON.stringify(path);

/** One line that says what a container holds. */
export const nestedSummary = (value: unknown): string => {
	const count = nestedChildCount(value);
	return Array.isArray(value) ? `${count} ${count === 1 ? 'item' : 'items'}` : `${count} ${count === 1 ? 'field' : 'fields'}`;
};
