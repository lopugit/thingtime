import { createHash, randomUUID } from 'node:crypto';

import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { ACL_ENTRY_KIND } from './relationalAcl';

// One write per request id: a retry of the same request finds this row and
// never repeats the work. The row belongs to the person who sent the request,
// is a protected acl-entry with its own family, and grants nothing.

const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
export const validRequestId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const receiptKey = (userId: string, purpose: string, requestId: string) => thingUniqueKey('requestReceipt', digest([userId, purpose, requestId]));
const targetOf = (userId: string) => `request-receipts:${userId}`;

export type Receipt = { body: string; outcome?: unknown };

export const readReceipt = async (things: any, userId: string, purpose: string, requestId: string): Promise<Receipt | null> =>
	(await things.findOne({ uniqueKeys: receiptKey(userId, purpose, requestId), ownerId: userId, 'crystal.family': 'receipt' }, { projection: { crystal: 1 } }))?.crystal ?? null;

/** Same request, compared by content: a reused id with other content is an error. */
export const receiptBody = digest;

/** False when this request id was used before. Inside a transaction the
 * duplicate ends it, so there the error is left to the caller. */
export const claimReceipt = async (things: any, userId: string, purpose: string, requestId: string, receipt: Receipt, session?: any): Promise<boolean> => {
	const now = new Date(), targetId = targetOf(userId);
	const row = {
		schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, shareId: randomUUID(), thingtime: [ACL_ENTRY_KIND], ownerId: userId, targetId,
		uniqueKeys: [receiptKey(userId, purpose, requestId)], acl: [ACL_OWNER], storageClass: 'control',
		crystal: { family: 'receipt', purpose, ...receipt }, createdAt: now, updatedAt: now
	};
	if (session) { await things.insertOne(row, { session }); return true; }
	try { await things.insertOne(row); } catch (error: any) { if (error?.code === 11000) return false; throw error; }
	// Old receipts of the same person go when they send a new one.
	await things.deleteMany({ targetId, thingtime: ACL_ENTRY_KIND, createdAt: { $lt: new Date(now.getTime() - KEPT_MS) }, 'crystal.family': 'receipt' }).catch(() => {});
	return true;
};

export const finishReceipt = async (things: any, userId: string, purpose: string, requestId: string, outcome: unknown): Promise<void> => {
	await things.updateOne({ uniqueKeys: receiptKey(userId, purpose, requestId), ownerId: userId }, { $set: { 'crystal.outcome': outcome, updatedAt: new Date() } });
};

export const releaseReceipt = async (things: any, userId: string, purpose: string, requestId: string): Promise<void> => {
	await things.deleteOne({ uniqueKeys: receiptKey(userId, purpose, requestId), ownerId: userId });
};
