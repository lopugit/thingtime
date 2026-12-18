import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyShellInsets, defaultShellFrame, isDrawerToggleInput, isShellCommandInput, measureShellInsets, readShellInsetCache, writeShellInsetCache } from './shellInsets';

const rect = (top: number, bottom: number, width = 100) => ({ top, bottom, width, height: bottom - top });

test('a region on the edge reserves up to its far side; one off the edge only its own height', () => {
	const layer = { top: 20, bottom: 812 };
	assert.deepEqual(measureShellInsets(layer, [rect(20, 72), rect(20, 110.2)], [rect(712, 812)]), { top: 91, bottom: 100 });
	// Orbit's dock drawn at the top by mistake: its height, never 760px.
	assert.deepEqual(measureShellInsets(layer, [rect(20, 72)], [rect(72, 172)]), { top: 52, bottom: 100 });
	// A bar floating below the top edge reserves its own height.
	assert.deepEqual(measureShellInsets(layer, [rect(32, 84)], []), { top: 52, bottom: 0 });
	assert.deepEqual(measureShellInsets(layer, [], []), { top: 0, bottom: 0 });
	// Hidden at this width (display:none measures 0×0).
	assert.deepEqual(measureShellInsets(layer, [rect(0, 0, 0)], [{ top: 0, bottom: 0, width: 0, height: 0 }]), { top: 0, bottom: 0 });
});

test('insets are published on the root and cleared for the classic navbar', () => {
	const props = new Map<string, string>();
	const root = { style: { setProperty: (name: string, value: string) => props.set(name, value), removeProperty: (name: string) => props.delete(name) } };
	applyShellInsets(root, { top: 64, bottom: 72 });
	assert.deepEqual(Object.fromEntries(props), { '--tt-shell-inset-top': '64px', '--tt-shell-inset-bottom': '72px', '--tt-nav-clearance': '64px' });
	applyShellInsets(root, null);
	assert.equal(props.size, 0);
	applyShellInsets(root, { top: 52, bottom: 'calc(100px + env(safe-area-inset-bottom, 0px))' });
	assert.equal(props.get('--tt-shell-inset-bottom'), 'calc(100px + env(safe-area-inset-bottom, 0px))');
	assert.equal(props.get('--tt-nav-clearance'), '52px');
});

test('before the first measure a built-in navbar reserves its 52px bar, and Orbit its phone dock', () => {
	for (const variant of ['halo', 'command', 'orbit']) {
		assert.deepEqual(defaultShellFrame(variant, false), { top: 52, bottom: 0, drawerControl: true });
	}
	assert.deepEqual(defaultShellFrame('command', true), { top: 52, bottom: 0, drawerControl: true });
	assert.deepEqual(defaultShellFrame('orbit', true), { top: 52, bottom: 'calc(100px + env(safe-area-inset-bottom, 0px))', drawerControl: true });
});

test('the inset cache keeps one entry per navbar style', () => {
	const store = new Map<string, string>();
	const previous = (globalThis as { window?: unknown }).window;
	(globalThis as { window?: unknown }).window = { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) } };
	try {
		assert.equal(readShellInsetCache('halo'), null);
		writeShellInsetCache('halo', { top: 96, bottom: 0, drawerControl: false });
		writeShellInsetCache('orbit', { top: 52, bottom: 76, drawerControl: true });
		assert.deepEqual(readShellInsetCache('halo'), { top: 96, bottom: 0, drawerControl: false });
		assert.deepEqual(readShellInsetCache('orbit'), { top: 52, bottom: 76, drawerControl: true });
		// An entry from before drawerControl was recorded: the built-in navbars all have one.
		store.set('tt-shell-insets', JSON.stringify({ command: { top: 52, bottom: 0 } }));
		assert.deepEqual(readShellInsetCache('command'), { top: 52, bottom: 0, drawerControl: true });
	} finally {
		(globalThis as { window?: unknown }).window = previous;
	}
});

test('a drawer control is a command input naming drawer.toggle', () => {
	assert.equal(isDrawerToggleInput(JSON.stringify({ op: 'command', name: 'drawer.toggle' })), true);
	assert.equal(isDrawerToggleInput(JSON.stringify({ op: 'command', name: 'search.open' })), false);
	assert.equal(isDrawerToggleInput(JSON.stringify({ op: 'set', name: 'drawer.toggle' })), false);
	assert.equal(isDrawerToggleInput('{not json'), false);
	assert.equal(isDrawerToggleInput(null), false);
	assert.equal(isShellCommandInput(JSON.stringify({ op: 'command', name: 'page-menu.toggle' }), 'page-menu.toggle'), true);
	assert.equal(isShellCommandInput(JSON.stringify({ op: 'command', name: 'drawer.toggle' }), 'page-menu.toggle'), false);
});
