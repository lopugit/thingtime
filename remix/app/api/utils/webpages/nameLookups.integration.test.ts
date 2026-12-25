import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ALL_SUITES } from '../../../schemas/appSuites/index';
import { materializeSuite } from '../../../schemas/behaviourSuites';
import { waitToRetry } from '../../../tests/waitToRetry';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';

// A stored reference is an id or a name. Which Thing it means: one with that id
// of the same owner or of Thingtime, then the name, then an id of anybody. Needs a
// disposable stack: TT_SHARED_TEST_URL. The built-in pages also need
// TT_SHARED_ADMIN_COOKIE, an administrator of that stack.
const base = process.env.TT_SHARED_TEST_URL, admin = process.env.TT_SHARED_ADMIN_COOKIE;
type Json = Record<string, any>;
type Auth = Record<string, string>;

const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, data: text.startsWith('{') ? JSON.parse(text) : {} };
		await waitToRetry(response);
	}
};
const signUp = async (): Promise<{ auth: Auth; username: string }> => {
	const username = `looks${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { auth: { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') }, username };
};
const create = (auth: Auth, kind: string, crystal: Json, acl: string[], more: Json = {}) => request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl, ...more }, auth);
const save = async (...args: Parameters<typeof create>): Promise<Json> => {
	const { data } = await create(...args);
	assert.ok(data.thing, `${args[1]}: ${JSON.stringify(data)}`);
	return data.thing;
};
const patch = (auth: Auth, id: string, crystal: Json, more: Json = {}) => request('/api/v1/things', 'PATCH', { id, crystal, ...more }, auth);
const run = async (auth: Auth, action: string, more: Json = {}) => (await request('/api/v1/actions/run', 'POST', { action, inputs: {}, ...more }, auth)).data;
const resolve = async (query: string, auth: Auth = {}): Promise<Json> => (await request(`/api/v1/webpages/resolve?${query}`, 'GET', undefined, auth)).data;

const PRIVATE = ['tt:user'], PUBLIC = ['tt:all'];
const field = { action: 'actionKey', component: 'componentKey', webpage: 'pageKey', schema: 'name' } as const;
type Kind = keyof typeof field;
const KINDS = Object.keys(field) as Kind[];

const garden = materializeSuite(ALL_SUITES.find(({ key }) => key === 'garden')!, 'own');
const parts: [Kind, unknown][] = [['schema', garden.schemas[0].crystal.name], ['component', garden.components[0].crystal.componentKey], ['action', garden.actions[0].crystal.actionKey]];

test('what a stored reference means', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const { auth: owner } = await signUp(), { auth: other, username: otherName } = await signUp(), { auth: visitor } = await signUp();
	const key = `look-${randomUUID().slice(0, 8)}`;
	let made = 0;
	const next = () => `${key}-${++made}`;
	const button = (action: string): Json => ({ id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': action } });
	const crystal = (kind: Kind, name: string, value = 'owner', version = 1): Json => {
		if (kind === 'action') return { name: value, actionKey: name, version, capabilities: [], steps: [{ op: 'return', value }] };
		if (kind === 'component') return { name: value, componentKey: name, version, render: { tag: 'p', children: [value] } };
		if (kind === 'webpage') return { name: value, pageKey: name, blocks: [] };
		return { name, description: value, fields: [{ name: 'title', type: 'string' }] };
	};
	const chosen = (id: string, kind: Kind, value: string): Json => ({ id, thingtime: [kind], crystal: crystal(kind, next(), value), acl: PUBLIC });
	const withId = (auth: Auth, id: string, kind: Kind, value: string) => request('/api/v1/things', 'PUT', chosen(id, kind, value), auth);
	const adding = (name: string) => ({ name: 'Add', actionKey: next(), version: 1, capabilities: [{ capability: 'things.create', schemas: [name] }], steps: [{ op: 'things.create', schema: name, values: { title: 'x' } }] });
	const calling = (name: string) => ({ name: 'Call', actionKey: next(), version: 1, capabilities: [{ capability: 'actions.invoke', actions: [name] }], steps: [{ op: 'actions.invoke', action: name }, { op: 'return', value: '$step.1' }] });
	const pageWith = (...blocks: Json[]) => save(owner, 'webpage', { name: 'P', blocks }, PUBLIC);
	const partOf = async (page: string, name: string, auth: Auth) => (await resolve(`id=${page}`, auth)).refs?.[name];
	const pageOf = async (name: string, auth: Auth) => (await resolve(`id=${name}`, auth)).page?.id;
	const schemaOf = async (auth: Auth, action: string) => {
		const { trace } = await run(auth, action);
		return trace?.[0]?.target && (await request(`/api/v1/things?id=${trace[0].target}`, 'GET', undefined, auth)).data.thing?.crystal.schemaId;
	};

	// Every place that follows a stored reference. Each answers with the id of
	// the Thing it used, or with the text that the Action returned.
	type Place = { name: string; kind: Kind; ask: (ref: string) => Promise<unknown> };
	const everybody: [string, Auth][] = [['its owner', owner], ['another person', visitor], ['a signed-out reader', {}]];
	const places: Place[] = [
		{ name: 'an Action that its owner runs', kind: 'action', ask: async (ref) => (await run(owner, ref)).result },
		{ name: 'an Action that another Action calls', kind: 'action', ask: async (ref) => (await run(owner, (await save(owner, 'action', calling(ref), PRIVATE)).id)).result },
		{ name: 'an Action that its owner presses', kind: 'action', ask: async (ref) => (await run(owner, ref, { source: 'component', page: (await pageWith(button(ref))).id })).result },
		...everybody.slice(1).map(([who, auth]): Place => ({ name: `an Action on a shared page, for ${who}`, kind: 'action', ask: async (ref) => (await run(auth, ref, { sharedRoot: (await pageWith(button(ref))).id })).result })),
		{ name: 'a schema in an Action', kind: 'schema', ask: async (ref) => schemaOf(owner, (await save(owner, 'action', adding(ref), PRIVATE)).id) },
		...everybody.map(([who, auth]): Place => ({ name: `a Component on a page, for ${who}`, kind: 'component', ask: async (ref) => partOf((await pageWith({ id: 'part', type: 'component', component: ref })).id, ref, auth) })),
		...everybody.map(([who, auth]): Place => ({ name: `a page, for ${who}`, kind: 'webpage', ask: (ref) => pageOf(ref, auth) }))
	];
	const answer = (kind: Kind, thing: Json, value = 'owner') => (kind === 'action' ? value : thing.id);

	await t.test('a name', async (t) => {
		for (const { name, kind, ask } of places) await t.test(name, async () => {
			const ref = next(), own = await save(owner, kind, crystal(kind, ref), PUBLIC);
			assert.equal(await ask(ref), answer(kind, own));
		});
	});

	await t.test('the id of a Thing of another person', async (t) => {
		for (const { name, kind, ask } of places) await t.test(name, async () => {
			const theirs = await save(other, kind, crystal(kind, next(), 'other'), PUBLIC);
			// Somebody else's Action in an own one runs after the owner approved it.
			if (name.endsWith('calls')) {
				assert.equal(await ask(theirs.id), undefined, 'before');
				const [{ id, hash }] = (await request(`/api/v1/things/review?ids=${theirs.id}`, 'GET', undefined, owner)).data.documents;
				const { status } = await request('/api/v1/things/review', 'POST', { documents: [{ id, hash }] }, { ...owner, Origin: new URL(base!).origin, [OWNER_EDIT_HEADER]: await usedPartsHash([{ id, hash }]) });
				assert.equal(status, 200);
			}
			// A press runs only one's own Actions.
			assert.equal(await ask(theirs.id), name.endsWith('presses') ? undefined : answer(kind, theirs, 'other'));
		});
	});

	await t.test('a name that is also the id of a Thing of another person', async (t) => {
		for (const { name, kind, ask } of places) for (const other_ of KINDS) await t.test(`${name}; the other Thing is of kind ${other_}`, async () => {
			const ref = next(), made = await withId(other, ref, other_, 'other');
			assert.equal(made.status, 201, JSON.stringify(made.data));
			const own = await save(owner, kind, crystal(kind, ref), PUBLIC);
			// A link by id keeps working, so only the owner of the name gets the page by name.
			const byId = kind === 'webpage' && other_ === kind && name !== 'a page, for its owner';
			assert.equal(await ask(ref), byId ? ref : answer(kind, own));
		});
	});

	await t.test('a part of another person cannot change what a control of the page runs', async () => {
		const ref = next(), theirs = next();
		assert.equal((await withId(other, ref, 'action', 'other')).status, 201);
		await patch(other, ref, { actionKey: theirs });
		const card = await save(other, 'component', { ...crystal('component', next(), 'other'), render: { tag: 'button', ttAction: theirs, children: ['x'] } }, PUBLIC);
		await save(owner, 'action', crystal('action', ref), PRIVATE);
		for (const blocks of [[button(ref), { id: 'part', type: 'component', component: card.id }], [{ id: 'part', type: 'component', component: card.id }, button(ref)]]) {
			const page = await pageWith(...blocks);
			assert.equal((await run(visitor, ref, { sharedRoot: page.id })).result, 'owner');
			assert.equal((await run(visitor, theirs, { sharedRoot: page.id })).result, 'other');
		}
	});

	await t.test('an editor of a shared page adds a reference', async () => {
		const ref = next(), acl = ['tt:custom', `tt:user/${otherName}/write`];
		await withId(other, ref, 'action', 'other');
		await save(owner, 'action', crystal('action', ref), PRIVATE);
		const page = await save(owner, 'webpage', { name: 'P', blocks: [] }, acl);
		assert.equal((await patch(other, page.id, { blocks: [button(ref)] })).status, 403);
	});

	await t.test('a name whose Thing this reader may not use', async (t) => {
		const { auth: maker } = await signUp();
		const readers = everybody.slice(1);
		// Its Action is an argument of the page, which gives no access to private Things.
		const part = (await save(maker, 'component', { ...crystal('component', next()), render: { tag: 'button', ttAction: '{chosen}', children: ['Go'] } }, PUBLIC)).id;
		const partWith = (chosen: string) => pageWith({ id: 'part', type: 'component', component: part, args: { chosen } });
		for (const [whose, holder] of [['the author of the part', maker], ['the owner of the page', owner]] as const) await t.test(`a private Action of ${whose}`, async () => {
			const ref = next();
			assert.equal((await withId(other, ref, 'action', 'other')).status, 201);
			assert.equal((await run(visitor, ref, { sharedRoot: (await partWith(ref)).id })).result, 'other', 'nobody holds the name yet');
			await save(holder, 'action', crystal('action', ref), PRIVATE);
			const page = await partWith(ref);
			for (const [who, auth] of readers) assert.equal((await run(auth, ref, { sharedRoot: page.id })).result, undefined, who);
		});
		await t.test('a private Component that an editor of the page adds', async () => {
			const ref = next();
			await withId(other, ref, 'component', 'other');
			await save(owner, 'component', crystal('component', ref), PRIVATE);
			const page = await save(owner, 'webpage', { name: 'P', blocks: [] }, ['tt:custom', `tt:user/${otherName}/write`]);
			assert.equal((await patch(other, page.id, { blocks: [{ id: 'part', type: 'component', component: ref }] })).status, 403);
		});
		await t.test('held content', { skip: !admin && 'Set TT_SHARED_ADMIN_COOKIE' }, async (t) => {
			const hold = async (id: string) => assert.equal((await request('/api/v1/admin/moderation', 'POST', { action: 'review', attachmentId: id, verdict: 'block', targetKind: 'text' }, { Cookie: admin! })).status, 200);
			for (const kind of ['component', 'action'] as const) await t.test(kind, async () => {
				const ref = next();
				await withId(other, ref, kind, 'other');
				await hold((await save(owner, kind, crystal(kind, ref), PUBLIC)).id);
				for (const place of places.filter(({ name, kind: of }) => of === kind && !/its owner|another Action/.test(name))) assert.ok([undefined, null].includes(await place.ask(ref) as any), place.name);
			});
		});
	});

	await t.test('a name whose Thing a token may not read', async (t) => {
		const minted = await request('/api/v1/tokens', 'POST', { name: 'Public', scopes: ['things', 'actions.run'], expiresInMs: 3_600_000, visibility: 'public' }, owner);
		assert.ok(minted.data.token, JSON.stringify(minted.data));
		const token = { Authorization: `Bearer ${minted.data.token}` };
		const ask = async (action: string) => (await request('/api/v1/actions/run', 'POST', { action, inputs: {} }, token));
		await t.test('an Action', async () => {
			const ref = next(), missing = next();
			await withId(other, ref, 'action', 'other');
			assert.equal((await ask(ref)).data.result, 'other', 'nobody holds the name yet');
			await save(owner, 'action', crystal('action', ref), PRIVATE);
			const answer = await ask(ref);
			assert.equal(answer.status, 404);
			assert.equal(JSON.stringify(answer).split(ref).join(missing), JSON.stringify(await ask(missing)));
			assert.equal((await request(`/api/v1/actions/runs?action=${ref}`, 'GET', undefined, owner)).data.runs.length, 1, 'nothing ran since');
		});
		await t.test('a schema in an Action', async () => {
			const ref = next(), missing = next();
			await withId(other, ref, 'schema', 'other');
			await save(owner, 'schema', crystal('schema', ref), PRIVATE);
			const told = async (name: string) => {
				const { data } = await ask((await save(owner, 'action', adding(name), PUBLIC)).id);
				assert.equal(data.status, 'error');
				return data.error.split(name).join('NAME');
			};
			assert.equal(await told(ref), await told(missing));
		});
	});

	await t.test('one\'s own Action as an argument of another person\'s part', async () => {
		const part = (await save(other, 'component', { ...crystal('component', next()), render: { tag: 'button', ttAction: '{chosen}', children: ['Go'] } }, PUBLIC)).id;
		const ref = next();
		assert.equal((await request('/api/v1/things', 'PUT', { id: ref, thingtime: ['action'], crystal: crystal('action', ref), acl: PUBLIC }, owner)).status, 201);
		const page = await pageWith({ id: 'part', type: 'component', component: part, args: { chosen: ref } });
		for (const [who, auth] of everybody) assert.equal((await run(auth, ref, { sharedRoot: page.id })).result, 'owner', who);
		assert.equal((await run(owner, ref, { source: 'component', page: (await pageWith()).id })).result, 'owner');
		assert.deepEqual((await run(owner, ref, { source: 'component', page: page.id })).review?.documents, [part], 'its owner reviews the part first');
	});

	await t.test('the id of a page that another person uses as a key', async () => {
		const id = next();
		assert.equal((await withId(owner, id, 'webpage', 'owner')).status, 201);
		await save(other, 'webpage', crystal('webpage', id, 'other'), PUBLIC);
		for (const [who, auth] of everybody) assert.equal(await pageOf(id, auth), id, who);
	});

	await t.test('the id of a new Thing', async (t) => {
		const send: Record<string, (thing: Json) => Promise<{ status: number; data: any }>> = {
			PUT: (thing) => request('/api/v1/things', 'PUT', thing, other),
			POST: ({ id, ...thing }) => request('/api/v1/things', 'POST', { ...thing, shareId: id }, other)
		};
		for (const kind of KINDS) for (const [way, create] of Object.entries(send)) await t.test(`${kind}, ${way}`, async () => {
			const open = next(), closed = next();
			await save(owner, kind, crystal(kind, open), PUBLIC);
			await save(owner, kind, crystal(kind, closed), PRIVATE);
			const refused = await create(chosen(open, kind, 'other'));
			assert.equal(refused.status, 409, 'a name of a public Thing of another person');
			assert.match(refused.data.error, /Choose another id/);
			assert.ok((await create(chosen(closed, kind, 'other'))).status < 300, 'a private Thing is not revealed');
			for (const free of [next(), randomUUID()]) assert.ok((await create(chosen(free, kind, 'other'))).status < 300, free);
			const another = KINDS.find((entry) => entry !== kind)!;
			const second = next();
			await save(owner, kind, crystal(kind, second), PUBLIC);
			assert.ok((await create(chosen(second, another, 'other'))).status < 300, 'a name of another kind');
		});
		await t.test('a name of one\'s own', async () => {
			for (const kind of KINDS) {
				const mine = next();
				await save(owner, kind, crystal(kind, mine), PUBLIC);
				assert.equal((await withId(owner, mine, kind, 'owner')).status, 201);
				assert.equal((await withId(owner, mine, kind, 'owner')).status, 200, 'saved again');
			}
		});
		// A page of an app, the page on every screen, an app and a part of each kind.
		for (const [kind, name] of [['webpage', 'garden'], ['webpage', 'thingtime-drawer'], ['webpage', 'site-global'], ['webpage', 'pokeworld-pokedex'], ...parts] as [Kind, string][])
			await t.test(`the built-in ${kind} ${name}`, async () => {
				for (const create of Object.values(send)) assert.equal((await create(chosen(name, kind, 'other'))).status, 409);
			});
	});

	await t.test('built-in pages', { skip: !admin && 'Set TT_SHARED_ADMIN_COOKIE' }, async (t) => {
		for (const path of ['seed', 'seed-demos']) assert.equal((await request(`/api/v1/admin/webpages/${path}`, 'POST', {}, { Cookie: admin! })).status, 200, path);
		for (const pageKey of ['garden', 'thingtime-drawer', 'pokeworld-pokedex']) await t.test(pageKey, async () => {
			const refs = Object.entries((await resolve(`id=webpage-${pageKey}`)).refs || {}) as [string, string][];
			for (const [, auth] of everybody) {
				const shown = await resolve(`id=${pageKey}`, auth);
				assert.equal(shown.page?.id, `webpage-${pageKey}`);
				assert.deepEqual(shown.refs, Object.fromEntries(refs));
			}
			for (const [ref, id] of refs) if (ref !== id) assert.equal((await withId(other, ref, 'component', 'other')).status, 409, ref);
		});
	});
});
