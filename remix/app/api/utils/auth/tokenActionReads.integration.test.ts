import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AGENT_TOKEN_PRESETS } from '../agents/tokenRequestCore';
import { waitToRetry } from '../../../tests/waitToRetry';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';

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
		await waitToRetry(response);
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

test('an Action reads what its access token reads', { skip: !base }, async (t) => {
	const owner = await signUp(), other = await signUp(), key = `reads-${randomUUID().slice(0, 8)}`;
	const titled = [{ name: 'title', type: 'string' }];
	const schema = await save(owner, 'schema', { name: key, fields: titled }, AUDIENCES.public);
	const row = (auth: Auth, title: string, acl: string[], of: Json = schema) => save(auth, 'data', { schema: of.crystal.name, schemaId: of.id, title }, acl);
	const page = (await save(owner, 'webpage', { name: 'Home', blocks: [] }, AUDIENCES.private)).id;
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

			// Every program below is the token's own Action. The owner writes its steps,
			// because a token cannot save a name that it cannot read.
			let count = 0;
			const program = async (steps: Json[], inputs: Json[] = []) => {
				const uses = new Set(steps.map((step) => ({ 'things.search': 'things.read', 'things.get': 'things.read', 'things.update': 'things.update', 'things.delete': 'things.delete', 'things.ensure': 'things.create', each: 'actions.invoke', 'actions.invoke': 'actions.invoke' } as Record<string, string>)[step.op]).filter(Boolean));
				if (uses.has('things.create')) uses.add('things.read');
				const own = await save(token, 'action', { name: 'Own', actionKey: `${tag}-${++count}`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'empty' }] }, acl);
				const written = await request('/api/v1/things', 'PATCH', { id: own.id, crystal: { inputs, capabilities: [...uses].map((capability) => ({ capability, ...(capability === 'actions.invoke' ? { actions: steps.map((step) => step.action).filter(Boolean) } : {}) })), steps } }, owner);
				assert.equal(written.data.ok, true, JSON.stringify(written.data));
				// The token wrote it first, so the owner approves the whole program.
				const [{ id, hash }] = (await request(`/api/v1/things/review?ids=${own.id}`, 'GET', undefined, owner)).data.documents;
				const approved = await request('/api/v1/things/review', 'POST', { documents: [{ id, hash }] }, { ...owner, Origin: new URL(base!).origin, [OWNER_EDIT_HEADER]: await usedPartsHash([{ id, hash }]) });
				assert.equal(approved.data.ok, true, JSON.stringify(approved.data));
				return own;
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
				const may = await reads(schemas[name].id);
				assert.equal(did(known), may, JSON.stringify(known));
				if (!may) assert.equal(String(known.error).replace(`${key}-${name}`, ''), String(unknown.error).replace(`${key}-absent`, ''));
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
			await t.test('ensure with a key', async () => {
				const action = (await program([{ op: 'things.ensure', schema: mine.id, key: '$input.key', values: { title: 'kept' } }, { op: 'return', value: '$step.1' }], [{ name: 'key', type: 'text' }])).id;
				const ensure = async (value: string, auth: Auth = token) => (await request('/api/v1/actions/run', 'POST', { action, inputs: { key: value } }, auth)).data;
				const existing = await ensure('common', owner), may = await reads(existing.result.id);
				const [first, absent] = [await ensure('common'), await ensure('absent')];
				assert.deepEqual([did(first), first.error, Object.keys(first.result || {}).sort()], [did(absent), absent.error, Object.keys(absent.result || {}).sort()]);
				if (!did(first)) return;
				assert.equal(first.result.id === existing.result.id, may);
				assert.equal(await reads(first.result.id), true);
				assert.equal((await ensure('common')).result.id, first.result.id, 'the second run returns the same row');
				assert.equal((await ensure('common', owner)).result.id, existing.result.id, 'the owner keeps the first row');
				await ensure('race', owner);
				const raced = await Promise.all(Array.from({ length: 4 }, () => ensure('race')));
				assert.equal(new Set(raced.map((data) => data.result?.id)).size, 1, JSON.stringify(raced.map((data) => data.error)));
			});
			await t.test('export takes no token', async () => {
				for (const name of NAMES) {
					const [withToken, signedOut] = [await request('/api/v1/things/export', 'POST', { ids: [things[name]] }, token), await request('/api/v1/things/export', 'POST', { ids: [things[name]] }, {})];
					assert.deepEqual([withToken.status, withToken.data.ok, withToken.data.error], [signedOut.status, signedOut.data.ok, signedOut.data.error], name);
					assert.equal(withToken.data.ok === true, name !== 'private', JSON.stringify(withToken.data));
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
			for (const name of NAMES) await t.test(`the owner’s ${name} Action`, async () => {
				const may = await reads(actions[name].id), id = actions[name].id, byKey = `${key}-${name}`;
				// One refusal, whether the Action is unreadable or does not exist.
				const same = async (known: Json, absent: Json, ref: string, none: string) => {
					const [one, two] = [await start({ ...known }), await start({ ...absent })];
					assert.equal(did(one.data), may, JSON.stringify(one.data));
					if (!may) assert.deepEqual([one.status, String(one.data.error).replace(ref, '')], [two.status, String(two.data.error).replace(none, '')]);
				};
				const none = randomUUID();
				await same({ action: id }, { action: none }, id, none);
				await same({ action: byKey }, { action: `${key}-absent` }, byKey, `${key}-absent`);
				await same({ action: id, source: 'component', page }, { action: none, source: 'component', page }, id, none);
				await same({ action: byKey, source: 'component', page }, { action: `${key}-absent`, source: 'component', page }, byKey, `${key}-absent`);
				for (const ref of [id, byKey]) assert.equal(did(await run({ op: 'actions.invoke', action: ref, inputs: {} })), may, `invoke ${ref}`);
			});
			await t.test('the token’s own Action by id, by key and from a control', async () => {
				const own = await program([{ op: 'return', value: 'own' }]);
				for (const action of [own.id, own.crystal.actionKey]) for (const source of [undefined, 'component']) assert.equal((await start({ action, source, ...(source ? { page } : {}) })).data.result, 'own', `${action} ${source}`);
			});
		});
	}

	const mint = async (body: Json) => {
		const { data } = await request('/api/v1/tokens', 'POST', { name: 'Reads', expiresInMs: 3_600_000, ...body }, owner);
		assert.ok(data.token, JSON.stringify(data));
		return { auth: { Authorization: `Bearer ${data.token}` }, id: data.tokenInfo.id as string };
	};
	const grant = async (thing: Json, tokens: { id: string }[]) => {
		const { data } = await request('/api/v1/things', 'PATCH', { id: thing.id, tokenAcl: tokens.map(({ id }) => `tt:token/${id}`) }, owner);
		assert.equal(data.ok, true, JSON.stringify(data));
	};
	const runs = async (body: Json, auth: Auth) => (await request('/api/v1/actions/run', 'POST', body, auth)).data;

	await t.test('two tokens keep a row each', async () => {
		const tokens = [await mint({ scopes: ['things', 'actions.run'], sandboxReads: true }), await mint({ scopes: ['things', 'actions.run'], sandboxReads: true })];
		const action = await save(owner, 'action', { name: 'Ensure', actionKey: `${key}-ensure`, version: 1, capabilities: [{ capability: 'things.read' }, { capability: 'things.create' }], steps: [{ op: 'things.ensure', schema: schema.id, key: 'one', values: { title: 'one' } }, { op: 'return', value: '$step.1.id' }] }, AUDIENCES.private);
		await grant(action, tokens); await grant(schema, tokens);
		const ids = [];
		for (const round of [0, 1]) for (const [index, { auth }] of tokens.entries()) {
			const data = await runs({ action: action.id }, auth);
			assert.equal(data.status, 'ok', JSON.stringify(data));
			ids.push(data.result);
			assert.equal(data.result, ids[index], `round ${round}`);
		}
		assert.notEqual(ids[0], ids[1]);
	});
	await t.test('an Action and its schema are shared separately', async () => {
		const token = await mint({ scopes: ['things', 'actions.run'], sandboxReads: true });
		const action = await save(owner, 'action', { name: 'List', actionKey: `${key}-list`, version: 1, capabilities: [{ capability: 'things.read' }], steps: [{ op: 'things.search', schema: schemas.private.crystal.name }, { op: 'return', value: 'listed' }] }, AUDIENCES.private);
		await grant(action, [token]);
		const alone = await runs({ action: action.id }, token.auth);
		assert.deepEqual([alone.status, /Schema ".*" was not found/.test(String(alone.error))], ['error', true], JSON.stringify(alone));
		await grant(schemas.private, [token]);
		assert.equal((await runs({ action: action.id }, token.auth)).result, 'listed');
	});
	await t.test('ensure still stops at a readable row that does not fit', async () => {
		const { auth } = await mint({ scopes: ['things', 'actions.run'], visibility: 'private' });
		const other = await save(owner, 'schema', { name: `${key}-other`, fields: titled }, AUDIENCES.private);
		const crystal = (of: Json) => ({ name: 'Fit', actionKey: `${key}-fit`, version: 1, capabilities: [{ capability: 'things.read' }, { capability: 'things.create' }], steps: [{ op: 'things.ensure', schema: of.id, key: 'fit', values: { title: 'x' } }] });
		const action = await save(owner, 'action', crystal(schemas.private), AUDIENCES.private);
		assert.equal((await runs({ action: action.id }, owner)).status, 'ok');
		assert.equal((await request('/api/v1/things', 'PATCH', { id: action.id, crystal: crystal(other) }, owner)).data.ok, true);
		assert.match(String((await runs({ action: action.id }, auth)).error), /unavailable or incompatible/);
	});
	await t.test('agent presets with the Run actions permission added', async (t) => {
		for (const preset of AGENT_TOKEN_PRESETS) await t.test(preset.id, async () => {
			assert.equal(preset.scopes.includes('actions.run'), false, 'the owner adds actions.run by hand');
			const token = await mint({ scopes: [...preset.scopes, 'actions.run'], onlyCreatedThings: preset.onlyCreatedThings, sandboxReads: preset.sandboxReads });
			const picked = await save(owner, 'action', { name: 'Picked', actionKey: `${key}-picked-${preset.id}`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'picked' }] }, AUDIENCES.private);
			if (preset.needsThings) await grant(picked, [token]);
			const expected = preset.sandboxReads && !preset.needsThings ? undefined : 'picked';
			for (const body of [{ action: picked.id }, { action: picked.crystal.actionKey }, { action: picked.id, source: 'component', page }]) assert.equal((await runs(body, token.auth)).result ?? undefined, expected, JSON.stringify(body));
		});
	});
	await t.test('a run neither returns nor stores a Vault value', async (t) => {
		const value = `synthetic-${randomUUID()}`;
		const saved = await request('/api/v1/lopu/vault', 'POST', { action: 'save-secret', name: 'Synthetic', key: 'SYNTHETIC', value }, owner);
		if (!saved.data.entry) return t.skip('Vault is not configured on this stack');
		const { auth } = await mint({ scopes: ['things', 'actions.run'], onlyCreatedThings: true, sandboxReads: true });
		// The query is too long on purpose, so the step stops before any provider call.
		const action = await save(auth, 'action', { name: 'Lookup', actionKey: `${key}-lookup`, version: 1, inputs: [{ name: 'q', type: 'text' }], capabilities: [{ capability: 'lookup', providers: ['google-geocoding'] }], steps: [{ op: 'lookup', provider: 'google-geocoding', credentialId: saved.data.entry.id, query: '$input.q' }, { op: 'return', value: '$step.1' }] }, AUDIENCES.private);
		const data = await runs({ action: action.id, inputs: { q: 'x'.repeat(501) } }, auth);
		assert.equal(data.status, 'error', JSON.stringify(data));
		const stored = await request(`/api/v1/actions/runs?action=${action.id}`, 'GET', undefined, owner);
		assert.equal(stored.data.runs.length, 1);
		assert.equal(JSON.stringify([data, stored.data]).includes(value), false);
	});
});
