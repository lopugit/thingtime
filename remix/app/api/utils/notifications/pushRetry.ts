import { createHash, randomUUID } from 'node:crypto';
import { getUserNotificationPrefs } from '../auth/users';
import { announceDueWork } from '../automation/dueWorkSignals';
import { earliest, later } from '../automation/dueWorkCore';
import { getHomeThingsCollection, getThingsCollection } from '../mongodb/collections';
import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS, normalizeNotificationPrefs } from '~/schemas/registry';
import type { PushDeliveryReport } from './pushDeliveryCore';
import type { PushEnvelope } from './apns';
import { notificationIsMuted } from './mutes';
import { notificationIdentity } from '~/schemas/notificationMutes';

/**
 * Durable push delivery outbox. A notification's first push runs inline (after
 * the history row is saved). Registrations that Apple asks to retry, or whose
 * answer was lost in transit, become one protected control Thing per
 * notification: `notification-delivery`, linked to the notification by
 * `parentId`, due at `nextRunAt`. The due-work engine's
 * `notification-deliveries` kind retries it with backoff and deletes it when
 * every registration is delivered, refused for good, or out of attempts. Only
 * pending retries exist as rows, so the due scan reads a handful of documents
 * through the general (thingtime, ownerId, …) index.
 */
export const NOTIFICATION_DELIVERY_KIND = 'notification-delivery';
/** Waits before retries 1..4; after the last, the delivery is given up. */
export const PUSH_RETRY_DELAYS_MS: readonly number[] = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
const LEASE_MS = 60_000;

export const pushRetryKey = (notificationId: string) =>
	thingUniqueKey('notificationDelivery', createHash('sha256').update(`push:${notificationId}`).digest('hex'));

/** What to do after attempt `attempts` (1-based) left `remaining` registrations to retry. */
type RetryStep = { done: true; abandoned: boolean; nextRunAt?: undefined } | { done: false; abandoned?: undefined; nextRunAt: Date };
export const nextPushRetry = (attempts: number, remaining: number, now: number): RetryStep => {
	if (remaining === 0) return { done: true, abandoned: false };
	const delay = PUSH_RETRY_DELAYS_MS[attempts - 1];
	if (delay === undefined) return { done: true, abandoned: true };
	return { done: false, nextRunAt: new Date(now + delay) };
};

type RetryRow = { shareId: string; ownerId: string; crystal: { attempts: number; deviceIds: string[]; envelope: PushEnvelope } };

export type PushRetryDependencies = {
	send: (envelope: PushEnvelope) => Promise<{ report: PushDeliveryReport; retryDeviceIds: string[] }>;
	/** The recipient still has this push on, and the notification still exists unread. */
	stillWanted: (row: RetryRow) => Promise<boolean>;
	claim: (now: Date) => Promise<RetryRow | null>;
	reschedule: (row: RetryRow, deviceIds: string[], nextRunAt: Date) => Promise<void>;
	finish: (row: RetryRow) => Promise<void>;
	now?: () => number;
};

const defaultDependencies = (): PushRetryDependencies => ({
	send: async (envelope) => (await import('./apns')).sendDetailedNotificationPush(envelope),
	stillWanted: async (row) => {
		const prefs = normalizeNotificationPrefs(await getUserNotificationPrefs(row.ownerId));
		if (!prefs.masters.push || (prefs.push as Record<string, boolean>)[String(row.crystal.envelope.type)] === false) return false;
		// Notifications are read where notifications.ts writes them.
		const unread: any = await (await getThingsCollection()).findOne(
			{ shareId: row.crystal.envelope.notificationId, thingtime: 'notification', ownerId: row.ownerId, readAt: null } as any,
			{ projection: { targetId: 1, crystal: 1 } }
		);
		return Boolean(unread) && !(await notificationIsMuted(row.ownerId, notificationIdentity({ ...unread.crystal, targetId: unread.targetId })));
	},
	claim: async (now) => {
		const lease = randomUUID();
		const row = await (await getHomeThingsCollection()).findOneAndUpdate(
			{ thingtime: NOTIFICATION_DELIVERY_KIND, nextRunAt: { $lte: now }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] } as any,
			{ $set: { lease, leaseUntil: new Date(now.getTime() + LEASE_MS), updatedAt: now } },
			{ sort: { nextRunAt: 1 }, returnDocument: 'after', projection: { _id: 0, shareId: 1, ownerId: 1, crystal: 1 } }
		);
		return (row as unknown as RetryRow | null) ?? null;
	},
	reschedule: async (row, deviceIds, nextRunAt) => {
		await (await getHomeThingsCollection()).updateOne(
			{ shareId: row.shareId, thingtime: NOTIFICATION_DELIVERY_KIND } as any,
			{ $set: { 'crystal.deviceIds': deviceIds, nextRunAt, updatedAt: new Date() }, $inc: { 'crystal.attempts': 1 }, $unset: { lease: '', leaseUntil: '' } }
		);
		announceDueWork('notification-deliveries', nextRunAt);
	},
	finish: async (row) => {
		await (await getHomeThingsCollection()).deleteOne({ shareId: row.shareId, thingtime: NOTIFICATION_DELIVERY_KIND } as any);
	}
});

/** Record the first failed attempt. A notification has at most one outbox row. */
export const schedulePushRetry = async (envelope: PushEnvelope, deviceIds: readonly string[], now = new Date()) => {
	const step = nextPushRetry(1, deviceIds.length, now.getTime());
	if (!step.nextRunAt) return;
	const { deviceIds: _only, ...stored } = envelope;
	try {
		await (await getHomeThingsCollection()).insertOne({
			shareId: `notification-delivery-${randomUUID()}`,
			ownerId: envelope.recipientId,
			parentId: envelope.notificationId,
			thingtime: [NOTIFICATION_DELIVERY_KIND],
			schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
			storageClass: 'control',
			acl: [ACL_OWNER],
			tags: [],
			uniqueKeys: [pushRetryKey(envelope.notificationId)],
			crystal: { channel: 'push', attempts: 1, deviceIds: [...deviceIds], envelope: stored },
			nextRunAt: step.nextRunAt,
			createdAt: now,
			updatedAt: now
		} as any);
	} catch (error) {
		// A retry row already exists for this notification: its drain owns it.
		if ((error as { code?: number } | null)?.code === 11000) return;
		throw error;
	}
	announceDueWork('notification-deliveries', step.nextRunAt);
};

/** Earliest pending retry, or a held lease's expiry. */
export const nextPushRetryDueAt = async (): Promise<Date | null> => {
	const rows = await (await getHomeThingsCollection())
		.find({ thingtime: NOTIFICATION_DELIVERY_KIND } as any, { projection: { _id: 0, nextRunAt: 1, leaseUntil: 1 }, maxTimeMS: 5_000 })
		.sort({ nextRunAt: 1 })
		.limit(50)
		.toArray();
	return earliest(rows.map((row: any) => (row.nextRunAt instanceof Date ? later(row.nextRunAt, row.leaseUntil) : null)));
};

/** Retry due deliveries until the run's deadline. Counts only. */
export const drainPushRetries = async (input: { deadlineAt: number }, overrides: Partial<PushRetryDependencies> = {}) => {
	const dependencies: PushRetryDependencies = { ...defaultDependencies(), ...overrides };
	const now = dependencies.now ?? (() => Date.now());
	const counts = { delivered: 0, retrying: 0, abandoned: 0, muted: 0, failed: 0 };
	for (let n = 0; n < 200 && now() < input.deadlineAt; n++) {
		const row = await dependencies.claim(new Date(now()));
		if (!row) break;
		try {
			const envelope = row.crystal.envelope;
			const deviceIds = Array.isArray(row.crystal.deviceIds) ? row.crystal.deviceIds.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
			// A retry only ever goes to the registrations it names; a malformed row
			// must never widen into a send to every device.
			if (!deviceIds.length || !envelope || typeof envelope !== 'object') {
				await dependencies.finish(row);
				counts.abandoned++;
				continue;
			}
			// The recipient may have muted this push, or read or cleared the
			// notification on another device, since the first attempt.
			if (!(await dependencies.stillWanted(row))) {
				await dependencies.finish(row);
				counts.muted++;
				continue;
			}
			const { report, retryDeviceIds } = await dependencies.send({ ...envelope, recipientId: row.ownerId, deviceIds });
			const step = nextPushRetry(row.crystal.attempts + 1, retryDeviceIds.length, now());
			if (!step.nextRunAt) {
				await dependencies.finish(row);
				if (step.abandoned) counts.abandoned++;
				else if (report.accepted > 0) counts.delivered++;
			} else {
				await dependencies.reschedule(row, retryDeviceIds, step.nextRunAt);
				counts.retrying++;
			}
		} catch {
			// The lease expires and the next run retries this row.
			counts.failed++;
		}
	}
	return counts;
};
