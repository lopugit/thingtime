// Real-browser checks for data-tt-keep-scroll, at 360 px (touch) and 1280 px
// (wheel): a list of 200 made-up rows goes back to its place when its view is
// shown again, also when the rows come late; another name, another viewer and a
// reload start at the top; previews and Builder Edit do nothing; and it never
// moves a list that the person has begun to scroll.
// The page is scripts/builder-keep-scroll.browser.tsx.
// Usage: npm run test:builder-keep-scroll:browser [-- <directory for pictures>]
// With a directory it also saves before-<width>.jpg (the list without the name,
// back at its top) and after-<width>.jpg (with the name) at four widths.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

const root = resolve(import.meta.dirname, '..'), require = createRequire(join(root, 'package.json'));
const shots = process.argv[2] && resolve(process.argv[2]);
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const loadPlaywright = () => {
	const local = createRequire(import.meta.url);
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => local(process.env.THINGTIME_PLAYWRIGHT), () => local('/opt/node-tools/node_modules/playwright-core')]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find((path) => existsSync(path));
const html = `<!doctype html><title>data-tt-keep-scroll</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{color-scheme:light dark;--page:#e8ebe6;--ink:#1c221d}
@media (prefers-color-scheme:dark){:root{--page:#121512;--ink:#eef1ec}}
html,body,body *{color:var(--ink)}html,body,body.chakra-ui-light{background:var(--page);margin:0;font-family:system-ui}
.row{border-top:1px solid #8884}</style><div id="root"></div><script type="module" src="/fixture.js"></script>`;
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-builder-keep-scroll-'));
const ROW = 44;
/** The scroll position that puts row 120 100 px below the top of the list. */
const AT_120 = 120 * ROW - 100;
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/builder-keep-scroll.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.keepFixture.api; export const listUserBadges=async()=>({});`);
			// The viewer changes in one tab: the fixture swaps this object and draws the page again.
			mock(/hooks\/useCurrentUser\.tsx?$/, `export const useCurrentUser=()=>window.keepFixture.user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		// A page asks which features its server has before it runs a source.
		if (request.url === '/.well-known/thingtime-capabilities.json') {
			response.writeHead(200, { 'Content-Type': 'application/json' });
			response.end(JSON.stringify({ schemaVersion: 1, origin: `http://${request.headers.host}`, features: { 'api.actions-run': { version: '1.99.0' }, 'api.webpages-resolve': { version: '1.99.0' } } }));
			return;
		}
		const script = request.url === '/fixture.js';
		response.writeHead(200, { 'Content-Type': script ? 'application/javascript' : 'text/html', 'Cache-Control': 'no-store' });
		response.end(script ? bundle : html);
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	const errors = [];

	for (const [width, height, touch] of [[360, 780, true], [1280, 800, false]]) {
		const label = (message) => `${width} px: ${message}`;
		const open = async (path) => {
			const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, serviceWorkers: 'block' });
			const page = await context.newPage();
			page.setDefaultTimeout(30_000);
			page.on('pageerror', (error) => errors.push(error.message));
			await page.goto(`${origin}${path}`);
			await page.locator('#row-1').waitFor({ state: 'attached' });
			const cdp = await context.newCDPSession(page);
			const list = page.locator('.list');
			const top = () => list.evaluate((node) => Math.round(node.scrollTop));
			const frame = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
			const settled = async (read, expected, message) => {
				const deadline = Date.now() + 30_000;
				let actual;
				while (Date.now() < deadline) {
					actual = await read();
					if (Math.abs(actual - expected) <= 2) return;
					await page.waitForTimeout(25);
				}
				assert.fail(label(`${message}: ${actual}, expected ${expected} within 2 px`));
			};
			return {
				context, page, list, top, frame, settled,
				/** Where the list is once it has stopped moving. */
				rest: async () => {
					for (let last = -1; ; await page.waitForTimeout(150)) {
						const now = await top();
						if (now === last) return now;
						last = now;
					}
				},
				/** Where a row is, in px below the top of the list. */
				place: (row) => page.evaluate((id) => {
					const element = document.getElementById(id);
					return element ? Math.round((element.getBoundingClientRect().top - document.querySelector('.list').getBoundingClientRect().top) * 10) / 10 : null;
				}, `row-${row}`),
				/** Put the list somewhere as a script does. The browser reports it as a scroll, so it is remembered. */
				scrollTo: async (to) => {
					await list.evaluate((node, value) => node.scrollTo({ top: value, behavior: 'instant' }), to);
					await frame();
				},
				/** The person scrolls the list down by `by` px, with a finger or the wheel. */
				personScrolls: async (by) => {
					const box = await list.boundingBox();
					const x = box.x + box.width / 2, y = box.y + box.height - 60;
					if (!touch) {
						await page.mouse.move(x, y);
						await page.mouse.wheel(0, by);
					} else {
						const send = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x, y: at }] });
						await send('touchStart', y);
						for (let step = 1; step <= 8; step++) { await send('touchMove', y - (by * step) / 8); await page.waitForTimeout(16); }
						await page.waitForTimeout(160);
						await send('touchEnd');
					}
					await frame();
				},
				/** Record the list's position at each frame, from the moment it is drawn. */
				watchFrames: () => page.evaluate(() => {
					window.tops = [];
					window.sampling = true;
					const tick = () => {
						const node = document.querySelector('.list');
						if (node) window.tops.push(Math.round(node.scrollTop));
						if (window.sampling) requestAnimationFrame(tick);
					};
					requestAnimationFrame(tick);
				}),
				frames: () => page.evaluate(() => { window.sampling = false; return window.tops; }),
				/** Open the detail from a row that is in sight, and come back. */
				away: async (row) => {
					await page.locator(`#row-${row} .open`).click();
					await page.locator('.detail').waitFor();
					assert.equal(await list.count(), 0, label('the list is not drawn while the detail shows'));
				},
				/** Back to the list; with `to`, wait until it is there (its rows draw in steps). */
				back: async (to) => {
					await page.locator('.back').click();
					await list.waitFor();
					if (to !== undefined) await settled(top, to, 'the list is back where it was');
				}
			};
		};
		// A long list draws its rows in steps, so the way back may take a few frames. It only goes forward.
		const forward = (frames, message) => assert.ok(frames.length > 0 && frames.every((value, index) => value >= (frames[index - 1] ?? 0)) && Math.abs(frames.at(-1) - AT_120) <= 2, label(`${message}: ${[...new Set(frames)]}`));
		const near = (actual, expected, message) => assert.ok(actual !== null && Math.abs(actual - expected) <= 2, label(`${message}: ${actual}, expected ${expected} within 2 px`));

		// ---- The rows are there at once.
		const view = await open('/');
		const { page } = view;
		assert.equal(await view.top(), 0, label('a first visit starts at the top'));

		// Remembering draws nothing: no element changes and no other Component is drawn again.
		const roll = await page.locator('.roll').textContent();
		await page.evaluate(() => {
			window.changed = [];
			new MutationObserver((records) => { for (const { target, type } of records) window.changed.push(`${target.nodeName} ${type}`); }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
		});
		for (const to of [800, 2400, AT_120]) await view.scrollTo(to);
		assert.deepEqual([await page.evaluate(() => window.changed), await page.locator('.roll').textContent()], [[], roll], label('scrolling changes nothing on the page'));
		const place = await view.place(120);
		near(place, 100, 'row 120 is 100 px below the top of the list');

		// To the detail and back: the same row at the same place, from the first frame.
		await view.away(121);
		await view.watchFrames();
		await view.back(AT_120);
		near(await view.place(120), place, 'row 120 is back at its place');
		await view.frame();
		const frames = await view.frames();
		forward(frames, 'it goes straight there');
		assert.ok(frames[0] > AT_120 - 1000 && new Set(frames).size <= 3, label(`it never shows its top and does not animate: ${[...new Set(frames)]}`));

		// A selection made while away does not move it. One made while the list shows does.
		await view.away(121);
		await page.locator('.pick-5').click();
		await view.back(AT_120);
		near(await view.place(120), place, 'the remembered position wins over a row that was already selected');
		await page.locator('.pick-60').click();
		await view.settled(async () => { const at = await view.place(60); return at !== null && at >= 0 && at <= (await view.list.boundingBox()).height - ROW ? 0 : 1; }, 0, 'a selection that changes scrolls its row into view');
		// The list asks for smooth scrolling, and a smooth scroll that is still going would win over the next line.
		await view.rest();
		await view.scrollTo(AT_120);

		// Another name starts at the top and has its own position.
		await page.locator('.group-b').click();
		await view.settled(view.top, 0, 'a list that takes another name starts at the top');
		await view.scrollTo(30 * ROW - 100);
		await view.away(31);
		await view.back(30 * ROW - 100);
		near(await view.place(30), 100, 'the second name has its own position');
		await page.locator('.group-a').click();
		await view.settled(view.top, 0, 'a third name starts at the top too');

		// A $ui scroll from a control in the list is remembered like any other position.
		await view.scrollTo(50 * ROW);
		await page.locator('.top').click();
		await view.settled(view.top, 0, 'the button in the list scrolls it to the top');
		await view.away(2);
		await view.back();
		await view.settled(view.top, 0, 'and the top is what comes back');

		// A preview and Builder Edit do nothing, and leave the memory as it is.
		const redraw = async (mode) => {
			await page.evaluate((next) => window.keepFixture.show(next), mode);
			await view.list.waitFor();
			await page.waitForTimeout(600);
		};
		await redraw({ interactive: false });
		assert.equal(await view.top(), 0, label('a preview starts at the top'));
		await redraw({ interactive: true, editing: true });
		assert.equal(await view.top(), 0, label('Builder Edit starts at the top'));

		// Another viewer in the same tab starts at the top. The first viewer's position is still theirs.
		await redraw({ editing: false, viewer: 'viewer-two' });
		await page.locator('#row-1').waitFor({ state: 'attached' });
		assert.equal(await view.top(), 0, label('another viewer starts at the top'));
		await view.scrollTo(10 * ROW);
		await page.evaluate(() => window.keepFixture.show({ viewer: 'viewer-one' }));
		await view.settled(view.top, AT_120, 'the first viewer is back where they were, after the page was drawn from nothing');
		near(await view.place(120), place, 'with row 120 at its place');

		// A reload forgets.
		await page.reload();
		await page.locator('#row-1').waitFor({ state: 'attached' });
		await page.waitForTimeout(600);
		assert.equal(await view.top(), 0, label('a reload starts at the top'));
		await view.context.close();

		// ---- The rows come 300 ms after the list is drawn.
		const late = await open('/?late=300');
		await late.scrollTo(AT_120);
		const latePlace = await late.place(120);
		await late.away(121);
		await late.watchFrames();
		await late.back();
		await late.settled(late.top, AT_120, 'it goes there when the rows come');
		near(await late.place(120), latePlace, 'row 120 is back at its place');
		await late.frame();
		const lateFrames = await late.frames();
		forward(lateFrames, 'it waits at the top, then goes straight there');
		assert.ok(new Set(lateFrames).size <= 4, label(`it does not animate: ${[...new Set(lateFrames)]}`));
		await late.context.close();

		// ---- It never fights the person. The rows come after 1.5 s; the person scrolls before that.
		const own = await open('/?late=1500');
		await own.scrollTo(AT_120);
		await own.away(121);
		await own.back();
		await own.personScrolls(30);
		await own.page.locator('#row-200').waitFor({ state: 'attached' });
		await own.page.waitForTimeout(400);
		assert.ok((await own.top()) < 200, label(`the rows came and the list stayed with the person: ${await own.top()}`));
		// From then on the person's own position is what is remembered.
		await own.personScrolls(300);
		const chosen = await own.rest();
		assert.ok(chosen > 100 && chosen < 1500, label(`the person scrolled to ${chosen}`));
		const openable = Math.ceil((chosen + 100) / ROW) + 1;
		await own.away(openable);
		await own.back();
		await own.page.locator('#row-200').waitFor({ state: 'attached' });
		await own.settled(own.top, chosen, 'what the person chose is what comes back');
		await own.context.close();

		// ---- Windowed rows of one height.
		const virtual = await open('/?virtual');
		await virtual.scrollTo(AT_120);
		await virtual.page.locator('#row-121').waitFor();
		const virtualPlace = await virtual.place(120);
		await virtual.away(121);
		await virtual.back(AT_120);
		await virtual.page.locator('#row-120').waitFor();
		near(await virtual.place(120), virtualPlace, 'a virtualized list is back at its place');
		await virtual.context.close();
	}
	// Pictures: row 120 is put 100 px below the top of the list, the detail is opened and closed.
	if (shots) {
		await mkdir(shots, { recursive: true });
		for (const width of [360, 768, 1280, 1440]) for (const [name, path] of [['before', '/?plain'], ['after', '/']]) {
			const context = await browser.newContext({ viewport: { width, height: width < 700 ? 780 : 800 }, serviceWorkers: 'block' });
			const page = await context.newPage();
			page.setDefaultTimeout(30_000);
			page.on('pageerror', (error) => errors.push(error.message));
			await page.goto(`${origin}${path}`);
			await page.locator('#row-1').waitFor({ state: 'attached' });
			await page.locator('.list').evaluate((node, top) => node.scrollTo({ top, behavior: 'instant' }), AT_120);
			await page.locator('#row-121 .open').click();
			await page.locator('.back').click();
			await page.locator('#row-1').waitFor({ state: 'attached' });
			await page.waitForTimeout(300);
			assert.equal(await page.locator('.list').evaluate((node) => Math.round(node.scrollTop)), name === 'before' ? 0 : AT_120, `${name}-${width}: without the name the list is at its top, with it at row 120`);
			await page.screenshot({ path: join(shots, `${name}-${width}.jpg`), type: 'jpeg', quality: 70 });
			await context.close();
		}
	}
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true, shots: shots || null }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
