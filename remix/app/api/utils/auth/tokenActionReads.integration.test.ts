import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

// An Action started with an access token reads what that token reads. For every
// token kind the reference is the token's own direct read of the same Thing
// (GET /api/v1/things?id=). Needs a disposable stack: TT_SHARED_TEST_URL.
const base = process.env.TT_SHARED_TEST_URL;
type Json = Record<string, any>;
type Auth = Record<string, string>;

const request = async (path: string, method: string, body: Json | undefined, auth: Auth): Promise<{ status: number; data: Json }> => {
	for (;;) {
		const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const data = await response.json() as Json;
		if (response.status !== 429) return { status: response.status, data };
		await new Promise((resolve) => setTimeout(resolve, 1000 * (Number(response.headers.get('retry-after')) || 5)));
	}
};
const signUp = async (): Promise<Auth & { Cookie: string }> => {
	const username = `reads${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') };
};
const save = async (auth: Auth, kind: string, crystal: Json, acl: string[]): Promise<Json> => {
	const { data } = await request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl }, auth);
	assert.ok(data.thing, `${kind}: ${JSON.stringify(data)}`);
	return data.thing;
};

const AUDIENCES = { private: ['tt:user'], public: ['tt:all'], hidden: ['tt:hidden'] };
type Audience = keyof typeof AUDIENCES;
const NAMES = Object.keys(AUDIENCES) as Audience[];
const FLAGS = [
	{ name: 'no flag', onlyCreatedThings: false, sandboxReads: false },
	{ name: 'onlyCreatedThings', onlyCreatedThings: true, sandboxReads: false },
	{ name: 'sandboxReads', onlyCreatedThings: false, sandboxReads: true },
	{ name: 'both flags', onlyCreatedThings: true, sandboxReads: true }
];
const RULING = { todo: 'pending decision' };

test('an Action reads what its access token reads', { skip: !base }, async (t) => {
	const owner = await signUp(), other = await signUp(), key = `reads-${randomUUID().slice(0, 8)}`;
	const titled = [{ name: 'title', type: 'string' }];
	const schema = await save(owner, 'schema', { name: key, fields: titled }, AUDIENCES.public);
	const row = (auth: Auth, title: string, acl: string[], of: Json = schema) => save(auth, 'data', { schema: of.crystal.name, schemaId: of.id, title }, acl);
	const actions = {} as Record<Audience, Json>, schemas = {} as Record<Audience, Json>, pages = {} as Record<Audience, Json>;
	for (const name of NAMES) {
		actions[name] = await save(owner, 'action', { name: 'Answer', actionKey: `${key}-${name}`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'ran' }] }, AUDIENCES[name]);
		schemas[name] = await save(owner, 'schema', { name: `${key}-${name}`, fields: titled }, AUDIENCES[name]);
		const component = await save(owner, 'component', { name: 'Go', componentKey: `${key}-${name}`, version: 1, render: { tag: 'button', ttAction: actions.private.id, children: ['Go'] } }, AUDIENCES[name]);
		pages[name] = await save(owner, 'webpage', { name: 'Page', blocks: [{ id: 'go', type: 'component', component: component.id }] }, AUDIENCES[name]);
	}

	for (const visibility of ['all', 'public', 'private', 'hidden'] as const) for (const flags of FLAGS) {
		await t.test(`visibility ${visibility}, ${flags.name}`, async (t) => {
			const { name: _name, ...limits } = flags;
			const minted = await request('/api/v1/tokens', 'POST', { name: 'Reads', scopes: ['things', 'actions.run'], expiresInMs: 3_600_000, visibility, ...limits }, owner);
			assert.ok(minted.data.token, JSON.stringify(minted.data));
			const token = { Authorization: `Bearer ${minted.data.token}` }, tag = `${key}-${visibility}-${flags.name.replace(/\W/g, '').toLowerCase()}`;
			const acl = AUDIENCES[visibility === 'all' ? 'private' : visibility];
			const reads = async (id: string) => (await request(`/api/v1/things?id=${id}`, 'GET', undefined, token)).data.ok === true;

			// The token's own schema, a Thing it created, and the owner's Things.
			const mine = await save(token, 'schema', { name: `${tag}-s`, fields: titled }, acl);
			const things: Record<string, string> = { created: (await row(token, 'created', acl, mine)).id, other: (await row(other, 'other', AUDIENCES.public)).id };
			for (const name of NAMES) things[name] = (await row(owner, name, AUDIENCES[name])).id;
			const readable: Record<string, boolean> = {};
			for (const [name, id] of Object.entries(things)) readable[name] = await reads(id);
			assert.equal(readable.created, true, 'the token reads what it created');
			const names = (found: Json[]) => found.map((thing) => Object.keys(things).find((name) => things[name] === thing.id)).filter(Boolean).sort();
			const wanted = (from: string[]) => from.filter((name) => readable[name]).sort();

			// Every program below is the token's own Action.
			let count = 0;
			const program = (steps: Json[], inputs: Json[] = []) => {
				const uses = new Set(steps.map((step) => ({ 'things.search': 'things.read', 'things.get': 'things.read', 'things.update': 'things.update', 'things.delete': 'things.delete', 'things.ensure': 'things.create', each: 'actions.invoke', 'actions.invoke': 'actions.invoke' } as Record<string, string>)[step.op]).filter(Boolean));
				if (uses.has('things.create')) uses.add('things.read');
				return save(token, 'action', { name: 'Own', actionKey: `${tag}-${++count}`, version: 1, inputs, capabilities: [...uses].map((capability) => ({ capability, ...(capability === 'actions.invoke' ? { actions: steps.map((step) => step.action).filter(Boolean) } : {}) })), steps }, acl);
			};
			const start = async (body: Json) => (await request('/api/v1/actions/run', 'POST', body, token));
			const run = async (...steps: Json[]) => (await start({ action: (await program([...steps, { op: 'return', value: `$step.${steps.length}` }])).id })).data;
			const did = (data: Json) => data.ok === true && data.status === 'ok';

			await t.test('search over own Things', async () => {
				const data = await run({ op: 'things.search', limit: 50, sort: { field: 'createdAt', dir: 'desc' } });
				assert.equal(did(data), true, JSON.stringify(data));
				assert.deepEqual(names(data.result), wanted(['created', ...NAMES]));
			});
			await t.test('a page of search results is full', async () => {
				// Rows the token may not read never take a place on the page.
				const data = await run({ op: 'things.search', limit: 1, sort: { field: 'createdAt', dir: 'asc' }, match: { title: 'created' } });
				assert.equal(did(data) && data.result.length, 1, JSON.stringify(data));
				assert.equal(await reads(data.result[0].id), true);
			});
			await t.test('search over public Things', async () => {
				const data = await run({ op: 'things.search', scope: 'public', schema: key, limit: 50 });
				// Without the schema itself the search stops, so nothing is found.
				assert.deepEqual(did(data) ? names(data.result) : [], await reads(schema.id) ? wanted(['public', 'other']) : []);
			});
			await t.test('get, update and delete', async () => {
				for (const [name, id] of Object.entries(things)) assert.equal(did(await run({ op: 'things.get', id })), readable[name], `get ${name}`);
				for (const name of NAMES) {
					const id = (await row(owner, 'spare', AUDIENCES[name])).id, allowed = readable[name] && !flags.onlyCreatedThings;
					assert.equal(did(await run({ op: 'things.update', id, values: { title: 'changed' } })), allowed, `update ${name}`);
					assert.equal(did(await run({ op: 'things.delete', id })), allowed, `delete ${name}`);
				}
			});
			await t.test('each and actions.invoke', async () => {
				const child = (await program([{ op: 'things.get', id: '$input.id' }, { op: 'return', value: '$step.1.crystal.title' }], [{ name: 'id', type: 'text' }])).id;
				for (const [name, id] of Object.entries(things)) {
					assert.equal(did(await run({ op: 'actions.invoke', action: child, inputs: { id } })), readable[name], `invoke ${name}`);
					assert.equal(did(await run({ op: 'each', list: [id], action: child, inputs: { id: '$item' } })), readable[name], `each ${name}`);
				}
			});
			await t.test('the token’s own Things still work', async () => {
				const data = await run({ op: 'things.search', schema: mine.id, limit: 5 }, { op: 'things.update', id: things.created, values: { title: 'created' } });
				assert.equal(did(data), true, JSON.stringify(data));
			});
			for (const name of NAMES) await t.test(`a ${name} schema by name`, async () => {
				const known = await run({ op: 'things.search', schema: `${key}-${name}`, limit: 5 }), unknown = await run({ op: 'things.search', schema: `${key}-absent`, limit: 5 });
				assert.equal(did(unknown), false);
				assert.equal(did(known), await reads(schemas[name].id), JSON.stringify(known));
			});
			await t.test('ensure with matchFields', async () => {
				const ensure = (title: string) => run({ op: 'things.ensure', schema: mine.id, key: title, values: { title }, matchFields: ['title'] });
				const absent = await ensure('ensure-absent');
				for (const name of NAMES) {
					const title = `ensure-${name}`, existing = await row(owner, title, AUDIENCES[name], mine), may = await reads(existing.id);
					const data = await ensure(title);
					assert.equal(did(data) && data.result.id === existing.id, may, `${name}: ${JSON.stringify(data)}`);
					// A row the token may not read answers like a row that does not exist.
					if (!may) assert.deepEqual([did(data), data.error], [did(absent), absent.error], name);
				}
			});
			await t.test('the list of runs is not for tokens', async () => {
				assert.equal((await request('/api/v1/actions/runs', 'GET', undefined, token)).status, 401);
			});
			await t.test('a shared page', async () => {
				for (const name of NAMES) {
					const run = await start({ action: actions.private.id, sharedRoot: pages[name].id });
					assert.equal(did(run.data), await reads(pages[name].id), `run ${name}: ${run.status}`);
					// The page read model takes no token: it answers as signed out.
					const page = await request(`/api/v1/webpages/resolve?id=${pages[name].id}`, 'GET', undefined, token), signedOut = await request(`/api/v1/webpages/resolve?id=${pages[name].id}`, 'GET', undefined, {});
					assert.deepEqual([page.status, page.data.ok], [signedOut.status, signedOut.data.ok], `resolve ${name}`);
				}
			});
			for (const name of NAMES) {
				const may = await reads(actions[name].id), ran = async (body: Json) => did((await start(body)).data);
				await t.test(`the owner’s ${name} Action by id`, async () => {
					assert.equal(await ran({ action: actions[name].id }), may);
					assert.equal(did(await run({ op: 'actions.invoke', action: actions[name].id, inputs: {} })), may);
				});
				await t.test(`the owner’s ${name} Action from a control`, may ? {} : RULING, async () => assert.equal(await ran({ action: actions[name].id, source: 'component' }), may));
				await t.test(`the owner’s ${name} Action by key`, may ? {} : RULING, async () => {
					assert.equal(await ran({ action: `${key}-${name}` }), may);
					assert.equal(did(await run({ op: 'actions.invoke', action: `${key}-${name}`, inputs: {} })), may);
				});
			}
		});
	}
});
