import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/tt-boot.js', import.meta.url), 'utf8');
const guard = 'tt-chunk-reload';
const moduleFailure = { target: { tagName: 'SCRIPT', type: 'module', src: 'https://app.test/assets/index.js' } };

const createRuntime = ({ stored = new Map(), content = false, denied = false, bodyReady = true } = {}) => {
	const listeners = new Map();
	let reloads = 0;
	let deadline, mutate;
	const element = () => ({ style: {}, children: [], setAttribute() {}, addEventListener(name, handler) { this[name] = handler; }, append(...children) { this.children.push(...children); }, remove() { body.children = body.children.filter((child) => child !== this); } });
	const body = { children: [], append(...children) { this.children.push(...children); } };
	const root = { ...element(), hasChildNodes: () => content || root.fallback || root.children.length > 0, querySelector: () => root.fallback ? {} : null };
	const location = { href: 'https://app.test/p/fixture?key=not-logged', origin: 'https://app.test', hostname: 'app.test', reload() { reloads++; } };
	const window = {
		location,
		localStorage: { getItem() { return null; } },
		get sessionStorage() {
			if (denied) throw new Error('Storage denied');
			return { getItem: (key) => stored.get(key), setItem: (key, value) => stored.set(key, value) };
		},
		addEventListener: (name, handler) => listeners.set(name, handler)
	};
	const document = { body, createElement: element, getElementById: () => bodyReady ? root : null, addEventListener: (name, handler) => listeners.set(name, handler) };
	class MutationObserver { constructor(callback) { mutate = callback; } observe() {} disconnect() {} }
	vm.runInNewContext(source, { window, document, URL, Date, MutationObserver, setTimeout: (handler, delay) => { assert.equal(delay, 25000); deadline = handler; } });
	return { root, body, deadline: () => deadline(), mutate: () => mutate(), stored, listeners, reloads: () => reloads, fail: (event = moduleFailure) => listeners.get('error')(event), bodyReady: () => { bodyReady = true; listeners.get('DOMContentLoaded')?.({ type: 'DOMContentLoaded' }); } };
};

const describe = (surface) => surface.children[0].children[1].textContent;

test('entry and lazy chunk recovery share a durable one-reload guard', () => {
	const stale = readFileSync(new URL('../app/utils/staleChunkRecovery.ts', import.meta.url), 'utf8');
	assert.ok(stale.includes(`STALE_CHUNK_RELOAD_KEY = '${guard}'`));
	const first = createRuntime();
	first.fail();
	first.fail();
	assert.equal(first.reloads(), 1);
	assert.ok(first.stored.has(guard));
	const second = createRuntime({ stored: first.stored });
	second.fail();
	assert.equal(second.reloads(), 0);
	assert.equal(second.root.children[0].id, 'tt-boot-recovery');
	second.root.children[0].children[0].children[2].click();
	assert.equal(second.reloads(), 1, 'A user can explicitly retry');
});

test('unavailable session storage offers manual recovery without an automatic loop', () => {
	const runtime = createRuntime({ denied: true });
	runtime.fail();
	assert.equal(runtime.reloads(), 0);
	assert.equal(runtime.root.children[0].id, 'tt-boot-recovery');
});

test('existing optimistic content and unrelated resource failures remain untouched', () => {
	for (const event of [
		{ target: { tagName: 'IMG', src: '/missing.png' } },
		{ target: { tagName: 'SCRIPT', type: '', src: '/optional.js' } },
		{ target: { tagName: 'SCRIPT', type: 'module', src: 'https://other.test/optional.js' } },
		{ message: 'An unrelated application error' }
	]) {
		const runtime = createRuntime();
		runtime.fail(event);
		assert.equal(runtime.reloads(), 0);
		assert.equal(runtime.root.children.length, 0);
	}
	const runtime = createRuntime({ content: true });
	runtime.fail();
	assert.equal(runtime.reloads(), 0);
	assert.equal(runtime.stored.size, 0);
	assert.equal(runtime.root.children.length, 0);
});

test('an early error waits for the root without overwriting rendered content', () => {
	const runtime = createRuntime({ denied: true, bodyReady: false });
	runtime.fail();
	assert.equal(runtime.root.children.length, 0);
	runtime.bodyReady();
	assert.equal(runtime.root.children[0].id, 'tt-boot-recovery');
	assert.equal(describe(runtime.root.children[0]), 'A required app file did not load. Try again when your connection is ready.');
});

test('a start that never finishes is covered without touching the root, and uncovered when it paints', () => {
	for (const surface of ['empty', 'hydrate']) {
		const runtime = createRuntime();
		runtime.root.fallback = surface === 'hydrate';
		runtime.deadline();
		assert.equal(runtime.root.children.length, 0, 'React may still own the root');
		assert.equal(runtime.body.children[0].id, 'tt-boot-recovery');
		assert.equal(describe(runtime.body.children[0]), 'Thingtime did not finish opening. Try again when your connection is ready.');
		runtime.mutate();
		assert.equal(runtime.body.children.length, 1, 'still blank');
		runtime.root.fallback = false;
		runtime.root.children.push({ id: 'app' });
		runtime.mutate();
		assert.equal(runtime.body.children.length, 0);
	}
});

test('a page with no text is left alone after the start deadline', () => {
	const runtime = createRuntime({ content: true });
	runtime.deadline();
	assert.equal(runtime.body.children.length, 0);
	assert.equal(runtime.root.children.length, 0);
});

test('the router marks its blank surface for the start deadline', () => {
	const routes = readFileSync(new URL('../app/routes.tsx', import.meta.url), 'utf8');
	assert.match(routes, /const HydrateFallback = \(\) => \(\s*<div data-tt-hydrate-fallback=""/);
	assert.match(source, /\[data-tt-hydrate-fallback\]/);
});

test('the early recovery script is loaded before the application module', () => {
	const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
	assert.ok(html.indexOf('src="/tt-boot.js"') < html.indexOf('src="/app/entry.client.tsx"'));
});
