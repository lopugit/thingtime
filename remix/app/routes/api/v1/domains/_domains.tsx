import { json, readJsonBody, requireJsonContentType } from '~/api/http';

import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { resolvePublicOrigin } from '~/api/utils/auth/publicOrigin';
import { deleteDnsRecord, readDomain, saveDnsRecord } from '~/api/utils/domains/domains';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const MAX_BODY_BYTES = 16 * 1024;
const PRIVATE = { 'Cache-Control': 'private, no-store' };

const refuse = (status: number, error: string) => json({ ok: false, error }, { status, headers: PRIVATE });

const signedInOwner = async (request: Request) => {
	const user = await getCurrentUser(request);
	if (!user) return { response: refuse(401, 'Unauthorized') };
	if (user.accountKind === 'service' || user.temporary) return { response: refuse(403, 'A domain needs a full Thingtime account') };
	const limit = await enforceRateLimit(request, 'domains', user.id);
	if (!limit.allowed) return { response: json({ ok: false, error: 'Too many domain requests — take a breather 🌸' }, rateLimitedResponseInit(limit)) };
	return { owner: { id: String(user.id), username: user.username } };
};

// GET /api/v1/domains — the session account's domain and DNS records.
export const loader = async ({ request }: { request: Request }) => {
	const { owner, response } = await signedInOwner(request);
	if (!owner) return response;
	const result = await readDomain(owner);
	return result.ok === false ? refuse(result.status, result.error) : json(result, { headers: PRIVATE });
};

// POST /api/v1/domains
//   { operation: 'save', id?, type, name, value, ttl? } → add a record, or replace the one with this id
//   { operation: 'delete', id }                         → remove one record
// Same-origin JSON only (the content type is the CSRF fence).
export const action = async ({ request }: { request: Request }) => {
	const requestOrigin = request.headers.get('Origin');
	if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || (requestOrigin && requestOrigin !== resolvePublicOrigin(request).origin)) return refuse(403, 'Use the same Thingtime origin.');
	const notJson = requireJsonContentType(request);
	if (notJson) return notJson;

	const { owner, response } = await signedInOwner(request);
	if (!owner) return response;

	const body = await readJsonBody(request, MAX_BODY_BYTES);
	const operation = body?.operation;
	if (operation !== 'save' && operation !== 'delete') return refuse(400, 'operation must be save or delete');
	const result = operation === 'save'
		? await saveDnsRecord(owner, { id: body.id, type: body.type, name: body.name, value: body.value, ttl: body.ttl })
		: await deleteDnsRecord(owner, body.id);
	return result.ok === false ? refuse(result.status, result.error) : json(result, { headers: PRIVATE });
};
