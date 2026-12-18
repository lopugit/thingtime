import { createHash, randomUUID } from 'node:crypto';
import { getHomeThingsCollection } from '../mongodb/collections';
import { createThing, getThing } from '../things/things';
import { emitSystemNotificationOnce } from '../notifications/notifications';
import { getUserNotificationPrefs } from '../auth/users';
import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS, normalizeNotificationPrefs } from '~/schemas/registry';
import { LOPU_REMINDER_KIND, nextReminderTime, parseReminderInput } from './remindersCore';
import { accountTierAllowances } from '../subscriptions/tierAllowances';
import { checkTierAllowances, TIER_ALLOWANCE_CODE, type TierAllowances } from '../subscriptions/tierCatalog';
import { announceDueWork } from '../automation/dueWorkSignals';
import { earliest, later } from '../automation/dueWorkCore';

const receipt = (doc: any) => ({ id: doc.shareId, thingId: doc.targetId, ...doc.crystal, nextRunAt: doc.nextRunAt?.toISOString() ?? null });
export const listLopuReminders = async (ownerId: string) => {
	const rows = await (await getHomeThingsCollection()).find({ ownerId, thingtime: LOPU_REMINDER_KIND }).sort({ createdAt: -1 }).limit(100).toArray();
	return rows.map(receipt);
};
export const getLopuScheduledTask = async (ownerId: string, thingId: string) => {
	const things = await getHomeThingsCollection();
	const task = await getThing({ id: ownerId }, thingId);
	if (task.ok === false || task.thing.author?.id !== ownerId) return { ok: false as const, status: 404, error: 'Scheduled task not found.' };
	const row = await things.findOne({ ownerId, targetId: thingId, thingtime: LOPU_REMINDER_KIND });
	if (!row) return { ok: false as const, status: 404, error: 'Scheduled task not found.' };
	const runDocs = await things.find({ ownerId, thingtime: 'scheduled-task-run', targetId: thingId, acl: [ACL_OWNER] }, { projection: { shareId: 1, crystal: 1, createdAt: 1 } }).sort({ createdAt: -1 }).limit(30).toArray();
	const linked = await mapBounded(row.crystal.relatedThingIds ?? [], async (id: string) => {
		const result = await getThing({ id: ownerId }, id);
		return result.ok ? { id: result.thing.id, title: String(result.thing.crystal.title || result.thing.crystal.name || id) } : null;
	});
	return { ok: true as const, reminder: receipt(row), relatedThings: linked.filter(Boolean), runs: runDocs.map(run => ({ id: run.shareId, title: run.crystal.title, status: run.crystal.status, chatId: run.crystal.chatId, scheduledAt: run.crystal.scheduledAt })) };
};
// Linked-Thing reads stay bounded in flight however many are linked.
const RELATED_READ_CONCURRENCY = 8;
const mapBounded = async <T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> => {
	const results: R[] = [];
	for (let offset = 0; offset < items.length; offset += RELATED_READ_CONCURRENCY) results.push(...await Promise.all(items.slice(offset, offset + RELATED_READ_CONCURRENCY).map(run)));
	return results;
};

export const createLopuReminder = async (ownerId: string, raw: unknown, options: { tierAllowances?: TierAllowances | null } = {}) => {
	const input = parseReminderInput(raw);
	// The account's tier allowance (Unlimited by default), before any write.
	const overAllowance = checkTierAllowances(await accountTierAllowances({ id: ownerId, tierAllowances: options.tierAllowances }), { reminderRelatedThings: input.relatedThingIds?.length ?? 0 });
	if (overAllowance) return { ok: false as const, status: 403, error: overAllowance.error, code: TIER_ALLOWANCE_CODE };
	if (input.chatId) {
		const { getLopuChat } = await import('../messenger/lopuChats');
		const chat = await getLopuChat(ownerId, input.chatId);
		if (chat.ok === false) return chat;
	}
	if ((await mapBounded(input.relatedThingIds ?? [], async relatedId => (await getThing({ id: ownerId }, relatedId)).ok)).includes(false))
		return { ok: false as const, status: 404, error: 'A linked Thing is unavailable.' };
	const things = await getHomeThingsCollection();
	const id = `lopu-recording-schedule-${randomUUID()}`;
	const now = new Date();
	const control: any = { shareId: id, ownerId, thingtime: [LOPU_REMINDER_KIND], schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
		storageClass: 'control', acl: [ACL_OWNER], tags: [], crystal: { ...input, enabled: true }, nextRunAt: new Date(input.at), createdAt: now, updatedAt: now };
	const result = await createThing(ownerId, { thingtime: ['data'], crystal: { type: 'scheduled-task', title: input.title, description: input.description, scheduleId: id, schedule: input }, tags: ['scheduled-task'], acl: [ACL_OWNER] }, { id: ownerId }, null, {
		afterInsert: async (doc, session) => { control.targetId = doc.shareId; await things.insertOne(control, { session }); }
	});
	if (result.ok === false) return result;
	// Event trigger: a reminder due now is delivered after this response; a later
	// one sets the scheduler's exact wake-up instead of waiting for a poll.
	announceDueWork('lopu-reminders', control.nextRunAt);
	return { ok: true as const, reminder: receipt(control) };
};
export const setLopuReminderEnabled = async (ownerId: string, id: string, enabled: boolean) => {
	const doc = await (await getHomeThingsCollection()).findOneAndUpdate({ ownerId, shareId: id, thingtime: LOPU_REMINDER_KIND, ...(enabled ? { nextRunAt: { $type: 'date' }, 'crystal.runStatus': { $ne: 'needs-attention' } } : {}) },
		{ $set: { 'crystal.enabled': enabled, updatedAt: new Date() }, $unset: { lease: '', leaseUntil: '' } }, { returnDocument: 'after' });
	if (doc && enabled && doc.nextRunAt instanceof Date) announceDueWork('lopu-reminders', doc.nextRunAt);
	return doc ? { ok: true as const, reminder: receipt(doc) } : { ok: false as const, status: 404, error: 'Reminder not found, or already completed. Create a new reminder to schedule it again.' };
};

/**
 * When the next reminder needs a worker: its occurrence time, or later if a
 * worker holds it or it is cooling down after a failed attempt (`leaseUntil`).
 */
export const nextLopuReminderDueAt = async (): Promise<Date | null> => {
	const rows = await (await getHomeThingsCollection())
		.find({ thingtime: LOPU_REMINDER_KIND, 'crystal.enabled': true, nextRunAt: { $type: 'date' } }, { projection: { _id: 0, nextRunAt: 1, leaseUntil: 1 }, maxTimeMS: 5_000 })
		.sort({ nextRunAt: 1 })
		.limit(50)
		.toArray();
	return earliest(rows.map((row) => later(row.nextRunAt, row.leaseUntil)));
};

export const runLopuReminders = async () => {
	const things = await getHomeThingsCollection();
	let sent = 0, failed = 0;
	const deadline = Date.now() + 20_000;
	for (let n = 0; n < 100 && Date.now() < deadline; n++) {
		const now = new Date(), lease = randomUUID();
		const row = await things.findOneAndUpdate({ thingtime: LOPU_REMINDER_KIND, 'crystal.enabled': true, nextRunAt: { $type: 'date', $lte: now },
			$or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] },
			{ $set: { lease, leaseUntil: new Date(now.getTime() + 300_000) } }, { sort: { nextRunAt: 1 }, returnDocument: 'after' });
		if (!row) break;
		try {
			const source = await things.findOne({ shareId: row.targetId, ownerId: row.ownerId, thingtime: 'data', acl: [ACL_OWNER], appId: { $exists: false } });
			if (!source || source.crystal?.completed === true) { await things.updateOne({ _id: row._id, lease }, { $set: { 'crystal.enabled': false } }); continue; }
			const next = nextReminderTime(row.nextRunAt, row.crystal.everyMinutes, now, row.crystal);
			const advance = { nextRunAt: next, 'crystal.enabled': next !== null, 'crystal.lastRunAt': now.toISOString(), updatedAt: now };
			if (row.crystal.mode === 'message' || row.crystal.mode === 'assistant') {
				const { deliverScheduledLopuMessage } = await import('./scheduledMessages');
				const delivered = await deliverScheduledLopuMessage(row, source, lease);
				if (delivered) { await things.updateOne({ _id: row._id, lease, 'crystal.enabled': true }, { $set: advance }); sent++; }
				else failed++;
				continue;
			}
			const prefs = normalizeNotificationPrefs(await getUserNotificationPrefs(row.ownerId));
			if (!prefs.masters.push || prefs.push['lopu-reminder'] === false) {
				await things.updateOne({ _id: row._id, lease }, { $set: advance }); continue;
			}
			const notificationId = `lopu-recording-notification-${createHash('sha256').update(`${row.shareId}:${row.nextRunAt.toISOString()}`).digest('hex')}`;
			const emitted = await emitSystemNotificationOnce({ recipientId: row.ownerId, type: 'lopu-reminder', title: row.crystal.title,
				preview: row.crystal.description, href: `/thing/${encodeURIComponent(row.targetId)}`, targetId: row.targetId, delivery: row.crystal.delivery }, notificationId, async (session) => {
				const sourceWrite = await things.updateOne({ _id: source._id, ownerId: row.ownerId, acl: [ACL_OWNER], updatedAt: source.updatedAt, 'crystal.completed': { $ne: true } }, { $inc: { recordingWriteFence: 1 } }, { session });
				if (!sourceWrite.matchedCount) return false;
				const updated = await things.updateOne({ _id: row._id, lease, 'crystal.enabled': true, nextRunAt: row.nextRunAt }, { $set: advance }, { session });
				return updated.matchedCount > 0;
			});
			if (emitted) sent++;
		} catch { failed++; }
		finally { await things.updateOne({ _id: row._id, lease }, { $unset: { lease: '' }, $set: { leaseUntil: new Date(Date.now() + 60_000) } }); }
	}
	return { sent, failed };
};
