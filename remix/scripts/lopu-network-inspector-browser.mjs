// Synthetic browser acceptance for the Lopu network inspector (the ⓘ beside
// "Thinking…"). Real React/Chakra TurnBubble, real reducer, real AI task
// client + SharedWorker transport and NDJSON reader, talking HTTP to a fake
// task gateway served by this script's Vite server. No account, database or
// provider: it proves the capture → worker frame → trace store → rendered
// Short/Full views path, masking, placement and layout at desktop and mobile.
//
//   TT_PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs \
//   TT_CHROMIUM_EXECUTABLE=/path/to/chrome node scripts/lopu-network-inspector-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'app');
const fixture = await mkdtemp(join(root, '.network-inspector-browser-'));
const evidence = process.env.TT_NETWORK_INSPECTOR_EVIDENCE_DIR || (await mkdtemp(join(tmpdir(), 'thingtime-network-inspector-evidence-')));
await mkdir(evidence, { recursive: true });

const REQUEST_ID = 'req-inspector-1';
const REQUEST_GRANT = 'GRANT-SECRET-REQUEST';
const STREAM_GRANT = 'GRANT-SECRET-STREAMED';
const output = [
	{ type: 'meta', chatId: 'chat-inspector', userMessageId: 'u1', requestId: REQUEST_ID, model: 'claude-opus-5', effort: 'xhigh', speed: 'fast', provider: 'anthropic', label: 'Claude Opus 5' },
	{ type: 'thinking', text: 'Planning a slider…' },
	{ type: 'delta', text: 'Here is your ' },
	{ type: 'delta', text: 'IRL Date Rate builder ' },
	{ type: 'delta', text: 'with a 0–10 slider.' },
	{ type: 'confirm', id: 'tool-1', name: 'delete_thing', key: 'confirm-key', token: STREAM_GRANT, expiresAt: '2026-12-03T10:00:00Z', summary: 'Delete the old draft' },
	{ type: 'done', stopReason: 'end_turn', usage: { inputTokens: 1200, outputTokens: 340 } }
]
	.map((event) => JSON.stringify(event))
	.join('\n') + '\n';
// what the fake gateway has "saved" so far: nothing → the first part → all of it
const phases = [0, output.indexOf('{"type":"confirm"') + 18, output.length];
let phase = 0;
const task = (available) => ({
	id: 'task-inspector-0001',
	requestId: REQUEST_ID,
	label: 'Lopu chat',
	path: '/api/v1/lopu/chats/reply',
	chatId: 'chat-inspector',
	status: phase === 2 ? 'completed' : 'running',
	stage: 'Thinking',
	createdAt: '2026-12-03T09:00:00Z',
	updatedAt: '2026-12-03T09:00:01Z',
	responseStatus: available > 0 ? 200 : null,
	contentType: 'application/x-ndjson',
	error: null
});
const gateway = {
	name: 'fake-ai-task-gateway',
	configureServer(server) {
		server.middlewares.use((req, res, next) => {
			const url = new URL(req.url, 'http://fixture.invalid');
			const send = (status, body) => {
				res.statusCode = status;
				res.setHeader('Content-Type', 'application/json');
				res.setHeader('Cache-Control', 'no-store');
				res.end(JSON.stringify(body));
			};
			if (url.pathname === '/api/v1/lopu/chats/reply' && req.method === 'POST') {
				let body = '';
				req.on('data', (chunk) => (body += chunk));
				req.on('end', () => {
					assert.equal(JSON.parse(body).requestId, REQUEST_ID);
					send(202, { ok: true, task: task(0) });
				});
				return;
			}
			if (url.pathname === '/api/v1/lopu/tasks' && req.method === 'GET') {
				if (!url.searchParams.get('id')) return send(200, { ok: true, ownerId: 'owner-1', contextKey: 'fixture', tasks: [] });
				const available = phases[phase];
				const offset = Number(url.searchParams.get('offset') || 0);
				return send(200, { ok: true, ownerId: 'owner-1', task: task(available), output: output.slice(offset, available), offset: Math.max(offset, available), length: available });
			}
			next();
		});
	}
};

await writeFile(join(fixture, 'index.html'), '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="./fixture.tsx"></script></body></html>');
await writeFile(
	join(fixture, 'fixture.tsx'),
	`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Box, ChakraProvider } from '@chakra-ui/react';
import { TurnBubble } from '../app/components/Lopu/LopuChatView';
import { initialLopuTurn, reduceLopuTurn } from '../app/components/Lopu/lopuTurnCore';
import { aiTaskFetch, bindAiTaskOwner } from '../app/components/Lopu/aiTasks.client';
import { readNdjson } from '../app/components/Lopu/lopuChatStream';
import { beginLopuHttpTrace, endLopuHttpTrace, recordLopuStreamLine } from '../app/components/Lopu/lopuHttpTrace';
const requestId = ${JSON.stringify(REQUEST_ID)};
function Harness() {
	const [turn, setTurn] = React.useState(() => initialLopuTurn({ requestId, chatId: null, userText: 'Build me a date rater' }));
	React.useEffect(() => {
		bindAiTaskOwner('owner-1');
		beginLopuHttpTrace(requestId);
		(async () => {
			try {
				const response = await aiTaskFetch('/api/v1/lopu/chats/reply', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
					body: JSON.stringify({ requestId, text: 'Build me a date rater', confirmations: [{ key: 'k', token: ${JSON.stringify(REQUEST_GRANT)} }] }) });
				await readNdjson(response, (event) => setTurn((current) => reduceLopuTurn(current, event)), undefined, (line) => recordLopuStreamLine(requestId, line));
				window.replyDone = true;
			} catch (error) {
				window.replyFailure = String(error);
			} finally {
				endLopuHttpTrace(requestId);
			}
		})();
	}, []);
	return <ChakraProvider><main><Box maxW="760px" mx="auto" px={3} py={6}>
		<TurnBubble turn={turn} first last compact={false} canUndo={() => false} onUndo={() => {}} onConfirm={() => {}} onDecline={() => {}} confirmBusy={false} account={null} admin={false} onRetry={() => {}} onContinue={() => {}} showContinue={false} />
	</Box></main></ChakraProvider>;
}
createRoot(document.getElementById('root')).render(<Harness />);
`
);

// Thingtime settings (settings.lopu.*) without the whole provider: a tiny store
// so the inspector's Short/Full choice is written and read back like the real one.
const stubs = {
	'~/components/Thingtime/useThingtime': `import React from 'react';
		let thingtime = { settings: { lopu: {} } }; const listeners = new Set();
		const set = (path, value) => { const keys = path.split('.'); const next = structuredClone(thingtime); let at = next; for (const key of keys.slice(0, -1)) at = at[key] ??= {}; at[keys.at(-1)] = value; thingtime = next; window.fixtureSettings = thingtime.settings.lopu; listeners.forEach((fn) => fn()); };
		window.fixtureSet = set;
		export const useThingtime = () => { const value = React.useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => thingtime); return { thingtime: value, setThingtime: set, loading: false, flushThingtimePersistence: async () => {}, canPersistThingtime: false }; };`,
	'~/api/utils/capabilities/requireCapability.client': 'export const requireThingtimeCapability = async () => {}; export const requireActiveThingtimeCapability = async () => {};'
};
const boundaries = {
	name: 'fixture-boundaries',
	enforce: 'pre',
	async resolveId(id, importer, options) {
		if (id.startsWith('\0')) return null;
		const resolved = await this.resolve(id, importer, { ...options, skipSelf: true });
		const file = resolved?.id?.split('?')[0];
		if (!file || !file.startsWith(app + '/')) return null;
		const key = '~' + file.slice(app.length).replace(/\.(tsx|ts|mts|js)$/, '');
		return key in stubs ? '\0fixture-stub:' + key : null;
	},
	load(id) {
		if (id.startsWith('\0fixture-stub:')) return stubs[id.slice('\0fixture-stub:'.length)];
	}
};

let browser, server;
const results = [];
try {
	server = await createServer({
		configFile: false,
		root,
		plugins: [react(), boundaries, gateway],
		resolve: { alias: { '~': app } },
		worker: { format: 'es', plugins: () => [boundaries] },
		server: { host: '127.0.0.1', port: Number(process.env.TT_NETWORK_INSPECTOR_BROWSER_PORT || 19874), strictPort: true },
		logLevel: 'warn'
	});
	await server.listen();
	const { chromium } = await import(process.env.TT_PLAYWRIGHT_MODULE || 'playwright');
	browser = await chromium.launch({ headless: true, ...(process.env.TT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TT_CHROMIUM_EXECUTABLE } : {}) });
	const fixtureUrl = `http://127.0.0.1:${server.config.server.port}/${fixture.slice(root.length + 1)}/index.html`;
	for (const [label, width, height] of [
		['desktop', 1280, 900],
		['mobile', 390, 844]
	]) {
		phase = 0;
		const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'no-preference', hasTouch: label === 'mobile' });
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(fixtureUrl);
		const trigger = page.getByRole('button', { name: 'Show this reply’s network activity' });
		const popover = page.getByRole('dialog', { name: 'Network activity for this reply' });
		const inside = async () => {
			const box = await popover.boundingBox();
			assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1, `${label}: popover inside the viewport ${JSON.stringify(box)}`);
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: no horizontal page scroll`);
		};

		// 1. Thinking… with the ⓘ beside it, before any output exists
		await page.getByText('Thinking', { exact: false }).waitFor();
		await trigger.waitFor();
		const thinkingRow = await page.getByText('Thinking', { exact: false }).boundingBox();
		const iconBox = await trigger.boundingBox();
		assert.ok(Math.abs(thinkingRow.y + thinkingRow.height / 2 - (iconBox.y + iconBox.height / 2)) < 8, `${label}: ⓘ sits on the Thinking line`);
		await trigger.click();
		await popover.waitFor();
		await popover.getByText('202 Accepted').waitFor();
		await popover.locator('.lopuNetworkExchange[data-status="200"]').first().waitFor();
		assert.match(await popover.innerText(), /POST\s+\/api\/v1\/lopu\/chats\/reply/);
		assert.match(await popover.innerText(), /GET\s+\/api\/v1\/lopu\/tasks\?id=task-inspector-0001&offset=0/);
		assert.match(await popover.innerText(), /task task-inspector-0001 running/);
		assert.equal(await popover.getAttribute('aria-label'), 'Network activity for this reply');
		await inside();
		await page.screenshot({ path: join(evidence, `${label}-thinking-short.png`) });
		results.push(`${label}: ⓘ beside Thinking opens Short view with POST 202 + polling GET 200 rows while live`);

		// closing inside the 150ms enter animation must not leave an invisible,
		// tap-swallowing dialog behind (Chakra/framer leave it visibility:visible)
		const panelBox = await popover.boundingBox();
		for (let cycle = 0; cycle < 4; cycle++) {
			await page.keyboard.press('Escape');
			await popover.waitFor({ state: 'hidden' });
			const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.chakra-popover__content'), { x: panelBox.x + panelBox.width / 2, y: panelBox.y + panelBox.height / 2 });
			assert.equal(hit, false, `${label}: a closed panel never intercepts taps (cycle ${cycle})`);
			await trigger.click();
			await popover.getByText('202 Accepted').waitFor();
		}
		results.push(`${label}: closing mid-animation hides the panel and frees the taps beneath it`);

		// 2. output arrives while the panel stays open: rows update live
		phase = 1;
		await popover.locator('.lopuNetworkStreamRow').filter({ hasText: 'delta' }).waitFor({ timeout: 15000 });
		assert.match(await popover.innerText(), /delta\s*×3[\s\S]*Here is your IRL Date Rate builder with a 0–10 slider\./);
		results.push(`${label}: open panel follows the stream live (deltas folded ×3 with their text)`);
		await page.keyboard.press('Escape');
		await popover.waitFor({ state: 'hidden' });

		// 3. the reply finishes: the ⓘ moves under the bubble beside the meta line
		phase = 2;
		await page.waitForFunction(() => window.replyDone === true, null, { timeout: 20000 });
		assert.equal(await page.evaluate(() => window.replyFailure ?? null), null);
		await page.getByText('Here is your IRL Date Rate builder').waitFor();
		assert.equal(await page.getByText('Thinking', { exact: false }).count(), 0);
		await trigger.waitFor();
		assert.equal(await trigger.count(), 1, `${label}: exactly one ⓘ per reply`);
		await trigger.click();
		await popover.waitFor();
		await popover.getByText('finished').waitFor();
		const short = await popover.innerText();
		assert.match(short, /done[\s\S]*end_turn · 1,200 in \/ 340 out tokens/);
		assert.match(short, /confirm[\s\S]*delete_thing waits for your Confirm/);
		assert.match(short, /task task-inspector-0001 completed/);
		await inside();
		await page.screenshot({ path: join(evidence, `${label}-finished-short.png`) });
		results.push(`${label}: finished reply moves the ⓘ beside the meta line; Short view shows the confirm and done events`);

		// 4. Full: raw HTTP, headers and bodies; the choice is remembered
		await popover.getByRole('button', { name: 'Full', exact: true }).click();
		await popover.locator('pre.lopuNetworkRaw').first().waitFor();
		const full = await popover.innerText();
		assert.match(full, /→ POST \/api\/v1\/lopu\/chats\/reply/);
		assert.match(full, /content-type: application\/json/);
		assert.match(full, /x-thingtime-background-id: req-inspector-1/);
		assert.match(full, /← HTTP 202 Accepted · \d+ ms/);
		assert.match(full, /← HTTP 200 OK · \d+ ms/);
		assert.match(full, /"text": "Build me a date rater"/);
		assert.match(full, /NDJSON stream/i);
		assert.match(full, /"type":"done"/);
		assert.doesNotMatch(full, new RegExp(`${REQUEST_GRANT}|${STREAM_GRANT}`), `${label}: grants are masked`);
		assert.equal(await page.evaluate(() => window.fixtureSettings?.networkInspectorView), 'full');
		await popover.locator('[aria-pressed="true"]', { hasText: 'Full' }).waitFor();
		const scroller = popover.locator('.lopuNetworkInspector > div').nth(1);
		await scroller.evaluate((element) => (element.scrollTop = element.scrollHeight));
		await inside();
		await page.screenshot({ path: join(evidence, `${label}-finished-full.png`) });
		await page.keyboard.press('Escape');
		await popover.waitFor({ state: 'hidden' });
		await trigger.click();
		await popover.locator('pre.lopuNetworkRaw').first().waitFor();
		results.push(`${label}: Full view shows raw requests/responses with headers and bodies, grants masked, choice remembered`);

		// 5. turning the inspector off in settings hides the ⓘ
		await page.keyboard.press('Escape');
		await popover.waitFor({ state: 'hidden' });
		await page.evaluate(() => window.fixtureSet('settings.lopu.networkInspector', false));
		await trigger.waitFor({ state: 'detached' });
		await page.evaluate(() => window.fixtureSet('settings.lopu.networkInspector', true));
		await trigger.waitFor();
		results.push(`${label}: the Network inspector setting hides and restores the ⓘ`);
		assert.deepEqual(errors, []);
		await context.close();
	}
	await writeFile(join(evidence, 'results.json'), JSON.stringify({ kind: 'synthetic actual React components + SharedWorker transport; fake task gateway; no account or provider', results }, null, 2));
	console.log(JSON.stringify({ passed: results.length, evidence, results }, null, 2));
} finally {
	await browser?.close();
	await server?.close();
	await rm(fixture, { recursive: true, force: true });
}
