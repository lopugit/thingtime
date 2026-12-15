import assert from 'node:assert/strict';
import test from 'node:test';
import { fullBleedBox, POST_WIDTH_PREFERENCE_KEY, postSpansFullWidth, readFullWidthPosts, writeFullWidthPosts } from './postWidth';

test('a full-width card breaks out of its column to the bleed root', () => {
	// 1440px content area, centred 680px column
	assert.deepEqual(fullBleedBox({ left: 0, width: 1440 }, { left: 380, width: 680 }), { marginLeft: -380, width: 1440 });
	// pinned drawer: the root starts at 320px and the card stops at the root edges
	assert.deepEqual(fullBleedBox({ left: 320, width: 1120 }, { left: 540, width: 680 }), { marginLeft: -220, width: 1120 });
	// phone: the column already fills the root
	assert.deepEqual(fullBleedBox({ left: 0, width: 360 }, { left: 0, width: 360 }), { marginLeft: 0, width: 360 });
});

test('a post spans the page only when the author, the surface and the viewer all allow it', () => {
	assert.equal(postSpansFullWidth({ width: 'full', surfaceAllows: true, preference: true }), true);
	assert.equal(postSpansFullWidth({ width: null, surfaceAllows: true, preference: true }), false);
	assert.equal(postSpansFullWidth({ width: undefined, surfaceAllows: true, preference: true }), false);
	assert.equal(postSpansFullWidth({ width: 'full', surfaceAllows: false, preference: true }), false);
	assert.equal(postSpansFullWidth({ width: 'full', surfaceAllows: undefined, preference: true }), false);
	assert.equal(postSpansFullWidth({ width: 'full', surfaceAllows: true, preference: false }), false);
});

test('the per-browser preference defaults on and remembers off', () => {
	const values = new Map<string, string>();
	const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
	assert.equal(readFullWidthPosts(storage), true);
	writeFullWidthPosts(false, storage);
	assert.equal(values.get(POST_WIDTH_PREFERENCE_KEY), 'off');
	assert.equal(readFullWidthPosts(storage), false);
	writeFullWidthPosts(true, storage);
	assert.equal(readFullWidthPosts(storage), true);
});
