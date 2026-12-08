import type { FeatureLimitField, FeatureMeasurements } from '../api/utils/subscriptions/featureLimits.ts';

// How big a saved definition is, in the units of the tier feature limits. The
// sanitizers in registry.ts decide whether content is well formed; this decides
// nothing. Each entry is a function, so an unlimited feature costs nothing.

const record = (value: unknown): Record<string, any> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {});
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const chars = (value: unknown): number => (typeof value === 'string' ? value.length : 0);
const most = (values: Iterable<number>): number => {
	let top = 0;
	for (const value of values) if (value > top) top = value;
	return top;
};
export const jsonByteLength = (value: unknown): number => (value === undefined ? 0 : new TextEncoder().encode(JSON.stringify(value)).byteLength);

type TreeSize = { values: number; depth: number; widest: number; longestText: number };
const treeSize = (root: unknown): TreeSize => {
	const size: TreeSize = { values: 0, depth: 0, widest: 0, longestText: 0 };
	const stack: { value: unknown; depth: number }[] = [{ value: root, depth: 0 }];
	while (stack.length) {
		const { value, depth } = stack.pop()!;
		size.values++;
		if (depth > size.depth) size.depth = depth;
		if (typeof value === 'string') size.longestText = Math.max(size.longestText, value.length);
		if (!value || typeof value !== 'object') continue;
		const children = Array.isArray(value) ? value : Object.values(value);
		size.widest = Math.max(size.widest, children.length);
		for (const child of children) stack.push({ value: child, depth: depth + 1 });
	}
	return size;
};

const once = <T>(work: () => T): (() => T) => {
	let result: { value: T } | undefined;
	return () => (result ??= { value: work() }).value;
};

const schemaFields = (fields: unknown): { field: Record<string, any>; depth: number }[] => {
	const out: { field: Record<string, any>; depth: number }[] = [];
	const stack = list(fields).map((field) => ({ field: record(field), depth: 1 }));
	while (stack.length) {
		const entry = stack.pop()!;
		out.push(entry);
		for (const child of [...list(entry.field.children), ...(entry.field.items ? [entry.field.items] : [])]) stack.push({ field: record(child), depth: entry.depth + 1 });
	}
	return out;
};

const pageBlocks = (blocks: unknown): { block: Record<string, any>; depth: number }[] => {
	const out: { block: Record<string, any>; depth: number }[] = [];
	const stack = list(blocks).map((block) => ({ block: record(block), depth: 1 }));
	while (stack.length) {
		const entry = stack.pop()!;
		out.push(entry);
		for (const child of list(entry.block.children)) stack.push({ block: record(child), depth: entry.depth + 1 });
	}
	return out;
};

const refreshes = (source: unknown): number => {
	const { refresh, intervalMs } = record(source);
	return refresh === 'interval' && intervalMs > 0 ? Math.ceil(60_000 / intervalMs) : 0;
};
const savedValues = (...groups: unknown[]): number => most(groups.flatMap((group) => Object.values(record(group)).map(chars)));

export const measureDefinition = (kinds: readonly string[], crystal: Record<string, unknown>): FeatureMeasurements => {
	const of = (...names: string[]) => names.some((name) => kinds.includes(name));
	if (!of('component', 'webpage', 'schema', 'action')) return {};
	const out: Partial<Record<FeatureLimitField, () => number>> = {
		definitionNameChars: () => chars(crystal.name),
		definitionDescriptionChars: () => chars(crystal.description),
		definitionCategoryChars: () => chars(crystal.category),
		previewBackgroundChars: () => chars(crystal.previewBg)
	};
	const described = [...list(crystal.args), ...list(crystal.inputs)].map(record);
	out.argumentLabelChars = () => most(described.map((arg) => chars(arg.label)));
	out.argumentDescriptionChars = () => most(described.map((arg) => chars(arg.description)));
	out.argumentDefaultChars = () => most(described.map((arg) => chars(arg.default)));
	const fields = once(() => schemaFields(crystal.fields));
	const choices = once(() => [...described, ...(of('schema') ? fields().map((entry) => entry.field) : [])].map((entry) => list(entry.values)));
	out.choiceCount = () => most(choices().map((values) => values.length));
	out.choiceChars = () => most(choices().flatMap((values) => values.map(chars)));
	if (of('component', 'schema')) {
		const tree = once(() => (crystal.render === undefined ? { values: 0, depth: 0, widest: 0, longestText: 0 } : treeSize(crystal.render)));
		out.componentStoredNodes = () => tree().values;
		out.componentStoredDepth = () => tree().depth;
		out.componentStoredBytes = () => jsonByteLength(crystal.render);
	}
	if (of('schema')) {
		out.schemaFieldDepth = () => most(fields().map((entry) => entry.depth));
		out.schemaFieldDescriptionChars = () => most(fields().map((entry) => chars(entry.field.description)));
		out.schemaUnitChars = () => most(fields().map((entry) => chars(entry.field.unit)));
	}
	if (of('component')) {
		out.argumentValueChars = () => savedValues(crystal.savedArgs, record(crystal.source).inputs);
		out.sourceInputs = () => Object.keys(record(record(crystal.source).inputs)).length;
		out.sourceRefreshesPerMinute = () => refreshes(crystal.source);
	}
	if (of('webpage')) {
		const blocks = once(() => pageBlocks(crystal.blocks));
		out.pageBlocks = () => blocks().length;
		out.pageBlockDepth = () => most(blocks().map((entry) => entry.depth));
		out.pageStoredBytes = () => jsonByteLength(crystal.blocks);
		out.mediaUrlChars = () => most(blocks().map(({ block }) => Math.max(chars(block.src), chars(block.href))));
		out.mediaAltChars = () => most(blocks().map(({ block }) => chars(block.alt)));
		out.argumentValueChars = () => most(blocks().map(({ block }) => savedValues(block.args, block.argBindings, record(block.source).inputs)));
		out.sourceInputs = () => most(blocks().map(({ block }) => Object.keys(record(record(block.source).inputs)).length));
		out.sourceRefreshesPerMinute = () => most(blocks().map(({ block }) => refreshes(block.source)));
	}
	if (of('action')) {
		const steps = list(crystal.steps).map(record);
		const tree = once(() => treeSize(steps));
		out.actionSteps = () => steps.length;
		out.actionScopes = () => most(list(crystal.capabilities).flatMap((entry) => ['schemas', 'actions', 'providers', 'endpoints'].map((key) => list(record(entry)[key]).length)));
		out.actionTextChars = () => tree().longestText;
		// a step sits two levels down: the steps list, then the step itself
		out.actionValueDepth = () => Math.max(0, tree().depth - 2);
		out.actionValueEntries = () => most(steps.flatMap((step) => Object.values(step).map((value) => (value && typeof value === 'object' ? treeSize(value).widest : 0))));
		out.actionSearchFields = () => most(steps.flatMap((step) => [step.where, step.match, step.matchFields].map((value) => (value && typeof value === 'object' ? Object.keys(value).length : 0))));
		out.actionFunctionArgs = () => {
			let top = 0;
			const stack: unknown[] = [...steps];
			while (stack.length) {
				const value = stack.pop();
				if (!value || typeof value !== 'object') continue;
				for (const key of ['ttExpr', 'ttConcat']) if (Array.isArray((value as any)[key])) top = Math.max(top, (value as any)[key].length - (key === 'ttExpr' ? 1 : 0));
				for (const child of Object.values(value)) stack.push(child);
			}
			return top;
		};
		out.actionReferenceDepth = () => {
			let top = 0;
			const stack: unknown[] = [...steps];
			while (stack.length) {
				const value = stack.pop();
				if (typeof value === 'string' && /^\$(step|item)\./.test(value)) top = Math.max(top, value.split('.').length - (value.startsWith('$step') ? 2 : 1));
				if (value && typeof value === 'object') stack.push(...Object.values(value));
			}
			return top;
		};
	}
	return out;
};
