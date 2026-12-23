import assert from 'node:assert/strict';
import test from 'node:test';

import {
	DEFAULT_BUILDER_NAV_VARIANT,
	DEFAULT_NAV_VARIANT,
	NAV_VARIANTS,
	NAV_VARIANT_CACHE_KEY,
	NAV_VARIANT_LABELS,
	NAV_VARIANT_OPTIONS,
	isBuilderNavVariant,
	isInterfaceMode,
	isNavVariant,
	navVariantChoice,
	navVariantPageKey,
	normalizeNavVariant,
	normalizeProfileLayout,
	readNavVariantCache,
	resolveNavPreference,
	writeNavVariantCache
} from './navVariant';

test('Halo is the default, and Classic and every unknown value fall back to it', () => {
	assert.equal(DEFAULT_NAV_VARIANT, 'halo');
	assert.equal(DEFAULT_BUILDER_NAV_VARIANT, 'halo');
	assert.equal(normalizeNavVariant('classic'), 'halo');
	for (const junk of [undefined, null, '', 'Halo', 'sidebar', 3, {}, ['halo']]) {
		assert.equal(normalizeNavVariant(junk), 'halo');
		assert.equal(isNavVariant(junk), false);
		assert.equal(isInterfaceMode(junk), false);
	}
});

test('every variant has a label, only classic is built in, and only the Builder variants are offered', () => {
	assert.deepEqual([...NAV_VARIANTS], ['classic', 'halo', 'command', 'orbit']);
	for (const variant of NAV_VARIANTS) {
		assert.equal(isNavVariant(variant), true);
		assert.ok(NAV_VARIANT_LABELS[variant].trim().length > 0);
		assert.equal(isBuilderNavVariant(variant), variant !== 'classic');
	}
	assert.deepEqual([...NAV_VARIANT_OPTIONS], ['halo', 'command', 'orbit']);
	for (const variant of NAV_VARIANT_OPTIONS) assert.equal(normalizeNavVariant(variant), variant);
});

test('Builder variants map to the thingtime suite page keys', () => {
	assert.equal(navVariantPageKey('halo'), 'thingtime-nav-halo');
	assert.equal(navVariantPageKey('command'), 'thingtime-nav-command');
	assert.equal(navVariantPageKey('orbit'), 'thingtime-nav-orbit');
});

test('nothing saved, or nothing usable saved, means Builder Thingtime with Halo', () => {
	const halo = { mode: 'builder', variant: 'halo', builderVariant: 'halo' };
	assert.deepEqual(resolveNavPreference(undefined, undefined), halo);
	assert.deepEqual(resolveNavPreference('sideways', 'sidebar'), halo);
	assert.deepEqual(resolveNavPreference(undefined, 'classic'), halo);
	assert.deepEqual(resolveNavPreference('builder', undefined), halo);
	assert.deepEqual(resolveNavPreference('builder', 'classic'), halo);
});

test('a saved Builder style is drawn with or without a saved mode', () => {
	for (const variant of ['halo', 'command', 'orbit'] as const) {
		assert.deepEqual(resolveNavPreference(undefined, variant), { mode: 'builder', variant, builderVariant: variant });
		assert.deepEqual(resolveNavPreference('builder', variant), { mode: 'builder', variant, builderVariant: variant });
	}
});

test('a saved native mode gets Halo, whatever Builder style was stored beside it', () => {
	assert.deepEqual(resolveNavPreference('native', 'orbit'), { mode: 'builder', variant: 'halo', builderVariant: 'halo' });
	assert.deepEqual(resolveNavPreference('native', 'command'), { mode: 'builder', variant: 'halo', builderVariant: 'halo' });
	assert.deepEqual(resolveNavPreference('native', undefined), { mode: 'builder', variant: 'halo', builderVariant: 'halo' });
	assert.deepEqual(resolveNavPreference('native', 'classic'), { mode: 'builder', variant: 'halo', builderVariant: 'halo' });
});

test('choosing a navbar saves that style with builder mode, and Classic saves Halo', () => {
	for (const variant of NAV_VARIANT_OPTIONS) {
		const choice = navVariantChoice(variant);
		assert.deepEqual(choice, { mode: 'builder', builderVariant: variant });
		// What was saved draws the chosen navbar again.
		assert.equal(resolveNavPreference(choice.mode, choice.builderVariant).variant, variant);
	}
	assert.deepEqual(navVariantChoice('classic'), { mode: 'builder', builderVariant: 'halo' });
});

test('the first-paint cache round-trips and normalises a corrupt value', () => {
	assert.equal(readNavVariantCache(), 'halo', 'no window reads the default');
	const store = new Map<string, string>();
	const previous = (globalThis as any).window;
	(globalThis as any).window = {
		localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) }
	};
	try {
		writeNavVariantCache('orbit');
		assert.equal(store.get(NAV_VARIANT_CACHE_KEY), '"orbit"');
		assert.equal(readNavVariantCache(), 'orbit');
		// A device that last drew Classic paints Halo first now.
		store.set(NAV_VARIANT_CACHE_KEY, '"classic"');
		assert.equal(readNavVariantCache(), 'halo');
		store.set(NAV_VARIANT_CACHE_KEY, '"sidebar"');
		assert.equal(readNavVariantCache(), 'halo');
		store.set(NAV_VARIANT_CACHE_KEY, '{not json');
		assert.equal(readNavVariantCache(), 'halo');
	} finally {
		(globalThis as any).window = previous;
	}
});

test("other people's profiles use their layout unless the viewer chose their own", () => {
	for (const value of [undefined, null, 'owner', 'theirs', true]) assert.equal(normalizeProfileLayout(value), 'owner');
	assert.equal(normalizeProfileLayout('mine'), 'mine');
});
