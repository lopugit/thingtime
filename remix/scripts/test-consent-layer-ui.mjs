// Real-browser checks for the questions a page's control can bring up (run an Action,
// keep data in the visitor's folder, load rows on open): each one is the top layer of
// the page, and its button answers once it has been on screen.
// Usage: npm run test:consent-layer:browser [-- <directory for screenshots>]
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
const html = '<!doctype html><title>Questions</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>';
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-consent-layer-'));
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/consent-layer.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>({}); export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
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
	const check = async (ask, testId, opener, yes, no, width) => {
		const context = await browser.newContext({ viewport: { width, height: 780 }, serviceWorkers: 'block' });
		const page = await context.newPage();
		page.setDefaultTimeout(15_000);
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(`${origin}/?ask=${ask}`);
		const host = page.getByTestId(testId), answers = () => page.evaluate(() => window.answers);
		const button = (name) => host.getByRole('button', { name, exact: true });
		// The page's own layer lets presses through to what it hides.
		const press = () => page.locator(opener).click();
		await press();
		// A second press at the same moment agrees to nothing.
		assert.equal(await button(yes).isDisabled(), true, `${ask}: waits`);
		await page.evaluate(() => { document.getElementById('cover').style.pointerEvents = 'auto'; });
		const drawn = await host.evaluate((element) => {
			const dialog = element.shadowRoot.querySelector('dialog'), box = dialog.getBoundingClientRect();
			const points = [0.1, 0.5, 0.9].flatMap((x) => [0.1, 0.5, 0.9].map((y) => [box.x + box.width * x, box.y + box.height * y]));
			return { modal: dialog.matches(':modal'), over: points.every(([x, y]) => document.elementFromPoint(x, y) === element), inside: box.x >= 0 && box.right <= innerWidth && box.y >= 0 && box.bottom <= innerHeight, wide: document.documentElement.scrollWidth <= innerWidth };
		});
		assert.deepEqual(drawn, { modal: true, over: true, inside: true, wide: true }, `${ask} ${width}`);
		if (shots) { await mkdir(shots, { recursive: true }); await page.locator('#cover').evaluate((cover) => { cover.style.display = 'none'; }); await page.waitForTimeout(750); await page.screenshot({ path: join(shots, `${ask}-${width}.jpg`), type: 'jpeg', quality: 80 }); await page.locator('#cover').evaluate((cover) => { cover.style.display = ''; }); }
		await page.keyboard.press('Escape');
		await host.waitFor({ state: 'detached' });
		await page.evaluate(() => { document.getElementById('cover').style.pointerEvents = 'none'; });
		await press();
		assert.equal(await button(yes).isDisabled(), true, `${ask}: asked again, waits again`);
		await button(no).click();
		await host.waitFor({ state: 'detached' });
		assert.ok(!(await answers()).some((answer) => answer.endsWith('true')), `${ask}: nothing agreed yet`);
		await press();
		await button(yes).click(); // waits until the button takes a press
		await host.waitFor({ state: 'detached' });
		assert.equal((await answers()).at(-1), `${ask} true`);
		await context.close();
	};
	await Promise.all([360, 1280].flatMap((width) => [
		check('run', 'action-run-confirm', '#ask', 'Run', 'Cancel', width),
		check('data', 'app-data-consent', '#ask', 'Agree and run', 'Not now', width),
		check('load', 'page-load-consent', 'button:text-is("Load them")', 'Agree and load', 'Not now', width)
	]));
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true, shots: shots || null }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
