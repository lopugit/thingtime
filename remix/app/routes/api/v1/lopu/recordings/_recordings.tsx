import { json, readJsonBody } from '~/api/http';
import { getScopedActor } from '~/api/utils/auth/scopedUser';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { isCustomMongoEndpointActive, runWithMongoEndpoint } from '~/api/utils/mongodb/endpoint';
import { parseUsedParts, transcriptPage, useTranscriptParts } from '~/api/utils/lopu/transcriptCheck';
import { OWNER_EDIT_HEADER, usedPartsHash } from '~/utils/ownerEdit';
import { rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { enforceSubscriptionRateLimit } from '~/api/utils/rateLimit/subscription';
import {
	listRecordingAutomation,
	getRecordingSettings,
	queueRecordingPost,
	retryRecordingJob,
	setRecordingSettings
} from '~/api/utils/lopu/recordingsStore';
import { recordingConnectionStatus, validateRecordingConnections } from '~/api/utils/lopu/recordingsConnections';
import { parseRecordingSettingsPatch } from '~/api/utils/lopu/recordingsCore';
import { updateRecordingTodo } from '~/api/utils/lopu/recordingsReminders';
import { dispatchThingAction } from '~/api/utils/things/thingActions';
import { parseTranscriptAttachmentIds } from '~/api/utils/lopu/recordingTranscriptProjection';
import { readRecordingTranscripts } from '~/api/utils/lopu/recordingTranscripts';
import { readableRows, recordingReach } from '~/api/utils/lopu/credentialReach';
import { announceDueWork } from '~/api/utils/automation/dueWorkSignals';

const headers = { 'Cache-Control': 'private, no-store', Pragma: 'no-cache' };
const reply = (body: unknown, status = 200) => json(body, { status, headers });

export const loader = async ({ request }: { request: Request }) => {
	const actor = await getScopedActor(request, 'lopu.recordings'), user = actor?.user;
	if (!user || user.temporary) return reply({ ok: false, error: 'Sign in to manage your recordings.' }, 401);
	const query = new URL(request.url).searchParams, jobId = query.get('transcriptJobId');
	if (jobId !== null) {
		if (actor.kind !== 'account') return reply({ ok: false, error: 'Sign in with a full user session.' }, 401);
		const from = Number(query.get('from') ?? 0);
		if (!jobId || jobId.length > 160 || !Number.isSafeInteger(from) || from < 0) return reply({ ok: false, error: 'Choose a recording and a part of its transcript.' }, 400);
		const transcript = await runWithMongoEndpoint(null, () => transcriptPage(user.id, jobId, from));
		return transcript ? reply({ ok: true, ownerId: user.id, transcript }) : reply({ ok: false, error: 'No transcript was found for this recording.' }, 404);
	}
	const requested = query.get('transcriptAttachmentIds');
	if (requested !== null) {
		const ids = parseTranscriptAttachmentIds(requested);
		if (!ids) return reply({ ok: false, error: 'Choose between 1 and 20 recording attachment IDs.' }, 400);
		try {
			return await runWithMongoEndpoint(null, async () => reply({ ok: true, ownerId: user.id, transcripts: await readRecordingTranscripts(user.id, ids, readableRows(actor)) }));
		} catch {
			return reply({ ok: false, error: 'Transcripts are temporarily unavailable.' }, 503);
		}
	}
	return runWithMongoEndpoint(null, async () =>
		reply({ ok: true, ownerId: user.id, ...(await listRecordingAutomation(user.id, readableRows(actor))), provider: await recordingConnectionStatus(user.id) })
	);
};

export const action = async ({ request }: { request: Request }) => {
	if (request.method !== 'POST') return reply({ ok: false, error: 'Method not allowed.' }, 405);
	if (!isSameOriginAttachmentRequest(request)) return reply({ ok: false, error: 'Cross-origin requests are not allowed.' }, 403);
	if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
		return reply({ ok: false, error: 'Use application/json.' }, 415);
	const actor = await getScopedActor(request, 'lopu.recordings'), user = actor?.user;
	if (!user || user.temporary || user.accountKind !== 'user') return reply({ ok: false, error: 'Sign in to manage your recordings.' }, 401);
	const limit = await enforceSubscriptionRateLimit(request, 'lopu.recordings', user.id);
	if (limit.unavailable) return reply({ ok: false, error: 'Your account allowance is temporarily unavailable. Please retry.' }, 503);
	if (!limit.allowed) {
		const init = rateLimitedResponseInit(limit);
		const limitedHeaders = new Headers(init.headers);
		for (const [key, value] of Object.entries(headers)) limitedHeaders.set(key, value);
		return json({ ok: false, error: 'Please wait a moment and retry.' }, { ...init, headers: limitedHeaders });
	}
	const body = await readJsonBody(request, 16 * 1024), selected = isCustomMongoEndpointActive();
	if (body?.op === 'settings') {
		try {
			parseRecordingSettingsPatch(body.settings);
		} catch {
			return reply({ ok: false, error: 'Choose valid recording settings, time zone and reminder hour.' }, 400);
		}
	}
	return runWithMongoEndpoint(null, async () => {
		try {
			const outside = await recordingReach(actor, body?.op, body?.op === 'queue' ? body.postId : body?.id);
			if (outside) return reply({ ok: false, error: outside.error }, outside.status);
			if (body?.op === 'settings') {
				const patch = parseRecordingSettingsPatch(body.settings);
				await validateRecordingConnections(user.id, patch);
				const next = { ...await getRecordingSettings(user.id), ...patch };
				if (next.enabled && !(await recordingConnectionStatus(user.id, next)).configured)
					return reply({ ok: false, error: 'Select an available paired recording device or compatible API connections first.' }, 503);
				await setRecordingSettings(user.id, body.settings);
			} else if (body?.op === 'retry') {
				if (!(await getRecordingSettings(user.id)).enabled) return reply({ ok: false, error: 'Enable recording automation first.' }, 409);
				if (typeof body.id !== 'string' || body.id.length > 160 || !(await retryRecordingJob(user.id, body.id)))
					return reply({ ok: false, error: 'No retryable recording was found.' }, 404);
			} else if (body?.op === 'queue') {
				if (!(await getRecordingSettings(user.id)).enabled) return reply({ ok: false, error: 'Enable recording automation first.' }, 409);
				if (typeof body.postId !== 'string' || body.postId.length > 160) return reply({ ok: false, error: 'Choose a recording Thing.' }, 400);
				if (!(await queueRecordingPost(user.id, body.postId))) return reply({ ok: false, error: 'This Thing has no ready audio recording.' }, 400);
				announceDueWork('recording-jobs', new Date());
			} else if (body?.op === 'send-to-lopu') {
				// The same rule as POST /api/v1/things/actions.
				if (actor.kind !== 'account') return reply({ ok: false, error: 'Sign in with a full user session.' }, 401);
				if (typeof body.postId !== 'string' || body.postId.length > 160) return reply({ ok: false, error: 'Choose a recording.' }, 400);
				const result = await dispatchThingAction(user.id, { id: body.postId, action: 'send-to-lopu' });
				if (!result.ok) return reply(result, result.status);
			} else if (body?.op === 'use-transcript') {
				if (actor.kind !== 'account') return reply({ ok: false, error: 'Sign in with a full user session.' }, 401);
				const parts = parseUsedParts(body.parts);
				if (typeof body.id !== 'string' || body.id.length > 160 || !parts) return reply({ ok: false, error: 'Choose a recording and the parts of its transcript to use.' }, 400);
				if (selected || request.headers.get(OWNER_EDIT_HEADER) !== (await usedPartsHash(parts))) return reply({ ok: false, error: 'Open Recording activity on Thingtime to use this text.' }, 403);
				const result = await useTranscriptParts(user.id, body.id, parts);
				if (result.ok === false) return reply(result, result.status);
			} else if (body?.op === 'todo') {
				if (typeof body.id !== 'string' || body.id.length > 160) return reply({ ok: false, error: 'Choose a recording todo.' }, 400);
				const result = await updateRecordingTodo(user.id, body.id, body);
				if (result.ok === false) return reply(result, result.status);
			} else return reply({ ok: false, error: 'Unknown recording operation.' }, 400);
			return reply({ ok: true, ownerId: user.id, ...(await listRecordingAutomation(user.id, readableRows(actor))), provider: await recordingConnectionStatus(user.id) });
		} catch (error) {
			if (error instanceof TypeError) return reply({ ok: false, error: 'Choose your own compatible provider connections, private saved recording or Apple Watch recording post.' }, 400);
			return reply({ ok: false, error: 'Recording service is temporarily unavailable. Please retry.' }, 503);
		}
	});
};
