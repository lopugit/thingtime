import { createHash, randomUUID } from 'node:crypto';

import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { ACL_ENTRY_KIND } from './relationalAcl';

// One write per request id: a retry of the same request finds this row and
// never repeats the work. The row belongs to the person who sent the request,
// is a protected acl-entry with its own family, and grants nothing. It points at
// the Thing the request was about, so it goes when that Thing is deleted.

const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
/** Finished receipts kept per person and Thing, like MAX_ACTION_RUNS_RETAINED. */
const KEPT_COUNT = 50;
/** A larger answer is not stored: its retry says that it already ran. */
const KEPT_ANSWER_BYTES = 4096;
export const validRequestId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const receiptKey = (userId: string, purpose: string, requestId: string) => thingUniqueKey('requestReceipt', digest([userId, purpose, requestId]));
const receiptsOf = (match: { ownerId?: string; targetId?: string }) => ({ ...match, thingtime: ACL_ENTRY_KIND, 'crystal.family': 'receipt' });

export type Receipt = { body: string; outcome?: unknown };

export const readReceipt = async (things: any, userId: string, purpose: string, requestId: string): Promise<Receipt | null> =>
	(await things.findOne({ uniqueKeys: receiptKey(userId, purpose, requestId), ownerId: userId, 'crystal.family': 'receipt' }, { projection: { crystal: 1 } }))?.crystal ?? null;

/** Same request, compared by content: a reused id with other content is an error. */
export const receiptBody = digest;

/** False when this request id was used before. Inside a transaction the
 * duplicate ends it, so there the error is left to the caller. */
export const claimReceipt = async (things: any, userId: string, purpose: string, requestId: string, targetId: string, receipt: Receipt, session?: any): Promise<boolean> => {
	const now = new Date();
	const row = {
		schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, shareId: randomUUID(), thingtime: [ACL_ENTRY_KIND], ownerId: userId, targetId,
		uniqueKeys: [receiptKey(userId, purpose, requestId)], acl: [ACL_OWNER], storageClass: 'control',
		crystal: { family: 'receipt', purpose, ...receipt }, createdAt: now, updatedAt: now
	};
	if (session) { await things.insertOne(row, { session }); return true; }
	try { await things.insertOne(row); } catch (error: any) { if (error?.code === 11000) return false; throw error; }
	return true;
};

/** After the work: the person's old receipts go, and all but their newest
 * finished ones for this Thing. An unfinished one is kept until it is old,
 * because losing it would let a retry do the work twice. */
export const pruneReceipts = async (things: any, userId: string, targetId: string): Promise<void> => {
	try {
		await things.deleteMany({ ...receiptsOf({ ownerId: userId }), createdAt: { $lt: new Date(Date.now() - KEPT_MS) } });
		const finished = { ...receiptsOf({ ownerId: userId, targetId }), 'crystal.outcome': { $exists: true } };
		const extra = await things.find(finished, { projection: { _id: 1 } }).sort({ createdAt: -1, shareId: 1 }).skip(KEPT_COUNT).toArray();
		if (extra.length) await things.deleteMany({ _id: { $in: extra.map((row: any) => row._id) } });
	} catch { /* the next request prunes again */ }
};

/** What a run answered, when it is small enough to keep. */
export const keptAnswer = <T>(answer: T): { answer?: T } => (Buffer.byteLength(JSON.stringify(answer) ?? '', 'utf8') > KEPT_ANSWER_BYTES ? {} : { answer });

/** Access to a Thing narrowed: drop every kept answer about it. The receipts
 * stay, so a retry still never repeats the work. */
export const forgetAnswers = async (things: any, targetId: string, session?: any): Promise<void> => {
	await things.updateMany({ ...receiptsOf({ targetId }), 'crystal.outcome.answer': { $exists: true } }, { $unset: { 'crystal.outcome.answer': '' } }, session ? { session } : {});
};

export const finishReceipt = async (things: any, userId: string, purpose: string, requestId: string, outcome: unknown): Promise<void> => {
	await things.updateOne({ uniqueKeys: receiptKey(userId, purpose, requestId), ownerId: userId }, { $set: { 'crystal.outcome': outcome, updatedAt: new Date() } });
};

export const releaseReceipt = async (things: any, userId: string, purpose: string, requestId: string): Promise<void> => {
	await things.deleteOne({ uniqueKeys: receiptKey(userId, purpose, requestId), ownerId: userId });
};
