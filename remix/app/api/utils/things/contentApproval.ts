import { createHash } from 'node:crypto';

import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { TIMELINE_EVENT_KIND, TIMELINE_LINK_KIND, type TimelineEvent } from '../../../timeline/contract';
import { canonicalJsonBytes } from '../../../utils/canonicalJsonStream';
import { patScopeCovers } from '../auth/patScopes';
import { withMongoTransaction } from '../mongodb/collections';
import { readTimelineEnvelope, unpackTimelineLink } from '../timeline/envelope';
import { writtenByProgram } from '../timeline/mutationContext';
import { ACL_ENTRY_KIND, readAllThingAclEntries } from './relationalAcl';

// Which content of a page, Component or Action a person has approved.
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
};
export type ContentSave = {
	/** The save counts as the owner's own (`savesAsApprover`). */
	own: boolean;
	/** The save named the version that it started from, and that is the stored one. */
	matched?: boolean;
	/** An earlier version that comes back, or a copy that a restore makes. */
	restored?: 'version' | 'copy';
};
/** `everChangedByOthers` is null until the history was read. */
type State = { hash: string | null; changedByOthers: boolean; everChangedByOthers: boolean };

const KINDS = ['webpage', 'component', 'action'] as const;
export const approvalKind = (doc: { thingtime?: string[] } | null | undefined) => KINDS.find((kind) => doc?.thingtime?.includes(kind)) ?? null;

/** Thingtime's own Things: the server sets this owner, never a request. */
export const isBuiltIn = (doc: Pick<Doc, 'ownerId'>): boolean => doc.ownerId === 'system';

/** The content that an approval covers: all of it, but an Action's title and
 * description run nothing. An absent value counts as null, as MongoDB stores it. */
export const approvalHash = (doc: { thingtime?: string[]; crystal?: unknown }): string => {
	const kind = approvalKind(doc);
	let crystal = doc.crystal ?? null;
	if (kind === 'action') {
		const { name: _name, description: _description, ...program } = (crystal ?? {}) as Record<string, unknown>;
		crystal = program;
	}
	const hash = createHash('sha256');
	for (const bytes of canonicalJsonBytes(JSON.parse(JSON.stringify([kind, crystal], (_key, value) => (value === undefined ? null : value))))) hash.update(bytes);
	return hash.digest('hex');
};

/** Whether a save counts as the owner's own: a full session, or a credential that
 * could have run the content itself. Work that another person or an Action
 * started never does. */
export const savesAsApprover = ({ viewer, ownerId, writer, limited, browser }: {
	viewer: { id: string; pat?: { scopes?: readonly string[] } | null } | null | undefined;
	ownerId: string;
	writer: { actorId: string; source: TimelineEvent['source'] };
	/** An app, or a token that reaches only a part of the owner's Things. */
	limited: boolean;
	/** A browser Action, before or after the save. No token can run one. */
	browser: boolean;
}): boolean =>
	(viewer?.id ?? ownerId) === ownerId && writer.actorId === ownerId && writer.source !== 'action' && !writtenByProgram() && !limited &&
	(!viewer?.pat || (!browser && patScopeCovers([...(viewer.pat.scopes ?? [])], 'actions.run')));

const rowId = (documentId: string, approverId: string): string => `acl-entry:${Buffer.byteLength(documentId, 'utf8')}:${documentId}:approval:${approverId}`;
const inSession = (session: unknown) => (session ? { session } : {});
const readRow = async (things: any, documentId: string, approverId: string, session?: unknown) =>
	(await things.findOne({ shareId: rowId(documentId, approverId) }, { ...inSession(session), projection: { crystal: 1 } }))?.crystal ?? null;
/** Each write changes the row, so two transactions that decide about one row never both commit. */
const writeRow = (things: any, documentId: string, approverId: string, fields: Record<string, unknown>, first: Record<string, unknown>, session: unknown) => {
	const now = new Date();
	const paths = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`crystal.${key}`, value]));
	return things.updateOne({ shareId: rowId(documentId, approverId) }, {
		$set: { ...paths(fields), updatedAt: now },
		$setOnInsert: {
			schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, thingtime: [ACL_ENTRY_KIND], ownerId: approverId, targetId: documentId, parentId: documentId,
			acl: [ACL_OWNER], storageClass: 'control', createdAt: now, ...paths({ family: 'approval', ...first })
		}
	}, { upsert: true, ...inSession(session) });
};

/** What the history says about the owner's document: only the owner's content,
 * content of somebody else, or not known. */
const historyOf = async (things: any, doc: Doc, session: unknown): Promise<'own' | 'others' | 'unknown'> => {
	const rows: string[] = [], known = new Set<string>(), older = new Set<string>();
	let complete = true, created = false, parents = 0, latest: { position: number; after: any } | null = null;
	const history = things.find({ ownerId: doc.ownerId, targetId: doc.shareId, thingtime: TIMELINE_EVENT_KIND },
		{ ...inSession(session), projection: { shareId: 1, thingtime: 1, timelineEnvelopeVersion: 1, secure: 1 } });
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
		const whole = event.after.adapter === 'thing-content' && (!event.before || event.before.adapter === 'thing-content');
		if (whole && event.before && approvalHash(event.before.value) === approvalHash(event.after.value)) continue;
		const copied = event.id.startsWith('version-copy-') || event.id.startsWith('restore-created-');
		if (event.source !== 'system' && (event.actorId !== doc.ownerId || event.source === 'action' || copied)) return 'others';
	}
	if (!complete || !created || !doc.timelineHeadId || !known.has(doc.timelineHeadId) || [...older].some((id) => !known.has(id))) return 'unknown';
	if (latest!.after.adapter === 'thing-content' && approvalHash(latest!.after.value) !== approvalHash(doc)) return 'unknown';
	for await (const link of things.find({ ownerId: doc.ownerId, thingtime: TIMELINE_LINK_KIND, targetId: { $in: rows }, 'crystal.linkKind': 'parent' },
		{ ...inSession(session), projection: { thingtime: 1, timelineLinkVersion: 1, secure: 1 } })) {
		try { if (known.has(unpackTimelineLink(link).targetId)) parents -= 1; } catch { return 'unknown'; }
	}
	return parents === 0 ? 'own' : 'unknown';
};

/** Whether somebody else may change the document now. Only its own audience can
 * give that: a folder never does. */
const othersMayWrite = async (things: any, doc: Doc, session: unknown): Promise<boolean> => {
	const mine = `tt:user/${doc.ownerId}/write`;
	try { return (await readAllThingAclEntries(things, doc as any, session)).some((entry) => !entry.startsWith('-') && entry.endsWith('/write') && entry !== mine); }
	catch { return true; }
};

/** What the first look at the owner's own document finds. It only reads. */
export const stateFromHistory = async (things: any, doc: Doc, session?: unknown): Promise<State> => {
	const history = await historyOf(things, doc, session);
	const others = history === 'others' || (history === 'unknown' && (await othersMayWrite(things, doc, session)));
	return { hash: others ? null : approvalHash(doc), changedByOthers: others, everChangedByOthers: history !== 'own' };
};

/** The first look at the owner's own document: the history decides, once. */
const firstRead = async (things: any, documentId: string, ownerId: string, session: unknown): Promise<State | null> => {
	const row = await readRow(things, documentId, ownerId, session);
	if (row && row.everChangedByOthers !== null) return row;
	const doc: Doc | null = await things.findOne({ shareId: documentId, ownerId }, inSession(session));
	if (!doc) return null;
	const state = await stateFromHistory(things, doc, session);
	await writeRow(things, documentId, ownerId, state, {}, session);
	return state;
};

/** What this person has approved of the document that the caller read. Read the
 * document first: a row from before it says nothing about it. */
export const readApproval = async (things: any, doc: Doc, approverId: string, transaction: (work: (session: any) => Promise<State | null>) => Promise<State | null> = withMongoTransaction): Promise<Approval> => {
	if (isBuiltIn(doc)) return { approved: true, settled: true };
	const own = doc.ownerId === approverId;
	let row = await readRow(things, doc.shareId, approverId);
	if (own && (!row || row.everChangedByOthers === null)) row = await transaction((session) => firstRead(things, doc.shareId, approverId, session));
	const approved = !!row?.hash && row.hash === approvalHash(doc);
	return { approved, settled: approved && (own ? row.changedByOthers === false : row.documentUpdatedAt?.getTime() === new Date(doc.updatedAt as any).getTime()) };
};

/** Runs in the transaction of every write of a page, Component or Action, with or
 * without History, and writes the row of the document's owner only. */
export const keepApproval = async (things: any, before: Doc | null, after: Doc, save: ContentSave, session?: unknown): Promise<void> => {
	if (!approvalKind(after) || isBuiltIn(after)) return;
	const hash = approvalHash(after), hadHash = before && approvalHash(before);
	if (hadHash === hash) return;
	const write = (fields: Record<string, unknown>, first: Record<string, unknown> = {}) => writeRow(things, after.shareId, after.ownerId, fields, first, session);
	const row: State | null = await readRow(things, after.shareId, after.ownerId, session);
	const decided = !!row && row.everChangedByOthers !== null;
	if (save.own && save.restored === 'version' && decided && row.hash === hash) return;
	const ownContent = !save.restored || (save.restored === 'version' && (!decided || !row.everChangedByOthers));
	if (!save.own || !ownContent) { await write({ changedByOthers: true, everChangedByOthers: true }, { hash: null }); return; }
	if (!before && !save.restored) { await write({ hash, changedByOthers: row?.changedByOthers === true, everChangedByOthers: !!row && row.everChangedByOthers !== false }); return; }
	// The history decides at the first read. This write makes a read that runs now start again.
	if (!decided) { await write({}, { hash: null, changedByOthers: null, everChangedByOthers: null }); return; }
	if ((!row.everChangedByOthers || save.matched) && (!before || row.hash === hadHash)) await write({ hash });
};

/** This person approves the content that they reviewed. False when it is not the
 * stored content now. Call it in a transaction. */
export const approveContent = async (things: any, reviewed: Doc, approverId: string, session: unknown): Promise<boolean> => {
	const doc: Doc | null = await things.findOne({ shareId: reviewed.shareId, ownerId: reviewed.ownerId }, inSession(session));
	const hash = approvalHash(reviewed);
	if (!doc || approvalHash(doc) !== hash) return false;
	const state = doc.ownerId === approverId ? await firstRead(things, doc.shareId, approverId, session) : null;
	await writeRow(things, doc.shareId, approverId, { hash, changedByOthers: false, everChangedByOthers: state?.everChangedByOthers ?? true, documentUpdatedAt: new Date(doc.updatedAt as any) }, {}, session);
	return true;
};
