import { createHash, randomUUID } from 'node:crypto';

import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS, CONFINED_ACTION_OPS, sanitizeActionCrystal } from '~/schemas/registry';
import { canonicalJsonBytes } from '../../../utils/canonicalJsonStream';
import { ACL_ENTRY_KIND } from '../things/relationalAcl';
import { forgetAnswers } from '../things/requestReceipt';

// What other people's runs of one Action may touch, as approved by its owner.
//
// A run grant (relationalAcl.ts, family 'run') says WHO may start the Action
// with the owner's authority. This scope says WHAT that run may reach, and it
// is bound to the exact program the owner reviewed. Either one alone allows
// nothing. The scope is a protected row beside the Action, never part of the
// Action's crystal: a person with edit access can change a crystal.

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

/** Owned, ordinary Things only: no app, sandbox, hidden or archived rows. */
export const ORDINARY = { appId: null, sandbox: { $ne: true }, sandboxSpace: null, sandboxExpiresAt: null, libraryArchived: { $ne: true }, libraryHidden: { $ne: true } };

export const RUN_REVIEW_NEEDED = 'The owner needs to review this Action';
export const PAGE_REVIEW_NEEDED = 'The owner needs to review this page';

export type RunScopeFields = string[] | '*';
/** Conditions all apply together. A folder covers its direct children only. */
export type RunTargetRule = { schemaId?: string; folderId?: string; ids?: string[]; fields: RunScopeFields };
export type RunCreateRule = { schemaId: string; folderId: string | null; fields: RunScopeFields };
/** Rules in one list are alternatives. An empty list allows nothing. */
export type RunScope = { read: RunTargetRule[]; create: RunCreateRule[]; update: RunTargetRule[] };
/** What the owner allows beside the rules. Off unless saved as on.
 * `load`: the Action may run when a shared page opens, not only on a press.
 * `keep`: the owner's own edit of the program does not pause it while the new
 * program still fits the rules (keepRunsAfterOwnEdit in delegatedRun.ts). */
export type RunScopeOptions = { load: boolean; keep: boolean };
export type SavedRunScope = RunScope & RunScopeOptions & { revision: string; program: string };

/** Only a scope that reads, and changes nothing, may run without a press. */
export const mayLoad = (scope: RunScope): boolean => scope.read.length > 0 && !scope.create.length && !scope.update.length;

const PROGRAM_KEYS = ['runtime', 'inputs', 'steps', 'capabilities', 'limits'] as const;

/** Identity of the behaviour the owner approves. Expects a sanitized crystal. */
export const actionProgramHash = (crystal: Record<string, unknown>): string => {
	const hash = createHash('sha256');
	// The JSON round trip drops undefined members, which canonical JSON refuses.
	for (const bytes of canonicalJsonBytes(JSON.parse(JSON.stringify(PROGRAM_KEYS.map((key) => crystal[key] ?? null))))) hash.update(bytes);
	return hash.digest('hex');
};

/** Why other people cannot run this program with the owner's authority, or null. */
export const runScopeRefusal = (crystal: Record<string, unknown>): string | null => {
	if (crystal.runtime === 'browser') return 'This Action runs in the browser, so other people cannot run it for you';
	if (crystal.appData === true) return 'This Action already saves in each person’s own app data folder, so it never runs as you for others';
	for (const [index, step] of ((crystal.steps || []) as Record<string, unknown>[]).entries()) {
		if (!(CONFINED_ACTION_OPS as readonly string[]).includes(String(step.op))) return `Step ${index + 1} uses ${String(step.op)}, which other people cannot run for you`;
		if (step.op === 'things.search' && step.scope !== undefined && step.scope !== 'own') return `Step ${index + 1} searches outside your own Things, which other people cannot run for you`;
	}
	return null;
};

const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const texts = (value: unknown): string[] | null => (Array.isArray(value) && value.every(text) ? [...new Set(value)] : null);

const sanitizeRule = (raw: unknown, operation: keyof RunScope): RunTargetRule | RunCreateRule | string => {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `Each ${operation} rule must be an object`;
	const rule = raw as Record<string, unknown>;
	const allowed = operation === 'create' ? ['schemaId', 'folderId', 'fields'] : ['schemaId', 'folderId', 'ids', 'fields'];
	const unknown = Object.keys(rule).find((key) => !allowed.includes(key));
	if (unknown) return `A ${operation} rule cannot contain "${unknown.slice(0, 40)}"`;
	const fields = rule.fields === '*' ? '*' : texts(rule.fields);
	if (!fields) return `A ${operation} rule needs fields: a list of names, or "*"`;
	if (operation === 'create') {
		if (!text(rule.schemaId)) return 'A create rule needs a schemaId';
		if (rule.folderId !== null && !text(rule.folderId)) return 'A create rule needs a folderId, or null for no folder';
		return { schemaId: rule.schemaId, folderId: rule.folderId as string | null, fields };
	}
	const ids = rule.ids === undefined ? undefined : texts(rule.ids);
	if ((rule.schemaId !== undefined && !text(rule.schemaId)) || (rule.folderId !== undefined && !text(rule.folderId)) || ids === null || ids?.length === 0)
		return `A ${operation} rule has an empty or invalid condition`;
	if (rule.schemaId === undefined && rule.folderId === undefined && !ids) return `A ${operation} rule needs a schemaId, a folderId or ids`;
	return {
		...(rule.schemaId === undefined ? {} : { schemaId: rule.schemaId as string }),
		...(rule.folderId === undefined ? {} : { folderId: rule.folderId as string }),
		...(ids ? { ids } : {}),
		fields
	};
};

export const sanitizeRunScope = (input: unknown): Fail | { ok: true; scope: RunScope } => {
	const raw = input as Record<string, unknown> | null;
	if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join() !== 'create,read,update') return fail(400, 'A run scope needs read, create and update lists');
	const scope: RunScope = { read: [], create: [], update: [] };
	for (const operation of ['read', 'create', 'update'] as const) {
		const rules = raw[operation];
		if (!Array.isArray(rules)) return fail(400, `${operation} must be a list of rules`);
		for (const entry of rules) {
			const rule = sanitizeRule(entry, operation);
			if (typeof rule === 'string') return fail(400, rule);
			(scope[operation] as unknown[]).push(rule);
		}
	}
	return { ok: true, scope };
};

export const allowsField = (rule: { fields: RunScopeFields }, field: string): boolean => rule.fields === '*' || rule.fields.includes(field);

/** The rules a loaded Thing satisfies. */
export const matchingRules = (rules: readonly RunTargetRule[], target: { id: string; crystal: unknown; folderId?: string | null }): RunTargetRule[] =>
	rules.filter((rule) =>
		(rule.schemaId === undefined || (target.crystal as Record<string, unknown> | null)?.schemaId === rule.schemaId) &&
		(rule.folderId === undefined || target.folderId === rule.folderId) &&
		(rule.ids === undefined || rule.ids.includes(target.id)));

/** The same conditions as a query clause, so paging only ever counts Things in scope. */
export const ruleClause = (rule: RunTargetRule): Record<string, unknown> => ({
	...(rule.schemaId === undefined ? {} : { 'crystal.schemaId': rule.schemaId }),
	...(rule.folderId === undefined ? {} : { folderId: rule.folderId }),
	...(rule.ids === undefined ? {} : { shareId: { $in: rule.ids } })
});

// ── the saved row ───────────────────────────────────────────────────────────

const runScopeId = (actionId: string): string => `acl-entry:${Buffer.byteLength(actionId, 'utf8')}:${actionId}:run-scope`;
const runScopeRow = (action: { shareId: string; ownerId: string }) => ({
	shareId: runScopeId(action.shareId), thingtime: ACL_ENTRY_KIND, ownerId: action.ownerId, targetId: action.shareId, 'crystal.family': 'run-scope'
});

export const readRunScope = async (things: any, action: { shareId: string; ownerId: string }): Promise<SavedRunScope | null> => {
	const row = await things.findOne(runScopeRow(action), { projection: { crystal: 1 } });
	if (!row) return null;
	const { read, create, update, load, keep, revision, program } = row.crystal;
	// A row this version cannot read allows nothing.
	const parsed = sanitizeRunScope({ read, create, update });
	return parsed.ok && text(revision) && text(program) ? { ...parsed.scope, load: load === true && mayLoad(parsed.scope), keep: keep === true, revision, program } : null;
};

/** Compare-and-set on the revision the owner reviewed; null means none was saved yet. */
export const writeRunScope = async (
	things: any,
	action: { shareId: string; ownerId: string },
	scope: RunScope & RunScopeOptions,
	program: string,
	expectedRevision: string | null
): Promise<Fail | { ok: true; scope: SavedRunScope }> => {
	const revision = randomUUID();
	const crystal = { family: 'run-scope', revision, program, ...scope };
	const now = new Date();
	const stale = fail(409, 'The approved scope changed. Reload it and review it again.');
	if (expectedRevision !== null) {
		const saved = await things.updateOne({ ...runScopeRow(action), 'crystal.revision': expectedRevision }, { $set: { crystal, updatedAt: now } });
		if (!saved.matchedCount) return stale;
		// Kept answers were cut to the old scope.
		await forgetAnswers(things, action.shareId).catch(() => {});
		return { ok: true, scope: { ...scope, revision, program } };
	}
	try {
		await things.insertOne({
			schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, shareId: runScopeId(action.shareId), thingtime: [ACL_ENTRY_KIND], ownerId: action.ownerId,
			targetId: action.shareId, parentId: action.shareId, acl: [ACL_OWNER], storageClass: 'control', crystal, createdAt: now, updatedAt: now
		});
	} catch (error: any) {
		if (error?.code === 11000) return stale;
		throw error;
	}
	return { ok: true, scope: { ...scope, revision, program } };
};

/** The saved Action's sanitized program and its hash, or why it cannot be shared. */
export const reviewableProgram = (crystal: unknown): Fail | { ok: true; crystal: Record<string, unknown>; program: string } => {
	const sanitized = sanitizeActionCrystal((crystal || {}) as Record<string, unknown>);
	if (sanitized.ok === false) return fail(422, `This action no longer passes the program grammar: ${sanitized.error}`);
	return { ok: true, crystal: sanitized.crystal, program: actionProgramHash(sanitized.crystal) };
};
