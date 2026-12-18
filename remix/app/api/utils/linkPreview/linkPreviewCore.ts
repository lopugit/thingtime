// Pure link-preview parsing: request validation, Open Graph / Twitter-card /
// HTML metadata extraction, oEmbed endpoint selection and the bounded public
// result shape. No network access lives here (see linkPreview.server.ts).
//
// The result is third-party metadata summarised for a preview card. Its text
// fields are shortened for display; the author's own post text is never
// touched. oEmbed `html` is never returned or rendered — players are rebuilt
// from parsed provider ids (utils/linkPreview/mediaProviders.ts).

// @ts-ignore Node 24 executes TypeScript directly and requires the extension.
import { normalizePreviewUrl, parseMediaEmbed, type MediaProviderId } from '../../../utils/linkPreview/mediaProviders.ts';

export type LinkPreviewKind = 'link' | 'video' | 'audio' | 'image' | 'post';

export type LinkPreview = {
	/** The requested link, normalised. */
	url: string;
	/** og:url / canonical / final redirect target, when it differs. */
	canonicalUrl?: string;
	title?: string;
	description?: string;
	siteName?: string;
	author?: string;
	image?: string;
	imageAlt?: string;
	imageWidth?: number;
	imageHeight?: number;
	favicon?: string;
	kind: LinkPreviewKind;
	/** Direct media links: the response type (image/png, video/mp4, …). */
	mediaType?: string;
	provider?: MediaProviderId;
};

/** Display summary lengths for third-party metadata (not user content). */
export const LINK_PREVIEW_SUMMARY_LENGTHS = { title: 300, description: 600, siteName: 120, author: 160, imageAlt: 300 } as const;
/** Request transport bound for one link (URLs beyond this are not real links). */
export const LINK_PREVIEW_MAX_URL_LENGTH = 8192;

export class LinkPreviewInputError extends Error {}

export const parseLinkPreviewRequest = (body: unknown): string => {
	const record = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
	if (!record || Object.keys(record).some((key) => key !== 'url')) throw new LinkPreviewInputError('Send { url } as JSON.');
	if (typeof record.url !== 'string' || record.url.length > LINK_PREVIEW_MAX_URL_LENGTH) throw new LinkPreviewInputError('url must be an http(s) link.');
	const url = normalizePreviewUrl(record.url);
	if (!url) throw new LinkPreviewInputError('url must be an http(s) link.');
	const parsed = new URL(url);
	if (parsed.port && parsed.port !== '80' && parsed.port !== '443') throw new LinkPreviewInputError('Only standard web ports can be previewed.');
	parsed.hash = '';
	return parsed.href;
};

// ————— text helpers —————

const NAMED_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	hellip: '…',
	mdash: '—',
	ndash: '–',
	rsquo: '’',
	lsquo: '‘',
	rdquo: '”',
	ldquo: '“',
	bull: '•',
	middot: '·',
	copy: '©',
	reg: '®',
	trade: '™'
};

export const decodeHtmlEntities = (value: string): string =>
	value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]{1,8});/gi, (entity, body: string) => {
		if (body[0] === '#') {
			const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : entity;
		}
		return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
	});

const clean = (value: unknown, length: number): string | undefined => {
	if (typeof value !== 'string') return undefined;
	// eslint-disable-next-line no-control-regex
	const text = decodeHtmlEntities(value.replace(/<[^>]*>/g, ' ')).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
	if (!text) return undefined;
	if (text.length <= length) return text;
	const cut = text.slice(0, length - 1);
	const space = cut.lastIndexOf(' ');
	return `${(space > length * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

const positive = (value: unknown): number | undefined => {
	const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
	return Number.isFinite(number) && number > 0 && number < 100_000 ? Math.round(number) : undefined;
};

/** Absolute https URL for an image/icon referenced by a page (http upgrades). */
export const resolveAssetUrl = (value: unknown, base: string): string | undefined => {
	if (typeof value !== 'string' || !value.trim() || value.length > LINK_PREVIEW_MAX_URL_LENGTH) return undefined;
	try {
		const url = new URL(decodeHtmlEntities(value.trim()), base);
		if (url.protocol === 'http:') url.protocol = 'https:';
		if (url.protocol !== 'https:' || url.username || url.password) return undefined;
		return url.href;
	} catch {
		return undefined;
	}
};

const resolvePageUrl = (value: unknown, base: string): string | undefined => {
	if (typeof value !== 'string' || !value.trim()) return undefined;
	try {
		return normalizePreviewUrl(new URL(decodeHtmlEntities(value.trim()), base).href) ?? undefined;
	} catch {
		return undefined;
	}
};

// ————— HTML head scanning —————

type HeadTag = { name: string; attributes: Record<string, string> };

const readAttributes = (source: string): Record<string, string> => {
	const attributes: Record<string, string> = {};
	const pattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
	for (const match of source.matchAll(pattern)) {
		const name = match[1].toLowerCase();
		if (!(name in attributes)) attributes[name] = match[2] ?? match[3] ?? match[4] ?? '';
	}
	return attributes;
};

/** meta/link/title tags from the document head (or the scanned prefix). */
export const scanHead = (html: string): { tags: HeadTag[]; title?: string } => {
	const headEnd = html.search(/<\/head\s*>|<body[\s>]/i);
	const head = headEnd >= 0 ? html.slice(0, headEnd) : html;
	const tags: HeadTag[] = [];
	// Quote-aware: real pages put unescaped `>` inside attribute values.
	for (const match of head.matchAll(/<(meta|link)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) tags.push({ name: match[1].toLowerCase(), attributes: readAttributes(match[2]) });
	const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head)?.[1];
	return { tags, title };
};

/** Charset declared by a <meta charset> / http-equiv tag in the first bytes. */
export const sniffHtmlCharset = (prefix: string): string | undefined => {
	const match = /<meta[^>]+charset\s*=\s*["']?\s*([a-z0-9_.:-]+)/i.exec(prefix);
	return match?.[1].toLowerCase();
};

export type PageMetadata = {
	title?: string;
	description?: string;
	siteName?: string;
	author?: string;
	image?: string;
	imageAlt?: string;
	imageWidth?: number;
	imageHeight?: number;
	favicon?: string;
	canonicalUrl?: string;
	ogType?: string;
	oembedUrl?: string;
};

export const extractPageMetadata = (html: string, pageUrl: string): PageMetadata => {
	const { tags, title } = scanHead(html);
	const meta = new Map<string, string>();
	const icons: Array<{ href: string; rank: number }> = [];
	let canonical: string | undefined;
	let oembed: string | undefined;
	for (const tag of tags) {
		const a = tag.attributes;
		if (tag.name === 'meta') {
			const key = (a.property || a.name || a.itemprop || '').toLowerCase().trim();
			if (key && typeof a.content === 'string' && !meta.has(key)) meta.set(key, a.content);
			continue;
		}
		const rel = (a.rel || '').toLowerCase().split(/\s+/);
		if (rel.includes('canonical') && a.href) canonical ??= a.href;
		if (rel.includes('alternate') && /json\+oembed/i.test(a.type || '') && a.href) oembed ??= a.href;
		if (a.href && (rel.includes('icon') || rel.includes('apple-touch-icon'))) {
			const size = Number(/(\d+)x\d+/.exec(a.sizes || '')?.[1] || 0);
			icons.push({ href: a.href, rank: (rel.includes('apple-touch-icon') ? 1000 : 0) + Math.min(size, 512) + (/\.svg(\?|$)/i.test(a.href) ? -1 : 0) });
		}
	}
	const pick = (...keys: string[]) => keys.map((key) => meta.get(key)).find((value) => typeof value === 'string' && value.trim());
	icons.sort((left, right) => right.rank - left.rank);
	return {
		title: clean(pick('og:title', 'twitter:title') ?? title, LINK_PREVIEW_SUMMARY_LENGTHS.title),
		description: clean(pick('og:description', 'twitter:description', 'description'), LINK_PREVIEW_SUMMARY_LENGTHS.description),
		siteName: clean(pick('og:site_name', 'application-name', 'twitter:site'), LINK_PREVIEW_SUMMARY_LENGTHS.siteName),
		author: clean(pick('author', 'article:author', 'twitter:creator'), LINK_PREVIEW_SUMMARY_LENGTHS.author),
		image: resolveAssetUrl(pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image'), pageUrl),
		imageAlt: clean(pick('og:image:alt', 'twitter:image:alt'), LINK_PREVIEW_SUMMARY_LENGTHS.imageAlt),
		imageWidth: positive(pick('og:image:width')),
		imageHeight: positive(pick('og:image:height')),
		favicon: resolveAssetUrl(icons[0]?.href ?? '/favicon.ico', pageUrl),
		canonicalUrl: resolvePageUrl(pick('og:url') ?? canonical, pageUrl),
		ogType: clean(pick('og:type'), 60)?.toLowerCase(),
		oembedUrl: resolvePageUrl(oembed, pageUrl)
	};
};

// ————— oEmbed —————

/** Public, credential-free oEmbed endpoints for known media providers. */
const OEMBED_ENDPOINTS: Partial<Record<MediaProviderId, (url: string) => string>> = {
	youtube: (url) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
	vimeo: (url) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`,
	dailymotion: (url) => `https://www.dailymotion.com/services/oembed?format=json&url=${encodeURIComponent(url)}`,
	loom: (url) => `https://www.loom.com/v1/oembed?url=${encodeURIComponent(url)}`,
	tiktok: (url) => `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
	x: (url) => `https://publish.twitter.com/oembed?omit_script=true&dnt=true&url=${encodeURIComponent(url)}`,
	spotify: (url) => `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`,
	soundcloud: (url) => `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`,
	streamable: (url) => `https://api.streamable.com/oembed.json?url=${encodeURIComponent(url)}`
};

export const knownOembedEndpoint = (url: string): string | undefined => {
	const media = parseMediaEmbed(url);
	return media ? OEMBED_ENDPOINTS[media.provider]?.(url) : undefined;
};

export const parseOembed = (body: unknown, pageUrl: string): PageMetadata => {
	const record = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
	// X returns the post text only inside its (never rendered) html blockquote.
	const quoted = typeof record.html === 'string' ? /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(record.html)?.[1] : undefined;
	return {
		title: clean(record.title, LINK_PREVIEW_SUMMARY_LENGTHS.title),
		description: clean(record.description ?? quoted, LINK_PREVIEW_SUMMARY_LENGTHS.description),
		siteName: clean(record.provider_name, LINK_PREVIEW_SUMMARY_LENGTHS.siteName),
		author: clean(record.author_name, LINK_PREVIEW_SUMMARY_LENGTHS.author),
		image: resolveAssetUrl(record.thumbnail_url ?? (record.type === 'photo' ? record.url : undefined), pageUrl),
		imageWidth: positive(record.thumbnail_width),
		imageHeight: positive(record.thumbnail_height)
	};
};

// ————— result shaping —————

const MEDIA_TYPE = /^(image|video|audio)\/[a-z0-9.+-]+$/;

export const directMediaPreview = (url: string, contentType: string): LinkPreview | null => {
	const type = contentType.split(';')[0].trim().toLowerCase();
	if (!MEDIA_TYPE.test(type) || type === 'image/svg+xml') return null;
	const kind = type.split('/')[0] as 'image' | 'video' | 'audio';
	const name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '') || new URL(url).hostname;
	return {
		url,
		kind,
		mediaType: type,
		title: clean(name, LINK_PREVIEW_SUMMARY_LENGTHS.title),
		siteName: new URL(url).hostname.replace(/^www\./, ''),
		...(kind === 'image' ? { image: resolveAssetUrl(url, url) } : {})
	};
};

/** Merge page and oEmbed metadata (earlier sources win) into the public shape. */
export const buildLinkPreview = (url: string, finalUrl: string, ...sources: PageMetadata[]): LinkPreview => {
	const first = <K extends keyof PageMetadata>(key: K): PageMetadata[K] => sources.map((source) => source[key]).find((value) => value !== undefined);
	const media = parseMediaEmbed(url) ?? parseMediaEmbed(first('canonicalUrl')) ?? parseMediaEmbed(finalUrl);
	const ogType = first('ogType') ?? '';
	const kind: LinkPreviewKind = media ? media.kind : ogType.startsWith('video') ? 'video' : ogType.startsWith('music') ? 'audio' : 'link';
	const canonical = first('canonicalUrl') ?? (finalUrl !== url ? normalizePreviewUrl(finalUrl) ?? undefined : undefined);
	const preview: LinkPreview = {
		url,
		kind,
		...(canonical && canonical !== url ? { canonicalUrl: canonical } : {}),
		...(media ? { provider: media.provider } : {})
	};
	for (const key of ['title', 'description', 'siteName', 'author', 'image', 'imageAlt', 'imageWidth', 'imageHeight', 'favicon'] as const) {
		const value = first(key);
		if (value !== undefined) (preview as Record<string, unknown>)[key] = value;
	}
	if (!preview.siteName) preview.siteName = media?.providerName ?? new URL(finalUrl).hostname.replace(/^www\./, '');
	if (preview.title && preview.description === preview.title) delete preview.description;
	return preview;
};
