// Agent-readable docs on the compiled Vercel function (run after `npm run build`).
// Unit tests cover the documents (app/docs/agentDocs.test.ts); this proves the
// page shell middleware serves them, answers an unknown section with a real
// 404 (h3 would otherwise fall through to the raw source template with 200),
// and puts readable text into /docs/builder pages for clients without
// JavaScript. Synthetic runtime only: no database is reachable.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.argv[2] !== '--worker') {
	const result = spawnSync(process.execPath, [import.meta.filename, '--worker'], { env: { PATH: process.env.PATH, NODE_ENV: 'test' }, stdio: 'inherit', timeout: 60000 });
	if (result.error) throw result.error;
	assert.equal(result.status, 0, 'Compiled agent-docs smoke failed');
} else {
	process.env.JWT_SECRET = randomBytes(32).toString('base64url');
	process.env.MONGODB_CONNECTION_STRING = 'mongodb://127.0.0.1:28166/thingtime-built-smoke?serverSelectionTimeoutMS=500';
	process.env.THINGTIME_DATA_ENV = 'custom:built-smoke';
	process.env.THINGTIME_DATA_AUTHORITY_ORIGIN = 'https://thingtime.test';
	const bundle = resolve(import.meta.dirname, '../.vercel/output/functions/__server.func/index.mjs');
	const { default: app } = await import(pathToFileURL(bundle).href);
	const agent = { 'User-Agent': 'curl/8.7.1', Accept: '*/*' };
	const get = (path, init = {}) => app.fetch(new Request(`https://thingtime.test${path}`, { headers: agent, ...init }), { waitUntil() {} });

	const documents = [
		['/llms.txt', /^text\/plain/, '# Thingtime'],
		['/llms-full.txt', /^text\/plain/, '# Thingtime'],
		['/docs/builder.md', /^text\/markdown/, '# Thingtime Builder guide'],
		['/docs/builder/fast-lists.md', /^text\/markdown/, '## Fast lists'],
		['/docs/builder/composition.md', /^text\/markdown/, '## Child templates'],
		['/docs/builder/react-equivalents.md', /^text\/markdown/, '## React equivalents'],
		['/docs/template-schema.json', /^application\/schema\+json/, '"$schema"']
	];
	for (const [path, type, start] of documents) {
		const response = await get(path);
		assert.equal(response.status, 200, path);
		assert.match(response.headers.get('content-type') || '', type, path);
		const body = await response.text();
		assert.ok(body.includes(start), `${path} starts with ${start}`);
		assert.ok(!/<!doctype html/i.test(body), `${path} is not the HTML shell`);
		if (path === '/llms.txt') assert.ok(body.includes('https://thingtime.test/docs/builder.md'), '/llms.txt links the request origin');
	}

	for (const method of ['GET', 'HEAD']) {
		const missing = await get('/docs/builder/no-such-section.md', { method });
		assert.equal(missing.status, 404, `${method} of an unknown section is a 404`);
		assert.match(missing.headers.get('content-type') || '', /^text\/plain/, `${method} 404 is plain text`);
		const body = await missing.text();
		if (method === 'GET') assert.match(body, /See \/llms\.txt/);
		else assert.equal(body, '');
		assert.ok(!body.includes('entry.client'), 'never the raw source template');
	}

	const refused = await get('/llms.txt', { method: 'POST', body: '{}' });
	assert.equal(refused.status, 405);

	const page = await get('/docs/builder/fast-lists');
	assert.equal(page.status, 200);
	const html = await page.text();
	assert.ok(html.includes('id="tt-readable-docs"'), '/docs/builder/fast-lists carries readable text');
	assert.ok(html.includes('/docs/builder/fast-lists.md'), 'readable text links its Markdown');
	assert.ok(!html.includes('<div id="root"></div>'), 'readable text sits inside #root');

	const other = await (await get('/docs/api')).text();
	assert.ok(!other.includes('tt-readable-docs'), 'only Builder docs pages carry the readable block');
	console.log('PASS: compiled shell serves agent docs, a real 404 for unknown sections and readable /docs/builder HTML; synthetic runtime only.');
	process.exit(0);
}
