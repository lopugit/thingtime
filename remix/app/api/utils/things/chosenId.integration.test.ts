import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { waitToRetry } from '../../../tests/waitToRetry';

// A new Thing may have an id that its maker chose. An id that a Thing had stays
// with the account of that Thing after a deletion, and a credential with a limit
// may use it again only for a Thing that it made, or deleted and may also change. Needs a
// disposable stack, TT_SHARED_TEST_URL, and its database, TT_SHARED_TEST_MONGO.
const base = process.env.TT_SHARED_TEST_URL, mongo = process.env.TT_SHARED_TEST_MONGO;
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
const signUp = async (): Promise<Auth> => {
	const username = `chosen${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') };
};
const tokenIds = new Map<Auth, string>();
const mint = async (auth: Auth, limits: Json, scopes = ['things']): Promise<Auth> => {
	const { data } = await request('/api/v1/tokens', 'POST', { name: 'Chosen id', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, auth);
	assert.ok(data.token, JSON.stringify(data));
	const token = { Authorization: `Bearer ${data.token}` };
	tokenIds.set(token, data.tokenInfo.id);
	return token;
};
const newId = () => `chosen-${randomUUID()}`;
const crystals: Record<string, () => Json> = {
	component: () => ({ name: 'Part', componentKey: newId(), version: 1, render: { tag: 'p', children: ['part'] } }),
	action: () => ({ name: 'Do', actionKey: newId(), version: 1, capabilities: [], steps: [{ op: 'return', value: 1 }] }),
	webpage: () => ({ name: 'Page', pageKey: newId(), version: 1, blocks: [] }),
	schema: () => ({ name: newId(), fields: [{ name: 'title', type: 'string' }] }),
	data: () => ({ title: 'A' }),
	folder: () => ({ name: 'Folder' }),
	post: () => ({ type: 'text', text: 'Post' }),
	comment: () => ({ text: 'Comment' })
};
type Make = (auth: Auth, id: string, kind?: string, more?: Json) => Promise<Answer>;
const body = (id: string, kind: string, more: Json): Json => ({ thingtime: [kind], crystal: crystals[kind](), acl: ['tt:all'], ...more, shareId: id, id });
const post: Make = (auth, id, kind = 'component', more = {}) => request('/api/v1/things', 'POST', body(id, kind, more), auth);
const put: Make = (auth, id, kind = 'component', more = {}) => request('/api/v1/things', 'PUT', body(id, kind, more), auth);
const remove = async (auth: Auth, id: string) => assert.equal((await request('/api/v1/things', 'DELETE', { id }, auth)).status, 200, 'the deletion');
const made = (answer: Answer, id: string, label?: string) => assert.equal((answer.data.thing ?? answer.data.post)?.id, id, `${label ?? 'made'}: ${JSON.stringify(answer.data)}`);
const deleted = async (auth: Auth, kind = 'component', more: Json = {}, by = auth) => {
	const id = newId();
	made(await post(auth, id, kind, more), id);
	await remove(by, id);
	return id;
};

test('a chosen id that a Thing had before', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const owner = await signUp(), other = await signUp();

	// What a Thing that exists answers.
	const living = newId();
	made(await post(owner, living), living);
	const answers = [await post(other, living), await put(other, living)];
	assert.deepEqual(answers.map(({ status }) => status), [409, 404]);
	const refused = async (auth: Auth, id: string, kind = 'component', more: Json = {}, puts = true) => {
		assert.deepEqual(await post(auth, id, kind, more), answers[0], 'POST answers as for a Thing that exists');
		if (puts) assert.deepEqual(await put(auth, id, kind, more), answers[1], 'PUT answers as for a Thing that exists');
		assert.equal((await request(`/api/v1/things?id=${id}`, 'GET', undefined, auth)).data.thing, undefined, 'nothing was saved');
	};

	await t.test('stays with its account', async (t) => {
		for (const kind of Object.keys(crystals).filter((kind) => kind !== 'comment')) await t.test(kind, async () => refused(other, await deleted(owner, kind), kind));
		await t.test('for another kind', async () => refused(other, await deleted(owner, 'data'), 'component'));
		await t.test('for a private Thing', async () => refused(other, await deleted(owner, 'component', { acl: ['tt:user'] })));
		await t.test('for an id that the server made', async () => {
			const { data } = await request('/api/v1/things', 'POST', { thingtime: ['component'], crystal: crystals.component() }, owner);
			await remove(owner, data.thing.id);
			await refused(other, data.thing.id);
		});
		await t.test('for what was deleted with a Thing', async () => {
			const parent = newId(), child = newId();
			made(await post(owner, parent, 'post'), parent);
			made(await post(owner, child, 'comment', { acl: undefined, targetId: parent }), child);
			await remove(owner, parent);
			assert.equal((await request(`/api/v1/things?id=${child}`, 'GET', undefined, owner)).data.thing, undefined);
			await refused(other, child);
		});
		await t.test('for a token of another account', async () => refused(await mint(other, {}), await deleted(owner)));
		await t.test('on a page that names it', async () => {
			const id = newId();
			made(await post(owner, id), id);
			const page = (await request('/api/v1/things', 'POST', { thingtime: ['webpage'], acl: ['tt:all'], crystal: { name: 'P', blocks: [{ id: 'part', type: 'component', component: id }] } }, owner)).data.thing;
			await remove(owner, id);
			await refused(other, id);
			assert.equal((await request(`/api/v1/webpages/resolve?id=${page.id}`, 'GET', undefined, owner)).data.refs?.[id] ?? null, null);
		});
		await t.test('while the deletion runs', async () => {
			for (let turn = 0; turn < 8; turn += 1) {
				const id = newId();
				made(await post(owner, id), id);
				const [, first, second] = await Promise.all([remove(owner, id), post(other, id), put(other, id)]);
				assert.deepEqual([first.status, second.status], [409, 404], JSON.stringify([first.data, second.data]));
				await refused(other, id);
			}
		});
	});

	await t.test('can be used again by its account', async (t) => {
		for (const [name, make] of [['POST', post], ['PUT', put]] as const) for (const [who, auth] of [['the owner', owner], ['a token without a limit', await mint(owner, {})]] as const)
			await t.test(`${name}, ${who}`, async () => {
				const id = await deleted(owner);
				made(await make(auth, id), id);
			});
		await t.test('in a recovery from History', async () => {
			const id = await deleted(owner), mine = (await request(`/api/v1/things?id=${living}`, 'GET', undefined, owner)).data.thing.author.id;
			const scope = (await request(`/api/v1/timeline?ownerId=${mine}`, 'GET', undefined, owner)).data;
			const path = `/api/v1/timeline?ownerId=${mine}&dataPlane=${encodeURIComponent(scope.dataPlane)}`;
			const { entries } = (await request(`${path}&thingId=${id}`, 'GET', undefined, owner)).data;
			const step = { eventId: entries.find((entry: Json) => entry.event.operation === 'delete').event.id, mode: 'restore', recover: true };
			const { preview } = (await request(path, 'POST', { command: 'preview-version', ...step }, owner)).data;
			const back = await request(path, 'POST', { command: 'apply-version', ...step, operationId: randomUUID(), expectedHeadId: preview.expectedHeadId, expectedRecovery: preview.recoveryFingerprint }, owner);
			assert.equal(back.status, 200, JSON.stringify(back.data));
			made(await request(`/api/v1/things?id=${id}`, 'GET', undefined, owner), id);
		});
		await t.test('also when another account had it too', { skip: !mongo && 'Set TT_SHARED_TEST_MONGO' }, async () => {
			assert.match(new URL(mongo!).hostname, /^(127\.0\.0\.1|localhost)$/);
			const client = await new MongoClient(mongo!).connect();
			try {
				const things = client.db().collection('things_v2'), id = await deleted(owner);
				const rows = await things.find({ targetId: id, thingtime: 'timeline-branch-head' }).toArray();
				assert.equal(rows.length, 1);
				await things.deleteMany({ _id: { $in: rows.map((row) => row._id) } });
				made(await post(other, id), id);
				await remove(other, id);
				await things.insertMany(rows);
				for (const auth of [owner, other]) {
					made(await put(auth, id), id);
					await remove(auth, id);
				}
				await refused(await signUp(), id);
			} finally { await client.close(); }
		});
	});

	const origin = 'https://chosen.example';
	const app = async (scopes = ['profile', 'app-data']) => {
		const { data } = await request('/api/v1/apps', 'POST', { name: 'Chosen', origins: [origin] }, owner);
		const grant = (await request('/api/v1/oauth/authorize', 'POST', { clientId: data.app.clientId, origin, scope: scopes.join(' '), scopes }, owner)).data;
		assert.ok(grant.token, JSON.stringify(grant));
		return { Authorization: `Bearer ${grant.token}` };
	};
	const limited: { name: string; auth: () => Promise<Auth>; more?: Json; createOnly?: true }[] = [
		{ name: 'a token with a read limit', auth: () => mint(owner, { visibility: 'public' }) },
		{ name: 'a token that changes only what it created', auth: () => mint(owner, { onlyCreatedThings: true }) },
		{ name: 'a token that may only create', auth: () => mint(owner, {}, ['things.read', 'things.create']), createOnly: true },
		{ name: 'an app with its own data', auth: () => app(), more: { acl: ['tt:user'] } }
	];
	for (const { name, auth: connect, more, createOnly } of limited) await t.test(name, async (t) => {
		const auth = await connect(), unlimited = await mint(owner, {}), ways = createOnly ? [post] : [post, put];
		await t.test('does not use the id of a deleted Thing of the owner', async () => {
			for (const kind of ['component', 'action', 'webpage', 'schema', 'data']) await refused(auth, await deleted(owner, kind), kind, more, !createOnly);
			await refused(auth, await deleted(owner, 'component', {}, unlimited), 'component', more, !createOnly);
		});
		await t.test('uses the id of its own Thing that the owner deleted', async () => {
			for (const make of ways) {
				const id = await deleted(auth, 'component', more, owner);
				made(await make(auth, id, 'component', more), id);
			}
		});
		await t.test('does not use it after the owner made it again', async () => {
			const id = await deleted(auth, 'component', more, owner);
			made(await post(owner, id), id);
			await remove(owner, id);
			await refused(auth, id, 'component', more, !createOnly);
		});
		await t.test('does not use the id of another credential', async () => refused(await connect(), await deleted(auth, 'component', more, owner), 'component', more, !createOnly));
		if (!createOnly) await t.test('uses the id of what it deleted', async () => {
			for (const make of ways) {
				const id = await deleted(auth, 'component', more);
				made(await make(auth, id, 'component', more), id, 'the first time');
				await remove(auth, id);
				made(await make(auth, id, 'component', more), id, 'the second time');
			}
		});
	});
	await t.test('a token with a read limit uses the id of a Thing of the owner that it deleted', async () => {
		const auth = await mint(owner, { visibility: 'public' });
		for (const make of [post, put]) {
			const id = await deleted(owner, 'component', {}, auth);
			made(await make(auth, id), id);
		}
	});
	const unchanging = ['things.read', 'things.create', 'things.delete'];
	for (const [who, connect] of [['a token', () => mint(owner, {}, unchanging)], ['an app', () => app(['profile', ...unchanging.map((id) => `account.${id}`)])]] as const) await t.test(`${who} that may create and delete, but not change`, async (t) => {
		const auth = await connect();
		for (const kind of ['component', 'webpage', 'action']) await t.test(`does not use the id of a Thing of the owner that it deleted: ${kind}`, async () => {
			const id = newId();
			made(await post(owner, id, kind), id);
			const block = kind === 'action' ? { id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': id } } : { id: 'part', type: 'component', component: id };
			const page = kind === 'webpage' ? id : (await request('/api/v1/things', 'POST', { thingtime: ['webpage'], acl: ['tt:all'], crystal: { name: 'P', blocks: [block] } }, owner)).data.thing.id;
			const read = async () => {
				if (kind === 'action') return (await request('/api/v1/actions/run', 'POST', { action: id, inputs: {}, sharedRoot: page }, other)).data.result ?? null;
				const { data } = await request(`/api/v1/webpages/resolve?id=${page}`, 'GET', undefined, other);
				return (kind === 'webpage' ? data.page?.id : data.refs?.[id]) ?? null;
			};
			assert.equal(await read(), kind === 'action' ? 1 : id, 'the other person reads it');
			assert.notEqual((await request('/api/v1/things', 'PATCH', { id, crystal: { description: 'x' } }, auth)).status, 200);
			await remove(auth, id);
			await refused(auth, id, kind, {}, false);
			assert.equal((await put(auth, id, kind)).status, 403);
			assert.equal(await read(), null);
			made(await post(owner, id, kind), id, 'the owner');
		});
		await t.test('uses the id of its own', async () => {
			for (const kind of ['component', 'webpage', 'action']) for (const by of [auth, owner]) {
				const id = await deleted(auth, kind, {}, by);
				made(await post(auth, id, kind), id);
			}
		});
	});
	await t.test('what is deleted with a Thing', async (t) => {
		// The parent is open to the token, the owner's child is not, and the token's own child is.
		const child = async (auth: Auth, parent: string, kind: string) => {
			const id = newId();
			const { data, status } = await request('/api/v1/things', 'POST', { thingtime: [kind], crystal: kind === 'comment' ? crystals.comment() : {}, targetId: parent, shareId: id }, auth);
			assert.equal(status, 200, JSON.stringify(data));
			return id;
		};
		const check = async (auth: Auth, parent: string, kind: string) => {
			const theirs = await child(owner, parent, kind), own = await child(auth, parent, 'comment');
			assert.notEqual((await request('/api/v1/things', 'PATCH', { id: theirs, crystal: { text: 'x' } }, auth)).status, 200, 'the token cannot change it');
			await remove(auth, parent);
			assert.equal((await request(`/api/v1/things?id=${theirs}`, 'GET', undefined, owner)).data.thing, undefined);
			await refused(auth, theirs);
			made(await post(auth, own), own, 'its own child');
			made(await post(owner, theirs), theirs, 'the owner');
		};
		await t.test('a public parent and a private child', async () => {
			const parent = newId();
			made(await post(owner, parent, 'post'), parent);
			await check(await mint(owner, { visibility: 'public' }), parent, 'save');
		});
		await t.test('a parent with a grant and a child without it', async () => {
			const parent = newId(), auth = await mint(owner, { onlyCreatedThings: true });
			made(await post(owner, parent, 'post', { tokenAcl: [`tt:token/${tokenIds.get(auth)}`] }), parent);
			await check(auth, parent, 'comment');
		});
	});
	await t.test('an id that nobody had is free', async () => {
		for (const [auth, make] of [[owner, post], [other, put]] as const) {
			const id = newId();
			made(await make(auth, id), id);
		}
	});
});
