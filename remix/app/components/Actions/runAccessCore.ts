import type { RunScopeReview } from '~/api/utils/actions/delegatedRun';
import type { RunCreateRule, RunScope, RunScopeOptions, RunTargetRule } from '~/api/utils/actions/runScope';

// The tick state behind "Who can run this", kept free of React so the mapping
// between ticks and the saved scope is testable. It must never widen a scope:
// a saved rule the ticks cannot show exactly is kept whole, with its own tick.

/** Same rule as the server (runScope.ts), which cannot load in a browser. */
export const mayLoad = (scope: RunScope): boolean => scope.read.length > 0 && !scope.create.length && !scope.update.length;

export type RunOperation = keyof RunScope;
export const RUN_OPERATIONS: readonly RunOperation[] = ['read', 'create', 'update'];
export type RunTick = { on: boolean; fields: string[]; folders: string[] };
export type OtherRule = { operation: RunOperation; rule: RunTargetRule | RunCreateRule; on: boolean };
export type RunDraft = { ticks: Record<string, RunTick>; other: OtherRule[]; load: boolean; keep: boolean };

export const tickKey = (operation: RunOperation, schemaId: string): string => `${operation}:${schemaId}`;
const OFF: RunTick = { on: false, fields: [], folders: [] };
export const tickOf = (draft: RunDraft, operation: RunOperation, schemaId: string): RunTick => draft.ticks[tickKey(operation, schemaId)] ?? OFF;

const sameFields = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

export const draftFromReview = (review: Pick<RunScopeReview, 'options' | 'scope'>): RunDraft => {
	const draft: RunDraft = { ticks: {}, other: [], load: !!review.scope?.load, keep: !!review.scope?.keep };
	for (const operation of RUN_OPERATIONS) {
		const saved = (review.scope?.[operation] ?? []) as (RunTargetRule | RunCreateRule)[];
		const shown = new Set<RunTargetRule | RunCreateRule>();
		for (const option of review.options[operation]) {
			const rules = saved.filter((rule) => rule.schemaId === option.schemaId);
			const known = (rule: RunTargetRule | RunCreateRule) => !('ids' in rule) && Array.isArray(rule.fields) && rule.fields.every((field) => option.fields.includes(field)) &&
				sameFields(rule.fields, rules[0].fields) && (!rule.folderId ? rules.length === 1 : option.folders.some((folder) => folder.id === rule.folderId));
			if (!rules.length || !rules.every(known) || (operation === 'create' && rules.length > 1)) continue;
			rules.forEach((rule) => shown.add(rule));
			draft.ticks[tickKey(operation, option.schemaId)] = { on: true, fields: [...(rules[0].fields as string[])], folders: rules.flatMap((rule) => (rule.folderId ? [rule.folderId] : [])) };
		}
		for (const rule of saved) if (!shown.has(rule)) draft.other.push({ operation, rule, on: true });
	}
	return draft;
};

export const scopeFromDraft = (options: RunScopeReview['options'], draft: RunDraft): RunScope => {
	const scope: RunScope = { read: [], create: [], update: [] };
	for (const operation of RUN_OPERATIONS) {
		for (const { schemaId } of options[operation]) {
			const tick = tickOf(draft, operation, schemaId);
			if (!tick.on) continue;
			if (operation === 'create') scope.create.push({ schemaId, folderId: tick.folders[0] ?? null, fields: tick.fields });
			else if (tick.folders.length) scope[operation].push(...tick.folders.map((folderId) => ({ schemaId, folderId, fields: tick.fields })));
			else scope[operation].push({ schemaId, fields: tick.fields });
		}
	}
	for (const { operation, rule, on } of draft.other) if (on) (scope[operation] as (RunTargetRule | RunCreateRule)[]).push(rule);
	return scope;
};

/** The draft's scope as the server saves it; page loading needs a scope that only reads. */
export const savedFromDraft = (options: RunScopeReview['options'], draft: RunDraft): RunScope & RunScopeOptions => {
	const scope = scopeFromDraft(options, draft);
	return { ...scope, load: draft.load && mayLoad(scope), keep: draft.keep };
};

/** What to add and remove so the saved run entries become exactly `next`. */
export const entryChanges = (saved: readonly string[], next: ReadonlySet<string>) => ({
	add: [...next].filter((entry) => !saved.includes(entry)),
	remove: saved.filter((entry) => !next.has(entry))
});
