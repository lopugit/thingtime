import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { waitToRetry } from '../../../tests/waitToRetry';

// Chosen names in the address of a Thing. Needs a disposable stack with a
// replica set: TT_SHARED_TEST_URL.
const base = process.env.TT_SHARED_TEST_URL;
type Json = Record<string, any>;
type Auth = Record<string, string>;
type Answer = { status: number; data: Json };

const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<Answer> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, data: text.startsWith('{') ? JSON.parse(text) : {} };
		await waitToRetry(response);
	}
};
const newUsername = () => `urln${randomUUID().replace(/-/g, '').slice(0, 14)}`;
const signUp = async (username = newUsername()): Promise<{ username: string; auth: Auth }> => {
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { username, auth: { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') } };
};
const save = async (auth: Auth, acl: string[], crystal: Json = {}, kind = 'webpage', more: Json = {}): Promise<Json> => {
	const { status, data } = await request('/api/v1/things', 'POST', { thingtime: [kind], crystal: kind === 'webpage' ? { name: 'Page', blocks: [], ...crystal } : crystal, acl, ...more }, auth);
	assert.ok(data.thing, `${status} ${JSON.stringify(data)}`);
	return data.thing;
};
const mint = async (auth: Auth, limits: Json, scopes = ['things']): Promise<Auth> => {
	const { data } = await request('/api/v1/tokens', 'POST', { name: 'URL names', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { Authorization: `Bearer ${data.token}` };
};
const NAMES = '/api/v1/things/url-names';
const set = (auth: Auth, id: string, name: string, more: Json = {}) => request(NAMES, 'POST', { operation: 'set', id, name, ...more }, auth);
const release = (auth: Auth, name: string) => request(NAMES, 'POST', { operation: 'release', name }, auth);
const list = (auth: Auth, id: string) => request(`${NAMES}?id=${id}`, 'GET', undefined, auth);
const page = async (reference: string, auth: Auth = {}, key?: string): Promise<string | null> =>
	(await request(`/api/v1/webpages/resolve?${new URLSearchParams({ id: reference, ...(key ? { key } : {}) })}`, 'GET', undefined, auth)).data.page?.id ?? null;
const thing = async (reference: string, auth: Auth = {}): Promise<string | null> => (await request(`/api/v1/things?${new URLSearchParams({ id: reference })}`, 'GET', undefined, auth)).data.thing?.id ?? null;
const opens = async (reference: string, expected: string | null, auth: Auth = {}) => {
	assert.equal(await page(reference, auth), expected, `page ${reference}`);
	assert.equal(await thing(reference, auth), expected, `thing ${reference}`);
};
const made = (answer: Answer) => { assert.equal(answer.status, 201, JSON.stringify(answer.data)); return answer.data.thing; };
const PRIVATE = ['tt:user'], PUBLIC = ['tt:all'], LINK = ['tt:hidden'];
const next = () => `name-${randomUUID().slice(0, 8)}-x`;
const ok = (answer: Answer, label = '') => { assert.equal(answer.status, 200, `${label} ${answer.status} ${JSON.stringify(answer.data)}`); return answer.data; };

test('URL names', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const [ada, bob] = [await signUp(), await signUp()];

	await t.test('set, several names, primary, release', async () => {
		const mine = await save(ada.auth, PUBLIC), [first, second] = [next(), next()];
		assert.deepEqual(ok(await set(ada.auth, mine.id, ` ${first.toUpperCase()} `)).names.map((row: Json) => [row.name, row.primary]), [[first, true]]);
		assert.deepEqual(ok(await set(ada.auth, mine.id, second)).names.map((row: Json) => row.name), [second, first]);
		for (const name of [first, second]) for (const auth of [ada.auth, bob.auth, {}]) {
			await opens(name, mine.id, auth);
			await opens(`${ada.username}/${name}`, mine.id, auth);
		}
		const read = (await request(`/api/v1/things?id=${mine.id}`)).data.thing;
		assert.equal(read.urlName, second);
		assert.equal(JSON.stringify(read.crystal).includes(second), false);
		assert.deepEqual(ok(await set(ada.auth, mine.id, first)).names.map((row: Json) => row.name), [first, second]);
		assert.deepEqual(ok(await release(ada.auth, first)).names.map((row: Json) => row.name), [second]);
		await opens(first, null, ada.auth);
		await opens(mine.id, mine.id);
		assert.equal((await release(ada.auth, first)).status, 404);
	});

	await t.test('a name has one Thing for its owner, and moves on request', async () => {
		const [old, rebuilt, other, name] = [await save(ada.auth, PUBLIC, { name: 'Old page' }), await save(ada.auth, PUBLIC), await save(ada.auth, PUBLIC), next()];
		ok(await set(ada.auth, old.id, name));
		const taken = await set(ada.auth, rebuilt.id, name);
		assert.equal(taken.status, 409);
		assert.deepEqual(taken.data.heldBy, { id: old.id, title: 'Old page' });
		assert.equal((await set(ada.auth, rebuilt.id, name, { from: other.id })).status, 409);
		ok(await set(ada.auth, rebuilt.id, name, { from: old.id }));
		await opens(name, rebuilt.id, ada.auth);
		await opens(`${ada.username}/${name}`, rebuilt.id);
		assert.deepEqual(ok(await list(ada.auth, old.id)).names, []);
		const racing = next(), both = await Promise.all([set(ada.auth, old.id, racing), set(ada.auth, other.id, racing)]);
		assert.deepEqual(both.map((answer) => answer.status).sort(), [200, 409]);
	});

	await t.test('two owners may use one name', async () => {
		const name = next(), [a, b] = [await save(ada.auth, PUBLIC), await save(bob.auth, PUBLIC)];
		ok(await set(ada.auth, a.id, name));
		await opens(name, a.id, bob.auth);
		ok(await set(bob.auth, b.id, name));
		await opens(name, a.id, ada.auth);
		await opens(name, b.id, bob.auth);
		await opens(name, null);
		await opens(`${ada.username}/${name}`, a.id, bob.auth);
		await opens(`${bob.username}/${name}`, b.id, ada.auth);
	});

	await t.test('ids and page keys keep their meaning', async () => {
		const key = next(), keyed = await save(ada.auth, PUBLIC, { pageKey: key }), named = await save(bob.auth, PUBLIC);
		ok(await set(bob.auth, named.id, key));
		assert.equal(await page(key, ada.auth), keyed.id);
		assert.equal(await page(key), keyed.id, 'a shared page key is before a shared name');
		assert.equal(await page(key, bob.auth), named.id, 'the own name is before the page of another person');
		const id = next(), hidden = (await request('/api/v1/things', 'PUT', { id, thingtime: ['webpage'], crystal: { name: 'By link', blocks: [] }, acl: LINK }, ada.auth)).data.thing;
		assert.equal(hidden.id, id);
		ok(await set(bob.auth, named.id, id));
		await opens(id, id);
		await opens(id, id, ada.auth);
		assert.equal((await set(ada.auth, keyed.id, id)).status, 409, 'an own id');
	});

	await t.test('a name grants nothing', async () => {
		for (const acl of [PRIVATE, LINK]) {
			const closed = await save(ada.auth, acl), name = next();
			ok(await set(ada.auth, closed.id, name));
			for (const reference of [name, `${ada.username}/${name}`]) {
				await opens(reference, closed.id, ada.auth);
				await opens(reference, null, bob.auth);
				await opens(reference, null);
			}
			const unknown = await request(`/api/v1/webpages/resolve?id=${ada.username}/${next()}`), refused = await request(`/api/v1/webpages/resolve?id=${ada.username}/${name}`);
			assert.deepEqual(refused, unknown);
			assert.deepEqual(await request(`/api/v1/things?id=${ada.username}/${name}`), await request(`/api/v1/things?id=${ada.username}/${next()}`));
			assert.equal((await request(`/api/v1/things?id=${closed.id}`)).data.thing?.urlName, undefined);
		}
		const shared = await save(ada.auth, ['tt:user', `tt:user/${bob.username}`]), name = next();
		ok(await set(ada.auth, shared.id, name));
		await opens(name, shared.id, bob.auth);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: shared.id, acl: PRIVATE }, ada.auth)).status, 200);
		await opens(name, null, bob.auth);
	});

	await t.test('only the owner manages names', async () => {
		const mine = await save(ada.auth, PUBLIC), name = next();
		ok(await set(ada.auth, mine.id, name));
		assert.equal((await set(bob.auth, mine.id, next())).status, 404);
		assert.equal((await list(bob.auth, mine.id)).status, 404);
		assert.equal((await release(bob.auth, name)).status, 404);
		assert.equal((await set({}, mine.id, next())).status, 401);
		await opens(name, mine.id);
	});

	await t.test('refused names', async () => {
		const mine = await save(ada.auth, PUBLIC);
		for (const name of ['two words', 'under_score', '-a', 'a--b', 'a/b', '$where', randomUUID(), 'a'.repeat(24), 'b'.repeat(32), 'webpage-home', 'component-x'])
			assert.equal((await set(ada.auth, mine.id, name)).status, 400, name);
		const long = `long-${'a'.repeat(300)}`;
		ok(await set(ada.auth, mine.id, long));
		await opens(long, mine.id, ada.auth);
	});

	await t.test('generic writers cannot make or change a name', async () => {
		const mine = await save(ada.auth, PUBLIC), name = next(), userId = mine.author.id;
		const row = { thingtime: ['url-name'], crystal: { name, setAt: new Date().toISOString() }, targetId: mine.id, acl: PRIVATE, tags: [`url-name:${name}`], uniqueKeys: [`urlName:${userId}:${name}`] };
		for (const [path, method, body] of [
			['/api/v1/things', 'POST', row], ['/api/v1/things', 'PUT', { id: next(), ...row }], ['/api/v1/things', 'PATCH', { id: mine.id, thingtime: ['url-name'] }],
			['/api/v1/things/update', 'POST', { id: mine.id, thingtime: ['webpage', 'url-name'] }], ['/api/v1/things', 'POST', { ...row, thingtime: ['data', 'url-name'] }]
		] as const) {
			const answer = await request(path, method, body as Json, ada.auth);
			assert.ok(answer.status >= 400 || !answer.data.thing?.thingtime?.includes('url-name'), `${method} ${path}: ${answer.status}`);
		}
		// Written data that looks like a name row stays data.
		await save(ada.auth, PUBLIC, { name, uniqueKeys: row.uniqueKeys, setAt: row.crystal.setAt, urlName: name }, 'data', { tags: row.tags, uniqueKeys: row.uniqueKeys });
		await opens(name, null, ada.auth);
		await opens(name, null);
		const other = await save(ada.auth, PUBLIC);
		ok(await set(ada.auth, other.id, name));
		await opens(name, other.id);
	});

	await t.test('a token with a limit', async () => {
		const [open, closed, held, free] = [await save(ada.auth, PUBLIC), await save(ada.auth, PRIVATE), next(), next()];
		ok(await set(ada.auth, closed.id, held));
		const limited = await mint(ada.auth, { visibility: 'public' }), full = await mint(ada.auth, {}), reader = await mint(ada.auth, {}, ['things.read']);
		ok(await set(limited, open.id, free));
		for (const from of [undefined, closed.id]) {
			const refused = await set(limited, open.id, held, from ? { from } : {});
			assert.equal(refused.status, 403);
			assert.equal(refused.data.heldBy, undefined);
		}
		assert.equal((await set(limited, closed.id, next())).status, 404);
		assert.equal((await release(limited, held)).status, 403);
		assert.equal((await list(limited, closed.id)).status, 404);
		const made = await request('/api/v1/things', 'PUT', { id: held, thingtime: ['webpage'], crystal: { name: 'Take over', blocks: [] }, acl: PUBLIC }, limited);
		assert.equal(made.status, 403, 'an id answers before a name');
		const keyed = await save(ada.auth, PRIVATE, { pageKey: next() });
		assert.equal((await set(limited, open.id, keyed.crystal.pageKey)).status, 403, 'a name answers before a page key');
		await opens(held, closed.id, ada.auth);
		assert.ok([401, 403].includes((await set(reader, open.id, next())).status));
		ok(await set(full, open.id, held, { from: closed.id }));
		ok(await release(full, held));
	});

	await t.test('a name goes with its Thing', async () => {
		const [gone, after, name] = [await save(ada.auth, PUBLIC), await save(ada.auth, PUBLIC), next()];
		ok(await set(ada.auth, gone.id, name));
		assert.equal((await request(`/api/v1/things?id=${gone.id}`, 'DELETE', undefined, ada.auth)).status, 200);
		await opens(name, null, ada.auth);
		ok(await set(ada.auth, after.id, name));
		await opens(name, after.id);
	});

	await t.test('nobody answers at the address of another account', async () => {
		const put = (auth: Auth, id: string) => request('/api/v1/things', 'PUT', { id, thingtime: ['webpage'], crystal: { name: 'Chosen id', blocks: [] }, acl: PUBLIC }, auth);
		const preview = async (path: string) => JSON.stringify((await request(`/api/v1/social-previews?${new URLSearchParams({ path })}`)).data).includes('Chosen id');
		// Bob had these ids before anybody had the username.
		const username = newUsername(), id = `${username}/route-planner`;
		made(await put(bob.auth, id));
		await opens(id, id);
		const cleo = await signUp(username), name = next();
		for (const auth of [{}, ada.auth, cleo.auth]) await opens(id, null, auth);
		await opens(id, id, bob.auth);
		await opens(id.toUpperCase().replace('ROUTE-PLANNER', 'route-planner'), null);
		assert.deepEqual(await request(`/api/v1/things?id=${id}`), await request(`/api/v1/things?id=${username}/${next()}`));
		assert.equal(await preview(`/thing/${id}`), false);
		assert.equal(await preview(`/p/${id}`), false);
		// The account's own slash id works, and its name is before it.
		const own = `${username}/own-page`;
		made(await put(cleo.auth, own));
		await opens(own, own);
		assert.equal(await preview(`/thing/${own}`), true);
		const named = await save(cleo.auth, PUBLIC);
		ok(await set(cleo.auth, named.id, 'own-page'));
		await opens(own, named.id);
		// That account's Things are before the viewer's own.
		const both = await save(cleo.auth, PUBLIC);
		ok(await set(cleo.auth, both.id, 'route-planner'));
		await opens(id, both.id, bob.auth);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: both.id, acl: PRIVATE }, cleo.auth)).status, 200);
		await opens(id, id, bob.auth);
		await opens(id, null);
		ok(await release(cleo.auth, 'own-page'));
		await opens(own, own);
		// A name that is private, by link only or free leaves nothing for somebody else.
		for (const wanted of [`${username}/${name}`, `${username.toUpperCase()}/${name}`, `${username}/a/b`]) {
			const refused = await put(bob.auth, wanted);
			assert.equal(refused.status, 400, wanted);
			assert.match(refused.data.error, /username of another account/);
			assert.equal((await request('/api/v1/things', 'POST', { id: wanted, thingtime: ['data'], crystal: {}, acl: PUBLIC }, bob.auth)).data.thing?.id === wanted, false);
		}
		// Without such an account a slash id is an ordinary id.
		const plain = `${newUsername()}/page`;
		made(await put(bob.auth, plain));
		await opens(plain, plain);
	});

	await t.test('a Thing with many names', async () => {
		const [mine, other] = [await save(ada.auth, PUBLIC), await save(ada.auth, PUBLIC)], names: string[] = [];
		for (let index = 0; index < 53; index += 1) { names.unshift(next()); ok(await set(ada.auth, mine.id, names[0])); }
		const otherName = next();
		ok(await set(ada.auth, other.id, otherName));
		const first = ok(await list(ada.auth, mine.id));
		assert.equal(first.names.length, 50);
		const second = ok(await request(`${NAMES}?${new URLSearchParams({ id: mine.id, cursor: first.nextCursor })}`, 'GET', undefined, ada.auth));
		assert.equal(second.nextCursor, null);
		assert.deepEqual([...first.names, ...second.names].map((row: Json) => row.name), names);
		assert.deepEqual([...first.names, ...second.names].filter((row: Json) => row.primary).map((row: Json) => row.name), [names[0]]);
		assert.equal((await request(`${NAMES}?id=${mine.id}&cursor=bad`, 'GET', undefined, ada.auth)).status, 400);
		const both = (await request(`/api/v1/things?${new URLSearchParams({ ids: JSON.stringify([mine.id, other.id]) })}`, 'GET', undefined, bob.auth)).data.things;
		assert.deepEqual(both.map((row: Json) => row.urlName), [names[0], otherName]);
		assert.equal((await request(`/api/v1/things?id=${mine.id}`, 'DELETE', undefined, ada.auth)).status, 200);
		await opens(names[52], null, ada.auth);
	});

	await t.test('a page key and a URL name with the same text', async () => {
		const [closed, held, key] = [await save(ada.auth, PRIVATE), next(), next()];
		ok(await set(ada.auth, closed.id, held));
		const limited = await mint(ada.auth, { visibility: 'public' }), open = await save(ada.auth, PUBLIC);
		const refusals = [
			await request('/api/v1/things', 'POST', { thingtime: ['webpage'], crystal: { name: 'Shadow', blocks: [], pageKey: held }, acl: PUBLIC }, limited),
			await request('/api/v1/things', 'PATCH', { id: open.id, crystal: { name: 'Shadow', blocks: [], pageKey: held } }, limited)
		];
		assert.deepEqual(refusals.map(({ status }) => status), [403, 403]);
		ok(await request('/api/v1/things', 'POST', { thingtime: ['webpage'], crystal: { name: 'Free', blocks: [], pageKey: next() }, acl: PUBLIC }, limited));
		// For other people a shared page key is before a shared name; the full address is not affected.
		const mine = await save(ada.auth, PUBLIC), keyed = await save(bob.auth, PUBLIC, { pageKey: key });
		ok(await set(ada.auth, mine.id, key));
		assert.equal(await page(key), keyed.id);
		assert.equal(await page(key, ada.auth), mine.id);
		await opens(`${ada.username}/${key}`, mine.id);
	});

	await t.test('one refusal for a limited token', async () => {
		const id = next(), limited = await mint(ada.auth, { visibility: 'public' }), open = await save(ada.auth, PUBLIC), closed = await save(ada.auth, PRIVATE), held = next();
		made(await request('/api/v1/things', 'PUT', { id, thingtime: ['webpage'], crystal: { name: 'Private', blocks: [] }, acl: PRIVATE }, ada.auth));
		ok(await set(ada.auth, closed.id, held));
		const key = (await save(ada.auth, PRIVATE, { pageKey: next() })).crystal.pageKey;
		const [first, ...others] = [await set(limited, open.id, id), await set(limited, open.id, held), await set(limited, open.id, key)];
		assert.equal(first.status, 403);
		for (const other of others) assert.deepEqual(other, first);
	});

	await t.test('a comment under a post that opens by its link', async () => {
		for (const [acl, shown] of [[PUBLIC, true], [LINK, false]] as const) {
			const post = (await request('/api/v1/things', 'POST', { thingtime: ['post'], crystal: { type: 'text', text: 'Root' }, acl }, ada.auth)).data.post, name = next();
			const said = await request('/api/v1/things/comment', 'POST', { id: post.id, text: 'Named' }, ada.auth), id = said.data.comment?.id;
			assert.ok(id, JSON.stringify(said.data));
			ok(await set(ada.auth, id, name));
			const read = async (auth: Auth) => {
				const { data } = await request(`/api/v1/things?id=${id}`, 'GET', undefined, auth);
				assert.equal(data.thing?.id, id, JSON.stringify(data));
				return data.thing.urlName;
			};
			assert.equal(await read(ada.auth), name);
			assert.equal(await read(bob.auth), shown ? name : undefined);
			assert.equal(await read({}), shown ? name : undefined);
		}
	});

	await t.test('a name set while its Thing is deleted stays usable', async () => {
		for (let round = 0; round < 5; round += 1) {
			const [gone, after, name] = [await save(ada.auth, PUBLIC), await save(ada.auth, PUBLIC), next()];
			await Promise.all([set(ada.auth, gone.id, name), request(`/api/v1/things?id=${gone.id}`, 'DELETE', undefined, ada.auth)]);
			await opens(`${ada.username}/${name}`, null, ada.auth);
			ok(await set(ada.auth, after.id, name));
			await opens(`${ada.username}/${name}`, after.id);
		}
	});

	await t.test('a copied app follows its links by name', async () => {
		const dee = await signUp(`dee.${randomUUID().slice(0, 8).replace(/-/g, '')}`), name = next(), mine = await save(dee.auth, PUBLIC);
		const href = `/p/${dee.username}/${name}`;
		ok(await request('/api/v1/things', 'PATCH', { id: mine.id, crystal: { name: 'App', blocks: [{ id: 't1', type: 'text', text: `Open "${href}" now` }] } }, dee.auth));
		ok(await set(dee.auth, mine.id, name));
		const copied = (await request('/api/v1/things/fork', 'POST', { id: mine.id, scope: 'app' }, bob.auth)).data;
		assert.ok(copied.pageId, JSON.stringify(copied));
		const { crystal } = (await request(`/api/v1/things?id=${copied.pageId}`, 'GET', undefined, bob.auth)).data.thing;
		assert.equal(crystal.blocks[0].text, `Open "/p/${copied.pageId}" now`);
	});

	await t.test('any kind of Thing', async () => {
		const data = await save(ada.auth, PUBLIC, { hello: 'there' }, 'data'), name = next();
		ok(await set(ada.auth, data.id, name));
		assert.equal(await thing(`${ada.username}/${name}`), data.id);
		assert.equal(await page(`${ada.username}/${name}`), null);
	});

	await t.test('the request', async () => {
		const mine = await save(ada.auth, PUBLIC);
		for (const body of [{}, { operation: 'set', id: mine.id }, { operation: 'toString', name: 'a' }, { operation: 'set', id: mine.id, name: { $ne: null } }, { operation: 'release', name: 'a', id: mine.id }])
			assert.equal((await request(NAMES, 'POST', body, ada.auth)).status, 400, JSON.stringify(body));
		assert.equal((await request(NAMES, 'GET', undefined, ada.auth)).status, 400);
		assert.equal((await request(NAMES, 'DELETE', undefined, ada.auth)).status, 405);
		const manifest = await request('/api/v1/capabilities');
		assert.equal(manifest.data.features['api.thing-url-names']?.version ?? manifest.data.features['api.thing-url-names'], '1.0.0');
	});
});
