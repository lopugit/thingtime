import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ALL_SUITES } from '~/schemas/appSuites/index';
import { materializeSuite, suiteEntryPageKey } from '~/schemas/behaviourSuites';
import { waitToRetry } from '../../../tests/waitToRetry';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';

// Which keys, names and routes an access token with a limit may save. Needs a
// disposable stack: TT_SHARED_TEST_URL.
const base = process.env.TT_SHARED_TEST_URL;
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
const signUp = async (username = `names${randomUUID().replace(/-/g, '').slice(0, 14)}`): Promise<Auth> => {
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') };
};
const create = (auth: Auth, kind: string, crystal: Json, acl: string[], more: Json = {}) => request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl, ...more }, auth);
const save = async (...args: Parameters<typeof create>): Promise<Json> => {
	const { data } = await create(...args);
	assert.ok(data.thing, `${args[1]}: ${JSON.stringify(data)}`);
	return data.thing;
};
const patch = (auth: Auth, id: string, crystal: Json, more: Json = {}) => request('/api/v1/things', 'PATCH', { id, crystal, ...more }, auth);
const mint = async (auth: Auth, limits: Json, scopes = ['things', 'actions.run']) => {
	const { data } = await request('/api/v1/tokens', 'POST', { name: 'Names', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { auth: { Authorization: `Bearer ${data.token}` } as Auth, id: data.tokenInfo.id as string, raw: data.token as string };
};
const resolve = async (query: string, auth: Auth = {}): Promise<Json> => (await request(`/api/v1/webpages/resolve?${query}`, 'GET', undefined, auth)).data;

const PRIVATE = ['tt:user'], PUBLIC = ['tt:all'], LINK = ['tt:hidden'];
// `held`: the audience of a Thing this token cannot change. `own`: one it may use.
const LIMITS = [
	{ name: 'public only', limits: { visibility: 'public' }, held: PRIVATE, own: PUBLIC },
	{ name: 'private only', limits: { visibility: 'private' }, held: PUBLIC, own: PRIVATE },
	{ name: 'hidden only', limits: { visibility: 'hidden' }, held: PUBLIC, own: LINK },
	{ name: 'only what it created', limits: { onlyCreatedThings: true }, held: PUBLIC, own: PUBLIC },
	{ name: 'granted reads', limits: { sandboxReads: true }, held: PRIVATE, own: PRIVATE },
	{ name: 'both flags', limits: { sandboxReads: true, onlyCreatedThings: true }, held: PRIVATE, own: PUBLIC }
];

test('keys, names and routes that a limited token saves', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const owner = await signUp(), key = `name-${randomUUID().slice(0, 8)}`;
	let made = 0;
	const next = () => `${key}-${++made}`;
	const action = (actionKey: string, value = 'token', version = 1) => ({ name: 'Answer', actionKey, version, capabilities: [], steps: [{ op: 'return', value }] });
	const component = (componentKey: string, version = 1, ttAction?: string) => ({ name: 'Part', componentKey, version, render: { tag: 'button', ...(ttAction ? { ttAction } : {}), children: ['Go'] } });
	const schema = (name: string) => ({ name, fields: [{ name: 'title', type: 'string' }] });
	const page = (more: Json, ...blocks: Json[]) => ({ name: 'Page', blocks, ...more });
	const folder = (suiteKey: string) => ({ name: 'App', builderApp: true, metadata: { suiteKey } });
	// Every kind that a name finds, with a crystal that carries the given name.
	const KINDS: { kind: string; field: string; named: (name: string) => Json; id?: boolean }[] = [
		{ kind: 'action', field: 'actionKey', named: (name) => action(name), id: true },
		{ kind: 'component', field: 'componentKey', named: (name) => component(name), id: true },
		{ kind: 'webpage', field: 'pageKey', named: (name) => page({ pageKey: name }), id: true },
		{ kind: 'schema', field: 'name', named: schema, id: true },
		{ kind: 'folder', field: 'metadata.suiteKey', named: folder }
	];
	const refused = (result: { status: number; data: Json }, label: string) => assert.equal(result.status, 403, `${label}: ${result.status} ${result.data.error ?? ''}`);
	const accepted = (result: { status: number; data: Json }, label: string) => assert.ok(result.status < 300 && result.data.ok !== false, `${label}: ${result.status} ${result.data.error ?? ''}`);

	for (const { name, limits, held, own } of LIMITS) await t.test(name, async (t) => {
		const token = await mint(owner, limits);
		for (const { kind, field, named, id } of KINDS) await t.test(`${kind}, ${field}`, async (t) => {
			const taken = next(), holder = await save(owner, kind, named(taken), held);
			await t.test('create', async () => refused(await create(token.auth, kind, named(taken), own), 'POST'));
			await t.test('create by PUT', async () => refused(await request('/api/v1/things', 'PUT', { id: next(), thingtime: [kind], crystal: named(taken), acl: own }, token.auth), 'PUT'));
			if (id) await t.test('the id of a new Thing', async () => refused(await request('/api/v1/things', 'PUT', { id: taken, thingtime: [kind], crystal: named(next()), acl: own }, token.auth), 'PUT'));
			await t.test('update', async () => {
				const mine = await save(token.auth, kind, named(next()), own);
				refused(await patch(token.auth, mine.id, named(taken)), 'PATCH');
				refused(await request('/api/v1/things/update', 'POST', { id: mine.id, crystal: named(taken) }, token.auth), 'things/update');
				refused(await request('/api/v1/things', 'PUT', { id: mine.id, thingtime: [kind], crystal: named(taken), acl: own }, token.auth), 'PUT');
			});
			await t.test('a later save, after the owner took the name', async () => {
				const mine = await save(token.auth, kind, named(next()), own), shared = named(next());
				accepted(await patch(token.auth, mine.id, shared), 'first save');
				await save(owner, kind, shared, held);
				refused(await patch(token.auth, mine.id, { description: 'again' }), 'second save');
				refused(await request('/api/v1/things/acl', 'POST', { id: mine.id, operation: 'add', entries: own }, token.auth), 'audience');
			});
			await t.test('its own Things', async () => {
				const mine = named(next()), first = await save(token.auth, kind, mine, own);
				accepted(await create(token.auth, kind, mine, own), 'a new version');
				accepted(await patch(token.auth, first.id, { description: 'again' }), 'an update');
			});
			await t.test('a Thing of the owner that it may change', async () => {
				const open = named(next()), theirs = await save(owner, kind, open, own, { tokenAcl: [`tt:token/${token.id}`] });
				accepted(await patch(token.auth, theirs.id, { description: 'changed' }), 'update');
				accepted(await create(token.auth, kind, open, own), 'create');
			});
			assert.ok(holder.id);
		});
		await t.test('routes and the page on every screen', async () => {
			refused(await create(token.auth, 'webpage', page({ siteRoute: `/${next()}` }), own), 'siteRoute');
			refused(await create(token.auth, 'webpage', page({ pageKey: 'site-global' }), own), 'site-global');
			const mine = await save(token.auth, 'webpage', page({}), own);
			refused(await patch(token.auth, mine.id, { siteRoute: '/settings' }), 'siteRoute, update');
		});
		await t.test('names of the built-in apps', async () => {
			const bundle = materializeSuite(ALL_SUITES.find((suite) => suite.key === 'thingtime')!, 'own');
			for (const pageKey of ['thingtime-app', 'thingtime-drawer', 'thingtime-profile', 'thingtime-settings-account'])
				refused(await create(token.auth, 'webpage', page({ pageKey }), own), pageKey);
			refused(await create(token.auth, 'component', component(bundle.components[0].crystal.componentKey as string), own), 'Component');
			refused(await create(token.auth, 'folder', folder('garden'), own), 'app folder');
		});
	});

	// What each lookup answers after the token's attempts.
	const token = await mint(owner, { visibility: 'public', onlyCreatedThings: true });
	const attempt = async (kind: string, crystal: Json) => {
		await create(token.auth, kind, crystal, PUBLIC);
		const { data } = await create(token.auth, kind, kind === 'webpage' ? page({}) : kind === 'schema' ? schema(next()) : kind === 'action' ? action(next()) : component(next()), PUBLIC);
		await patch(token.auth, data.thing.id, crystal);
	};
	await t.test('an Action by key', async () => {
		const actionKey = next();
		await save(owner, 'action', action(actionKey, 'owner'), PRIVATE);
		await attempt('action', action(actionKey, 'token', 9));
		assert.equal((await request('/api/v1/actions/run', 'POST', { action: actionKey, inputs: {} }, owner)).data.result, 'owner');
	});
	await t.test('an Action by key on a shared page', async () => {
		const actionKey = next(), visitor = await signUp();
		await save(owner, 'action', action(actionKey, 'owner'), PRIVATE);
		const shown = await save(owner, 'webpage', page({}, { id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': actionKey } }), PUBLIC);
		await attempt('action', action(actionKey, 'token', 9));
		assert.equal((await request('/api/v1/actions/run', 'POST', { action: actionKey, inputs: {}, sharedRoot: shown.id }, visitor)).data.result, 'owner');
	});
	await t.test('a schema by name in a data step', async () => {
		const name = next(), theirs = await save(owner, 'schema', schema(name), PRIVATE);
		await attempt('schema', schema(name));
		const add = await save(owner, 'action', { name: 'Add', actionKey: next(), version: 1, capabilities: [{ capability: 'things.create', schemas: [name] }], steps: [{ op: 'things.create', schema: name, values: { title: 'x' }, as: 'row' }] }, PRIVATE);
		const { data } = await request('/api/v1/actions/run', 'POST', { action: add.id, inputs: {} }, owner);
		assert.equal((await request(`/api/v1/things?id=${data.trace?.[0]?.target}`, 'GET', undefined, owner)).data.thing?.crystal.schemaId, theirs.id, JSON.stringify(data));
	});
	await t.test('a Component by key on a public page', async () => {
		const componentKey = next(), theirs = await save(owner, 'component', component(componentKey), PRIVATE);
		const shown = await save(owner, 'webpage', page({}, { id: 'part', type: 'component', component: componentKey }), PUBLIC);
		await attempt('component', component(componentKey, 9));
		for (const auth of [owner, {}]) assert.equal((await resolve(`id=${shown.id}`, auth)).refs?.[componentKey], theirs.id);
	});
	await t.test('a page by key, for the owner and for other people', async () => {
		const pageKey = next(), theirs = await save(owner, 'webpage', page({ pageKey }), PUBLIC), visitor = await signUp();
		await attempt('webpage', page({ pageKey }));
		for (const auth of [owner, visitor]) assert.equal((await resolve(`id=${pageKey}`, auth)).page?.id, theirs.id);
	});
	await t.test('a page by route, and the page on every screen', async () => {
		await attempt('webpage', page({ siteRoute: '/settings' }));
		await attempt('webpage', page({ pageKey: 'site-global' }));
		for (const query of ['path=/settings', 'global=1']) assert.notEqual((await resolve(query, owner)).source, 'user', query);
	});
	await t.test('the profile page', async () => {
		await attempt('webpage', page({ pageKey: 'thingtime-profile' }));
		const { data: me } = await request('/api/v1/auth/me', 'GET', undefined, owner);
		const { data } = await request(`/api/v1/users/profile?username=${me.user.username}`);
		assert.equal(data.ok, true, JSON.stringify(data));
		assert.equal(data.profile.customPageId, null);
	});
	await t.test('installing a built-in app', async () => {
		const suite = ALL_SUITES.find((entry) => entry.key === 'garden')!, bundle = materializeSuite(suite, 'own'), parts: string[] = [];
		const before = [['schema', bundle.schemas[0]], ['component', bundle.components[0]], ['action', bundle.actions[0]], ['webpage', bundle.pages[0]]] as const;
		for (const [kind, part] of before) {
			const { status, data } = await create(token.auth, kind, part.crystal, PUBLIC);
			if (data.thing) parts.push(data.thing.id);
			assert.equal(status, 403, `${kind}: ${data.error ?? 'saved'}`);
		}
		const app = await create(token.auth, 'folder', folder('garden'), PUBLIC);
		if (app.data.thing) parts.push(app.data.thing.id);
		const { data } = await request('/api/v1/webpages/suites/install', 'POST', { key: 'garden' }, owner);
		assert.equal(data.ok, true, JSON.stringify(data));
		const installed = [data.appId, ...['schemaIds', 'componentIds', 'actionIds', 'pageIds'].flatMap((ids) => Object.values(data[ids]))];
		assert.deepEqual(parts.filter((id) => installed.includes(id)), []);
		assert.equal((await resolve(`id=${suiteEntryPageKey(suite)}`, owner)).page?.id, data.entryPageId);
		// A token that the owner lets change an installed part still can.
		const chosen = await mint(owner, { sandboxReads: true, onlyCreatedThings: true }, ['things.read', 'things.update']), part = Object.values(data.pageIds)[0] as string;
		await request('/api/v1/things', 'PATCH', { id: part, tokenAcl: [`tt:token/${chosen.id}`] }, owner);
		accepted(await patch(chosen.auth, part, { description: 'changed' }), 'installed page');
	});

	await t.test('link requests', async () => {
		const link = await mint(owner, { visibility: 'public', allowGet: true }), taken = next();
		await save(owner, 'action', action(taken, 'owner'), PRIVATE);
		const mine = await save(link.auth, 'action', action(next()), PUBLIC);
		const ask = (op: string, body: Json) => request(`/api/v1/get?token=${encodeURIComponent(link.raw)}&op=${op}&body=${encodeURIComponent(JSON.stringify(body))}`);
		refused(await ask('create', { thingtime: ['action'], crystal: action(taken), acl: PUBLIC }), 'create');
		refused(await ask('update', { id: mine.id, crystal: { actionKey: taken } }), 'update');
		refused(await ask('upsert', { id: next(), thingtime: ['action'], crystal: action(taken), acl: PUBLIC }), 'upsert');
	});
	await t.test('a limited token that may only create', async () => {
		const only = await mint(owner, { visibility: 'public' }, ['things.create']), taken = next(), own = next();
		await save(owner, 'action', action(taken, 'owner'), PUBLIC);
		refused(await create(only.auth, 'action', action(taken, 'token', 9), PUBLIC), 'a key of the owner');
		accepted(await create(only.auth, 'action', action(own), PUBLIC), 'a new key');
		refused(await create(only.auth, 'action', action(own, 'token', 2), PUBLIC), 'its own key again');
	});
	await t.test('a name of a Thing that the token cannot read', async () => {
		const reader = (await mint(owner, { visibility: 'public' })).auth;
		for (const { kind, named } of KINDS) {
			const hidden = next(), shown = next(), theirs = await save(owner, kind, named(hidden), PRIVATE), mine = named(next());
			await save(owner, kind, named(shown), PRIVATE);
			assert.equal((await request(`/api/v1/things?id=${theirs.id}`, 'GET', undefined, reader)).status, 404, kind);
			refused(await create(reader, kind, named(hidden), PUBLIC), kind);
			const { data } = await create(reader, kind, mine, PUBLIC);
			refused(await patch(reader, data.thing.id, named(shown)), `${kind}, update`);
			accepted(await patch(reader, data.thing.id, mine), `${kind}, its own`);
		}
	});
	await t.test('the name of a Thing that the token did not make', async (t) => {
		const reader = await mint(owner, { visibility: 'public' }), granted = await mint(owner, { sandboxReads: true }), whole = await mint(owner, {}), writer = await mint(owner, {}, ['things.create', 'things.update']);
		for (const { kind, named } of KINDS) await t.test(kind, async () => {
			const theirs = async () => { const crystal = named(next()); return { crystal, id: (await save(owner, kind, crystal, PUBLIC, { tokenAcl: [`tt:token/${granted.id}`] })).id }; };
			const ways = (auth: Auth, id: string, crystal: Json): [string, () => ReturnType<typeof request>][] => [
				['PATCH', () => patch(auth, id, crystal)],
				['things/update', () => request('/api/v1/things/update', 'POST', { id, crystal }, auth)],
				['PUT', () => request('/api/v1/things', 'PUT', { id, thingtime: [kind], crystal, acl: PUBLIC }, auth)]
			];
			const covered = kind !== 'folder';
			for (const [who, { auth }] of [['a read limit', reader], ['a grant', granted]] as const) {
				const { id, crystal } = await theirs();
				for (const [way, ask] of ways(auth, id, { ...named(next()), version: 9 })) {
					const result = await ask(), label = `${who}, ${way}, another name`;
					if (!covered) accepted(result, label);
					else {
						refused(result, label);
						assert.match(result.data.error, /^Only the owner can change/, label);
					}
				}
				const kept = covered ? crystal : (await request(`/api/v1/things?id=${id}`, 'GET', undefined, owner)).data.thing.crystal;
				for (const [way, ask] of ways(auth, id, { ...kept, description: 'changed' })) accepted(await ask(), `${who}, ${way}, the same name`);
				if (kind === 'action' || kind === 'component') accepted(await patch(auth, id, { version: 3 }), `${who}, a higher version`);
				const mine = await save(auth, kind, named(next()), PUBLIC);
				for (const [way, ask] of ways(auth, mine.id, named(next()))) if (way !== 'PUT' || who === 'a read limit') accepted(await ask(), `${who}, ${way}, its own`);
			}
			for (const [who, { auth }] of [['no limit', whole], ['no reads', writer]] as const) accepted(await patch(auth, (await theirs()).id, named(next())), who);
		});
	});
	await t.test('a page key', async () => {
		const reader = (await mint(owner, { visibility: 'public' })).auth, pageKey = next();
		const older = await save(owner, 'webpage', page({}), PUBLIC), newer = await save(owner, 'webpage', page({}), PUBLIC);
		refused(await patch(reader, newer.id, { pageKey }), 'a page without a key');
		accepted(await patch(reader, newer.id, { name: 'Changed' }), 'its title');
		accepted(await patch(owner, older.id, { pageKey }), 'the owner');
		assert.equal((await resolve(`id=${pageKey}`, owner)).page?.id, older.id);
		refused(await patch(reader, older.id, { pageKey: null }), 'without its key');
	});
	await t.test('the id chosen for a new Thing', async () => {
		const put = (id: string, named: Json, kind = 'webpage') => request('/api/v1/things', 'PUT', { id, thingtime: [kind], crystal: named, acl: PUBLIC }, token.auth);
		const reachable = next();
		accepted(await create(token.auth, 'webpage', page({ pageKey: reachable }), PUBLIC), 'its own name');
		accepted(await put(reachable, page({ pageKey: next() })), 'an id that only its own Thing has as a name');
		assert.equal((await put('thingtime-drawer', page({}))).status, 409, 'a built-in name is refused for everybody');
		const suiteKey = next();
		await save(owner, 'folder', folder(suiteKey), PRIVATE);
		accepted(await put(suiteKey, folder(next()), 'folder'), 'no reference finds a folder by its id');
	});
	await t.test('a name that is the id of somebody else’s Thing', async (t) => {
		const other = await signUp(), origin = 'https://ids.example';
		const { data: app } = await request('/api/v1/apps', 'POST', { name: 'Ids', origins: [origin] }, owner);
		const { data: grant } = await request('/api/v1/oauth/authorize', 'POST', { clientId: app.app.clientId, origin, scope: 'profile app-data', scopes: ['profile', 'app-data'] }, owner);
		const callers: [string, Auth, string[] | undefined][] = [
			['a limited token', token.auth, PUBLIC],
			['a create-only token', (await mint(owner, {}, ['things.create'])).auth, PRIVATE],
			['an app with its own data', { Authorization: `Bearer ${grant.token}` }, undefined]
		];
		const theirs = {
			action: await save(other, 'action', action(next(), 'other'), PUBLIC), component: await save(other, 'component', component(next()), PUBLIC),
			schema: await save(other, 'schema', schema(next()), PUBLIC), webpage: await save(other, 'webpage', page({}), PUBLIC)
		};
		// Somebody else's Action in an own one runs after the owner approved it.
		const [{ id, hash }] = (await request(`/api/v1/things/review?ids=${theirs.action.id}`, 'GET', undefined, owner)).data.documents;
		assert.equal((await request('/api/v1/things/review', 'POST', { documents: [{ id, hash }] }, { ...owner, Origin: new URL(base!).origin, [OWNER_EDIT_HEADER]: await usedPartsHash([{ id, hash }]) })).data.ok, true);
		const step = await save(owner, 'action', { name: 'Call', actionKey: next(), version: 1, capabilities: [{ capability: 'actions.invoke', actions: [theirs.action.id] }], steps: [{ op: 'actions.invoke', action: theirs.action.id }, { op: 'return', value: '$step.1' }] }, PRIVATE);
		const shown = await save(owner, 'webpage', page({}, { id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': theirs.action.id } }, { id: 'part', type: 'component', component: theirs.component.id }), PUBLIC);
		const run = async (action: string, more: Json = {}) => (await request('/api/v1/actions/run', 'POST', { action, inputs: {}, ...more }, owner)).data.result;
		const unchanged = async () => {
			// A control runs the presser's own Actions only, so this one has no answer.
			assert.equal(await run(theirs.action.id, { source: 'component', page: shown.id }), undefined, 'button');
			assert.equal(await run(theirs.action.id), 'other', 'run');
			assert.equal(await run(step.id), 'other', 'step');
			assert.equal((await resolve(`id=${shown.id}`, owner)).refs?.[theirs.component.id], theirs.component.id, 'Component');
			assert.equal((await resolve(`id=${theirs.webpage.id}`, owner)).page?.id, theirs.webpage.id, 'page');
		};
		await unchanged();
		for (const [name, auth, acl] of callers) await t.test(name, async (t) => {
			for (const { kind, named } of KINDS) if (kind !== 'folder') await t.test(kind, async () => {
				const id = theirs[kind as keyof typeof theirs].id;
				refused(await request('/api/v1/things', 'POST', { thingtime: [kind], crystal: named(id), ...(acl ? { acl } : {}) }, auth), 'create');
				await unchanged();
			});
		});
		await t.test('an update', async () => {
			for (const { kind, named } of KINDS) if (kind !== 'folder') {
				const mine = await save(token.auth, kind, named(next()), PUBLIC);
				refused(await patch(token.auth, mine.id, named(theirs[kind as keyof typeof theirs].id)), kind);
			}
		});
		await t.test('a private Thing gets the same answer', async () => {
			const hidden = await save(other, 'component', component(next()), PRIVATE), used = await save(owner, 'component', component(next()), PRIVATE);
			const [first, second] = [await create(token.auth, 'component', component(hidden.id), PUBLIC), await create(token.auth, 'component', component(used.crystal.componentKey), PUBLIC)];
			assert.deepEqual([first.status, first.data.error], [403, second.data.error]);
		});
		await t.test('the owner may use it', async () => {
			for (const { kind, named } of KINDS) if (kind !== 'folder') accepted(await create(owner, kind, named(theirs[kind as keyof typeof theirs].id), PRIVATE), kind);
		});
	});
	await t.test('a Thing keeps its kinds', async () => {
		for (const { kind, named } of KINDS) {
			const taken = next();
			await save(owner, kind, named(taken), PRIVATE);
			const { data } = await request('/api/v1/things', 'PUT', { id: taken, thingtime: ['data'], crystal: { title: 'x' }, acl: PUBLIC }, token.auth);
			assert.equal(data.thing?.id, taken, JSON.stringify(data));
			for (const thingtime of [[kind], ['data', kind], ['data', kind, 'builder-thing']]) for (const [path, method] of [['/api/v1/things', 'PATCH'], ['/api/v1/things', 'PUT'], ['/api/v1/things/update', 'POST']])
				assert.equal((await request(path, method, { id: taken, thingtime, crystal: named(next()), acl: PUBLIC }, token.auth)).status, 400, `${method} ${thingtime}`);
			assert.deepEqual((await request(`/api/v1/things?id=${taken}`, 'GET', undefined, owner)).data.thing.thingtime, ['data']);
		}
	});
	const createOnly = async (t: { test: (name: string, run: () => Promise<void>) => Promise<unknown> }, auth: Auth) => {
		for (const { kind, named, id } of KINDS) await t.test(kind, async () => {
			const taken = next(), mine = next();
			await save(owner, kind, named(taken), PRIVATE);
			refused(await create(auth, kind, named(taken), PRIVATE), 'a name of the owner');
			if (id) refused(await request('/api/v1/things', 'PUT', { id: taken, thingtime: [kind], crystal: named(next()), acl: PRIVATE }, auth), 'an id');
			accepted(await create(auth, kind, named(mine), PRIVATE), 'a new name');
			refused(await create(auth, kind, named(mine), PRIVATE), 'its own name again');
		});
		await t.test('routes and built-in names', async () => {
			refused(await create(auth, 'webpage', page({ siteRoute: `/${next()}` }), PRIVATE), 'siteRoute');
			refused(await create(auth, 'webpage', page({ pageKey: 'thingtime-drawer' }), PRIVATE), 'built in');
		});
	};
	await t.test('a token that may only create, granted the Thing', async (t) => {
		for (const limits of [{}, { onlyCreatedThings: true }, { sandboxReads: true }]) {
			const only = await mint(owner, limits, ['things.read', 'things.create']), entry = { tokenAcl: [`tt:token/${only.id}`] };
			for (const { kind, named } of KINDS) await t.test(`${JSON.stringify(limits)} ${kind}`, async () => {
				const taken = next(), holder = await save(owner, kind, named(taken), PRIVATE, entry);
				assert.equal((await patch(only.auth, holder.id, named(taken))).status, 403, 'update');
				refused(await create(only.auth, kind, named(taken), PRIVATE), 'create');
			});
			await t.test(`${JSON.stringify(limits)} a run by key`, async () => {
				const taken = next();
				await save(owner, 'action', action(taken, 'owner'), PRIVATE, entry);
				refused(await create(only.auth, 'action', action(taken, 'token', 9), PRIVATE), 'create');
				assert.equal((await request('/api/v1/actions/run', 'POST', { action: taken, inputs: {} }, owner)).data.result, 'owner');
			});
		}
	});
	await t.test('a token without another limit that may only create', async (t) => createOnly(t, (await mint(owner, {}, ['things.create'])).auth));

	await t.test('an app connected with Login with Thingtime', async (t) => {
		const origin = 'https://names.example';
		const { data: app } = await request('/api/v1/apps', 'POST', { name: 'Names', origins: [origin] }, owner);
		assert.ok(app.app?.clientId, JSON.stringify(app));
		const connect = async (scope: string): Promise<Auth> => {
			const { data } = await request('/api/v1/oauth/authorize', 'POST', { clientId: app.app.clientId, origin, scope, scopes: scope.split(' ') }, owner);
			assert.ok(data.token, JSON.stringify(data));
			return { Authorization: `Bearer ${data.token}` };
		};
		await t.test('that may only create', async (t) => createOnly(t, await connect('profile account.things.create')));
		await t.test('that may change everything', async () => {
			const auth = await connect('profile account.things');
			for (const { kind, named } of KINDS) {
				const taken = named(next());
				await save(owner, kind, taken, PRIVATE);
				accepted(await create(auth, kind, taken, PRIVATE), kind);
			}
		});
		await t.test('that has only its own data', async (t) => {
			const auth = await connect('profile app-data');
			const put = (kind: string, crystal: Json) => request('/api/v1/things', 'POST', { thingtime: [kind], crystal }, auth);
			await t.test('an Action', async () => {
				const actionKey = next();
				await save(owner, 'action', action(actionKey, 'owner'), PRIVATE);
				await put('action', action(actionKey, 'app', 9));
				assert.equal((await request('/api/v1/actions/run', 'POST', { action: actionKey, inputs: {} }, owner)).data.result, 'owner');
			});
			await t.test('a Component', async () => {
				const componentKey = next(), theirs = await save(owner, 'component', component(componentKey), PRIVATE);
				const shown = await save(owner, 'webpage', page({}, { id: 'part', type: 'component', component: componentKey }), PUBLIC);
				await put('component', component(componentKey, 9));
				for (const reader of [owner, {}]) assert.equal((await resolve(`id=${shown.id}`, reader)).refs?.[componentKey], theirs.id);
			});
			await t.test('a name that the owner takes later', async () => {
				for (const { kind, named } of KINDS) {
					const name = next(), { data } = await put(kind, named(name));
					assert.ok(data.thing, `${kind}: ${JSON.stringify(data)}`);
					await save(owner, kind, named(name), PRIVATE);
					const again = await patch(auth, data.thing.id, { ...named(name), description: 'again' });
					if (kind === 'schema') accepted(again, 'its own schema, same name');
					else refused(again, `${kind}, same name`);
					const other = next();
					await save(owner, kind, named(other), PRIVATE);
					refused(await patch(auth, data.thing.id, named(other)), `${kind}, another name`);
					refused(await put(kind, named(name)), `${kind}, a new one`);
				}
			});
			await t.test('a page', async () => {
				const pageKey = next(), theirs = await save(owner, 'webpage', page({ pageKey }), PUBLIC);
				await put('webpage', page({ pageKey }));
				assert.equal((await resolve(`id=${pageKey}`, owner)).page?.id, theirs.id);
				await put('webpage', page({ siteRoute: '/settings' }));
				assert.notEqual((await resolve('path=/settings', owner)).source, 'user');
			});
		});
	});

	await t.test('a person who may edit a shared Thing', async (t) => {
		const name = `edits${randomUUID().replace(/-/g, '').slice(0, 14)}`, editor = await signUp(name), shared = ['tt:custom', `tt:user/${name}/write`];
		const unlimited = (await mint(editor, {})).auth;
		for (const { kind, field, named } of KINDS) if (kind !== 'folder') await t.test(`${kind}, ${field}`, async () => {
			const taken = next(), mine = next(), theirs = await save(owner, kind, named(mine), shared);
			await save(owner, kind, named(taken), PRIVATE);
			for (const auth of [editor, unlimited]) {
				refused(await patch(auth, theirs.id, named(taken)), 'a name of the owner');
				refused(await patch(auth, theirs.id, named(next())), 'another name');
				refused(await request('/api/v1/things/update', 'POST', { id: theirs.id, crystal: named(taken) }, auth), 'update');
				assert.equal((await request('/api/v1/things', 'PUT', { id: theirs.id, thingtime: [kind], crystal: named(taken) }, auth)).status, 404);
				accepted(await patch(auth, theirs.id, { description: 'changed' }), 'other fields');
				accepted(await patch(auth, theirs.id, { ...named(mine), description: 'again' }), 'the same name');
			}
			accepted(await patch(owner, theirs.id, named(next())), 'the owner');
		});
		await t.test('a page without a key or route', async () => {
			const theirs = await save(owner, 'webpage', page({}), shared);
			refused(await patch(editor, theirs.id, { pageKey: next() }), 'pageKey');
			refused(await patch(editor, theirs.id, { siteRoute: '/settings' }), 'siteRoute');
			accepted(await patch(editor, theirs.id, { name: 'Changed' }), 'title');
		});
		for (const [kind, versioned] of [['action', (name: string, version: number) => action(name, 'editor', version)], ['component', (name: string, version: number) => component(name, version)]] as const) await t.test(`the version, ${kind}`, async () => {
			const alone = next(), theirs = await save(owner, kind, versioned(alone, 1), shared);
			accepted(await patch(editor, theirs.id, versioned(alone, 2)), 'the only one with this name');
			const other = await save(owner, kind, versioned(alone, 5), PRIVATE);
			refused(await patch(editor, theirs.id, { version: 9 }), 'another one that this person may not change');
			accepted(await patch(editor, theirs.id, { description: 'same version' }), 'the version stays');
			accepted(await request('/api/v1/things', 'PATCH', { id: other.id, acl: shared }, owner), 'share');
			accepted(await patch(editor, theirs.id, { version: 9 }), 'both are shared');
		});
	});
	await t.test('a token without a limit and a signed-in session', async () => {
		const full = await mint(owner, {});
		for (const { kind, named } of KINDS) {
			const taken = named(next());
			await save(owner, kind, taken, PRIVATE);
			for (const auth of [full.auth, owner]) accepted(await create(auth, kind, taken, PRIVATE), kind);
		}
		accepted(await create(full.auth, 'webpage', page({ siteRoute: `/${next()}` }), PRIVATE), 'siteRoute');
	});
});
