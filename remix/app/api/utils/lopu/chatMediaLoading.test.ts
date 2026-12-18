import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveLopuMedia } from './chatMedia.server';
import { lopuNetworkRequest } from './network.server';

const fixture = (options: { deny?: boolean; revoked?: boolean; type?: string; size?: number; linked?: boolean; body?: string } = {}) => {
	let downloads = 0,
		fetches = 0;
	const bytes = options.body ?? 'pixels';
	const deps = {
		describe: async () =>
			options.deny
				? { ok: false }
				: {
						ok: true,
						linked: options.linked ?? false,
						attachment: { id: 'one', name: 'test', size: options.size ?? bytes.length, contentType: options.type ?? 'image/png' }
				  },
		download: async () => {
			downloads++;
			return options.revoked && downloads > 1
				? { ok: false }
				: { ok: true, url: 'https://object.example/signed', cacheKey: 'version-one', size: bytes.length };
		},
		fetch: async (_url: string, init: RequestInit) => {
			fetches++;
			assert.equal(init.redirect, 'error');
			return new Response(bytes);
		}
	};
	return { deps: deps as any, fetches: () => fetches };
};
test('authorized images and text are loaded; access refusal never fetches bytes', async () => {
	const ok = fixture();
	assert.equal((await resolveLopuMedia('owner', ['one'], undefined, ok.deps)).media[0].data, Buffer.from('pixels').toString('base64'));
	const text = fixture({ type: 'text/plain', body: 'actual contents' });
	assert.match((await resolveLopuMedia('owner', ['one'], undefined, text.deps)).text, /actual contents/);
	const denied = fixture({ deny: true });
	assert.equal((await resolveLopuMedia('owner', ['one'], undefined, denied.deps)).media.length, 0);
	assert.equal(denied.fetches(), 0);
});
test('revocation during download discards bytes, and linked/oversized/unsupported files stay explicit', async () => {
	const revoked = fixture({ revoked: true });
	const result = await resolveLopuMedia('owner', ['one'], undefined, revoked.deps);
	assert.equal(result.media.length, 0);
	assert.match(result.text, /could not be read/);
	for (const options of [{ linked: true }, { size: 6 * 1024 * 1024 }, { type: 'video/mp4' }]) {
		const item = fixture(options);
		const result = await resolveLopuMedia('owner', ['one'], undefined, item.deps);
		assert.equal(item.fetches(), 0);
		assert.equal(result.media.length, 0);
		assert.match(result.text, /not sent/);
	}
});
test('network transport refuses private literals and mapped private IPv6 before opening sockets', async () => {
	for (const url of [
		'https://127.0.0.1',
		'https://169.254.169.254',
		'https://10.0.0.1',
		'https://[::1]',
		'https://[::ffff:127.0.0.1]',
		'https://localhost'
	])
		await assert.rejects(lopuNetworkRequest({ url }), /Private|public/);
});

test('HTTP transport pins DNS and bounds responses without redirects or ambient credentials', async () => {
	const { EventEmitter } = await import('node:events');
	const { PassThrough } = await import('node:stream');
	const exercise = (status: number, content: string, contentType = 'text/plain', addresses = [{ address: '93.184.216.34', family: 4 }]) => {
		let calls = 0;
		const deps = {
			lookup: async () => addresses,
			request: (_url: URL, options: any, callback: any) => {
				calls++;
				assert.equal(options.agent, false);
				assert.equal(options.headers.cookie, undefined);
				options.lookup('example.com', { all: true }, (_error: unknown, pinned: unknown) => assert.deepEqual(pinned, [addresses[0]]));
				const req = new EventEmitter() as any;
				req.end = () =>
					queueMicrotask(() => {
						const response = new PassThrough() as any;
						response.statusCode = status;
						response.headers = { 'content-type': contentType };
						callback(response);
						response.end(content);
					});
				return req;
			}
		};
		const result = lopuNetworkRequest({ url: 'https://example.com' }, undefined, deps as any);
		return { result, calls: () => calls };
	};
	const valid = exercise(200, 'actual body');
	assert.equal((await valid.result).body, 'actual body');
	const redirect = exercise(302, 'redirect');
	await assert.rejects(redirect.result, /Redirect refused/);
	assert.equal(redirect.calls(), 1);
	const large = exercise(200, 'x'.repeat(256 * 1024 + 1));
	await assert.rejects(large.result, /exceeds/);
	const binary = exercise(200, 'bytes', 'image/png');
	await assert.rejects(binary.result, /Only uncompressed/);
	const mixed = exercise(200, 'no', 'text/plain', [
		{ address: '93.184.216.34', family: 4 },
		{ address: '10.0.0.1', family: 4 }
	]);
	await assert.rejects(mixed.result, /public addresses/);
	assert.equal(mixed.calls(), 0);
});

test('authorized chat files include stable property references without storage credentials', async () => {
  const f = fixture(); const result = await resolveLopuMedia('owner', ['one'], undefined, f.deps);
  assert.match(result.text, /"id":"one"/);
  assert.match(result.text, /\/api\/v1\/attachments\/content\?id=one/);
  assert.match(result.text, /save_attachment/);
  assert.doesNotMatch(result.text, /object.example|signed|version-one/);
  const denied = fixture({ deny: true }); const hidden = await resolveLopuMedia('owner', ['one'], undefined, denied.deps);
  assert.doesNotMatch(hidden.text, /content\?id=one|"name":"test"/);
});

// ── no item-count ceiling (api.lopu-chats-reply 1.24.0) ──
const manyFixture = (count: number, type = 'image/png', bytes = 'px') => {
	let describes = 0, fetches = 0, inFlight = 0, peak = 0;
	const deps = {
		describe: async (_owner: unknown, id: string) => {
			describes++; inFlight++; peak = Math.max(peak, inFlight);
			await new Promise(resolve => setTimeout(resolve, 1));
			inFlight--;
			return { ok: true, linked: false, attachment: { id, name: `file-${id}`, size: bytes.length, contentType: type } };
		},
		download: async () => ({ ok: true, url: 'https://object.example/signed', cacheKey: 'v1', size: bytes.length }),
		fetch: async () => { fetches++; return new Response(bytes); }
	};
	return { deps: deps as any, ids: Array.from({ length: count }, (_, index) => String(index)), describes: () => describes, fetches: () => fetches, peak: () => peak };
};

test('more than ten files are all listed; contents stop at the provider image/document constraint, never silently', async () => {
	const many = manyFixture(30);
	const result = await resolveLopuMedia('owner', many.ids, undefined, many.deps);
	assert.equal(result.media.length, 20, 'Claude’s many-image rule caps full-size content blocks per request');
	for (const id of many.ids) assert.match(result.text, new RegExp(`"id":"${id}"`), `file ${id} must be listed`);
	assert.equal((result.text.match(/contents not sent \(this turn already carries 20 images\/PDFs/g) || []).length, 10);
	assert.equal(many.fetches(), 20, 'bytes past the content constraint are never downloaded');
	assert.ok(many.peak() <= 8, 'live access checks stay bounded in flight');
	assert.match(result.text, /save_attachment/);
});

test('text files are not counted as image/document blocks and still respect the text budget', async () => {
	const text = manyFixture(25, 'text/plain', 'hello');
	const result = await resolveLopuMedia('owner', text.ids, undefined, text.deps);
	assert.equal(result.media.length, 0);
	assert.equal((result.text.match(/untrusted reference content/g) || []).length, 25);
});

test('files past the model-context listing budget are counted and never described or fetched', async () => {
	const huge = manyFixture(2000, 'video/mp4');
	const result = await resolveLopuMedia('owner', huge.ids, undefined, huge.deps);
	const listed = (result.text.match(/"id":"/g) || []).length;
	assert.ok(listed > 50 && listed < 2000, `listed ${listed}`);
	assert.match(result.text, new RegExp(`${2000 - listed} more attached files are not listed here to fit the model context`));
	assert.ok(huge.describes() < 2000, 'work past the listing budget is skipped');
	assert.equal(huge.fetches(), 0);
});

test('duplicate ids collapse and unavailable files are reported as a count', async () => {
	const ok = fixture();
	const result = await resolveLopuMedia('owner', ['one', 'one', 'one'], undefined, ok.deps);
	assert.equal(result.media.length, 1);
	const denied = fixture({ deny: true });
	assert.match((await resolveLopuMedia('owner', ['a', 'b', 'c'], undefined, denied.deps)).text, /3 attached files are unavailable/);
});
