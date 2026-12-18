import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { scrollRestorationKey } from './scrollRestorationKey';

// React Router keys every full page load "default". Before this key, a fresh
// load of /settings#lopu-credits restored the previous page's saved position
// (the top) about a second after it had scrolled to the section.
test('a full page load is keyed by its URL, so documents in one tab do not share a saved position', () => {
	assert.equal(scrollRestorationKey({ key: 'default', pathname: '/settings', search: '', hash: '#lopu-credits' }), '/settings#lopu-credits');
	assert.equal(scrollRestorationKey({ key: 'default', pathname: '/', search: '', hash: '' }), '/');
	assert.notEqual(
		scrollRestorationKey({ key: 'default', pathname: '/settings', search: '', hash: '#lopu-credits' }),
		scrollRestorationKey({ key: 'default', pathname: '/', search: '', hash: '' })
	);
	// A reload of the same URL finds its own saved position again.
	assert.equal(scrollRestorationKey({ key: 'default', pathname: '/feed', search: '?tag=x', hash: '' }), '/feed?tag=x');
});

test('an in-app navigation keeps its own history entry key, so Back still returns to where it was', () => {
	assert.equal(scrollRestorationKey({ key: 'k3j9x2', pathname: '/settings', search: '', hash: '#lopu-credits' }), 'k3j9x2');
});

test('the app shell restores scroll with this key', () => {
	const host = readFileSync(new URL('./AppLayoutHost.tsx', import.meta.url), 'utf8');
	assert.match(host, /<ScrollRestoration getKey=\{scrollRestorationKey\} \/>/);
});
