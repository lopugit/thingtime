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

// One visitor serves every test: local sign-ups are limited to ten in 15 minutes.
let visitorAccount: ReturnType<typeof register> | undefined;
const registerVisitor = () => (visitorAccount ||= register('profvisitor'));

// The owner's installed profile page plus exact-id cleanup of what a test adds.
const profileFixture = async (owner: { cookie: string }) => {
	const created: string[] = [];
	const create = async (thingtime: string[], crystal: unknown, acl = ['tt:user']) => {
		const { response, data } = await request(owner.cookie, '/api/v1/things', 'POST', { thingtime, crystal, acl });
		assert.equal(response.status, 200, JSON.stringify(data));
		created.push(data.thing.id);
		return data.thing;
	};
	const installed = await request(owner.cookie, '/api/v1/webpages/suites/install', 'POST', { key: 'thingtime', pages: ['profile'] });
	assert.equal(installed.response.status, 200, installed.data.error);
	for (const group of ['schemaIds', 'componentIds', 'actionIds', 'pageIds']) created.push(...Object.values(installed.data[group] || {}).map(String));
	const pageId = String(installed.data.pageIds.profile);
	const key = `profile-rows-${randomBytes(5).toString('hex')}`;
	const schema = await create(['schema'], { name: `${key}-schema`, title: 'Profile rows', fields: [{ name: 'value', type: 'string', required: true, description: 'Fixture value' }] });
	return {
		key, pageId, schema, create,
		row: (value: string, acl?: string[]) => create(['data'], { schemaId: schema.id, value }, acl),
		action: (name: string, capabilities: unknown[], steps: unknown[]) => create(['action'], { name, actionKey: `${key}-${name}`, version: 1, capabilities, steps }),
		// Put the blocks on the page, then make the page public: the owner switch.
		share: async (blocks: unknown[]) => {
			for (const body of [{ crystal: { blocks } }, { acl: ['tt:all'] }]) {
				const { response, data } = await request(owner.cookie, '/api/v1/things', 'PATCH', { id: pageId, ...body });
				assert.equal(response.status, 200, data.error);
			}
		},
		// Exact fixture-created Things only; never discover and delete account data.
		cleanup: async () => {
			for (const id of created.reverse()) {
				const removed = await request(owner.cookie, `/api/v1/things?id=${encodeURIComponent(id)}`, 'DELETE');
				assert.ok(removed.response.ok || removed.response.status === 404, `Could not remove fixture Thing (${removed.response.status})`);
			}
		}
	};
};

test('a profile names its saved page only to viewers the page is shared with', { skip: !base }, async () => {
	const owner = await register('profowner');
	const visitor = await registerVisitor();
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
	const visitor = await registerVisitor();
	const fixture = await profileFixture(owner);
	const { pageId, schema, row, action, create } = fixture;
	try {
		const secret = await row('Private row');
		const named = await row('Row the page names');
		const open = await row('Public row', ['tt:all']);
		const read = [{ capability: 'things.read', schemas: [schema.id] }];
		const listOwn = await action('own', read, [{ op: 'things.search', schema: schema.id, scope: 'own' }, { op: 'return', value: '$step.1' }]);
		const listPublic = await action('public', read, [{ op: 'things.search', schema: schema.id, scope: 'public' }, { op: 'return', value: '$step.1' }]);
		const readNamed = await action('named', read, [{ op: 'things.get', id: named.id }, { op: 'return', value: '$step.1' }]);
		const remove = await action('remove', [{ capability: 'things.delete', schemas: [schema.id] }], [{ op: 'things.delete', id: named.id }]);
		const offPage = await action('off-page', read, [{ op: 'things.get', id: secret.id }, { op: 'return', value: '$step.1' }]);
		const list = await create(['component'], { name: 'Profile rows', componentKey: fixture.key, version: 1, render: { tag: 'div', children: [{ tag: 'button', ttAction: remove.id, children: ['Remove'] }] } });
		await fixture.share([listOwn, listPublic, readNamed].map((source, index) => ({ id: `rows-${index}`, type: 'component', component: list.id, source: { action: source.id } })));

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
		await fixture.cleanup();
	}
});

// A run grant lets the one person it names run an Action with its owner's
// authority. Sharing the page the Action sits on must not extend that grant.
test('a run grant on a shared profile page serves only the person it names', { skip: !base }, async () => {
	const owner = await register('profgrant');
	const grantee = await register('profnamed');
	const visitor = await registerVisitor();
	const fixture = await profileFixture(owner);
	const { pageId, schema, row, action, create } = fixture;
	try {
		const secret = await row('Private row');
		const list = await action('granted-list', [{ capability: 'things.read', schemas: [schema.id] }], [{ op: 'things.search', schema: schema.id, scope: 'own' }, { op: 'return', value: '$step.1' }]);
		const edit = await action('granted-edit', [{ capability: 'things.update', schemas: [schema.id] }], [{ op: 'things.update', id: secret.id, values: { value: 'Changed by a run' } }, { op: 'return', value: 'Changed' }]);
		const card = await create(['component'], { name: 'Granted rows', componentKey: fixture.key, version: 1, render: { tag: 'div', children: [{ tag: 'button', ttAction: edit.id, children: ['Change'] }] } });
		await fixture.share([{ id: 'granted', type: 'component', component: card.id, source: { action: list.id } }]);

		// The owner approves what each Action may touch, then names one person.
		const everyField = { schemaId: schema.id, fields: '*' };
		for (const [id, scope] of [[list.id, { read: [everyField], create: [], update: [] }], [edit.id, { read: [everyField], create: [], update: [everyField] }]] as const) {
			const review = await request(owner.cookie, `/api/v1/actions/run-scope?action=${id}`);
			assert.equal(review.response.status, 200, review.data.error);
			assert.equal(review.data.reason, null);
			const approved = await request(owner.cookie, '/api/v1/actions/run-scope', 'POST', { action: id, program: review.data.program, expectedRevision: null, scope });
			assert.equal(approved.response.status, 200, approved.data.error);
			const granted = await request(owner.cookie, '/api/v1/things/acl', 'POST', { id, operation: 'add', entries: [`tt:user/${grantee.username}`], family: 'run' });
			assert.equal(granted.response.status, 200, granted.data.error);
		}
		const run = (cookie: string, id: string, delegated: boolean) => request(cookie, '/api/v1/actions/run', 'POST', { action: id, sharedRoot: pageId, ...(delegated ? { delegated: true } : {}) });
		const recorded = async () => {
			const counts: number[] = [];
			for (const id of [list.id, edit.id]) {
				const { response, data } = await request(owner.cookie, `/api/v1/actions/runs?action=${id}`);
				assert.equal(response.status, 200, data.error);
				counts.push(data.runs.length);
			}
			return counts;
		};

		// The grant works for the person it names: they read the owner's row.
		const named = await run(grantee.cookie, list.id, true);
		assert.equal(named.data.mode, 'delegated', named.data.error);
		assert.deepEqual(named.data.result.map((item: any) => item.id), [secret.id]);
		const before = await recorded();
		assert.equal(before[0], 1, 'The named person\u2019s run is on the owner\u2019s record');

		for (const [who, cookie, delegated] of [['visitor click', visitor.cookie, true], ['visitor', visitor.cookie, false], ['anonymous', '', false]] as const) {
			const listed = await run(cookie, list.id, delegated);
			assert.equal(listed.data.status, 'ok', `${who}: ${listed.data.error}`);
			assert.notEqual(listed.data.mode, 'delegated', who);
			assert.deepEqual(listed.data.result, [], `${who}: the grant names someone else`);
			const edited = await run(cookie, edit.id, delegated);
			assert.notEqual(edited.data.status, 'ok', `${who}: a shared page is read only`);
			assert.notEqual(edited.data.mode, 'delegated', who);
		}
		// Signed out, there is nobody a grant could name.
		for (const id of [list.id, edit.id]) assert.equal((await run('', id, true)).response.status, 401);

		assert.deepEqual(await recorded(), before, 'Visitor runs leave no run record with the owner');
		const kept = await request(owner.cookie, `/api/v1/things?id=${secret.id}`);
		assert.equal(kept.data.thing.crystal.value, 'Private row');
	} finally {
		await fixture.cleanup();
	}
});
