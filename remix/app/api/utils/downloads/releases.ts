// The public downloads catalog behind GET /api/v1/downloads and /downloads.
//
// Release lists change after every deploy, so they are read from the GitHub
// releases API at request time, reduced to the products and fields the page
// draws, and cached (in this instance and in the shared CDN cache). Download
// links point straight at the GitHub release assets; nothing is proxied.
//
// The product list is the honest inventory of what Thingtime ships. A product
// with no public build stays listed as unavailable, with no link, so the page
// never shows a fake download.

export const DOWNLOADS_REPOSITORY = 'lopugit/thingtime';
const RELEASES_URL = `https://api.github.com/repos/${DOWNLOADS_REPOSITORY}/releases`;
const PAGE_SIZE = 100;
const MEMORY_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

export const DOWNLOAD_PLATFORMS = [
	{ id: 'macos', label: 'macOS' },
	{ id: 'windows', label: 'Windows' },
	{ id: 'linux', label: 'Linux' },
	{ id: 'ios', label: 'iOS and iPadOS' },
	{ id: 'android', label: 'Android' },
	{ id: 'browser', label: 'Browser and extensions' },
	{ id: 'developer', label: 'Developer tools' }
] as const;

export type DownloadPlatformId = (typeof DOWNLOAD_PLATFORMS)[number]['id'];

type ProductSource = { tagPrefixes: string[]; asset: RegExp };

type ProductDefinition = {
	id: string;
	name: string;
	platform: DownloadPlatformId;
	summary: string;
	requirements?: string;
	install?: string[];
	/** Published on GitHub releases: the versions come from there. */
	source?: ProductSource;
	/** Not a download, but a real place to start (docs, a hosted service). */
	link?: { label: string; url: string };
	/** Why there is no public build yet. Shown instead of a button. */
	unavailable?: string;
};

const MAC_REQUIREMENTS = 'macOS 14 or later on a Mac with Apple silicon (M1 or newer).';

export const DOWNLOAD_PRODUCTS: readonly ProductDefinition[] = [
	{
		id: 'thingtime-desktop',
		name: 'Thingtime Desktop',
		platform: 'macos',
		summary: 'The full Thingtime app for your Mac, with Lopu, files, passwords and sync. Updates itself when you quit it.',
		requirements: MAC_REQUIREMENTS,
		install: [
			'Click Download. The file is large (about 350 MB), so it can take a few minutes.',
			'Open the downloaded file from your Downloads folder.',
			'Drag Thingtime into the Applications folder.',
			'Open Thingtime from Applications. If your Mac asks whether to open an app downloaded from the internet, click Open.'
		],
		source: { tagPrefixes: ['electron-v'], asset: /^Thingtime-Electron-App-Release-.+\.(?:dmg|zip)$/ }
	},
	{
		id: 'thingtime-recovery',
		name: 'Thingtime Recovery',
		platform: 'macos',
		summary: 'A small guided installer for the Thingtime Mac apps. It downloads, checks and installs Thingtime Desktop, Commander or Widgets, and can put back an earlier version.',
		requirements: MAC_REQUIREMENTS,
		install: [
			'Click Download and open the downloaded zip file.',
			'Drag Thingtime Recovery into the Applications folder and open it.',
			'Choose the app you want, then click Download & install.'
		],
		source: { tagPrefixes: ['electron-v', 'commander-v', 'widgets-v'], asset: /^Thingtime-Recovery-App-Release-.+\.zip$/ }
	},
	{
		id: 'commander',
		name: 'Commander',
		platform: 'macos',
		summary: 'A keyboard launcher for your Mac: open apps, files and things in a few keystrokes.',
		requirements: MAC_REQUIREMENTS,
		install: ['Click Download and open the downloaded zip file.', 'Drag Commander into the Applications folder and open it.'],
		source: { tagPrefixes: ['commander-v'], asset: /^Commander-App-Release-.+\.zip$/ }
	},
	{
		id: 'thingtime-widgets',
		name: 'Thingtime Widgets',
		platform: 'macos',
		summary: 'Thingtime widgets for the macOS desktop and Notification Centre.',
		requirements: MAC_REQUIREMENTS,
		install: [
			'Click Download and open the downloaded zip file.',
			'Drag Thingtime Widgets into the Applications folder and open it once.',
			'Right-click the desktop, choose Edit Widgets and add a Thingtime widget.'
		],
		source: { tagPrefixes: ['widgets-v'], asset: /^Thingtime-Widgets-App-Release-.+\.zip$/ }
	},
	{
		id: 'thingtime-desktop-windows',
		name: 'Thingtime Desktop for Windows',
		platform: 'windows',
		summary: 'Thingtime Desktop for Windows PCs.',
		unavailable: 'Not available yet. Windows builds exist for testing only; there is no signed public installer.'
	},
	{
		id: 'thingtime-desktop-linux',
		name: 'Thingtime Desktop for Linux',
		platform: 'linux',
		summary: 'Thingtime Desktop for Linux, including the native password agent.',
		unavailable: 'Not available yet. Linux builds exist for testing only; there is no public package.'
	},
	{
		id: 'thingtime-ios',
		name: 'Thingtime for iPhone and iPad',
		platform: 'ios',
		summary: 'Thingtime on your iPhone and iPad, with share, widgets and Apple Watch support.',
		unavailable: 'Not available yet. The app is in private TestFlight testing and is not on the App Store.'
	},
	{
		id: 'thingtime-android',
		name: 'Thingtime for Android',
		platform: 'android',
		summary: 'Thingtime on Android phones and tablets.',
		unavailable: 'Not available yet. There is no Play Store release or signed public APK.'
	},
	{
		id: 'thingtime-web',
		name: 'Thingtime on the web',
		platform: 'browser',
		summary: 'Works in any modern browser on any computer, phone or tablet. Nothing to install.',
		link: { label: 'Open Thingtime', url: '/' }
	},
	{
		id: 'thingtime-browser-extension',
		name: 'Thingtime browser extension',
		platform: 'browser',
		summary: 'Passkeys and passwords from your Thingtime vault in Chrome.',
		unavailable: 'Not available yet. It is not in the Chrome Web Store.'
	},
	{
		id: 'thingtime-api',
		name: 'Thingtime API',
		platform: 'developer',
		summary: 'The REST API (v1), with a capability manifest and reference docs.',
		link: { label: 'Read the API docs', url: '/docs/api' }
	},
	{
		id: 'thingtime-mcp',
		name: 'Thingtime MCP',
		platform: 'developer',
		summary: 'Connect Claude, ChatGPT and other AI apps to your Thingtime account.',
		link: { label: 'Set up MCP', url: '/docs/mcp' }
	},
	{
		id: 'thingtime-raycast',
		name: 'Raycast extension',
		platform: 'developer',
		summary: 'Search and open things from Raycast on macOS.',
		unavailable: 'Not available yet. It is not in the Raycast Store.'
	}
];

export type DownloadAsset = {
	name: string;
	/** File type the visitor downloads: dmg, zip and so on. */
	kind: string;
	size: number;
	/** Human readable, for example "Apple silicon". Null when the name does not say. */
	architecture: string | null;
	url: string;
};

export type DownloadVersion = {
	version: string;
	tag: string;
	publishedAt: string;
	commit: string | null;
	releaseUrl: string;
	assets: DownloadAsset[];
};

export type DownloadProduct = {
	id: string;
	name: string;
	platform: DownloadPlatformId;
	summary: string;
	requirements: string | null;
	install: string[];
	status: 'available' | 'link' | 'unavailable';
	unavailableReason: string | null;
	link: { label: string; url: string } | null;
	versions: DownloadVersion[];
};

export type DownloadsCatalog = {
	ok: true;
	repository: string;
	fetchedAt: string;
	platforms: { id: DownloadPlatformId; label: string }[];
	products: DownloadProduct[];
};

export type GithubRelease = {
	tag_name?: string;
	html_url?: string;
	published_at?: string | null;
	target_commitish?: string;
	body?: string | null;
	draft?: boolean;
	prerelease?: boolean;
	assets?: { name?: string; size?: number; browser_download_url?: string }[];
};

const SHA = /^[0-9a-f]{40}$/;

const architectureOf = (name: string): string | null => {
	if (/arm64|aarch64/i.test(name)) return 'Apple silicon';
	if (/x64|x86_64|amd64/i.test(name)) return 'Intel';
	if (/universal/i.test(name)) return 'Universal';
	return null;
};

const commitOf = (release: GithubRelease): string | null => {
	if (release.target_commitish && SHA.test(release.target_commitish)) return release.target_commitish;
	return release.body?.match(/Commit: `([0-9a-f]{40})`/)?.[1] ?? null;
};

const versionFor = (release: GithubRelease, source: ProductSource): DownloadVersion | null => {
	const tag = release.tag_name ?? '';
	const prefix = source.tagPrefixes.find((candidate) => tag.startsWith(candidate));
	if (!prefix || release.draft || release.prerelease || !release.published_at) return null;
	const assets = (release.assets ?? [])
		.filter((asset) => asset.name && source.asset.test(asset.name) && asset.browser_download_url?.startsWith('https://github.com/'))
		.map((asset) => ({
			name: asset.name!,
			kind: asset.name!.split('.').pop()!.toLowerCase(),
			size: Number(asset.size) || 0,
			architecture: architectureOf(asset.name!),
			url: asset.browser_download_url!
		}))
		// The disk image first: it is the simplest install for most people.
		.sort((a, b) => Number(b.kind === 'dmg') - Number(a.kind === 'dmg'));
	if (!assets.length) return null;
	return {
		version: tag.slice(prefix.length),
		tag,
		publishedAt: release.published_at,
		commit: commitOf(release),
		releaseUrl: release.html_url ?? `https://github.com/${DOWNLOADS_REPOSITORY}/releases/tag/${encodeURIComponent(tag)}`,
		assets
	};
};

/** Pure: reduces raw GitHub releases to the public catalog. Newest version first. */
export const buildDownloadsCatalog = (releases: GithubRelease[], fetchedAt = new Date().toISOString()): DownloadsCatalog => ({
	ok: true,
	repository: DOWNLOADS_REPOSITORY,
	fetchedAt,
	platforms: DOWNLOAD_PLATFORMS.map((platform) => ({ ...platform })),
	products: DOWNLOAD_PRODUCTS.map((product) => {
		const versions = product.source
			? releases
					.map((release) => versionFor(release, product.source!))
					.filter((version): version is DownloadVersion => Boolean(version))
					.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
			: [];
		const status: DownloadProduct['status'] = versions.length ? 'available' : product.link ? 'link' : 'unavailable';
		return {
			id: product.id,
			name: product.name,
			platform: product.platform,
			summary: product.summary,
			requirements: product.requirements ?? null,
			install: product.install ?? [],
			status,
			unavailableReason: status === 'unavailable' ? product.unavailable ?? 'Not available yet.' : null,
			link: product.link ?? null,
			versions
		};
	})
});

const fetchReleasePage = async (page: number, fetcher: typeof fetch): Promise<GithubRelease[]> => {
	const response = await fetcher(`${RELEASES_URL}?per_page=${PAGE_SIZE}&page=${page}`, {
		headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'thingtime-downloads', 'X-GitHub-Api-Version': '2022-11-28' },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`GitHub releases responded ${response.status}`);
	const body = await response.json();
	if (!Array.isArray(body)) throw new Error('GitHub releases returned an unexpected body');
	return body;
};

/** Every release, page by page. Stops at the first short page. */
export const fetchAllReleases = async (fetcher: typeof fetch = fetch): Promise<GithubRelease[]> => {
	const releases: GithubRelease[] = [];
	for (let page = 1; ; page += 1) {
		const batch = await fetchReleasePage(page, fetcher);
		releases.push(...batch);
		if (batch.length < PAGE_SIZE) return releases;
	}
};

let memory: { at: number; catalog: DownloadsCatalog } | null = null;
let inflight: Promise<DownloadsCatalog> | null = null;

/**
 * The catalog, from this instance's memory when fresh. Concurrent requests
 * share one GitHub fetch. When GitHub fails, a previously fetched catalog is
 * served (stale) rather than an error.
 */
export const getDownloadsCatalog = async (fetcher: typeof fetch = fetch, now = Date.now()): Promise<{ catalog: DownloadsCatalog; stale: boolean }> => {
	if (memory && now - memory.at < MEMORY_TTL_MS) return { catalog: memory.catalog, stale: false };
	inflight ??= fetchAllReleases(fetcher)
		.then((releases) => {
			const catalog = buildDownloadsCatalog(releases);
			memory = { at: Date.now(), catalog };
			return catalog;
		})
		.finally(() => {
			inflight = null;
		});
	try {
		return { catalog: await inflight, stale: false };
	} catch (error) {
		if (memory) return { catalog: memory.catalog, stale: true };
		throw error;
	}
};

/** Test hook: forget the in-memory catalog. */
export const resetDownloadsCatalogCache = () => {
	memory = null;
	inflight = null;
};
