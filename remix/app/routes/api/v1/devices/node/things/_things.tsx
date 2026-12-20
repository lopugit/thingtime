import { json, readJsonBody } from '~/api/http';
import { resolveDeviceActor } from '~/api/utils/devices/deviceAuth';
import { saveDeviceThings } from '~/api/utils/devices/deviceThings';
import { StorageMutationError } from '~/api/utils/storage/storageCore';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const headers = { 'Cache-Control': 'private, no-store', Pragma: 'no-cache', 'X-Content-Type-Options': 'nosniff' };

/** Saves this paired device's device-stored Things to the owner's account. */
export const action = async ({ request }: { request: Request }) => {
	if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers });
	const actor = await resolveDeviceActor(request);
	if (!actor) return json({ ok: false, error: 'Unauthorized device credential' }, { status: 401, headers });
	const limit = await enforceRateLimit(request, 'devices.liveSync', `device:${actor.sessionId}`);
	if (!limit.allowed) {
		const init = rateLimitedResponseInit(limit);
		const responseHeaders = new Headers(init.headers);
		for (const [name, value] of Object.entries(headers)) responseHeaders.set(name, value);
		return json({ ok: false, error: 'Device saves are moving too quickly' }, { ...init, headers: responseHeaders });
	}
	try {
		const result = await saveDeviceThings(actor, await readJsonBody(request, 4 * 1024 * 1024));
		return json(result, { status: result.ok === false ? result.status : 200, headers });
	} catch (error) {
		// Messages never carry paths: storage errors use fixed text, others stay generic.
		if (error instanceof StorageMutationError) return json({ ok: false, error: error.message, code: error.code }, { status: error.status, headers });
		throw error;
	}
};
