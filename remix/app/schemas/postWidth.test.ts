import assert from 'node:assert/strict';
import test from 'node:test';
import { validateThingtimeCrystal } from './registry';

// crystal.width — the author's choice to let a post span the page's content
// area (components/Feed/postWidth.ts). Only 'full' is stored.

const basePost = { type: 'text', text: 'hello' };
const validatePost = (width: unknown) => validateThingtimeCrystal(['post'], { ...basePost, width });
const crystalOf = (result: any) => {
	assert.equal(result.ok, true, JSON.stringify(result));
	return result.crystal as Record<string, unknown>;
};

test('a post keeps width full and stores nothing for the reading column', () => {
	assert.equal(crystalOf(validatePost('full')).width, 'full');
	for (const value of [undefined, null, '', 'column']) assert.equal('width' in crystalOf(validatePost(value)), false);
});

test('an unknown width is refused', () => {
	for (const value of ['wide', 100, true, {}]) {
		const result: any = validatePost(value);
		assert.equal(result.ok, false);
		assert.equal(result.status, 400);
	}
});
