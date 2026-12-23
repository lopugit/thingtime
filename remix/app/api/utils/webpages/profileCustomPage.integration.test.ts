import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

// Real API check for profile.customPageId (api.users-profile 1.4.0): the saved
// profile page's own audience decides who is told its id.
// Opt-in: TT_FUNCTIONAL_TEST_URL=http://127.0.0.1:<port> against a local stack on a disposable database.
const base = process.env.TT_FUNCTIONAL_TEST_URL;
const request = async (cookie: string, path: string, method = 'GET', body?: unknown) => {
	const response = await fetch(new URL(path, base), {
		method,
		headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return { response, data: await response.json() };
};
// Throwaway accounts; the generated passwords are never printed.
const register = async (prefix: string) => {
	assert.ok(['localhost', '127.0.0.1'].includes(new URL(base!).hostname), 'Use a local test server');
	const username = `${prefix}${randomBytes(5).toString('hex')}`;
	const { response, data } = await request('', '/api/v1/auth/register', 'POST', { username, email: `${username}@example.invalid`, password: randomBytes(24).toString('hex') });
	assert.ok(response.ok, `Test session failed (${response.status})`);
	const cookie = response.headers
		.getSetCookie()
		.map((value) => value.split(';')[0])
		.join('; ');
	return { username, cookie, id: String(data.user.id) };
};

test('a profile names its saved page only to viewers the page is shared with', { skip: !base }, async () => {
	const owner = await register('profowner');
	const visitor = await register('profvisitor');
	const others = { visitor: visitor.cookie, anonymous: '' };
	const customPageId = async (cookie: string) => {
		const { response, data } = await request(cookie, `/api/v1/users/profile?username=${owner.username}`);
		assert.equal(response.status, 200, data.error);
		return data.profile.customPageId;
	};
	const resolvePage = (cookie: string, id: string) => request(cookie, `/api/v1/webpages/resolve?id=${encodeURIComponent(id)}`);
	const created = new Set<string>();
	const install = async (body: Record<string, unknown> = {}) => {
		const { response, data } = await request(owner.cookie, '/api/v1/webpages/suites/install', 'POST', { key: 'thingtime', ...body });
		assert.equal(response.status, 200, data.error);
		for (const group of ['schemaIds', 'componentIds', 'actionIds', 'pageIds']) for (const id of Object.values(data[group] || {})) created.add(String(id));
		for (const id of data.dataIds || []) created.add(String(id));
		if (data.appId) created.add(data.appId);
		return data;
	};
	const setAcl = async (id: string, acl: string[]) => {
		const { response, data } = await request(owner.cookie, '/api/v1/things', 'PATCH', { id, acl });
		assert.equal(response.status, 200, data.error);
	};
	const assertHidden = async (id: string) => {
		for (const [who, cookie] of Object.entries(others)) {
			assert.equal(await customPageId(cookie), null, who);
			assert.equal((await resolvePage(cookie, id)).response.status, 404, who);
		}
		assert.equal(await customPageId(owner.cookie), id);
	};
	const assertShared = async (id: string) => {
		for (const [who, cookie] of Object.entries(others)) {
			assert.equal(await customPageId(cookie), id, who);
			const { response, data } = await resolvePage(cookie, id);
			assert.equal(response.status, 200, data.error);
			// 'user' means the caller owns the page, so a visitor gets 'system'.
			assert.equal(data.source, 'system', who);
			assert.deepEqual([data.page.id, data.page.author.id], [id, owner.id], who);
			assert.equal(data.page.crystal.blocks.length, 5, who);
			const refs = Object.values(data.refs);
			assert.equal(refs.length, 5, who);
			assert.ok(refs.every(Boolean), `${who}: a profile section Component is unreadable`);
			assert.deepEqual(new Set(data.components.map((component: any) => component.id)), new Set(refs), who);
		}
	};

	try {
		for (const cookie of [...Object.values(others), owner.cookie]) assert.equal(await customPageId(cookie), null);

		const pageId = String((await install()).pageIds.profile);
		await assertHidden(pageId);

		await setAcl(pageId, ['tt:all']);
		await assertShared(pageId);

		// A reset restores the content and keeps the audience.
		const reset = await install({ pages: ['profile'] });
		assert.equal(reset.pageIds.profile, pageId);
		await assertShared(pageId);

		// Only the exact link opens a hidden page, so the profile does not name it.
		await setAcl(pageId, ['tt:user', 'tt:hidden']);
		for (const cookie of Object.values(others)) assert.equal(await customPageId(cookie), null);

		await setAcl(pageId, ['tt:user']);
		await assertHidden(pageId);
	} finally {
		// Exact fixture-created Things only; never discover and delete account data.
		for (const id of created) {
			const removed = await request(owner.cookie, `/api/v1/things?id=${encodeURIComponent(id)}`, 'DELETE');
			assert.ok(removed.response.ok || removed.response.status === 404, `Could not remove fixture Thing (${removed.response.status})`);
		}
	}
});

// The owner switch shares the page, and through it what the page names. It
// lends no account authority: a list or search on the page runs as nobody, so
// the owner's other private rows never reach a visitor.
test('a shared profile page shows visitors no private rows it does not name', { skip: !base }, async () => {
	const owner = await register('profdata');
	const visitor = await register('profguest');
	const created: string[] = [];
	const create = async (thingtime: string[], crystal: unknown, acl = ['tt:user']) => {
		const { response, data } = await request(owner.cookie, '/api/v1/things', 'POST', { thingtime, crystal, acl });
		assert.equal(response.status, 200, JSON.stringify(data));
		created.push(data.thing.id);
		return data.thing;
	};
	try {
		const key = `profile-rows-${randomBytes(5).toString('hex')}`;
		const installed = await request(owner.cookie, '/api/v1/webpages/suites/install', 'POST', { key: 'thingtime', pages: ['profile'] });
		assert.equal(installed.response.status, 200, installed.data.error);
		for (const group of ['schemaIds', 'componentIds', 'actionIds', 'pageIds']) created.push(...Object.values(installed.data[group] || {}).map(String));
		const pageId = String(installed.data.pageIds.profile);

		const schema = await create(['schema'], { name: `${key}-schema`, title: 'Profile rows', fields: [{ name: 'value', type: 'string', required: true, description: 'Fixture value' }] });
		const row = (value: string, acl?: string[]) => create(['data'], { schemaId: schema.id, value }, acl);
		const secret = await row('Private row');
		const named = await row('Row the page names');
		const open = await row('Public row', ['tt:all']);
		const action = (name: string, capabilities: unknown[], steps: unknown[]) => create(['action'], { name, actionKey: `${key}-${name}`, version: 1, capabilities, steps });
		const read = [{ capability: 'things.read', schemas: [schema.id] }];
		const listOwn = await action('own', read, [{ op: 'things.search', schema: schema.id, scope: 'own' }, { op: 'return', value: '$step.1' }]);
		const listPublic = await action('public', read, [{ op: 'things.search', schema: schema.id, scope: 'public' }, { op: 'return', value: '$step.1' }]);
		const readNamed = await action('named', read, [{ op: 'things.get', id: named.id }, { op: 'return', value: '$step.1' }]);
		const remove = await action('remove', [{ capability: 'things.delete', schemas: [schema.id] }], [{ op: 'things.delete', id: named.id }]);
		const offPage = await action('off-page', read, [{ op: 'things.get', id: secret.id }, { op: 'return', value: '$step.1' }]);
		const list = await create(['component'], { name: 'Profile rows', componentKey: key, version: 1, render: { tag: 'div', children: [{ tag: 'button', ttAction: remove.id, children: ['Remove'] }] } });
		const blocks = [listOwn, listPublic, readNamed].map((source, index) => ({ id: `rows-${index}`, type: 'component', component: list.id, source: { action: source.id } }));
		const saved = await request(owner.cookie, '/api/v1/things', 'PATCH', { id: pageId, crystal: { blocks } });
		assert.equal(saved.response.status, 200, saved.data.error);
		const shared = await request(owner.cookie, '/api/v1/things', 'PATCH', { id: pageId, acl: ['tt:all'] });
		assert.equal(shared.response.status, 200, shared.data.error);

		for (const [who, cookie] of Object.entries({ visitor: visitor.cookie, anonymous: '' })) {
			const run = (id: string) => request(cookie, '/api/v1/actions/run', 'POST', { action: id, sharedRoot: pageId });
			const ids = async (id: string) => {
				const { data } = await run(id);
				assert.equal(data.status, 'ok', `${who}: ${data.error}`);
				return data.result.map((item: any) => item.id);
			};
			assert.deepEqual(await ids(listOwn.id), [], `${who}: a list on a shared page must not read the owner's rows`);
			assert.deepEqual(await ids(listPublic.id), [open.id], who);
			// Exactly the row an Action on the page names by id is shared with the page.
			assert.equal((await run(readNamed.id)).data.result?.id, named.id, who);
			assert.equal((await run(offPage.id)).response.status, 404, `${who}: an Action the page does not include`);
			const removed = await run(remove.id);
			assert.notEqual(removed.data.status, 'ok', `${who}: a shared page is read only`);
			for (const id of [secret.id, named.id]) assert.equal((await request(cookie, `/api/v1/things?id=${id}`)).response.status, 404, who);
			assert.equal((await request(cookie, `/api/v1/things?id=${secret.id}&sharedRoot=${pageId}`)).response.status, 404, who);
		}
		assert.equal((await request(owner.cookie, `/api/v1/things?id=${named.id}`)).response.status, 200, 'The named row survives visitor runs');
	} finally {
		// Exact fixture-created Things only; never discover and delete account data.
		for (const id of created.reverse()) {
			const removed = await request(owner.cookie, `/api/v1/things?id=${encodeURIComponent(id)}`, 'DELETE');
			assert.ok(removed.response.ok || removed.response.status === 404, `Could not remove fixture Thing (${removed.response.status})`);
		}
	}
});
