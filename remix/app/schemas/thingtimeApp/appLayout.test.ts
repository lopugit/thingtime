import assert from 'node:assert/strict';
import test from 'node:test';

import type { WebpageBlock } from '../../components/Builder/webpageBlocks';
import { canAddBlockChildren, moveBlockRelative } from '../../components/Builder/webpageBlocks';
import { thingtimeSuite } from '../appSuites/thingtime';
import { sanitizeWebpageBlocks } from '../registry';
import { APP_LAYOUT_PAGE_KEY, APP_REGION_KEYS, BUILT_IN_APP_LAYOUT, acceptAppLayout, appLayoutBlocks, appLayoutRegions, repairAppLayoutBlocks } from './appLayout';

const document = (blocks: WebpageBlock[]) => ({ pageId: 'saved-page', blocks, componentsByRef: {} });
const find = (blocks: readonly WebpageBlock[], native: string): WebpageBlock | undefined => {
	for (const block of blocks) {
		if (block.native === native) return block;
		const inner = find(block.children || [], native);
		if (inner) return inner;
	}
	return undefined;
};

test('the built-in layout draws every region exactly once', () => {
	const regions = appLayoutRegions(BUILT_IN_APP_LAYOUT.blocks);
	assert.deepEqual([...regions].sort(), [...APP_REGION_KEYS].sort());
	assert.equal(new Set(regions).size, regions.length);
	assert.ok(BUILT_IN_APP_LAYOUT.blocks.every((block) => block.type === 'native'));
});

test('the built-in layout nests the page the way root.tsx did', () => {
	const blocks = BUILT_IN_APP_LAYOUT.blocks;
	const names = (block: WebpageBlock | undefined) => (block?.children || []).map((child) => child.native);
	assert.deepEqual(names(find(blocks, 'shell')), ['devkit', 'nav', 'page-scroll', 'drawer']);
	assert.deepEqual(names(find(blocks, 'page-scroll')), ['main']);
	assert.deepEqual(names(find(blocks, 'main')), ['page', 'footer']);
	// Hosts before the shell, the floating hosts after it, as before.
	const top = blocks.map((block) => block.native);
	assert.ok(top.indexOf('theme') < top.indexOf('shell'));
	assert.ok(top.indexOf('lopu') > top.indexOf('shell'));
	assert.equal(top.at(-1), 'analytics');
});

test('a saved layout keeps its frames through the server block check', () => {
	const checked = sanitizeWebpageBlocks(appLayoutBlocks());
	assert.equal(checked.ok, true);
	assert.deepEqual(checked.ok && checked.blocks, appLayoutBlocks());
	// Native children are validated like any other block list.
	const bad = sanitizeWebpageBlocks([{ id: 'app-shell', type: 'native', native: 'shell', children: 'nav' }]);
	assert.equal(bad.ok, false);
	const unsafe = sanitizeWebpageBlocks([{ id: 'app-shell', type: 'native', native: 'shell', children: [{ id: 'x', type: 'native', native: 'Not A Key' }] }]);
	assert.equal(unsafe.ok, false);
});

test('a saved layout that moves regions is used', () => {
	const moved = moveBlockRelative(appLayoutBlocks(), 'app-nav', -1);
	assert.deepEqual(find(moved, 'shell')?.children?.map((child) => child.native), ['nav', 'devkit', 'page-scroll', 'drawer']);
	assert.deepEqual(acceptAppLayout(document(moved))?.blocks, moved);
	// Blocks of the viewer's own beside the regions are kept.
	const extra = document([{ id: 'banner', type: 'text', text: 'Hello' } as WebpageBlock, ...moved]);
	assert.deepEqual(acceptAppLayout(extra)?.blocks, extra.blocks);
});

test('regions of an installed copy take their built-in ids, so switching layouts keeps them mounted', () => {
	// The Thingtime app installs the layout with page-scoped block ids.
	const installed = document(moveBlockRelative(appLayoutBlocks((name) => `app-thingtime-app-${name}`), 'app-thingtime-app-nav', 1));
	const accepted = acceptAppLayout(installed);
	assert.ok(accepted);
	assert.deepEqual(find(accepted.blocks, 'shell')?.children?.map((child) => child.id), ['app-devkit', 'app-page-scroll', 'app-nav', 'app-drawer']);
	assert.equal(find(accepted.blocks, 'footer')?.id, 'app-footer');
	// A block of the viewer's own that takes a region's id falls back to the built-in layout.
	assert.equal(acceptAppLayout(document([{ id: 'app-nav', type: 'text', text: 'Hi' } as WebpageBlock, ...installed.blocks])), null);
});

const without = (blocks: readonly WebpageBlock[], ...natives: string[]): WebpageBlock[] =>
	blocks.filter((block) => !natives.includes(block.native as string)).map((block) => (block.children ? { ...block, children: without(block.children, ...natives) } : block));

test('a saved layout missing a region draws it in its built-in place and keeps the viewer order', () => {
	// The viewer moved the navigation below the page area; a newer build added `lopu` and `footer`.
	const moved = moveBlockRelative(appLayoutBlocks(), 'app-nav', 1);
	const saved = without(moved, 'lopu', 'footer');
	const repaired = acceptAppLayout(document(saved));
	assert.ok(repaired);
	const regions = appLayoutRegions(repaired.blocks);
	assert.deepEqual([...regions].sort(), [...APP_REGION_KEYS].sort());
	// Every region the viewer arranged keeps its place.
	assert.deepEqual(find(repaired.blocks, 'shell')?.children?.map((child) => child.native), ['devkit', 'page-scroll', 'nav', 'drawer']);
	// The new regions sit where the built-in layout has them, next to the same neighbours.
	assert.deepEqual(regions, appLayoutRegions(moved));
	assert.deepEqual(find(repaired.blocks, 'main')?.children?.map((child) => child.id), ['app-page', 'app-footer']);
	// The saved copy itself is left as it was.
	assert.deepEqual(appLayoutRegions(saved).includes('lopu'), false);
});

test('a missing region goes next to its nearest neighbour wherever the viewer moved it', () => {
	// devkit is gone and nav, its next built-in neighbour, moved after page-scroll: devkit goes just before nav.
	const saved = without(moveBlockRelative(appLayoutBlocks(), 'app-nav', 1), 'devkit');
	assert.deepEqual(find(acceptAppLayout(document(saved))!.blocks, 'shell')?.children?.map((child) => child.native), ['page-scroll', 'devkit', 'nav', 'drawer']);
	// A missing frame comes back inside its own frame, with its missing regions inside it.
	const noMain = acceptAppLayout(document(without(appLayoutBlocks(), 'main', 'page', 'footer')));
	assert.deepEqual(noMain?.blocks, appLayoutBlocks());
});

test('the Builder opens a saved app layout with its missing regions in place, without changing the saved copy', () => {
	const saved = without(moveBlockRelative(appLayoutBlocks((name) => `app-thingtime-app-${name}`), 'app-thingtime-app-nav', 1), 'lopu', 'footer');
	const crystal = { pageKey: APP_LAYOUT_PAGE_KEY, blocks: saved };
	const opened = repairAppLayoutBlocks(crystal);
	assert.ok(opened);
	assert.deepEqual(opened.added, ['footer', 'lopu']);
	// The same places the app draws them in; the viewer's ids and order stay.
	assert.deepEqual(appLayoutRegions(opened.blocks), appLayoutRegions(acceptAppLayout(document(saved))!.blocks));
	assert.equal(find(opened.blocks, 'nav')?.id, 'app-thingtime-app-nav');
	assert.equal(find(opened.blocks, 'lopu')?.id, 'app-lopu');
	assert.equal(appLayoutRegions(crystal.blocks).includes('lopu'), false);
	// Saving the opened blocks gives a copy with nothing left to add.
	assert.equal(repairAppLayoutBlocks({ pageKey: APP_LAYOUT_PAGE_KEY, blocks: opened.blocks }), null);
	// Other pages, complete copies and copies the app would not draw are opened as saved.
	assert.equal(repairAppLayoutBlocks({ pageKey: 'thingtime-thing', blocks: saved }), null);
	assert.equal(repairAppLayoutBlocks({ pageKey: APP_LAYOUT_PAGE_KEY, blocks: appLayoutBlocks() }), null);
	assert.equal(repairAppLayoutBlocks({ pageKey: APP_LAYOUT_PAGE_KEY, blocks: [...saved, { id: 'again', type: 'native', native: 'nav' } as WebpageBlock] }), null);
});

test('a saved layout that repeats or invents a region falls back to the built-in one', () => {
	const blocks = appLayoutBlocks();
	assert.equal(acceptAppLayout(document([...blocks, { id: 'again', type: 'native', native: 'lopu' } as WebpageBlock])), null);
	const invented = blocks.map((block) => (block.native === 'confetti' ? { ...block, native: 'something-else' } : block));
	assert.equal(acceptAppLayout(document(invented)), null);
	assert.equal(acceptAppLayout(BUILT_IN_APP_LAYOUT), BUILT_IN_APP_LAYOUT);
});

test('frames accept blocks added inside them in the Builder; plain natives do not', () => {
	assert.equal(canAddBlockChildren(find(appLayoutBlocks(), 'shell')!), true);
	assert.equal(canAddBlockChildren(find(appLayoutBlocks(), 'nav')!), false);
	assert.equal(canAddBlockChildren({ id: 'status', type: 'native', native: 'status-header' } as WebpageBlock), false);
});

test('the Thingtime app installs the layout as its app page', () => {
	const page = thingtimeSuite.pages.find((candidate) => candidate.key === 'app');
	assert.ok(page);
	const blocks = page.blocks({ id: (name: string) => `thingtime-${name}` } as never, {} as never, thingtimeSuite) as WebpageBlock[];
	assert.deepEqual(appLayoutRegions(blocks), appLayoutRegions(BUILT_IN_APP_LAYOUT.blocks));
	assert.equal(sanitizeWebpageBlocks(blocks).ok, true);
});
