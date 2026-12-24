import type { ScopedActor } from '../auth/scopedUser';
import { patScopeCovers } from '../auth/patScopes';
import { getThingsCollection } from '../mongodb/collections';
import { fail, type Fail } from '../messenger/shared';
import { canViewInherited, tokenAclAllows, tokenLimitsReads, viewerOf, type ThingDoc, type Viewer } from '../things/things';

// A credential reaches a conversation or a recording only with its scope and
// inside its own limits. The account's own session has none.
const limitsOf = (actor: ScopedActor) => {
	if (actor.kind === 'account') return null;
	const viewer = viewerOf(actor.user, actor.pat), reads = tokenLimitsReads(viewer), changes = actor.pat.onlyCreatedThings === true;
	return reads || changes ? { viewer, reads, changes, tokenId: actor.pat.jti, writer: actor.writer } : null;
};
const ONLY_CREATED = 'This credential changes only what it created.';

/** Why this credential may not read or change a Lopu chat. It always keeps the chats that it started. */
export const chatReach = async (actor: ScopedActor, chatId: unknown, use: 'read' | 'change' = 'change'): Promise<Fail | null> => {
	const limits = limitsOf(actor);
	if (!limits || typeof chatId !== 'string') return null;
	const chat = (await (await getThingsCollection()).findOne({ shareId: chatId.trim(), thingtime: 'chat' } as any)) as any;
	if (!chat || chat.writtenBy === limits.writer) return null;
	if (limits.reads && !(await canViewInherited(chat, limits.viewer))) return fail(404, 'Chat not found');
	return use === 'change' && limits.changes && !(await tokenAclAllows(chat, limits.tokenId)) ? fail(403, ONLY_CREATED) : null;
};

/** The chats of a list that this credential may read; undefined is every one. */
export const readableChats = (actor: ScopedActor) => {
	const limits = limitsOf(actor);
	return limits?.reads ? async (chats: any[]) => keep(chats, async (chat) => chat.writtenBy === limits.writer || canViewInherited(chat, limits.viewer)) : undefined;
};

const keep = async <T>(rows: T[], allows: (row: T) => Promise<boolean>): Promise<T[]> => {
	const verdicts = await Promise.all(rows.map(allows));
	return rows.filter((_, index) => verdicts[index]);
};

/** Keeps the rows whose every named Thing this credential may read; undefined is every row. */
export type ReadableRows = (<T>(rows: T[], idsOf: (row: T) => string[]) => Promise<T[]>) | undefined;
export const readableRows = (actor: ScopedActor): ReadableRows => {
	const limits = limitsOf(actor);
	if (!limits?.reads) return undefined;
	return async (rows, idsOf) => {
		const things = await getThingsCollection(), ids = [...new Set(rows.flatMap(idsOf))];
		const docs = (await things.find({ shareId: { $in: ids } } as any).toArray()) as any as ThingDoc[];
		const readable = new Set((await keep(docs, (doc) => canViewInherited(doc, limits.viewer))).map(({ shareId }) => shareId));
		return rows.filter((row) => idsOf(row).every((id) => readable.has(id)));
	};
};

/** Why this credential may not change the recording settings, or the todo, recording or job with this id. */
export const recordingReach = async (actor: ScopedActor, op: unknown, id: unknown): Promise<Fail | null> => {
	const limits = limitsOf(actor);
	if (!limits) return null;
	if (op === 'settings') return fail(403, 'These settings are for every recording. Change them with a credential without limits, or in your own session.');
	if (typeof id !== 'string') return null;
	const things = await getThingsCollection(), ownerId = actor.user.id;
	const named = (await things.findOne({ shareId: id, ownerId } as any)) as any;
	const doc = op === 'retry' ? named && (await things.findOne({ shareId: named.targetId, ownerId } as any)) : named;
	if (limits.reads && !(doc && (await canViewInherited(doc, limits.viewer)))) return fail(404, 'Recording not found.');
	return doc && limits.changes && !(await tokenAclAllows(doc, limits.tokenId)) ? fail(403, ONLY_CREATED) : null;
};

/** Who a transcript page is created as; null when this credential may not create a private Thing. */
export const transcriptPageAuthor = (actor: ScopedActor): NonNullable<Viewer> | null => {
	if (actor.kind === 'account') return { id: actor.user.id };
	const { scopes, visibility } = actor.pat;
	return patScopeCovers(scopes, 'things.create') && visibility !== 'public' && visibility !== 'hidden' ? viewerOf(actor.user, actor.pat) : null;
};
