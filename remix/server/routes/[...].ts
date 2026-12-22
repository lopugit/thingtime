import { isStaticAssetPath } from '../../scripts/app-shell-routing.mjs';
import { authorizeCsp } from '../../scripts/csp.mjs';
import { defineHandler } from 'nitro/h3';
import { useStorage } from 'nitro/storage';

import { fallbackSocialMeta, injectSocialMeta, renderSocialMetaHtml, resolveSocialMeta } from '../../app/api/utils/meta/socialMeta';
import { normaliseSocialPreviewPath, resolveSocialPreview, staticSocialPreview } from '../../app/api/utils/meta/socialPreview';
import { getRequestMongoEndpoint, runWithMongoEndpoint } from '../../app/api/utils/mongodb/endpoint';
import { withGatewayShellWork } from '../utils/environmentGateway';
import { socialPreviewDesignFromUrl, socialPreviewDesignParams } from '../../app/utils/socialPreviewDesign';
import { AGENT_DOC_PATH, agentDoc, injectReadableDocs, readableDocsHtml } from '../../app/docs/agentDocs';

// The SPA shell for every non-API, non-static path. Nitro compiles this route
// as MIDDLEWARE ahead of its built-in SPA renderer (rootDir/index.html), and
// h3 treats a 404 Response from a middleware as "unhandled" — it would fall
// through to the raw source template. So this handler always answers 200 with
// the built shell; per-page social meta carries the page identity instead.
export default defineHandler(async (event) => {
	const requestUrl = new URL(event.req.url);
	// A missing script, stylesheet, source map or build asset (a stale chunk
	// after a deploy, or a script only Vercel serves) is a 404, never the shell.
	// Set on the event, not a 404 Response (see above).
	if (isStaticAssetPath(requestUrl.pathname)) {
		event.res.status = 404;
		event.res.headers.set('Content-Type', 'text/plain; charset=utf-8');
		event.res.headers.set('Cache-Control', 'no-store');
		event.res.headers.set('X-Content-Type-Options', 'nosniff');
		return event.req.method.toUpperCase() === 'HEAD' ? '' : 'Not found.\n';
	}
	// The one public image endpoint intentionally shares the same controller as
	// page meta. It only accepts a normalized local path, re-runs the anonymous
	// projection, and then draws a PNG — there is no arbitrary remote-image
	// proxy hidden behind a social-card URL.
	if (requestUrl.pathname === '/social-card') {
		const method = event.req.method.toUpperCase();
		if (!['GET', 'HEAD'].includes(method)) {
			return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
		}
		const cardHeaders = {
			'Content-Type': 'image/png',
			'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
			'X-Content-Type-Options': 'nosniff'
		};
		// A HEAD carries no body, and none of these headers depend on which card
		// would be drawn — so resolving one is work nothing can consume. Worth
		// skipping rather than tidying: this endpoint is public and
		// unauthenticated, `?v=` is part of the CDN key but is never read back
		// here, and a content path costs a full anonymous `getThing` projection
		// (uncapped parent walk on a comment or attachment). HEAD therefore bought
		// that projection with no PNG to make the miss worth caching.
		if (method === 'HEAD') return new Response(null, { headers: cardHeaders });
		const target = requestUrl.searchParams.get('path') || '/';
		const choice = { ...socialPreviewDesignFromUrl(target), ...socialPreviewDesignFromUrl(requestUrl) };
		const designParams = socialPreviewDesignParams(choice);
		const path = `${normaliseSocialPreviewPath(target)}${designParams.size ? `?${designParams}` : ''}`;
		// lazy, for the same reason socialPreview.ts lazy-imports things/users/
		// webpages/attachments: socialCard.ts pulls in the @resvg native binding and
		// ~1.1 MB of embedded font source, measuring ~40ms and ~7 MiB of heap at
		// module load against ~3ms/~0.5 MiB for the meta path. Only this endpoint
		// ever draws a card, so the HTML shell — every public page, now including
		// `/` — must not pay that on a cold start. A static import made it
		// unconditional for the whole route module.
		const { renderSocialCardPng } = await import('../../app/api/utils/meta/socialCard');
		try {
			// Deliberately NOT runWithMongoEndpoint. This response is shared-cacheable
			// (s-maxage below) and shared caches key on the URL alone, so honouring an
			// unauthenticated `x-tt-mongo-url` header or `tt_mongo` cookie here would
			// let any caller render a card from a data plane they control and have it
			// stored under the public card URL that every later visitor and unfurler
			// receives. Crawlers never carry either credential, so the home plane is
			// the only plane this endpoint could usefully serve anyway. Resolving and
			// drawing both stay on it, which also keeps the attachment loader's
			// home-object guard (utils/attachments/attachments.ts) meaningful.
			// The HTML shell below still honours the override: it is private/no-store
			// and has to agree with the SPA's own follow-up API reads.
			const preview = await resolveSocialPreview(requestUrl.origin, path);
			const png = await renderSocialCardPng(preview);
			return new Response(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer, { headers: cardHeaders });
		} catch (error) {
			console.error('[social-card] rendering a safe fallback card:', error);
			const png = await renderSocialCardPng(staticSocialPreview(path));
			// Deliberately not the shared s-maxage: a card drawn from a failure must
			// not sit in the CDN for an hour after the cause is fixed.
			return new Response(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer, {
				headers: { ...cardHeaders, 'Cache-Control': 'public, max-age=300' }
			});
		}
	}

	// Plain-text and Markdown docs for agents (/llms.txt, /docs/builder.md,
	// /docs/builder/<section>.md, /docs/template-schema.json): anonymous,
	// static per build, readable without JavaScript.
	if (AGENT_DOC_PATH.test(requestUrl.pathname)) {
		const method = event.req.method.toUpperCase();
		if (!['GET', 'HEAD'].includes(method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
		const doc = agentDoc(requestUrl.pathname, requestUrl.origin);
		if (!doc) {
			// Not a 404 Response: h3 treats one from this middleware as unhandled
			// and serves the raw source template with 200 (see the note above). A
			// body with the status set on the event is handled and stays a 404.
			event.res.status = 404;
			event.res.headers.set('Content-Type', 'text/plain; charset=utf-8');
			event.res.headers.set('X-Content-Type-Options', 'nosniff');
			return method === 'HEAD' ? '' : 'Not found. See /llms.txt for every agent-readable document.\n';
		}
		return new Response(method === 'HEAD' ? null : doc.body, {
			headers: { 'Content-Type': doc.type, 'Cache-Control': 'public, max-age=300, s-maxage=3600', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' }
		});
	}

	const frameDenyHeaders: Record<string, string> = /^\/credentials\/import\/?$/.test(requestUrl.pathname)
		? { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': authorizeCsp }
		: {};

	// assets:shell is the explicit server/assets mount (nitro.config.ts);
	// assets:server and assets:client stay as fallbacks for older built layouts
	// where nitro's default mount still resolved to one of those instead.
	const html =
		(await useStorage('assets:shell').getItem<string>('index.html')) ??
		(await useStorage('assets:server').getItem<string>('index.html')) ??
		(await useStorage('assets:client').getItem<string>('index.html'));

	if (!html) {
		return new Response('Client app has not been built yet.', { status: 503 });
	}

	// The shell is static, so link unfurlers (no JS) would otherwise see zero
	// page identity. Swap the head's tt-social-meta block per request: every
	// shareable route gets a variant-specific Open Graph / Twitter card built
	// from public data only (private/missing data gets the generic card). Meta
	// is best-effort: a data-plane hiccup must never take down page serving.
	let body = html;
	try {
		// Proxy followers keep their branch's shell and assets. Dynamic API/card/SEO
		// reads go to the gateway; shell metadata remains safely generic here.
		const social = await withGatewayShellWork(async () => {
			// Hold admission through metadata DB work, while keeping the static
			// shell and its response lifetime independent from pool drainage.
			const mongoEndpoint = await getRequestMongoEndpoint(event.req);
			return runWithMongoEndpoint(mongoEndpoint, () => resolveSocialMeta(event.req));
		}, () => fallbackSocialMeta(event.req));
		body = injectSocialMeta(html, renderSocialMetaHtml(social));
	} catch (error) {
		// serve the untouched shell — but audibly, never silently
		console.error('[social-meta] falling back to generic metadata:', error);
		body = injectSocialMeta(html, renderSocialMetaHtml(fallbackSocialMeta(event.req)));
	}
	// Builder docs pages carry their text for clients that do not run
	// JavaScript; the app replaces it when it starts.
	const readable = readableDocsHtml(requestUrl.pathname, requestUrl.origin);
	if (readable) body = injectReadableDocs(body, readable);

	return new Response(body, {
		headers: {
			...frameDenyHeaders,
			'Content-Type': 'text/html; charset=utf-8',
			// marks shells served by this handler (vs the static /index.html copy) so
			// the Vercel permalink routing stays curl-verifiable in production
			'X-TT-Shell': 'social-meta',
			'Cache-Control': 'private, no-store, max-age=0, must-revalidate'
		}
	});
});
