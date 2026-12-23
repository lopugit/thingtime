import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { resolveTemplate } from '../../../components/ComponentsLibrary/componentTemplate';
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
	} finally {
		for (const id of groups) await request('/api/v1/groups', 'DELETE', { id }, owner.cookie);
		for (const { id, cookie } of created.reverse()) await request('/api/v1/things', 'DELETE', { id }, cookie);
	}
});
