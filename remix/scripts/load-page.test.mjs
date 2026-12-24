import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { gotoPage, reloadPage } from './lib/load-page.mjs';

// Playwright's route.abort cannot give ERR_NETWORK_CHANGED, so this page does.
// `loads` holds one entry for each load: the error of a request, or a throw.
const CHANGED = 'net::ERR_NETWORK_CHANGED', url = 'http://127.0.0.1:1/p/x?a=1#stops';
class FakePage extends EventEmitter {
	calls = [];
	constructor(...loads) { super(); this.loads = loads; }
	url() { return url; }
	async open(call) {
		this.calls.push(call);
		if (call[1] === 'about:blank') return null;
		const { request, thrown } = this.loads.shift() || {};
		if (request) this.emit('requestfailed', { failure: () => ({ errorText: request }) });
		if (thrown) throw new Error(thrown);
		return 'response';
	}
	async waitForURL() {}
	goto(address, options) { return this.open(['goto', address, options]); }
	reload(options) { return this.open(['reload', url, options]); }
}
const lines = (t) => { const warn = t.mock.method(console, 'warn', () => {}); return () => warn.mock.calls.map((call) => call.arguments[0]); };

for (const [name, run, first] of [['goto', (page, options) => gotoPage(page, url, options), 'goto'], ['reload', reloadPage, 'reload']]) {
	test(`${name}: a load without failures happens once, with its options`, async (t) => {
		const page = new FakePage(), printed = lines(t);
		assert.equal(await run(page, { timeout: 5 }), 'response');
		assert.deepEqual(page.calls, [[first, url, { timeout: 5 }]]);
		assert.deepEqual(printed(), []);
		assert.equal(page.listenerCount('requestfailed'), 0);
	});

	test(`${name}: a changed network loads the page again, and says so`, async (t) => {
		// Once a module of the page, once the document itself.
		const page = new FakePage({ request: CHANGED }, { thrown: `page.goto: ${CHANGED} at ${url}` }), printed = lines(t);
		let resets = 0;
		assert.equal(await run(page, { timeout: 5, again: () => { resets += 1; } }), 'response');
		assert.deepEqual(page.calls.map(([call, address]) => [call, address]), [[first, url], ['goto', 'about:blank'], ['goto', url], ['goto', 'about:blank'], ['goto', url]]);
		assert.deepEqual(page.calls.at(-1)[2], { timeout: 5 });
		assert.equal(resets, 2);
		assert.equal(printed().length, 2);
		printed().forEach((line, index) => { for (const part of ['load-page.test.mjs', url, `attempt ${index + 1} of 3`]) assert.ok(line.includes(part), line); });
		assert.equal(page.listenerCount('requestfailed'), 0);
	});

	test(`${name}: the third changed network fails and names the cause`, async (t) => {
		const page = new FakePage({ request: CHANGED }, { request: CHANGED }, { request: CHANGED }), printed = lines(t);
		await assert.rejects(run(page), /network of this computer changed \(net::ERR_NETWORK_CHANGED\).*attempt 3 of 3/);
		assert.equal(page.loads.length, 0);
		assert.equal(printed().length, 2);
		assert.equal(page.listenerCount('requestfailed'), 0);
	});

	test(`${name}: any other failure stays as it is`, async (t) => {
		const printed = lines(t);
		const request = new FakePage({ request: 'net::ERR_CONNECTION_REFUSED' });
		assert.equal(await run(request), 'response');
		assert.equal(request.calls.length, 1);
		const timeout = new FakePage({ request: CHANGED, thrown: 'Timeout 30000ms exceeded.' });
		await assert.rejects(run(timeout), { message: 'Timeout 30000ms exceeded.' });
		assert.equal(timeout.calls.length, 1);
		assert.deepEqual(printed(), []);
	});
}
