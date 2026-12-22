import assert from 'node:assert/strict';
import test from 'node:test';

import {
	DEFAULT_BUILDER_NAV_VARIANT,
	DEFAULT_NAV_VARIANT,
	NAV_VARIANTS,
	NAV_VARIANT_CACHE_KEY,
	NAV_VARIANT_LABELS,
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

test('classic is the default and every unknown value falls back to it', () => {
	assert.equal(DEFAULT_NAV_VARIANT, 'classic');
	for (const junk of [undefined, null, '', 'Halo', 'sidebar', 3, {}, ['halo']]) {
		assert.equal(normalizeNavVariant(junk), 'classic');
		assert.equal(isNavVariant(junk), false);
		assert.equal(isInterfaceMode(junk), false);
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

test('nothing saved means native Thingtime with the classic navbar', () => {
	assert.deepEqual(resolveNavPreference(undefined, undefined), { mode: 'native', variant: 'classic', builderVariant: 'command' });
	assert.deepEqual(resolveNavPreference('sideways', 'sidebar'), { mode: 'native', variant: 'classic', builderVariant: 'command' });
	assert.deepEqual(resolveNavPreference(undefined, 'classic'), { mode: 'native', variant: 'classic', builderVariant: 'command' });
});

test('a saved Builder style without a saved mode keeps Builder Thingtime', () => {
	for (const variant of ['halo', 'command', 'orbit'] as const) assert.deepEqual(resolveNavPreference(undefined, variant), { mode: 'builder', variant, builderVariant: variant });
});

test('a saved mode wins, and native keeps the remembered Builder style for switching back', () => {
	assert.deepEqual(resolveNavPreference('native', 'orbit'), { mode: 'native', variant: 'classic', builderVariant: 'orbit' });
	assert.deepEqual(resolveNavPreference('builder', 'orbit'), { mode: 'builder', variant: 'orbit', builderVariant: 'orbit' });
});

test('builder mode with no Builder style draws Command', () => {
	assert.equal(DEFAULT_BUILDER_NAV_VARIANT, 'command');
	assert.deepEqual(resolveNavPreference('builder', undefined), { mode: 'builder', variant: 'command', builderVariant: 'command' });
	assert.deepEqual(resolveNavPreference('builder', 'classic'), { mode: 'builder', variant: 'command', builderVariant: 'command' });
});

test('choosing Classic keeps the remembered Builder style, so switching back restores it', () => {
	// Saved settings after a choice, as useNavVariant's setVariant writes them.
	const choose = (saved: { mode?: string; variant?: string }, variant: (typeof NAV_VARIANTS)[number]) => {
		const choice = navVariantChoice(variant);
		return { mode: choice.mode, variant: choice.builderVariant ?? saved.variant };
	};
	let saved = choose({}, 'orbit');
	assert.deepEqual(saved, { mode: 'builder', variant: 'orbit' });
	saved = choose(saved, 'classic');
	assert.deepEqual(saved, { mode: 'native', variant: 'orbit' });
	const native = resolveNavPreference(saved.mode, saved.variant);
	assert.deepEqual(native, { mode: 'native', variant: 'classic', builderVariant: 'orbit' });
	// Switching back to Builder Thingtime chooses the remembered style.
	const back = choose(saved, native.builderVariant);
	assert.equal(resolveNavPreference(back.mode, back.variant).variant, 'orbit');
	// Classic with nothing remembered saves no style.
	assert.deepEqual(navVariantChoice('classic'), { mode: 'native' });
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

test("other people's profiles use their layout unless the viewer chose their own", () => {
	for (const value of [undefined, null, 'owner', 'theirs', true]) assert.equal(normalizeProfileLayout(value), 'owner');
	assert.equal(normalizeProfileLayout('mine'), 'mine');
});
