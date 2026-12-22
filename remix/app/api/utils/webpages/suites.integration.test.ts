import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

// Real API check for the Builder app an app-suite install keeps (api.webpages-suites-install 1.7.0).
// Opt-in: TT_FUNCTIONAL_TEST_URL=http://127.0.0.1:<port> against a local stack on a disposable database.
const base = process.env.TT_FUNCTIONAL_TEST_URL;
test('app suite install keeps one Builder app holding its parts', { skip: !base }, async () => {
	assert.ok(['localhost', '127.0.0.1'].includes(new URL(base!).hostname), 'Use a local test server');
	let cookie = '';
	const ids = new Set<string>();
	const folders = new Set<string>();
	const request = async (path: string, method = 'GET', body?: unknown) => {
		const response = await fetch(new URL(path, base), {
			method,
			headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
		return { response, data: await response.json() };
	};
	// A throwaway account; the generated password is never printed.
	const username = `suiteapp${randomBytes(5).toString('hex')}`;
	const session = await request('/api/v1/auth/register', 'POST', { username, email: `${username}@example.invalid`, password: randomBytes(24).toString('hex') });
	assert.ok(session.response.ok, `Test session failed (${session.response.status})`);
	cookie = session.response.headers
		.getSetCookie()
		.map((value) => value.split(';')[0])
		.join('; ');
	const install = async (key: string, onlyMissing: boolean) => {
		const { response, data } = await request('/api/v1/webpages/suites/install', 'POST', { key, onlyMissing });
		assert.equal(response.status, 200, data.error);
		for (const group of ['schemaIds', 'componentIds', 'actionIds', 'pageIds']) for (const id of Object.values(data[group] || {})) ids.add(String(id));
		for (const id of data.dataIds || []) ids.add(String(id));
		if (data.appId) folders.add(data.appId);
		return data;
	};
	const partIds = (data: any): string[] => [
		...['schemaIds', 'componentIds', 'actionIds', 'pageIds'].flatMap((group) => Object.values(data[group] || {}).map(String)),
		...(data.dataIds || []).map(String)
	];
	const thing = async (id: string) => {
		const { response, data } = await request(`/api/v1/things?id=${encodeURIComponent(id)}`);
		assert.equal(response.status, 200, data.error);
		return data.thing;
	};
	const patch = async (body: Record<string, unknown>) => {
		const { response, data } = await request('/api/v1/things', 'PATCH', body);
		assert.equal(response.status, 200, data.error);
	};
	const suiteApps = async () => {
		const { data } = await request('/api/v1/things?folder=root&builderApp=true&limit=100');
		return (data.things || []).filter((app: any) => app.crystal?.metadata?.suiteKey === 'dusted');
	};

	try {
		// First install: one app, entry point set, every part (sample data too) inside it.
		const first = await install('dusted', false);
		const parts = partIds(first);
		assert.ok(first.appId);
		assert.equal(first.created, parts.length + 1);
		const app = await thing(first.appId);
		assert.equal(app.crystal.builderApp, true);
		assert.equal(app.folderId ?? null, null);
		assert.equal(app.crystal.name, first.title);
		assert.equal(app.crystal.metadata.entryPointThingId, first.entryPageId);
		for (const id of parts) assert.equal((await thing(id)).folderId, first.appId, `part ${id} is outside the app`);

		// Second install: nothing new, the same app. (A full install still
		// refreshes parts whose stored crystal the validator normalized.)
		const second = await install('dusted', false);
		assert.deepEqual([second.created, second.appId], [0, first.appId]);
		assert.equal((await install('dusted', true)).updated, 0);

		// The viewer renames the app, files one part elsewhere, puts one at the
		// root and edits the entry page.
		const own = await request('/api/v1/things', 'POST', { thingtime: ['folder'], crystal: { name: 'Elsewhere' }, folderId: null });
		assert.equal(own.response.status, 200, own.data.error);
		folders.add(own.data.thing.id);
		const filed = Object.values(first.componentIds)[0] as string;
		const atRoot = Object.values(first.actionIds)[0] as string;
		await patch({ id: first.appId, crystal: { name: 'My dusted' } });
		await patch({ id: filed, folderId: own.data.thing.id });
		await patch({ id: atRoot, folderId: null });
		await patch({ id: first.entryPageId, crystal: { name: 'My own page' } });

		// onlyMissing: the root part rejoins the app, nothing is overwritten.
		const missing = await install('dusted', true);
		assert.deepEqual([missing.created, missing.updated, missing.appId], [0, 1, first.appId]);
		assert.equal((await thing(atRoot)).folderId, first.appId);
		assert.equal((await thing(filed)).folderId, own.data.thing.id);
		assert.equal((await thing(first.entryPageId)).crystal.name, 'My own page');
		assert.equal((await thing(first.appId)).crystal.name, 'My dusted');

		// Deleting the app drains its parts to the root; the next install makes a
		// new app and adopts them, leaving the filed part where it is.
		assert.ok((await request(`/api/v1/things?id=${first.appId}`, 'DELETE')).response.ok);
		folders.delete(first.appId);
		const rebuilt = await install('dusted', true);
		assert.ok(rebuilt.appId && rebuilt.appId !== first.appId);
		assert.deepEqual([rebuilt.created, rebuilt.updated], [1, parts.length - 1]);
		assert.equal((await thing(rebuilt.appId)).crystal.metadata.entryPointThingId, first.entryPageId);
		for (const id of parts) assert.equal((await thing(id)).folderId, id === filed ? own.data.thing.id : rebuilt.appId);
		assert.equal((await thing(first.entryPageId)).crystal.name, 'My own page');
		assert.equal((await suiteApps()).length, 1);

		// A suite without an app creates no folder.
		const plain = await install('guestbook', false);
		assert.equal(plain.appId, null);
		for (const id of partIds(plain)) assert.equal((await thing(id)).folderId ?? null, null);
	} finally {
		// Exact fixture-created Things only; never discover and delete account data.
		for (const id of [...ids, ...folders]) {
			const removed = await request(`/api/v1/things?id=${encodeURIComponent(id)}`, 'DELETE');
			assert.ok(removed.response.ok, `Could not remove fixture Thing (${removed.response.status})`);
		}
	}
});

// Real API check for resetting one installed app page (api.webpages-suites-install 1.8.0).
test('resetting one app page restores it and its Component, keeps the rest and records its revision', { skip: !base }, async () => {
	assert.ok(['localhost', '127.0.0.1'].includes(new URL(base!).hostname), 'Use a local test server');
	const { materializeSuite } = await import('~/schemas/behaviourSuites');
	const { ALL_SUITES } = await import('~/schemas/appSuites/index');
	const { suitePageRevision } = await import('~/schemas/suitePageRevision');
	const bundle = materializeSuite(ALL_SUITES.find((suite) => suite.key === 'thingtime')!, 'own');
	let cookie = '';
	const created = new Set<string>();
	const request = async (path: string, method = 'GET', body?: unknown) => {
		const response = await fetch(new URL(path, base), {
			method,
			headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
		return { response, data: await response.json() };
	};
	const username = `suitereset${randomBytes(5).toString('hex')}`;
	const session = await request('/api/v1/auth/register', 'POST', { username, email: `${username}@example.invalid`, password: randomBytes(24).toString('hex') });
	assert.ok(session.response.ok, `Test session failed (${session.response.status})`);
	cookie = session.response.headers
		.getSetCookie()
		.map((value) => value.split(';')[0])
		.join('; ');
	const install = async (body: Record<string, unknown>) => {
		const { response, data } = await request('/api/v1/webpages/suites/install', 'POST', { key: 'thingtime', ...body });
		assert.equal(response.status, 200, data.error);
		for (const group of ['componentIds', 'pageIds']) for (const id of Object.values(data[group] || {})) created.add(String(id));
		if (data.appId) created.add(data.appId);
		return data;
	};
	const thing = async (id: string) => (await request(`/api/v1/things?id=${encodeURIComponent(id)}`)).data.thing;
	const patch = async (body: Record<string, unknown>) => {
		const { response, data } = await request('/api/v1/things', 'PATCH', body);
		assert.equal(response.status, 200, data.error);
	};

	try {
		const first = await install({});
		const revisions = (await thing(first.appId)).crystal.metadata.builtinRevisions;
		assert.equal(revisions.profile, suitePageRevision(bundle, 'profile'));
		assert.equal(revisions.thing, suitePageRevision(bundle, 'thing'));
		const builtInProfile = (await thing(first.pageIds.profile)).crystal;
		const builtInComponent = (await thing(first.componentIds['profile-header'])).crystal;

		// The viewer edits the profile page, its Component and the Thing page.
		await patch({ id: first.pageIds.profile, crystal: { blocks: [{ id: 'mine', type: 'text', text: 'My profile', style: 'heading' }] } });
		await patch({ id: first.componentIds['profile-header'], crystal: { description: 'My own profile Component' } });
		await patch({ id: first.pageIds.thing, crystal: { blocks: [{ id: 'mine', type: 'text', text: 'My Thing page', style: 'heading' }] } });

		// onlyMissing keeps every edit; an unknown page or a malformed list is refused.
		await install({ onlyMissing: true });
		assert.equal((await thing(first.pageIds.profile)).crystal.blocks[0].text, 'My profile');
		assert.equal((await request('/api/v1/webpages/suites/install', 'POST', { key: 'thingtime', pages: ['nope'] })).response.status, 400);
		assert.equal((await request('/api/v1/webpages/suites/install', 'POST', { key: 'thingtime', pages: 'profile' })).response.status, 400);

		// Reset the profile page: it and its Component match the built-in again,
		// the Thing page keeps its edit, and the revision stays recorded.
		const reset = await install({ pages: ['profile'] });
		assert.deepEqual([reset.created, reset.pageIds.profile, reset.componentIds['profile-header']], [0, first.pageIds.profile, first.componentIds['profile-header']]);
		assert.deepEqual((await thing(first.pageIds.profile)).crystal.blocks, builtInProfile.blocks);
		assert.equal((await thing(first.componentIds['profile-header'])).crystal.description, builtInComponent.description);
		assert.equal((await thing(first.pageIds.thing)).crystal.blocks[0].text, 'My Thing page');
		assert.equal((await thing(first.appId)).crystal.metadata.builtinRevisions.profile, suitePageRevision(bundle, 'profile'));
	} finally {
		// Exact fixture-created Things only; never discover and delete account data.
		for (const id of created) {
			const removed = await request(`/api/v1/things?id=${encodeURIComponent(id)}`, 'DELETE');
			assert.ok(removed.response.ok || removed.response.status === 404, `Could not remove fixture Thing (${removed.response.status})`);
		}
	}
});
