// Single source of truth for the third-party player documents a link preview
// may load. Shared by the build-time CSP (scripts/csp.mjs → frame-src) and the
// media provider registry (mediaProviders.ts), whose tests prove every
// constructed player URL stays inside this list.
//
// Players load only after the viewer presses play (a click-to-load facade), in
// a sandboxed iframe without top-navigation rights. Embed URLs are always
// rebuilt from a parsed provider ID; a stored or user-supplied iframe URL is
// never rendered.
export const LINK_PREVIEW_FRAME_ORIGINS = Object.freeze([
	'https://www.youtube-nocookie.com',
	'https://player.vimeo.com',
	'https://www.dailymotion.com',
	'https://www.loom.com',
	'https://player.twitch.tv',
	'https://clips.twitch.tv',
	'https://streamable.com',
	'https://www.tiktok.com',
	'https://www.instagram.com',
	'https://platform.twitter.com',
	'https://open.spotify.com',
	'https://w.soundcloud.com',
	'https://www.facebook.com'
]);
