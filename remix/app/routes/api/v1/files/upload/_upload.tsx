import { JSON_BODY_WITHOUT_APPLICATION_LIMIT, json, readJsonBody } from '~/api/http';
import { resolvePublicOrigin } from '~/api/utils/auth/publicOrigin';
import { resolveActor } from '~/api/utils/auth/resolveActor';
import { isSameOriginAttachmentRequest, withAttachmentPrivateResponse } from '~/api/utils/attachments/attachmentResponses';
import { uploadFileFromLink } from '~/api/utils/files/linkUpload';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { patVisibilityBlocksAcl, viewerOf } from '~/api/utils/things/things';
import { ACL_OWNER } from '~/schemas/registry';

const defaultDependencies = { resolve: resolveActor, limit: enforceRateLimit, upload: uploadFileFromLink };

export const createFileUploadAction = (overrides: Partial<typeof defaultDependencies> = {}) => {
	const deps = { ...defaultDependencies, ...overrides };
	return async ({ request }: { request: Request }) =>
		withAttachmentPrivateResponse(async () => {
			if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: { Allow: 'POST' } });
			if (!isSameOriginAttachmentRequest(request)) return json({ ok: false, error: 'Cross-origin file uploads are not allowed' }, { status: 403 });
			if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
				return json({ ok: false, error: 'Content-Type must be application/json' }, { status: 415 });

			const actor = await deps.resolve(request, { thingsScope: 'things.create' });
			if (actor instanceof Response) return actor;
			if (actor.kind === 'anonymous') return json({ ok: false, error: 'A Thingtime token with Create access is required' }, { status: 401 });
			// An app grant is consent to Things data, not to storing files.
			if (actor.kind === 'app' || (actor.kind === 'pat' && actor.cors)) return json({ ok: false, error: 'Apps cannot upload files here' }, { status: 403 });
			const { user } = actor;
			const pat = actor.kind === 'pat' ? actor.pat : null;
			if (user.accountKind !== 'user') return json({ ok: false, error: 'File uploads require a user account' }, { status: 403 });
			if (patVisibilityBlocksAcl(viewerOf(user, pat), [ACL_OWNER]))
				return json({ ok: false, error: 'Uploaded files start private, and this token may not touch private things', code: 'token_audience' }, { status: 403 });
			if (!user.privateUploadsEnabled)
				return json({ ok: false, error: 'Private file and media uploads are awaiting admin approval for this account', code: 'private_uploads_not_approved' }, { status: 403 });

			const limit = await deps.limit(request, 'files.upload', `user:${user.id}`, { failClosed: true });
			if (!limit.allowed)
				return limit.unavailable
					? json({ ok: false, error: 'File service is temporarily unavailable' }, { status: 503 })
					: json({ ok: false, error: 'Too many file uploads. Wait, then open the same link again' }, rateLimitedResponseInit(limit));

			const result = await deps.upload({ ownerId: user.id, tokenId: pat?.jti }, await readJsonBody(request, JSON_BODY_WITHOUT_APPLICATION_LIMIT));
			if (result.ok === false) {
				const { status, ...body } = result;
				return json(body, { status });
			}
			return json(result.done ? { ...result, url: `${resolvePublicOrigin(request).origin}/thing/${result.file.id}` } : result);
		});
};

// No GET loader on purpose: the -get layer then treats a link's bare
// arguments as this POST, so agents need no method field.
export const action = createFileUploadAction();
