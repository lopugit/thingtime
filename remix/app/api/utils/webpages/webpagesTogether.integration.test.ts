import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { MongoClient } from 'mongodb';
import { waitToRetry } from '../../../tests/waitToRetry';
import { subscriptionShareId } from '../subscriptions/subscriptionIdentity';

// GET /api/v1/webpages/resolve?ids=<a>,<b> answers each page exactly as ?id=
// answers it to the same caller. Opt-in: set TT_SHARED_TEST_URL to a dev stack
// on its own disposable MongoDB, and TT_SHARED_TEST_MONGO to that database.
const base = process.env.TT_SHARED_TEST_URL, mongo = process.env.TT_SHARED_TEST_MONGO;
type Json = Record<string, any>;
type Auth = Record<string, string>;
type Answer = { status: number; data: Json; headers: Headers };

const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<Answer> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		if (response.status !== 429) return { status: response.status, data: await response.json(), headers: response.headers };
		await waitToRetry(response);
	}
};
const done = async (path: string, method: string, body: Json, auth: Auth): Promise<Json> => {
	const { status, data } = await request(path, method, body, auth);
	assert.ok(status === 200 || status === 201, `${method} ${path} ${status} ${data.error}`);
	return data;
};
const signUp = async () => {
	const username = `pages${randomUUID().replace(/-/g, '').slice(0, 12)}`;
	const { status, data, headers } = await request('/api/v1/auth/register', 'POST', { username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` });
	assert.equal(status, 200, data.error);
	return { username, id: data.user.id as string, auth: { Cookie: headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') } as Auth };
};
const resolve = (query: string, auth: Auth) => request(`/api/v1/webpages/resolve?${query}`, 'GET', undefined, auth);

test('several pages in one read', { skip: !(base && mongo) && 'Set TT_SHARED_TEST_URL and TT_SHARED_TEST_MONGO to a disposable stack' }, async (t) => {
	for (const url of [base!, mongo!]) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost)$/);
	const client = await MongoClient.connect(mongo!);
	t.after(() => client.close());
	const things = client.db().collection<Json>('things_v2');
	const owner = await signUp(), other = await signUp(), word = randomUUID().slice(0, 8);
	const make = async (kind: string, crystal: Json, acl: string[], account = owner): Promise<Json> => (await done('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl }, account.auth)).thing;
	const component = await make('component', { name: 'Card', componentKey: `card-${word}`, version: 1, render: { tag: 'p', children: ['Card'] } }, ['tt:user']);
	const page = (name: string, acl: string[], account = owner) => make('webpage', { name, pageKey: `${name}-${word}`, blocks: account === owner ? [{ id: 'card', type: 'component', component: component.id }] : [] }, acl, account);
	const open = await page('open', ['tt:all']), closed = await page('closed', ['tt:user']), hidden = await page('hidden', ['tt:hidden']);
	const chosen = await page('chosen', ['tt:custom', `tt:user/${other.username}`]), theirs = await page('theirs', ['tt:user'], other), held = await page('held', ['tt:all']);
	const { matchedCount } = await things.updateOne({ shareId: held.id }, { $set: { executionHold: { version: 1, operationId: 'restore', completionEventId: 'never', rootId: held.id, binding: 'a'.repeat(64) } } });
	assert.equal(matchedCount, 1, 'TT_SHARED_TEST_MONGO is the database of this stack');
	// One page key that both people use: each caller gets their own page.
	const [mine, yours] = [await make('webpage', { name: 'Shell', pageKey: `shell-${word}`, blocks: [] }, ['tt:user']), await make('webpage', { name: 'Shell', pageKey: `shell-${word}`, blocks: [] }, ['tt:user'], other)];
	const { token } = await done('/api/v1/tokens', 'POST', { name: 'Narrow', scopes: ['things.read'], expiresInMs: 3_600_000, visibility: 'public', onlyCreatedThings: true, sandboxReads: false }, owner.auth);
	const ids = [open.id, closed.id, hidden.id, chosen.id, theirs.id, held.id, `missing-${word}`, 'not an id!', `closed-${word}`, `shell-${word}`, `${owner.username}/open-${word}`];
	const callers: Record<string, Auth> = { owner: owner.auth, 'another person': other.auth, 'nobody signed in': {}, 'a narrow token': { Authorization: `Bearer ${token}` } };

	const seen: Record<string, number[]> = {}, heldOnes: Record<string, boolean> = {};
	for (const [name, auth] of Object.entries(callers)) await t.test(`the same answers for ${name}`, async () => {
		const together = await resolve(`ids=${ids.map(encodeURIComponent).join(',')}`, auth);
		assert.equal(together.status, 200, JSON.stringify(together.data));
		assert.equal(together.headers.get('cache-control'), 'private, no-store');
		assert.deepEqual(together.data.pages.map((entry: Json) => entry.id), ids, 'in the asked order');
		for (const [index, id] of ids.entries()) {
			const { status, data } = await resolve(`id=${encodeURIComponent(id)}`, auth);
			assert.deepEqual(together.data.pages[index], { id, status, body: data }, id);
		}
		const one = together.data.pages[ids.indexOf(held.id)];
		heldOnes[name] = one.body.page?.executionHeld === true;
		seen[name] = together.data.pages.map((entry: Json) => entry.status);
	});

	await t.test('the callers do differ', async () => {
		assert.deepEqual([heldOnes.owner, heldOnes['nobody signed in']], [true, true]);
		const reads = (name: string, id: string) => seen[name][ids.indexOf(id)] === 200;
		assert.deepEqual(Object.keys(callers).map((name) => [open, closed, chosen, theirs].map(({ id }) => reads(name, id))), [[true, true, true, false], [true, false, true, true], [true, false, false, false], [true, false, false, false]]);
		const shell = async (auth: Auth) => (await resolve(`ids=shell-${word},missing-${word}`, auth)).data.pages[0].body.page?.id;
		assert.deepEqual([await shell(owner.auth), await shell(other.auth), await shell({})], [mine.id, yours.id, undefined]);
	});

	await t.test('equal ids are one, and a link key or another target is refused', async () => {
		assert.deepEqual((await resolve(`ids=${open.id},%20${open.id},,${closed.id}`, owner.auth)).data.pages.map((entry: Json) => entry.id), [open.id, closed.id]);
		for (const query of ['ids=', 'ids=,', `ids=${open.id}&key=k`, `ids=${open.id}&id=${open.id}`, `ids=${open.id}&path=/`, `ids=${open.id}&global=1`]) assert.equal((await resolve(query, owner.auth)).status, 400, query);
	});

	await t.test('each id counts against the rate limit', async () => {
		const person = await signUp();
		// Every built-in tier is unlimited; this account may read five pages a minute.
		const { matchedCount } = await things.updateOne({ thingtime: 'subscription', shareId: subscriptionShareId('user', person.id) }, { $set: { 'crystal.overrides': { pageViewsPerMinute: 5 } } });
		assert.equal(matchedCount, 1);
		const read = async (query: string) => (await fetch(`${base}/api/v1/webpages/resolve?${query}`, { headers: person.auth })).status;
		assert.deepEqual([await read('ids=a,b,c,a'), await read('ids=a,b,c'), await read('ids=a,b'), await read('id=a')], [200, 429, 200, 429]);
	});
});
