import { json } from '~/api/http';

import { pageAppData } from '~/api/utils/actions/appDataRun';
import { pageDelegation } from '~/api/utils/actions/delegatedRun';
import { resolveSharedComposition, type SharedComposition } from '~/api/utils/actions/sharedComposition';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { readWebpageActivationCutoff, type Fail, withFriendIds, withLinkKeys } from '~/api/utils/things/things';
import { resolveWebpage } from '~/api/utils/webpages/webpages';
import { isPrivateActivationPage, parseWebpageActivation } from '~/schemas/webpageActivation';

// GET /api/v1/webpages/resolve — resolve ONE webpage thing together with every
// component thing its blocks reference (one batched query, no client N+1).
//
//   ?id=<shareId>   a standalone page (the /p/<id> route); a hidden page
//                   also accepts its owner-issued ?key=<linkKey>
//   ?path=</route>  the site page bound to an app route — the viewer's own
//                   personalised doc outranks the seeded system default
//   ?global=1       the site-global block doc (blocks on every page)
//
// Anonymous callers resolve public pages and the seeded site defaults. The
// response carries page, source ('user' | 'system'), components[], and a
// refs map (block component ref → resolved component id).
export const loader = async ({ request }: { request: Request }) => {
	const user = await getCurrentUser(request);

	const limit = await enforceRateLimit(request, 'webpages.resolve', user ? `user:${user.id}` : null);
	if (!limit.allowed) {
		return json({ ok: false, error: 'Page resolving is rate-limited — one breath at a time 🌸' }, rateLimitedResponseInit(limit));
	}

	const params = new URL(request.url).searchParams;
	const result = await resolveWebpage(withLinkKeys(user ? { id: user.id, username: user.username } : null, [(params.get('key') || '').trim()]), {
		id: params.get('id') || undefined,
		path: params.get('path') || undefined,
		global: params.get('global') || undefined,
		drawn: true
	});

	if (result.ok === false) {
		return json({ ok: false, error: result.error }, { status: result.status });
	}
	const page = result.page;
	if (params.get('id') && !params.get('key') && user?.accountKind === 'user' && !user.temporary && !user.isCharacter &&
		page?.author?.id === user.id && isPrivateActivationPage(page.acl) && !page.crystal.siteRoute && !page.executionHeld) {
		const binding = parseWebpageActivation(page.crystal.activationAction);
		if (binding && typeof binding.cutoffTime === 'object') {
			const activationSchedule = await readWebpageActivationCutoff({ id: user.id, username: user.username }, binding.cutoffTime);
			return json({ ...result, activationSchedule }, { headers: { 'Cache-Control': 'private, no-store' } });
		}
	}
	// What this visitor may run here: with the page owner's authority, and on their
	// own app data folder. Display only.
	if (page?.author?.id && user?.accountKind === 'user' && !user.temporary && !user.isCharacter && page.author.id !== user.id) {
		const visitor = { id: user.id, username: user.username }, opened = { id: page.id, ownerId: page.author.id };
		const viewer = await withFriendIds(withLinkKeys(visitor, [(params.get('key') || '').trim()]));
		let composition: Promise<Fail | SharedComposition> | undefined;
		const compose = () => (composition ??= resolveSharedComposition(viewer, page.id, { contentRoot: true }));
		const [delegation, appData] = await Promise.all([
			pageDelegation(visitor, viewer!, opened, compose).catch(() => null), // the page still opens without it
			pageAppData(viewer!, opened, compose).catch(() => null)
		]);
		if (delegation || appData) return json({ ...result, ...(delegation ? { delegation } : {}), ...(appData ? { appData } : {}) }, { headers: { 'Cache-Control': 'private, no-store' } });
	}
	return json(result);
};

// Read-only component resolution for an unsaved/branch block draft.
export { resolveDraftComponentsAction as action } from '~/api/utils/webpages/componentPreview';
