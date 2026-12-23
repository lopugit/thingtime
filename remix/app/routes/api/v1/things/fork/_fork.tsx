import { json, readJsonBody } from '~/api/http';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { isFail, viewerOf, withFriendIds, withLinkKeys } from '~/api/utils/things/things';
import { resolveForkComposition } from '~/api/utils/actions/forkComments';
import { forkComposition } from '~/api/utils/actions/forkComposition';
import { forkApp, previewForkApp, resolveForkApp } from '~/api/utils/actions/forkApp';

/** `scope: "app"` copies the whole app; the other two fields belong to it. */
export const parseForkScope = (body: Record<string, unknown> | null | undefined): { app: boolean; preview: boolean; activation: boolean } | null => {
	const { scope, preview, activation } = body || {};
	if (scope !== undefined && scope !== 'app') return null;
	if ([preview, activation].some((value) => value !== undefined && (typeof value !== 'boolean' || !scope))) return null;
	return { app: scope === 'app', preview: preview === true, activation: activation === true };
};

export const action = async ({ request }: { request: Request }) => {
	const user = await getCurrentUser(request);
	if (!user) return json({ ok: false, error: 'Sign in to copy this app' }, { status: 401 });
	const limit = await enforceRateLimit(request, 'webpages.install', `user:${user.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Copies are rate-limited — give it a minute' }, rateLimitedResponseInit(limit));
	const body = await readJsonBody(request, 4096);
	if (typeof body?.id !== 'string' || !body.id || body.id.length > 128) return json({ ok: false, error: 'Pass the Thing id to copy' }, { status: 400 });
	const scope = parseForkScope(body);
	if (!scope) return json({ ok: false, error: 'scope can only be "app"; preview and activation are true or false and need that scope' }, { status: 400 });
	const viewer = await withFriendIds(withLinkKeys(viewerOf(user), [typeof body?.key === 'string' ? body.key : '']));
	if (scope.app) {
		const app = await resolveForkApp(viewer, body.id);
		const result = isFail(app) ? app : scope.preview ? previewForkApp(app) : await forkApp(app, { activation: scope.activation });
		return json(result, { status: isFail(result) ? result.status : 200, headers: { 'Cache-Control': 'private, no-store' } });
	}
	const composition = await resolveForkComposition(viewer, body.id);
	if (isFail(composition)) return json({ ok: false, error: composition.error }, { status: composition.status });
	const result = await forkComposition(viewer, composition);
	return json(result, { status: isFail(result) ? result.status : 200, headers: { 'Cache-Control': 'private, no-store' } });
};
