// Which page requests need the server-generated <head>, and which can take the
// static Vite shell straight from the CDN.
//
// Browsers render every screen client-side, so the per-page Open Graph/Twitter
// tags only matter to link unfurlers and crawlers, which do not run JavaScript.
// Sending every browser navigation through the __server function made the page
// shell the largest single source of function invocations (~45K a day in
// November 2026; see NOTES/vercel-cost-reduction-2026-11-25.md). Browsers now get
// the identical static shell with the same no-store headers; everything else,
// including requests with no user-agent, still reaches the social controller.

// Vercel matches a route's header condition against the whole header value,
// so both patterns are anchored over the full user-agent. They behave the same
// under substring matching too.
//
// A real browser engine. Crawlers often claim this prefix too, which is why the
// unfurler pattern below is checked as well.
export const BROWSER_USER_AGENT = '^Mozilla/5\\.0 .*$';

// Link unfurlers, crawlers, preview fetchers and HTTP tools. Listed without
// inline flags so the pattern means the same thing in every regex engine Vercel
// might evaluate it with. A false positive only costs one function call; a false
// negative would give that client a generic card, so the list errs wide.
const UNFURLER_TOKENS = [
	'[Bb]ot', '[Cc]rawl', '[Ss]pider', '[Ss]lurp', '[Pp]review', '[Ee]mbed', '[Ii]framely', '[Uu]nfurl',
	'facebookexternalhit', 'Facebot', 'meta-external', 'WhatsApp', 'Telegram', 'Discord', 'Slack', 'Skype',
	'vkShare', 'Pinterest', 'reddit', 'Tumblr', 'Mastodon', 'Bluesky', 'Cardyb', 'outbrain', '[Qq]uora',
	'Nuzzel', 'Qwantify', 'Flipboard', 'Yandex', 'Baidu', 'DuckDuck', 'Applebot', 'LinkedIn', 'KakaoTalk',
	'Snapchat', 'Viber', 'Line/', 'W3C_Validator', 'Lighthouse', 'Headless', 'Google-', 'Mediapartners',
	'Feedfetcher', 'Feedly', 'ChatGPT', 'GPTBot', 'OAI-', 'Claude', 'Perplexity', 'Bytespider', 'CCBot',
	'ia_archiver', 'curl/', 'Wget', 'python', 'Go-http', 'Java/', 'okhttp', 'axios', 'node-fetch', 'undici'
].join('|');
export const UNFURLER_USER_AGENT = `^.*(?:${UNFURLER_TOKENS}).*$`;

// Paths that name a static file, never a page: anything under Vite's /assets/,
// and a script, stylesheet or source map at the root, under a `_` folder (such
// as /_vercel/) or under a folder of public/. When no such file exists the
// request gets a 404, not the HTML shell. A 200 shell would be parsed as the
// script ("Unexpected token '<'") and could be cached as if it were the file.
// Checked after the filesystem and API routes, before every page shell.
// The extension rule skips page routes that take a name, because usernames
// and slugs may contain dots (/profile/john.js is a profile page).
export const STATIC_FOLDERS = 'branding|demos|docs|downloads|draft-preview|embed|library|pdfjs|platform|sdk|vendor';
export const STATIC_ASSET_PATH = `^/(?:assets/.*|(?:[^/]+|_[^/]*/.*|(?:${STATIC_FOLDERS})/.*)\\.(?:js|mjs|css|map))$`;
export const isStaticAssetPath = (pathname) => new RegExp(STATIC_ASSET_PATH).test(pathname);

// Route conditions that select a browser navigation.
export const browserOnly = {
	has: [{ type: 'header', key: 'user-agent', value: BROWSER_USER_AGENT }],
	missing: [{ type: 'header', key: 'user-agent', value: UNFURLER_USER_AGENT }]
};

// True when a route carries exactly the browser conditions above.
export function isBrowserOnlyRoute(route) {
	return JSON.stringify(route?.has) === JSON.stringify(browserOnly.has) &&
		JSON.stringify(route?.missing) === JSON.stringify(browserOnly.missing);
}

// Mirrors Vercel's evaluation of the two conditions (a whole-value match), for
// tests and probes.
const wholeValue = (pattern) => new RegExp(`^(?:${pattern})$`);
export function isBrowserUserAgent(userAgent) {
	if (typeof userAgent !== 'string') return false;
	return wholeValue(BROWSER_USER_AGENT).test(userAgent) && !wholeValue(UNFURLER_USER_AGENT).test(userAgent);
}
