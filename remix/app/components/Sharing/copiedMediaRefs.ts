import { literalAttachmentId, mapCssMediaUrls, isRenderMediaStyleProp } from './renderMediaCore';
import { exceedsLimit, isUnlimited, type LimitValue } from '../../api/utils/subscriptions/featureLimits';
import { copyRowKey } from '../ComponentsLibrary/templateRows';

// Root-only component render metadata. References change a rendered URL, never
// authorize it: normal composition discovery and attachment ACLs still apply.
export const copiedMediaRefs = (value: unknown, stored = false): Map<string, string> => {
	const refs = new Map<string, string>();
	if (!Array.isArray(value)) return refs;
	const valid = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id);
	for (const pair of value) {
		if (Array.isArray(pair) && valid(pair[0]) && valid(pair[1]) && !refs.has(pair[0])) refs.set(pair[0], pair[1]);
	}
	return refs;
};

export const copiedMediaUrl = (value: string, refs: ReadonlyMap<string, string>): string => {
	const id = literalAttachmentId(value);
	const next = id && refs.get(id);
	if (!next || next === id) return value;
	const parsed = new URL(value, 'https://local.invalid');
	parsed.searchParams.set('id', next);
	return `${parsed.pathname}${parsed.search}${parsed.hash}`;
};

// This is a second, bounded pass over an already resolved render tree. Do not
// descend into argument/action data or interpret strings as template syntax.
// Charge newly generated text against the resolver's remaining shared budget.
export const mapResolvedCopiedMedia = (tree: unknown, refs: ReadonlyMap<string, string>, budget: { chars: LimitValue }): unknown => {
	if (!refs.size) return tree;
	const text = (value: string, css: boolean): string | undefined => {
		const next = css ? mapCssMediaUrls(value, (url) => copiedMediaUrl(url, refs)) : copiedMediaUrl(value, refs);
		if (next === value) return value;
		const growth = Math.max(0, next.length - value.length);
		if (exceedsLimit(budget.chars, growth)) return undefined;
		if (!isUnlimited(budget.chars)) budget.chars -= growth;
		return next;
	};
	const props = (value: unknown, style = false, depth = 0): unknown => {
		if (typeof value === 'string') return style ? text(value, true) : value;
		if (!value || typeof value !== 'object') return value;
		if (Array.isArray(value)) return style ? value.map((child) => props(child, true, depth + 1)) : value;
		return Object.fromEntries(
			Object.entries(value).map(([key, child]) => [
				key,
				style || isRenderMediaStyleProp(key)
					? props(child, true, depth + 1)
					: ['src', 'poster', 'href'].includes(key) && typeof child === 'string'
					? text(child, false)
					: key.startsWith('_')
					? props(child, false, depth + 1)
					: child
			])
		);
	};
	const render = (node: unknown, depth = 0): unknown => {
		if (!node || typeof node !== 'object') return node;
		if (Array.isArray(node)) return node.map((child) => render(child, depth + 1));
		// A keyed ttEach row keeps its identity through the copy.
		const out = copyRowKey(node, { ...node } as Record<string, unknown>);
		if (out.props) out.props = props(out.props);
		if ((out.tag === 'tt-collection' || out.chakra === 'Collection') && out.props && typeof out.props === 'object') {
			const fields = out.props as Record<string, unknown>;
			const template = fields.itemTemplate;
			if (template && typeof template === 'object' && !Array.isArray(template)) {
				// The row has not been interpolated yet. Carry the root copy map
				// into its later resolution, without interpreting action inputs or
				// rewriting split-fragment strings prematurely.
				const row = template as Record<string, unknown>;
				const combined = copiedMediaRefs(row.ttMediaRefs);
				for (const [source, target] of combined) combined.set(source, refs.get(target) || target);
				for (const [source, target] of refs) if (!combined.has(source)) combined.set(source, target);
				const pairs = [...combined];
				const cost = JSON.stringify(pairs).length;
				// Only charge for a map actually written. Charging for a dropped row
				// would zero the shared budget and silently stop every later
				// collection and URL rewrite in the same tree.
				const carried = !exceedsLimit(budget.chars, cost);
				fields.itemTemplate = carried ? { ...row, ttMediaRefs: pairs } : undefined;
				if (carried && !isUnlimited(budget.chars)) budget.chars -= cost;
			}
		}
		for (const key of ['children', 'rawChildren']) if (out[key]) out[key] = render(out[key], depth + 1);
		return out;
	};
	return render(tree);
};
