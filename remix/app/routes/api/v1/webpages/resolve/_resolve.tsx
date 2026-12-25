import { json } from '~/api/http';

import { pageAppData } from '~/api/utils/actions/appDataRun';
import { pageDelegation } from '~/api/utils/actions/delegatedRun';
import { resolveSharedComposition, type SharedComposition } from '~/api/utils/actions/sharedComposition';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import type { PublicUser } from '~/api/utils/auth/users';
import { recordErrorLog } from '~/api/utils/errors/errorLogs';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { readWebpageActivationCutoff, type Fail, withFriendIds, withLinkKeys } from '~/api/utils/things/things';
import { resolveWebpage } from '~/api/utils/webpages/webpages';
import { isPrivateActivationPage, parseWebpageActivation } from '~/schemas/webpageActivation';

type Answer = { body: unknown; init?: { status?: number; headers?: Record<string, string> } };
type Asked = { id?: string; path?: string; global?: string; key?: string };

const PRIVATE = { headers: { 'Cache-Control': 'private, no-store' } };
// Pages of one request that are read side by side; not a limit on how many.
const SIDE_BY_SIDE = 4;

/** What one page answers to this person: the only path, for one page or several. */
const readPage = async (user: PublicUser | null, asked: Asked): Promise<Answer> => {
	const key = (asked.key || '').trim();
	const result = await resolveWebpage(withLinkKeys(user ? { id: user.id, username: user.username } : null, [key]), {
		id: asked.id || undefined,
		path: asked.path || undefined,
		global: asked.global || undefined,
		drawn: true
	});

	if (result.ok === false) {
		return { body: { ok: false, error: result.error }, init: { status: result.status } };
	}
	const page = result.page;
	if (asked.id && !asked.key && user?.accountKind === 'user' && !user.temporary && !user.isCharacter &&
		page?.author?.id === user.id && isPrivateActivationPage(page.acl) && !page.crystal.siteRoute && !page.executionHeld) {
		const binding = parseWebpageActivation(page.crystal.activationAction);
		if (binding && typeof binding.cutoffTime === 'object') {
			const activationSchedule = await readWebpageActivationCutoff({ id: user.id, username: user.username }, binding.cutoffTime);
			return { body: { ...result, activationSchedule }, init: PRIVATE };
		}
	}
	// What this visitor may run here: with the page owner's authority, and on their
	// own app data folder. Display only.
	if (page?.author?.id && user?.accountKind === 'user' && !user.temporary && !user.isCharacter && page.author.id !== user.id) {
		const visitor = { id: user.id, username: user.username }, opened = { id: page.id, ownerId: page.author.id };
		const viewer = await withFriendIds(withLinkKeys(visitor, [key]));
		let composition: Promise<Fail | SharedComposition> | undefined;
		const compose = () => (composition ??= resolveSharedComposition(viewer, page.id, { contentRoot: true }));
		const [delegation, appData] = await Promise.all([
			pageDelegation(visitor, viewer!, opened, compose).catch(() => null), // the page still opens without it
			pageAppData(viewer!, opened, compose).catch(() => null)
		]);
		if (delegation || appData) return { body: { ...result, ...(delegation ? { delegation } : {}), ...(appData ? { appData } : {}) }, init: PRIVATE };
	}
	return { body: result };
};

// GET /api/v1/webpages/resolve — resolve ONE webpage thing together with every
// component thing its blocks reference (one batched query, no client N+1).
//
//   ?id=<shareId>   a standalone page (the /p/<id> route); a hidden page
//                   also accepts its owner-issued ?key=<linkKey>
//   ?path=</route>  the site page bound to an app route — the viewer's own
//                   personalised doc outranks the seeded system default
//   ?global=1       the site-global block doc (blocks on every page)
//   ?ids=<a>,<b>    several pages at once, each answered as ?id= answers it:
//                   { ok, pages: [{ id, status, body }] }, in the asked order.
//                   Each id counts against the rate limit. No link key here:
//                   a key belongs to one page.
//
// Anonymous callers resolve public pages and the seeded site defaults. The
// response carries page, source ('user' | 'system'), components[], and a
// refs map (block component ref → resolved component id).
export const loader = async ({ request }: { request: Request }) => {
	const user = await getCurrentUser(request);
	const params = new URL(request.url).searchParams;
	const ids = params.has('ids') ? [...new Set((params.get('ids') || '').split(',').map((id) => id.trim()).filter(Boolean))] : null;

	const limit = await enforceRateLimit(request, 'webpages.resolve', user ? `user:${user.id}` : null, { cost: Math.max(1, ids?.length ?? 1) });
	if (!limit.allowed) {
		return json({ ok: false, error: 'Page resolving is rate-limited — one breath at a time 🌸' }, rateLimitedResponseInit(limit));
	}

	if (!ids) {
		const { body, init } = await readPage(user, { id: params.get('id') || '', path: params.get('path') || '', global: params.get('global') || '', key: params.get('key') || '' });
		return json(body, init);
	}
	if (!ids.length || ['id', 'path', 'global', 'key'].some((name) => params.has(name))) {
		return json({ ok: false, error: 'Pass ids=<id>,<id> alone: without id, path, global or key' }, { status: 400 });
	}
	const pages: { id: string; status: number; body: unknown }[] = [];
	const waiting = ids.entries();
	await Promise.all(Array.from({ length: SIDE_BY_SIDE }, async () => {
		for (const [index, id] of waiting) {
			try {
				const { body, init } = await readPage(user, { id });
				pages[index] = { id, status: init?.status ?? 200, body };
			} catch (error) {
				// One page that fails never takes the others with it.
				await recordErrorLog(error, { source: 'http-unhandled', status: 500 });
				pages[index] = { id, status: 500, body: { ok: false, error: 'This page could not be read' } };
			}
		}
	}));
	return json({ ok: true, pages }, PRIVATE);
};

// Read-only component resolution for an unsaved/branch block draft.
export { resolveDraftComponentsAction as action } from '~/api/utils/webpages/componentPreview';
