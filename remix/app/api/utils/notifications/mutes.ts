import { createHash, randomUUID } from 'node:crypto';

import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS, normalizeNotificationPrefs } from '~/schemas/registry';
import { NOTIFICATION_THREAD_TYPES, isPersonNotification, muteKeysFor, parseMuteInput, type NotificationMute, type NotificationMuteKey } from '~/schemas/notificationMutes';
import { getUserNotificationPrefs, setUserNotificationPrefs } from '../auth/users';
import { redactNotificationText } from '../errors/adminDiagnostic';
import { getHomeThingsCollection } from '../mongodb/collections';
import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { loadActors, notificationCursorClauseFor, notificationCursorFor, parseNotificationCursor } from './notifications';

// "Don't show again" records. Everything-is-a-thing (FUNDAMENTALS §3): one
// protected `notification-mute` Thing per mute, ownerId = the account that
// turned it off, on the home plane beside the notifications themselves. Mutes
// accumulate, so they are relational rows with no cap, never an array on the
// user. A mute is unique through the root uniqueKeys index, so a delivery check
// is one lookup of at most four keys however many mutes the account has.
//
// A mute stops delivery (toast, bell, badge, push). It never stops the
// notification from being saved to history, and it does not touch email.

export const NOTIFICATION_MUTE_KIND = 'notification-mute';
const MAX_PAGE = 100;

// The digest only keeps a long sub type short; the owner stays readable beside it.
const muteKey = (ownerId: string, { surface, type, subType, actorId }: NotificationMuteKey) =>
	thingUniqueKey('notificationMute', `${ownerId}:${createHash('sha256').update(JSON.stringify([surface, type, subType, actorId])).digest('hex')}`);

export const notificationMuteDependencies = {
	// Lazy: notifications.ts and this module import each other.
	things: () => getHomeThingsCollection(),
	prefs: (id: string) => getUserNotificationPrefs(id),
	setPrefs: (id: string, patch: Record<string, any>) => setUserNotificationPrefs(id, patch),
	actors: (ids: string[]) => loadActors(ids),
	now: () => new Date()
};
type Dependencies = typeof notificationMuteDependencies;

type MuteDoc = {
	shareId: string;
	ownerId: string;
	createdAt: Date;
	crystal: NotificationMuteKey & { label: string | null; switchedPush: boolean };
};

type Fail = { ok: false; status: number; error: string };

const ownerFilter = (ownerId: string) => ({ thingtime: NOTIFICATION_MUTE_KIND, ownerId });

// A whole server type also has a push switch in Settings; both must agree.
const switchTypeOf = (key: NotificationMuteKey): string | null => (key.surface === 'notification' && !key.subType && !key.actorId ? key.type : null);

const publicMutes = async (docs: MuteDoc[], deps: Dependencies): Promise<NotificationMute[]> => {
	const actors = await deps.actors(docs.map((doc) => doc.crystal.actorId || ''));
	return docs.map(({ shareId, createdAt, crystal }) => {
		const actor = crystal.actorId ? actors.get(crystal.actorId) : null;
		return {
			id: shareId,
			surface: crystal.surface,
			type: crystal.type,
			subType: crystal.subType,
			actorId: crystal.actorId,
			label: crystal.label,
			actorName: actor?.displayName || actor?.username || null,
			createdAt: new Date(createdAt).toISOString()
		};
	});
};

export const listNotificationMutes = async (
	ownerId: string,
	options: { limit?: unknown; cursor?: unknown } = {},
	deps: Dependencies = notificationMuteDependencies
): Promise<Fail | { ok: true; mutes: NotificationMute[]; nextCursor: string | null }> => {
	const asked = Number(options.limit);
	const limit = Number.isFinite(asked) && asked > 0 ? Math.min(Math.max(Math.floor(asked), 1), MAX_PAGE) : MAX_PAGE;
	const cursor = parseNotificationCursor(options.cursor);
	if (cursor === undefined) return { ok: false, status: 400, error: 'cursor is invalid' };
	const docs = (await (await deps.things())
		.find({ ...ownerFilter(ownerId), ...(cursor ? notificationCursorClauseFor(cursor) : {}) } as any)
		.sort({ createdAt: -1, shareId: 1 })
		.limit(limit + 1)
		.toArray()) as unknown as MuteDoc[];
	const page = docs.slice(0, limit);
	const last = page[page.length - 1];
	return { ok: true, mutes: await publicMutes(page, deps), nextCursor: docs.length > limit && last ? notificationCursorFor(new Date(last.createdAt), last.shareId) : null };
};

/** Turn notifications off. Repeating a request returns the mutes that exist. */
export const addNotificationMutes = async (
	ownerId: string,
	input: unknown,
	deps: Dependencies = notificationMuteDependencies
): Promise<Fail | { ok: true; mutes: NotificationMute[] }> => {
	if (!Array.isArray(input) || !input.length) return { ok: false, status: 400, error: 'Pass mutes: [{ type, subType?, actorId? }]' };
	const parsed = input.map(parseMuteInput);
	const things = await deps.things();
	for (const mute of parsed) {
		if (!mute) return { ok: false, status: 400, error: 'Unknown notification type or malformed mute' };
		if (!mute.actorId) continue;
		if (!isPersonNotification(mute.type)) return { ok: false, status: 400, error: 'actorId only applies to notifications from a person' };
		// Only someone who has notified this account: a mute's answer carries the
		// person's name, so it must not become a lookup for any account id.
		const known = await things.findOne({ thingtime: 'notification', ownerId, 'crystal.actorId': mute.actorId } as any, { projection: { _id: 1 } });
		if (!known) return { ok: false, status: 404, error: 'That person has not sent you a notification' };
	}

	const saved: MuteDoc[] = [];
	for (const mute of parsed as NonNullable<(typeof parsed)[number]>[]) {
		const { label, ...key } = mute;
		const uniqueKey = muteKey(ownerId, key);
		const switchType = switchTypeOf(key);
		const switchedPush = !!switchType && normalizeNotificationPrefs(await deps.prefs(ownerId)).push[switchType] !== false;
		const now = deps.now();
		const doc = {
			shareId: randomUUID(),
			schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
			thingtime: [NOTIFICATION_MUTE_KIND],
			crystal: { ...key, label: label ? redactNotificationText(label).slice(0, 200) : null, switchedPush },
			extended: null,
			ownerId,
			acl: [ACL_OWNER],
			targetId: null,
			tags: [],
			uniqueKeys: [uniqueKey],
			storageClass: 'control' as const,
			createdAt: now,
			updatedAt: now
		};
		try {
			await things.insertOne(doc as any);
			saved.push(doc);
		} catch (error: any) {
			if (error?.code !== 11000) throw error;
			if (switchedPush) await things.updateOne({ ...ownerFilter(ownerId), uniqueKeys: uniqueKey } as any, { $set: { 'crystal.switchedPush': true, updatedAt: now } } as any);
			const existing = (await things.findOne({ ...ownerFilter(ownerId), uniqueKeys: uniqueKey } as any)) as unknown as MuteDoc | null;
			if (existing) saved.push(existing);
		}
		if (switchType && switchedPush) await deps.setPrefs(ownerId, { [switchType]: false });
	}
	return { ok: true, mutes: await publicMutes(saved, deps) };
};

/** Turn notifications back on: the named mutes, or all of them. */
export const removeNotificationMutes = async (
	ownerId: string,
	input: { ids?: unknown; all?: unknown },
	deps: Dependencies = notificationMuteDependencies
): Promise<Fail | { ok: true; removed: number }> => {
	const ids = Array.isArray(input?.ids) ? input.ids.filter((id): id is string => typeof id === 'string' && !!id) : [];
	if (input?.all !== true && !ids.length) return { ok: false, status: 400, error: 'Pass ids to turn back on, or all: true' };
	const filter = { ...ownerFilter(ownerId), ...(input.all === true ? {} : { shareId: { $in: ids } }) };
	const things = await deps.things();
	// Switches first: if this fails, the mutes are still there to try again.
	const switched = (await things.find({ ...filter, 'crystal.switchedPush': true } as any).toArray()) as unknown as MuteDoc[];
	if (switched.length) await deps.setPrefs(ownerId, Object.fromEntries(switched.map((doc) => [doc.crystal.type, true])));
	const { deletedCount } = await things.deleteMany(filter as any);
	return { ok: true, removed: deletedCount || 0 };
};

/** Settings turned these push switches on, so their whole-type mutes go. */
export const removeWholeTypeMutes = async (ownerId: string, types: string[], deps: Dependencies = notificationMuteDependencies): Promise<void> => {
	if (!types.length) return;
	const uniqueKeys = types.map((type) => muteKey(ownerId, { surface: 'notification', type, subType: null, actorId: null }));
	await (await deps.things()).deleteMany({ ...ownerFilter(ownerId), uniqueKeys: { $in: uniqueKeys } } as any);
};

/** Whether the owner turned this exact notification off. One indexed read. */
export const notificationIsMuted = async (ownerId: string, key: NotificationMuteKey, deps: Pick<Dependencies, 'things'> = notificationMuteDependencies): Promise<boolean> =>
	Boolean(
		await (await deps.things()).findOne({ ...ownerFilter(ownerId), uniqueKeys: { $in: muteKeysFor(key).map((candidate) => muteKey(ownerId, candidate)) } } as any, {
			projection: { _id: 1 }
		})
	);

/** The owner's mutes that narrow the bell's query. */
export const bellMutesOf = async (ownerId: string, deps: Pick<Dependencies, 'things'> = notificationMuteDependencies): Promise<NotificationMuteKey[]> =>
	((await (await deps.things())
		.find({ ...ownerFilter(ownerId), 'crystal.surface': 'notification' } as any)
		.project({ crystal: 1 })
		.toArray()) as any[]).map((doc) => doc.crystal);

/** `$nor` clauses that leave muted notifications out of the bell and badge. */
export const bellMuteClauses = (mutes: readonly NotificationMuteKey[]): Record<string, any>[] => {
	const whole = new Set<string>();
	const people = new Map<string, Set<string>>();
	const subTypes = new Map<string, Set<string>>();
	const clauses: Record<string, any>[] = [];
	const add = (map: Map<string, Set<string>>, type: string, value: string) => map.set(type, (map.get(type) || new Set()).add(value));
	const subTypeClause = (type: string, values: string[]) =>
		NOTIFICATION_THREAD_TYPES.includes(type)
			? { $or: [{ 'crystal.postId': { $in: values } }, { 'crystal.postId': null, targetId: { $in: values } }] }
			: { 'crystal.subType': { $in: values } };
	for (const { type, subType, actorId } of mutes) {
		if (subType && actorId) clauses.push({ 'crystal.type': type, 'crystal.actorId': actorId, ...subTypeClause(type, [subType]) });
		else if (subType) add(subTypes, type, subType);
		else if (actorId) add(people, type, actorId);
		else whole.add(type);
	}
	if (whole.size) clauses.push({ 'crystal.type': { $in: [...whole] } });
	for (const [type, ids] of people) clauses.push({ 'crystal.type': type, 'crystal.actorId': { $in: [...ids] } });
	for (const [type, values] of subTypes) clauses.push({ 'crystal.type': type, ...subTypeClause(type, [...values]) });
	return clauses;
};
