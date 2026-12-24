// Browser check: showing the owner a Thing's URL name in the address is not a
// navigation. A page whose setup (activation) sets page state keeps that state,
// its reads and its query on every address that opens it. Also: Visit and Deploy
// in the Builder save what changed, and nothing when nothing changed.
// Usage: npm run test:url-name-address:browser [-- <screenshot directory>]
// Set THINGTIME_PLAYWRIGHT to a playwright package directory when MCP/ has none.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { gotoPage, reloadPage } from './lib/load-page.mjs';

const root = resolve(import.meta.dirname, '..'), require = createRequire(import.meta.url);
const { ports } = require('./worktree-ports.cjs').resolveDevContext();
const directory = process.argv.slice(2).find((value) => value !== '--'), screenshots = directory && resolve(directory);
const loadPlaywright = () => {
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => require(process.env.THINGTIME_PLAYWRIGHT)]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};
const origin = `http://127.0.0.1:${ports.web}`;
const html = '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/scripts/url-name-address.browser.fixture.tsx"></script></html>';
const vite = await createServer({
	root, configFile: false, envDir: false, publicDir: false,
	resolve: { alias: { '~': join(root, 'app') } },
	server: { host: '127.0.0.1', port: ports.web, strictPort: true, hmr: false },
	plugins: [{ name: 'url-name-address-fixture', configureServer(server) {
		server.middlewares.use(async (request, response, next) => {
			if (!/^\/(p|t|thing|start|builder)(\/|\?|$)/.test(request.url || '')) return next();
			try {
				response.setHeader('content-type', 'text/html');
				response.end(await server.transformIndexHtml(request.url, html));
			} catch (error) { next(error); }
		});
	} }]
});

const ID = '11111111-2222-4333-8444-555555555555', NAME = 'route-planner', KEY = 'planner-key', OTHER = '99999999-2222-4333-8444-555555555555', MADE = '77777777-2222-4333-8444-555555555555';
const ui = (inputs) => ({ 'data-tt-action': '$ui', 'data-tt-action-inputs': inputs });
const blocks = [{ id: 'app', type: 'container', source: { action: 'fixture-read', inputs: { routeId: '{query.routeId}' } }, children: [
	{ id: 'title', type: 'element', tag: 'h1', text: 'Delivery round' },
	{ id: 'stops', type: 'element', tag: 'p', text: 'Stops: {result.text}' },
	{ id: 'error', type: 'element', tag: 'p', text: 'Problem: {error}' },
	{ id: 'state', type: 'element', tag: 'p', props: { id: 'fixture-state' }, text: 'Route {query.routeId}, view {query.view}, note {query.note}' },
	{ id: 'note', type: 'element', tag: 'button', text: 'Remember a note', props: ui({ op: 'set', scope: 'page', key: 'note', value: 'kept', persist: 'local' }) }
] }];
const thingOf = (urlName, id = ID) => ({
	id, thingtime: ['webpage'], author: { id: 'fixture-owner', username: 'ada' }, ownerId: 'fixture-owner', acl: ['tt:user'], ...(urlName ? { urlName } : {}),
	createdAt: '2026-12-25T00:00:00.000Z', updatedAt: '2026-12-25T00:00:00.000Z',
	crystal: { name: 'Delivery round', pageKey: KEY, blocks: id === OTHER ? JSON.parse(JSON.stringify(blocks).replace('Delivery round', 'Other round')) : blocks, activationAction: { action: 'fixture-setup', cadence: 'open', queryResult: { routeId: 'route.id' } } }
});
const versions = ['webpages-resolve', 'actions-run', 'things', 'things-update', 'thing-url-names', 'attachment-content', 'mongodb-endpoint', 'timeline', 'things-storage-policy'].map((name) => [`api.${name}`, { version: name === 'thing-url-names' ? '1.0.0' : '1.999.0' }]);

/** Load options: an aborted load read and ran things too; they are not counted. */
const uncounted = (calls) => {
	const { reads, setups, sources } = structuredClone(calls);
	return { again: () => Object.assign(calls, structuredClone({ reads, setups, sources })) };
};

/** One browser page with its own server state: `named` is the URL name, or null. */
async function open(context, path, { named = NAME, setupMs = 400 } = {}) {
	const page = await context.newPage();
	const calls = { reads: [], setups: 0, sources: [], errors: [], named };
	page.setDefaultTimeout(30_000);
	page.on('pageerror', (error) => calls.errors.push(error.message));
	await page.route(origin + '/api/**', (route) => route.fulfill({ json: { ok: true } }));
	await page.route('**/.well-known/thingtime-capabilities.json', (route) => route.fulfill({ json: { schemaVersion: 1, origin, features: Object.fromEntries(versions) } }));
	// What a save asks first: may this Thing be written in the cloud.
	await page.route(origin + '/api/v1/things/storage-policy?**', (route) => route.fulfill({ json: {
		ok: true, canEdit: true, source: { id: new URL(route.request().url()).searchParams.get('id'), revision: 'one', sourceHash: 'a'.repeat(64) }, device: null,
		policy: { revision: null, cloudSync: true, defaultLocalAvailability: 'inherit', automaticDownloadDeviceId: null }
	} }));
	await page.route(origin + '/api/v1/webpages/resolve?**', (route) => {
		const id = new URL(route.request().url()).searchParams.get('id');
		calls.reads.push(id);
		const other = calls.other && id !== ID;
		return route.fulfill({ json: { ok: true, source: calls.source || 'user', components: [], page: thingOf(other ? null : calls.named, other ? OTHER : ID) } });
	});
	await page.route(origin + '/api/v1/actions/run', async (route) => {
		const { action, inputs, activationPageId } = route.request().postDataJSON();
		if (action === 'fixture-setup') {
			calls.setups += 1;
			await new Promise((done) => setTimeout(done, setupMs));
			return route.fulfill({ json: { ok: true, status: 'ok', cache: 'private', result: { route: { id: activationPageId === OTHER ? 'route-8' : 'route-7' } } } });
		}
		calls.sources.push(inputs?.routeId ?? null);
		return route.fulfill({ json: inputs?.routeId ? { ok: true, status: 'ok', cache: 'private', result: { text: '12 of 12 loaded' } }
			: { ok: true, status: 'error', error: 'Input routeId is required', reason: 'Input routeId is required' } });
	});
	await gotoPage(page, origin + path, uncounted(calls));
	return { page, calls };
}
const address = (page) => page.evaluate(() => location.pathname + location.search + location.hash);
// The rows may be drawn from the cache, so the setup result counts too.
const shown = async (page, path, calls) => {
	try { await page.waitForFunction((text) => document.body.innerText.includes(text) && document.body.innerText.includes('Route route-7'), 'Stops: 12 of 12 loaded', { timeout: 6000 }); }
	catch { throw new Error(`${path} shows no data: ${JSON.stringify({ address: await address(page), calls, text: (await page.locator('body').innerText()).slice(0, 400) })}`); }
};

async function exercise(context, profile) {
	const failures = [];
	// 1. Every address of a named page.
	for (const [form, reference] of Object.entries({ id: ID, pageKey: KEY, name: NAME, full: `ada/${NAME}` })) for (const base of ['p', 't']) {
		const path = `/${base}/${reference}?view=map#stops`;
		const { page, calls } = await open(context, path);
		try {
			await page.getByText('Delivery round').first().waitFor();
			await page.waitForTimeout(700);
			if (screenshots && base === 'p') await page.screenshot({ path: join(screenshots, `${profile}-${form}.png`) });
			await shown(page, path, calls);
			assert.equal(await address(page), `/${base}/ada/${NAME}?view=map#stops`, 'the address has the name, the query and the hash');
			assert.equal(await page.locator('#fixture-state').innerText(), 'Route route-7, view map, note');
			assert.equal(calls.setups, 1, 'one setup run');
			assert.equal(new Set(calls.reads).size, 1, 'the page is read by one reference');
			assert.deepEqual(calls.sources.filter((id) => id === null).length <= 1, true, 'no read without the setup result after it');
			assert.equal(await page.evaluate(() => window.fixtureLocations.filter((key, at, all) => key !== all[at - 1]).length), 1, 'the router saw no navigation');
			// Page state that a control sets stays through a reload on the new address.
			await page.getByRole('button', { name: 'Remember a note' }).click();
			await page.waitForFunction(() => document.querySelector('#fixture-state').innerText.endsWith('note kept'));
			await reloadPage(page, uncounted(calls));
			await page.waitForFunction(() => document.querySelector('#fixture-state')?.innerText === 'Route route-7, view map, note kept');
			await shown(page, `${path} reloaded`, calls);
			assert.equal(calls.setups, 2, 'one setup run for each opening');
			assert.equal(await address(page), `/${base}/ada/${NAME}?view=map#stops`);
			assert.deepEqual(calls.errors, []);
		} catch (error) { failures.push(`${profile} ${base} ${form}: ${error.message}`); }
		await page.evaluate(() => localStorage.clear());
		await page.close();
	}
	if (failures.length) throw new Error(failures.join('\n\n'));

	// 2. Back and Forward: the name takes the place of the id, it adds no entry.
	{
		const { page, calls } = await open(context, `/start?to=/p/${ID}`);
		await page.getByRole('link', { name: 'Open it' }).click();
		await shown(page, 'opened from a link', calls);
		assert.equal(await address(page), `/p/ada/${NAME}`);
		const entries = await page.evaluate(() => history.length);
		await page.goBack();
		await page.getByRole('link', { name: 'Open it' }).waitFor();
		assert.equal(await address(page), `/start?to=/p/${ID}`);
		await page.goForward();
		await shown(page, 'forward again', calls);
		assert.equal(await address(page), `/p/ada/${NAME}`);
		assert.equal(await page.evaluate(() => history.length), entries);
		await page.close();
	}
	// The scroll position belongs to the page, not to the form of its address.
	for (const reference of [ID, NAME, `ada/${NAME}`]) {
		const { page, calls } = await open(context, `/p/${reference}?tall=1`);
		await page.waitForFunction((path) => location.pathname === path, `/p/ada/${NAME}`);
		await shown(page, 'before the scroll', calls);
		await page.evaluate(() => scrollTo(0, 900));
		await reloadPage(page, uncounted(calls));
		await shown(page, 'after the reload', calls);
		await page.waitForTimeout(300);
		assert.equal(await page.evaluate(() => scrollY), 900, `${profile}: the first reload of /p/${reference} keeps the scroll position`);
		await page.close();
	}

	// 3. A page without a name keeps the address it was opened with.
	{
		const { page, calls } = await open(context, `/p/${ID}?view=map#stops`, { named: null });
		await shown(page, 'without a name', calls);
		assert.equal(await address(page), `/p/${ID}?view=map#stops`);
		// Its owner names it while it is open, then changes and frees the name.
		const rename = async (urlName) => {
			calls.named = urlName;
			const before = calls.reads.length;
			await page.evaluate(([id, name]) => window.dispatchEvent(new CustomEvent('thingtime:url-names-changed', { detail: { id, urlName: name } })), [ID, urlName ?? undefined]);
			for (let tries = 0; calls.reads.length === before && tries < 100; tries += 1) await page.waitForTimeout(20);
			assert.ok(calls.reads.length > before, 'the page is read again after a change of name');
			await page.waitForTimeout(200);
			await shown(page, `named ${urlName}`, calls);
			assert.match(await page.locator('#fixture-state').innerText(), /^Route route-7, view map, note kept$/);
		};
		await page.getByRole('button', { name: 'Remember a note' }).click();
		await page.waitForFunction(() => document.querySelector('#fixture-state').innerText.endsWith('note kept'));
		await rename(NAME);
		assert.equal(await address(page), `/p/ada/${NAME}?view=map#stops`);
		await rename('second-name');
		assert.equal(await address(page), '/p/ada/second-name?view=map#stops');
		await rename(null);
		assert.equal(await address(page), `/p/${ID}?view=map#stops`);
		assert.equal(calls.setups, 1, 'naming a page does not run its setup again');
		assert.deepEqual(calls.errors, []);
		await page.close();
	}
	// 4. A page opened by a name that is then freed goes on reading its own id,
	// also after a control changes the query of the address.
	{
		const { page, calls } = await open(context, `/p/ada/${NAME}`);
		await shown(page, 'by its name', calls);
		await page.getByRole('button', { name: 'Remember a note' }).click();
		calls.named = 'second-name';
		await page.evaluate((id) => window.dispatchEvent(new CustomEvent('thingtime:url-names-changed', { detail: { id, urlName: 'second-name' } })), ID);
		await page.waitForFunction(() => location.pathname === '/p/ada/second-name');
		await page.waitForTimeout(300);
		await shown(page, 'after the rename', calls);
		assert.equal(await page.locator('#fixture-state').innerText(), 'Route route-7, view , note kept');
		assert.equal(calls.setups, 1, 'a rename does not run the setup again');
		await page.evaluate(() => window.fixtureNavigate('?view=list'));
		await page.waitForFunction(() => location.pathname + location.search === '/p/ada/second-name?view=list');
		assert.equal(calls.reads.at(-1), ID);
		assert.equal(await page.getByText('Delivery round').first().isVisible(), true);
		await page.close();
	}
	// 5. A name that moves to another Thing while its page is open. The router may
	// still have the name, so that page loads again by its id; no change of the
	// query opens the other Thing, and a link to the name does.
	const move = async (page, calls) => {
		calls.other = true;
		calls.named = null;
		await page.evaluate(([id, name]) => window.dispatchEvent(new CustomEvent('thingtime:url-names-changed', { detail: { id, urlName: name } })), [OTHER, NAME]);
	};
	for (const [reference, setups] of [[ID, 1], [KEY, 1], [NAME, 2], [`ada/${NAME}`, 2]]) {
		const { page, calls } = await open(context, `/p/${reference}?view=map#stops`);
		await shown(page, 'before the move', calls);
		await page.getByRole('button', { name: 'Remember a note' }).click();
		await page.waitForFunction(() => document.querySelector('#fixture-state').innerText.endsWith('note kept'));
		await move(page, calls);
		await page.waitForFunction((path) => location.pathname === path, `/p/${ID}`);
		await page.waitForTimeout(500);
		await shown(page, 'after the move', calls);
		assert.equal(await page.locator('#fixture-state').innerText(), 'Route route-7, view map, note kept');
		assert.equal(await address(page), `/p/${ID}?view=map#stops`);
		const setupRuns = calls.setups;
		await page.evaluate(() => window.fixtureNavigate('?view=list'));
		await page.waitForFunction(() => document.querySelector('#fixture-state')?.innerText.includes('view list'));
		await page.waitForTimeout(300);
		assert.equal(await address(page), `/p/${ID}?view=list`);
		assert.equal(await page.getByText('Other round').count(), 0, 'a change of the query keeps the page');
		assert.equal(setupRuns, setups, `setup runs of ${reference}`);
		assert.equal(calls.reads.at(-1) === ID || calls.reads.at(-1) === reference, true);
		await page.evaluate((path) => window.fixtureNavigate(path), `/p/ada/${NAME}`);
		await page.getByText('Other round').first().waitFor();
		await page.waitForFunction(() => document.querySelector('#fixture-state').innerText.startsWith('Route route-8'));
		assert.equal(await address(page), `/p/ada/${NAME}`);
		await page.evaluate(() => localStorage.clear());
		await page.close();
	}
	// Edit in the Builder opens the editor of the same page, by its id or by the moved name.
	for (const reference of [ID, NAME]) {
		const { page, calls } = await open(context, `/builder?page=${reference}&mode=view`);
		await page.getByText('Delivery round').first().waitFor();
		const wide = page.getByRole('button', { name: 'Edit', exact: true });
		const compact = page.getByRole('button', { name: 'Page mode: View' });
		await wide.or(compact).first().waitFor();
		await move(page, calls);
		await page.waitForTimeout(300);
		const before = calls.reads.length;
		if (await wide.isVisible()) await wide.click();
		else {
			await compact.click();
			await page.getByRole('menuitemradio', { name: 'Edit' }).click();
		}
		await page.waitForFunction(() => new URLSearchParams(location.search).get('mode') === 'edit');
		await page.waitForTimeout(500);
		assert.ok(calls.reads.slice(before).every((id) => id === ID), `Edit reads only this page: ${calls.reads}`);
		assert.ok(await page.getByText('Delivery round').count());
		assert.equal(await page.getByText('Other round').count(), 0);
		await page.close();
	}
	// Unsaved edits stay after a rename, and a page whose name moved waits for them.
	{
		const { page, calls } = await open(context, `/p/ada/${NAME}?draft=1`);
		const text = () => page.locator('#fixture-draft').innerText();
		const drafted = (value) => page.waitForFunction((expected) => document.querySelector('#fixture-draft')?.innerText === expected, value, { timeout: 5000 }).catch(async () => { throw new Error(`expected "${value}", got "${await text()}"`); });
		await drafted(`${ID} clean ready: app`);
		await page.getByRole('button', { name: 'Change blocks' }).click();
		await drafted(`${ID} dirty ready: mine`);
		calls.named = 'second-name';
		const before = calls.reads.length;
		await page.evaluate((id) => window.dispatchEvent(new CustomEvent('thingtime:url-names-changed', { detail: { id, urlName: 'second-name' } })), ID);
		for (let tries = 0; calls.reads.length === before && tries < 100; tries += 1) await page.waitForTimeout(20);
		assert.equal(calls.reads.at(-1), ID, 'read by its id');
		await page.waitForTimeout(300);
		await drafted(`${ID} dirty ready: mine`);
		await page.close();

		const moved = await open(context, `/p/ada/${NAME}?draft=1`);
		await moved.page.getByRole('button', { name: 'Change blocks' }).click();
		await moved.page.waitForFunction(() => document.querySelector('#fixture-draft').innerText.includes('dirty'));
		await move(moved.page, moved.calls);
		await moved.page.waitForTimeout(400);
		await moved.page.evaluate(() => window.fixtureNavigate('?draft=2'));
		await moved.page.waitForTimeout(400);
		assert.equal(await moved.page.locator('#fixture-draft').innerText(), `${ID} dirty ready: mine`, 'the unsaved edits stay');
		assert.equal(await address(moved.page), `/p/${ID}?draft=2`);
		await moved.page.evaluate(() => { window.fixtureSameDocument = true; });
		await moved.page.getByRole('button', { name: 'Discard' }).click();
		await moved.page.waitForFunction((value) => !window.fixtureSameDocument && document.querySelector('#fixture-draft')?.innerText === value, `${ID} clean ready: app`);
		assert.equal(moved.calls.reads.at(-1), ID);
		await moved.page.close();
	}
	// 6. A real navigation starts new page state, also to another Thing while the
	// setup of the first one still runs.
	{
		const { page, calls } = await open(context, `/p/${ID}?view=map`);
		await page.waitForFunction((path) => location.pathname === path, `/p/ada/${NAME}`);
		calls.other = true;
		await page.evaluate((id) => window.fixtureNavigate(`/p/${id}`), OTHER);
		await page.getByText('Other round').first().waitFor();
		await page.waitForTimeout(900);
		assert.equal(await page.locator('#fixture-state').innerText(), 'Route route-8, view , note', 'no result of the first page');
		calls.other = false;
		await page.goBack();
		await page.getByText('Delivery round').first().waitFor();
		await shown(page, 'back', calls);
		assert.equal(await address(page), `/p/ada/${NAME}?view=map`);
		await page.evaluate(() => window.fixtureNavigate('?view=list'));
		await page.waitForFunction(() => document.querySelector('#fixture-state').innerText.includes('view list'));
		assert.equal(await address(page), `/p/ada/${NAME}?view=list`);
		await page.close();
	}
	// 7. The page of a Thing.
	for (const reference of [ID, NAME, `ada/${NAME}`]) {
		const { page, calls } = await open(context, '/start?to=/start');
		const reads = [];
		await page.route(origin + '/api/v1/things?**', (route) => { reads.push(new URL(route.request().url()).search); return route.fulfill({ json: { ok: true, thing: { ...thingOf(NAME), thingtime: ['data'], crystal: { title: 'Fixture notes' } } } }); });
		await gotoPage(page, `${origin}/thing/${reference}?from=things#data`, { again: () => { reads.length = 0; } });
		await page.waitForFunction((path) => location.pathname === path, `/thing/ada/${NAME}`, { timeout: 10000 }).catch(async () => {
			throw new Error(`/thing/${reference} (${profile}) stays at ${JSON.stringify({ address: await address(page), reads, errors: calls.errors, text: (await page.locator('body').innerText()).slice(0, 400) })}`);
		});
		await page.getByText('Fixture notes').first().waitFor();
		assert.equal(await address(page), `/thing/ada/${NAME}?from=things#data`);
		assert.equal(await page.evaluate(() => window.fixtureLocations.filter((key, at, all) => key !== all[at - 1]).length), 1, 'the router saw no navigation');
		await page.waitForTimeout(500);
		assert.deepEqual(reads.filter((search) => !search.includes('commentProjection')), [`?id=${encodeURIComponent(reference)}`], 'the Thing is read once, beside its comments');
		assert.ok(reads.every((search) => new URLSearchParams(search).get('id') === reference || !new URLSearchParams(search).get('id')?.includes('/')), `never by its new address: ${reads}`);
		assert.deepEqual(calls.errors, []);
		await page.close();
	}
	// 8. Visit and Deploy save what changed, and only that: each case is one press
	// on the real draft, and the updates it may send.
	const title = (page) => page.locator('[data-block-id="title"]');
	const field = async (page, id) => {
		const inspector = page.getByRole('button', { name: 'Inspector', exact: true });
		if (await inspector.getAttribute('aria-expanded') !== 'true') await inspector.click();
		return page.getByTestId(id);
	};
	const type = async (page) => {
		if (await page.getByTestId('builder-close').isVisible()) await page.getByTestId('builder-close').click();
		await title(page).click();
		await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-block-id="title"]')).outlineStyle === 'solid');
		if (await page.getByTestId('builder-close').isVisible()) await page.getByTestId('builder-close').click();
		await title(page).click();
		await page.waitForFunction(() => document.activeElement?.isContentEditable);
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type(' two');
	};
	for (const [name, button, change, sent] of [
		['Deploy, nothing changed', 'Deploy', null, null],
		['Visit, nothing changed', 'Visit', null, null],
		['Deploy, text still being typed', 'Deploy', type, ({ crystal }) => crystal.blocks[0].children[0].text === 'Delivery round two'],
		['Deploy, name', 'Deploy', async (page) => (await field(page, 'builder-page-name')).fill('Evening round'), ({ crystal }) => crystal.name === 'Evening round'],
		['Deploy, audience', 'Deploy', async (page) => (await field(page, 'builder-page-audience-select')).selectOption('public'), ({ acl }) => !acl.includes('tt:user')],
		['Deploy, fill the screen', 'Deploy', async (page) => (await field(page, 'builder-fill-screen')).click(), ({ crystal }) => crystal.viewport === 'app']
	]) {
		const { page, calls } = await open(context, `/builder?page=${ID}&mode=edit`), updates = [];
		try {
			await page.route('**/api/v1/timeline**', (route) => route.fulfill({ json: { ok: true, ownerId: 'fixture-owner', dataPlane: 'home', folderId: 'fixture-history' } }));
			await page.route(origin + '/api/v1/things', (route) => {
				if (route.request().method() !== 'PATCH') return route.fallback();
				const body = route.request().postDataJSON();
				updates.push(body);
				return route.fulfill({ json: { ok: true, thing: { ...thingOf(NAME), acl: body.acl, crystal: body.crystal, updatedAt: '2026-12-25T00:01:00.000Z' } } });
			});
			await title(page).waitFor();
			await page.getByRole('button', { name: 'Inspector', exact: true }).waitFor();
			await change?.(page);
			const wide = page.getByRole('button', { name: new RegExp(`^${button}`) });
			if (await wide.isVisible()) {
				// Without a move of the focus, so the text field still has it.
				if (change === type) assert.equal(await wide.evaluate((node) => { const typing = document.activeElement.isContentEditable; node.click(); return typing; }), true);
				else await wide.click();
			} else {
				await page.getByRole('button', { name: /^Page mode:/ }).click();
				await page.getByRole('menuitem', { name: new RegExp(`^${button}`) }).click();
			}
			await page.waitForURL((url) => url.pathname.startsWith(button === 'Deploy' ? '/t/' : '/p/'), { timeout: 10000 })
				.catch(async () => { throw new Error(`the page does not open, ${updates.length} updates: ${(await page.locator('body').innerText()).slice(-900)}`); });
			await page.getByText('Delivery round').first().waitFor();
			assert.equal(updates.length, sent ? 1 : 0, 'updates sent');
			if (sent) assert.ok(sent(updates[0]), `the update has the change: ${JSON.stringify(updates[0]).slice(0, 600)}`);
			assert.deepEqual(calls.errors, []);
		} catch (error) { failures.push(`${profile}, ${name}: ${error.message}`); }
		await page.evaluate(() => localStorage.clear());
		await page.close();
	}
	// 9. An edit that is not drawn yet when a save starts: that save has the blocks
	// from before it, so the draft stays unsaved and the next save writes the edit.
	for (const source of ['user', 'system']) {
		const { page, calls } = await open(context, `/start?to=/p/${ID}?draft=1`), writes = [];
		calls.source = source;
		try {
			const write = (route) => {
				const body = route.request().postDataJSON();
				writes.push([route.request().method(), body.id, body.expectedUpdatedAt?.slice(14, 16), body.crystal.blocks.map((block) => block.id).join()].join(' '));
				return route.fulfill({ json: { ok: true, thing: { ...thingOf(null, source === 'user' ? ID : MADE), crystal: body.crystal, updatedAt: `2026-12-25T00:0${writes.length}:00.000Z` } } });
			};
			await page.route(origin + '/api/v1/things', write);
			await page.getByRole('link', { name: 'Open it' }).click();
			const drafted = (state) => page.waitForFunction((state) => document.querySelector('#fixture-draft')?.innerText.includes(state), state, { timeout: 5000 }).catch(async () => { throw new Error(`expected "${state}", got "${await page.locator('#fixture-draft').innerText()}"`); });
			await drafted('clean ready: app');
			const saved = (result) => assert.equal(result.ok, true, result.error);
			saved(await page.evaluate(() => window.fixtureEditAndSave()));
			const first = source === 'user' ? `PATCH ${ID} 00 app` : 'POST   app';
			assert.deepEqual(writes, [first], 'the save has the blocks of its render');
			await page.waitForTimeout(300);
			await drafted('dirty ready: mine');
			saved(await page.evaluate(() => window.fixtureSave()));
			assert.deepEqual(writes, [first, `PATCH ${source === 'user' ? ID : MADE} 01 mine`], 'the next save writes the edit once, to the same page');
			await drafted('clean ready');
			assert.deepEqual(calls.errors, []);
		} catch (error) { failures.push(`${profile}, edit not drawn, ${source}: ${error.message}`); }
		await page.close();
	}
	// 10. Typing while the first save of somebody else's page is on its way: the
	// Builder opens the copy with that edit, and the next save updates the copy.
	// The key of a hidden link opens the shared page only, so it does not go along.
	for (const key of ['', '&key=fixture-link']) {
		const { page, calls } = await open(context, `/builder?page=${ID}&mode=edit${key}`), writes = [];
		let copy, release;
		const held = new Promise((done) => { release = done; });
		const shared = { ...thingOf(null), author: { id: 'fixture-other', username: 'eve' }, ownerId: 'fixture-other' };
		try {
			await page.route('**/api/v1/timeline**', (route) => route.fulfill({ json: { ok: true, ownerId: 'fixture-owner', dataPlane: 'home', folderId: 'fixture-history' } }));
			await page.route(origin + '/api/v1/webpages/resolve?**', (route) => {
				const mine = new URL(route.request().url()).searchParams.get('id') === MADE;
				return route.fulfill({ json: { ok: true, source: mine ? 'user' : 'system', components: [], page: mine ? copy : shared } });
			});
			await page.route(origin + '/api/v1/things', async (route) => {
				const body = route.request().postDataJSON(), method = route.request().method();
				writes.push([method, body.id, body.expectedUpdatedAt?.slice(14, 16), body.crystal.blocks[0].children[0].text].join(' '));
				copy = { ...thingOf(null, MADE), crystal: body.crystal, updatedAt: `2026-12-25T00:0${writes.length}:00.000Z` };
				if (method === 'POST') await held;
				return route.fulfill({ json: { ok: true, thing: copy } });
			});
			await page.reload();
			await title(page).waitFor();
			await field(page, 'builder-page-name');
			const posted = page.waitForRequest((request) => request.method() === 'POST' && request.url() === origin + '/api/v1/things');
			await page.getByTestId('builder-save').click();
			await posted;
			await type(page);
			await page.evaluate(() => document.activeElement?.blur());
			await page.getByText('Delivery round two').first().waitFor();
			release();
			await page.waitForURL((url) => url.searchParams.get('page') === MADE);
			await page.waitForTimeout(500);
			assert.equal(await title(page).innerText(), 'Delivery round two', 'the edit is kept');
			assert.equal(new URL(page.url()).searchParams.get('key'), null);
			await field(page, 'builder-page-name');
			await page.getByTestId('builder-save').click();
			await page.waitForTimeout(500);
			assert.deepEqual(writes, ['POST   Delivery round', `PATCH ${MADE} 01 Delivery round two`]);
			assert.deepEqual(calls.errors, []);
			// Back is the shared page again, not the copy.
			await page.goBack();
			await page.waitForFunction(() => document.querySelector('[data-block-id="title"]')?.innerText === 'Delivery round');
		} catch (error) { failures.push(`${profile}, edit during the first save${key}: ${error.message}; writes ${JSON.stringify(writes)}, at ${await address(page)}`); }
		await page.close();
	}
	// 11. Reset and Discard after a first save that left an edit unsaved: Reset
	// forgets the page it deletes, and Discard goes back to the copy, not to the
	// page that was copied, also when the read that follows fails.
	for (const step of ['Reset', 'Discard']) {
		const { page, calls } = await open(context, `/start?to=/p/${ID}?draft=${step === 'Reset' ? 1 : 'global'}`), writes = [];
		let copy = null;
		try {
			await page.route(origin + '/api/v1/webpages/resolve?**', (route) => {
				if (step === 'Discard' && copy) return route.fulfill({ status: 503, json: { ok: false, error: 'Unavailable' } });
				const mine = new URL(route.request().url()).searchParams.get('id') === MADE;
				return route.fulfill({ json: { ok: true, source: mine ? copy && 'user' : 'system', components: [], page: mine ? copy : thingOf(null) } });
			});
			await page.route(origin + '/api/v1/things', (route) => {
				const method = route.request().method(), body = route.request().postDataJSON();
				if (method === 'DELETE') { copy = null; writes.push(`DELETE ${body.id}`); return route.fulfill({ json: { ok: true } }); }
				writes.push(`${method} ${body.id || ''} ${body.crystal.blocks.map((block) => block.id).join()}`);
				copy = { ...thingOf(null, MADE), crystal: body.crystal, updatedAt: `2026-12-25T00:0${writes.length}:00.000Z` };
				return route.fulfill({ json: { ok: true, thing: copy } });
			});
			await page.getByRole('link', { name: 'Open it' }).click();
			const drafted = (state) => page.waitForFunction((state) => document.querySelector('#fixture-draft')?.innerText.includes(state), state, { timeout: 5000 }).catch(async () => { throw new Error(`expected "${state}", got "${await page.locator('#fixture-draft').innerText()}"`); });
			const run = async (name) => { const result = await page.evaluate((name) => window[name](), name); assert.equal(result.ok, true, `${name}: ${result.error}`); };
			await drafted('clean ready: app');
			if (step === 'Discard') { await page.getByRole('button', { name: 'Change blocks' }).click(); await drafted('dirty ready: mine'); await run('fixtureSave'); await drafted('clean'); await page.getByRole('button', { name: 'Change blocks' }).click(); await drafted('dirty'); }
			else await run('fixtureEditAndSave');
			await page.waitForTimeout(300);
			if (step === 'Reset') {
				await page.evaluate((to) => window.fixtureNavigate(to), `/p/${MADE}?draft=1`);
				await drafted(`${MADE} dirty ready: mine`);
				await run('fixtureReset');
				await drafted('clean ready: ');
				await page.getByRole('button', { name: 'Change blocks' }).click();
				await drafted('dirty');
				await run('fixtureSave');
				assert.deepEqual(writes, ['POST  app', `DELETE ${MADE}`, 'POST  mine'], 'the deleted page is not written again');
			} else {
				await page.getByRole('button', { name: 'Discard' }).click();
				await drafted('clean');
				await page.waitForTimeout(300);
				await drafted(': mine');
				assert.deepEqual(writes, ['POST  mine']);
			}
			assert.deepEqual(calls.errors, []);
		} catch (error) { failures.push(`${profile}, ${step} after the first save: ${error.message}; writes ${JSON.stringify(writes)}`); }
		await page.close();
	}
	// 12. The address of a page for its readers has no editor, so a first save
	// never starts there.
	{
		const { page, calls } = await open(context, `/p/${ID}?mode=edit`);
		try {
			await title(page).waitFor();
			await page.waitForTimeout(500);
			assert.deepEqual(calls.errors, []);
			assert.equal(await page.getByRole('button', { name: 'Inspector', exact: true }).count() + await page.getByTestId('builder-save').count(), 0, 'no editor at /p/');
		} catch (error) { failures.push(`${profile}, no editor at /p/: ${error.message}`); }
		await page.close();
	}
	if (failures.length) throw new Error(failures.join('\n\n'));
}

let browser;
try {
	await vite.listen();
	if (screenshots) await mkdir(screenshots, { recursive: true, mode: 0o700 });
	const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
	browser = await loadPlaywright().chromium.launch({ ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	for (const [profile, options] of Object.entries({ desktop: { viewport: { width: 1280, height: 840 } }, mobile: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } })) {
		const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
		try { await exercise(context, profile); } finally { await context.close(); }
	}
	console.log('URL name addresses keep page setup, state, query, hash and history at 1280px and 360px');
} finally {
	await browser?.close();
	await vite.close();
}
