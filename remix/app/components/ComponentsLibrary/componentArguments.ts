// Component arguments. A Component names the values it takes in crystal.args
// ({ name, label?, description?, default? }); each page block that draws it
// sets its own values in block.args, and the template reads them as {name},
// ttArg "name" or a dotted path into one ({person.name}). An element block
// sets block.args too: its own elements and everything inside it read them.
//
// A value is a general Thing value: text, a number, yes/no, a Thing (named
// properties, each another value) or a list of values. There is no list of
// argument types; an older descriptor's `type` is kept as an input hint only.
//
// This file also turns a child template part (ttTemplates, deprecated) into
// its own Component with arguments: each props.<name> the part reads becomes
// an argument.

import { slotsOf, templateDefinitions, templatesBody, templatesHost, type ComponentArgSpec } from './componentTemplate';

/** Keys Builder keeps per block for in-place text edits, not arguments. */
export const LABEL_ARG_PREFIX = 'ttLabel_';
export const ARG_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Names the page runtime already puts in a Component's scope.
const RESERVED_NAMES = new Set(['query', 'page', 'viewer', 'last', 'clock', 'itemStates', 'shell', 'result', 'state', 'item', 'index', 'thing', 'props', 'slot', 'list']);

export type ArgValueKind = 'text' | 'number' | 'yesno' | 'thing' | 'list';

const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export const argValueKind = (value: unknown): ArgValueKind =>
	typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'yesno' : Array.isArray(value) ? 'list' : isPlainObject(value) ? 'thing' : 'text';

/** The same value as another kind, keeping what carries over. */
export const asArgKind = (value: unknown, kind: ArgValueKind): unknown => {
	if (kind === argValueKind(value)) return value;
	const text = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
	if (kind === 'text') return text;
	if (kind === 'number') return Number.isFinite(Number(text)) && text.trim() ? Number(text) : 0;
	if (kind === 'yesno') return text === 'true';
	if (kind === 'list') return text ? [value] : [];
	return text ? { value } : {};
};

export const argumentError = (name: string, taken: Iterable<string> = []): string | null => {
	if (!ARG_NAME.test(name)) return 'Use letters, digits and _ only, starting with a letter or _.';
	if (name.startsWith(LABEL_ARG_PREFIX)) return `Names starting ${LABEL_ARG_PREFIX} are kept for text edits.`;
	if (RESERVED_NAMES.has(name)) return `${name} is already a value every Component can read.`;
	for (const other of taken) if (other.toLowerCase() === name.toLowerCase()) return `There is already an argument called ${other}.`;
	return null;
};

/** A block's own argument values: everything in args except per-block text edits. */
export const blockArgumentNames = (args: Record<string, unknown> | undefined): string[] =>
	Object.keys(args || {}).filter((name) => !name.startsWith(LABEL_ARG_PREFIX));

export const withArgValue = (args: Record<string, unknown> | undefined, name: string, value: unknown): Record<string, unknown> | undefined => {
	const next = { ...(args || {}) };
	if (value === undefined) delete next[name];
	else next[name] = value;
	return Object.keys(next).length ? next : undefined;
};

export const withArgSpec = (specs: ComponentArgSpec[], name: string): ComponentArgSpec[] => {
	const problem = argumentError(name, specs.map((spec) => spec.name));
	if (problem) throw new Error(problem);
	return [...specs, { name }];
};

export const withoutArgSpec = (specs: ComponentArgSpec[], name: string): ComponentArgSpec[] => specs.filter((spec) => spec.name !== name);

export const withArgDefault = (specs: ComponentArgSpec[], name: string, value: unknown): ComponentArgSpec[] =>
	specs.map((spec) => {
		if (spec.name !== name) return spec;
		const { default: _old, ...rest } = spec;
		return value === undefined ? rest : { ...rest, default: value };
	});

// ── Child template part → Component with arguments ───────────────────────────

// A whole string that is a props path (a ttArg, an arg or valueArg setting).
const PROPS_PATH = /^props\.([A-Za-z_][A-Za-z0-9_]*)/;
// A props path inside a {token}, also inside expression strings.
const PROPS_TOKEN = /\{props\.([A-Za-z_][A-Za-z0-9_]*)/g;
const WHOLE_PROPS = /^props$|\{props\}/;

const mapStrings = (value: unknown, map: (text: string) => string): unknown => {
	if (typeof value === 'string') return map(value);
	if (Array.isArray(value)) return value.map((entry) => mapStrings(entry, map));
	if (!isPlainObject(value)) return value;
	return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, mapStrings(entry, map)]));
};
const eachString = (value: unknown, visit: (text: string) => void) => void mapStrings(value, (text) => (visit(text), text));
const readsProps = (value: unknown): boolean => {
	let found = false;
	eachString(value, (text) => (found ||= PROPS_PATH.test(text) || /\{props[.}]/.test(text) || text === 'props'));
	return found;
};
const contains = (value: unknown, key: string): boolean => {
	if (Array.isArray(value)) return value.some((entry) => contains(entry, key));
	if (!isPlainObject(value)) return false;
	return key in value || Object.values(value).some((entry) => contains(entry, key));
};

/** The props a template part reads, in the order it first reads them. */
export function templatePartPropNames(body: unknown): string[] {
	const names = new Set<string>();
	eachString(body, (text) => {
		if (WHOLE_PROPS.test(text)) throw new Error('This part reads all its props at once. Name each value it reads (props.title) first.');
		const path = PROPS_PATH.exec(text);
		if (path) names.add(path[1]);
		for (const match of text.matchAll(PROPS_TOKEN)) names.add(match[1]);
	});
	return [...names];
}

// A ttLet binding reads $-strings as list-function references; $$ keeps a $.
const letValue = (value: unknown): unknown => {
	if (typeof value === 'string') return value.startsWith('$') ? `$${value}` : value;
	if (Array.isArray(value)) return value.map(letValue);
	if (!isPlainObject(value)) return value;
	if ('ttExpr' in value || typeof value.ttArg === 'string') return value;
	if (Object.keys(value).some((key) => key.startsWith('tt'))) throw new Error('A place that uses this part passes a computed prop (ttIf, ttMap …). Change that prop to plain values first.');
	return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, letValue(entry)]));
};

// The part's ttSlot places, filled with what one use passes.
const fillSlots = (body: unknown, slots: Record<string, unknown>): unknown => {
	if (Array.isArray(body)) return body.map((entry) => fillSlots(entry, slots)).filter((entry) => entry !== undefined);
	if (!isPlainObject(body)) return body;
	if ('ttSlot' in body) {
		const name = typeof body.ttSlot === 'string' && body.ttSlot ? body.ttSlot : 'default';
		const content = Object.prototype.hasOwnProperty.call(slots, name) ? slots[name] : undefined;
		if (content === undefined) return body.fallback === undefined ? undefined : fillSlots(body.fallback, slots);
		return body.bind === undefined ? content : { ttLet: { bind: { slot: letValue(body.bind) }, node: content } };
	}
	return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, key === 'props' ? value : fillSlots(value, slots)]));
};

/**
 * Turn the root-level template part `name` into a Component of its own.
 * Returns the new Component's render and arguments, and the parent render
 * with that part drawn in place, as ordinary editable elements, wherever it
 * was used.
 */
export function convertTemplatePart(render: unknown, name: string): {
	component: { render: Record<string, unknown>; args: ComponentArgSpec[] };
	render: unknown;
	uses: number;
} {
	if (!isPlainObject(render) || !isPlainObject(render.ttTemplates)) throw new Error('This Component has no template parts.');
	const body = templateDefinitions(render.ttTemplates).find(([part]) => part === name)?.[1];
	if (body === undefined) throw new Error(`There is no template part called ${name}.`);
	if (contains(body, 'ttUse')) throw new Error('This part uses other parts. Turn those into Components first.');
	const names = templatePartPropNames(body);
	for (const arg of names) {
		const problem = argumentError(arg);
		if (problem) throw new Error(`props.${arg}: ${problem}`);
	}
	const stripped = mapStrings(body, (text) => text.replace(PROPS_PATH, '$1').replace(/\{props\./g, '{'));
	const componentRender = isPlainObject(stripped) && (typeof stripped.tag === 'string' || typeof stripped.chakra === 'string') ? stripped : { tag: 'div', children: [stripped] };

	let uses = 0;
	const inline = (value: unknown): unknown => {
		if (Array.isArray(value)) return value.map(inline);
		if (!isPlainObject(value)) return value;
		// An inner ttTemplates that names its own part of this name hides ours.
		if (isPlainObject(value.ttTemplates) && value !== render && Object.prototype.hasOwnProperty.call(value.ttTemplates, name)) return value;
		if (value.ttUse === name) {
			uses += 1;
			const slots = slotsOf(value);
			if (readsProps(slots)) throw new Error('A place that uses this part passes content that reads props. Change that content first.');
			return { ttLet: { bind: { props: letValue(value.props ?? {}) }, node: fillSlots(body, slots) } };
		}
		return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, key === 'props' && typeof value.tag === 'string' ? entry : inline(entry)]));
	};
	const { [name]: _converted, ...others } = render.ttTemplates as Record<string, unknown>;
	const drawn = inline({ ...render, ttTemplates: others }) as Record<string, unknown>;
	if (!Object.keys(others).length) {
		const { ttTemplates: _empty, ...rest } = drawn;
		return { component: { render: componentRender, args: names.map((arg) => ({ name: arg })) }, render: templatesHost(drawn) ? rest : templatesBody(drawn), uses };
	}
	return { component: { render: componentRender, args: names.map((arg) => ({ name: arg })) }, render: drawn, uses };
}
