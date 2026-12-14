import { mediaPageUrl } from './attachmentUiCore';

// Canonical URLs authorize unlisted media. Preserve only composition context;
// legacy secret keys and storage URLs never become share links.
export const mediaPageLink = (id: string, contentUrl: string): string => {
	const page = mediaPageUrl(id);
	if (!contentUrl.startsWith('/api/v1/attachments/content?')) return page;
	const source = new URL(contentUrl, 'https://thingtime.invalid');
	if (source.searchParams.get('id') !== id) return page;
	const params = new URLSearchParams();
	for (const key of ['sharedRoot']) {
		const value = source.searchParams.get(key);
		if (value) params.set(key, value);
	}
	return params.size ? `${page}?${params}` : page;
};

// Gallery deeplinks: `?gallery=<thing id>&image=<n>` opens that Thing's media
// popup at its nth image or video (1-based, in attachment order). On the
// Thing's own /post/<id> page the gallery is implied, so `?image=<n>` alone is
// enough and is the form shared links use.
const GALLERY_PARAM = 'gallery';
const IMAGE_PARAM = 'image';

const isOwnPostPage = (url: URL, galleryId: string): boolean => {
	const match = /^\/post\/([^/]+)\/?$/.exec(url.pathname);
	if (!match) return false;
	try { return decodeURIComponent(match[1]) === galleryId; } catch { return false; }
};

/** The 0-based media position a deeplink in `href` asks this gallery to open, or null. */
export const galleryDeeplinkPosition = (href: string, galleryId: string): number | null => {
	const url = new URL(href, 'https://thingtime.invalid');
	const gallery = url.searchParams.get(GALLERY_PARAM);
	if (gallery ? gallery !== galleryId : !isOwnPostPage(url, galleryId)) return null;
	const image = url.searchParams.get(IMAGE_PARAM) || '';
	return /^[1-9]\d{0,8}$/.test(image) ? Number(image) - 1 : null;
};

/**
 * `href` (path, search and hash) pointing at this gallery's media `position`.
 * A null position removes the deeplink, but only when it names this gallery,
 * so closing one popup never strips another gallery's link.
 */
export const withGalleryDeeplink = (href: string, galleryId: string, position: number | null): string => {
	const url = new URL(href, 'https://thingtime.invalid');
	if (position === null) {
		if (galleryDeeplinkPosition(href, galleryId) !== null) {
			url.searchParams.delete(GALLERY_PARAM);
			url.searchParams.delete(IMAGE_PARAM);
		}
	} else {
		if (isOwnPostPage(url, galleryId)) url.searchParams.delete(GALLERY_PARAM);
		else url.searchParams.set(GALLERY_PARAM, galleryId);
		url.searchParams.set(IMAGE_PARAM, String(position + 1));
	}
	return `${url.pathname}${url.search}${url.hash}`;
};

/**
 * The link to share for this gallery's media `position`: the Thing's own
 * /post/<id>?image=<n> page, which works from anywhere. Like mediaPageLink it
 * never carries a secret `key`; only non-secret composition context
 * (`sharedRoot`) from the Thing's own page is kept.
 */
export const gallerySharePath = (href: string, galleryId: string, position: number): string => {
	const current = new URL(href, 'https://thingtime.invalid');
	const params = new URLSearchParams({ [IMAGE_PARAM]: String(position + 1) });
	const sharedRoot = isOwnPostPage(current, galleryId) ? current.searchParams.get('sharedRoot') : null;
	if (sharedRoot) params.set('sharedRoot', sharedRoot);
	return `/post/${encodeURIComponent(galleryId)}?${params}`;
};

/**
 * Where a page load should move a gallery deeplink, or null to stay. A link
 * such as /feed?gallery=<id>&image=<n> moves to the Thing's own post page: the
 * Thing may not be on that feed, and closing the popup then leaves the viewer
 * on the post instead of an unrelated page. Post pages stay, because a
 * comment's gallery renders on its parent's page.
 */
export const galleryRedirectPath = (href: string): string | null => {
	const url = new URL(href, 'https://thingtime.invalid');
	const gallery = url.searchParams.get(GALLERY_PARAM);
	if (!gallery || url.pathname.startsWith('/post/')) return null;
	const position = galleryDeeplinkPosition(href, gallery);
	return position === null ? null : gallerySharePath(href, gallery, position);
};
