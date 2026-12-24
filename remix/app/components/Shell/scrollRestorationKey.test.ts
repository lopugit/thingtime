import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createMemoryRouter } from 'react-router';
import { noteShownPath, scrollRestorationKey } from './scrollRestorationKey';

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

// The late jump on /schemas (19 December 2026). When ScrollRestoration mounts,
// React Router restores the saved position of the first location. That state
// update commits with the page's next transition, which a heavy page such as
// /schemas held for about 3 seconds, so the restore landed after the person had
// scrolled and sent them back to the top. Under React Router's shared "default"
// key the saved position belongs to the previous document in the tab.
const firstLoadRestore = (getKey: typeof scrollRestorationKey | undefined, saved: Record<string, number>) => {
	// A memory router keys its first entry "default", like a full page load.
	const router = createMemoryRouter([{ path: '*', element: null }], { initialEntries: ['/schemas'] });
	router.enableScrollRestoration(saved, () => 1200, getKey);
	const restore = router.state.restoreScrollPosition;
	router.dispose();
	return restore;
};

test('a fresh load does not restore the previous document position after the person has scrolled', () => {
	// React Router's own key hands /schemas the previous page's top.
	assert.equal(firstLoadRestore(undefined, { default: 0 }), 0);
	// The app's key finds nothing saved for /schemas, so nothing is restored late.
	assert.equal(firstLoadRestore(scrollRestorationKey, { default: 0 }), null);
	// A reload of /schemas still restores its own position.
	assert.equal(firstLoadRestore(scrollRestorationKey, { default: 0, '/schemas': 900 }), 900);
});

test('a page opened by its id and reloaded by its URL name has one key', () => {
	const at = (pathname: string, key = 'default') => scrollRestorationKey({ key, pathname, search: '?view=map', hash: '#stops' });
	noteShownPath('/p/some-id', '/p/ada/planner');
	assert.equal(at('/p/some-id'), at('/p/ada/planner'));
	assert.notEqual(at('/p/other-id'), at('/p/ada/planner'));
	assert.equal(at('/p/some-id', 'k3j9x2'), 'k3j9x2');
});
