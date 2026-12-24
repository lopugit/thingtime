import { savedTextHash, type UsedPart } from '~/utils/ownerEdit';
import { getHomeThingsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { announceDueWork } from '../automation/dueWorkSignals';
import { TRANSCRIPT_HEADING } from './recordingTranscriptProjection';
import { RECORDING_JOB_KIND, TRANSCRIPT_CHANGED } from './recordingsCore';
import { recordingJobState } from './recordingsStore';

// A recording's job keeps, per transcript comment, the hash of the text that its
// owner saw last: `transcriptHashes`, a root field that only this file and the
// worker write. Send to Lopu uses a transcript only while every part has that text.

/** The hash of a part that the owner agreed to leave out. */
export const PART_GONE = 'gone';
/** A part that came back without its owner. No text has this hash. */
const NOT_SEEN = 'not-seen';
/** As many parts as the recordings page shows at once. */
export const TRANSCRIPT_PAGE_PARTS = 64;

type Row = { shareId: string; ownerId: string; targetId?: string | null; thingtime?: string[]; crystal?: Record<string, any> };
const textOf = (row: Row | null | undefined): string => (typeof row?.crystal?.text === 'string' ? row.crystal.text : '');
const isComment = (row: Row | null | undefined) => !!row?.thingtime?.includes('comment');
const headed = (row: Row | null | undefined) => isComment(row) && TRANSCRIPT_HEADING.test(textOf(row));
const hashField = (id: string) => `transcriptHashes.${id}`;

/** Runs in the transaction of a change. The owner's own edit of the text gives
 * the part a new hash; every other change keeps the hash of the text before it.
 * A change of any other comment reads nothing: a part is known by its heading. */
export const keepTranscriptHash = async (things: any, before: Row | null, after: Row | null, ownerSaved: string | undefined, session: any): Promise<void> => {
	if (isCustomMongoEndpointActive()) return;
	const row = before ?? after!;
	if (!row.targetId || !(isComment(before) || isComment(after))) return;
	if (before && after && textOf(before) === textOf(after) && before.targetId === after.targetId && isComment(before) === isComment(after)) return;
	const seen = !!ownerSaved && !!before && !!after && textOf(before) !== textOf(after) && ownerSaved === (await savedTextHash(textOf(after)));
	if (!seen && !headed(before) && !headed(after)) return;
	const jobs = await things.find({ ownerId: row.ownerId, targetId: row.targetId, thingtime: RECORDING_JOB_KIND }, { session }).toArray();
	const job = jobs.find((item: any) => recordingJobState(item).commentIds.includes(row.shareId));
	if (!job) return;
	const hash = seen ? ownerSaved : job.transcriptHashes?.[row.shareId] ? null : before ? await savedTextHash(textOf(before)) : NOT_SEEN;
	if (hash) await things.updateOne({ _id: job._id }, { $set: { [hashField(row.shareId)]: hash } }, { session });
};

export type TranscriptPart = { part: number; id: string; text: string | null; hash: string; seen: boolean };

/** Every part as it is now. `text` is the text that `hash` belongs to. */
export const readTranscriptParts = async (job: any, session?: any): Promise<TranscriptPart[]> => {
	const { commentIds, commentIndex } = recordingJobState(job), ids = commentIds.slice(0, commentIndex);
	const rows: Row[] = ids.length ? await (await getHomeThingsCollection())
		.find({ shareId: { $in: ids }, ownerId: job.ownerId, targetId: job.targetId, thingtime: 'comment', deletedAt: null } as any, { session, projection: { shareId: 1, thingtime: 1, crystal: 1 } }).toArray() as any : [];
	const byId = new Map(rows.map((row) => [row.shareId, row]));
	return Promise.all(ids.map(async (id, index) => {
		const row = byId.get(id), kept = job.transcriptHashes?.[id];
		const hash = row ? await savedTextHash(textOf(row)) : PART_GONE;
		// Parts from before the hashes count as seen while they have their heading.
		return { part: index + 1, id, text: row ? textOf(row) : null, hash, seen: kept ? kept === hash : headed(row) };
	}));
};

/** The transcript to send, or null when a part is not as its owner saw it. */
export const seenTranscript = (parts: TranscriptPart[]): string | null =>
	(parts.every(({ seen }) => seen) && parts.flatMap(({ text }) => (text === null ? [] : [text])).join('\n\n')) || null;

export const findRecordingJob = async (ownerId: string, id: string, session?: any): Promise<any> =>
	(await getHomeThingsCollection()).findOne({ shareId: id, ownerId, thingtime: RECORDING_JOB_KIND } as any, { session });

export const sentTranscript = (transcript: string) => `\n\nTranscript of the recording:\n\n${transcript}`;

/** What a turn reads for a message that a recording was sent with. */
export const transcriptForTurn = async (ownerId: string, jobId: string): Promise<{ text: string; recordingId: string | null; changed: boolean; commentIds: string[] }> => {
	const job = await findRecordingJob(ownerId, jobId), parts = job ? await readTranscriptParts(job) : [], transcript = seenTranscript(parts);
	return {
		text: transcript
			? sentTranscript(transcript)
			: '\n\nThe transcript of this recording changed after it was sent. It is not available to you in this conversation. Do not read it with a tool. Ask the person to open the recording and check it.',
		recordingId: job?.targetId ?? null,
		changed: !transcript,
		commentIds: parts.map(({ id }) => id)
	};
};

export const transcriptPage = async (ownerId: string, jobId: string, from: number) => {
	const job = await findRecordingJob(ownerId, jobId);
	if (!job) return null;
	const parts = await readTranscriptParts(job), end = from + TRANSCRIPT_PAGE_PARTS, open = parts.filter(({ seen }) => !seen);
	return {
		total: parts.length,
		parts: parts.slice(from, end).map(({ seen, ...part }) => part),
		next: end < parts.length ? end : null,
		changed: open.filter(({ text }) => text !== null).map(({ part }) => part),
		missing: open.filter(({ text }) => text === null).map(({ part }) => part)
	};
};

export const parseUsedParts = (value: unknown): UsedPart[] | null =>
	Array.isArray(value) && value.length > 0 && value.every((part) => typeof part?.id === 'string' && /^[\w-]{1,160}$/.test(part.id) && typeof part.hash === 'string' && /^(gone|[0-9a-f]{64})$/.test(part.hash))
		? value.map(({ id, hash }) => ({ id, hash })) : null;

class Moved extends Error {}

/** The owner uses these parts as they were shown. The recording is sent once every part is one that the owner saw. */
export const useTranscriptParts = async (ownerId: string, jobId: string, used: readonly UsedPart[]): Promise<{ ok: true } | { ok: false; status: number; error: string }> => {
	let queued = false;
	try {
		await withHomeMongoTransaction(async (session) => {
			queued = false;
			const things = await getHomeThingsCollection(), job = await findRecordingJob(ownerId, jobId, session);
			if (job?.crystal?.handoffStatus !== 'needs-attention' || job.crystal.handoffReason !== TRANSCRIPT_CHANGED) throw new Moved();
			const parts = await readTranscriptParts(job, session), byId = new Map(parts.map((part) => [part.id, part]));
			if (used.some(({ id, hash }) => byId.get(id)?.hash !== hash)) throw new Moved();
			const usedIds = new Set(used.map(({ id }) => id));
			queued = parts.every(({ id, seen }) => seen || usedIds.has(id));
			if (queued && !parts.some(({ text }) => text !== null)) throw new Moved('Nothing is left of this transcript to send.');
			// A change of a used part and this use exclude each other.
			await things.updateMany({ shareId: { $in: [...usedIds] }, ownerId, targetId: job.targetId, thingtime: 'comment' } as any, { $inc: { recordingWriteFence: 1 } } as any, { session });
			await things.updateOne({ _id: job._id } as any, {
				$set: { ...Object.fromEntries(used.map(({ id, hash }) => [hashField(id), hash])), ...(queued ? { 'crystal.handoffStatus': 'queued' } : {}), updatedAt: new Date() },
				...(queued ? { $unset: { 'crystal.handoffReason': '' } } : {})
			} as any, { session });
		});
	} catch (error) {
		if (error instanceof Moved) return { ok: false, status: 409, error: error.message || 'This transcript changed again. Check the text that is shown now.' };
		throw error;
	}
	if (queued) announceDueWork('recording-handoffs', new Date());
	return { ok: true };
};
