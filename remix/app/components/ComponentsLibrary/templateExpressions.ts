// Template expressions: the `useMemo` of Builder templates.
//
//   { "ttExpr": ["mul", "{item.price}", 1.1] }
//   { "ttExpr": ["count", "{result.items}", { "ttExpr": ["gt", "$item.price", 1000] }], "onError": "—" }
//   { "ttLet": { "bind": { "cheap": { "ttExpr": ["filter", "{result.items}", { "ttExpr": ["lt", "$item.price", 20000] }] } }, "node": … } }
//   { "ttIf": { "expr": ["gte", "{item.year}", 2020], "then": …, "else": … } }
//
// The functions are the CLOSED catalogue the Action grammar already uses
// (schemas/actionExpressions.ts): math, logic, text, lists (filter, map,
// groupBy, sortBy, sum…), objects and dates. There is no eval, no prototype
// walk and no I/O. The random functions (random, randomInt, chance,
// randomPick) are welcome: dice, shuffles and surprise picks are part of the
// fun. Templates refuse only the server-side domain packs.
//
// Argument values:
//   "{path}"            the raw scope value at path (a list stays a list)
//   "text {path} more"  text with tokens substituted
//   { "ttArg": "path" } the raw scope value at path
//   { "ttExpr": [...] } a nested call
//   "$item", "$item.price", "$index"  the element inside a list function's lambda
//   "$$text"            the literal text "$text"
//   anything else       itself (lists and objects element by element)
//
// A result is memoised per template node on the scope values it reads, so a
// grouping over a long list is worked out again only when that list changes.
// An expression that calls a random function is worked out afresh each time
// its node is drawn instead: every list row gets its own value, and a redraw
// of the row or Component rolls again (like Math.random() in a React render).

import { catalogueSignature, evaluateExpression, type ExpressionContext, type ExpressionLambdaScope } from '../../schemas/actionExpressions';
import { isUnlimited, type FeatureLimits, type LimitValue } from '../../api/utils/subscriptions/featureLimits';
import type { WorkGuard } from '../../utils/workGuard';

/** A refused or failing expression. Anything else (a work-guard stop) passes through. */
export class TemplateExpressionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TemplateExpressionError';
	}
}

/** Catalogue functions that give a fresh random value on every call. */
export const TEMPLATE_RANDOM_FUNCTIONS = new Set(['random', 'randomInt', 'chance', 'randomPick']);

/** Names ttLet may not bind: the store of per-item state, page state and the
 * object-model names no scope path may ever reach. */
export const TTLET_RESERVED = new Set(['__proto__', 'constructor', 'prototype', 'query', 'page', 'viewer', 'itemStates']);
export const TTLET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;

const BANNED = new Set(['__proto__', 'constructor', 'prototype']);
const WHOLE_TOKEN = /^\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}$/;
const TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
const LAMBDA_REF = /^\$(item|index)((?:\.[A-Za-z0-9_-]+)*)$/;

const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string =>
	value === null || value === undefined ? '' : typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';

const readPath = (root: unknown, path: string): unknown => {
	let current = root;
	for (const segment of path.split('.')) {
		if (!segment) continue;
		if (BANNED.has(segment) || current === null || current === undefined) return undefined;
		if (Array.isArray(current)) {
			const index = Number(segment);
			if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
			current = current[index];
			continue;
		}
		if (typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
};

export type TemplateExpressionOptions = {
	read: (path: string) => unknown;
	limits: FeatureLimits;
	guard?: WorkGuard;
	/** Shared, counting-down value budget (null = unlimited). */
	nodes?: { nodes: LimitValue };
};

/** A ttExpr evaluator over one scope: `call` runs ["fn", ...args], `argument`
 * resolves one argument value. Both throw TemplateExpressionError when an
 * expression is refused or fails. */
export const templateExpressions = (options: TemplateExpressionOptions) => {
	const fail = (message: string): never => {
		throw new TemplateExpressionError(message);
	};
	const ctx: ExpressionContext = {
		resolve: (value, lambda) => argument(value, lambda),
		budget: options.nodes ?? { nodes: isUnlimited(options.limits.renderedValues) ? null : options.limits.renderedValues },
		maxListItems: options.limits.listItems,
		maxTextChars: options.limits.renderedChars,
		checkpoint: options.guard?.step,
		allocate: options.guard?.allocate,
		packs: {},
		random: Math.random,
		fail
	};
	const call = (expression: unknown, lambda?: ExpressionLambdaScope): unknown => {
		if (!Array.isArray(expression) || typeof expression[0] !== 'string') return fail('ttExpr must be a list: ["function", ...arguments]');
		const name = expression[0];
		const signature = catalogueSignature(name);
		if (!signature) return fail(`Unknown expression function "${name.slice(0, 40)}"`);
		if (signature.pack) return fail(`${name} runs in Actions only, not in templates`);
		return evaluateExpression(expression, ctx, lambda);
	};
	const argument = (value: unknown, lambda?: ExpressionLambdaScope): unknown => {
		if (typeof value === 'string') {
			if (value.startsWith('$$')) return value.slice(1);
			if (value.startsWith('$')) {
				const ref = LAMBDA_REF.exec(value);
				if (!ref) return fail(`${value.slice(0, 40)} is not a template value: use "{path}" for scope values, "$item" and "$index" inside list functions`);
				if (!lambda) return fail(`${ref[1] === 'item' ? '$item' : '$index'} is only bound inside a list function such as filter or map`);
				if (ref[1] === 'index') return lambda.index;
				return ref[2] ? readPath(lambda.item, ref[2].slice(1)) : lambda.item;
			}
			const whole = WHOLE_TOKEN.exec(value);
			if (whole) return options.read(whole[1]);
			return value.includes('{') ? value.replace(TOKEN, (_match, path: string) => text(options.read(path))) : value;
		}
		if (Array.isArray(value)) return value.map((entry) => argument(entry, lambda));
		if (isPlainObject(value)) {
			if ('ttExpr' in value) return call(value.ttExpr, lambda);
			if (typeof value.ttArg === 'string') return options.read(value.ttArg);
			const out: Record<string, unknown> = {};
			for (const key of Object.keys(value)) {
				if (BANNED.has(key)) continue;
				Object.defineProperty(out, key, { value: argument(value[key], lambda), enumerable: true, configurable: true, writable: true });
			}
			return out;
		}
		return value;
	};
	return { call, argument };
};

// ── Memo ────────────────────────────────────────────────────────────────────

/** The scope paths an expression reads: whole tokens, tokens in text and ttArg
 * paths. $item/$index are the lambda's own. */
export const expressionReads = (value: unknown, into: Set<string> = new Set(), seen: Set<object> = new Set()): Set<string> => {
	if (typeof value === 'string') {
		if (value.includes('{')) for (const match of value.matchAll(TOKEN)) into.add(match[1]);
		return into;
	}
	if (!value || typeof value !== 'object' || seen.has(value)) return into;
	seen.add(value);
	if (Array.isArray(value)) for (const entry of value) expressionReads(entry, into, seen);
	else
		for (const [key, entry] of Object.entries(value)) {
			if (key === 'ttArg' && typeof entry === 'string') into.add(entry);
			else expressionReads(entry, into, seen);
		}
	return into;
};

/** Whether an expression calls a random function anywhere (a call is a list
 * whose first entry names the function; nested calls sit inside ttExpr). */
export const expressionUsesRandom = (value: unknown, seen: Set<object> = new Set()): boolean => {
	if (!value || typeof value !== 'object' || seen.has(value)) return false;
	seen.add(value);
	if (Array.isArray(value)) return (typeof value[0] === 'string' && TEMPLATE_RANDOM_FUNCTIONS.has(value[0])) || value.some((entry) => expressionUsesRandom(entry, seen));
	return Object.values(value).some((entry) => expressionUsesRandom(entry, seen));
};

type MemoEntry = { deps?: unknown[]; value?: unknown; failed?: TemplateExpressionError };
/** The last result of each expression node. */
export type ExpressionMemo = WeakMap<object, MemoEntry>;
const MEMO: ExpressionMemo = new WeakMap();
const EXPRESSIONS = new WeakMap<object, { reads: readonly string[]; random: boolean }>();

/** Evaluate with a one-entry memo per template node: the same node with the
 * same values read gives the same answer without being worked out again. An
 * expression that calls a random function is never memoised, so each draw
 * (and each list row) gets its own value. A map marker brings its own `memo`:
 * markers share their template's nodes, so in one memo each would replace the
 * result of the marker before it. */
export const memoisedExpression = (node: object, expression: unknown, read: (path: string) => unknown, evaluate: () => unknown, memo = MEMO): unknown => {
	let known = EXPRESSIONS.get(node);
	if (!known) EXPRESSIONS.set(node, (known = { reads: [...expressionReads(expression)], random: expressionUsesRandom(expression) }));
	if (known.random) return evaluate();
	let entry = memo.get(node);
	if (!entry) memo.set(node, (entry = {}));
	const deps = known.reads.map(read);
	if (entry.deps && entry.deps.length === deps.length && entry.deps.every((value, index) => Object.is(value, deps[index]))) {
		if (entry.failed) throw entry.failed;
		return entry.value;
	}
	try {
		const value = evaluate();
		entry.deps = deps;
		entry.value = value;
		entry.failed = undefined;
		return value;
	} catch (error) {
		if (error instanceof TemplateExpressionError) {
			entry.deps = deps;
			entry.value = undefined;
			entry.failed = error;
		}
		throw error;
	}
};
