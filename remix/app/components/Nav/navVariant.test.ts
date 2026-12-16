import assert from 'node:assert/strict';
import test from 'node:test';

import {
	DEFAULT_NAV_VARIANT,
	NAV_VARIANTS,
	NAV_VARIANT_CACHE_KEY,
	NAV_VARIANT_LABELS,
	isBuilderNavVariant,
	isNavVariant,
	navVariantPageKey,
	normalizeNavVariant,
	readNavVariantCache,
	writeNavVariantCache
} from './navVariant';

test('classic is the default and every unknown value falls back to it', () => {
	assert.equal(DEFAULT_NAV_VARIANT, 'classic');
	for (const junk of [undefined, null, '', 'Halo', 'sidebar', 3, {}, ['halo']]) {
		assert.equal(normalizeNavVariant(junk), 'classic');
		assert.equal(isNavVariant(junk), false);
	}
});

test('every variant is accepted verbatim, has a label and only classic is built in', () => {
	assert.deepEqual([...NAV_VARIANTS], ['classic', 'halo', 'command', 'orbit']);
	for (const variant of NAV_VARIANTS) {
		assert.equal(normalizeNavVariant(variant), variant);
		assert.ok(NAV_VARIANT_LABELS[variant].trim().length > 0);
		assert.equal(isBuilderNavVariant(variant), variant !== 'classic');
	}
});

test('Builder variants map to the thingtime suite page keys', () => {
	assert.equal(navVariantPageKey('halo'), 'thingtime-nav-halo');
	assert.equal(navVariantPageKey('command'), 'thingtime-nav-command');
	assert.equal(navVariantPageKey('orbit'), 'thingtime-nav-orbit');
});

test('the first-paint cache round-trips and normalises a corrupt value', () => {
	assert.equal(readNavVariantCache(), 'classic', 'no window reads the default');
	const store = new Map<string, string>();
	const previous = (globalThis as any).window;
	(globalThis as any).window = {
		localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) }
	};
	try {
		writeNavVariantCache('orbit');
		assert.equal(store.get(NAV_VARIANT_CACHE_KEY), '"orbit"');
		assert.equal(readNavVariantCache(), 'orbit');
		store.set(NAV_VARIANT_CACHE_KEY, '"sidebar"');
		assert.equal(readNavVariantCache(), 'classic');
		store.set(NAV_VARIANT_CACHE_KEY, '{not json');
		assert.equal(readNavVariantCache(), 'classic');
	} finally {
		(globalThis as any).window = previous;
	}
});
