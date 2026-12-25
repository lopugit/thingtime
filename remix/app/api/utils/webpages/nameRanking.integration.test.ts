import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { ALL_SUITES } from '../../../schemas/appSuites/index';
import { materializeSuite } from '../../../schemas/behaviourSuites';
import { waitToRetry } from '../../../tests/waitToRetry';

// Which of several Things of one owner answers to a name they share: one that a
// limited credential made gives way to any other, then the version, then the
// newest. Needs a disposable stack, TT_SHARED_TEST_URL, and its database,
// TT_SHARED_TEST_MONGO, for names that a limited credential cannot save.
const base = process.env.TT_SHARED_TEST_URL, mongo = process.env.TT_SHARED_TEST_MONGO;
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
	const username = `ranks${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { auth: { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') }, username };
};
const create = (auth: Auth, kind: string, crystal: Json, acl?: string[], more: Json = {}) => request('/api/v1/things', 'POST', { thingtime: [kind], crystal, ...(acl ? { acl } : {}), ...more }, auth);
const save = async (...args: Parameters<typeof create>): Promise<Json> => {
	const { data } = await create(...args);
	assert.ok(data.thing, `${args[1]}: ${JSON.stringify(data)}`);
	return data.thing;
};
const patch = (auth: Auth, id: string, crystal: Json) => request('/api/v1/things', 'PATCH', { id, crystal }, auth);
const mint = async (auth: Auth, limits: Json, scopes = ['things', 'actions.run']): Promise<Auth> => {
	const { data } = await request('/api/v1/tokens', 'POST', { name: 'Ranking', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { Authorization: `Bearer ${data.token}` };
};
const run = async (auth: Auth, action: string, more: Json = {}) => (await request('/api/v1/actions/run', 'POST', { action, inputs: {}, ...more }, auth)).data;
const resolve = async (query: string, auth: Auth = {}): Promise<Json> => (await request(`/api/v1/webpages/resolve?${query}`, 'GET', undefined, auth)).data;

const PRIVATE = ['tt:user'], PUBLIC = ['tt:all'];
type Kind = 'action' | 'component' | 'webpage' | 'schema';

test('the Thing that answers to a name that several hold', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const { auth: owner } = await signUp(), { auth: visitor, username: editorName } = await signUp(), editor = visitor;
	const key = `rank-${randomUUID().slice(0, 8)}`;
	let made = 0;
	const next = () => `${key}-${++made}`;
	const button = (action: string): Json => ({ id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': action } });
	// Each Action answers with its own `value`, so that it can be told apart.
	const crystal = (kind: Kind, name: string, value: string, version = 1): Json => {
		if (kind === 'action') return { name: value, actionKey: name, version, capabilities: [], steps: [{ op: 'return', value }] };
		if (kind === 'component') return { name: value, componentKey: name, version, render: { tag: 'p', children: [value] } };
		if (kind === 'webpage') return { name: value, pageKey: name, version, blocks: [] };
		return { name, description: value, fields: [{ name: 'title', type: 'string' }] };
	};
	const adding = (name: string) => ({ name: 'Add', actionKey: next(), version: 1, capabilities: [{ capability: 'things.create', schemas: [name] }], steps: [{ op: 'things.create', schema: name, values: { title: 'x' }, as: 'row' }] });
	const calling = (name: string) => ({ name: 'Call', actionKey: next(), version: 1, capabilities: [{ capability: 'actions.invoke', actions: [name] }], steps: [{ op: 'actions.invoke', action: name }, { op: 'return', value: '$step.1' }] });
	const schemaUsed = async (auth: Auth, action: string, more: Json = {}) => {
		const done = await run(auth, action, more);
		assert.ok(done.trace?.[0]?.target, JSON.stringify(done));
		return (await request(`/api/v1/things?id=${done.trace[0].target}`, 'GET', undefined, auth)).data.thing?.crystal.schemaId;
	};

	// Every place that finds a Thing by a name, and the id or the value it used.
	// An Action that a limited credential made waits for its owner, and the refusal names it.
	const usedBy = (answer: Json) => answer.review?.documents[0] ?? answer.result;
	type Place = { name: string; kind: Kind; ask: (name: string) => Promise<unknown>; tells?: 'value' };
	const places: Place[] = [
		{ name: 'an Action, run by key', kind: 'action', tells: 'value', ask: async (name) => usedBy(await run(owner, name)) },
		{ name: 'an Action, called by key from an Action', kind: 'action', tells: 'value', ask: async (name) => usedBy(await run(owner, (await save(owner, 'action', calling(name), PRIVATE)).id)) },
		{ name: 'an Action, pressed on a page of its owner', kind: 'action', tells: 'value', ask: async (name) => {
			const page = await save(owner, 'webpage', { name: 'P', blocks: [button(name)] }, PRIVATE);
			return usedBy(await run(owner, name, { source: 'component', page: page.id }));
		} },
		{ name: 'an Action, pressed by a visitor of a shared page', kind: 'action', tells: 'value', ask: async (name) => {
			const page = await save(owner, 'webpage', { name: 'P', blocks: [button(name)] }, PUBLIC);
			return (await run(visitor, name, { sharedRoot: page.id })).result;
		} },
		{ name: 'a schema in a data step', kind: 'schema', ask: async (name) => schemaUsed(owner, (await save(owner, 'action', adding(name), PRIVATE)).id) },
		...([['its owner', owner], ['a signed-out reader', {}]] as [string, Auth][]).map(([who, auth]): Place => ({ name: `a Component on a page, for ${who}`, kind: 'component', ask: async (name) => {
			const page = await save(owner, 'webpage', { name: 'P', blocks: [{ id: 'part', type: 'component', component: name }] }, PUBLIC);
			return (await resolve(`id=${page.id}`, auth)).refs?.[name];
		} })),
		{ name: 'a Component on a page that also names one by its id', kind: 'component', ask: async (name) => {
			const ids: string[] = (await request('/api/v1/things?thingtime=component&limit=100', 'GET', undefined, owner)).data.things.filter((thing: Json) => thing.crystal.componentKey === name).map((thing: Json) => thing.id);
			const page = await save(owner, 'webpage', { name: 'P', blocks: [name, ...ids].map((component, at) => ({ id: `part-${at}`, type: 'component', component })) }, PRIVATE);
			return (await resolve(`id=${page.id}`, owner)).refs?.[name];
		} },
		{ name: 'a page by key, for its owner', kind: 'webpage', ask: async (name) => (await resolve(`id=${name}`, owner)).page?.id },
		{ name: 'a page by key, for another person', kind: 'webpage', ask: async (name) => (await resolve(`id=${name}`, visitor)).page?.id }
	];
	const uses = async ({ ask, tells, name: place }: Place, name: string, thing: Json, label = place) => {
		const used = await ask(name);
		assert.equal(used, tells && used !== thing.id ? thing.crystal.name : thing.id, label);
	};

	const origin = 'https://ranking.example';
	const { data: app } = await request('/api/v1/apps', 'POST', { name: 'Ranking', origins: [origin] }, owner);
	const { data: grant } = await request('/api/v1/oauth/authorize', 'POST', { clientId: app.app.clientId, origin, scope: 'profile app-data', scopes: ['profile', 'app-data'] }, owner);
	assert.ok(grant.token, JSON.stringify(grant));
	const makers: { name: string; auth: Auth; acl?: string[] }[] = [
		{ name: 'a token with a read limit', auth: await mint(owner, { visibility: 'public' }), acl: PUBLIC },
		{ name: 'a token that changes only what it created', auth: await mint(owner, { onlyCreatedThings: true }), acl: PUBLIC },
		{ name: 'a token that may only create', auth: await mint(owner, {}, ['things.read', 'things.create']), acl: PUBLIC },
		{ name: 'an app with its own data', auth: { Authorization: `Bearer ${grant.token}` } }
	];
	for (const maker of makers) await t.test(maker.name, async (t) => {
		for (const place of places) await t.test(place.name, async () => {
			const name = next(), limited = await save(maker.auth, place.kind, crystal(place.kind, name, 'limited', 9), maker.acl);
			// Another person may not read what an app keeps for this one.
			if (maker.acl) await uses(place, name, limited, 'the only holder');
			const own = await save(owner, place.kind, crystal(place.kind, name, 'own'), PUBLIC);
			await uses(place, name, own, 'the owner saved one later');
			await patch(maker.auth, limited.id, { description: 'again' });
			await uses(place, name, own, 'after another save of the limited one');
		});
	});

	await t.test('an id that is also a name', async (t) => {
		// Found by its id, a Thing that gives way answers after the name.
		for (const maker of makers) await t.test(maker.name, async (t) => {
			for (const place of places.filter(({ name }) => maker.acl || !/visitor|reader|another person/.test(name))) await t.test(place.name, async () => {
				const name = next(), other = next();
				const limited = await save(maker.auth, place.kind, crystal(place.kind, other, 'limited', 9), maker.acl, { shareId: name });
				assert.equal(limited.id, name);
				await uses(place, name, limited, 'nobody holds the name');
				const own = await save(owner, place.kind, crystal(place.kind, next(), 'own'), PUBLIC);
				await uses(place, own.id, own, 'an ordinary id');
				await uses(place, name, limited, 'still nobody holds the name');
				const named = await save(owner, place.kind, crystal(place.kind, name, 'named'), PUBLIC);
				await uses(place, name, named, 'the owner saved one with the name');
				await uses(place, other, limited, 'its own name');
			});
		});
		await t.test('an ordinary id of a limited one', async (t) => {
			for (const place of places) await t.test(place.name, async () => {
				const limited = await save(makers[0].auth, place.kind, crystal(place.kind, next(), 'limited'), PUBLIC);
				await uses(place, limited.id, limited);
			});
		});
		await t.test('only limited ones: the name comes before the id', async (t) => {
			for (const place of places) await t.test(place.name, async () => {
				const name = next();
				await save(makers[0].auth, place.kind, crystal(place.kind, next(), 'by id', 9), PUBLIC, { shareId: name });
				await uses(place, name, await save(makers[0].auth, place.kind, crystal(place.kind, name, 'by name'), PUBLIC));
			});
		});
		await t.test('a page that another person may not open', async () => {
			const name = next(), limited = await save(makers[0].auth, 'webpage', crystal('webpage', next(), 'limited'), PUBLIC, { shareId: name });
			assert.equal((await resolve(`id=${name}`, visitor)).page?.id, limited.id);
			await save(owner, 'webpage', crystal('webpage', name, 'own'), PRIVATE);
			for (const reader of [visitor, {}]) assert.equal((await resolve(`id=${name}`, reader)).page?.id, undefined);
		});
		await t.test('a Component inside another person’s Component', async () => {
			// The page names the id in the args of a Component that somebody else made.
			const name = next(), frame = await save(visitor, 'component', { name: 'Frame', componentKey: next(), version: 1, render: { tag: 'div', children: [{ tag: 'button', ttAction: '{action}', children: ['Go'] }] }, args: [{ name: 'action', type: 'string' }] }, PUBLIC);
			await save(makers[0].auth, 'action', crystal('action', next(), 'limited'), PUBLIC, { shareId: name });
			const page = await save(owner, 'webpage', { name: 'P', blocks: [{ id: 'frame', type: 'component', component: frame.id, args: { action: name } }] }, PUBLIC);
			const { auth: guest } = await signUp(), press = async () => (await run(guest, name, { sharedRoot: page.id })).result;
			assert.equal(await press(), 'limited');
			await save(owner, 'action', crystal('action', name, 'own'), PUBLIC);
			assert.notEqual(await press(), 'limited');
		});
	});

	await t.test('a name that the owner took first', async (t) => {
		// A token may add another holder when it may change the owner's.
		const token = makers[0].auth;
		for (const place of places) await t.test(place.name, async () => {
			const name = next(), own = await save(owner, place.kind, crystal(place.kind, name, 'own'), PUBLIC);
			const limited = await save(token, place.kind, crystal(place.kind, name, 'limited', 9), PUBLIC);
			await uses(place, name, own);
			assert.equal((await patch(token, limited.id, { description: 'again' })).status, 200);
			await uses(place, name, own, 'after another save of the limited one');
		});
	});

	await t.test('two that the same token made', async (t) => {
		for (const place of places) await t.test(place.name, async () => {
			const name = next();
			await save(makers[0].auth, place.kind, crystal(place.kind, name, 'first', 1), PUBLIC);
			await uses(place, name, await save(makers[0].auth, place.kind, crystal(place.kind, name, 'second', 2), PUBLIC));
		});
	});
	await t.test('two that different tokens made', async (t) => {
		// The order of the token ids must not decide, so each is tried as the newer one.
		const tokens = [makers[0].auth, await mint(owner, { visibility: 'public' })];
		for (const [older, newer] of [tokens, [...tokens].reverse()]) for (const place of places) await t.test(place.name, async () => {
			const name = next();
			await save(older, place.kind, crystal(place.kind, name, 'first', 1), PUBLIC);
			await uses(place, name, await save(newer, place.kind, crystal(place.kind, name, 'second', 2), PUBLIC));
		});
	});

	await t.test('two of the owner', async (t) => {
		for (const place of places) for (const [way, act] of [
			['a reaction', (id: string) => request('/api/v1/things/react', 'POST', { id, emoji: '❤️', token: '❤️' }, visitor)],
			['a comment', (id: string) => request('/api/v1/things/comment', 'POST', { id, text: 'hello' }, visitor)],
			['a save by a shared editor', (id: string) => patch(editor, id, { description: 'changed' })]
		] as const) await t.test(`${place.name}, after ${way} on the older one`, async () => {
			const name = next(), older = await save(owner, place.kind, crystal(place.kind, name, 'older'), way === 'a save by a shared editor' ? ['tt:custom', `tt:user/${editorName}/write`] : PUBLIC);
			const newer = await save(owner, place.kind, crystal(place.kind, name, 'newer'), PUBLIC);
			await uses(place, name, newer);
			assert.equal((await act(older.id)).status, 200);
			await uses(place, name, newer, `after ${way}`);
		});
		for (const place of places.filter(({ kind }) => kind === 'action' || kind === 'component')) await t.test(`${place.name}, the higher version`, async () => {
			const name = next(), higher = await save(owner, place.kind, crystal(place.kind, name, 'higher', 2), PUBLIC);
			await save(owner, place.kind, crystal(place.kind, name, 'newer', 1), PUBLIC);
			await uses(place, name, higher);
		});
	});

	await t.test('a page of the owner that another person may not open', async () => {
		const name = next(), limited = await save(makers[0].auth, 'webpage', crystal('webpage', name, 'limited'), PUBLIC);
		assert.equal((await resolve(`id=${name}`, visitor)).page?.id, limited.id);
		await save(owner, 'webpage', crystal('webpage', name, 'own'), PRIVATE);
		assert.equal((await resolve(`id=${name}`, visitor)).page?.id, undefined);
		assert.equal((await resolve(`id=${limited.id}`, visitor)).page?.id, limited.id, 'by its id');
	});

	await t.test('names that a limited credential cannot save', { skip: !mongo && 'Set TT_SHARED_TEST_MONGO to the database of that stack' }, async (t) => {
		assert.match(new URL(mongo!).hostname, /^(127\.0\.0\.1|localhost)$/);
		const client = await new MongoClient(mongo!).connect(), things = client.db().collection('things_v2');
		const mark = (id: string) => things.updateOne({ shareId: id }, { $set: { limitedCreator: 'a-token' } });
		try {
			for (const [name, carries, query] of [
				['a route', { siteRoute: '/settings' }, 'path=/settings'], ['the page on every screen', { pageKey: 'site-global' }, 'global=1'], ['a page key of Thingtime', { pageKey: 'thingtime-drawer' }, 'id=thingtime-drawer']
			] as [string, Json, string][]) for (const first of ['the limited one', 'the owner’s']) await t.test(`${name}, ${first} came first`, async () => {
				const { auth } = await signUp(), page = (value: string) => save(auth, 'webpage', { name: value, blocks: [], ...carries }, PRIVATE);
				const pages: Json = {};
				for (const value of first === 'the limited one' ? ['limited', 'own'] : ['own', 'limited']) {
					pages[value] = await page(value);
					if (value === 'limited') await mark(pages.limited.id);
				}
				assert.equal((await resolve(query, auth)).page?.id, pages.own.id);
				await patch(auth, pages.limited.id, { description: 'again' });
				assert.equal((await resolve(query, auth)).page?.id, pages.own.id, 'after another save');
				await request('/api/v1/things', 'DELETE', { id: pages.own.id }, auth);
				assert.equal((await resolve(query, auth)).page?.id, pages.limited.id, 'the only holder');
			});
			await t.test('the profile page', async () => {
				const { auth, username } = await signUp(), page = (value: string) => save(auth, 'webpage', { name: value, blocks: [], pageKey: 'thingtime-profile' }, PUBLIC);
				const own = await page('own');
				await mark((await page('limited')).id);
				assert.equal((await request(`/api/v1/users/profile?username=${username}`)).data.profile?.customPageId, own.id);
			});
			await t.test('installing a built-in app', async () => {
				const { auth } = await signUp(), suite = ALL_SUITES.find((entry) => entry.key === 'garden')!, bundle = materializeSuite(suite, 'own');
				const parts = [['schemaIds', 'schema', bundle.schemas[0]], ['componentIds', 'component', bundle.components[0]], ['actionIds', 'action', bundle.actions[0]], ['pageIds', 'webpage', bundle.pages[0]]] as const;
				const folder = { name: 'App', builderApp: true, metadata: { suiteKey: 'garden' } }, own: Json = {};
				// The limited folder is the older one, and every other limited part the newer one.
				await mark((await save(auth, 'folder', folder, PRIVATE)).id);
				own.app = (await save(auth, 'folder', folder, PRIVATE)).id;
				for (const [ids, kind, part] of parts) {
					own[ids] = (await save(auth, kind, part.crystal, PRIVATE)).id;
					await mark((await save(auth, kind, { ...part.crystal, ...(kind === 'schema' ? {} : { version: 99 }) }, PRIVATE)).id);
				}
				const { data } = await request('/api/v1/webpages/suites/install', 'POST', { key: 'garden' }, auth);
				assert.equal(data.ok, true, JSON.stringify(data));
				assert.deepEqual({ app: data.appId, ...Object.fromEntries(parts.map(([ids, , part]) => [ids, data[ids][part.key]])) }, own);
			});
			await t.test('two folders of one app: the first one stays the app', async () => {
				const { auth } = await signUp(), folder = { name: 'App', builderApp: true, metadata: { suiteKey: 'garden' } };
				const first = await save(auth, 'folder', folder, PRIVATE);
				await save(auth, 'folder', folder, PRIVATE);
				assert.equal((await request('/api/v1/webpages/suites/install', 'POST', { key: 'garden' }, auth)).data.appId, first.id);
			});
		} finally {
			await client.close();
		}
	});
});
