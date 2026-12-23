import assert from 'node:assert/strict';
import test from 'node:test';

import { BUILDER_OVERLAY_CHROME_CSS } from './BuilderOverlayHost';

test('the overlay rules hide the launchers by class selector, never by an attribute selector on class', () => {
	const selectors = [...BUILDER_OVERLAY_CHROME_CSS.matchAll(/html:has\([^{},]*/g)].map(([selector]) => selector.trim());
	assert.equal(selectors.length, 7);
	// Behind html:has(), [class~=…] makes the browser restyle every element each
	// time anything is added, which made long lists draw several times slower.
	for (const selector of selectors) assert.doesNotMatch(selector, /\[class/);
	assert.equal(selectors.filter((selector) => selector.endsWith('.tt\\.devKit')).length, 3);
	assert.equal(selectors.filter((selector) => selector.endsWith('.lopuLauncher')).length, 4);
});
