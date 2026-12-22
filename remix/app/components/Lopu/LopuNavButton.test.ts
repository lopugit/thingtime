import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { LOPU_NAV_BUTTON_LABEL } from './LopuNavButton';

// 🦄 The navbar opener's wiring: mounted in Nav's right section right before
// the mobile Commander search control, toggles the floating window
// through the shared settings hook, hides itself on /lopu*, and carries the
// shared streaming badge. Source-level checks (the lopuDrawerEntry.test.ts
// style) so the contract holds without rendering the app shell in node.

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative: string) => readFileSync(path.join(appDir, relative), 'utf8');

test('Nav renders the Lopu opener alongside the shared Commander control', () => {
	const source = read('components/Nav/Nav.tsx');
	assert.match(source, /import \{ LopuNavButton \} from '\.\.\/Lopu\/LopuNavButton';/);
	assert.equal(source.split('<NavNavigationButton label="Open Commander search"').length - 1, 1);
	assert.equal(source.split('<LopuNavButton />').length - 1, 1);
	assert.match(source, /className="nav-right-section"[\s\S]*?<LopuNavButton \/>/);
});

test('the opener is the same ring as the launcher, toggles the window and hides on /lopu*', () => {
	const source = read('components/Lopu/LopuNavButton.tsx');
	assert.equal(LOPU_NAV_BUTTON_LABEL, 'Talk to Lopu');
	assert.match(source, /<LopuRingAvatar size=\{28\} \/>/);
	assert.match(source, /aria-label=\{open \? 'Hide Lopu' : LOPU_NAV_BUTTON_LABEL\}/);
	assert.match(source, /toggleOpen\(\)/);
	assert.match(source, /if \(isLopuHostHiddenOnPath\(pathname\)\) \{\s*return null;/);
	assert.match(source, /<LopuActivityBadge placement="corner"/);
	// tokens only — no hard-coded colours
	assert.doesNotMatch(source, /#[0-9a-f]{3,8}\b/i);
	// keyboard users can see where they are
	assert.match(source, /_focusVisible=/);
});

test('the floating window can open from the navbar even with the launcher bubble turned off', () => {
	const source = read('components/Lopu/LopuHost.tsx');
	// the launcher setting hides the bubble only; the window follows `open`
	assert.match(source, /const showLauncher = !hiddenOnPath && settings\.launcher;/);
	assert.match(source, /const showWindow = !hiddenOnPath && open/);
	assert.doesNotMatch(source, /isLopuHostHiddenOnPath\(pathname\) \|\| !settings\.launcher/);
});
