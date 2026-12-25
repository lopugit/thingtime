import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { waitToRetry } from '../../../tests/waitToRetry';

// A run of an Action follows the token's permissions, and a token saves an
// Action only with every permission that the Action declares. The owner's own
// Actions need no more than actions.run. Needs a disposable stack: TT_SHARED_TEST_URL.
const base = process.env.TT_SHARED_TEST_URL;
type Json = Record<string, any>;
type Auth = Record<string, string>;

const request = async (path: string, method: string, body: Json | undefined, auth: Auth): Promise<{ status: number; data: Json }> => {
	for (;;) {
		const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		const data = (text.startsWith('{') ? JSON.parse(text) : {}) as Json;
		if (response.status !== 429) return { status: response.status, data };
		await waitToRetry(response);
	}
};
const signUp = async (): Promise<Auth> => {
	const username = `runs${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') };
};
const PRIVATE = ['tt:user'], PUBLIC = ['tt:all'];
const create = (auth: Auth, kind: string, crystal: Json, acl = PRIVATE) => request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl }, auth);
const save = async (auth: Auth, kind: string, crystal: Json, acl = PRIVATE): Promise<Json> => {
	const { data } = await create(auth, kind, crystal, acl);
	assert.ok(data.thing, `${kind}: ${JSON.stringify(data)}`);
	return data.thing;
};
const run = (auth: Auth, action: string, inputs: Json = {}) => request('/api/v1/actions/run', 'POST', { action, inputs }, auth);

const ID = [{ name: 'id', type: 'string', required: true }];
const program = (steps: Json[], capabilities: Json[], inputs: Json[] = []): Json => ({ name: 'Program', actionKey: `p-${randomUUID().slice(0, 8)}`, version: 1, steps, capabilities, inputs });
const all = (...names: string[]) => names.map((capability) => ({ capability }));

// One program per capability. `needs` are the permissions that it declares.
const PROGRAMS: Record<string, { needs: string[]; crystal: (schema: string, child: string) => Json; inputs?: (id: string) => Json; done: (result: Json, row: Json | undefined, title: string) => boolean }> = {
	search: { needs: ['things.read'], crystal: () => program([{ op: 'things.search', scope: 'own' }, { op: 'return', value: '$step.1' }], all('things.read')), done: (result, _row, title) => JSON.stringify(result).includes(title) },
	get: { needs: ['things.read'], crystal: () => program([{ op: 'things.get', id: '$input.id' }, { op: 'return', value: '$step.1' }], all('things.read'), ID), inputs: (id) => ({ id }), done: (result, _row, title) => JSON.stringify(result).includes(title) },
	create: { needs: ['things.create'], crystal: (schema) => program([{ op: 'things.create', schema, values: { title: 'made' } }, { op: 'return', value: '$step.1' }], all('things.create')), done: (result) => !!result.result?.id },
	update: { needs: ['things.read', 'things.update'], crystal: () => program([{ op: 'things.update', id: '$input.id', values: { title: 'changed' } }], all('things.read', 'things.update'), ID), inputs: (id) => ({ id }), done: (_result, row) => row?.crystal.title === 'changed' },
	delete: { needs: ['things.read', 'things.delete'], crystal: () => program([{ op: 'things.delete', id: '$input.id' }], all('things.read', 'things.delete'), ID), inputs: (id) => ({ id }), done: (_result, row) => !row },
	invoke: { needs: ['actions.run'], crystal: (_schema, child) => program([{ op: 'actions.invoke', action: child, inputs: {} }, { op: 'return', value: '$step.1' }], all('actions.invoke')), done: (result) => result.result === 'child' }
};
const NAMES = Object.keys(PROGRAMS);
const ORIGIN = 'https://runs.example';

test('a run of an Action follows the token’s permissions', { skip: !base }, async (t) => {
	const owner = await signUp(), other = await signUp(), title = `row-${randomUUID().slice(0, 8)}`;
	const schema = await save(owner, 'schema', { name: `runs-${title}`, fields: [{ name: 'title', type: 'string' }] }, PUBLIC);
	const child = await save(owner, 'action', program([{ op: 'return', value: 'child' }], []));
	const otherChild = await save(other, 'action', program([{ op: 'return', value: 'child' }], []), PUBLIC);
	const crystalOf = (name: string, by = child) => PROGRAMS[name].crystal(schema.id, by.id);
	const row = () => save(owner, 'data', { schema: schema.crystal.name, schemaId: schema.id, title });
	const stored = async (id: string): Promise<Json | undefined> => (await request(`/api/v1/things?id=${id}`, 'GET', undefined, owner)).data.thing;

	const token = async (scopes: string[]): Promise<Auth> => {
		const { data } = await request('/api/v1/tokens', 'POST', { name: 'Runs', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false }, owner);
		assert.ok(data.token, JSON.stringify(data));
		return { Authorization: `Bearer ${data.token}` };
	};
	// A new consent replaces the one before it, so each grant gets its own app.
	let apps = 0, developer = owner;
	const consent = async (granted: string[]): Promise<Auth> => {
		if (apps++ % 20 === 0) developer = await signUp();
		const connected = await request('/api/v1/apps', 'POST', { name: 'Runs', origins: [ORIGIN] }, developer);
		assert.ok(connected.data.app, JSON.stringify(connected.data));
		const { data } = await request('/api/v1/oauth/authorize', 'POST', { clientId: connected.data.app?.clientId, origin: ORIGIN, scope: granted.join(' '), scopes: granted }, owner);
		assert.ok(data.token, JSON.stringify(data));
		return { Authorization: `Bearer ${data.token}`, Origin: ORIGIN };
	};
	const app = (scopes: string[]) => consent(['profile', ...scopes.map((scope) => (scope.startsWith('things') ? `account.${scope}` : scope))]);
	/** Runs a saved program on a fresh row and says whether it did its work. */
	const attempt = async (auth: Auth, name: string, action: string) => {
		const target = await row();
		const answer = await run(auth, action, PROGRAMS[name].inputs?.(target.id));
		const after = await stored(target.id);
		return { ...answer, done: answer.data.status === 'ok' && PROGRAMS[name].done(answer.data, after, title), changed: after?.crystal.title !== title };
	};
	const refused = (answer: { status: number; data: Json }, missing: string[], label: string) => {
		assert.equal(answer.status, 403, `${label}: ${JSON.stringify(answer.data).slice(0, 200)}`);
		assert.ok(missing.some((permission) => answer.data.error.includes(permission)), answer.data.error);
	};

	for (const [credential, grant] of [['token', token], ['connected app', app]] as const) {
		const runOnly = await grant(['actions.run']);
		const everything = await grant(['things', 'actions.run']);
		for (const name of NAMES) {
			const { needs } = PROGRAMS[name];
			const missing = needs.filter((permission) => permission !== 'actions.run');
			const mine = await save(owner, 'action', crystalOf(name));
			const theirs = await save(other, 'action', crystalOf(name, otherChild), PUBLIC);

			await t.test(`${credential}: the owner’s own Action needs actions.run only, ${name}`, async () => {
				const answer = await attempt(runOnly, name, mine.id);
				assert.equal(answer.done, true, JSON.stringify(answer.data).slice(0, 300));
			});
			await t.test(`${credential}: another person’s Action needs what it declares, ${name}`, async () => {
				const answer = await attempt(runOnly, name, theirs.id);
				if (!missing.length) return assert.equal(answer.done, true, JSON.stringify(answer.data).slice(0, 300));
				refused(answer, missing, 'run');
				assert.equal(answer.changed, false);
			});
			await t.test(`${credential}: another person’s Action runs with the permissions it declares, ${name}`, async () => {
				const answer = await attempt(await grant([...new Set(['actions.run', ...needs])]), name, theirs.id);
				assert.equal(answer.done, true, JSON.stringify(answer.data).slice(0, 300));
			});
			await t.test(`${credential}: an Action called by the owner’s Action passes the same check, ${name}`, async () => {
				const { inputs } = PROGRAMS[name];
				const caller = await save(owner, 'action', program([{ op: 'actions.invoke', action: theirs.id, inputs: inputs ? { id: '$input.id' } : {} }, { op: 'return', value: '$step.1' }], all('actions.invoke'), inputs ? ID : []));
				const answer = await attempt(runOnly, name, caller.id);
				assert.equal(answer.done || answer.changed, false);
				// With every permission it still waits until the owner approves the other person's Action.
				if (!missing.length) return assert.deepEqual([answer.data.reason, answer.data.review?.documents], ['review_needed', [theirs.id]]);
				assert.ok(missing.some((permission) => answer.data.error?.includes(permission)), JSON.stringify(answer.data).slice(0, 300));
			});
			for (const permission of needs) await t.test(`${credential}: saving needs ${permission}, ${name}`, async () => {
				const rest = ['things.read', 'things.create', 'things.update', 'things.delete', 'actions.run'].filter((entry) => entry !== permission);
				const auth = await grant(rest), crystal = crystalOf(name);
				// Without the create or update permission the route itself refuses.
				const saved = await create(auth, 'action', crystal);
				assert.equal(saved.status, 403, `create ${JSON.stringify(saved.data).slice(0, 200)}`);
				const blank = await save(owner, 'action', program([{ op: 'return', value: 'child' }], []));
				for (const [method, path, body] of [
					['PATCH', 'things', { id: blank.id, crystal }],
					['PUT', 'things', { id: blank.id, thingtime: ['action'], crystal }],
					['POST', 'things/update', { id: blank.id, crystal }]
				] as const) assert.equal((await request(`/api/v1/${path}`, method, body, auth)).status, 403, `${method} ${path}`);
				assert.deepEqual((await stored(blank.id))!.crystal.steps, blank.crystal.steps);
			});
			await t.test(`${credential}: a holder of every permission saves, changes and runs it, ${name}`, async () => {
				// Its own Action calls an Action that it made itself.
				const own = await save(everything, 'action', name === 'invoke' ? crystalOf(name, await save(everything, 'action', program([{ op: 'return', value: 'child' }], []))) : crystalOf(name));
				const changed = await request('/api/v1/things', 'PATCH', { id: own.id, crystal: { limits: { timeoutMs: 5000 } } }, everything);
				assert.equal(changed.status, 200, JSON.stringify(changed.data).slice(0, 200));
				const answer = await attempt(everything, name, own.id);
				assert.equal(answer.done, true, JSON.stringify(answer.data).slice(0, 300));
			});
			await t.test(`${credential}: a rename needs things.update only, ${name}`, async () => {
				const auth = await grant(['things.update']);
				const renamed = await request('/api/v1/things', 'PATCH', { id: mine.id, crystal: { name: 'Renamed' } }, auth);
				assert.equal(renamed.status, 200, JSON.stringify(renamed.data).slice(0, 200));
				const after = await stored(mine.id);
				assert.equal(after!.crystal.name, 'Renamed');
				assert.deepEqual(after!.crystal.steps, mine.crystal.steps);
				// The whole program counts, not the field that changed.
				if (missing.some((permission) => permission !== 'things.update'))
					refused(await request('/api/v1/things', 'PATCH', { id: mine.id, crystal: { limits: { timeoutMs: 5000 } } }, auth), missing, 'limits');
			});
		}
		await t.test(`${credential}: an Action keeps its app data folder`, async () => {
			const kept = await save(owner, 'action', { ...program([{ op: 'things.create', schema: schema.id, values: { title: 'made' } }], all('things.create')), appData: true });
			refused(await request('/api/v1/things', 'PATCH', { id: kept.id, crystal: { appData: false } }, await grant(['things.update'])), ['things.create'], 'appData');
		});
	}

	await t.test('an app data grant saves no program that reads the account', async () => {
		refused(await create(await consent(['app-data', 'actions.run']), 'action', crystalOf('search')), ['things.read'], 'app data');
	});

	await t.test('the owner’s session runs any Action it can read', async () => {
		const theirs = await save(other, 'action', crystalOf('search', otherChild), PUBLIC);
		assert.equal((await attempt(owner, 'search', theirs.id)).done, true);
	});

	await t.test('private agent reporting runs the saved workspace Actions', async () => {
		const roles = ['project', 'task', 'agent', 'todo', 'progress', 'question'];
		const schemas: Json = {};
		for (const role of roles) schemas[role] = (await save(owner, 'schema', { name: `${role}-${title}`, fields: [{ name: 'title', type: 'string' }] })).id;
		const pages = { overview: (await save(owner, 'webpage', { name: 'Overview', blocks: [] })).id, taskDetail: (await save(owner, 'webpage', { name: 'Task', blocks: [] })).id };
		const createProject = (await save(owner, 'action', program([{ op: 'things.create', schema: schemas.project, values: { title: '$input.title' } }, { op: 'return', value: '$step.1' }], all('things.create'), [{ name: 'title', type: 'string', required: true }]))).id;
		const space = await request('/api/v1/subspaces', 'POST', { name: 'Thingtime Agents', slug: `runs-${randomUUID().slice(0, 8)}`, access: 'private' }, owner);
		const subspaceId = space.data.subspace?.id ?? space.data.id ?? space.data.thing?.id;
		assert.ok(subspaceId, JSON.stringify(space.data).slice(0, 200));
		const { data: minted } = await request('/api/v1/tokens', 'POST', { name: 'Reports', scopes: ['agents.report'], expiresInMs: 3_600_000, visibility: 'private', onlyCreatedThings: false }, owner);
		const auth = { Authorization: `Bearer ${minted.token}` };
		const report = (operation: string, extra: Json) => request('/api/v1/agents/reporting', 'POST', { operation, origin: base, externalTaskId: `task-${title}`, ...extra }, auth);
		const prepared = await report('prepare', { displayName: 'Runner', workspace: { subspaceId, pages, schemas, actions: { createProject } } });
		assert.equal(prepared.status, 200, JSON.stringify(prepared.data).slice(0, 300));
		const reported = await report('report', { requestId: randomUUID(), actionName: 'createProject', inputs: { title: 'Project' } });
		assert.equal(reported.status, 200, JSON.stringify(reported.data).slice(0, 300));
		// Reporting alone never uploads or publishes; with agents.publish a retry returns the same post.
		const note = { requestId: randomUUID(), title: 'Progress', text: 'Published with both permissions', tags: ['progress'] };
		const file = { requestId: randomUUID(), filename: 'a.png', contentType: 'image/png', sizeBytes: 3 };
		for (const refused of [await report('publish', note), await report('upload', file)]) {
			assert.equal(refused.status, 403);
			assert.match(refused.data.error, /agents\.publish/);
		}
		// Two uses cover two requests, so reading the body budget spends none.
		const { data: both } = await request('/api/v1/tokens', 'POST', { name: 'Posts', scopes: ['agents.report', 'agents.publish'], expiresInMs: 3_600_000, maxUses: 2, visibility: 'private', onlyCreatedThings: false }, owner);
		auth.Authorization = `Bearer ${both.token}`;
		const posted = await report('publish', note);
		assert.equal(posted.status, 200, JSON.stringify(posted.data).slice(0, 300));
		assert.equal((await report('publish', note)).data.post.id, posted.data.post.id);
	});
});
