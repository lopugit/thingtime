import { createHash } from 'node:crypto';

import { canForkThing } from '~/components/Sharing/forkThingCore';
import { BUILDER_THING_KIND } from '~/schemas/builderThing';
import { isFolderThing } from '~/schemas/folderThing';
import { isProtectedThingtime } from '~/schemas/registry';
import { ORDINARY, reviewableProgram, readRunScope, ruleClause, runScopeRefusal, type RunCreateRule, type RunTargetRule } from '../actions/runScope';
import { resolveSharedComposition, type SharedComposition } from '../actions/sharedComposition';
import { getThingsCollection, withMongoTransaction } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { StorageMutationError } from '../storage/storageCore';
import { appRootOf } from './appConsent';
import { trustedOwnData } from './appDataMembership';
import { readAllThingAclEntries, rootAcl } from './relationalAcl';
import { claimReceipt, pruneReceipts, readReceipt, receiptBody, validRequestId } from './requestReceipt';
import { addThingAclEntries, removeThingAclEntries, withFriendIds, type ThingDoc, type ThingWriteTransaction } from './things';

// "Choose what is included": everything that comes with a parent Thing, who
// each part is shared with, and one all-or-nothing save.
//
// What a page already exposes comes from the same traversal visitors use
// (resolveSharedComposition), so this list can never call a part private while
// getSharedCompositionThing hands it out.

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
type Owner = { id: string; username?: string | null };

export type ShareGrants = { entries: string[]; revision: string | null };
export type ShareRule = {
	operation: 'read' | 'create' | 'update'; schema: string | null; folder: string | null; ids: number | null; fields: string[] | '*';
	/** Things that match now; null when they could not be counted, or for create. */
	count: number | null;
};
export type ShareItem = {
	id: string;
	kind: string;
	name: string;
	source: 'dependency' | 'folder' | 'scope';
	/** The page part, folder or Action that brings it in. */
	usedBy: { id: string; name: string } | null;
	neededToRender: boolean;
	/** Everyone who can open the parent already gets this, whatever its own access says. */
	includedByRoot: boolean;
	/** Shared pages or Things in the same app that use it, and who can open each:
	 * they already get this, whatever its own access says. */
	includedBy: { id: string; name: string; entries: string[] }[];
	/** Not everything here that could use it was checked, so it may be included too. */
	mayBeIncluded: boolean;
	canShare: boolean;
	reason?: string;
	audience: ShareGrants | null;
	run: (ShareGrants & { ready: boolean }) | null;
	rule?: ShareRule;
};
export type ShareItemsPage = { ok: true; root: { id: string; name: string; kind: string }; items: ShareItem[]; nextCursor: string | null };

const PAGE = 25;
const kindOf = (doc: ThingDoc): string => (doc.thingtime || []).find((kind) => kind !== BUILDER_THING_KIND) || 'thing';
const nameOf = (doc: ThingDoc): string => {
	const crystal = (doc.crystal || {}) as Record<string, unknown>;
	for (const key of ['name', 'title', 'label', 'componentKey', 'actionKey', 'pageKey']) if (typeof crystal[key] === 'string' && (crystal[key] as string).trim()) return crystal[key] as string;
	return 'Untitled';
};

// Audiences written before relational entries have no revision of their own.
const audienceRevision = (doc: ThingDoc): string =>
	(doc as any).aclRevision || `acl:${createHash('sha256').update(JSON.stringify([...rootAcl(doc)].sort())).digest('hex')}`;
const runRevision = (doc: ThingDoc): string | null => (doc as any).runAclRevision || null;

const ownedRoot = async (things: any, owner: Owner, id: unknown): Promise<ThingDoc | null> => {
	if (typeof id !== 'string' || !id || isCustomMongoEndpointActive()) return null;
	const doc = await things.findOne({ shareId: id, ownerId: owner.id });
	return doc && !isProtectedThingtime(doc.thingtime) && !doc.appId ? doc : null;
};

type Link = Pick<ShareItem, 'source' | 'usedBy' | 'neededToRender' | 'includedByRoot'> & Partial<Pick<ShareItem, 'includedBy' | 'mayBeIncluded'>>;
const itemOf = async (things: any, owner: Owner, doc: ThingDoc, link: Link): Promise<ShareItem> => {
	const base = { id: doc.shareId, kind: kindOf(doc), name: nameOf(doc), includedBy: [], mayBeIncluded: false, ...link };
	const reason = doc.ownerId === 'system' ? 'Built into Thingtime, open to everyone'
		: doc.ownerId !== owner.id ? 'Somebody else owns this, so only they can share it'
		: isProtectedThingtime(doc.thingtime) || doc.appId ? 'An app or Thingtime manages this'
			: rootAcl(doc).includes('tt:inherit') ? 'It takes the audience of the Thing it is attached to' : null;
	if (reason) return { ...base, canShare: false, reason, audience: null, run: null };
	const [audience, run] = await Promise.all([
		readAllThingAclEntries(things, doc),
		doc.thingtime.includes('action') ? readAllThingAclEntries(things, doc, undefined, 'run') : null
	]);
	return {
		...base, canShare: true, audience: { entries: audience, revision: audienceRevision(doc) },
		run: run && { entries: run, revision: runRevision(doc), ready: await isReady(things, doc) }
	};
};

const isReady = async (things: any, action: ThingDoc): Promise<boolean> => {
	const reviewed = reviewableProgram(action.crystal);
	return reviewed.ok !== false && !runScopeRefusal(reviewed.crystal) && (await readRunScope(things, action))?.program === reviewed.program;
};

/** What an Action's approved scope reaches, as rules with a count: the Things a
 * program finds by search are named nowhere in the page. */
const scopeItems = async (things: any, action: ThingDoc): Promise<ShareItem[]> => {
	const scope = await readRunScope(things, action);
	if (!scope) return [];
	const rules = (['read', 'create', 'update'] as const).flatMap((operation) => (scope[operation] as (RunTargetRule | RunCreateRule)[]).map((rule) => ({ operation, rule })));
	const ids = [...new Set(rules.flatMap(({ rule }) => [rule.schemaId, rule.folderId]).filter((id): id is string => !!id))];
	const named = new Map<string, string>(ids.length ? (await things.find({ shareId: { $in: ids }, ownerId: { $in: [action.ownerId, 'system'] } }).project({ shareId: 1, crystal: 1 }).toArray()).map((doc: ThingDoc) => [doc.shareId, nameOf(doc)]) : []);
	return Promise.all(rules.map(async ({ operation, rule }, index): Promise<ShareItem> => {
		const schema = rule.schemaId ? named.get(rule.schemaId) ?? 'a deleted kind' : null;
		const folder = rule.folderId ? named.get(rule.folderId) ?? 'a deleted folder' : null;
		const count = operation === 'create' ? null
			: await things.countDocuments({ ownerId: action.ownerId, thingtime: 'data', $and: [ORDINARY, trustedOwnData(), ruleClause(rule)] }, { maxTimeMS: 2_000 }).catch(() => null);
		return {
			id: `${action.shareId}:${operation}:${index}`, kind: 'rule', name: schema ?? 'Things', source: 'scope', usedBy: { id: action.shareId, name: nameOf(action) },
			neededToRender: false, includedByRoot: false, includedBy: [], mayBeIncluded: false, canShare: false, reason: 'Only runs of this Action reach these. Change it under “Who can run this” on the Action.',
			audience: null, run: null,
			rule: { operation, schema, folder, ids: 'ids' in rule && rule.ids ? rule.ids.length : null, fields: rule.fields, count }
		};
	}));
};

const cursorOf = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
const readCursor = (value: string | null | undefined): any => { try { return value ? JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) : null; } catch { return undefined; } };

const dependencyLinks = (composition: SharedComposition) => {
	const links = new Map<string, { parent: string; needed: boolean }>();
	for (const [key, doc] of composition.references) {
		const parent = /^(.*?):(?:component|action|schema|data):/s.exec(key)?.[1] ?? composition.root.shareId;
		const known = links.get(doc.shareId);
		links.set(doc.shareId, { parent: known?.parent ?? parent, needed: !!known?.needed || composition.requiredReferences.has(key) });
	}
	return links;
};

// How much of an app one listing checks. Past it a part says "may be included";
// opening the page itself always gives the full answer.
const ROOTS_CHECKED = 40;
const CHECK_MS = 3_000;
/** What a stored reference can bring in. */
const USABLE = ['component', 'action', 'schema', 'data'];
const sharedWith = (entries: readonly string[]): boolean => entries.some((entry) => !entry.startsWith('-') && !['tt:user', 'tt:custom', 'tt:userFamily'].includes(entry));

/** For the children of a folder: which shared Things of the same app already
 * hand them out. Uses the traversal visitors use, one root at a time. */
const includedInFolder = async (things: any, owner: Owner, folder: ThingDoc, children: readonly ThingDoc[]): Promise<(doc: ThingDoc) => Pick<Link, 'includedBy' | 'mayBeIncluded'>> => {
	const usable = new Set(children.filter((doc) => doc.thingtime.some((kind) => USABLE.includes(kind))).map((doc) => doc.shareId));
	const by = new Map<string, ShareItem['includedBy']>(), may = new Set<string>();
	const until = Date.now() + CHECK_MS;
	let complete = true;
	const answer = (doc: ThingDoc) => ({ includedBy: by.get(doc.shareId) ?? [], mayBeIncluded: usable.has(doc.shareId) && (!complete || may.has(doc.shareId)) });
	if (!usable.size) return answer;
	try {
		const folders = new Set([(await appRootOf(things, folder)).id]);
		for (let level = [...folders]; level.length;) {
			if (Date.now() > until) { complete = false; break; }
			const inside = await things.find({ ownerId: owner.id, folderId: { $in: level }, thingtime: 'folder' }, { maxTimeMS: CHECK_MS }).project({ shareId: 1 }).toArray();
			level = inside.map((doc: any) => doc.shareId).filter((id: string) => !folders.has(id));
			for (const id of level) folders.add(id);
		}
		const here = { ownerId: owner.id, folderId: { $in: [...folders] } };
		const roots = await things.find({ ...here, thingtime: { $in: ['webpage', 'component', 'schema', 'action'] } }, { maxTimeMS: CHECK_MS }).sort({ updatedAt: -1, shareId: 1 }).limit(ROOTS_CHECKED + 1).toArray() as ThingDoc[];
		// Rows of one kind bring in the same kind, but each has its own audience.
		const samples = await things.aggregate([
			{ $match: { ...here, thingtime: 'data', 'crystal.schemaId': { $type: 'string' }, $nor: [{ aclGeneration: { $exists: false }, acl: ['tt:user'] }, { aclBaseline: ['tt:user'], aclEntryCount: 0 }] } },
			{ $group: { _id: '$crystal.schemaId', id: { $first: '$shareId' } } }, { $limit: ROOTS_CHECKED + 1 }
		], { maxTimeMS: CHECK_MS }).toArray() as { id: string }[];
		if (roots.length > ROOTS_CHECKED || samples.length > ROOTS_CHECKED) complete = false;
		const viewer = await withFriendIds({ id: owner.id, username: owner.username } as any);
		const reached = async (id: string): Promise<string[]> => {
			const composition = Date.now() > until ? null : await resolveSharedComposition(viewer, id, { contentRoot: true });
			if (!composition || 'error' in composition) { complete = false; return []; }
			return [...composition.boundaries].filter(([child, boundaries]) => child !== id && usable.has(child) && [...boundaries].some((boundary) => boundary.shareId === id)).map(([child]) => child);
		};
		for (const root of roots.slice(0, ROOTS_CHECKED)) {
			const inherits = rootAcl(root).includes('tt:inherit');
			const entries = inherits ? [] : await readAllThingAclEntries(things, root);
			if (!inherits && !sharedWith(entries)) continue;
			for (const child of await reached(root.shareId)) {
				if (inherits) may.add(child);
				else by.set(child, [...(by.get(child) ?? []), { id: root.shareId, name: nameOf(root), entries }]);
			}
		}
		for (const sample of samples.slice(0, ROOTS_CHECKED)) for (const child of await reached(sample.id)) may.add(child);
	} catch (error: any) {
		if (error?.code !== 50) throw error; // MaxTimeMSExpired
		complete = false;
	}
	return answer;
};

export const listShareItems = async (owner: Owner, rootId: unknown, cursor?: string | null): Promise<Fail | ShareItemsPage> => {
	const things = await getThingsCollection();
	const root = await ownedRoot(things, owner, rootId);
	if (!root) return fail(404, 'Thing not found');
	const from = readCursor(cursor);
	if (from === undefined) return fail(400, 'Invalid cursor');
	const items: ShareItem[] = [];
	let nextCursor: string | null = null;
	const add = async (docs: ThingDoc[], linkOf: (doc: ThingDoc) => Link) => {
		for (const group of await Promise.all(docs.map(async (doc) => [
			await itemOf(things, owner, doc, linkOf(doc)),
			...(doc.ownerId === owner.id && doc.thingtime.includes('action') ? await scopeItems(things, doc) : [])
		]))) items.push(...group);
	};
	try {
		if (!from && root.thingtime.includes('action')) items.push(...await scopeItems(things, root));
		if (isFolderThing(root)) {
			if (from && (typeof from.at !== 'number' || typeof from.id !== 'string')) return fail(400, 'Invalid cursor');
			const at = from && new Date(from.at);
			const docs = await things.find({
				ownerId: owner.id, folderId: root.shareId,
				...(from ? { $or: [{ createdAt: { $lt: at } }, { createdAt: at, shareId: { $gt: from.id } }] } : {})
			} as any).sort({ createdAt: -1, shareId: 1 }).limit(PAGE + 1).toArray() as unknown as ThingDoc[];
			const page = docs.slice(0, PAGE), last = page[page.length - 1];
			if (docs.length > PAGE) nextCursor = cursorOf({ at: new Date(last.createdAt).getTime(), id: last.shareId });
			const children = page.filter((doc) => !isProtectedThingtime(doc.thingtime)), included = await includedInFolder(things, owner, root, children);
			await add(children, (doc) => ({ source: 'folder', usedBy: { id: root.shareId, name: nameOf(root) }, neededToRender: false, includedByRoot: false, ...included(doc) }));
		} else if (canForkThing(root)) {
			const composition = await resolveSharedComposition(await withFriendIds({ id: owner.id, username: owner.username } as any), root.shareId, { contentRoot: true });
			if ('error' in composition) return composition;
			const docs = [...composition.docs.values()].filter((doc) => doc.shareId !== root.shareId);
			const start = from ? docs.findIndex((doc) => doc.shareId === from.id) + 1 : 0;
			if (from && !start) return fail(409, 'This changed while the list was loading. Open it again.');
			const page = docs.slice(start, start + PAGE), links = dependencyLinks(composition);
			if (docs.length > start + PAGE) nextCursor = cursorOf({ id: page[page.length - 1].shareId });
			await add(page, (doc) => {
				const link = links.get(doc.shareId), parent = composition.docs.get(link?.parent ?? '') ?? root;
				return {
					source: 'dependency', usedBy: { id: parent.shareId, name: nameOf(parent) }, neededToRender: !!link?.needed,
					// Reached through somebody's audience other than its own.
					includedByRoot: [...(composition.boundaries.get(doc.shareId) ?? [])].some((boundary) => boundary.shareId !== doc.shareId)
				};
			});
		}
	} catch (error) {
		if (error instanceof StorageMutationError) return fail(error.status, error.message);
		throw error;
	}
	return { ok: true, root: { id: root.shareId, name: nameOf(root), kind: kindOf(root) }, items, nextCursor };
};

// ── apply ───────────────────────────────────────────────────────────────────

type Entries = { add: string[]; remove: string[]; expectedRevision: string | null };
type Change = { id: string; audience?: Entries; run?: Entries };
export type ShareApplied = { ok: true; applied: number };
class ShareRejected extends Error { constructor(readonly failure: Fail) { super(failure.error); } }

// Public, hidden-link and inherited audiences are set on the Thing itself.
const AUDIENCE_ENTRY = /^(?:tt:custom|tt:(?:user|group)\/[^/\s]+(?:\/(?:comment|write))?)$/;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string');

const readEntries = (value: any, family: 'audience' | 'run'): Entries | null => {
	const { add = [], remove = [], expectedRevision } = value ?? {};
	if (!strings(add) || !strings(remove) || (expectedRevision !== null && typeof expectedRevision !== 'string')) return null;
	if (family === 'audience' && [...add, ...remove].some((entry) => !AUDIENCE_ENTRY.test(entry))) return null;
	return { add, remove, expectedRevision };
};

export const readShareChanges = (value: unknown): Change[] | null => {
	if (!Array.isArray(value) || !value.length) return null;
	const changes: Change[] = [];
	for (const input of value) {
		if (typeof input?.id !== 'string' || !input.id || changes.some((change) => change.id === input.id)) return null;
		const audience = input.audience === undefined ? undefined : readEntries(input.audience, 'audience');
		const run = input.run === undefined ? undefined : readEntries(input.run, 'run');
		if (audience === null || run === null || (!audience && !run)) return null;
		changes.push({ id: input.id, ...(audience ? { audience } : {}), ...(run ? { run } : {}) });
	}
	return changes;
};

const applyFamily = async (viewer: any, things: any, change: Change, family: 'audience' | 'run', transaction: ThingWriteTransaction) => {
	const entries = change[family];
	if (!entries) return;
	const doc = await things.findOne({ shareId: change.id, ownerId: viewer.id }, { session: transaction.session });
	if (!doc) throw new ShareRejected(fail(404, 'One of these Things is gone. Nothing was changed.'));
	if (entries.expectedRevision !== (family === 'run' ? runRevision(doc) : audienceRevision(doc)))
		throw new ShareRejected(fail(409, `Who can use “${nameOf(doc)}” changed. Nothing was saved. Open the list again.`));
	if (family === 'audience' && entries.add.some((entry) => /\/(?:comment|write)$/.test(entry)) && !entries.add.includes('tt:custom') && !rootAcl(doc).includes('tt:custom'))
		throw new ShareRejected(fail(400, `Comment and Edit on “${nameOf(doc)}” need tt:custom, which makes everyone else read-only. Add it to say so.`));
	let revision: string | null = (doc as any)[family === 'run' ? 'runAclRevision' : 'aclRevision'] || null;
	for (const [list, write] of [[entries.remove, removeThingAclEntries], [entries.add, addThingAclEntries]] as const) {
		if (!list.length) continue;
		const saved = await write(viewer, change.id, list, { family, transaction, expectedAclRevision: revision });
		if (saved.ok === false) throw new ShareRejected(saved);
		revision = (saved.doc as any)[family === 'run' ? 'runAclRevision' : 'aclRevision'] || null;
	}
};

export const applyShareItems = async (owner: Owner, input: { root?: unknown; requestId?: unknown; changes?: unknown }): Promise<Fail & { tooLarge?: true } | ShareApplied> => {
	const changes = readShareChanges(input.changes);
	if (!validRequestId(input.requestId) || !changes) return fail(400, 'Pass a requestId and a list of changes, each with an id, entries and the revision you read');
	const { requestId } = input, target = input.root as string;
	const things = await getThingsCollection();
	if (!await ownedRoot(things, owner, input.root)) return fail(404, 'Thing not found');
	const body = receiptBody([input.root, changes]);
	const earlier = async () => {
		const receipt = await readReceipt(things, owner.id, 'share-items', requestId);
		return receipt && (receipt.body === body ? { ok: true as const, applied: changes.length } : fail(409, 'This request id was already used for other changes'));
	};
	const done = await earlier();
	if (done) return done;
	const viewer = { id: owner.id, username: owner.username } as any;
	let effects: (() => Promise<void>)[] = [];
	try {
		await withMongoTransaction(async (session) => {
			effects = []; // the driver may run this again
			const transaction: ThingWriteTransaction = { session, afterCommit: (effect) => { effects.push(effect); } };
			await claimReceipt(things, owner.id, 'share-items', requestId, target, { body, outcome: { applied: changes.length } }, session);
			for (const change of changes) {
				await applyFamily(viewer, things, change, 'audience', transaction);
				await applyFamily(viewer, things, change, 'run', transaction);
			}
		}, { requiresAclWriteFence: true });
	} catch (error: any) {
		if (error instanceof ShareRejected) return error.failure;
		if (error instanceof StorageMutationError) return fail(error.status, error.message);
		if (error?.code === 11000) return await earlier() ?? fail(409, 'These changes were already being saved. Open the list again.');
		// TransactionTooLarge, TransactionExceededLifetimeLimitSeconds, NoSuchTransaction, MaxTimeMSExpired
		if ([257, 290, 251, 50].includes(error?.code)) return { ...fail(413, 'That is too much to save at once. Nothing was changed. Save it in parts.'), tooLarge: true };
		throw error;
	}
	for (const effect of effects) await effect().catch(() => {});
	await pruneReceipts(things, owner.id, target);
	return { ok: true, applied: changes.length };
};
