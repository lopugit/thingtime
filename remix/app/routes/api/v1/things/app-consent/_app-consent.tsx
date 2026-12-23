import { json, readJsonBody, tierBodyBudget } from '~/api/http';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { getThingsCollection } from '~/api/utils/mongodb/collections';
import { isCustomMongoEndpointActive } from '~/api/utils/mongodb/endpoint';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { accountFeatureLimits } from '~/api/utils/subscriptions/accountFeatureLimits';
import { ensureAppDataFolder } from '~/api/utils/things/appDataFolder';
import { appRootOf, isAppConsentPurpose, setAppConsent } from '~/api/utils/things/appConsent';
import { canViewInherited, isFail, viewerOf, withFriendIds, withLinkKeys, withThingLink, type ThingDoc } from '~/api/utils/things/things';

// POST /api/v1/things/app-consent — the signed-in visitor agrees, once per app,
// to one named purpose, or takes that back. The server works out which app the
// opened page belongs to; GET /api/v1/webpages/resolve reports the answer.

const headers = { 'Cache-Control': 'private, no-store' };
const refuse = (status: number, error: string) => json({ ok: false, error }, { status, headers });

export const action = async ({ request }: { request: Request }) => {
	if (!isSameOriginAttachmentRequest(request)) return refuse(403, 'You can only agree to this from Thingtime');
	const user = await getCurrentUser(request);
	if (!user) return refuse(401, 'Sign in to choose this');
	if (user.accountKind !== 'user' || user.temporary || user.isCharacter || isCustomMongoEndpointActive()) return refuse(403, 'Choosing this requires your full account on Thingtime storage');
	const limit = await enforceRateLimit(request, 'actions.runs', `user:${user.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Too many changes at once — try again in a moment' }, rateLimitedResponseInit(limit));
	const body = await readJsonBody(request, tierBodyBudget(await accountFeatureLimits(user)));
	if (typeof body?.root !== 'string' || !body.root || typeof body.agreed !== 'boolean' || !isAppConsentPurpose(body.purpose)) return refuse(400, 'Pass the opened page as root, a known purpose, and agreed as true or false');
	const things = await getThingsCollection();
	const page = await things.findOne({ shareId: body.root } as any) as unknown as ThingDoc | null;
	const viewer = withThingLink(await withFriendIds(withLinkKeys(viewerOf(user), [typeof body.key === 'string' ? body.key : ''])), body.root);
	// Taking it back always works, also after access to the page ended, and never
	// says whether the page exists.
	if (body.agreed && (!page || !await canViewInherited(page, viewer))) return refuse(404, 'Page not found');
	// Agreeing to app data makes the visitor's private folder. Taking it back leaves
	// the folder and everything in it.
	if (body.agreed && body.purpose === 'app-data') {
		const folder = await ensureAppDataFolder(viewer, page!);
		if (isFail(folder)) return refuse(folder.status, folder.error);
	}
	if (page) await setAppConsent(things, user.id, await appRootOf(things, page), body.purpose, body.agreed, page);
	return json({ ok: true, purpose: body.purpose, agreed: body.agreed }, { headers });
};
