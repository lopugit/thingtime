import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = readFile(new URL('./ReorderableList.tsx', import.meta.url), 'utf8');

test('touch hold-to-drag blocks scrolling with a listener bound before the touch starts', async () => {
	const text = await source;

	// iOS fixes a touch's scroll behaviour at touchstart, so the blocking
	// touchmove listener must live on the row, not be added at pointerdown.
	assert.match(text, /el\.addEventListener\('touchmove', onTouchMove, \{ passive: false \}\)/u);
	assert.match(text, /if \(sessionRef\.current\?\.armed\) \{\s*e\.preventDefault\(\);/u);
	assert.doesNotMatch(text, /window\.addEventListener\('touchmove'/u);
	assert.match(text, /ref=\{itemRef\(item\.id\)\}/u);
});

test('touch long-press does not start native link drag, callout or context menu', async () => {
	const text = await source;

	assert.match(text, /'@media \(pointer: coarse\)'/u);
	assert.match(text, /WebkitUserDrag: 'none'/u);
	assert.match(text, /WebkitTouchCallout: 'none'/u);
	assert.match(text, /onContextMenuCapture=\{onItemContextMenuCapture\}/u);
	assert.match(text, /onDragStartCapture=\{onItemDragStartCapture\}/u);
});
