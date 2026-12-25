import type { WebpageBlock } from '../../components/Builder/webpageBlocks';
import type { ShellNavDocument } from '../../components/Shell/shellNavDocument';

// The Thingtime app's layout: the page document the root (root.tsx) draws.
// Every region is a native block (`type: 'native'`) naming one entry of the
// region registry (AppLayoutHost.tsx), so the layout is Builder data: its
// order is the blocks' order, and a frame region (the page frame) holds its
// regions as child blocks. A viewer who installs the Thingtime app gets this
// layout as their page `thingtime-app`, where each region can be selected and
// moved; native blocks cannot be deleted or duplicated in the Builder, so a
// saved layout keeps every region. Builder blocks added beside the regions
// draw in place.
//
// Keep this module free of heavy imports: the Thingtime app suite and the
// Builder read it.

/** Region keys and their names, in the built-in order. A frame holds the
 * regions listed under it. The registry in components/Shell/AppLayoutHost.tsx is typed
 * against these keys, so a region cannot be added here without code. */
export const APP_REGIONS = {
	timeline: 'Timeline host',
	'replica-sync': 'Offline copies',
	'share-preview': 'Share previews',
	'url-names': 'URL names',
	'notice-mutes': 'Notifications turned off',
	'copy-app': 'Copy an app',
	'visual-settings': 'Visual settings',
	'browser-extension': 'Browser extension bridge',
	'lopu-page-tracker': 'Lopu page tracker',
	theme: 'Theme',
	'lopu-position': 'Lopu position',
	'nav-variant': 'Navigation style',
	'interface-sync': 'Interface sync',
	'electron-bridge': 'Desktop app bridge',
	'device-presence': 'Device presence',
	'native-sync': 'File sync',
	'sync-startup-notice': 'File sync notice',
	'remote-sync': 'Remote file sync',
	'native-bridge': 'Mobile app bridge',
	shell: 'App shell',
	devkit: 'DevKit',
	nav: 'Navigation',
	'page-scroll': 'Page scroll area',
	main: 'Page frame',
	page: 'Page',
	footer: 'Footer',
	drawer: 'Drawer',
	lopu: 'Lopu',
	'messenger-notifications': 'Message notifications',
	mentions: 'Mention suggestions',
	'watch-approvals': 'Watch approvals',
	'auto-login': 'Continue-as suggestions',
	confetti: 'Confetti',
	'easter-eggs': 'Easter eggs',
	'scroll-restoration': 'Scroll restoration',
	analytics: 'Analytics'
} as const;

export type AppRegionKey = keyof typeof APP_REGIONS;
export const APP_REGION_KEYS = Object.keys(APP_REGIONS) as AppRegionKey[];

const isAppRegionKey = (key: unknown): key is AppRegionKey => typeof key === 'string' && Object.prototype.hasOwnProperty.call(APP_REGIONS, key);

// The frames and what they hold, as built in.
const FRAMES: Partial<Record<AppRegionKey, AppRegionKey[]>> = {
	shell: ['devkit', 'nav', 'page-scroll', 'drawer'],
	'page-scroll': ['main'],
	main: ['page', 'footer']
};

/** The built-in layout's blocks; `id` names each block (suites prefix it). */
const regionId = (name: string) => `app-${name}`;

export const appLayoutBlocks = (id: (name: string) => string = regionId): WebpageBlock[] => {
	const inFrame = new Set(Object.values(FRAMES).flat());
	const block = (key: AppRegionKey): WebpageBlock => {
		const children = FRAMES[key];
		return { id: id(key), type: 'native', native: key, ...(children ? { children: children.map(block) } : {}) } as WebpageBlock;
	};
	return APP_REGION_KEYS.filter((key) => !inFrame.has(key)).map(block);
};

export const APP_LAYOUT_PAGE_KEY = 'thingtime-app';
export const appLayoutDocumentCacheKey = (viewerId: string, dataPlane: string): string => `tt-shell-app:${dataPlane}:${viewerId}`;

/** The built-in layout as a page document: the first frame needs no request. */
export const BUILT_IN_APP_LAYOUT: ShellNavDocument = Object.freeze({ pageId: null, blocks: appLayoutBlocks(), componentsByRef: {} });

/** The region keys a layout draws, in order (frames before their regions). */
export const appLayoutRegions = (blocks: readonly WebpageBlock[]): string[] =>
	blocks.flatMap((block) => [...(block.type === 'native' && block.native ? [block.native] : []), ...appLayoutRegions(block.children || [])]);

// Where each region sits in the built-in layout: its frame (null = the top
// level) and that frame's regions in order.
const BUILT_IN_PLACES = new Map<AppRegionKey, { frame: AppRegionKey | null; siblings: AppRegionKey[] }>();
{
	const inFrame = new Set(Object.values(FRAMES).flat());
	const top = APP_REGION_KEYS.filter((key) => !inFrame.has(key));
	for (const key of top) BUILT_IN_PLACES.set(key, { frame: null, siblings: top });
	for (const [frame, children] of Object.entries(FRAMES) as [AppRegionKey, AppRegionKey[]][]) for (const key of children) BUILT_IN_PLACES.set(key, { frame, siblings: children });
}

// The list holding a region's block, and its index there.
const findRegion = (blocks: WebpageBlock[], key: string): { list: WebpageBlock[]; index: number } | null => {
	for (let index = 0; index < blocks.length; index += 1) {
		const block = blocks[index];
		if (block.type === 'native' && block.native === key) return { list: blocks, index };
		const inside = block.children ? findRegion(block.children, key) : null;
		if (inside) return inside;
	}
	return null;
};

// Put a region the saved copy lacks (a newer build added it) where the
// built-in layout has it: after its nearest earlier neighbour, else before its
// nearest later one, else at the end of its frame, else at the end. The
// viewer's own order of everything else is kept.
const insertRegion = (blocks: WebpageBlock[], key: AppRegionKey): void => {
	const place = BUILT_IN_PLACES.get(key)!;
	const block = { id: regionId(key), type: 'native', native: key, ...(FRAMES[key] ? { children: [] } : {}) } as WebpageBlock;
	const at = place.siblings.indexOf(key);
	for (const before of place.siblings.slice(0, at).reverse()) {
		const found = findRegion(blocks, before);
		if (found) return void found.list.splice(found.index + 1, 0, block);
	}
	for (const after of place.siblings.slice(at + 1)) {
		const found = findRegion(blocks, after);
		if (found) return void found.list.splice(found.index, 0, block);
	}
	const frame = place.frame ? findRegion(blocks, place.frame) : null;
	if (frame) return void ((frame.list[frame.index].children ||= []).push(block));
	blocks.push(block);
};

/** A saved layout, drawn when every region it names is known and appears at
 * most once. A region it lacks (a newer build added one, an edited copy
 * dropped one) is put back in its built-in place and everything else keeps the
 * viewer's order; the Builder's newer-version note and Reset still apply. A
 * repeated or unknown region gives null and the built-in layout draws instead,
 * so the app never loses its page, its navigation or a host. Its regions take
 * their built-in ids: React keys blocks by id, so switching between this
 * layout and the built-in one keeps every region (and its state) mounted. */
export const acceptAppLayout = (document: ShellNavDocument): ShellNavDocument | null => {
	if (document === BUILT_IN_APP_LAYOUT) return document;
	const regions = appLayoutRegions(document.blocks);
	if (!regions.every(isAppRegionKey) || new Set(regions).size !== regions.length) return null;
	const regionIds = new Set(APP_REGION_KEYS.map(regionId));
	let clash = false;
	const canonical = (blocks: readonly WebpageBlock[]): WebpageBlock[] =>
		blocks.map((block) => {
			const children = block.children && canonical(block.children);
			const next = children ? { ...block, children } : { ...block };
			if (block.type === 'native' && block.native) return { ...next, id: regionId(block.native) };
			// A block of the viewer's own may not take a region's id.
			if (regionIds.has(block.id)) clash = true;
			return next;
		});
	const blocks = canonical(document.blocks);
	if (clash) return null;
	const present = new Set(regions);
	for (const key of APP_REGION_KEYS) if (!present.has(key)) insertRegion(blocks, key);
	return { ...document, blocks };
};

/** The Builder opens a viewer's saved app layout page with the same repair the
 * app draws, so what they edit matches what they see; it is written only when
 * they save. Null for other pages, when nothing is missing, or when the copy
 * repeats or invents a region (the app draws the built-in layout then). */
export const repairAppLayoutBlocks = (crystal: { pageKey?: unknown; blocks?: unknown } | null | undefined): { blocks: WebpageBlock[]; added: AppRegionKey[] } | null => {
	if (crystal?.pageKey !== APP_LAYOUT_PAGE_KEY || !Array.isArray(crystal.blocks)) return null;
	const regions = appLayoutRegions(crystal.blocks);
	const present = new Set(regions);
	const added = APP_REGION_KEYS.filter((key) => !present.has(key));
	if (!added.length || !regions.every(isAppRegionKey) || present.size !== regions.length) return null;
	const blocks = structuredClone(crystal.blocks) as WebpageBlock[];
	for (const key of added) insertRegion(blocks, key);
	return { blocks, added };
};
