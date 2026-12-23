/** Built-in field rows against a saved copy of the default Component, in Chromium: same pixels, same controls. Usage: node scripts/field-rows.browser.mjs [evidence-dir] [pixels|actions|speed] */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..'), require = createRequire(join(root, 'package.json'));
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const evidence = resolve(process.argv[2] || join(tmpdir(), 'thingtime-field-rows-evidence')), only = process.argv[3];
const build = await mkdtemp(join(tmpdir(), 'thingtime-field-rows-'));
let browser, server;
try {
	await mkdir(evidence, { recursive: true });
	await esbuild.build({
		entryPoints: [join(root, 'scripts/field-rows.browser.fixture.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(build, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(b) {
			const mock = (filter, contents) => b.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>({}); export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=(notice)=>{(window.notices||=[]).push(notice)}; export const useLopu=()=>lopu;`);
			// The viewer's saved page, answered the way the page API answers its author.
			b.onLoad({ filter: /Builder\/useWebpage\.tsx?$/ }, async ({ path }) => ({ loader: 'tsx', resolveDir: dirname(path), contents: (await readFile(path, 'utf8')).replace('export const loadWebpageClient =', 'const unusedLoad =')
				+ `;export const loadWebpageClient=async({id})=>{const saved=window.fieldRows.saved; return saved?{status:'ready',data:{source:'user',componentsByRef:saved.componentsByRef,page:{id:saved.pageId,author:{id:'synthetic-viewer'},crystal:{pageKey:id,blocks:saved.blocks}}}}:{status:'missing'}};` }));
		} }]
	});
	const js = await readFile(join(build, 'fixture.js'));
	server = createServer((request, response) => {
		const script = request.url === '/fixture.js';
		response.writeHead(200, { 'Content-Type': script ? 'text/javascript' : 'text/html' });
		response.end(script ? js : '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>[LC] Field rows</title><div id="root"></div><script type="module" src="/fixture.js"></script>');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	const { chromium } = process.env.TT_PLAYWRIGHT_MODULE ? await import(process.env.TT_PLAYWRIGHT_MODULE) : createRequire(join(root, '../MCP/package.json'))('playwright');
	browser = await chromium.launch({ headless: true, chromiumSandbox: !process.env.CI_NO_SANDBOX, ...(process.env.TT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TT_CHROMIUM_EXECUTABLE } : {}) });
	const errors = [];
	const open = async (query, width = 900, frozen = false) => {
		const page = await browser.newPage({ viewport: { width, height: 1400 } });
		page.setDefaultTimeout(10_000);
		page.on('pageerror', (error) => errors.push(`${query}: ${error}`));
		page.on('console', (message) => { if (message.type() === 'error') errors.push(`${query}: ${message.text()}`); });
		// A one-time code counts down; stopping time also stops menu animations, so only pictures do it.
		if (frozen) await page.clock.setFixedTime(new Date('2026-12-23T00:00:10Z'));
		await page.goto(`${origin}/?${query}`);
		await page.locator('[data-thing-fields], [data-thing-nested]').waitFor();
		return page;
	};
	const settled = async (page) => { await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); await page.waitForTimeout(80); };
	// A closed menu keeps its empty list in the page.
	const closed = (page) => page.waitForFunction(() => !document.querySelector('[role=menuitem]'));
	const value = (page) => page.evaluate(() => window.fieldRows.value);

	const pixels = async () => {
		const states = [];
		for (const theme of ['', '&theme=Midnight']) for (const width of [900, 360]) for (const state of [
			'layout=fields', 'layout=fields&edit', 'layout=nested', 'layout=nested&flush', 'layout=nested&edit', 'layout=nested&edit&flush',
			...(theme ? [] : ['layout=fields&selected=pin', 'layout=fields&edit&disabled', 'layout=nested&case=scalar', 'layout=nested&case=scalar&edit', 'layout=nested&edit&disabled'])
		]) states.push({ state: `${state}${theme}`, width });
		const failures = [], total = states.length;
		const check = async ({ state, width }) => {
			const shots = [];
			for (const rows of ['native', 'own']) {
				const page = await open(`${state}&rows=${rows}`, width, true);
				if (state.includes('nested') && !state.includes('scalar')) await page.getByRole('button', { name: 'Expand all' }).click();
				else if (state.includes('scalar')) await page.getByText('SECRET-single value').waitFor().catch(() => page.getByRole('textbox').waitFor());
				else if (state.includes('edit') === false) await page.getByRole('button', { name: 'Show password' }).click();
				await page.mouse.move(0, 0);
				await page.evaluate(() => document.activeElement?.blur());
				await settled(page);
				shots.push((await page.locator('#rows').screenshot({ animations: 'disabled' })).toString('base64'));
				await page.close();
			}
			const page = await browser.newPage();
			const diff = await page.evaluate(async (sources) => {
				const [a, b] = await Promise.all(sources.map(async (source) => createImageBitmap(await (await fetch(`data:image/png;base64,${source}`)).blob())));
				const read = (image) => { const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d'); context.drawImage(image, 0, 0); return context.getImageData(0, 0, image.width, image.height).data; };
				if (a.width !== b.width || a.height !== b.height) return { size: [a.width, a.height, b.width, b.height] };
				const left = read(a), right = read(b); let count = 0, first = null;
				for (let at = 0; at < left.length; at += 4) if (Math.abs(left[at] - right[at]) + Math.abs(left[at + 1] - right[at + 1]) + Math.abs(left[at + 2] - right[at + 2]) > 6) { count++; first ||= [(at / 4) % a.width, Math.floor(at / 4 / a.width)]; }
				return { count, first };
			}, shots);
			await page.close();
			const name = `${state}-${width}`.replace(/[^a-z0-9]+/gi, '-');
			// One stray pixel is text smoothing where a long trail wraps.
			if (diff.size || diff.count > 2) {
				failures.push({ state, width, ...diff });
				await Promise.all(shots.map((shot, index) => writeFile(join(evidence, `${name}-${index ? 'own' : 'native'}.png`), Buffer.from(shot, 'base64'))));
			} else if (width === 360) await writeFile(join(evidence, `${name}.png`), Buffer.from(shots[1], 'base64'));
		};
		while (states.length) await Promise.all(states.splice(0, 4).map(check));
		assert.deepEqual(failures, [], 'the saved default copy differs from the built-in rows');
		console.log(`ok: ${total} states drawn the same, pixel for pixel`);
	};

	const actions = async () => {
		for (const rows of ['native', 'own', 'saved']) {
			let page = await open(`layout=fields&rows=${rows}`);
			if (rows === 'saved') await page.locator('[data-user-field="user"]').waitFor();
			await page.getByRole('button', { name: 'Copy username' }).click();
			await page.waitForFunction(() => window.fieldRows.clipboard === 'person@example.com');
			// A click on the value itself, inside the native slot, copies too.
			await page.getByText('First line').click();
			await page.waitForFunction(() => window.fieldRows.clipboard === 'First line\nSecond line');
			assert.equal(await page.getByText('SECRET-correct-horse').count(), 0, 'masked');
			await page.getByRole('button', { name: 'Show password' }).click();
			await page.getByText('SECRET-correct-horse').waitFor();
			await page.evaluate(() => window.dispatchEvent(new Event('thingtime:mask-vault-values')));
			await page.getByText('SECRET-correct-horse').waitFor({ state: 'detached' });
			assert.equal(await page.getByRole('link', { name: 'Open website' }).getAttribute('href'), 'https://example.com/login');
			await page.close();

			page = await open(`layout=fields&edit&rows=${rows}`);
			if (rows === 'saved') await page.locator('[data-user-field="user"]').waitFor();
			await page.getByLabel('Label for username').fill('login');
			await page.getByLabel('login', { exact: true }).fill('new@example.com');
			await page.getByLabel('login', { exact: true }).pressSequentially('!!');
			assert.deepEqual((({ label, value: text }) => [label, text])((await value(page)).fields[0]), ['login', 'new@example.com!!']);
			// Menu: opens at its button, moves the row, changes its type, gives focus back.
			const handle = page.getByRole('button', { name: 'Move or change login' });
			await handle.click();
			await page.getByRole('menuitem', { name: 'Move down' }).click();
			assert.deepEqual((await value(page)).fields.slice(0, 2).map((field) => field.id), ['pass', 'user']);
			await closed(page);
			await handle.focus(); await page.keyboard.press('Enter');
			await page.getByRole('menuitemradio', { name: 'Email' }).click();
			assert.equal((await value(page)).fields[1].type, 'email');
			await handle.click(); await page.getByRole('menuitem').first().waitFor(); await page.keyboard.press('Escape');
			await closed(page);
			assert.equal(await handle.evaluate((node) => node === document.activeElement), true, 'focus returns to the menu button');
			await handle.click(); await page.getByRole('menuitem').first().waitFor(); await handle.click();
			await closed(page);
			// Drag the first row under the second by its handle.
			const from = await page.getByRole('button', { name: 'Move or change password' }).boundingBox(), to = await handle.boundingBox();
			await page.mouse.move(from.x + 10, from.y + 10); await page.mouse.down(); await page.waitForTimeout(500);
			await page.mouse.move(from.x + 10, from.y + 30, { steps: 4 }); await page.mouse.move(to.x + 10, to.y + 24, { steps: 8 }); await page.waitForTimeout(150); await page.mouse.up();
			await page.waitForFunction(() => window.fieldRows.value.fields[0].id === 'user');
			assert.equal(await page.getByRole('menuitem').count(), 0, 'a drag does not open the menu');
			await page.waitForTimeout(400);
			await page.getByRole('button', { name: 'Remove notes' }).click();
			assert.equal((await value(page)).fields.some((field) => field.id === 'note'), false);
			await page.getByRole('button', { name: 'add another field' }).first().click();
			await page.getByRole('menuitem', { name: 'Phone' }).click();
			await page.waitForFunction(() => window.fieldRows.value.fields.some((field) => field.type === 'phone'));
			await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Field label');
			await page.keyboard.type('mobile');
			assert.deepEqual((await value(page)).fields.map((field) => field.label), ['login', 'password', 'website', 'one-time code', 'mobile', 'address', 'pin']);
			await page.getByRole('button', { name: 'Edit JSON' }).click();
			await page.getByRole('button', { name: 'Edit individual properties' }).waitFor();
			await page.getByLabel('Section title').fill('Places'); await page.keyboard.press('Enter');
			await page.waitForFunction(() => window.fieldRows.value.fields.at(-1).section === 'Places');
			await page.getByRole('button', { name: 'add another section' }).click();
			await page.waitForFunction(() => window.fieldRows.value.fields.at(-1).section === 'Section');
			await page.getByLabel(rows === 'saved' ? 'Favorite' : 'Favourite').uncheck();
			assert.equal((await value(page)).favorite, false);
			if (rows !== 'native') {
				// Pressing the space around a value starts editing it.
				const box = await page.locator('[data-user-field="site"] [data-user-field-copy]').boundingBox();
				await page.mouse.click(box.x + 60, box.y + 2);
				assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'website');
			}
			await page.close();

			page = await open(`layout=nested&edit&rows=${rows}`);
			if (rows === 'saved') await page.locator('[data-user-field]').first().waitFor();
			await page.getByLabel('columns value').fill('42');
			await page.getByLabel('Name of columns').fill('width'); await page.keyboard.press('Enter');
			assert.equal((await value(page)).width, 42);
			await page.getByLabel('Value type of width').selectOption('text');
			assert.equal((await value(page)).width, '42');
			await page.getByRole('button', { name: 'Expand props' }).click();
			await page.getByLabel('role value').fill('main');
			assert.equal((await value(page)).render.props.role, 'main');
			await page.getByRole('button', { name: 'More for role' }).click();
			await page.getByRole('menuitem', { name: 'Duplicate' }).click();
			await page.waitForFunction(() => window.fieldRows.value.render.props['role copy'] === 'main');
			await page.getByRole('button', { name: 'More for role copy' }).click();
			await page.getByRole('menuitem', { name: 'Remove' }).click();
			await page.waitForFunction(() => !('role copy' in window.fieldRows.value.render.props));
			await page.getByRole('button', { name: 'Add field' }).last().click();
			await page.getByRole('menuitem', { name: /^mode/ }).click();
			await page.waitForFunction(() => window.fieldRows.value.mode === 'list');
			await page.getByRole('button', { name: 'Indent on' }).click();
			await page.getByRole('button', { name: 'Indent off' }).waitFor();
			await page.getByRole('button', { name: 'Collapse all' }).click();
			await page.getByLabel('role value').waitFor({ state: 'detached' });
			await page.close();
			console.log(`ok: every control works with ${rows} rows`);
		}
		// A person's own look, by type and by field, with values still in the app.
		for (const layout of ['fields', 'nested']) {
			const page = await open(`layout=${layout}&rows=custom`, 360);
			await page.locator('[data-user-card]').first().waitFor();
			assert.equal(await page.locator('[data-user-card]').count() > 1, true);
			await page.locator('#rows').screenshot({ path: join(evidence, `custom-${layout}.png`) });
			await page.close();
		}
		console.log('ok: a customised copy draws its own rows');
	};

	const speed = async () => {
		const result = {};
		for (const rows of ['native', 'own']) {
			const page = await open(`layout=nested&edit&case=large&rows=${rows}`, 360);
			const cdp = await page.context().newCDPSession(page);
			await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
			await page.getByRole('button', { name: 'Expand all' }).click();
			await page.getByLabel('Name of row129').waitFor({ timeout: 40_000 });
			await settled(page);
			const input = page.getByLabel('name value').nth(5);
			await input.click();
			const times = [];
			for (const letter of 'typing') {
				await page.evaluate(() => { window.took = new Promise((done) => addEventListener('keydown', () => { const from = performance.now(); requestAnimationFrame(() => setTimeout(() => done(performance.now() - from))); }, { once: true, capture: true })); });
				await page.keyboard.press(letter);
				times.push(await page.evaluate(() => window.took));
			}
			result[rows] = Math.round(times.sort((a, b) => a - b)[3]);
			await page.close();
		}
		console.log(`typing with 391 rows open, 4x slower CPU, 360 px, median ms: ${JSON.stringify(result)}`);
		return result;
	};

	const jobs = { pixels, actions, speed };
	for (const [name, run] of Object.entries(jobs)) if (!only || only === name) await run();
	assert.deepEqual(errors, []);
} finally {
	await browser?.close();
	server?.close();
	await rm(build, { recursive: true, force: true });
}
