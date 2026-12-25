import { createHash } from 'node:crypto';

import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { TIMELINE_EVENT_KIND, TIMELINE_LINK_KIND, type TimelineEvent } from '../../../timeline/contract';
import { canonicalJsonBytes } from '../../../utils/canonicalJsonStream';
import { patScopeCovers } from '../auth/patScopes';
import { withMongoTransaction } from '../mongodb/collections';
import { readTimelineEnvelope, unpackTimelineLink } from '../timeline/envelope';
import { writtenByProgram } from '../timeline/mutationContext';
import { ACL_ENTRY_KIND, readAllThingAclEntries } from './relationalAcl';

// Which content a person has approved, of the Things that hold controls or programs.
//
// One protected row for each person and document, beside the document in the same
// database, like the run scope of an Action (actions/runScope.ts). The owner's row
// moves in the transaction of each write. A person who uses a document of another
// account approves one exact version of it, and its owner's saves touch no row
// but the owner's.

type Doc = { shareId: string; ownerId: string; thingtime?: string[]; crystal?: unknown; updatedAt?: unknown; [field: string]: any };
export type Approval = {
	/** The content is what this person approved. */
	approved: boolean;
	/** And nobody else has written the document since then. */
	settled: boolean;
	/** The limited access token that wrote this content, on the owner's own Action. */
	writer?: string;
};
export type ContentSave = {
	/** The save counts as the owner's own (`savesAsApprover`). */
	own: boolean;
	/** A person's save named the version that they saw, and that is the stored one. */
	matched?: boolean;
	/** An earlier version that comes back, or a copy that a restore makes. */
	restored?: 'version' | 'copy';
	/** The limited access token that makes this change with its own request. */
	limited?: string | null;
	/** The hash of the content before this save, which the owner's screen showed in full. */
	seen?: string;
	by?: SavedBy;
};
/** Who made the latest save, for the owner's review. Ids only: `savedLast` finds the names. */
export type SavedBy = { actorId: string; via: 'session' | 'credential' | 'action' | 'chat' | null; tokenId?: string; appId?: string };
/** A run waits for its owner. `path` is where to look at the change. */
export type ReviewNeeded = { ok: false; status: 409; error: string; reason: 'review_needed'; review: { path: string; documents: string[]; savedBy?: ({ id: string } & SavedLast)[] } };
export const reviewNeeded = (path: string, documents: string[], what: string): ReviewNeeded =>
	({ ok: false, status: 409, error: `${what} Open ${path} on Thingtime to review them.`, reason: 'review_needed', review: { path, documents } });
/** Two causes make a save name what its writer saw. `everChangedByOthers` never
 * ends; it is null until the history was read. `incomplete` says that the history
 * is not all there. It becomes 'seen' when the owner approves what their screen
 * showed. A row without it names the first cause for both. */
type State = { hash: string | null; changedByOthers: boolean; everChangedByOthers: boolean; incomplete?: boolean | 'seen' };
/** What a review tells the owner about the latest save. A name of a connection is for its owner only. */
export type SavedLast = { by: 'you' | 'person' | 'connection' | 'action' | 'chat' | 'unknown'; name?: string; runsActions?: boolean };

const KINDS = ['webpage', 'component', 'action'] as const;
/** A folder and a schema count when they hold a drawing of their own. */
export const approvalKind = (doc: { thingtime?: string[]; crystal?: any } | null | undefined) => {
	const kinds = doc?.thingtime ?? [];
	return KINDS.find((kind) => kinds.includes(kind)) ??
		(kinds.includes('folder') && doc?.crystal?.builderApp === true ? 'folder' : kinds.includes('schema') && doc?.crystal?.render ? 'schema' : null);
};

/** Thingtime's own Things: the server sets this owner, never a request. */
export const isBuiltIn = (doc: Pick<Doc, 'ownerId'>): boolean => doc.ownerId === 'system';

/** The content that an approval covers: all of it, but an Action's title and
 * description run nothing. The hash and the review both take it from here. */
export const approvalContent = (doc: { thingtime?: string[]; crystal?: unknown }): unknown => {
	if (approvalKind(doc) !== 'action') return doc.crystal ?? null;
	const { name: _name, description: _description, ...program } = (doc.crystal ?? {}) as Record<string, unknown>;
	return program;
};

/** An absent value counts as null, as MongoDB stores it. */
export const approvalHash = (doc: { thingtime?: string[]; crystal?: unknown }): string => {
	const hash = createHash('sha256');
	for (const bytes of canonicalJsonBytes(JSON.parse(JSON.stringify([approvalKind(doc), approvalContent(doc)], (_key, value) => (value === undefined ? null : value))))) hash.update(bytes);
	return hash.digest('hex');
};

/** Whether a save counts as the owner's own: a full session, or a credential that
 * could have run the content itself. Work that another person or an Action
 * started never does, and neither does a save that names nobody. */
export const savesAsApprover = ({ viewer, ownerId, writer, limited, browser }: {
	viewer: { id: string; pat?: { scopes?: readonly string[] } | null } | null | undefined;
	ownerId: string;
	writer: { actorId: string; source: TimelineEvent['source'] };
	/** An app, or a token that reaches only a part of the owner's Things. */
	limited: boolean;
	/** A browser Action, before or after the save. No token can run one. */
	browser: boolean;
}): boolean =>
	viewer?.id === ownerId && writer.actorId === ownerId && writer.source !== 'action' && !writtenByProgram() && !limited &&
	(!viewer.pat || (!browser && patScopeCovers([...(viewer.pat.scopes ?? [])], 'actions.run')));

const rowId = (documentId: string, approverId: string): string => `acl-entry:${Buffer.byteLength(documentId, 'utf8')}:${documentId}:approval:${approverId}`;
const inSession = (session: unknown) => (session ? { session } : {});
/** The id alone is not enough: a row belongs to its approver and has its own kind. */
const rowOf = (documentId: string, approverId: string) => ({ shareId: rowId(documentId, approverId), ownerId: approverId, thingtime: ACL_ENTRY_KIND, 'crystal.family': 'approval' });
const readRow = async (things: any, documentId: string, approverId: string, session?: unknown) =>
	(await things.findOne(rowOf(documentId, approverId), { ...inSession(session), projection: { crystal: 1 } }))?.crystal ?? null;
/** Each write changes the row, so two transactions that decide about one row never
 * both commit. False when another Thing has the id: then nothing is approved. */
const writeRow = async (things: any, documentId: string, approverId: string, fields: Record<string, unknown>, first: Record<string, unknown>, session: unknown): Promise<boolean> => {
	const now = new Date(), row = rowOf(documentId, approverId);
	const paths = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`crystal.${key}`, value]));
	const $set = { ...paths(fields), updatedAt: now };
	if ((await things.updateOne(row, { $set }, inSession(session))).matchedCount) return true;
	if (await things.findOne({ shareId: row.shareId }, { ...inSession(session), projection: { _id: 1 } })) return false;
	await things.updateOne({ shareId: row.shareId }, {
		$set,
		$setOnInsert: {
			schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, thingtime: [ACL_ENTRY_KIND], ownerId: approverId, targetId: documentId, parentId: documentId,
			acl: [ACL_OWNER], storageClass: 'control', createdAt: now, ...paths({ family: 'approval', ...first })
		}
	}, { upsert: true, ...inSession(session) });
	return true;
};

/** What the history says about the owner's document: only the owner's content,
 * content of somebody else, or not known. A long history takes longer than a
 * transaction may, so this never runs in one. */
const historyOf = async (things: any, doc: Doc): Promise<'own' | 'others' | 'unknown'> => {
	const rows: string[] = [], known = new Set<string>(), older = new Set<string>();
	let complete = true, created = false, parents = 0, latest: { position: number; after: any } | null = null;
	const history = things.find({ ownerId: doc.ownerId, targetId: doc.shareId, thingtime: TIMELINE_EVENT_KIND },
		{ projection: { shareId: 1, thingtime: 1, timelineEnvelopeVersion: 1, secure: 1 } });
	for await (const row of history) {
		let entry: ReturnType<typeof readTimelineEnvelope>;
		try { entry = readTimelineEnvelope(row); } catch { complete = false; continue; }
		const event = entry.event as any;
		known.add(event.id);
		if (typeof event.parentCount === 'number') { rows.push(row.shareId); parents += event.parentCount; }
		else for (const parent of event.parentIds) older.add(parent);
		if (event.mode !== 'revision' || !event.after || !String(event.after.adapter).startsWith('thing-content')) continue;
		if (!event.before) created = true;
		if (entry.receipt.position > (latest?.position ?? -1)) latest = { position: entry.receipt.position, after: event.after };
		const copied = event.id.startsWith('version-copy-') || event.id.startsWith('restore-created-');
		if (event.actorId === doc.ownerId && !['action', 'system'].includes(event.source) && !copied) continue;
		const whole = event.after.adapter === 'thing-content' && event.before?.adapter === 'thing-content';
		if (!whole || approvalHash(event.before.value) !== approvalHash(event.after.value)) return 'others';
	}
	if (!complete || !created || !doc.timelineHeadId || !known.has(doc.timelineHeadId) || [...older].some((id) => !known.has(id))) return 'unknown';
	// Large content is stored in parts, and those are not compared.
	if (latest!.after.adapter !== 'thing-content' || approvalHash(latest!.after.value) !== approvalHash(doc)) return 'unknown';
	for (let offset = 0; offset < rows.length; offset += 1_000) for await (const link of things.find(
		{ ownerId: doc.ownerId, thingtime: TIMELINE_LINK_KIND, targetId: { $in: rows.slice(offset, offset + 1_000) }, 'crystal.linkKind': 'parent' },
		{ projection: { thingtime: 1, timelineLinkVersion: 1, secure: 1 } })) {
		try { if (known.has(unpackTimelineLink(link).targetId)) parents -= 1; } catch { return 'unknown'; }
	}
	return parents === 0 ? 'own' : 'unknown';
};

/** Whether somebody else may change the document now. Only its own audience can
 * give that: a folder never does. */
const othersMayWrite = async (things: any, doc: Doc): Promise<boolean> => {
	const mine = `tt:user/${doc.ownerId}/write`;
	try { return (await readAllThingAclEntries(things, doc as any)).some((entry) => !entry.startsWith('-') && entry.endsWith('/write') && entry !== mine); }
	catch { return true; }
};

/** What the first look at the owner's own document finds. It only reads. */
export const stateFromHistory = async (things: any, doc: Doc): Promise<State> => {
	const history = await historyOf(things, doc);
	const others = history === 'others' || (history === 'unknown' && (await othersMayWrite(things, doc)));
	return { hash: others ? null : approvalHash(doc), changedByOthers: others, everChangedByOthers: history === 'others', incomplete: history === 'unknown' };
};

type Transaction = (work: (session: any) => Promise<State | null | undefined>) => Promise<State | null | undefined>;
/** One moment of a document: its content, its latest version and its audience. */
const moment = (doc: Doc | null): string | null =>
	doc && JSON.stringify([doc.timelineHeadId ?? null, new Date(doc.updatedAt as any).getTime(), doc.aclRevision ?? null, approvalHash(doc)]);

/** The first look at the owner's own document: the history decides, once. It is
 * read first, and the transaction confirms that the document did not move since.
 * Null, so not approved, when it moves each time: the next read asks again. */
const firstRead = async (things: any, documentId: string, ownerId: string, transaction: Transaction): Promise<State | null> => {
	const read = (session?: unknown): Promise<Doc | null> => things.findOne({ shareId: documentId, ownerId }, inSession(session));
	for (let tries = 0; tries < 3; tries += 1) {
		const doc = await read();
		if (!doc) return null;
		const state = await stateFromHistory(things, doc);
		const decided = await transaction(async (session) => {
			const row = await readRow(things, documentId, ownerId, session);
			if (row && row.everChangedByOthers !== null) return row;
			if (moment(await read(session)) !== moment(doc)) return undefined;
			return (await writeRow(things, documentId, ownerId, state, {}, session)) ? state : null;
		});
		if (decided !== undefined) return decided;
	}
	return null;
};

/** What this person has approved of the document that the caller read. Read the
 * document first: a row from before it says nothing about it. */
export const readApproval = async (things: any, doc: Doc, approverId: string, transaction: Transaction = withMongoTransaction): Promise<Approval> =>
	isBuiltIn(doc) ? { approved: true, settled: true } : approvalOf(things, doc, approverId, await readRow(things, doc.shareId, approverId), transaction);

/** The same for several documents, with one read for all of their rows. */
export const readApprovals = async (things: any, docs: readonly Doc[], approverId: string): Promise<Approval[]> => {
	const asked = docs.filter((doc) => !isBuiltIn(doc)), rows = new Map<string, any>();
	if (asked.length) for await (const row of things.find({ ...rowOf('', approverId), shareId: { $in: asked.map((doc) => rowId(doc.shareId, approverId)) } }, { projection: { shareId: 1, crystal: 1 } })) rows.set(row.shareId, row.crystal);
	return Promise.all(docs.map((doc) => isBuiltIn(doc) ? { approved: true, settled: true } : approvalOf(things, doc, approverId, rows.get(rowId(doc.shareId, approverId)) ?? null)));
};

const approvalOf = async (things: any, doc: Doc, approverId: string, row: any, transaction: Transaction = withMongoTransaction): Promise<Approval> => {
	const own = doc.ownerId === approverId;
	if (own && (!row || row.everChangedByOthers === null)) row = await firstRead(things, doc.shareId, approverId, transaction);
	const hash = approvalHash(doc), approved = !!row?.hash && row.hash === hash;
	return {
		approved, settled: approved && (own ? row.changedByOthers === false : row.documentUpdatedAt?.getTime() === new Date(doc.updatedAt as any).getTime()),
		...(own && row?.limitedWriter?.hash === hash ? { writer: row.limitedWriter.credential } : {})
	};
};

/** Runs in the transaction of every write of a page, Component or Action, with or
 * without History, and writes the row of the document's owner only. */
export const keepApproval = async (things: any, before: Doc | null, after: Doc, save: ContentSave, session?: unknown): Promise<void> => {
	if (!approvalKind(after) || isBuiltIn(after)) return;
	const hash = approvalHash(after), hadHash = before && approvalHash(before);
	if (hadHash === hash && !save.seen) return;
	const row: (State & { limitedWriter?: { credential: string; hash: string } | null }) | null = await readRow(things, after.shareId, after.ownerId, session);
	const decided = !!row && row.everChangedByOthers !== null, wasApproved = !!row?.hash && row.hash === hadHash;
	// A limited token may run an Action that it wrote: one that it made, or that it
	// changed after the owner approved it or after its own save. Never what it only read.
	const { limitedWriter } = row ?? {}, writes = !!save.limited && approvalKind(after) === 'action' && !save.restored &&
		(!before || wasApproved || (limitedWriter?.credential === save.limited && limitedWriter.hash === hadHash));
	// Every change says who made it. A change of approved content is a new question for the owner.
	const change = { savedBy: save.by ?? null, limitedWriter: writes ? { credential: save.limited, hash } : null, ...(!before || wasApproved ? { asked: false } : {}) };
	const write = (fields: Record<string, unknown>, first: Record<string, unknown> = {}) => writeRow(things, after.shareId, after.ownerId, { ...change, ...fields }, first, session);
	if (save.own && save.seen && save.seen === hadHash) { await write(approvedRow(hash, row, after)); return; }
	if (hadHash === hash) return;
	if (save.own && save.restored === 'version' && decided && row.hash === hash) { await write({}); return; }
	// Nobody knows who wrote an earlier version of an incomplete history.
	const unknown = decided && !!row.incomplete && !row.everChangedByOthers;
	if (save.own && save.restored === 'version' && unknown) { await write({ changedByOthers: true }); return; }
	const ownContent = !save.restored || (save.restored === 'version' && (!decided || !row.everChangedByOthers));
	if (!save.own || !ownContent) { await write({ changedByOthers: true, everChangedByOthers: true }, { hash: null }); return; }
	if (!before && !save.restored) { await write({ hash, changedByOthers: row?.changedByOthers === true, everChangedByOthers: !!row && row.everChangedByOthers !== false }); return; }
	// The history decides at the first read. This write makes a read that runs now start again.
	if (!decided) { await write({}, { hash: null, changedByOthers: null, everChangedByOthers: null }); return; }
	await write(((!row.everChangedByOthers && row.incomplete !== true) || save.matched) && (!before || row.hash === hadHash) ? { hash } : {});
};

/** Whether a copy of this document waits, because the copier's own original does:
 * making a copy is not looking at it. */
export const copyWaits = async (things: any, doc: Doc, copierId: string): Promise<boolean> =>
	doc.ownerId === copierId && !!approvalKind(doc) && !(await readApproval(things, doc, copierId)).approved;

/** The row after its approver saw the whole content. */
const approvedRow = (hash: string, row: Partial<State> | null, doc: Doc): Record<string, unknown> => ({
	hash, changedByOthers: false, everChangedByOthers: row?.everChangedByOthers ?? true, ...(row?.incomplete ? { incomplete: 'seen' } : {}),
	documentUpdatedAt: new Date(doc.updatedAt as any), asked: false
});

/** This person approves the content that their screen showed: `shown` is its
 * `approvalHash`, and never one that the server has just worked out itself. False
 * when that is not the stored content now. Call it in a transaction, and
 * `readApproval` before it, so that the history has decided. Without that the
 * history counts as not known. */
export const approveContent = async (things: any, reviewed: Pick<Doc, 'shareId' | 'ownerId'>, shown: string, approverId: string, session: unknown): Promise<boolean> => {
	const doc: Doc | null = await things.findOne({ shareId: reviewed.shareId, ownerId: reviewed.ownerId }, inSession(session));
	if (!doc || approvalHash(doc) !== shown) return false;
	const row = doc.ownerId === approverId ? await readRow(things, doc.shareId, approverId, session) : null;
	return writeRow(things, doc.shareId, approverId, approvedRow(shown, row, doc), {}, session);
};

/** The first question about a change that waits: true once, until it is approved. */
export const firstQuestion = async (things: any, documentId: string, approverId: string): Promise<boolean> => {
	const row = rowOf(documentId, approverId);
	if ((await things.updateOne({ ...row, 'crystal.asked': { $ne: true } }, { $set: { 'crystal.asked': true } })).matchedCount) return true;
	// Somebody else's document has no row before this person approves it.
	if (await things.findOne({ shareId: row.shareId }, { projection: { _id: 1 } })) return false;
	try { return await writeRow(things, documentId, approverId, { asked: true }, { hash: null }, undefined); }
	catch (error: any) { if (error?.code === 11000) return false; throw error; }
};

/** Who saved the owner's document last, as its row says. */
export const readSavedBy = async (things: any, documentId: string, ownerId: string): Promise<SavedBy | null> => (await readRow(things, documentId, ownerId))?.savedBy ?? null;
