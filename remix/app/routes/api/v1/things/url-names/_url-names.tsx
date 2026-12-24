import { JSON_BODY_WITHOUT_APPLICATION_LIMIT, json, readJsonBody, requireJsonContentType } from '~/api/http';
import { isSameOriginAttachmentRequest, withAttachmentPrivateResponse } from '~/api/utils/attachments/attachmentResponses';
import { actorPat, actorUser, resolveActor } from '~/api/utils/auth/resolveActor';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { viewerOf } from '~/api/utils/things/things';
import { listUrlNames, releaseUrlName, setUrlName } from '~/api/utils/things/urlNames';

// The chosen names in the address of an owned Thing (things/urlNames.ts).
//   GET  ?id=                                     its names, the primary one first
//   POST { operation: 'set', id, name, from? }    give, or with `from` move, a name
//   POST { operation: 'release', name }           free a name
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const FIELDS: Record<string, readonly string[]> = { set: ['operation', 'id', 'name', 'from'], release: ['operation', 'name'] };

export const createUrlNamesHandler = (dependencies = { resolveActor, enforceRateLimit, listUrlNames, setUrlName, releaseUrlName }) =>
	async ({ request }: { request: Request }) => withAttachmentPrivateResponse(async () => {
		const mutation = request.method === 'POST';
		if (!mutation && request.method !== 'GET') return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: { Allow: 'GET, POST' } });
		const site = request.headers.get('Sec-Fetch-Site')?.toLowerCase();
		if (!isSameOriginAttachmentRequest(request) || (site && site !== 'same-origin' && site !== 'none'))
			return json({ ok: false, error: 'Use the same Thingtime origin' }, { status: 403 });
		if (mutation) {
			const invalid = requireJsonContentType(request);
			if (invalid) return invalid;
		}
		const actor = await dependencies.resolveActor(request, { thingsScope: mutation ? 'things.update' : 'things.read' });
		if (actor instanceof Response) return actor;
		if (actor.kind === 'app' || (actor.kind === 'pat' && actor.cors)) return json({ ok: false, error: 'URL names are unavailable to apps' }, { status: 403 });
		const user = actorUser(actor);
		if (!user) return json({ ok: false, error: 'Sign in to manage URL names' }, { status: 401 });
		const viewer = viewerOf(user, actorPat(actor));
		const rate = await dependencies.enforceRateLimit(request, mutation ? 'things.write' : 'things.read', `user:${user.id}`, { failClosed: true });
		if (!rate.allowed) return json({ ok: false, error: 'URL names are unavailable or rate limited. Try again soon' }, rateLimitedResponseInit(rate));

		const params = new URL(request.url).searchParams;
		if (!mutation) {
			const id = params.get('id');
			if (params.size !== 1 || !text(id)) return json({ ok: false, error: 'Supply one exact Thing id' }, { status: 400 });
			const listed = await dependencies.listUrlNames(viewer, id.trim());
			return listed.ok === false ? json({ ok: false, error: listed.error }, { status: listed.status }) : json(listed);
		}
		const body = params.size ? null : await readJsonBody(request, JSON_BODY_WITHOUT_APPLICATION_LIMIT);
		const fields = body && typeof body.operation === 'string' && Object.hasOwn(FIELDS, body.operation) ? FIELDS[body.operation] : null;
		if (!fields || !text(body.name) || (body.operation === 'set' && !text(body.id)) || (body.from !== undefined && !text(body.from)) || Object.keys(body).some((key) => !fields.includes(key)))
			return json({ ok: false, error: 'Supply operation set with id and name, or operation release with name' }, { status: 400 });
		const result = body.operation === 'set'
			? await dependencies.setUrlName(viewer, { id: body.id.trim(), name: body.name, ...(body.from ? { from: body.from.trim() } : {}) })
			: await dependencies.releaseUrlName(viewer, { name: body.name });
		if (result.ok === false) return json({ ok: false, error: result.error, ...('heldBy' in result && result.heldBy ? { heldBy: result.heldBy } : {}) }, { status: result.status });
		return json(result);
	});

export const loader = createUrlNamesHandler();
export const action = loader;
