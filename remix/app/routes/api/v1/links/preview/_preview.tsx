import { json, readJsonBody } from '~/api/http';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { fetchLinkPreview, LinkPreviewFetchError } from '~/api/utils/linkPreview/linkPreview.server';
import { LinkPreviewInputError, parseLinkPreviewRequest } from '~/api/utils/linkPreview/linkPreviewCore';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

// POST /api/v1/links/preview { url } — unfurls one public link for the
// Editor.js link-preview block (title, description, image, site, favicon and
// the media kind). Signed-in, same-origin JSON only; rate limited fail-closed
// per user because every call may make outbound requests. The guarded
// fetcher (api/utils/linkPreview/linkPreview.server.ts) refuses private
// networks on every redirect hop and never forwards credentials. The response
// never contains provider HTML: players are rebuilt client-side from parsed
// provider ids (utils/linkPreview/mediaProviders.ts).

const MAX_BODY_BYTES = 16 * 1024;
const headers = { 'Cache-Control': 'private, no-store', Pragma: 'no-cache' };
const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) => json(body, { status, headers: { ...headers, ...extra } });

const FAILURE_STATUS: Record<LinkPreviewFetchError['code'], number> = { NOT_PUBLIC: 422, UNSUPPORTED: 422, UNREACHABLE: 502, TIMEOUT: 504 };

export const createLinkPreviewHandlers = (dependencies: {
	getUser: typeof getCurrentUser;
	limit: typeof enforceRateLimit;
	preview: typeof fetchLinkPreview;
	log?: (message: string, error?: unknown) => void;
}) => {
	const log = dependencies.log ?? ((message: string, error?: unknown) => console.error(message, (error as Error | undefined)?.message ?? ''));
	return {
		loader: async () => reply({ ok: false, error: 'Method not allowed.' }, 405, { Allow: 'POST' }),
		action: async ({ request }: { request: Request }) => {
			if (request.method !== 'POST') return reply({ ok: false, error: 'Method not allowed.' }, 405, { Allow: 'POST' });
			if (!isSameOriginAttachmentRequest(request) || request.headers.get('Sec-Fetch-Site') === 'cross-site')
				return reply({ ok: false, error: 'Cross-origin requests are not allowed.' }, 403);
			if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
				return reply({ ok: false, error: 'Content-Type must be application/json.' }, 415);
			const user = await dependencies.getUser(request);
			if (!user) return reply({ ok: false, error: 'Sign in to preview links.' }, 401);
			const limit = await dependencies.limit(request, 'links.preview', `user:${user.id}`, { failClosed: true });
			if (!limit.allowed) {
				const init = rateLimitedResponseInit(limit);
				return reply(
					{ ok: false, code: 'RATE_LIMITED', error: limit.unavailable ? 'Link previews cannot check their rate limit right now — try again shortly.' : 'Lots of links previewed just now — try again in a few minutes 🦄' },
					init.status,
					init.headers
				);
			}
			let url: string;
			try {
				url = parseLinkPreviewRequest(await readJsonBody(request, MAX_BODY_BYTES));
			} catch (error) {
				if (error instanceof Response) return error;
				return reply({ ok: false, code: 'INVALID_URL', error: error instanceof LinkPreviewInputError ? error.message : 'Send { url } as JSON.' }, 400);
			}
			try {
				return reply({ ok: true, preview: await dependencies.preview(url, request.signal) });
			} catch (error) {
				if (error instanceof LinkPreviewFetchError) return reply({ ok: false, code: error.code, error: error.message }, FAILURE_STATUS[error.code]);
				if (request.signal?.aborted) return reply({ ok: false, code: 'TIMEOUT', error: 'Link preview cancelled.' }, 408);
				log('[link-preview] preview failed', error);
				return reply({ ok: false, code: 'UNREACHABLE', error: 'That link could not be previewed.' }, 502);
			}
		}
	};
};

const handlers = createLinkPreviewHandlers({ getUser: getCurrentUser, limit: enforceRateLimit, preview: fetchLinkPreview });

export const loader = handlers.loader;
export const action = handlers.action;
