import { JSON_BODY_WITHOUT_APPLICATION_LIMIT, json, readJsonBody } from '~/api/http';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { isCustomMongoEndpointActive } from '~/api/utils/mongodb/endpoint';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { applyShareItems, listShareItems } from '~/api/utils/things/shareItems';

// GET  /api/v1/things/share-items?root=<id>&cursor= — what comes with a parent
//      Thing, and who each part is shared with.
// POST { root, requestId, changes } — change several of them, all or nothing.
// The owner's own signed-in session only.

const headers = { 'Cache-Control': 'private, no-store' };
const refuse = (status: number, error: string, extra: Record<string, unknown> = {}) => json({ ok: false, error, ...extra }, { status, headers });

const ownerOf = async (request: Request, bucket: 'actions.runs' | 'things.write') => {
	const user = await getCurrentUser(request);
	if (!user) return refuse(401, 'Sign in to share your Things');
	if (user.accountKind !== 'user' || user.temporary || user.isCharacter || isCustomMongoEndpointActive()) return refuse(403, 'Sharing parts requires your full account on Thingtime storage');
	const limit = await enforceRateLimit(request, bucket, `user:${user.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Too many requests at once — try again in a moment' }, rateLimitedResponseInit(limit));
	return { id: user.id, username: user.username };
};

export const loader = async ({ request }: { request: Request }) => {
	const owner = await ownerOf(request, 'actions.runs');
	if (owner instanceof Response) return owner;
	const params = new URL(request.url).searchParams;
	const result = await listShareItems(owner, params.get('root'), params.get('cursor'));
	return result.ok === false ? refuse(result.status, result.error) : json(result, { headers });
};

export const action = async ({ request }: { request: Request }) => {
	if (!isSameOriginAttachmentRequest(request)) return refuse(403, 'Sharing can only be changed from Thingtime');
	const owner = await ownerOf(request, 'things.write');
	if (owner instanceof Response) return owner;
	const body = await readJsonBody(request, JSON_BODY_WITHOUT_APPLICATION_LIMIT);
	const result = await applyShareItems(owner, { root: body?.root, requestId: body?.requestId, changes: body?.changes });
	return result.ok === false ? refuse(result.status, result.error, result.tooLarge ? { tooLarge: true } : {}) : json(result, { headers });
};
