import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import type { LinkPreview } from '~/api/utils/linkPreview/linkPreviewCore';
import { normalizePreviewUrl } from '~/utils/linkPreview/mediaProviders';
export { sanitizeLinkPreviewMeta, type LinkPreviewMeta } from './linkPreviewMeta';

// Browser client for POST /api/v1/links/preview. Successful previews are
// memoised for the page session (keyed by origin + link) so the same link
// pasted twice, or remounted editors, never refetch. Failures are not cached:
// the block's Retry asks again.

export const LINK_PREVIEW_FEATURE = 'api.links-preview';
export const LINK_PREVIEW_MIN_VERSION = '1.0.0';

export type LinkPreviewResult = { ok: true; preview: LinkPreview } | { ok: false; code: string; error: string };

const MEMO_ENTRIES = 300;
const memo = new Map<string, Promise<LinkPreviewResult>>();

const request = async (url: string): Promise<LinkPreviewResult> => {
	try {
		await requireThingtimeCapability(LINK_PREVIEW_FEATURE, LINK_PREVIEW_MIN_VERSION);
	} catch {
		return { ok: false, code: 'UNAVAILABLE', error: 'Link previews are not available on this server yet.' };
	}
	const response = await fetch('/api/v1/links/preview', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ url })
	});
	const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
	if (response.ok && body?.ok === true && body.preview && typeof body.preview === 'object') return { ok: true, preview: body.preview as LinkPreview };
	return {
		ok: false,
		code: typeof body?.code === 'string' ? body.code : response.status === 401 ? 'SIGNED_OUT' : 'UNREACHABLE',
		error: typeof body?.error === 'string' ? body.error : 'That link could not be previewed.'
	};
};

/** Preview one link; never throws. The request is shared by every caller of the
 * same link, so a caller that goes away simply ignores the result. */
export const fetchLinkPreviewData = (raw: string): Promise<LinkPreviewResult> => {
	const url = normalizePreviewUrl(raw);
	if (!url) return Promise.resolve({ ok: false, code: 'INVALID_URL', error: 'That is not a web link.' });
	const key = `${typeof window === 'undefined' ? '' : window.location.origin} ${url}`;
	const cached = memo.get(key);
	if (cached) return cached;
	const pending = request(url).catch((): LinkPreviewResult => ({ ok: false, code: 'UNREACHABLE', error: 'That link could not be previewed.' }));
	memo.set(key, pending);
	while (memo.size > MEMO_ENTRIES) memo.delete(memo.keys().next().value as string);
	void pending.then((result) => {
		if (!result.ok && memo.get(key) === pending) memo.delete(key);
	});
	return pending;
};
