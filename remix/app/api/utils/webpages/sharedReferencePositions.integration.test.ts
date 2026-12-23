import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { resolveTemplate } from '../../../components/ComponentsLibrary/componentTemplate';
import { executeBrowserAction } from '../../../components/Actions/browserActionRuntime';
import { blockForms, blockValueForms, computedForms, computedSourceForms, controlForms, fileForms, markerBlockForms, markerBlockValueForms, markerFileForms, markerForms, markerValueForms, sharedMarkerBlockForms, sharedMarkerForms, sourceForms, valueForms } from './referencePositions.fixture';

// Opt-in real API regression, like sharedComposition.integration.test.ts: set
// TT_SHARED_TEST_URL to a dev stack on its own disposable MongoDB replica set.
// Reference discovery covers every position a control can be written in.
const base = process.env.TT_SHARED_TEST_URL;
const root = (nodes: unknown[]) => ({ tag: 'div', children: nodes });
const componentForms = (ref: string) => ({ ...controlForms(ref), ...sourceForms(ref), ...markerForms(ref) });
const everyForm = (ref: string) => ({ ...componentForms(ref), ...sharedMarkerForms(ref) });
const pageForms = (ref: string) => ({ ...blockForms(ref), ...markerBlockForms(ref), ...sharedMarkerBlockForms(ref) });
const pageValueForms = (value: string, card: string) => ({ ...blockValueForms(value, card), ...markerBlockValueForms(value, card) });

test('find every reference in shared Components and pages', { skip: !base }, async (t) => {
	assert.ok(['localhost', '127.0.0.1'].includes(new URL(base!).hostname));
	const request = async (path: string, method = 'GET', body?: unknown, cookie = '') => {
		for (let attempt = 0; ; attempt += 1) {
			const response = await fetch(new URL(path, base), {
				method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
				...(body === undefined ? {} : { body: JSON.stringify(body) })
			});
			const data = await response.json();
			if (response.status !== 429 || attempt >= 5) return { status: response.status, data };
			await new Promise((resolve) => setTimeout(resolve, 1000 * Math.min(60, Math.max(1, Number(response.headers.get('Retry-After')) || 60))));
		}
	};
	const session = async () => {
		const username = `positions${randomUUID().replace(/-/g, '').slice(0, 14)}`;
		const response = await fetch(new URL('/api/v1/auth/register', base), { method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
		assert.ok([200, 201].includes(response.status), `Test session creation failed (${response.status})`);
		const cookie = response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
		return { cookie, id: (await request('/api/root-data', 'GET', undefined, cookie)).data.user.id as string };
	};
	const owner = await session(), writer = await session(), viewer = await session();
	const created: { id: string; cookie: string }[] = [];
	const create = async (thingtime: string[], crystal: unknown, acl = ['tt:user'], cookie = owner.cookie) => {
		const { status, data } = await request('/api/v1/things', 'POST', { thingtime, crystal, acl }, cookie);
		assert.equal(status, 200, JSON.stringify(data));
		created.push({ id: data.thing.id, cookie });
		return data.thing;
	};
	const save = (id: string, crystal: unknown, cookie: string) => request('/api/v1/things', 'PATCH', { id, crystal }, cookie);
	const read = async (id: string, cookie = owner.cookie) => (await request(`/api/v1/things?id=${id}`, 'GET', undefined, cookie)).data.thing;
	const run = (action: string, sharedRoot: string, cookie: string) => request('/api/v1/actions/run', 'POST', { action, sharedRoot }, cookie);
	const key = `positions-${randomUUID().slice(0, 8)}`;
	const action = (name: string, acl?: string[]) => create(['action'], { name, actionKey: `${key}-${name}`, version: 1, capabilities: [], steps: [{ op: 'return', value: name }] }, acl);
	const component = (name: string, crystal: Record<string, unknown>, acl: string[]) => create(['component'], { name, componentKey: `${key}-${name}`, version: 1, ...crystal }, acl);
	const groups: string[] = [];
	const group = async (name: string, member: string) => {
		const { status, data } = await request('/api/v1/groups', 'POST', { name, memberIds: [member] }, owner.cookie);
		assert.equal(status, 201, data.error);
		groups.push(data.group.id);
		return data.group.id as string;
	};
	try {
		const editable = ['tt:custom', `tt:group/${await group('Positions writers', writer.id)}/write`, `tt:group/${await group('Positions readers', viewer.id)}`];
		const own = await action('own'), open = await action('open', ['tt:all']);
		const empty = { render: root(['Text']), savedArgs: {} };
		const shared = await component('card', empty, editable);
		const page = await create(['webpage'], { name: 'Positions', blocks: [] }, editable);
		const file = `/api/v1/attachments/content?id=positions-${key}`;

		for (const [name, { node, args = {} }] of Object.entries(everyForm(own.crystal.actionKey))) await t.test(`Component, ${name}: a new reference needs access`, async () => {
			const crystal = { render: root(['Text', node]), savedArgs: args };
			assert.equal((await save(shared.id, crystal, writer.cookie)).status, 403);
			assert.equal((await save(shared.id, crystal, owner.cookie)).status, 200, 'The owner may save it');
			const edit = await save(shared.id, { ...crystal, render: root(['Changed text', node]) }, writer.cookie);
			assert.equal(edit.status, 200, `A stored reference does not block an unrelated edit: ${edit.data.error}`);
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});
		for (const [name, { node, args = {} }] of Object.entries(everyForm(open.id))) await t.test(`Component, ${name}: a readable Action may be added`, async () => {
			const added = await save(shared.id, { render: root(['Text', node]), savedArgs: args }, writer.cookie);
			assert.equal(added.status, 200, added.data.error);
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});
		for (const [name, blocks] of Object.entries(pageForms(own.id))) await t.test(`Page, ${name}: a new reference needs access`, async () => {
			assert.equal((await save(page.id, { blocks }, writer.cookie)).status, 403);
			assert.equal((await save(page.id, { blocks }, owner.cookie)).status, 200);
			const edit = await save(page.id, { blocks: [...blocks, { id: 'note', type: 'text', text: 'Changed' }] }, writer.cookie);
			assert.equal(edit.status, 200, edit.data.error);
			assert.equal((await save(page.id, { blocks: [] }, owner.cookie)).status, 200);
		});
		for (const [name, { node, args = {} }] of Object.entries({ ...fileForms(file), ...markerFileForms(file) })) await t.test(`File, ${name}: a new reference needs access`, async () => {
			const crystal = { render: root(['Text', node]), savedArgs: args };
			assert.equal((await save(shared.id, crystal, writer.cookie)).status, 403);
			assert.equal((await save(shared.id, crystal, owner.cookie)).status, 200);
			assert.equal((await save(shared.id, { ...crystal, render: root(['Changed text', node]) }, writer.cookie)).status, 200);
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});

		const byValue = /chosen by a value.*Ask the owner/;
		for (const [name, node] of Object.entries({ ...computedForms(own.crystal.actionKey), ...computedSourceForms(own.crystal.actionKey) })) await t.test(`Component, ${name}: only the owner adds a control whose Action is chosen by a value`, async () => {
			const crystal = { render: root(['Text', node]), savedArgs: {} };
			const added = await save(shared.id, crystal, writer.cookie);
			assert.equal(added.status, 403);
			assert.match(added.data.error, byValue);
			assert.equal((await save(shared.id, crystal, owner.cookie)).status, 200, 'The owner may save it');
			const edit = await save(shared.id, { ...crystal, render: root(['Changed text', node]) }, writer.cookie);
			assert.equal(edit.status, 200, `A stored one does not block an unrelated edit: ${edit.data.error}`);
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});
		for (const [name, crystal] of Object.entries({ ...valueForms(own.crystal.actionKey, open.id), ...markerValueForms(own.crystal.actionKey, open.id) })) await t.test(`Component, ${name}: a value that chooses an Action needs access`, async () => {
			const stored = { ...valueForms('none', open.id), ...markerValueForms('none', open.id) }[name];
			assert.equal((await save(shared.id, stored, owner.cookie)).status, 200);
			assert.equal((await save(shared.id, crystal, writer.cookie)).status, 403);
			const edit = await save(shared.id, { ...stored, render: { ...stored.render, children: ['Changed text', ...stored.render.children] } }, writer.cookie);
			assert.equal(edit.status, 200, edit.data.error);
			assert.equal((await save(shared.id, crystal, owner.cookie)).status, 200);
			assert.equal((await save(shared.id, { ...empty, args: [] }, owner.cookie)).status, 200);
		});
		await t.test('Component, argument with a fallback: only the owner changes the value, even to a readable Action', async () => {
			const chosen = valueForms(open.id, open.id)['argument with a fallback'];
			assert.equal((await save(shared.id, valueForms('none', open.id)['argument with a fallback'], owner.cookie)).status, 200);
			const changed = await save(shared.id, chosen, writer.cookie);
			assert.equal(changed.status, 403);
			assert.match(changed.data.error, byValue);
			assert.equal((await save(shared.id, chosen, owner.cookie)).status, 200);
			assert.equal((await save(shared.id, { ...empty, args: [] }, owner.cookie)).status, 200);
		});
		for (const [name, crystal] of Object.entries(markerValueForms(own.crystal.actionKey, open.id))) await t.test(`Component, ${name}: only the owner adds a marker control whose Action comes from the point`, async () => {
			const added = await save(shared.id, crystal, writer.cookie);
			assert.equal(added.status, 403);
			assert.match(added.data.error, byValue);
			assert.equal((await save(shared.id, crystal, owner.cookie)).status, 200);
			assert.equal((await run(own.id, shared.id, viewer.cookie)).status, 404, 'Point data gives a visitor nothing');
			assert.equal((await save(shared.id, { ...empty, args: [] }, owner.cookie)).status, 200);
		});
		const card = await component('chosen', { render: root([{ tag: 'button', ttAction: '{chosen}', children: ['Go'] }]), args: [{ name: 'chosen', type: 'string' }] }, editable);
		for (const [name, blocks] of Object.entries(pageValueForms(own.crystal.actionKey, card.id))) await t.test(`Page, ${name}: a value that chooses an Action needs access`, async () => {
			const stored = pageValueForms('none', card.id)[name];
			assert.equal((await save(page.id, { blocks: stored }, owner.cookie)).status, 200);
			assert.equal((await save(page.id, { blocks }, writer.cookie)).status, 403);
			const edit = await save(page.id, { blocks: [...stored, { id: 'note', type: 'text', text: 'Changed' }] }, writer.cookie);
			assert.equal(edit.status, 200, edit.data.error);
			assert.equal((await save(page.id, { blocks }, owner.cookie)).status, 200);
			assert.equal((await save(page.id, { blocks: [] }, owner.cookie)).status, 200);
		});
		await t.test('a shared editor may add built-in controls and a Component whose argument is not set yet', async () => {
			const builtIn = { tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'reset' }, children: ['Reset'] };
			assert.equal((await save(shared.id, { ...empty, render: root([builtIn]) }, writer.cookie)).status, 200);
			const added = await save(page.id, { blocks: [{ id: 'card', type: 'component', component: card.id }] }, writer.cookie);
			assert.equal(added.status, 200, added.data.error);
			const chosen = await save(page.id, { blocks: [{ id: 'card', type: 'component', component: card.id, args: { chosen: open.id } }] }, writer.cookie);
			assert.equal(chosen.status, 200, chosen.data.error);
			assert.equal((await save(page.id, { blocks: [] }, owner.cookie)).status, 200);
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});

		await t.test('a visitor of a page runs what it could before, and nothing found since', async () => {
			for (const [name, { node, args = {} }] of Object.entries(componentForms(own.id))) {
				assert.equal((await save(shared.id, { render: root([node]), savedArgs: args }, owner.cookie)).status, 200);
				assert.equal((await run(own.id, shared.id, viewer.cookie)).status, 404, name);
			}
			// A marker's own button is a child like any other, before and after.
			for (const [name, { node, args = {} }] of Object.entries(sharedMarkerForms(own.id))) {
				assert.equal((await save(shared.id, { render: root([node]), savedArgs: args }, owner.cookie)).status, 200);
				assert.equal((await run(own.id, shared.id, viewer.cookie)).data.result, 'own', name);
			}
			assert.equal((await save(shared.id, { render: root([{ tag: 'button', ttAction: own.id, children: ['Go'] }]), savedArgs: {} }, owner.cookie)).status, 200);
			assert.equal((await run(own.id, shared.id, viewer.cookie)).data.result, 'own');
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});

		await t.test('moving a stored reference to a position visitors can use counts as adding it', async () => {
			const plain = { tag: 'button', ttAction: '{act}', children: ['Go'] };
			const stored = { render: root([controlForms(own.id)['dialog trigger'].node, plain]), savedArgs: { act: 'none' } };
			assert.equal((await save(shared.id, stored, owner.cookie)).status, 200);
			assert.equal((await save(shared.id, { ...stored, render: root([{ ...plain, ttAction: own.id }]) }, writer.cookie)).status, 403);
			assert.equal((await save(shared.id, { ...stored, savedArgs: { act: own.id } }, writer.cookie)).status, 403);
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});

		await t.test('a visitor can still copy a Component that holds one', async () => {
			const { node } = controlForms(own.id)['dialog trigger'];
			assert.equal((await save(shared.id, { render: root([node]), savedArgs: {} }, owner.cookie)).status, 200);
			const copy = await request('/api/v1/things/fork', 'POST', { id: shared.id }, viewer.cookie);
			assert.equal(copy.status, 200, copy.data.error);
			for (const id of copy.data.ids) created.push({ id, cookie: viewer.cookie });
			assert.equal(copy.data.copied, 1, 'An Action the visitor cannot read is not copied for them');
			assert.equal((await save(shared.id, empty, owner.cookie)).status, 200);
		});

		for (const [name, { node, args = {} }] of Object.entries(everyForm(own.id))) await t.test(`Copy, ${name}: the copy uses the copied Action`, async () => {
			const source = await component(`copy-${created.length}`, { render: root([node]), savedArgs: args }, ['tt:user']);
			const copy = await request('/api/v1/things/fork', 'POST', { id: source.id }, owner.cookie);
			assert.equal(copy.status, 200, copy.data.error);
			for (const id of copy.data.ids) created.push({ id, cookie: owner.cookie });
			assert.equal(copy.data.copied, 2);
			const copied = await read(copy.data.id), copiedAction = copy.data.ids.find((id: string) => id !== copy.data.id);
			const drawn = JSON.stringify(resolveTemplate(copied.crystal.render, copied.crystal.savedArgs ?? {}));
			assert.ok(drawn.includes(copiedAction), drawn);
			assert.ok(!drawn.includes(own.id), drawn);
		});
		for (const [name, blocks] of Object.entries(pageForms(own.id))) await t.test(`Copy, ${name}: the copy uses the copied Action`, async () => {
			const source = await create(['webpage'], { name: 'Copied positions', blocks });
			const copy = await request('/api/v1/things/fork', 'POST', { id: source.id }, owner.cookie);
			assert.equal(copy.status, 200, copy.data.error);
			for (const id of copy.data.ids) created.push({ id, cookie: owner.cookie });
			assert.equal(copy.data.copied, 2);
			assert.ok(JSON.stringify((await read(copy.data.id)).crystal.blocks).includes(copy.data.ids.find((id: string) => id !== copy.data.id)));
		});

		await t.test('a copied or imported app reads and writes its own Things, and so does a copy of that', async () => {
			const fields = [{ name: 'title', type: 'string' }];
			const list = await create(['schema'], { name: `${key}-list`, fields }), unrelated = await create(['schema'], { name: `${key}-unrelated`, fields });
			// Only a capability of the browser Action names this one.
			const declared = await create(['schema'], { name: `${key}-declared`, fields });
			const http = { op: 'http.request', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.49.0' };
			const inputs = [{ name: 'title', type: 'string' }, { name: 'schemaId', type: 'string', default: list.id }];
			const browser = await create(['action'], { name: 'Save in the browser', actionKey: `${key}-browser`, runtime: 'browser', inputs,
				capabilities: [{ capability: 'http.request', endpoints: ['POST /api/v1/things', 'GET /api/v1/things'] }, { capability: 'things.read', schemas: [declared.id] }], steps: [
					{ ...http, method: 'POST', body: { thingtime: ['data'], acl: ['tt:user'], crystal: { title: '$input.title', schemaId: list.id } } },
					{ ...http, method: 'GET', query: { schemaId: { ttExpr: ['if', { ttExpr: ['eq', '$input.schemaId', list.id] }, list.id, ''] }, limit: 20 } },
					{ op: 'return', value: { ttExpr: ['map', '$step.2.things', '$item.crystal.title'] } }
				] });
			const server = await create(['action'], { name: 'Save on the server', actionKey: `${key}-server`, inputs: inputs.slice(0, 1),
				capabilities: [{ capability: 'things.create', schemas: [list.id] }, { capability: 'things.read' }], steps: [
					{ op: 'things.create', schema: list.id, values: { title: '$input.title', link: { ttExpr: ['concat', `/things?schemaId=${list.id}`, '&of=', list.id] } } },
					{ op: 'things.search', where: { link: { ttConcat: ['/things?schemaId=', list.id, '&of=', list.id] } } },
					{ op: 'return', value: { ttExpr: ['map', '$step.2', '$item.crystal.title'] } }
				] });
			const refused = await create(['action'], { name: 'Not copied', actionKey: `${key}-refused`, runtime: 'browser', inputs: inputs.slice(0, 1),
				capabilities: [{ capability: 'http.request', endpoints: ['POST /api/v1/things'] }], steps: [
					{ ...http, method: 'POST', body: { thingtime: ['data'], acl: ['tt:user'], crystal: { title: 'x', schemaId: unrelated.id } } }
				] });
			const buttons = await component('app', { render: root([browser, server, refused].map(({ id }) => ({ tag: 'button', ttAction: id, children: ['Go'] }))) }, ['tt:user']);
			const app = await create(['webpage'], { name: 'Small app', blocks: [{ id: 'app', type: 'component', component: buttons.id }] }, ['tt:all']);
			const copied = [list, declared, browser, server, refused, buttons, app];
			// A file also holds the app's folder, and what only that folder names.
			const folder = await create(['folder'], { name: `${key}-app`, builderApp: true, metadata: { entryPointThingId: app.id } });
			const note = await create(['data'], { name: `${key}-note`, title: 'From the folder' });
			const reader = await create(['action'], { name: 'Read from the folder', actionKey: `${key}-reader`, capabilities: [{ capability: 'things.read' }], steps: [
				{ op: 'things.get', id: note.id, ownedFolderId: folder.id },
				{ op: 'return', value: { title: '$step.1.crystal.title', link: { ttExpr: ['concat', '/things?folder=', folder.id] } } }
			] });
			const inside = [...copied, note, reader];
			const moved = await request('/api/v1/things/bulk', 'POST', { op: 'move', ids: inside.map(({ id }) => id), folderId: folder.id }, owner.cookie);
			assert.ok(moved.data.results?.every((result: any) => result.ok), JSON.stringify(moved.data));
			const sources = await Promise.all([folder, unrelated, ...inside].map(({ id }) => read(id)));

			const press = async (actionId: string, title: string) => {
				const prepared = await request('/api/v1/actions/run', 'POST', { action: actionId, inputs: { title }, execution: 'browser', executionVersion: '1.51.0' }, viewer.cookie);
				assert.equal(prepared.data.status, 'prepared', prepared.data.error);
				return executeBrowserAction(prepared.data, { assertIdentity: (id) => assert.equal(id, viewer.id), prepare: () => assert.fail('No child Action'), request: async (step) => {
					const search = new URLSearchParams(Object.entries(step.query as Record<string, any>).map(([name, value]) => [name, String(value)]));
					const { status, data } = await request(`${step.path}?${search}`, step.method, step.body, viewer.cookie);
					if (status !== 200) throw new Error(`${status} ${data.error}`);
					if (step.method === 'POST') created.push({ id: data.thing.id, cookie: viewer.cookie });
					return data;
				} });
			};
			const fork = async (id: string) => {
				const { status, data } = await request('/api/v1/things/fork', 'POST', { id }, viewer.cookie);
				assert.equal(status, 200, data.error);
				return { root: data.id as string, ids: data.ids as string[] };
			};
			const transfer = (cookie: string) => async (id: string) => {
				const exported = await request('/api/v1/things/export', 'POST', { ids: [id], includeChildren: true }, cookie);
				assert.equal(exported.status, 200, exported.data.error);
				const { roots, things } = exported.data.plan;
				const { status, data } = await request('/api/v1/things/import', 'POST', { manifest: { format: 'thingtime.transfer', version: 1, roots, things, files: [] } }, viewer.cookie);
				assert.equal(status, 200, data.error);
				return { root: data.roots[0] as string, ids: Object.values(data.ids) as string[] };
			};
			const previous = new Set<string>(sources.filter(({ id }) => id !== unrelated.id).map(({ id }) => id));
			let from = '';
			for (const [round, start, make] of [
				['copy', app.id, fork], ['copy of the copy', '', fork],
				['import', folder.id, transfer(owner.cookie)], ['import of an export of the import', '', transfer(viewer.cookie)]
			] as const) {
				const imports = make !== fork;
				const copy = await make(start || from);
				for (const id of copy.ids) created.push({ id, cookie: viewer.cookie });
				assert.equal(copy.ids.length, imports ? inside.length + 1 : copied.length, round);
				const things = await Promise.all(copy.ids.map((id) => read(id, viewer.cookie)));
				for (const { crystal: { forkOf: _from, ...crystal } } of things) for (const id of previous) assert.ok(!JSON.stringify(crystal).includes(id), `${round}: ${crystal.name} still holds ${id}`);
				const named = (name: string) => things.find((thing) => thing.crystal.name === name).id as string;
				const schemaId = things.find((thing) => thing.crystal.name.startsWith(list.crystal.name)).id;
				assert.deepEqual(await press(named('Save in the browser'), 'From the browser'), ['From the browser'], round);
				const saved = await request('/api/v1/actions/run', 'POST', { action: named('Save on the server'), inputs: { title: 'From the server' }, source: 'component' }, viewer.cookie);
				assert.deepEqual(saved.data.result, ['From the server'], JSON.stringify(saved.data));
				const rows = (await request(`/api/v1/things?schemaId=${schemaId}&limit=20`, 'GET', undefined, viewer.cookie)).data.things;
				for (const { id } of rows) created.push({ id, cookie: viewer.cookie });
				assert.deepEqual(rows.map((row: any) => row.crystal.title).sort(), ['From the browser', 'From the server']);
				await assert.rejects(press(named('Not copied'), 'x'), /^Error: 400 .*does not resolve to a schema you can see/, 'An id outside the copy gives no access');
				if (imports) {
					const read = await request('/api/v1/actions/run', 'POST', { action: named('Read from the folder'), source: 'component' }, viewer.cookie);
					assert.deepEqual(read.data.result, { title: 'From the folder', link: `/things?folder=${copy.root}` }, JSON.stringify(read.data));
				}
				for (const { id } of things) previous.add(id);
				from = copy.root;
			}
			assert.equal((await request(`/api/v1/things?schemaId=${list.id}`, 'GET', undefined, owner.cookie)).data.things.length, 0);
			for (const source of sources) assert.equal((await read(source.id)).updatedAt, source.updatedAt, source.crystal.name);
		});
	} finally {
		for (const id of groups) await request('/api/v1/groups', 'DELETE', { id }, owner.cookie);
		for (const { id, cookie } of created.reverse()) await request('/api/v1/things', 'DELETE', { id }, cookie);
	}
});
