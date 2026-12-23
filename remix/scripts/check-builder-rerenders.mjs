// Which Components redraw when one page-state key changes? Mounts a saved
// Builder page in the real renderer, types one value into an input bound to
// the key, and reports every Component React rendered again. Also flags
// templates that read `query` whole. Guide: docs/builder-performance.md.
//
//   npm run check:builder-rerenders -- --page <page.json|folder> --key <key>
//     [--value <new value>] [--allow <component>,...] [--json]
//   npm run check:builder-rerenders -- --page <page.json|folder> --lint-only [--json]
//
// The page file is a Builder export (`thingtime.transfer`): { things: [{ id,
// thingtime: ['webpage'] | ['component'], crystal }] }, with one webpage. An
// extra top-level `actionResults: { <source.action>: <result> }` supplies the
// data of source-bound blocks. A folder is every .json file in it, merged.
//
// Exit code: 0 passed, 1 a Component outside --allow re-rendered (or, with
// --lint-only, a template reads `query` whole), 2 the check could not run.
import { createRequire } from 'node:module';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { templateQueryKeys, uiStepsOf } from '../app/components/ComponentsLibrary/componentTemplate.ts';

const QUIET_MS = 1_000, SETTLE_MS = 60_000;
const root = resolve(import.meta.dirname, '..'), require = createRequire(join(root, 'package.json'));

const readPage = async (path) => {
	const files = (await stat(path)).isDirectory() ? (await readdir(path)).filter((name) => name.endsWith('.json')).map((name) => join(path, name)) : [path];
	const parts = await Promise.all(files.map(async (file) => JSON.parse(await readFile(file, 'utf8'))));
	const things = parts.flatMap((part) => part.things || []);
	const pages = things.filter((thing) => thing.thingtime?.includes('webpage'));
	if (pages.length !== 1) throw new Error(`${path} must hold exactly one webpage Thing in "things"; found ${pages.length}`);
	const components = things.filter((thing) => thing.thingtime.includes('component'));
	return {
		blocks: pages[0].crystal.blocks || [], components,
		componentsByRef: Object.fromEntries(components.flatMap((thing) => [thing.id, thing.crystal.componentKey].filter(Boolean).map((ref) => [ref, thing]))),
		actionResults: Object.assign({}, ...parts.map((part) => part.actionResults))
	};
};

// The renderer's own rule decides, one string at a time, so each finding has a path.
const lint = ({ blocks, components }) => {
	const found = [], steps = new Set();
	const walk = (owner, value, path) => {
		if (typeof value === 'string') { if (templateQueryKeys(value) === null) found.push({ ...owner, path, text: value.length > 80 ? `${value.slice(0, 80)}…` : value }); }
		else if (Array.isArray(value)) value.forEach((entry, index) => walk(owner, entry, `${path}[${index}]`));
		else if (value && typeof value === 'object') {
			for (const step of uiStepsOf(value)) steps.add(step);
			for (const [key, entry] of Object.entries(value)) {
				if (key === 'op' && entry === 'query' && steps.has(value)) continue;
				if (templateQueryKeys(key) === null) found.push({ ...owner, path: `${path}.${key}`, text: key });
				walk(owner, entry, `${path}.${key}`);
			}
		}
	};
	// Only the values of source inputs are templates: `query` is a fine input name.
	const inputs = (owner, source) => { for (const [name, value] of Object.entries(source?.inputs || {})) walk(owner, value, `source.inputs.${name}`); };
	const visit = (list) => {
		for (const { id, type, component, html, source, children, ...drawn } of list) {
			for (const [key, value] of Object.entries(drawn)) walk({ block: id }, value, key);
			inputs({ block: id }, source);
			visit(children || []);
		}
	};
	visit(blocks);
	for (const { id, crystal } of components) {
		walk({ component: id }, crystal.render, 'render');
		inputs({ component: id }, crystal.source);
	}
	return found;
};

const componentBlocks = (blocks, componentsByRef) => blocks.flatMap((block) => [
	...(block.type === 'component' ? [{ block: block.id, component: block.component, id: componentsByRef[block.component]?.id, key: componentsByRef[block.component]?.crystal.componentKey, name: componentsByRef[block.component]?.crystal.name }] : []),
	...componentBlocks(block.children || [], componentsByRef)
]);

const loadPlaywright = () => {
	const local = createRequire(import.meta.url);
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => local(process.env.THINGTIME_PLAYWRIGHT), () => local('/opt/node-tools/node_modules/playwright-core')]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};

// Puts a Profiler around what each Component block draws, while bundling: the
// app source is untouched. HtmlThingRenderer and ChakraThingRenderer are what
// LiveTemplate memoises, so their renders are the Component's redraws. Each
// wrapper is memoised on `node` exactly as the renderer it wraps.
const profilers = {
	name: 'component-profilers', setup(build) {
		const wrap = (importer, name, contents) => build.onResolve({ filter: new RegExp(`/${name}$`) }, (args) => (args.importer.endsWith(importer) ? { path: join(args.resolveDir, args.path), namespace: 'profiled', pluginData: contents } : undefined));
		const context = `import React from 'react'; const Block = (globalThis.rerenderBlock ??= React.createContext(null));`;
		for (const name of ['HtmlThingRenderer', 'ChakraThingRenderer']) wrap('/Builder/liveComponent.tsx', name, (path) => `${context}
			export * from ${JSON.stringify(path)}; import { ${name} as Real } from ${JSON.stringify(path)};
			export const ${name} = React.memo(function Profiled({ node }) {
				const block = React.useContext(Block);
				return <React.Profiler id={block} onRender={window.rerenderChecker.record}><Real node={node} /></React.Profiler>;
			});`);
		// The renderer names each block on the error boundary around it.
		wrap('/Builder/WebpageBlocksRenderer.tsx', 'BlockErrorBoundary', (path) => `${context}
			import { BlockErrorBoundary as Real } from ${JSON.stringify(path)};
			export const BlockErrorBoundary = (props) => <Block.Provider value={props.name}><Real {...props} /></Block.Provider>;`);
		build.onLoad({ filter: /.*/, namespace: 'profiled' }, ({ path, pluginData }) => ({ contents: pluginData(path), loader: 'tsx', resolveDir: root }));
	}
};
const synthetic = {
	name: 'synthetic-account', setup(build) {
		const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
		mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.rerenderCheckerApi; export const listUserBadges=async()=>({});`);
		mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
		mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
		mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
		mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
	}
};

const check = async (saved, key, value) => {
	const scratch = await mkdtemp(join(tmpdir(), 'thingtime-builder-rerenders-'));
	const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find((path) => existsSync(path));
	let browser, server;
	try {
		await createRequire(require.resolve('tsx'))('esbuild').build({
			entryPoints: [join(root, 'scripts/builder-rerenders.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'page.js'),
			// The production build with Profiler timings switched on.
			alias: { 'react-dom/client': 'react-dom/profiling' },
			tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error', plugins: [profilers, synthetic]
		});
		const answers = {
			'/': ['text/html', '<!doctype html><title>Builder re-renders</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/page.js"></script>'],
			'/page.js': ['application/javascript', await readFile(join(scratch, 'page.js'))],
			'/page.json': ['application/json', JSON.stringify({ ...saved, key })]
		};
		server = createServer((request, response) => {
			const [type, body] = answers[request.url] || ['text/plain', ''];
			response.writeHead(answers[request.url] ? 200 : 404, { 'Content-Type': type }).end(body);
		}).listen(0, '127.0.0.1');
		await once(server, 'listening');
		const origin = `http://127.0.0.1:${server.address().port}`;
		browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
		const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
		// A saved page may name real photos and maps; the check never leaves this machine.
		await context.route((url) => url.origin !== origin, (route) => route.abort());
		const page = await context.newPage(), errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const settle = async (moment) => {
			try { await page.waitForFunction((quiet) => window.rerenderChecker?.lastAt && performance.now() - window.rerenderChecker.lastAt > quiet, QUIET_MS, { timeout: SETTLE_MS }); }
			catch {
				const busy = await page.evaluate(() => [...new Set([...(window.rerenderChecker?.renders || []).map(({ block }) => block), ...(window.rerenderChecker?.mutations || [])])].filter(Boolean));
				throw new Error(`The page did not settle ${moment} within ${SETTLE_MS / 1000}s. Drawn so far: ${busy.join(', ') || 'nothing'}.${errors.length ? ` Page errors: ${errors.join('; ')}` : ''}`);
			}
		};
		await page.goto(origin);
		await settle('after loading');
		const probe = page.getByLabel('Re-render probe');
		await probe.focus();
		await settle('after focus');
		await page.evaluate(() => window.rerenderChecker.reset());
		await probe.fill(value);
		await settle('after the change');
		const seen = await page.evaluate(() => ({ ...window.rerenderChecker }));
		if (seen.query[key] !== value) throw new Error(`Page state ${JSON.stringify(key)} did not change to ${JSON.stringify(value)}; it is ${JSON.stringify(seen.query[key])}`);
		return { ...seen, errors };
	} finally {
		await browser?.close();
		server?.close();
		await rm(scratch, { recursive: true, force: true });
	}
};

const main = async () => {
	const { values: options } = parseArgs({ options: { page: { type: 'string' }, key: { type: 'string' }, value: { type: 'string', default: 'rerender-check' }, allow: { type: 'string', default: '' }, json: { type: 'boolean' }, 'lint-only': { type: 'boolean' } } });
	if (!options.page || (!options.key && !options['lint-only'])) throw new Error('Usage: --page <page.json|folder> --key <page-state key> [--value <new value>] [--allow <component>,...] [--json], or --page <page.json|folder> --lint-only');
	// npm --prefix runs in remix/; paths are relative to where the command was typed.
	const saved = await readPage(resolve(process.env.INIT_CWD || process.cwd(), options.page));
	const wholeQueryReads = lint(saved);
	const lintLines = wholeQueryReads.map(({ block, component, path, text }) => `  ${component ? `component ${component}` : `block ${block}`}  ${path}  ${JSON.stringify(text)}`);
	const lintText = wholeQueryReads.length ? `Reads "query" whole (redraws on every page-state change):\n${lintLines.join('\n')}` : 'No template reads "query" whole.';
	if (options['lint-only']) {
		const ok = !wholeQueryReads.length;
		console.log(options.json ? JSON.stringify({ ok, wholeQueryReads }) : `${ok ? 'PASS' : 'FAIL'}  ${lintText}`);
		return ok;
	}

	const seen = await check(saved, options.key, options.value);
	const allow = new Set(options.allow.split(',').map((ref) => ref.trim()).filter(Boolean));
	const placed = componentBlocks(saved.blocks, saved.componentsByRef);
	const round = (ms) => Math.round(ms * 10) / 10;
	const rerendered = placed.flatMap((entry) => {
		const renders = seen.renders.filter(({ block }) => block === entry.block);
		return renders.length ? [{ ...entry, renders: renders.length, ms: round(renders.reduce((sum, { ms }) => sum + ms, 0)), allowed: [entry.block, entry.component, entry.id, entry.key].some((ref) => allow.has(ref)) }] : [];
	});
	const report = {
		ok: rerendered.every(({ allowed }) => allowed), key: options.key, value: options.value, components: placed.length, rerendered,
		notDrawn: placed.filter(({ block }) => !seen.drawn.includes(block)).map(({ block }) => block),
		mutations: { records: seen.mutations.length, hosts: [...new Set(seen.mutations)].filter(Boolean), outsideComponents: seen.mutations.filter((host) => !host).length },
		settledMs: round(seen.lastAt - seen.startedAt), reactMs: round(seen.reactMs), wholeQueryReads, missingActions: seen.missingActions, errors: seen.errors
	};
	if (options.json) { console.log(JSON.stringify(report)); return report.ok; }
	const { mutations } = report;
	console.log([
		`${report.ok ? 'PASS' : 'FAIL'}  ${options.key} = ${JSON.stringify(options.value)}: ${rerendered.length} of ${placed.length} Components re-rendered, ${rerendered.filter(({ allowed }) => !allowed).length} not allowed`,
		...rerendered.map(({ block, component, name, renders, ms, allowed }) => `  ${allowed ? 'allowed   ' : 'UNEXPECTED'}  ${block}  (${component}${name ? `, "${name}"` : ''})  ${renders} render${renders === 1 ? '' : 's'}, ${ms} ms`),
		`DOM: ${mutations.records} mutation records in ${mutations.hosts.length} Components${mutations.hosts.length ? ` (${mutations.hosts.join(', ')})` : ''}, ${mutations.outsideComponents} records outside Components`,
		`Time: ${report.settledMs} ms from the input to the last change; ${report.reactMs} ms of React work on the whole page`,
		lintText,
		...(report.notDrawn.length ? [`Not checked, never drawn: ${report.notDrawn.join(', ')}`] : []),
		...(report.missingActions.length ? [`No actionResults for: ${report.missingActions.join(', ')} (their Components drew without data)`] : []),
		...report.errors.map((error) => `Page error: ${error}`)
	].join('\n'));
	return report.ok;
};

try { process.exitCode = (await main()) ? 0 : 1; }
catch (error) { console.error(`check:builder-rerenders: ${error.message}`); process.exitCode = 2; }
