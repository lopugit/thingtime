// Link → inline player registry, shared by the Editor.js link-preview tool, the
// read-only rich-text renderer, Builder `tt-link-preview` elements and the
// server unfurler. Pure and dependency-free so SSR, browsers and node tests
// all agree.
//
// Security contract: a player URL is ALWAYS rebuilt here from a strictly
// validated provider ID. Stored block data never supplies an iframe URL, and
// every origin produced below is listed in LINK_PREVIEW_FRAME_ORIGINS (the CSP
// frame-src source), which mediaProviders.test.ts enforces.

// @ts-ignore Node 24 runs the *.test.ts suite directly and needs the extension.
import { LINK_PREVIEW_FRAME_ORIGINS } from './embedOrigins.mjs';

export { LINK_PREVIEW_FRAME_ORIGINS };

export type MediaProviderId =
	| 'youtube'
	| 'vimeo'
	| 'dailymotion'
	| 'loom'
	| 'twitch'
	| 'streamable'
	| 'tiktok'
	| 'instagram'
	| 'x'
	| 'spotify'
	| 'soundcloud'
	| 'facebook';

/** video: a playable clip · audio: a fixed-height player · post: a social post card. */
export type MediaEmbedKind = 'video' | 'audio' | 'post';

export type MediaEmbed = {
	provider: MediaProviderId;
	providerName: string;
	kind: MediaEmbedKind;
	/** Provider-scoped identifier (video id, shortcode, track path…). */
	id: string;
	/** Fully constructed player document URL, inside LINK_PREVIEW_FRAME_ORIGINS. */
	embedUrl: string;
	/** width / height of the player frame; ignored when `height` is fixed. */
	aspectRatio: number;
	/** Fixed player height in CSS pixels (audio players, social posts). */
	height?: number;
	/** A thumbnail derivable without any network request, when the provider has one. */
	thumbnail?: string;
	/** Players that report their own height through postMessage. */
	resizes?: boolean;
};

export type MediaEmbedOptions = {
	/** Hostname of the embedding page — Twitch refuses to play without it. */
	parentHost?: string;
};

export const MEDIA_PROVIDER_NAMES: Record<MediaProviderId, string> = {
	youtube: 'YouTube',
	vimeo: 'Vimeo',
	dailymotion: 'Dailymotion',
	loom: 'Loom',
	twitch: 'Twitch',
	streamable: 'Streamable',
	tiktok: 'TikTok',
	instagram: 'Instagram',
	x: 'X',
	spotify: 'Spotify',
	soundcloud: 'SoundCloud',
	facebook: 'Facebook'
};

// ————— URL helpers —————

const ENTITY = /&(amp|#38|#x26);/gi;

/** Trim, undo the HTML-escaped ampersands older embed blocks stored, and accept
 * only absolute http(s) URLs without credentials. Returns the parsed href. */
export const normalizePreviewUrl = (raw: unknown): string | null => {
	if (typeof raw !== 'string') return null;
	let source = raw.trim().replace(ENTITY, '&');
	if (!source) return null;
	if (/^www\./i.test(source)) source = `https://${source}`;
	if (!/^https?:\/\//i.test(source)) return null;
	try {
		const url = new URL(source);
		if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || !url.hostname.includes('.')) return null;
		return url.href;
	} catch {
		return null;
	}
};

const parse = (raw: string): URL | null => {
	const href = normalizePreviewUrl(raw);
	if (!href) return null;
	try {
		return new URL(href);
	} catch {
		return null;
	}
};

const host = (url: URL) => url.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
const segments = (url: URL) => url.pathname.split('/').filter(Boolean);
const matches = (value: string | undefined | null, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value);

/** "1h2m3s", "90s", "90" → seconds. */
const parseStart = (value: string | null): number => {
	if (!value) return 0;
	if (/^\d+$/.test(value)) return Number(value);
	const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(value);
	if (!match || !match[0]) return 0;
	return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
};

const query = (params: Record<string, string | number | undefined>) =>
	Object.entries(params)
		.filter(([, value]) => value !== undefined && value !== '')
		.map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
		.join('&');

const embed = (provider: MediaProviderId, kind: MediaEmbedKind, id: string, embedUrl: string, extra: Partial<MediaEmbed> = {}): MediaEmbed => ({
	provider,
	providerName: MEDIA_PROVIDER_NAMES[provider],
	kind,
	id,
	embedUrl,
	aspectRatio: 16 / 9,
	...extra
});

// ————— providers —————

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const youtube = (url: URL): MediaEmbed | null => {
	const name = host(url);
	const parts = segments(url);
	let id: string | undefined;
	let vertical = false;
	if (name === 'youtu.be') id = parts[0];
	else if (name === 'youtube.com' || name === 'music.youtube.com' || name === 'youtube-nocookie.com') {
		if (parts[0] === 'watch') id = url.searchParams.get('v') ?? undefined;
		else if (['shorts', 'embed', 'live', 'v', 'e'].includes(parts[0])) {
			id = parts[1];
			vertical = parts[0] === 'shorts';
		}
	}
	if (!matches(id, YOUTUBE_ID)) return null;
	const start = parseStart(url.searchParams.get('t') ?? url.searchParams.get('start'));
	const list = url.searchParams.get('list');
	return embed(
		'youtube',
		'video',
		id,
		`https://www.youtube-nocookie.com/embed/${id}?${query({
			autoplay: 1,
			rel: 0,
			playsinline: 1,
			start: start || undefined,
			list: matches(list, /^[A-Za-z0-9_-]{2,64}$/) ? list : undefined
		})}`,
		{ aspectRatio: vertical ? 9 / 16 : 16 / 9, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
	);
};

const vimeo = (url: URL): MediaEmbed | null => {
	const name = host(url);
	const parts = segments(url);
	let id: string | undefined;
	let hash: string | null = url.searchParams.get('h');
	if (name === 'player.vimeo.com' && parts[0] === 'video') id = parts[1];
	else if (name === 'vimeo.com') {
		const index = parts.findIndex((part) => /^\d+$/.test(part));
		if (index >= 0 && (index === 0 || ['channels', 'groups', 'album', 'showcase', 'video', 'videos'].includes(parts[index - 1]) || parts[0] === 'channels')) {
			id = parts[index];
			if (!hash && matches(parts[index + 1], /^[a-f0-9]{6,20}$/i)) hash = parts[index + 1];
		}
	}
	if (!matches(id, /^\d{1,15}$/)) return null;
	return embed(
		'vimeo',
		'video',
		id,
		`https://player.vimeo.com/video/${id}?${query({ autoplay: 1, dnt: 1, h: matches(hash, /^[a-f0-9]{6,20}$/i) ? hash : undefined })}`
	);
};

const dailymotion = (url: URL): MediaEmbed | null => {
	const name = host(url);
	const parts = segments(url);
	let id: string | undefined;
	if (name === 'dai.ly') id = parts[0];
	else if (name === 'dailymotion.com') {
		if (parts[0] === 'video') id = parts[1]?.split('_')[0];
		else if (parts[0] === 'embed' && parts[1] === 'video') id = parts[2];
	}
	if (!matches(id, /^[A-Za-z0-9]{5,12}$/)) return null;
	return embed('dailymotion', 'video', id, `https://www.dailymotion.com/embed/video/${id}?${query({ autoplay: 1 })}`, {
		thumbnail: `https://www.dailymotion.com/thumbnail/video/${id}`
	});
};

const loom = (url: URL): MediaEmbed | null => {
	const parts = segments(url);
	if (host(url) !== 'loom.com' || !['share', 'embed'].includes(parts[0])) return null;
	const id = parts[1];
	if (!matches(id, /^[a-f0-9]{32}$/i)) return null;
	return embed('loom', 'video', id, `https://www.loom.com/embed/${id}?${query({ autoplay: 1 })}`);
};

const TWITCH_RESERVED = new Set([
	'directory',
	'downloads',
	'friends',
	'inventory',
	'jobs',
	'login',
	'messages',
	'p',
	'payments',
	'prime',
	'search',
	'settings',
	'signup',
	'subscriptions',
	'turbo',
	'videos',
	'wallet'
]);
const twitch = (url: URL, options: MediaEmbedOptions): MediaEmbed | null => {
	const name = host(url);
	const parts = segments(url);
	const parent = matches(options.parentHost, /^[a-z0-9.-]{1,253}$/i) ? options.parentHost.toLowerCase() : 'thingtime.com';
	const clipSlug = /^[A-Za-z0-9_-]{4,120}$/;
	if (name === 'clips.twitch.tv' && matches(parts[0], clipSlug) && parts[0] !== 'embed')
		return embed('twitch', 'video', parts[0], `https://clips.twitch.tv/embed?${query({ clip: parts[0], parent, autoplay: 'true' })}`);
	if (name !== 'twitch.tv') return null;
	if (parts[0] === 'videos' && matches(parts[1], /^\d{1,15}$/))
		return embed('twitch', 'video', parts[1], `https://player.twitch.tv/?${query({ video: parts[1], parent, autoplay: 'true' })}`);
	if (parts[1] === 'clip' && matches(parts[2], clipSlug))
		return embed('twitch', 'video', parts[2], `https://clips.twitch.tv/embed?${query({ clip: parts[2], parent, autoplay: 'true' })}`);
	if (parts.length === 1 && matches(parts[0], /^[A-Za-z0-9_]{3,25}$/) && !TWITCH_RESERVED.has(parts[0].toLowerCase()))
		return embed('twitch', 'video', parts[0].toLowerCase(), `https://player.twitch.tv/?${query({ channel: parts[0].toLowerCase(), parent, autoplay: 'true' })}`);
	return null;
};

const streamable = (url: URL): MediaEmbed | null => {
	const parts = segments(url);
	if (host(url) !== 'streamable.com') return null;
	const id = ['e', 'o', 's'].includes(parts[0]) ? parts[1] : parts.length === 1 ? parts[0] : undefined;
	if (!matches(id, /^[a-z0-9]{4,12}$/i)) return null;
	return embed('streamable', 'video', id, `https://streamable.com/e/${id}?${query({ autoplay: 1 })}`);
};

const tiktok = (url: URL): MediaEmbed | null => {
	const parts = segments(url);
	if (host(url) !== 'tiktok.com') return null;
	const index = parts.findIndex((part) => part === 'video' || part === 'photo');
	const id = index >= 0 ? parts[index + 1] : parts[0] === 'embed' ? parts[parts.length - 1] : undefined;
	if (!matches(id, /^\d{8,25}$/)) return null;
	return embed('tiktok', 'video', id, `https://www.tiktok.com/player/v1/${id}?${query({ autoplay: 1, rel: 0 })}`, { aspectRatio: 9 / 16 });
};

const instagram = (url: URL): MediaEmbed | null => {
	const parts = segments(url);
	if (host(url) !== 'instagram.com') return null;
	// /p/CODE, /reel/CODE, /reels/CODE, /tv/CODE, also /username/p/CODE
	const index = parts.findIndex((part) => ['p', 'reel', 'reels', 'tv'].includes(part));
	if (index < 0 || index > 1) return null;
	const code = parts[index + 1];
	if (!matches(code, /^[A-Za-z0-9_-]{5,40}$/)) return null;
	const type = parts[index] === 'p' ? 'p' : parts[index] === 'tv' ? 'tv' : 'reel';
	return embed('instagram', 'post', code, `https://www.instagram.com/${type}/${code}/embed/captioned/`, { aspectRatio: 4 / 5, height: 560, resizes: true });
};

const x = (url: URL): MediaEmbed | null => {
	const name = host(url);
	const parts = segments(url);
	if (!['x.com', 'twitter.com', 'mobile.twitter.com', 'mobile.x.com'].includes(name)) return null;
	const index = parts.findIndex((part) => part === 'status' || part === 'statuses');
	const id = index >= 1 ? parts[index + 1] : undefined;
	if (!matches(id, /^\d{5,25}$/)) return null;
	return embed('x', 'post', id, `https://platform.twitter.com/embed/Tweet.html?${query({ id, dnt: 'true' })}`, { aspectRatio: 1, height: 420, resizes: true });
};

const SPOTIFY_TYPES = new Set(['track', 'album', 'playlist', 'episode', 'show', 'artist']);
const spotify = (url: URL): MediaEmbed | null => {
	if (host(url) !== 'open.spotify.com') return null;
	const parts = segments(url).filter((part) => !/^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(part) && part !== 'embed');
	const [type, id] = parts;
	if (!SPOTIFY_TYPES.has(type) || !matches(id, /^[A-Za-z0-9]{10,40}$/)) return null;
	const compact = type === 'track' || type === 'episode';
	return embed('spotify', 'audio', `${type}/${id}`, `https://open.spotify.com/embed/${type}/${id}`, { height: compact ? 152 : 352 });
};

const soundcloud = (url: URL): MediaEmbed | null => {
	if (host(url) !== 'soundcloud.com') return null;
	const parts = segments(url);
	const slug = /^[A-Za-z0-9_-]{1,120}$/;
	if (parts.length < 2 || parts.length > 3 || !parts.every((part) => slug.test(part))) return null;
	if (['you', 'discover', 'search', 'stream', 'upload', 'pages', 'settings'].includes(parts[0])) return null;
	if (parts.length === 3 && parts[1] !== 'sets') return null;
	const canonical = `https://soundcloud.com/${parts.join('/')}`;
	const set = parts[1] === 'sets';
	return embed(
		'soundcloud',
		'audio',
		parts.join('/'),
		`https://w.soundcloud.com/player/?${query({ url: canonical, auto_play: 'true', visual: 'false', show_comments: 'false' })}`,
		{ height: set ? 450 : 166 }
	);
};

const facebook = (url: URL): MediaEmbed | null => {
	const name = host(url);
	const parts = segments(url);
	if (name !== 'facebook.com' && name !== 'fb.watch') return null;
	let canonical: string | null = null;
	let id: string | undefined;
	let vertical = false;
	if (name === 'fb.watch' && matches(parts[0], /^[A-Za-z0-9_-]{4,40}$/)) {
		id = parts[0];
		canonical = `https://fb.watch/${id}/`;
	} else if (parts[0] === 'watch' && matches(url.searchParams.get('v'), /^\d{5,25}$/)) {
		id = url.searchParams.get('v')!;
		canonical = `https://www.facebook.com/watch/?v=${id}`;
	} else if (parts[0] === 'reel' && matches(parts[1], /^\d{5,25}$/)) {
		id = parts[1];
		vertical = true;
		canonical = `https://www.facebook.com/reel/${id}`;
	} else if (parts[1] === 'videos' && matches(parts[parts.length - 1], /^\d{5,25}$/) && matches(parts[0], /^[A-Za-z0-9.]{1,80}$/)) {
		id = parts[parts.length - 1];
		canonical = `https://www.facebook.com/${parts[0]}/videos/${id}/`;
	}
	if (!id || !canonical) return null;
	return embed(
		'facebook',
		'video',
		id,
		`https://www.facebook.com/plugins/video.php?${query({ href: canonical, show_text: 'false', autoplay: 'true' })}`,
		{ aspectRatio: vertical ? 9 / 16 : 16 / 9 }
	);
};

const PROVIDERS: Array<(url: URL, options: MediaEmbedOptions) => MediaEmbed | null> = [
	youtube,
	vimeo,
	dailymotion,
	loom,
	twitch,
	streamable,
	tiktok,
	instagram,
	x,
	spotify,
	soundcloud,
	facebook
];

/** The inline player for a link, or null when the link is not a known media URL. */
export const parseMediaEmbed = (raw: unknown, options: MediaEmbedOptions = {}): MediaEmbed | null => {
	if (typeof raw !== 'string') return null;
	const url = parse(raw);
	if (!url) return null;
	for (const provider of PROVIDERS) {
		const result = provider(url, options);
		if (result) return result;
	}
	return null;
};

export const isMediaUrl = (raw: unknown) => parseMediaEmbed(raw) !== null;

/** A stable key for "is this the same link?" — ignores protocol, `www.`, a
 * trailing slash, tracking parameters and the fragment. */
export const previewUrlKey = (raw: unknown): string | null => {
	const url = parse(typeof raw === 'string' ? raw : '');
	if (!url) return null;
	const media = parseMediaEmbed(url.href);
	if (media) return `${media.provider}:${media.id}`;
	for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|igsh$|igshid$|si$|ref_src$)/i.test(key)) url.searchParams.delete(key);
	const search = url.searchParams.toString();
	return `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${search ? `?${search}` : ''}`;
};

/** Display host for a link: "instagram.com". */
export const previewUrlHost = (raw: unknown): string => {
	const url = parse(typeof raw === 'string' ? raw : '');
	return url ? url.hostname.toLowerCase().replace(/^www\./, '') : '';
};

// ————— URLs inside text —————

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`]+/gi;
const TRAILING = /[.,;:!?'"”’»]+$/;

/** Trim sentence punctuation and unbalanced closing brackets from a URL found in prose. */
const trimUrlMatch = (value: string): string => {
	let url = value;
	for (;;) {
		const before = url;
		url = url.replace(TRAILING, '');
		for (const [open, close] of [
			['(', ')'],
			['[', ']'],
			['{', '}']
		]) {
			if (url.endsWith(close) && url.split(open).length < url.split(close).length) url = url.slice(0, -1);
		}
		if (url === before) return url;
	}
};

export type UrlMatch = { url: string; start: number; end: number };

/** Every http(s) URL in plain text, with its [start, end) offsets. */
export const findUrlsInText = (text: string): UrlMatch[] => {
	const found: UrlMatch[] = [];
	for (const match of text.matchAll(URL_IN_TEXT)) {
		const url = trimUrlMatch(match[0]);
		const start = match.index ?? 0;
		if (normalizePreviewUrl(url)) found.push({ url, start, end: start + url.length });
	}
	return found;
};
