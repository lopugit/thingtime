import { json, readJsonBody, tierBodyBudget } from '~/api/http';
import { reviewRunScope, saveRunScope } from '~/api/utils/actions/delegatedRun';
import { ownDecision } from '~/api/utils/actions/ownProgramEdit';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { isCustomMongoEndpointActive } from '~/api/utils/mongodb/endpoint';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { accountFeatureLimits } from '~/api/utils/subscriptions/accountFeatureLimits';

// GET  /api/v1/actions/run-scope?action=<id> — what the owner has approved
//      other people's runs of this Action to touch, and what there is to approve.
// POST — save that approval for the exact program the owner reviewed.
// The owner's full session only: tokens and apps can never widen it.

const headers = { 'Cache-Control': 'private, no-store' };
const refuse = (status: number, error: string) => json({ ok: false, error }, { status, headers });

const ownerOf = async (request: Request) => {
	const user = await getCurrentUser(request);
	if (!user) return refuse(401, 'Sign in to manage who can run this');
	if (user.accountKind !== 'user' || user.temporary || user.isCharacter || isCustomMongoEndpointActive()) return refuse(403, 'Managing who can run this requires your full account on Thingtime storage');
	const limit = await enforceRateLimit(request, 'actions.runs', `user:${user.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Too many changes at once — try again in a moment' }, rateLimitedResponseInit(limit));
	return user;
};

export const loader = async ({ request }: { request: Request }) => {
	const user = await ownerOf(request);
	if (user instanceof Response) return user;
	const action = new URL(request.url).searchParams.get('action');
	if (!action) return refuse(400, 'Which action? Pass its id');
	const result = await reviewRunScope({ id: user.id, username: user.username }, action);
	return result.ok === false ? refuse(result.status, result.error) : json(result, { headers });
};

export const action = async ({ request }: { request: Request }) => {
	if (!isSameOriginAttachmentRequest(request)) return refuse(403, 'Run access can only be changed from Thingtime');
	const user = await ownerOf(request);
	if (user instanceof Response) return user;
	const body = await readJsonBody(request, tierBodyBudget(await accountFeatureLimits(user)));
	if (!body || typeof body.action !== 'string' || !body.action) return refuse(400, 'Which action? Pass its id');
	if (!(await ownDecision(request, user, [{ id: body.action, hash: String(body.program) }]))) return refuse(403, 'Run access can only be changed by you, on Thingtime. Reload the page if it was open for a long time.');
	const result = await saveRunScope({ id: user.id, username: user.username }, { action: body.action, program: body.program, expectedRevision: body.expectedRevision, scope: body.scope, load: body.load, keep: body.keep });
	return result.ok === false ? refuse(result.status, result.error) : json(result, { headers });
};
