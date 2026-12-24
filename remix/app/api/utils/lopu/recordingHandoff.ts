import { getHomeThingsCollection } from '../mongodb/collections';
import { findUserById, toPublicUserWithStorage } from '../auth/users';
import { createLopuChat } from '../messenger/lopuChats';
import { LOPU_BUSY_CODE, LOPU_NO_CREDITS_CODE, LOPU_TURN_LIMIT_CODE, LOPU_UNVERIFIED_CODE } from './accessCore';
import { MODEL_INPUT_FULL, RECORDING_JOB_KIND, SEND_AGAIN_REASONS, TRANSCRIPT_CHANGED, type HandoffReason } from './recordingsCore';
import { readTranscriptParts, seenTranscript } from './transcriptCheck';
import { getRecordingSettings, queueRecordingPost, recordingJobState, recordingSource } from './recordingsStore';
import { announceDueWork } from '../automation/dueWorkSignals';

/** The refusals that the reply route gives before it saves anything. */
const REFUSED_BEFORE_A_TURN: Record<string, (typeof SEND_AGAIN_REASONS)[number]> = {
	[LOPU_TURN_LIMIT_CODE]: 'turn-limit',
	[LOPU_BUSY_CODE]: 'turn-limit',
	[LOPU_NO_CREDITS_CODE]: 'no-credits',
	[LOPU_UNVERIFIED_CODE]: 'not-verified'
};
const codeOf = (body: string): string => { try { return String(JSON.parse(body).code); } catch { return ''; } };

export async function requestRecordingHandoff(ownerId: string, postId: string) {
	if (!(await getRecordingSettings(ownerId)).enabled) return { ok: false as const, status: 409, error: 'Enable recording AI in Thingtime’s recording settings first, then Send to Lopu.' };
	if (!(await queueRecordingPost(ownerId, postId))) return { ok: false as const, status: 404, error: 'Choose your own private recording with ready audio.' };
	const things = await getHomeThingsCollection(), jobs = { ownerId, targetId: postId, thingtime: RECORDING_JOB_KIND };
	const queue = { $set: { 'crystal.handoffStatus': 'queued', updatedAt: new Date() }, $unset: { 'crystal.handoffReason': '' } };
	await things.updateMany({ ...jobs, $or: [{ 'crystal.handoffStatus': { $exists: false } }, { 'crystal.handoffStatus': 'needs-attention', 'crystal.handoffReason': { $in: [...SEND_AGAIN_REASONS] } }] }, queue);
	const stopped = await things.find({ ...jobs, 'crystal.handoffStatus': 'needs-attention', 'crystal.handoffReason': TRANSCRIPT_CHANGED }).toArray();
	for (const job of stopped) {
		if (!seenTranscript(await readTranscriptParts(job))) return { ok: false as const, status: 409, error: 'This transcript changed outside your session. Open Recording activity, check the text and choose Use this text.' };
		await things.updateOne({ _id: job._id, 'crystal.handoffStatus': 'needs-attention' }, queue);
	}
	// Event trigger: transcribe now; the handoff follows once the job is done.
	announceDueWork('recording-jobs', new Date());
	return { ok: true as const, message: 'Queued for Lopu. Once the transcript is ready, Lopu will act on it in a private conversation. Check Lopu for results or confirmation requests.' };
}

// An at-most-once dispatch marker precedes tool execution. After an ambiguous
// interruption, never silently rerun actions: the saved conversation is the
// recovery surface. This is separate from automatic notes/todos opt-in.
/** A finished recording waiting for its Lopu handoff is due now. */
export const nextRecordingHandoffDueAt = async (): Promise<Date | null> => {
	const waiting = await (await getHomeThingsCollection()).findOne(
		{ thingtime: RECORDING_JOB_KIND, 'crystal.status': 'done', 'crystal.handoffStatus': 'queued' },
		{ projection: { _id: 1 }, maxTimeMS: 5_000 }
	);
	return waiting ? new Date() : null;
};

export async function runRecordingHandoffs() {
	const things = await getHomeThingsCollection();
	const jobs = await things.find({ thingtime: RECORDING_JOB_KIND, 'crystal.status': 'done', 'crystal.handoffStatus': 'queued' }).sort({ updatedAt: 1 }).limit(10).toArray();
	let sent = 0;
	for (const job of jobs) {
		if (sent >= 1) break;
		if (!(await getRecordingSettings(job.ownerId)).enabled || !(await recordingSource(job))) {
			await things.updateOne({ _id: job._id, 'crystal.handoffStatus': 'queued' }, { $set: { 'crystal.handoffStatus': 'cancelled', updatedAt: new Date() } });
			continue;
		}
		const userDoc = await findUserById(job.ownerId);
		if (!userDoc) { await things.updateOne({ _id: job._id }, { $set: { 'crystal.handoffStatus': 'cancelled' } }); continue; }
		const user = await toPublicUserWithStorage(userDoc);
		const attention = (reason?: HandoffReason) => things.updateOne({ _id: job._id }, { $set: { 'crystal.handoffStatus': 'needs-attention', ...(reason ? { 'crystal.handoffReason': reason } : {}), updatedAt: new Date() } });
		// The text that is compared here is the text that the turn reads.
		const transcript = seenTranscript(await readTranscriptParts(job));
		if (!transcript) { await attention(TRANSCRIPT_CHANGED); continue; }
		const claimed = await things.updateOne({ _id: job._id, 'crystal.handoffStatus': 'queued' }, { $set: { 'crystal.handoffStatus': 'started', updatedAt: new Date() } });
		if (!claimed.matchedCount) continue;
		try {
			const chat = await createLopuChat(job.ownerId, { title: `Recording: ${String(job.crystal.filename).slice(0, 90)}` }, { creationKey: `recording:${job.shareId}` }, null, null);
			if (chat.ok === false) { await attention('chat-limit'); continue; }
			const chatId = chat.chat.id;
			await things.updateOne({ _id: job._id }, { $set: { 'crystal.handoffChatId': chatId } });
			if (!(await getRecordingSettings(job.ownerId)).enabled || !(await recordingSource(job))) throw new Error('Recording consent changed');
			const existing = recordingJobState(job).resultIds || [];
			const text = `I selected Send to Lopu for my private recording ${job.targetId}. Please act on my instructions in its transcript using your available tools. Ask me about ambiguities and retain confirmation requirements. Never say an action succeeded without a tool receipt. Existing generated Things: ${existing.join(', ') || 'none'} — inspect and reuse these instead of duplicating notes/todos.`;
			const { replyAsUser } = await import('~/routes/api/v1/lopu/chats/reply/_reply');
			const requestId = `recording-${job.shareId}`;
			const response = await replyAsUser(new Request('https://thingtime.internal/api/v1/lopu/chats/reply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatId, text, requestId }) }), user, { actor: null, recording: { jobId: job.shareId, transcript } });
			// Drain the standard stream so persistence, billing, tool checks and
			// confirmation cards finish through the same path as typed chat.
			const output = await response.text();
			if (!response.ok) {
				// Send again only after a refusal that is known to come before a turn, and with no message of it saved.
				const reason = REFUSED_BEFORE_A_TURN[codeOf(output)], saved = reason && (await things.findOne({ thingtime: 'chat-message', targetId: chatId, 'crystal.lopu.requestId': requestId }, { projection: { _id: 1 } }));
				await attention(saved ? undefined : reason);
				continue;
			}
			if (output.includes('"type":"error"')) { await attention(output.includes('"code":"model-input-full"') ? MODEL_INPUT_FULL : undefined); continue; }
			await things.updateOne({ _id: job._id }, { $set: { 'crystal.handoffStatus': 'sent', updatedAt: new Date() } });
			sent++;
		} catch {
			await attention();
		}
	}
	return { sent };
}
