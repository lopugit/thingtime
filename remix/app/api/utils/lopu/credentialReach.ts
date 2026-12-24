import type { ScopedActor } from '../auth/scopedUser';
import { patScopeCovers } from '../auth/patScopes';
import { getThingsCollection } from '../mongodb/collections';
import { publicExternalAiSource } from '../messenger/externalAi';
import { LOPU_CHAT_SOURCE, lopuDirectChatId, readsOnlyItsOwn, startedBy, type LopuChatEntry } from '../messenger/lopuChats';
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

/** Why this credential may not work with a Lopu chat of its account. It always keeps the chats that it started.
 * The direct chat has one answer, whether or not it exists yet. */
export const chatReach = async (actor: ScopedActor, chatId: unknown): Promise<Fail | null> => {
	const limits = limitsOf(actor);
	if (!limits || typeof chatId !== 'string') return null;
	const id = chatId.trim(), ownerId = actor.user.id;
	const chat = ((await (await getThingsCollection()).findOne({ shareId: id, thingtime: 'chat', ownerId } as any)) ??
		(id === lopuDirectChatId(ownerId) ? { schemaVersion: 2, shareId: id, thingtime: ['chat'], ownerId, acl: ['tt:user'], targetId: null, crystal: { externalSource: LOPU_CHAT_SOURCE } } : null)) as any;
	if (!chat || startedBy(chat, limits.writer)) return null;
	if (limits.reads && !(await canViewInherited(chat, limits.viewer))) return fail(404, 'Chat not found');
	return limits.changes && !(await tokenAclAllows(chat, limits.tokenId)) ? fail(403, ONLY_CREATED) : null;
};

/** The chats of a list that this credential may read; undefined is every one. */
export const readableChats = (actor: ScopedActor) => {
	const limits = limitsOf(actor);
	return limits?.reads ? async (chats: any[]) => keep(chats, async (chat) => startedBy(chat, limits.writer) || canViewInherited(chat, limits.viewer)) : undefined;
};

/** The credential whose messages alone a chat may hold when this one deletes it; undefined for one without limits. */
export const deletesOnlyItsOwn = (actor: ScopedActor): string | undefined => limitsOf(actor)?.writer;

/** The chats as this credential may see them. In one that it started and may not
 * read, the last message, the turns and the time are those of its own messages. */
export const shownChats = async (actor: ScopedActor, chats: LopuChatEntry[]): Promise<LopuChatEntry[]> => {
	const limits = limitsOf(actor);
	if (!limits?.reads || !chats.length) return chats;
	const things = await getThingsCollection(), docs = (await things.find({ shareId: { $in: chats.map(({ id }) => id) }, thingtime: 'chat' } as any).toArray()) as any[];
	const limited = (await keep(docs, (chat) => readsOnlyItsOwn(chat, limits.viewer))).map(({ shareId }) => String(shareId));
	if (!limited.length) return chats;
	const own = (await things.aggregate([
		{ $match: { thingtime: 'chat-message', targetId: { $in: limited }, writtenBy: limits.writer, 'crystal.threadRootId': null, 'crystal.deletedAt': null, 'crystal.systemType': null } },
		{ $project: { shareId: 1, ownerId: 1, targetId: 1, createdAt: 1, text: { $substrCP: ['$crystal.text', 0, 140] }, source: '$crystal.externalSource', role: '$crystal.lopu.role', first: { $eq: ['$crystal.lopu.segmentIndex', 0] }, model: '$crystal.lopu.model' } },
		{ $sort: { createdAt: -1, shareId: 1 } },
		{ $group: { _id: { chat: '$targetId', role: '$role' }, last: { $first: '$$ROOT' }, turns: { $sum: { $cond: ['$first', 1, 0] } } } }
	]).toArray()) as any[];
	return chats.map((chat) => {
		if (!limited.includes(chat.id)) return chat;
		const groups = own.filter(({ _id }) => _id.chat === chat.id), replies = groups.find(({ _id }) => _id.role === 'assistant');
		const last = groups.map((group) => group.last).sort((a, b) => b.createdAt - a.createdAt)[0], at = last ? new Date(last.createdAt).toISOString() : chat.createdAt;
		const read = { lastReadMessageId: last?.shareId ?? null, lastReadAt: last ? at : null };
		return {
			...chat,
			updatedAt: at,
			unreadCount: 0,
			myMember: { ...chat.myMember, ...read },
			members: chat.members?.map((member) => (member.userId === chat.myMember.userId ? { ...member, ...read } : member)) ?? null,
			lopu: { ...chat.lopu, turns: replies?.turns ?? 0, lastModel: replies?.last.model ?? null },
			lastMessage: last ? { id: last.shareId, authorId: String(last.ownerId), authorName: chat.lastMessage?.authorName ?? null, text: last.text, deleted: false, systemType: null, attachmentCount: 0, createdAt: at, externalSource: publicExternalAiSource(last.source) } : null
		};
	}).sort((a, b) => (b.lastMessage?.createdAt || b.updatedAt).localeCompare(a.lastMessage?.createdAt || a.updatedAt));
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
