// Which badges a person has, loaded in batches and cached. Pure: the request,
// the storage, the timer and the clock are passed in (userBadgesStore.ts), so
// userBadgesCore.test.ts can drive them.

import { parseOwnedUrlName, parseThingAddress } from '~/api/utils/things/urlNameRules';

/** A badge Thing as GET /api/v1/users/badges returns it, ready to draw. */
export type UserBadgeDefinition = {
	id: string;
	name: string | null;
	description: string | null;
	thing: Record<string, unknown>;
	component: Record<string, unknown>;
};
type UserBadgeRow = { id: string; badgeId: string; hidden?: boolean };
export type UserBadgesResponse = { ok: boolean; users: Record<string, UserBadgeRow[]>; badges: Record<string, UserBadgeDefinition> };
/** One page of the badges an admin can assign. */
export type UserBadgeCandidatesResponse = { ok: boolean; badges: UserBadgeDefinition[]; nextCursor: string | null };

/** One badge of one person: the assignment, and the badge it names. */
export type UserBadge = { assignmentId: string; hidden: boolean; badge: UserBadgeDefinition };

// Each badge is stored once, however many people hold it.
export type PersistedUserBadges = { users: Record<string, { at: number; rows: UserBadgeRow[] }>; badges: Record<string, UserBadgeDefinition> };

// People per request: a batch size that keeps the address short, not a limit.
export const USER_BADGES_BATCH = 50;
export const USER_BADGES_FRESH_MS = 5 * 60_000;
// Most recently checked people kept in the browser's storage.
const PERSISTED_USERS = 500;

const NONE: readonly UserBadge[] = Object.freeze([]);

const join = (rows: unknown, badges: Record<string, UserBadgeDefinition> | undefined): readonly UserBadge[] => {
	const joined = (Array.isArray(rows) ? (rows as UserBadgeRow[]) : []).flatMap((row) => {
		const badge = badges?.[row?.badgeId];
		return badge ? [{ assignmentId: row.id, hidden: row.hidden === true, badge }] : [];
	});
	return joined.length ? joined : NONE;
};

/** Whose badges sit beside this name. A synced post's author is not a Thingtime user, and a temporary user has no profile, so neither has any. */
export const badgeUserId = (person: { id: string; external?: boolean; temporary?: boolean } | null | undefined): string | null =>
	person && !person.external && !person.temporary ? person.id : null;

export type UserBadgesStore = ReturnType<typeof createUserBadgesStore>;

export const createUserBadgesStore = (options: {
	load: (userIds: string[]) => Promise<UserBadgesResponse>;
	persistence?: { read: () => PersistedUserBadges | null; write: (value: PersistedUserBadges) => void };
	// Runs the flush after the current frame's requests have been collected.
	schedule?: (flush: () => void) => void;
	now?: () => number;
}) => {
	const now = options.now ?? Date.now;
	const schedule = options.schedule ?? ((flush: () => void) => void setTimeout(flush, 16));
	const entries = new Map<string, { at: number; badges: readonly UserBadge[] }>();
	const failedAt = new Map<string, number>();
	const queued = new Set<string>();
	// The batch each person is waiting on; an answer from any other is stale.
	const inflight = new Map<string, symbol>();
	const listeners = new Set<() => void>();

	const saved = options.persistence?.read();
	for (const [userId, entry] of Object.entries(saved?.users ?? {})) entries.set(userId, { at: Number(entry?.at) || 0, badges: join(entry?.rows, saved?.badges) });

	const notify = () => listeners.forEach((listener) => listener());

	const persist = () => {
		if (!options.persistence) return;
		const value: PersistedUserBadges = { users: {}, badges: {} };
		// Only people with badges are written to disk: a list of everyone looked up would record whose names this viewer saw (a post's viewers).
		for (const [userId, entry] of [...entries].filter(([, entry]) => entry.badges.length).sort((a, b) => b[1].at - a[1].at).slice(0, PERSISTED_USERS)) {
			value.users[userId] = { at: entry.at, rows: entry.badges.map(({ assignmentId, hidden, badge }) => ({ id: assignmentId, badgeId: badge.id, ...(hidden ? { hidden } : {}) })) };
			for (const { badge } of entry.badges) value.badges[badge.id] = badge;
		}
		options.persistence.write(value);
	};

	const loadBatch = async (userIds: string[]) => {
		const batch = Symbol('user-badges');
		for (const userId of userIds) inflight.set(userId, batch);
		const mine = (userId: string) => inflight.get(userId) === batch;
		try {
			const response = await options.load(userIds);
			if (!response?.ok || !response.users) throw new Error('Badges could not be loaded.');
			for (const userId of userIds.filter(mine)) {
				const previous = entries.get(userId)?.badges;
				const next = join(response.users[userId], response.badges);
				// Keep the same list when nothing changed, so no name redraws.
				entries.set(userId, { at: now(), badges: previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next });
				failedAt.delete(userId);
				inflight.delete(userId);
			}
			persist();
		} catch {
			// The last known badges stay; the next try waits out the fresh period.
			for (const userId of userIds.filter(mine)) {
				failedAt.set(userId, now());
				inflight.delete(userId);
			}
		}
		notify();
	};

	const flush = () => {
		const userIds = [...queued];
		queued.clear();
		for (let index = 0; index < userIds.length; index += USER_BADGES_BATCH) void loadBatch(userIds.slice(index, index + USER_BADGES_BATCH));
	};

	const enqueue = (userId: string) => {
		if (!queued.size) schedule(flush);
		queued.add(userId);
	};

	const recent = (at: number | undefined) => at !== undefined && now() - at < USER_BADGES_FRESH_MS;

	return {
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		/** The last known badges, or undefined before the first answer. */
		get: (userId: string) => entries.get(userId)?.badges,
		/** The last load failed and none has succeeded since. */
		failed: (userId: string) => failedAt.has(userId),
		/** Load a person's badges unless they are fresh, on their way, or just failed. */
		request: (userId: string) => {
			if (queued.has(userId) || inflight.has(userId) || recent(entries.get(userId)?.at) || recent(failedAt.get(userId))) return;
			enqueue(userId);
		},
		/** Load again now, ignoring an answer already on its way. People never asked about stay unloaded. */
		invalidate: (userId: string) => {
			const entry = entries.get(userId);
			if (!entry && !inflight.has(userId) && !failedAt.has(userId)) return;
			if (entry) entries.set(userId, { ...entry, at: 0 });
			failedAt.delete(userId);
			inflight.delete(userId);
			enqueue(userId);
			notify();
		},
		/** Show or hide one badge here at once; an older read on its way cannot undo it. */
		setHidden: (userId: string, assignmentId: string, hidden: boolean) => {
			const entry = entries.get(userId);
			if (!entry) return;
			inflight.delete(userId);
			entries.set(userId, { ...entry, badges: entry.badges.map((item) => (item.assignmentId === assignmentId ? { ...item, hidden } : item)) });
			notify();
		}
	};
};

const THING_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const THING_PATH = /\/(?:thing|post|media|p|t)\/[^?#]*/;

/** The Thing ID, or `<username>/<name>`, in what someone pasted: the ID itself, or a link to the Thing's page. */
export const thingIdFromInput = (input: string): string | null => {
	const text = input.trim();
	const path = THING_PATH.exec(text)?.[0];
	const id = path ? parseThingAddress(path)?.reference : text;
	return id && (THING_ID.test(id) || (path && parseOwnedUrlName(id))) ? id : null;
};
