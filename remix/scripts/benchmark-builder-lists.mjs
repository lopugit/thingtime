// Builder list benchmark: a synthetic 69-card page (scripts/builder-list-
// benchmark.browser.tsx) on a 360px phone with the CPU slowed down, measured
// for the interactions that matter on data-heavy pages.
//
//   node scripts/benchmark-builder-lists.mjs [--mode legacy|window|virtual|props] [--runs 3] [--throttle 4] [--root <remix checkout>]
//
// --root bundles the app code of another checkout (for example a worktree of
// main) with this checkout's fixture and dependencies, so "before" and "after"
// run the same page. Each interaction starts from a fresh load.
//
// Per interaction:
//   nextPaintMs   event dispatched → the browser could paint the next frame
//                 (the INP-style number: what a tap or keystroke feels like)
//   firstChangeMs event dispatched → the first DOM change it caused
//   contentMs     event dispatched → the list shows the new state (the
//                 interaction's own check: new count, new first card, …)
//   settledMs     event dispatched → the last DOM change it caused
//   longestFrameMs / blockingMs  long animation frames (>50ms, script plus
//                 style, layout and paint) while it settled, and the total time
//                 beyond 50ms in each (Total Blocking Time over frames)
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1]?.startsWith('--') || all[index + 1] === undefined ? 'true' : all[index + 1]]] : pairs), []));
const here = resolve(import.meta.dirname, '..');
const root = resolve(args.root || here);
const mode = args.mode || 'legacy';
const runs = Number(args.runs) || 3;
const throttle = Number(args.throttle) || 4;
const require = createRequire(join(here, 'package.json'));
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
// The repo's MCP workspace pins Playwright; THINGTIME_PLAYWRIGHT may name any
// installed playwright or playwright-core package directory instead.
const loadPlaywright = () => {
	const local = createRequire(import.meta.url);
	const attempts = [
		() => createRequire(join(here, '../MCP/package.json'))('playwright'),
		() => local(process.env.THINGTIME_PLAYWRIGHT),
		() => local('/opt/node-tools/node_modules/playwright-core')
	];
	for (const attempt of attempts) {
		try {
			return attempt();
		} catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find((path) => existsSync(path));

const scratch = await mkdtemp(join(tmpdir(), 'thingtime-list-benchmark-'));
let browser, server;
try {
	// The fixture sits beside the app code it measures.
	const entry = join(root, 'scripts', `.list-benchmark-${process.pid}.browser.tsx`);
	await copyFile(join(here, 'scripts/builder-list-benchmark.browser.tsx'), entry);
	try {
		await esbuild.build({
			entryPoints: [entry], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'), minify: true,
			tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(here, 'node_modules')], define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
			plugins: [{ name: 'synthetic-account', setup(build) {
				const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
				mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.listBenchmark.api; export const listUserBadges=async()=>({});`);
				mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
				mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
				mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
				mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
			} }]
		});
	} finally {
		await rm(entry, { force: true });
	}
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		const photo = request.url.startsWith('/photo/');
		response.writeHead(200, { 'Content-Type': photo ? 'image/svg+xml' : request.url === '/fixture.js' ? 'application/javascript' : 'text/html', 'Cache-Control': photo ? 'max-age=3600' : 'no-store' });
		response.end(photo ? '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="teal"/></svg>' : request.url === '/fixture.js' ? bundle
			: '<!doctype html><title>List benchmark</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });

	// [what to do, when the list shows its result] — the check sees `initial`:
	// the first card's title, the card order and count just before the event.
	const interactions = {
		'profile tap': [`document.querySelector('[data-user-profile="Cheap"]').click()`, `return document.querySelector('.count')?.textContent?.startsWith('24 ')`],
		'dropdown change': [`const select = document.querySelector('select[aria-label="Body"]'); select.value = 'van'; select.dispatchEvent(new Event('change', { bubbles: true }))`, `return document.querySelector('.count')?.textContent?.startsWith('18 ')`],
		'sort change': [`const select = document.querySelector('select[aria-label="Sort"]'); select.value = 'cheap'; select.dispatchEvent(new Event('change', { bubbles: true }))`, `return [...document.querySelectorAll('.card h2')].map((title) => title.textContent).join() !== initial.order`],
		pagination: [`document.querySelector('[data-user-pager="next"]').click()`, `return document.querySelector('.card h2')?.textContent === 'Listing 12'`],
		'show all': [`document.querySelector('[data-user-pager="all"]').click()`, `return document.querySelectorAll('.card').length > 12 || (document.querySelector('nav.pager [role="status"]')?.textContent || '').includes('1–69')`],
		// One row's per-item $ui state: only that card should draw again.
		...(mode === 'props' ? { 'row details': [`document.querySelectorAll('.more-toggle')[2].click()`, `return document.querySelectorAll('.more').length === 1`] } : {})
	};
	const results = {};
	const measure = async (name, run) => {
		const samples = [];
		for (let attempt = 0; attempt < runs; attempt++) {
			const context = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
			const page = await context.newPage();
			const errors = [];
			page.on('pageerror', (error) => errors.push(error.message));
			const cdp = await context.newCDPSession(page);
			await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
			await page.goto(`${origin}/?mode=${mode}`);
			await page.locator('.card').first().waitFor({ timeout: 60_000 });
			// Let every deferred row land before measuring.
			await page.evaluate(() => new Promise((done) => {
				let last = performance.now();
				const observer = new MutationObserver(() => { last = performance.now(); });
				observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
				const check = () => (performance.now() - last > 1500 ? (observer.disconnect(), done()) : setTimeout(check, 100));
				check();
			}));
			// Long animation frames include rendering work that long tasks miss.
			await page.evaluate(() => {
				window.__longTasks = [];
				const type = PerformanceObserver.supportedEntryTypes.includes('long-animation-frame') ? 'long-animation-frame' : 'longtask';
				new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__longTasks.push({ start: entry.startTime, duration: entry.duration }); }).observe({ type });
			});
			samples.push(await run(page));
			if (errors.length) throw new Error(`${name}: ${errors.join('; ')}`);
			await context.close();
		}
		const median = (key) => { const values = samples.map((sample) => sample[key]).sort((a, b) => a - b); return Math.round(values[Math.floor(values.length / 2)]); };
		results[name] = Object.fromEntries(Object.keys(samples[0]).map((key) => [key, median(key)]));
		console.error(`${mode} · ${name}: ${JSON.stringify(results[name])}`);
	};
	const act = ([script, check]) => async (page) => page.evaluate(async ([source, expect]) => {
		const initial = { title: document.querySelector('.card h2')?.textContent, order: [...document.querySelectorAll('.card h2')].map((title) => title.textContent).join(), cards: document.querySelectorAll('.card').length };
		// The harness runs its own fixed interaction scripts inside the page.
		// eslint-disable-next-line no-new-func
		const shows = new Function('initial', expect);
		let last = performance.now();
		let first = 0;
		let content = 0;
		const observer = new MutationObserver(() => { last = performance.now(); if (!first) first = last; if (!content && shows(initial)) content = last; });
		observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
		const start = performance.now();
		// eslint-disable-next-line no-new-func
		new Function(source)();
		if (!content && shows(initial)) content = performance.now();
		const handlerMs = performance.now() - start;
		await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
		const nextPaintMs = performance.now() - start;
		await new Promise((done) => { const check = () => (performance.now() - last > 600 || performance.now() - start > 60_000 ? done() : setTimeout(check, 50)); check(); });
		observer.disconnect();
		// Any frame overlapping the interaction counts, including the one that
		// dispatched it (synchronous work lands there).
		const tasks = window.__longTasks.filter((task) => task.start + task.duration >= start);
		return {
			handlerMs, nextPaintMs, firstChangeMs: first ? first - start : 0, contentMs: content ? content - start : -1, settledMs: Math.max(0, last - start), longFrames: tasks.length,
			longestFrameMs: tasks.reduce((most, task) => Math.max(most, task.duration), 0), blockingMs: tasks.reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0),
			cards: document.querySelectorAll('.card').length
		};
	}, [script, check]);
	for (const [name, pair] of Object.entries(interactions)) await measure(name, act(pair));
	// Typing: four keystrokes, 150ms apart, into the search field.
	await measure('typing', async (page) => page.evaluate(async () => {
		const field = document.querySelector('input[aria-label="Search"]');
		const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
		const paints = [];
		const first = performance.now();
		for (const value of ['l', 'li', 'lis', 'list']) {
			const start = performance.now();
			setValue.call(field, value);
			field.dispatchEvent(new Event('input', { bubbles: true }));
			await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
			paints.push(performance.now() - start);
			await new Promise((done) => setTimeout(done, 150));
		}
		await new Promise((done) => setTimeout(done, 1500));
		const tasks = window.__longTasks.filter((task) => task.start + task.duration >= first);
		return {
			nextPaintMs: Math.max(...paints), meanPaintMs: paints.reduce((sum, value) => sum + value, 0) / paints.length, longFrames: tasks.length,
			longestFrameMs: tasks.reduce((most, task) => Math.max(most, task.duration), 0), blockingMs: tasks.reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0),
			kept: field.value === 'list' ? 1 : 0
		};
	}));
	console.log(JSON.stringify({ mode, throttle, runs, root, viewport: '360x780', results }, null, 2));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
