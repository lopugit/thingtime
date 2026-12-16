import assert from 'node:assert/strict';
import { test } from 'node:test';

import { THINGTIME_NAV_VARIANTS } from '~/schemas/thingtimeApp/navComponents';
import { acceptResolvedNav, defaultNavDocument, navComponentRef, navDocumentCacheKey } from './shellNavDocument';

test('the default document is one Component block over the code-defined navbar', () => {
	for (const variant of THINGTIME_NAV_VARIANTS) {
		const document = defaultNavDocument(variant);
		const ref = navComponentRef(variant);
		assert.equal(document.pageId, null);
		assert.equal(document.blocks.length, 1);
		assert.equal(document.blocks[0].type, 'component');
		assert.equal((document.blocks[0] as { component?: string }).component, ref);
		assert.ok(document.componentsByRef[ref]?.crystal?.render, variant);
	}
});

const resolved = (overrides: Record<string, unknown> = {}, page: Record<string, unknown> = {}) => ({
	source: 'user' as const,
	componentsByRef: {},
	page: { id: 'page-1', author: { id: 'viewer' }, crystal: { pageKey: 'thingtime-nav-halo', blocks: [{ id: 'a', type: 'component' }] }, ...page },
	...overrides
});

test("only the viewer's own copy of that navbar replaces the default", () => {
	assert.equal(acceptResolvedNav(resolved(), 'viewer', 'thingtime-nav-halo')?.pageId, 'page-1');
	// The system-seeded copy or another person's shared page.
	assert.equal(acceptResolvedNav(resolved({ source: 'system' }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(resolved({}, { author: { id: 'someone-else' } }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(resolved({}, { author: null }), 'viewer', 'thingtime-nav-halo'), null);
	// A different page that happened to match the id.
	assert.equal(acceptResolvedNav(resolved(), 'viewer', 'thingtime-nav-orbit'), null);
	assert.equal(acceptResolvedNav(resolved({}, { executionHeld: true }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(resolved({}, { crystal: { pageKey: 'thingtime-nav-halo' } }), 'viewer', 'thingtime-nav-halo'), null);
	assert.equal(acceptResolvedNav(null, 'viewer', 'thingtime-nav-halo'), null);
});

test('cached copies are keyed by data plane, viewer and style', () => {
	assert.notEqual(navDocumentCacheKey('a', 'home', 'halo'), navDocumentCacheKey('b', 'home', 'halo'));
	assert.notEqual(navDocumentCacheKey('a', 'home', 'halo'), navDocumentCacheKey('a', 'eu', 'halo'));
	assert.notEqual(navDocumentCacheKey('a', 'home', 'halo'), navDocumentCacheKey('a', 'home', 'orbit'));
});
