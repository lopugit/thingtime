/** Decoded file previews in actual React + Chromium over a synthetic, exact
 * range-reading attachment API. Not production acceptance. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..'),
	require = createRequire(join(root, 'package.json'));
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const evidence = resolve(process.argv[2] || join(tmpdir(), 'thingtime-encoded-file-evidence'));
const build = await mkdtemp(join(tmpdir(), 'thingtime-encoded-file-'));
const origin = `http://127.0.0.1:${Number(process.env.TT_ENCODED_FILE_FIXTURE_PORT || 23868)}`;
const fixtures = join(root, 'app/components/Attachments/fixtures/encoded');

const version = 'b'.repeat(64);
const notes = Buffer.from(Array.from({ length: 4000 }, (_, index) => `Line ${index + 1}: plain notes ☕️ with UTF-8 text\n`).join(''));
const files = {
	doc: await readFile(join(fixtures, 'attributed-string.bplist')),
	synced: await readFile(join(fixtures, 'attributed-string.bplist')),
	quick: Buffer.from('Quick look text file\nopens straight away.\n'),
	notes,
	data: gzipSync(Buffer.from(JSON.stringify({ name: 'fixture', values: [1, 2, 3], nested: { ok: true } }))),
	blob: Buffer.from(Array.from({ length: 5000 }, (_, index) => (index * 37 + 11) % 256)),
	rtf: await readFile(join(fixtures, 'note.rtf'))
};
const sizes = Object.fromEntries(Object.entries(files).map(([id, bytes]) => [id, bytes.length]));

let browser, server;
try {
	await mkdir(evidence, { recursive: true });
	await esbuild.build({
		entryPoints: [join(root, 'scripts/encoded-file.browser.fixture.tsx')],
		bundle: true,
		splitting: true,
		format: 'esm',
		platform: 'browser',
		target: 'esnext',
		outdir: build,
		entryNames: 'fixture',
		tsconfig: join(root, 'tsconfig.json'),
		define: { 'process.env.NODE_ENV': '"development"' },
		loader: { '.wasm': 'file' },
		logLevel: 'error',
		// Asset URL imports (?url) are irrelevant to previews; stub them.
		plugins: [
			{
				name: 'url-stub',
				setup(build) {
					build.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path, namespace: 'url-stub' }));
					build.onLoad({ filter: /.*/, namespace: 'url-stub' }, () => ({ contents: 'export default "/asset-stub"', loader: 'js' }));
				}
			}
		]
	});
	server = createServer(async (request, response) => {
		try {
			const path = new URL(request.url, origin).pathname;
			if (/\.(m?js)$/.test(path)) {
				response.writeHead(200, { 'Content-Type': 'text/javascript' });
				response.end(await readFile(join(build, path)));
				return;
			}
			response.writeHead(200, { 'Content-Type': 'text/html' });
			response.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>[LC] Encoded file fixture</title><div id="root"></div><script type="module" src="/fixture.js"></script>');
		} catch {
			response.writeHead(404);
			response.end();
		}
	});
	server.listen(Number(new URL(origin).port), '127.0.0.1');
	await once(server, 'listening');
	const { chromium } = process.env.TT_PLAYWRIGHT_MODULE ? await import(process.env.TT_PLAYWRIGHT_MODULE) : createRequire(join(root, '../MCP/package.json'))('playwright');
	browser = await chromium.launch({ headless: true, chromiumSandbox: true, ...(process.env.TT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TT_CHROMIUM_EXECUTABLE } : {}) });
	const results = [];
	for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
		const context = await browser.newContext({ viewport, hasTouch: name === 'mobile', reducedMotion: 'reduce' }),
			page = await context.newPage();
		page.setDefaultTimeout(15000);
		const errors = [],
			reads = [];
		let deny = false;
		page.on('pageerror', (error) => errors.push(error.message));
		if (process.env.TT_ENCODED_FILE_DEBUG) page.on('request', (request) => request.url().includes('/api/') && console.error('request', request.method(), request.url()));
		await page.route('**/.well-known/thingtime-capabilities.json', (route) =>
			route.fulfill({ json: { origin, schemaVersion: 1, features: { 'api.attachment-content': { version: '1.99.0' }, 'api.things': { version: '1.99.0' }, 'api.actions-run': { version: '1.99.0' }, 'api.mongodb-endpoint': { version: '1.99.0' }, 'api.webpages-resolve': { version: '1.99.0' } } } })
		);
		await page.route('**/api/v1/things?*', (route) =>
			route.fulfill({ json: { ok: true, thing: { id: 'synced', thingtime: ['attachment'], targetId: 'file-thing', crystal: { name: 'Document', contentType: 'application/octet-stream', mediaKind: 'file', size: files.synced.length } } } })
		);
		await page.route('**/api/v1/attachments/content?*', (route) => {
			const params = new URL(route.request().url()).searchParams;
			const id = params.get('id'),
				bytes = files[id];
			reads.push(Object.fromEntries(params));
			if (deny || !bytes) return route.fulfill({ status: 403, json: { ok: false, error: 'Refused' } });
			assert.equal(route.request().headers()['x-thingtime-character'], 'fixture-owner');
			if (params.get('fingerprint') === '1') return route.fulfill({ json: { ok: true, version, size: bytes.length } });
			if (params.get('range') === '1') {
				const offset = Number(params.get('offset')),
					length = Number(params.get('length'));
				assert.equal(params.get('version'), version);
				assert.ok(length <= 2 * 1024 * 1024 && offset + length <= bytes.length);
				return route.fulfill({
					status: 206,
					headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(length), 'Content-Range': `bytes ${offset}-${offset + length - 1}/${bytes.length}`, ETag: `"${version}"` },
					body: bytes.subarray(offset, offset + length)
				});
			}
			return route.fulfill({ status: 400, json: { ok: false } });
		});
		await page.goto(`${origin}/?sizes=${encodeURIComponent(JSON.stringify(sizes))}`);

		// Standalone attachment page: the iOS-style Document reads as text.
		const docPreview = page.getByRole('region', { name: 'Preview of Document' });
		await docPreview.getByText('Your plan for Friday is:', { exact: false }).waitFor();
		assert.match(await docPreview.locator('[data-file-preview-format]').innerText(), /Rich text · Apple keyed archive \(binary property list\)/);
		await docPreview.getByRole('button', { name: 'Structure', exact: true }).click();
		await docPreview.getByText('NSMutableAttributedString', { exact: false }).first().waitFor();
		await docPreview.getByRole('button', { name: /^attributes/ }).click();
		await docPreview.getByRole('button', { name: /^0.*NSDictionary/ }).click();
		await docPreview.getByRole('button', { name: /^NSFont.*NSFont/ }).waitFor();
		await docPreview.getByRole('button', { name: 'Hex', exact: true }).click();
		await docPreview.getByText('62 70 6c 69 73 74 30 30', { exact: false }).waitFor();
		await docPreview.getByRole('button', { name: 'Readable', exact: true }).click();
		assert.equal(reads.filter((read) => read.id === 'doc' && read.range === '1').length, 1, 'one exact read serves every view of a small file');

		// A Files Thing opens its decoded preview through the tt-media renderer.
		await page
			.getByRole('region', { name: 'Files Thing' })
			.getByRole('region', { name: 'Preview of Synced Document' })
			.getByText('Your plan for Friday is:', { exact: false })
			.waitFor()
			.catch(async (error) => {
				console.error(await page.getByRole('region', { name: 'Files Thing' }).innerHTML().catch(() => 'no section'), reads.filter((read) => read.id === 'synced'));
				throw error;
			});

		// Quick look opens immediately.
		await page.getByRole('region', { name: 'Preview of Quick.txt' }).getByText('opens straight away.', { exact: false }).waitFor();

		// Feed rows start collapsed and expand on request.
		const feed = page.getByRole('region', { name: 'Feed files' });
		assert.equal(await feed.getByRole('region').count(), 0);
		await feed.getByRole('button', { name: 'Show preview of notes.txt' }).click();
		const notesPreview = feed.getByRole('region', { name: 'Preview of notes.txt' });
		await notesPreview.getByText('Line 1: plain notes ☕️', { exact: false }).waitFor();
		assert.equal(await notesPreview.getByText('Line 2000:', { exact: false }).count(), 0);
		await notesPreview.getByRole('button', { name: 'Show more' }).click();
		await notesPreview.getByText('Line 2000:', { exact: false }).waitFor();
		const wrap = notesPreview.getByRole('button', { name: 'Wrap long lines' });
		assert.equal(await wrap.getAttribute('aria-pressed'), 'true');
		await wrap.click();
		assert.equal(await wrap.getAttribute('aria-pressed'), 'false');
		await wrap.click();

		await feed.getByRole('button', { name: 'Show preview of data.json.gz' }).click();
		const dataPreview = feed.getByRole('region', { name: 'Preview of data.json.gz' });
		await dataPreview.getByText('"name": "fixture"', { exact: false }).waitFor();
		assert.equal(await dataPreview.locator('[data-file-preview-format]').innerText(), 'GZIP › JSON');

		await feed.getByRole('button', { name: 'Show preview of blob.bin' }).click();
		const blobPreview = feed.getByRole('region', { name: 'Preview of blob.bin' });
		await blobPreview.getByText('00000000  0b 30 55 7a', { exact: false }).waitFor();

		await feed.getByRole('button', { name: 'Show preview of note.rtf' }).click();
		const rtfPreview = feed.getByRole('region', { name: 'Preview of note.rtf' });
		await rtfPreview.getByText('Second line — with “quotes”', { exact: false }).waitFor();
		await rtfPreview.getByRole('button', { name: 'Source', exact: true }).click();
		await rtfPreview.getByText('\\cocoartf', { exact: false }).waitFor();

		await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal page overflow');
		await page.screenshot({ path: join(evidence, `${name}-previews.png`), fullPage: true });

		// Settings: turning previews off restores plain download rows.
		await page.getByText('File previews', { exact: true }).click();
		await page.getByRole('checkbox', { name: 'Open files in Thingtime' }).uncheck({ force: true });
		await feed.getByRole('link', { name: /notes\.txt/ }).waitFor();
		assert.equal(await feed.getByRole('button', { name: /Show preview/ }).count(), 0);
		await page.getByRole('checkbox', { name: 'Open files in Thingtime' }).check({ force: true });
		await feed.getByRole('button', { name: 'Hide preview of notes.txt' }).waitFor();

		// Refused bytes show one inline error with a working retry.
		deny = true;
		await page.reload();
		await page.getByRole('region', { name: 'Preview of Document' }).getByRole('alert').filter({ hasText: 'This file could not be previewed.' }).waitFor();
		deny = false;
		await page.getByRole('button', { name: 'Retry preview' }).first().click();
		await page.getByRole('region', { name: 'Preview of Document' }).getByText('Your plan for Friday is:', { exact: false }).waitFor();

		assert.deepEqual(errors, []);
		results.push({ name, passed: true, reads: reads.length });
		await context.close();
	}
	await writeFile(join(evidence, 'results.json'), JSON.stringify({ source: 'synthetic API, actual React and Chromium', results }, null, 2));
	console.log(JSON.stringify({ evidence, results }));
} finally {
	await browser?.close();
	server?.close();
	await rm(build, { recursive: true, force: true });
}
