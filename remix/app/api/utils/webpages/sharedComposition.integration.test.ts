import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';
import { resolveTemplate } from '../../../components/ComponentsLibrary/componentTemplate';
import { storedComponentScope } from '../actions/sharedCompositionCore';

// Opt-in real API regression: creates only disposable test Things and removes
// those exact Things in finally. Never point a fixture writer at production.
const base = process.env.TT_SHARED_TEST_URL;
test('shared page audience includes its author components, never a foreign private component', { skip: !base }, async () => {
	assert.ok(['localhost', '127.0.0.1'].includes(new URL(base!).hostname));
	const request = async (path: string, method = 'GET', body?: unknown, cookie = '', extra: Record<string, string> = {}) => {
		for (let attempt = 0; ; attempt += 1) {
			const response = await fetch(new URL(path, base), {
				method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extra },
				...(body === undefined ? {} : { body: JSON.stringify(body) })
			});
			const data = await response.json();
			if (response.status !== 429 || attempt >= 3) return { response, data };
			// Fixture volume must respect the real limiter, including cleanup.
			// Retry only an explicit rejection, never an uncertain mutation result.
			const seconds = Math.min(60, Math.max(1, Number(response.headers.get('Retry-After')) || 60));
			await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
		}
	};
	const sessionCachePath = process.env.TT_SHARED_SESSION_CACHE;
	const savedSessions: Record<string, string> = sessionCachePath ? JSON.parse(await readFile(sessionCachePath, 'utf8').catch(() => '{}')) : {};
	const saveSession = async (role: string, cookie: string) => {
		savedSessions[role] = cookie;
		if (sessionCachePath) await writeFile(sessionCachePath, JSON.stringify(savedSessions), { mode: 0o600 });
		return cookie;
	};
	const session = async (role: string, existingCookie?: string) => {
		if (existingCookie) return existingCookie;
		if (savedSessions[role]) {
			const current = await request('/api/root-data', 'GET', undefined, savedSessions[role]);
			if (current.data.user?.id) return savedSessions[role];
		}
		if (process.env.TT_SHARED_TEMPORARY === '1') {
			const { response, data } = await request('/api/v1/auth/temporary', 'POST');
			assert.ok(response.status === 200 || response.status === 201, `Temporary test session failed (${response.status}): ${data.error || ''}`);
			return saveSession(role, response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; '));
		}
		const username = `sharingtest${randomUUID().replace(/-/g, '').slice(0, 14)}`;
		const { response, data } = await request('/api/v1/auth/register', 'POST', {
			username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!`
		});
		assert.ok(response.status === 200 || response.status === 201, `Test session creation failed (${response.status}, retry-after=${response.headers.get('retry-after')}): ${typeof data.error === 'string' ? data.error : data.statusMessage || 'Request failed'}`);
		return saveSession(role, response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; '));
	};
	const owner = await session('owner', process.env.TT_SHARED_OWNER_COOKIE);
	const stranger = await session('visitor', process.env.TT_SHARED_VISITOR_COOKIE);
	const boundaryWriter = await session('boundaryWriter');
	const created: { id: string; cookie: string }[] = [];
	const mediaSource = (name: string) => `/api/v1/attachments/content?id=sharing-browser-${name}`;
	let groupId: string | null = null;
	const create = async (cookie: string, thingtime: string[], crystal: unknown, acl = ['tt:user']) => {
		const { response, data } = await request('/api/v1/things', 'POST', { thingtime, crystal, acl }, cookie);
		assert.equal(response.status, 200, JSON.stringify(data));
		created.push({ id: data.thing.id, cookie });
		return data.thing;
	};
	try {
		const key = `shared-test-${randomUUID()}`;
		const crystal = { name: 'Shared test card', componentKey: key, version: 1, render: { tag: 'div', children: ['Shared card'] } };
		const component = await create(owner, ['component'], crystal, ['tt:hidden', 'tt:user']);
		const foreign = await create(stranger, ['component'], crystal);
		const page = await create(owner, ['webpage'], { name: 'Shared test root', blocks: [
			{ id: 'nested', type: 'container', children: [{ id: 'card', type: 'component', component: key, args: { picture: mediaSource('arg-page') } }] },
			{ id: 'foreign-branch', type: 'condition', condition: { arg: 'query.view', equals: 'private' }, children: [
				{ id: 'foreign', type: 'component', component: foreign.id }
			] }
		] }, ['tt:hidden', 'tt:user']);
		assert.ok(page.linkKey);
		const url = `/api/v1/webpages/resolve?id=${page.id}`;
		assert.equal((await request(url)).response.status, 200);
		assert.equal((await request(`${url}&key=wrong`)).response.status, 200);
		for (const cookie of ['', stranger, owner]) {
			const { response, data } = await request(`${url}&key=${encodeURIComponent(page.linkKey)}`, 'GET', undefined, cookie);
			assert.equal(response.status, 200);
			assert.equal(data.refs[key], component.id);
			assert.equal(data.refs[foreign.id], null, 'The page owner cannot open this Component either');
			assert.equal(!!data.components.find((c: any) => c.id === component.id)?.linkKey, cookie === owner);
		}
		assert.equal((await request(`/api/v1/things?id=${component.id}`)).response.status, 200);
		const childAction = await create(owner, ['action'], { name: 'Shared read-only child', actionKey: `${key}-child`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'The Star' }] });
		const sharedAction = await create(owner, ['action'], { name: 'Shared draw', actionKey: `${key}-draw`, version: 1,
			capabilities: [{ capability: 'actions.invoke', actions: [childAction.id] }],
			steps: [{ op: 'actions.invoke', action: childAction.id }, { op: 'return', value: '$step.1' }] });
		const unrelatedAction = await create(owner, ['action'], { name: 'Not included', actionKey: `${key}-secret`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'Private' }] });
		const foreignAction = await create(stranger, ['action'], { name: 'Published through foreign component', actionKey: `${key}-foreign-action`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'Foreign authored action' }] });
		const foreignSecret = await create(stranger, ['action'], { name: 'Foreign unrelated private action', actionKey: `${key}-foreign-secret`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'Private' }] });
		const publicForeign = await create(stranger, ['component'], { name: 'Reusable public foreign component', componentKey: `${key}-foreign-public`, version: 1,
			savedArgs: { action: foreignAction.id }, render: { tag: 'div', children: [{ tag: 'button', ttAction: '{action}', children: ['Foreign draw'] }, { tag: 'p', children: ['{last.result}'] }] }
		}, ['tt:all']);
		const foreignPage = await create(owner, ['webpage'], { name: 'Shared foreign composition', blocks: [{ id: 'foreign-public', type: 'component', component: publicForeign.id }] }, ['tt:hidden', 'tt:user']);
		const foreignRun = (action = foreignAction.id, linkKey = foreignPage.linkKey) => request('/api/v1/actions/run', 'POST', { action, sharedRoot: foreignPage.id, key: linkKey });
		assert.equal((await request('/api/v1/actions/run', 'POST', { action: foreignAction.id, sharedRoot: publicForeign.id })).data.result, 'Foreign authored action');
		assert.equal((await foreignRun()).data.result, 'Foreign authored action', 'An embedded public component retains its authored private children');
		assert.equal((await foreignRun(foreignAction.id, 'wrong')).response.status, 200);
		assert.equal((await foreignRun(foreignSecret.id)).response.status, 404);
		assert.equal((await request(`/api/v1/things?id=${foreignAction.id}`)).response.status, 404);
		assert.equal((await request(`/api/v1/things?id=${foreignAction.id}&sharedRoot=${foreignPage.id}&key=${encodeURIComponent(foreignPage.linkKey)}`)).response.status, 200);
		const foreignCopy = await request('/api/v1/things/fork', 'POST', { id: foreignPage.id, key: foreignPage.linkKey }, owner);
		assert.equal(foreignCopy.response.status, 200, foreignCopy.data.error);
		for (const id of foreignCopy.data.ids) created.push({ id, cookie: owner });
		assert.equal(foreignCopy.data.copied, 3);
		const copiedForeignPage = (await request(`/api/v1/things?id=${foreignCopy.data.id}`, 'GET', undefined, owner)).data.thing;
		const copiedForeignComponent = (await request(`/api/v1/things?id=${copiedForeignPage.crystal.blocks[0].component}`, 'GET', undefined, owner)).data.thing;
		const copiedForeignRender: any = resolveTemplate(copiedForeignComponent.crystal.render, storedComponentScope(copiedForeignComponent.crystal));
		const copiedForeignAction = copiedForeignRender.children[0].props['data-tt-action'];
		assert.notEqual(copiedForeignAction, foreignAction.id);
		const runCopied = async () => (await request('/api/v1/actions/run', 'POST', { action: copiedForeignAction, source: 'component' }, owner)).data;
		assert.equal((await runCopied()).reason, 'review_needed', 'A copy from an own page waits, as its original does');
		const waiting = [{ id: copiedForeignAction, hash: (await request(`/api/v1/things/review?ids=${copiedForeignAction}`, 'GET', undefined, owner)).data.documents[0].hash }];
		assert.equal((await request('/api/v1/things/review', 'POST', { documents: waiting }, owner, { Origin: new URL(base!).origin, [OWNER_EDIT_HEADER]: await usedPartsHash(waiting) })).response.status, 200);
		assert.equal((await runCopied()).result, 'Foreign authored action');
		for (const guessed of [foreignSecret.id, unrelatedAction.id]) {
			assert.equal((await request('/api/v1/things', 'PATCH', { id: foreignPage.id, crystal: { blocks: [{ id: 'foreign-public', type: 'component', component: publicForeign.id, args: { action: guessed } }] } }, owner)).response.status, 200);
			assert.equal((await foreignRun(guessed)).response.status, 404, 'A page override cannot borrow either author private authority through a foreign template');
			assert.equal((await foreignRun()).data.result, 'Foreign authored action', 'The component-authored default remains available');
		}
		assert.equal((await request('/api/v1/things', 'PATCH', { id: foreignPage.id, crystal: { blocks: [{ id: 'foreign-public', type: 'component', component: publicForeign.id }] } }, owner)).response.status, 200);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: publicForeign.id, acl: ['tt:user'] }, stranger)).response.status, 200);
		assert.equal((await foreignRun()).response.status, 404, 'Revoking the foreign public boundary revokes its descendants');
		assert.equal((await request('/api/v1/actions/run', 'POST', { action: copiedForeignAction, source: 'component' }, owner)).data.result, 'Foreign authored action', 'Independent copy survives source revocation');
		assert.equal((await request('/api/v1/things', 'PATCH', { id: publicForeign.id, acl: ['tt:all'] }, stranger)).response.status, 200);
		const moonAction = await create(owner, ['action'], { name: 'Saved argument Moon', actionKey: `${key}-moon`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'The Moon' }] });
		const sunAction = await create(owner, ['action'], { name: 'Saved argument Sun', actionKey: `${key}-sun`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'The Sun' }] });
		const argumentComponent = await create(owner, ['component'], { name: 'Saved argument button', componentKey: `${key}-args`, version: 1,
			savedArgs: { action: childAction.id, label: 'Default draw' },
			render: { tag: 'div', children: [{ tag: 'button', ttAction: '{action}', children: ['{label}'] }, { tag: 'p', children: ['{last.result}'] }] }
		});
		const argumentPage = await create(owner, ['webpage'], { name: 'Two saved action instances', blocks: [
			{ id: 'moon', type: 'component', component: argumentComponent.id, args: { action: moonAction.id, label: 'Draw Moon' } },
			{ id: 'sun', type: 'component', component: argumentComponent.id, args: { action: sunAction.id, label: 'Draw Sun' } },
			{ id: 'bound', type: 'component', component: argumentComponent.id, argBindings: { action: unrelatedAction.id, label: '{item.label}' } }
		] }, ['tt:hidden', 'tt:user']);
		const argumentRun = (action: string, linkKey = argumentPage.linkKey) => request('/api/v1/actions/run', 'POST', { action, sharedRoot: argumentPage.id, key: linkKey });
		for (const [action, expected] of [[childAction.id, 'The Star'], [moonAction.id, 'The Moon'], [sunAction.id, 'The Sun']]) {
			assert.equal((await argumentRun(action)).data.result, expected, 'Every persisted instance and the saved component default participates');
			assert.equal((await argumentRun(action, 'wrong')).response.status, 200);
		}
		assert.equal((await argumentRun(unrelatedAction.id)).response.status, 404);
		const argumentCopy = await request('/api/v1/things/fork', 'POST', { id: argumentPage.id, key: argumentPage.linkKey }, stranger);
		assert.equal(argumentCopy.response.status, 200, argumentCopy.data.error);
		for (const id of argumentCopy.data.ids) created.push({ id, cookie: stranger });
		const copiedArgumentPage = (await request(`/api/v1/things?id=${argumentCopy.data.id}`, 'GET', undefined, stranger)).data.thing;
		const copiedArgumentComponent = (await request(`/api/v1/things?id=${copiedArgumentPage.crystal.blocks[0].component}`, 'GET', undefined, stranger)).data.thing;
		assert.equal(copiedArgumentPage.crystal.blocks[1].component, copiedArgumentComponent.id);
		assert.deepEqual(copiedArgumentComponent.crystal.savedArgs, argumentComponent.crystal.savedArgs);
		for (const [index, expected] of ['The Moon', 'The Sun'].entries()) {
			const rendered: any = resolveTemplate(copiedArgumentComponent.crystal.render, storedComponentScope(copiedArgumentComponent.crystal, copiedArgumentPage.crystal.blocks[index].args));
			const copiedAction = rendered.children[0].props['data-tt-action'];
			assert.ok(argumentCopy.data.ids.includes(copiedAction));
			assert.equal((await request('/api/v1/actions/run', 'POST', { action: copiedAction, source: 'component' }, stranger)).data.result, expected);
		}
		const sourceData = await create(owner, ['data'], { schema: 'sharing-regression', value: 'unchanged' });
		const schemaTemplate = { tag: 'div', children: [
			{ tag: 'p', children: ['Shared value: {value}'] },
			{ tag: 'button', ttAction: childAction.id, children: ['Schema draw'] },
			{ tag: 'p', children: ['{last.result}'] }
		] };
		const dataSchema = await create(owner, ['schema'], { name: `${key}-schema`, title: 'Shared schema', fields: [{ name: 'value', type: 'string', required: true, description: 'Fixture value' }], render: schemaTemplate });
		const standalone = await create(owner, ['data'], { schemaId: dataSchema.id, value: 'Copy my content' }, ['tt:hidden', 'tt:user']);
		const sharedSchemaUrl = `/api/v1/things?id=${dataSchema.id}&sharedRoot=${standalone.id}`;
		assert.equal((await request(`/api/v1/things?id=${dataSchema.id}`)).response.status, 404);
		assert.equal((await request(`${sharedSchemaUrl}&key=wrong`)).response.status, 200);
		const sharedSchema = await request(`${sharedSchemaUrl}&key=${encodeURIComponent(standalone.linkKey)}`);
		assert.equal(sharedSchema.response.status, 200, sharedSchema.data.error);
		assert.equal(sharedSchema.data.thing.id, dataSchema.id);
		assert.deepEqual(sharedSchema.data.thing.crystal.render, schemaTemplate);
		assert.equal(sharedSchema.response.headers.get('Cache-Control'), 'private, no-store');
		assert.equal(sharedSchema.data.thing.linkKey, undefined);
		assert.equal((await request(`/api/v1/things?id=${sourceData.id}&sharedRoot=${standalone.id}&key=${encodeURIComponent(standalone.linkKey)}`)).response.status, 404);
		const schemaRun = (action = childAction.id, key = standalone.linkKey, cookie = '') => request('/api/v1/actions/run', 'POST', { action, sharedRoot: standalone.id, key }, cookie);
		assert.equal((await schemaRun()).data.result, 'The Star');
		assert.equal((await schemaRun(childAction.id, 'wrong')).response.status, 200);
		assert.equal((await schemaRun(unrelatedAction.id)).response.status, 404);
		const publicSchemaData = await create(owner, ['data'], { schemaId: dataSchema.id, value: 'Public search result' }, ['tt:all']);
		for (const [index, { scope, schema }] of [
			{ scope: 'public', schema: dataSchema.id }, { scope: 'public', schema: dataSchema.crystal.name }, { scope: 'own', schema: dataSchema.id }
		].entries()) {
			const searchAction = await create(owner, ['action'], { name: `Shared schema search ${scope}`, actionKey: `${key}-search-${index}`, version: 1,
				capabilities: [{ capability: 'things.read', schemas: [schema] }],
				steps: [{ op: 'things.search', schema, scope }, { op: 'return', value: '$step.1' }] }, ['tt:hidden', 'tt:user']);
			for (const cookie of ['', stranger, owner]) {
				const search = await request('/api/v1/actions/run', 'POST', { action: searchAction.id, sharedRoot: searchAction.id, key: searchAction.linkKey }, cookie);
				assert.equal(search.data.status, 'ok', search.data.error);
				assert.deepEqual(search.data.result.map((row: any) => row.id), scope === 'public' ? [publicSchemaData.id] : [], 'Shared schema resolution must not borrow either account inventory');
			}
			assert.equal((await request('/api/v1/actions/run', 'POST', { action: searchAction.id, sharedRoot: searchAction.id, key: 'wrong' })).response.status, 200);
		}
		const extended = { notes: ['Keep this content'], nested: { value: 7 } };
		assert.equal((await request('/api/v1/things', 'PATCH', { id: standalone.id, extended }, owner)).response.status, 200);
		const dataCopy = await request('/api/v1/things/fork', 'POST', { id: standalone.id }, stranger);
		assert.equal(dataCopy.response.status, 200, dataCopy.data.error);
		for (const id of dataCopy.data.ids) created.push({ id, cookie: stranger });
		assert.equal(dataCopy.data.copied, 3, 'The included private schema and its action inherit the shared data root audience');
		const copiedData = (await request(`/api/v1/things?id=${dataCopy.data.id}`, 'GET', undefined, stranger)).data.thing;
		assert.deepEqual(copiedData.extended, extended);
		assert.deepEqual(copiedData.acl, ['tt:user']);
		assert.notEqual(copiedData.crystal.schemaId, dataSchema.id);
		assert.equal(copiedData.linkKey, undefined);
		const copiedSchema = (await request(`/api/v1/things?id=${copiedData.crystal.schemaId}`, 'GET', undefined, stranger)).data.thing;
		assert.equal(copiedData.crystal.schema, copiedSchema.crystal.name);
		const copiedSchemaAction = copiedSchema.crystal.render.children[1].ttAction;
		assert.notEqual(copiedSchemaAction, childAction.id);
		assert.ok(dataCopy.data.ids.includes(copiedSchemaAction));
		const copiedSchemaRun = await request('/api/v1/actions/run', 'POST', { action: copiedSchemaAction, source: 'component' }, stranger);
		assert.equal(copiedSchemaRun.data.result, 'The Star', copiedSchemaRun.data.error);
		assert.equal((await request(`/api/v1/things?id=${dataCopy.data.id}`)).response.status, 404);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: dataCopy.data.id, crystal: { value: 'My changed copy' } }, stranger)).response.status, 200);
		assert.equal((await request(`/api/v1/things?id=${standalone.id}`, 'GET', undefined, owner)).data.thing.crystal.value, 'Copy my content');
		const readData = await create(owner, ['action'], { name: 'Read included data', actionKey: `${key}-read`, version: 1, capabilities: [{ capability: 'things.read' }], steps: [{ op: 'things.get', id: sourceData.id }, { op: 'return', value: '$step.1.crystal.value' }] }, ['tt:hidden', 'tt:user']);
		const deleteData = await create(owner, ['action'], { name: 'Must not mutate shared data', actionKey: `${key}-delete`, version: 1, capabilities: [{ capability: 'things.delete' }], steps: [{ op: 'things.delete', id: sourceData.id }] }, ['tt:hidden', 'tt:user']);
		const sharedRead = await request('/api/v1/actions/run', 'POST', { action: readData.id, sharedRoot: readData.id, key: readData.linkKey });
		assert.equal(sharedRead.data.result, 'unchanged', sharedRead.data.error);
		for (const cookie of ['', stranger, owner]) {
			const denied = await request('/api/v1/actions/run', 'POST', { action: deleteData.id, sharedRoot: deleteData.id, key: deleteData.linkKey }, cookie);
			assert.equal(denied.data.status, 'error');
			assert.match(denied.data.error, /Fork the app/);
		}
		assert.equal((await request(`/api/v1/things?id=${sourceData.id}`, 'GET', undefined, owner)).data.thing.crystal.value, 'unchanged');
		assert.equal((await request('/api/v1/things', 'PATCH', { id: component.id, crystal: {
			args: [{ name: 'picture', type: 'string', default: mediaSource('arg-default') }, { name: 'background', type: 'string', default: mediaSource('arg-background') }],
			savedArgs: { picture: mediaSource('arg-saved') },
			render: { tag: 'div', children: [
			{ tag: 'button', ttAction: sharedAction.id, children: ['Draw'] }, { tag: 'p', children: ['{last.result}'] },
			{ tag: 'img', props: { src: '{picture}', alt: 'Stored argument media' } },
			{ tag: 'img', props: { src: { ttIf: { arg: 'last.result', then: '{picture}', else: mediaSource('conditional-start') } }, alt: 'Conditional argument media' } },
			...(process.env.TT_SHARED_PLAYWRIGHT_PATH ? [
				{ tag: 'img', props: { src: '/api/v1/attachments/content?id=sharing-browser-transport', alt: 'Shared media transport' } },
				{ tag: 'div', props: { style: { backgroundImage: 'url("{background}")', height: 20 } }, children: ['Argument background'] },
				{ tag: 'div', props: { style: { backgroundImage: `u\\72 l(${mediaSource('html-css')})`, height: 20 } }, children: ['HTML background'] },
				{ tag: 'img', props: { src: 'https://example.invalid/sharing-browser-transport.png', alt: 'External media transport' } }
			] : [])
		] } } }, owner)).response.status, 200);
		const run = (action: string, linkKey = page.linkKey, cookie = '') => request('/api/v1/actions/run', 'POST', { action, sharedRoot: page.id, key: linkKey }, cookie);
		assert.ok([403, 404].includes((await request('/api/v1/things', 'PATCH', { id: page.id, crystal: { name: 'Not allowed' } }, stranger)).response.status));
		assert.equal((await run(sharedAction.id, 'wrong')).response.status, 200);
		assert.equal((await run(unrelatedAction.id)).response.status, 404);
		for (const cookie of ['', stranger, owner]) {
			const response = await run(sharedAction.id, page.linkKey, cookie);
			assert.equal(response.response.status, 200, response.data.error);
			assert.equal(response.data.status, 'ok', response.data.error);
			assert.equal(response.data.result, 'The Star');
			assert.match(response.data.runId, /^shared-run-/);
		}
		if (process.env.TT_SHARED_PLAYWRIGHT_PATH) {
			const chakraMedia = await create(owner, ['component'], { name: 'Shared CSS card', componentKey: `${key}-css`, version: 1, render: {
				type: 'chakra', chakra: 'Box', props: { 'data-testid': 'shared-chakra-css', backgroundImage: { base: `url(${mediaSource('chakra-css')})` }, _hover: { backgroundImage: `\\75 \\72 \\6c ("${mediaSource('hover-css')}")` }, minHeight: 20 }, children: ['Chakra background']
			} });
			const cssPage = await request('/api/v1/things', 'PATCH', { id: page.id, crystal: {
				previewBg: `url(${mediaSource('page-css')})`,
				blocks: [...page.crystal.blocks,
					{ id: 'css-block', type: 'text', text: 'Block background', css: { 'background-image': `url(${mediaSource('block-css')})` } },
					{ id: 'raw-html-media', type: 'html', html: `<div style='background-image: url("${mediaSource('raw-html-css')}"); min-height: 20px'><img src='${mediaSource('raw-html-image')}' alt='Raw HTML media'></div>` },
					{ id: 'rich-html-media', type: 'text', html: `<p><img src='${mediaSource('rich-html-image')}' alt='Rich HTML media'></p>` },
					{ id: 'css-chakra', type: 'component', component: chakraMedia.id },
					{ id: 'media-link', type: 'text', text: 'Shared media download', href: mediaSource('download') }
				]
			} }, owner);
			assert.equal(cssPage.response.status, 200, cssPage.data.error);
			const { chromium } = await import(process.env.TT_SHARED_PLAYWRIGHT_PATH);
			const browser = await chromium.launch({ headless: true, executablePath: process.env.TT_SHARED_CHROME_PATH });
			console.info('Shared fixture browser:', browser.version());
			// Optionally exercise the actual production client build against the
			// same real local API, without Vite's unbundled module/HMR traffic.
			// Only client bytes are fulfilled; API requests and origin stay real.
			const serveBuiltClient = async (context: any) => {
				if (process.env.TT_SHARED_BUILT_CLIENT !== '1') return;
				const directory = fileURLToPath(new URL('../../../../dist/', import.meta.url));
				const { prodCsp } = await import('../../../../scripts/csp.mjs');
				const index = await readFile(resolve(directory, 'index.html'));
				const mime: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
				await context.route(`${new URL(base!).origin}/**`, async (route: any) => {
					const request = route.request();
					const path = new URL(request.url()).pathname;
					if (path.startsWith('/api/') || path.startsWith('/.well-known/')) return route.continue();
					if (request.resourceType() === 'document' || !extname(path)) return route.fulfill({ contentType: 'text/html', headers: { 'Content-Security-Policy': prodCsp }, body: index });
					const file = resolve(directory, `.${decodeURIComponent(path)}`);
					if (!file.startsWith(directory.endsWith(sep) ? directory : `${directory}${sep}`) || !mime[extname(file)]) return route.fulfill({ status: 404, body: '' });
					try { return await route.fulfill({ contentType: mime[extname(file)], body: await readFile(file) }); }
					catch { return route.fulfill({ status: 404, body: '' }); }
				});
			};
			const watchFailures = (tab: any) => {
				const startedAt = Date.now();
				const events: unknown[] = [];
				const pending = new Map<any, { path: string; type: string; startedAt: number }>();
				const record = (event: Record<string, unknown>) => { if (events.length < 40) events.push({ ms: Date.now() - startedAt, ...event }); };
				tab.on('request', (request: any) => pending.set(request, { path: new URL(request.url()).pathname, type: request.resourceType(), startedAt: Date.now() }));
				tab.on('requestfinished', (request: any) => pending.delete(request));
				tab.on('pageerror', (error: Error) => record({ error: error.message.replace(/\?[^\s]*/g, '?[redacted]').slice(0, 400) }));
				tab.on('requestfailed', (request: any) => { pending.delete(request); record({ path: new URL(request.url()).pathname, failure: request.failure()?.errorText }); });
				tab.on('response', (response: any) => {
					const path = new URL(response.url()).pathname;
					if (response.status() >= 400 || ['/api/root-data', '/api/v1/webpages/resolve'].includes(path)) record({ path, status: response.status() });
				});
				return { events, pending: () => [...pending.values()].slice(0, 15).map(({ path, type, startedAt: start }) => ({ path, type, ms: Date.now() - start })) };
			};
			const renderTiming = (tab: any) => tab.evaluate(() => {
				const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
				return {
					readyState: document.readyState,
					domContentLoadedMs: Math.round(navigation?.domContentLoadedEventEnd || 0),
					loadMs: Math.round(navigation?.loadEventEnd || 0),
					slowResources: (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).sort((a, b) => b.duration - a.duration).slice(0, 8).map((entry) => ({ path: new URL(entry.name).pathname, type: entry.initiatorType, startMs: Math.round(entry.startTime), durationMs: Math.round(entry.duration) }))
				};
			});
			try {
				for (const width of [1440, 390]) {
					const context = await browser.newContext({ viewport: { width, height: 900 } });
					await serveBuiltClient(context);
					const tab = await context.newPage();
					const { events: browserEvents, pending } = watchFailures(tab);
					// Only the bytes transport is stubbed here; root/component resolution
					// uses the real API. Attachment ACLs have separate service/route tests.
					const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1kAAAAASUVORK5CYII=', 'base64');
					let mediaReads = 0;
					const cssReads = new Set<string>();
					await tab.route('**/api/v1/attachments/content?*', async (route: any) => {
						const url = new URL(route.request().url());
						const id = url.searchParams.get('id') || '';
						if (!id.startsWith('sharing-browser-')) return route.continue();
						assert.equal(url.searchParams.get('key'), page.linkKey);
						assert.equal(url.searchParams.get('sharedRoot'), page.id);
						mediaReads++;
						cssReads.add(id);
						await route.fulfill({ contentType: 'image/png', body: pixel });
					});
					await tab.route('https://example.invalid/sharing-browser-transport.png*', async (route: any) => {
						assert.equal(new URL(route.request().url()).searchParams.has('key'), false);
						await route.fulfill({ contentType: 'image/png', body: pixel });
					});
					const navigationStartedAt = Date.now();
					let refuseFirstResolve = true;
					await tab.route('**/api/v1/webpages/resolve?*', async (route: any) => {
						if (refuseFirstResolve && new URL(route.request().url()).searchParams.get('id') === page.id) {
							refuseFirstResolve = false;
							return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false }) });
						}
						return route.continue();
					});
					await tab.goto(new URL(`/p/${page.id}?key=${encodeURIComponent(page.linkKey)}`, base).href);
					await tab.getByRole('button', { name: 'Retry loading page', exact: true }).waitFor({ timeout: 60000 });
					assert.equal(await tab.getByText('This page isn’t here', { exact: true }).count(), 0);
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-${width}-retry.png` });
					await tab.getByRole('button', { name: 'Retry loading page', exact: true }).click();
					try {
						await tab.getByRole('button', { name: 'Draw', exact: true }).waitFor({ timeout: 60000 });
					} catch (error) {
						if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-page-render-failure.png` });
						console.error('Shared fixture render diagnostic:', JSON.stringify({ width, path: new URL(tab.url()).pathname, browserEvents, pending: pending(), timing: await renderTiming(tab), text: (await tab.locator('body').innerText()).slice(0, 1600) }));
						throw error;
					}
					console.info('Shared fixture first render:', JSON.stringify({ width, builtClient: process.env.TT_SHARED_BUILT_CLIENT === '1', elapsedMs: Date.now() - navigationStartedAt, browserEvents, timing: await renderTiming(tab) }));
					assert.equal(await tab.getByTestId('p-edit-in-builder').count(), 0);
					const copyBounds = await tab.getByTestId('fork-shared-thing').boundingBox();
					assert.ok(copyBounds && copyBounds.x >= 0 && copyBounds.x + copyBounds.width <= width, 'The copy control must fit inside the mobile/desktop viewport');
					await tab.waitForFunction(() => (document.querySelector('img[alt="Conditional argument media"]') as HTMLImageElement)?.naturalWidth);
					assert.match(await tab.getByAltText('Conditional argument media').getAttribute('src'), /id=sharing-browser-conditional-start/);
					await tab.getByRole('button', { name: 'Draw', exact: true }).click();
					await tab.getByText('The Star', { exact: true }).waitFor({ timeout: 15000 });
					assert.match(await tab.getByAltText('Conditional argument media').getAttribute('src'), /id=sharing-browser-arg-page/);
					await tab.waitForFunction(() => {
						const img = document.querySelector('img[alt="Shared media transport"]') as HTMLImageElement | null;
						return !!img?.naturalWidth;
					});
					assert.ok(mediaReads > 0);
					await tab.getByTestId('shared-chakra-css').hover();
					for (const name of ['arg-page', 'arg-background', 'html-css', 'chakra-css', 'page-css', 'block-css', 'hover-css', 'raw-html-css', 'raw-html-image', 'rich-html-image']) {
						if (!cssReads.has(`sharing-browser-${name}`)) await tab.waitForResponse((response: any) => new URL(response.url()).searchParams.get('id') === `sharing-browser-${name}`, { timeout: 15000 });
						assert.ok(cssReads.has(`sharing-browser-${name}`), name);
					}
					const download = new URL(await tab.getByRole('link', { name: 'Shared media download' }).getAttribute('href'), base);
					assert.equal(download.searchParams.get('key'), page.linkKey);
					assert.equal(download.searchParams.get('sharedRoot'), page.id);
					assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-${width}-top.png` });
					await tab.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-${width}-bottom.png` });
					await tab.getByTestId('fork-shared-thing').click();
					await tab.waitForURL('**/login');
					await tab.goto(new URL(`/p/${argumentPage.id}?key=${encodeURIComponent(argumentPage.linkKey)}`, base).href);
					for (const label of ['Moon', 'Sun']) {
						await tab.getByRole('button', { name: `Draw ${label}`, exact: true }).click();
						await tab.getByText(`The ${label}`, { exact: true }).first().waitFor();
					}
					assert.equal(await tab.getByTestId('p-edit-in-builder').count(), 0);
					assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
					await tab.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-arguments-${width}.png` });
					await tab.goto(new URL(`/p/${foreignPage.id}?key=${encodeURIComponent(foreignPage.linkKey)}`, base).href);
					await tab.getByRole('button', { name: 'Foreign draw', exact: true }).click();
					await tab.getByText('Foreign authored action', { exact: true }).waitFor();
					assert.equal(await tab.getByTestId('p-edit-in-builder').count(), 0);
					assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
					await tab.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-foreign-${width}.png` });
					await tab.goto(new URL(`/thing/${standalone.id}?key=${encodeURIComponent(standalone.linkKey)}`, base).href);
					try {
						await tab.getByTestId('fork-shared-thing').waitFor();
						await tab.getByText('Shared value: Copy my content', { exact: true }).waitFor({ timeout: 30000 });
					} catch (error) {
						if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-data-render-failure.png` });
						console.error('Shared Data fixture render diagnostic:', JSON.stringify({ width, path: new URL(tab.url()).pathname, browserEvents, pending: pending(), timing: await renderTiming(tab), text: (await tab.locator('body').innerText()).slice(0, 1600) }));
						throw error;
					}
					const dataCopyBounds = await tab.getByTestId('fork-shared-thing').boundingBox();
					await tab.getByRole('button', { name: 'Schema draw', exact: true }).click();
					await tab.getByText('The Star', { exact: true }).waitFor();
					await tab.getByRole('button', { name: 'Close', exact: true }).click();
					await tab.getByTestId('thing-data-template').scrollIntoViewIfNeeded();
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-data-${width}-control.png` });
					assert.ok(dataCopyBounds && dataCopyBounds.x >= 0 && dataCopyBounds.x + dataCopyBounds.width <= width);
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-data-${width}-top.png` });
					await tab.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
					assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-data-${width}.png` });
					await tab.getByTestId('fork-shared-thing').click();
					await tab.waitForURL('**/login');
					await context.close();
				}
				// Transport fixtures above intentionally reference nonexistent files.
				// A real fork must now reject those, not pretend it copied their bytes.
				const copyComponent = await create(owner, ['component'], { ...crystal, componentKey: `${key}-browser-copy`, render: { tag: 'div', children: [
					{ tag: 'button', ttAction: sharedAction.id, children: ['Draw'] }, { tag: 'p', children: ['{last.result}'] }
				] } });
				const forkPage = await create(owner, ['webpage'], { name: 'Copy this app', blocks: [{ id: 'card', type: 'component', component: copyComponent.id }] }, ['tt:hidden', 'tt:user']);
				const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
				await serveBuiltClient(context);
				await context.addCookies(stranger.split('; ').map((entry) => {
					const index = entry.indexOf('=');
					return { name: entry.slice(0, index), value: entry.slice(index + 1), url: base! };
				}));
				const tab = await context.newPage();
				const { events: browserEvents } = watchFailures(tab);
				// These are transport fixtures, not real stored attachments. Keep the
				// authenticated copy check independent of DNS/failed image downloads.
				await tab.route('**/api/v1/attachments/content?*', (route: any) => new URL(route.request().url()).searchParams.get('id')?.startsWith('sharing-browser-') ? route.fulfill({ status: 204 }) : route.continue());
				await tab.route('https://example.invalid/sharing-browser-transport.png*', (route: any) => route.fulfill({ status: 204 }));
				let observedCopy: any;
				let copyRequestSeen = false;
				tab.on('request', (request: any) => { if (new URL(request.url()).pathname === '/api/v1/things/fork') copyRequestSeen = true; });
				const copyResponses: Promise<void>[] = [];
				tab.on('response', (response: any) => {
					if (new URL(response.url()).pathname !== '/api/v1/things/fork' || response.request().method() !== 'POST') return;
					copyResponses.push(response.json().then((result: any) => {
						observedCopy = result;
						if (result.ok) for (const id of result.ids) created.push({ id, cookie: stranger });
					}));
				});
				let copyResult: any;
				try {
					await tab.goto(new URL(`/p/${forkPage.id}?key=${encodeURIComponent(forkPage.linkKey)}`, base).href);
					await tab.getByTestId('fork-shared-thing').waitFor({ timeout: 60000 });
					const [copiedResponse] = await Promise.all([
						tab.waitForResponse((response: any) => new URL(response.url()).pathname === '/api/v1/things/fork' && response.request().method() === 'POST', { timeout: 60000 }),
						tab.getByTestId('fork-shared-thing').click()
					]);
					copyResult = await copiedResponse.json();
				} catch (error) {
					if (process.env.TT_SHARED_SCREENSHOT_DIR) await tab.screenshot({ path: `${process.env.TT_SHARED_SCREENSHOT_DIR}/shared-copy-failure.png` });
					await Promise.all(copyResponses);
					console.error('Copy UI diagnostic:', { path: new URL(tab.url()).pathname, browserEvents, requestObserved: copyRequestSeen, responseObserved: !!observedCopy, text: (await tab.locator('body').innerText()).slice(0, 1600), alerts: await tab.getByRole('alert').allTextContents() });
					throw error;
				}
				assert.equal(copyResult.ok, true, copyResult.error);
				await Promise.all(copyResponses);
				await tab.waitForURL(`**/builder?page=${copyResult.id}`);
				await tab.goto(new URL(`/thing/${dataCopy.data.id}`, base).href);
				const [ownedControl] = await Promise.all([
					tab.waitForResponse((response: any) => new URL(response.url()).pathname === '/api/v1/actions/run'),
					tab.getByRole('button', { name: 'Schema draw', exact: true }).click()
				]);
				assert.equal(ownedControl.request().postDataJSON().sharedRoot, undefined, 'Owned data with an owned schema retains ordinary owner execution');
				assert.equal((await ownedControl.json()).result, 'The Star');
				const foreignSchema = await create(owner, ['schema'], { name: `foreign-schema-${randomUUID()}`, title: 'Foreign schema', fields: [{ name: 'value', type: 'string' }], render: schemaTemplate }, ['tt:all']);
				const ownedForeignData = await create(stranger, ['data'], { schemaId: foreignSchema.id, value: 'Foreign template' });
				await tab.goto(new URL(`/thing/${ownedForeignData.id}`, base).href);
				const [foreignControl] = await Promise.all([
					tab.waitForResponse((response: any) => new URL(response.url()).pathname === '/api/v1/actions/run'),
					tab.getByRole('button', { name: 'Schema draw', exact: true }).click()
				]);
				assert.equal(foreignControl.request().postDataJSON().sharedRoot, ownedForeignData.id, 'A foreign schema never borrows the data owner account authority');
				assert.equal(foreignControl.status(), 200, 'A public foreign schema includes its authored same-author private action');
				assert.equal((await foreignControl.json()).result, 'The Star');
				await context.close();
			} finally { await browser.close(); }
		}
		const changed = await request('/api/v1/things', 'PATCH', { id: page.id, acl: ['tt:user'] }, owner);
		assert.equal(changed.response.status, 200, JSON.stringify(changed.data));
		assert.equal((await request(`${url}&key=${encodeURIComponent(page.linkKey)}`)).response.status, 404);
		assert.equal((await run(sharedAction.id)).response.status, 404, 'Revoked roots must also stop action runs');
		assert.equal((await request('/api/v1/things', 'PATCH', { id: page.id, acl: ['tt:all'] }, owner)).response.status, 200);
		const publicRead = await request(url);
		assert.equal(publicRead.data.refs[key], component.id);
		assert.equal(publicRead.data.components[0].linkKey, undefined);
		// Copy the component root (the page deliberately also has a foreign
		// private component, which must not be silently copied or exposed).
		assert.equal((await request('/api/v1/things/fork', 'POST', { id: component.id, key: component.linkKey })).response.status, 401);
		const missingFiles = await request('/api/v1/things/fork', 'POST', { id: component.id, key: component.linkKey }, stranger);
		assert.equal(missingFiles.response.status, 422, 'Nonexistent transport-only attachments cannot produce a successful independent copy');
		assert.equal(missingFiles.data.ok, false);
		const copyComponent = await create(owner, ['component'], { ...crystal, componentKey: `${key}-api-copy`, render: { tag: 'div', children: [
			{ tag: 'button', ttAction: sharedAction.id, children: ['Draw'] }, { tag: 'p', children: ['{last.result}'] }
		] } }, ['tt:hidden', 'tt:user']);
		const copied = await request('/api/v1/things/fork', 'POST', { id: copyComponent.id, key: copyComponent.linkKey }, stranger);
		assert.equal(copied.response.status, 200, copied.data.error);
		for (const id of copied.data.ids) created.push({ id, cookie: stranger });
		assert.equal(copied.data.copied, 3);
		assert.equal(copied.data.filesCopied, 0);
		assert.notEqual(copied.data.id, component.id);
		const copy = await request(`/api/v1/things?id=${copied.data.id}`, 'GET', undefined, stranger);
		assert.deepEqual(copy.data.thing.acl, ['tt:user']);
		assert.equal(!!copy.data.thing.linkKey, false);
		const copiedActionId = copy.data.thing.crystal.render.children[0].ttAction;
		assert.notEqual(copiedActionId, sharedAction.id);
		const ownRun = await request('/api/v1/actions/run', 'POST', { action: copiedActionId, source: 'component' }, stranger);
		assert.equal(ownRun.data.status, 'ok', ownRun.data.error);
		assert.equal(ownRun.data.result, 'The Star');
		assert.equal((await request('/api/v1/things', 'PATCH', { id: copied.data.id, crystal: { name: 'My independent card' } }, stranger)).response.status, 200);
		assert.equal((await request(`/api/v1/things?id=${component.id}`, 'GET', undefined, owner)).data.thing.crystal.name, crystal.name);
		const member = await request('/api/root-data', 'GET', undefined, stranger);
		const writerMember = await request('/api/root-data', 'GET', undefined, boundaryWriter);
		const group = await request('/api/v1/groups', 'POST', { name: 'Shared composition regression', memberIds: [member.data.user.id, writerMember.data.user.id] }, owner);
		assert.equal(group.response.status, 201, group.data.error);
		groupId = group.data.group.id;
		const writableForeignPage = await create(owner, ['webpage'], { name: 'Writer adds reusable public component', blocks: [] }, ['tt:custom', `tt:group/${groupId}/write`]);
		const foreignImageTemplate = await create(stranger, ['component'], { name: 'Foreign image argument template', componentKey: `${key}-foreign-image`, version: 1,
			render: { tag: 'img', props: { src: '{picture}' } }
		}, ['tt:all']);
		for (const endpoint of ['/api/v1/things', '/api/v1/things/update']) {
			assert.equal((await request('/api/v1/things', 'PATCH', { id: writableForeignPage.id, crystal: { blocks: [] } }, owner)).response.status, 200);
			const add = await request(endpoint, endpoint.endsWith('/update') ? 'POST' : 'PATCH', { id: writableForeignPage.id, crystal: { blocks: [{ id: 'public', type: 'component', component: publicForeign.id }] } }, boundaryWriter);
			assert.equal(add.response.status, 200, `A third-party writer can include an independently public composition: ${add.data.error}`);
			assert.equal((await request('/api/v1/actions/run', 'POST', { action: foreignAction.id, sharedRoot: writableForeignPage.id }, boundaryWriter)).data.result, 'Foreign authored action');
			const inject = await request(endpoint, endpoint.endsWith('/update') ? 'POST' : 'PATCH', { id: writableForeignPage.id, crystal: { blocks: [{ id: 'public', type: 'component', component: publicForeign.id, args: { action: foreignSecret.id } }] } }, boundaryWriter);
			assert.equal(inject.response.status, 403, 'An unresolved private dependency introduced by a foreign override fails before writing');
			const injectHidden = await request(endpoint, endpoint.endsWith('/update') ? 'POST' : 'PATCH', { id: writableForeignPage.id, crystal: { blocks: [{ id: 'hidden-branch', type: 'condition', condition: { arg: 'query.view', equals: 'private' }, children: [{ id: 'foreign-private', type: 'component', component: foreign.id }] }] } }, boundaryWriter);
			assert.equal(injectHidden.response.status, 403, 'An inactive condition branch cannot grant a writer access to a foreign private Component');
			const injectMedia = await request(endpoint, endpoint.endsWith('/update') ? 'POST' : 'PATCH', { id: writableForeignPage.id, crystal: { blocks: [{ id: 'image', type: 'component', component: foreignImageTemplate.id, args: { picture: mediaSource('foreign-guessed') } }] } }, boundaryWriter);
			assert.equal(injectMedia.response.status, 403, 'Foreign argument media is inspected without receiving inherited authority');
		}
		assert.equal((await request('/api/v1/things', 'PATCH', { id: standalone.id, acl: ['tt:custom', `tt:group/${groupId}`] }, owner)).response.status, 200);
		assert.equal((await request(`${sharedSchemaUrl}&key=${encodeURIComponent(standalone.linkKey)}`)).response.status, 404, 'Retired root keys cannot read an included schema');
		assert.equal((await request(sharedSchemaUrl, 'GET', undefined, stranger)).response.status, 200);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: page.id, acl: ['tt:custom', `tt:group/${groupId}`] }, owner)).response.status, 200);
		assert.equal((await request(url)).response.status, 404);
		assert.equal((await request(url, 'GET', undefined, stranger)).data.refs[key], component.id);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: page.id, acl: ['tt:custom', `tt:group/${groupId}/write`] }, owner)).response.status, 200);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: argumentPage.id, acl: ['tt:custom', `tt:group/${groupId}/write`] }, owner)).response.status, 200);
		assert.equal((await argumentRun(moonAction.id)).response.status, 404, 'Retiring a link revokes saved-argument action access');
		for (const endpoint of ['/api/v1/things', '/api/v1/things/update']) {
			const injected = await request(endpoint, endpoint.endsWith('/update') ? 'POST' : 'PATCH', { id: argumentPage.id, crystal: { blocks: [
				...argumentPage.crystal.blocks, { id: 'injected', type: 'component', component: argumentComponent.id, args: { action: unrelatedAction.id } }
			] } }, stranger);
			assert.equal(injected.response.status, 403, 'A writer cannot add an unreadable private action through a new instance of an existing component');
		}
		const untouched = await create(owner, ['component'], { ...crystal, componentKey: `${key}-unrelated` });
		const unchanged = await request('/api/v1/things', 'PATCH', { id: page.id, crystal: { name: 'Edited shared root' } }, stranger);
		assert.equal(unchanged.response.status, 200, unchanged.data.error);
		const injectedArgument = await request('/api/v1/things', 'PATCH', { id: page.id, crystal: { blocks: [{ id: 'card', type: 'component', component: key,
			args: { picture: mediaSource('guessed-page-argument') }
		}] } }, stranger);
		assert.equal(injectedArgument.response.status, 403, 'A page writer cannot expose private media through an existing component argument');
		const injectedAction = await request('/api/v1/things', 'PATCH', { id: page.id, crystal: { blocks: [{ id: 'card', type: 'component', component: key, source: { action: unrelatedAction.id } }] } }, stranger);
		assert.equal(injectedAction.response.status, 403, 'A shared writer cannot publish an unrelated private action');
		assert.equal((await request('/api/v1/things', 'PATCH', { id: dataSchema.id, acl: ['tt:custom', `tt:group/${groupId}/write`] }, owner)).response.status, 200);
		const injectedSchemaAction = await request('/api/v1/things', 'PATCH', { id: dataSchema.id, crystal: { render: { tag: 'button', ttAction: unrelatedAction.id, children: ['Not allowed'] } } }, stranger);
		assert.equal(injectedSchemaAction.response.status, 403, 'A schema writer cannot publish an unrelated private action through a shared Data Thing');
		const injectedMedia = await request('/api/v1/things', 'PATCH', { id: page.id, crystal: { blocks: [{ id: 'private-media', type: 'media', media: 'image', src: '/api/v1/attachments/content?id=guessed-private-attachment' }] } }, stranger);
		assert.equal(injectedMedia.response.status, 403, 'A shared writer cannot add a media reference they cannot independently read');
		for (const crystal of [
			{ previewBg: 'url(/api/v1/attachments/content?id=guessed-private-css)' },
			{ blocks: [{ id: 'private-css', type: 'text', text: 'No access', css: { background: 'url(/api/v1/attachments/content?id=guessed-private-css)' } }] }
		]) {
			const injectedCss = await request('/api/v1/things', 'PATCH', { id: page.id, crystal }, stranger);
			assert.equal(injectedCss.response.status, 403, 'Shared writers cannot publish private media through CSS');
		}
		for (const type of ['text', 'html']) {
			const injectedHtml = await request('/api/v1/things', 'PATCH', { id: page.id, crystal: { blocks: [{ id: 'private-html', type,
				html: '<img src="/api/v1/attachments/content?id=guessed-private-html">'
			}] } }, stranger);
			assert.equal(injectedHtml.response.status, 403, 'Shared writers cannot publish private media through authored markup');
		}
		for (const ref of [untouched.id, `${key}-unrelated`]) {
			const refused = await request('/api/v1/things', 'PATCH', { id: page.id, crystal: { blocks: [{ id: 'stolen', type: 'component', component: ref }] } }, stranger);
			assert.equal(refused.response.status, 403, 'A shared writer must not publish an unrelated private dependency');
		}
		assert.equal((await request('/api/v1/things', 'PATCH', { id: component.id, acl: ['tt:custom', `tt:group/${groupId}/write`] }, owner)).response.status, 200);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: component.id, crystal: { name: 'Keep the authored media' } }, stranger)).response.status, 200);
		for (const endpoint of ['/api/v1/things', '/api/v1/things/update']) {
			const refused = await request(endpoint, endpoint.endsWith('/update') ? 'POST' : 'PATCH', { id: component.id, crystal: {
				render: { tag: 'img', props: { src: { ttIf: { arg: 'last.result', then: mediaSource('guessed-conditional') } } } }
			} }, stranger);
			assert.equal(refused.response.status, 403, 'Shared writers cannot hide private-media additions in inactive property branches');
		}
		// A literal Action, an image or a page-level Component inside a map marker.
		// sharedReferencePositions.integration.test.ts covers the other positions.
		const markerPage = await create(owner, ['webpage'], { name: 'Marker page', pageKey: `${key}-markers`, version: 1, blocks: [{ id: 'map', type: 'element', tag: 'tt-mapbox' }] }, ['tt:custom', `tt:group/${groupId}/write`]);
		for (const marker of [
			{ inside: { tag: 'button', ttAction: unrelatedAction.id }, block: { id: 'marker', type: 'element', tag: 'button', props: { 'data-tt-action': unrelatedAction.id } } },
			{ inside: { tag: 'img', props: { src: mediaSource('guessed-marker') } }, block: { id: 'marker', type: 'element', tag: 'img', props: { src: mediaSource('guessed-marker') } } },
			{ block: { id: 'marker', type: 'component', component: untouched.id } }
		]) {
			if (marker.inside) {
				const refused = await request('/api/v1/things', 'PATCH', { id: component.id, crystal: { render: { tag: 'tt-mapbox', children: [marker.inside] } } }, stranger);
				assert.equal(refused.response.status, 403, 'A shared writer cannot add a private dependency inside a map marker');
			}
			const refused = await request('/api/v1/things', 'PATCH', { id: markerPage.id, crystal: { blocks: [{ id: 'map', type: 'element', tag: 'tt-mapbox', children: [marker.block] }] } }, stranger);
			assert.equal(refused.response.status, 403, 'The same marker is refused as page blocks');
		}
		for (const crystal of [
			{ savedArgs: { picture: mediaSource('guessed-saved') } },
			{ args: [{ name: 'picture', type: 'string', default: mediaSource('guessed-default') }], savedArgs: {} }
		]) {
			const refused = await request('/api/v1/things', 'PATCH', { id: component.id, crystal }, stranger);
			assert.equal(refused.response.status, 403, 'A non-owner cannot add private media through stored component arguments');
		}
		const harmless = await request('/api/v1/things', 'PATCH', { id: component.id, crystal: { render: { tag: 'tt-mapbox', children: [{ tag: 'p', children: ['{point.label}'] }] } } }, stranger);
		assert.equal(harmless.response.status, 200, harmless.data.error);
		assert.equal((await request('/api/v1/groups', 'PATCH', { id: groupId, memberIds: [] }, owner)).response.status, 200);
		assert.equal((await request(url, 'GET', undefined, stranger)).response.status, 404);
		assert.equal((await request(sharedSchemaUrl, 'GET', undefined, stranger)).response.status, 404);
		assert.equal((await schemaRun(childAction.id, '', stranger)).response.status, 404, 'Group removal also revokes template controls');
	} finally {
		if (groupId) assert.equal((await request('/api/v1/groups', 'DELETE', { id: groupId }, owner)).response.status, 200);
		for (const { id, cookie } of created.reverse()) {
			const result = await request('/api/v1/things', 'DELETE', { id }, cookie);
			assert.equal(result.response.status, 200, JSON.stringify(result.data));
		}
	}
});
