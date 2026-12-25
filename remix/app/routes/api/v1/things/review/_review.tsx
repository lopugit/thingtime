import { json, readJsonBody, tierBodyBudget } from '~/api/http';
import { ownDecision } from '~/api/utils/actions/ownProgramEdit';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { isCustomMongoEndpointActive } from '~/api/utils/mongodb/endpoint';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { accountFeatureLimits } from '~/api/utils/subscriptions/accountFeatureLimits';
import { approveShown, REVIEW_BATCH, reviewDocuments } from '~/api/utils/things/contentReview';

// GET  /api/v1/things/review?ids=<id>,<id> — the content that this person can
//      approve, its hash, whether they approved it, and who saved it last.
// POST — approve exactly what the screen showed, all of it or nothing.
// The person's full session only: no token, app or Action decides for them.

const headers = { 'Cache-Control': 'private, no-store' };
const refuse = (status: number, error: string) => json({ ok: false, error }, { status, headers });
const isId = (value: unknown): value is string => typeof value === 'string' && !!value && value.length <= 128;

const personOf = async (request: Request) => {
	const user = await getCurrentUser(request);
	if (!user) return refuse(401, 'Sign in to review changes');
	if (user.accountKind !== 'user' || user.temporary || user.isCharacter || isCustomMongoEndpointActive()) return refuse(403, 'Reviewing changes requires your full account on Thingtime storage');
	const limit = await enforceRateLimit(request, 'actions.runs', `user:${user.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Too many reviews at once — try again in a moment' }, rateLimitedResponseInit(limit));
	return user;
};

export const loader = async ({ request }: { request: Request }) => {
	const user = await personOf(request);
	if (user instanceof Response) return user;
	const ids = [...new Set((new URL(request.url).searchParams.get('ids') ?? '').split(',').filter(Boolean))];
	if (!ids.length || ids.length > REVIEW_BATCH || !ids.every(isId)) return refuse(400, `Name 1 to ${REVIEW_BATCH} documents in ids, and send another request for more`);
	return json({ ok: true, documents: await reviewDocuments({ id: user.id, username: user.username }, ids) }, { headers });
};

export const action = async ({ request }: { request: Request }) => {
	const user = await personOf(request);
	if (user instanceof Response) return user;
	const body = await readJsonBody(request, tierBodyBudget(await accountFeatureLimits(user))), sent = body?.documents;
	if (!Array.isArray(sent) || !sent.length || sent.length > REVIEW_BATCH || !sent.every((entry) => isId(entry?.id) && typeof entry.hash === 'string' && /^[0-9a-f]{64}$/.test(entry.hash)) || new Set(sent.map(({ id }) => id)).size !== sent.length)
		return refuse(400, `documents must hold 1 to ${REVIEW_BATCH} different ids, each with the hash that the review showed`);
	const documents = sent.map(({ id, hash }: { id: string; hash: string }) => ({ id, hash }));
	if (!(await ownDecision(request, user, documents))) return refuse(403, 'Changes can only be approved by you, on Thingtime');
	const result = await approveShown({ id: user.id, username: user.username }, documents);
	return result.ok === false ? json({ ok: false, error: result.error, changed: result.changed }, { status: result.status, headers }) : json(result, { headers });
};
