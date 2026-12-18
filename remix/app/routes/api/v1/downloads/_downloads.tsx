import { json } from '~/api/http';

import { getDownloadsCatalog } from '~/api/utils/downloads/releases';

// GET /api/v1/downloads — the public catalog of installable Thingtime apps,
// grouped by platform, with every published version and its GitHub release
// asset links. Read from the GitHub releases API at request time and cached
// in the shared CDN cache so anonymous rate limits and function cost stay low.
export const DOWNLOADS_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400';

export const loader = async () => {
	try {
		const { catalog, stale } = await getDownloadsCatalog();
		return json(stale ? { ...catalog, stale: true } : catalog, {
			headers: { 'Cache-Control': stale ? 'public, max-age=30, s-maxage=60' : DOWNLOADS_CACHE_CONTROL }
		});
	} catch {
		return json(
			{ ok: false, error: 'The release list is temporarily unavailable. Try again in a minute.' },
			{ status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } }
		);
	}
};
