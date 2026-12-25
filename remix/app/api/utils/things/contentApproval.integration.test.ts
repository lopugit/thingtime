import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { waitToRetry } from '../../../tests/waitToRetry';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';
import { ACTION_REQUEST_HEADER } from '../../../schemas/browserActions';

// Every writer of a page, Component or Action keeps the approval of its owner.
// Opt-in: set TT_SHARED_TEST_URL to a dev stack on its own disposable MongoDB
// replica set, and TT_SHARED_TEST_MONGO to that database.
const base = process.env.TT_SHARED_TEST_URL, mongoUrl = process.env.TT_SHARED_TEST_MONGO;
type Json = Record<string, any>;
type Auth = Record<string, string>;
type Person = { auth: Auth; id: string; username: string };

const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, data: text.startsWith('{') ? JSON.parse(text) : {} };
		await waitToRetry(response);
	}
};
const done = async (path: string, method: string, body: Json, auth: Auth): Promise<Json> => {
	const { status, data } = await request(path, method, body, auth);
	assert.ok(status === 200 || status === 201, `${method} ${path} ${status} ${data.error}`);
	return data;
};
const signUp = async (): Promise<Person> => {
	const username = `approve${randomUUID().replace(/-/g, '').slice(0, 12)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	if (response.status === 429) return waitToRetry(response).then(signUp);
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { auth: { Cookie: response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') }, id: (await response.json()).user.id, username };
};
const mint = async (person: Person, scopes: string[], limits: Json = {}): Promise<Auth> => ({
	Authorization: `Bearer ${(await done('/api/v1/tokens', 'POST', { name: 'Approval', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, person.auth)).token}`
});
const word = () => `w${randomUUID().replace(/-/g, '').slice(0, 12)}`;
const APPROVED = { approved: true, settled: true }, BACK = { approved: true, settled: false }, PENDING = { approved: false, settled: false };

test('the approval of a page, Component or Action', { skip: !(base && mongoUrl) && 'Set TT_SHARED_TEST_URL and TT_SHARED_TEST_MONGO' }, async (t) => {
	for (const url of [base!, mongoUrl!]) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost)$/);
	process.env.MONGODB_CONNECTION_STRING = mongoUrl;
	const client = await MongoClient.connect(mongoUrl!);
	t.after(() => client.close());
	const { createThing, updateThing } = await import('./things');
	const { approvalHash, approveContent, readApproval } = await import('./contentApproval');
	const { getThingsCollection, withMongoTransaction } = await import('../mongodb/collections');
	const things = (await getThingsCollection()) as any;
	const owner = await signUp(), editor = await signUp(), reader = await signUp();

	const crystals: Record<string, (text: string) => Json> = {
		webpage: (text) => ({ name: 'Page', blocks: [{ id: 'one', type: 'text', text }] }),
		component: (text) => ({ name: 'Card', componentKey: `card-${text}`, version: 1, render: { tag: 'p', children: [text] } }),
		action: (text) => ({ name: 'Go', actionKey: `go-${text}`, version: 1, capabilities: [], steps: [{ op: 'return', value: text }] })
	};
	/** New content for a saved Thing. Its key stays. */
	const edits: Record<string, (text: string) => Json> = {
		webpage: crystals.webpage,
		component: (text) => ({ render: { tag: 'p', children: [text] } }),
		action: (text) => ({ steps: [{ op: 'return', value: text }] })
	};
	const editable = ['tt:custom', `tt:user/${editor.username}/write`];
	const docOf = async (id: string) => (await things.findOne({ shareId: id })) as Json;
	const state = async (id: string, person = owner) => readApproval(things, (await docOf(id)) as any, person.id);
	const rowsOf = async (id: string) => (await things.find({ targetId: id, 'crystal.family': 'approval' }).toArray()) as Json[];
	const versionOf = async (id: string) => new Date((await docOf(id)).updatedAt).toISOString();
	const make = async (kind: string, auth: Auth = owner.auth, fields: Json = {}): Promise<string> =>
		(await done('/api/v1/things', 'POST', { thingtime: [kind], crystal: crystals[kind](word()), acl: ['tt:user'], ...fields }, auth)).thing.id;
	const share = (id: string) => done('/api/v1/things', 'PATCH', { id, acl: editable }, owner.auth);
	const patch = (id: string, crystal: Json, auth: Auth = owner.auth, fields: Json = {}) => done('/api/v1/things', 'PATCH', { id, crystal, ...fields }, auth);
	const approve = async (id: string, person = owner) => { const doc = await docOf(id); return withMongoTransaction((session) => approveContent(things, doc as any, approvalHash(doc as any), person.id, session)); };
	/** The row is written by the save itself, not by the first read after it. */
	const written = async (id: string) => assert.equal((await rowsOf(id)).filter((row) => row.ownerId === owner.id).length, 1, 'the save writes the row');
	const kinds = Object.keys(crystals);

	for (const kind of kinds) await t.test(`${kind}: each save of its owner`, async () => {
		const id = await make(kind);
		await written(id);
		assert.deepEqual(await state(id), APPROVED, 'POST');
		for (const [name, save] of [
			['PATCH', () => patch(id, edits[kind](word()))],
			['PATCH with a version', async () => patch(id, edits[kind](word()), owner.auth, { expectedUpdatedAt: await versionOf(id) })],
			['PUT', async () => done('/api/v1/things', 'PUT', { id, thingtime: [kind], crystal: { ...(await docOf(id)).crystal, ...edits[kind](word()) } }, owner.auth)],
			['update', () => done('/api/v1/things/update', 'POST', { id, crystal: edits[kind](word()) }, owner.auth)],
			['the audience', () => share(id)]
		] as const) {
			await save();
			assert.deepEqual(await state(id), APPROVED, name);
		}
		assert.equal((await rowsOf(id)).length, 1);
	});

	for (const kind of kinds) await t.test(`${kind}: a save of an editor`, async () => {
		const id = await make(kind), first = edits[kind](word()), second = edits[kind](word());
		await share(id);
		await patch(id, first);
		await patch(id, second, editor.auth);
		assert.deepEqual(await state(id), PENDING);
		await patch(id, { ...second, notes: word() }, owner.auth, { expectedUpdatedAt: await versionOf(id) });
		assert.deepEqual(await state(id), PENDING, 'the owner saves on top');
		await approve(id);
		assert.deepEqual(await state(id), APPROVED);
		await patch(id, first, owner.auth, { expectedUpdatedAt: await versionOf(id) });
		assert.deepEqual(await state(id), APPROVED, 'the owner names the version');
		await patch(id, second, editor.auth);
		await patch(id, first, editor.auth);
		assert.deepEqual(await state(id), BACK, 'the approved content is back');
	});

	await t.test('an owner’s save without a version after an approval in another tab', async () => {
		const id = await make('component'), a = edits.component(word()), b = edits.component(word());
		await share(id);
		await patch(id, a);
		await patch(id, b, editor.auth); // open in the first tab
		await patch(id, a, editor.auth);
		await approve(id); // the second tab
		assert.deepEqual(await state(id), APPROVED);
		await patch(id, { render: { ...b.render, props: { title: 'mine' } } });
		assert.deepEqual(await state(id), PENDING);
	});

	await t.test('which credentials save for the owner', async () => {
		const agent = await mint(owner, ['things', 'actions.run']);
		for (const kind of kinds) {
			const id = await make(kind, agent);
			assert.deepEqual(await state(id), APPROVED, `an agent creates: ${kind}`);
			await patch(id, edits[kind](word()), agent);
			assert.deepEqual(await state(id), APPROVED, `an agent saves: ${kind}`);
		}
		for (const [name, auth] of [
			['a token that cannot run Actions', await mint(owner, ['things'])],
			['a token for some audiences', await mint(owner, ['things', 'actions.run'], { visibility: 'private' })],
			['a token for its own Things', await mint(owner, ['things', 'actions.run'], { onlyCreatedThings: true })]
		] as const) {
			const id = await make('webpage', auth);
			assert.deepEqual(await state(id), PENDING, `${name} creates`);
			await approve(id);
			await patch(id, edits.webpage(word()), auth);
			assert.deepEqual(await state(id), PENDING, `${name} saves`);
		}
		const origin = 'https://approval.example', { app } = await done('/api/v1/apps', 'POST', { name: 'Approval', origins: [origin] }, owner.auth);
		for (const [scopes, wanted] of [[['account.things', 'actions.run'], APPROVED], [['account.things'], PENDING], [['account.things.create', 'account.things.read', 'actions.run'], PENDING], [['app-data'], PENDING]] as const) {
			const granted = ['profile', ...scopes], { token } = await done('/api/v1/oauth/authorize', 'POST', { clientId: app.clientId, origin, scope: granted.join(' '), scopes: granted }, owner.auth);
			assert.deepEqual(await state(await make('webpage', { Authorization: `Bearer ${token}` })), wanted, `an app with ${scopes.join(', ')}`);
		}
		const browser = { runtime: 'browser', capabilities: [], steps: [{ op: 'return', value: 1 }] };
		const id = await make('action', owner.auth);
		await patch(id, browser);
		assert.deepEqual(await state(id), APPROVED, 'the owner saves a browser Action');
		await patch(id, { steps: [{ op: 'return', value: 2 }] }, agent);
		assert.deepEqual(await state(id), PENDING, 'a token saves a browser Action');
		const sent = await make('webpage');
		await patch(sent, edits.webpage(word()), { ...owner.auth, [ACTION_REQUEST_HEADER]: '1' });
		assert.deepEqual(await state(sent), PENDING, 'a browser Action saves a page');
	});

	await t.test('a key that moves to another Thing', async () => {
		const token = await mint(owner, ['things']);
		for (const [kind, field] of [['action', 'actionKey'], ['component', 'componentKey']] as const) {
			const named = await make(kind), other = await make(kind), key = (await docOf(named)).crystal[field];
			await share(other);
			assert.equal((await request('/api/v1/things', 'PATCH', { id: other, crystal: { [field]: key, version: 2 } }, editor.auth)).status, 403, `an editor: ${kind}`);
			await patch(other, { [field]: key, version: 2 }, token);
			assert.deepEqual([await state(named), await state(other)], [APPROVED, PENDING], `a token: ${kind}`);
		}
	});

	await t.test('copies, installed apps and imports of the owner', async () => {
		const id = await make('webpage'), copied = (await done('/api/v1/things/bulk', 'POST', { op: 'copy', ids: [id] }, owner.auth)).results[0].newId;
		await written(copied);
		assert.deepEqual(await state(copied), APPROVED, 'a copy');
		const theirs = await make('webpage', editor.auth, { acl: ['tt:all'] });
		const fork = (await done('/api/v1/things/fork', 'POST', { id: theirs }, owner.auth)).id;
		assert.deepEqual([await state(fork), await state(theirs)], [APPROVED, PENDING], 'a copy of another person’s page');
		const { plan } = await done('/api/v1/things/export', 'POST', { ids: [id], includeDependencies: false }, owner.auth);
		const imported = (await done('/api/v1/things/import', 'POST', { manifest: { format: 'thingtime.transfer', version: 1, ...plan } }, owner.auth)).roots[0];
		assert.deepEqual(await state(imported), APPROVED, 'an import');
		const suite = await done('/api/v1/webpages/suites/install', 'POST', { key: 'thingtime', pages: ['profile'] }, owner.auth);
		const installed = [...Object.values(suite.pageIds ?? {}), ...Object.values(suite.componentIds ?? {})] as string[];
		assert.ok(installed.length > 1);
		for (const part of installed) assert.deepEqual(await state(part), APPROVED, 'an installed app');
	});

	/** Brings back the version `back` changes before the newest one. */
	const fromHistory = async (id: string, back: number) => {
		const scope = `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home`, { data } = await request(`${scope}&thingId=${id}`, 'GET', undefined, owner.auth);
		const { event } = data.entries[back], step = { mode: 'restore', eventId: event.id, choices: {}, ...(event.operation === 'delete' ? { recover: true } : {}) };
		const { preview } = await done(scope, 'POST', { command: 'preview-version', ...step }, owner.auth);
		await done(scope, 'POST', { command: 'apply-version', ...step, operationId: randomUUID(), expectedHeadId: preview.expectedHeadId, expectedComponents: preview.components?.fingerprint, expectedRecovery: preview.recoveryFingerprint }, owner.auth);
	};
	await t.test('versions from History', async () => {
		const mine = await make('component'), a = edits.component(word()), b = edits.component(word()), c = edits.component(word());
		await patch(mine, a);
		await patch(mine, b);
		await fromHistory(mine, 1);
		assert.deepEqual(await state(mine), APPROVED, 'nobody else ever wrote it');
		const shared = await make('component');
		await share(shared);
		await patch(shared, a);
		await patch(shared, b, editor.auth);
		await patch(shared, c, editor.auth);
		await fromHistory(shared, 2);
		assert.deepEqual(await state(shared), BACK, 'the approved version');
		await fromHistory(shared, 2);
		assert.deepEqual((await docOf(shared)).crystal.render, b.render);
		assert.deepEqual(await state(shared), PENDING, 'a version of the editor');
	});

	await t.test('a deleted Thing', async () => {
		for (const [name, last, wanted] of [['of its owner', owner, APPROVED], ['with a change of an editor', editor, PENDING]] as const) {
			const id = await make('component');
			await share(id);
			await patch(id, edits.component(word()), last.auth);
			await approve(id, reader);
			assert.equal((await rowsOf(id)).length, 2);
			await done('/api/v1/things', 'DELETE', { id }, owner.auth);
			assert.deepEqual((await rowsOf(id)).map((row) => row.ownerId), [owner.id], 'only the owner’s row stays');
			await fromHistory(id, 0);
			assert.deepEqual(await state(id), wanted, name);
		}
	});

	await t.test('a save of a document touches no row of another approver', async () => {
		const id = await make('component', owner.auth, { acl: ['tt:all'] });
		await approve(id, reader);
		assert.deepEqual(await state(id, reader), APPROVED);
		const row = async () => (await rowsOf(id)).find(({ ownerId }) => ownerId === reader.id);
		const before = await row();
		await patch(id, edits.component(word()));
		assert.deepEqual(await row(), before);
		assert.deepEqual(await state(id, reader), PENDING);
	});

	await t.test('a run scope that the owner saves leaves the approval as it is', async () => {
		const changes: Record<string, () => Json> = { steps: () => edits.action(word()), 'app data': () => ({}), key: () => ({ actionKey: `go-${word()}` }), version: () => ({ version: 2 }) };
		for (const [name, change] of Object.entries(changes)) {
			const crystal = crystals.action(word()), id = await make('action', owner.auth, { crystal: name === 'app data' ? { ...crystal, appData: true } : crystal });
			await share(id);
			assert.deepEqual(await state(id), APPROVED);
			// Only its owner may move a key, so a token of the owner without the run permission does.
			await patch(id, { ...crystal, ...change() }, name === 'steps' || name === 'app data' ? editor.auth : await mint(owner, ['things']), { replaceCrystal: true });
			assert.deepEqual(await state(id), PENDING, name);
			const review = await request(`/api/v1/actions/run-scope?action=${id}`, 'GET', undefined, owner.auth);
			await done('/api/v1/actions/run-scope', 'POST', { action: id, program: review.data.program, expectedRevision: null, scope: { read: [], create: [], update: [] } }, { ...owner.auth, Origin: base!, [OWNER_EDIT_HEADER]: await usedPartsHash([{ id, hash: review.data.program }]) });
			assert.deepEqual(await state(id), PENDING, name);
		}
	});

	/** The approved content follows an editor's, so a save has to name what its writer saw. */
	const four = async () => {
		const id = await make('component'), a = edits.component(word()), b = edits.component(word());
		await share(id);
		await patch(id, a);
		await patch(id, b, editor.auth);
		await patch(id, a, editor.auth);
		await approve(id);
		assert.deepEqual(await state(id), APPROVED);
		return { id, b };
	};
	await t.test('a version names what a person saw, not what a program read', async () => {
		const agent = await mint(owner, ['things', 'actions.run']);
		const origin = 'https://matched.example', { app } = await done('/api/v1/apps', 'POST', { name: 'Matched', origins: [origin] }, owner.auth), scopes = ['profile', 'account.things', 'actions.run'];
		const connected = { Authorization: `Bearer ${(await done('/api/v1/oauth/authorize', 'POST', { clientId: app.clientId, origin, scope: scopes.join(' '), scopes }, owner.auth)).token}` };
		for (const [name, auth, wanted] of [['a full session', owner.auth, APPROVED], ['a token', agent, PENDING], ['an app', connected, PENDING]] as const) {
			const { id, b } = await four();
			await patch(id, b, auth, { expectedUpdatedAt: await versionOf(id) });
			assert.deepEqual(await state(id), wanted, name);
		}
		const { withTimelineMutationContext } = await import('../timeline/mutationContext'), { id, b } = await four();
		const saved = await withTimelineMutationContext(owner.id, 'ai', async () => updateThing({ id: owner.id, username: owner.username } as any, id, { crystal: b } as any, { expectedUpdatedAt: await versionOf(id) }));
		assert.equal(saved.ok, true);
		assert.deepEqual(await state(id), PENDING, 'a chat');
	});

	await t.test('a plan of an agent and its undo', async () => {
		const { callThingtimeTool } = await import('../chatgpt/plugin'), { mutationDigest } = await import('../chatgpt/mutationStore');
		process.env.THINGTIME_CHATGPT_ALLOWED_ENDPOINTS = new URL(base!).origin;
		const kept = new Map<string, Json>(), name = (kind: string, id: string) => `${kind}:${id}`;
		const context: any = {
			session: { jti: 'session', userId: owner.id, meta: { resource: 'test' } }, connection: null, persistBundle: async () => ({ ok: true }),
			bundle: { version: 1, defaultConnectionId: 'one', connections: [{ id: 'one', label: 'One', endpoint: base, token: (await mint(owner, ['things', 'actions.run'])).Authorization.slice(7), user: { id: owner.id, username: owner.username, displayName: 'One' }, scopes: ['things', 'actions.run'], connectedAt: new Date().toISOString() }] },
			mutationStore: {
				put: async (_scope: unknown, kind: string, id: string, value: Json) => { kept.set(name(kind, id), { value: structuredClone(value), digest: mutationDigest(value) }); return 'saved'; },
				get: async (_scope: unknown, kind: string, id: string) => kept.get(name(kind, id)) ?? null,
				claim: async () => true, historyIds: async () => []
			}
		};
		const tool = async (tool: string, args: Json): Promise<Json> => {
			const answer = (await callThingtimeTool(tool, args, context)) as Json;
			assert.equal(answer.error, undefined, `${tool}: ${answer.error}`);
			return answer;
		};
		const apply = async (previewed: Json) => (await tool('apply_thingtime_mutation', { receipt: previewed.receipt, confirmed: true })).history.id;
		const { id, b } = await four();
		await apply(await tool('preview_thingtime_mutation', { operations: [{ action: 'update', id, patch: { crystal: b } }] }));
		assert.deepEqual((await docOf(id)).crystal.render, b.render);
		assert.deepEqual(await state(id), PENDING, 'the plan');

		const other = await four();
		await patch(other.id, other.b, editor.auth);
		const history = await apply(await tool('preview_thingtime_mutation', { operations: [{ action: 'update', id: other.id, patch: { crystal: edits.component(word()) } }] }));
		await approve(other.id);
		assert.deepEqual(await state(other.id), APPROVED);
		await apply(await tool('undo_thingtime_mutation', { historyId: history }));
		assert.deepEqual((await docOf(other.id)).crystal.render, other.b.render);
		assert.deepEqual(await state(other.id), PENDING, 'the undo');
	});

	await t.test('an incomplete history ends at an approval, a change of somebody else never', async () => {
		const agent = await mint(owner, ['things', 'actions.run']);
		const old = async () => { const id = await make('component'); await things.deleteMany({ targetId: id, $or: [{ thingtime: 'timeline-event' }, { 'crystal.family': 'approval' }] }); await things.updateOne({ shareId: id }, { $unset: { timelineHeadId: '' } }); return id; };
		const alone = await old();
		assert.deepEqual(await state(alone), APPROVED);
		await patch(alone, edits.component(word()), agent);
		assert.deepEqual(await state(alone), PENDING, 'nobody has looked at it yet');
		await approve(alone);
		await patch(alone, edits.component(word()), agent);
		assert.deepEqual(await state(alone), APPROVED);
		const both = await old();
		await state(both);
		await share(both);
		await patch(both, edits.component(word()), editor.auth);
		await approve(both);
		await patch(both, edits.component(word()), agent);
		assert.deepEqual(await state(both), PENDING);
	});

	await t.test('a run scope that a token sends', async () => {
		const id = await make('action'), review = await request(`/api/v1/actions/run-scope?action=${id}`, 'GET', undefined, owner.auth);
		const { isLopuActionPath } = await import('../actions/internalActionRequest');
		assert.equal(isLopuActionPath('/api/v1/actions/run-scope'), false, 'and an Action on the server does not reach the route');
		for (const scopes of [['things'], ['things', 'actions.run']]) {
			const { status } = await request('/api/v1/actions/run-scope', 'POST', { action: id, program: review.data.program, expectedRevision: null, scope: { read: [], create: [], update: [] } }, { ...(await mint(owner, scopes)), Origin: base!, [OWNER_EDIT_HEADER]: await usedPartsHash([{ id, hash: review.data.program }]) });
			assert.ok(status === 401 || status === 403, `${scopes.join()}: ${status}`);
		}
	});

	await t.test('no request writes or reads a row', async () => {
		const id = await make('webpage'), [row] = await rowsOf(id), hash = approvalHash({ thingtime: ['webpage'], crystal: crystals.webpage('x') });
		const crystal = { ...row.crystal, hash };
		for (const [name, path, method, body] of [
			['create', '/api/v1/things', 'POST', { thingtime: ['acl-entry'], crystal, targetId: id }],
			['create with its id', '/api/v1/things', 'PUT', { id: row.shareId, thingtime: ['acl-entry'], crystal, targetId: id }],
			['create other data with its id', '/api/v1/things', 'PUT', { id: row.shareId, thingtime: ['data'], crystal }],
			['update', '/api/v1/things', 'PATCH', { id: row.shareId, crystal }],
			['delete', '/api/v1/things', 'DELETE', { id: row.shareId }],
			['read', `/api/v1/things?id=${encodeURIComponent(row.shareId)}`, 'GET', undefined],
			['export', '/api/v1/things/export', 'POST', { ids: [row.shareId], includeDependencies: false }],
			['fork', '/api/v1/things/fork', 'POST', { id: row.shareId }],
			['recover', `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home`, 'POST', { command: 'preview-version', mode: 'restore', eventId: row.shareId, choices: {}, recover: true }]
		] as const) {
			const { status } = await request(path, method, body as Json | undefined, owner.auth);
			assert.ok(status >= 400 && status < 500, `${name} ${status}`);
		}
		for (const op of ['copy', 'delete', 'move']) assert.equal((await request('/api/v1/things/bulk', 'POST', { op, ids: [row.shareId], folderId: null }, owner.auth)).data.results?.[0]?.ok ?? false, false, op);
		const { plan } = await done('/api/v1/things/export', 'POST', { ids: [id], includeDependencies: false }, owner.auth);
		plan.things.push({ ...plan.things[0], id: 'row', thingtime: ['acl-entry'], crystal });
		assert.ok((await request('/api/v1/things/import', 'POST', { manifest: { format: 'thingtime.transfer', version: 1, ...plan } }, owner.auth)).status >= 400, 'import');
		assert.deepEqual(await rowsOf(id), [row]);
	});

	await t.test('a row gives no access and goes nowhere', async () => {
		const { readAllThingAclEntries } = await import('./relationalAcl'), { family } = await import('../backups/accountInventory');
		const id = await make('component', owner.auth, { acl: ['tt:all'] });
		await approve(id, reader);
		await done('/api/v1/things', 'PATCH', { id, acl: ['tt:user'] }, owner.auth);
		assert.equal((await rowsOf(id)).length, 2);
		assert.equal((await request(`/api/v1/things?id=${id}`, 'GET', undefined, reader.auth)).status, 404, 'its approver cannot read the Thing');
		assert.equal((await request('/api/v1/things', 'PATCH', { id, crystal: edits.component(word()) }, reader.auth)).status, 404);
		assert.deepEqual(await readAllThingAclEntries(things, (await docOf(id)) as any), ['tt:user']);
		const pages = await request(`/api/v1/things/acl?id=${id}`, 'GET', undefined, owner.auth);
		assert.equal(pages.status, 200);
		assert.doesNotMatch(JSON.stringify(pages.data), new RegExp(`approval|${reader.id}|${reader.username}`), 'the audience');
		assert.equal((await request(`/api/v1/things/acl?id=${id}&family=approval`, 'GET', undefined, owner.auth)).status, 400);
		const { plan } = await done('/api/v1/things/export', 'POST', { ids: [id], includeDependencies: true }, owner.auth);
		assert.equal(plan.things.length, 1, 'an export');
		assert.doesNotMatch(JSON.stringify(plan), /acl-entry|approval/);
		const archive = await request(`/api/v1/attachments/archive?id=${id}&manifest=1`, 'GET', undefined, owner.auth);
		assert.doesNotMatch(JSON.stringify(archive.data), /acl-entry|approval/, 'a download of everything');
		const copied = (await done('/api/v1/things/bulk', 'POST', { op: 'copy', ids: [id] }, owner.auth)).results[0].newId;
		assert.deepEqual((await rowsOf(copied)).map((row) => row.ownerId), [owner.id], 'a copy has its own row only');
		for (const row of await rowsOf(id)) assert.equal(family(row as any), 'excluded-authority', 'a backup of the account');
	});

	// ── below the routes ──
	await t.test('another Thing that has the id of a row', async () => {
		const id = await make('component'), [row] = await rowsOf(id);
		for (const fields of [{ ownerId: reader.id }, { thingtime: ['data'] }]) {
			await things.deleteOne({ shareId: row.shareId });
			const { _id, ...rest } = row, planted = { ...rest, ...fields };
			await things.insertOne({ ...planted });
			assert.deepEqual(await state(id), PENDING, JSON.stringify(fields));
			await patch(id, edits.component(word()));
			assert.equal(await approve(id), false);
			assert.deepEqual(await state(id), PENDING);
			const { _id: _other, ...kept } = await docOf(row.shareId);
			assert.deepEqual(kept, planted, 'it stays as it is');
		}
	});

	await t.test('a write without History', async () => {
		const noHistory = { recordsOwnHistory: true };
		for (const kind of kinds) {
			const created: any = await createThing(owner.id, { thingtime: [kind], crystal: crystals[kind](word()) } as any, { id: owner.id }, null, noHistory);
			assert.equal(created.ok, true, created.error);
			const id = created.doc.shareId;
			await written(id);
			assert.equal((await updateThing({ id: owner.id }, id, { crystal: edits[kind](word()) } as any, noHistory)).ok, true);
			assert.deepEqual(await state(id), APPROVED, `the owner: ${kind}`);
			await share(id);
			const saved: any = await updateThing({ id: editor.id, username: editor.username } as any, id, { crystal: edits[kind](word()) } as any, noHistory);
			assert.equal(saved.ok, true, saved.error);
			assert.deepEqual(await state(id), PENDING, `an editor: ${kind}`);
		}
	});

	await t.test('a copy that a restore makes, and a request of an Action in a chat', async () => {
		const { newThingMutationCapture } = await import('../timeline/recordMutation'), { withProgramRequest } = await import('../timeline/mutationContext');
		const copy: any = await createThing(owner.id, { thingtime: ['component'], crystal: crystals.component(word()) } as any, { id: owner.id }, null, { timelineCapture: { ...newThingMutationCapture(owner.id, 'api'), restored: 'copy' } });
		assert.deepEqual(await state(copy.doc.shareId), PENDING);
		const id = await make('webpage');
		assert.equal((await withProgramRequest(() => updateThing({ id: owner.id }, id, { crystal: edits.webpage(word()) } as any))).ok, true);
		assert.deepEqual(await state(id), PENDING);
	});

	await t.test('a write that an app makes', async () => {
		const app = { appId: `app_${word()}`, ownerId: owner.id, username: owner.username, sharedRead: false, scopes: ['things'], sandbox: { space: null } } as any;
		const created: any = await createThing(owner.id, { thingtime: ['webpage'], crystal: crystals.webpage(word()) } as any, { id: owner.id }, app, {});
		assert.equal(created.ok, true, created.error);
		await written(created.doc.shareId);
		assert.deepEqual(await state(created.doc.shareId), PENDING);
	});

	await t.test('a change that stops half way changes no row', async () => {
		let id = '';
		await assert.rejects(withMongoTransaction(async (session) => {
			const made: any = await createThing(owner.id, { thingtime: ['webpage'], crystal: crystals.webpage(word()) } as any, { id: owner.id }, null, { transaction: { session, afterCommit: () => {} } } as any);
			id = made.doc.shareId;
			throw new Error('Stopped');
		}), /Stopped/);
		assert.equal((await rowsOf(id)).length, 0);
		const kept = await make('webpage'), [row] = await rowsOf(kept);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: kept, crystal: edits.webpage(word()), expectedUpdatedAt: new Date(0).toISOString() }, owner.auth)).status, 409);
		assert.deepEqual(await rowsOf(kept), [row]);
	});

	await t.test('two people save the same version at once', async () => {
		for (let round = 0; round < 8; round += 1) {
			const id = await make('webpage'), first = (await docOf(id)).crystal;
			await share(id);
			const at = await versionOf(id), save = (auth: Auth) => request('/api/v1/things', 'PATCH', { id, crystal: edits.webpage(word()), expectedUpdatedAt: at }, auth);
			const [mine, theirs] = await Promise.all([save(owner.auth), save(editor.auth)]);
			assert.deepEqual([mine.status, theirs.status].sort(), [200, 409], 'one of them');
			assert.deepEqual(await state(id), mine.status === 200 ? APPROVED : PENDING);
			if (mine.status !== 200) assert.equal((await rowsOf(id))[0].crystal.hash, approvalHash({ thingtime: ['webpage'], crystal: first }), 'the refused save moved nothing');
		}
	});

	await t.test('an editor saves while the owner’s side decides', async () => {
		for (let round = 0; round < 12; round += 1) for (const decide of [state, approve]) {
			const id = await make('webpage');
			await share(id);
			await things.deleteMany({ targetId: id, 'crystal.family': 'approval' });
			const wrote = patch(id, edits.webpage(word()), editor.auth);
			await new Promise((resolve) => setTimeout(resolve, round * 4));
			await Promise.all([decide(id).catch((error: any) => assert.equal(error.code, 112, String(error))), wrote]);
			const now = await state(id), [row] = await rowsOf(id);
			if (decide === state) assert.deepEqual(now, PENDING);
			else assert.equal(now.approved, row.crystal.hash === approvalHash((await docOf(id)) as any));
			assert.equal(row.crystal.changedByOthers, !now.approved, `round ${round}`);
		}
	});

	await t.test('each change of who may write moves the document', async () => {
		const { addThingAclEntries, removeThingAclEntries } = await import('./things');
		const viewer = { id: owner.id, username: owner.username }, id = await make('webpage'), group = (await done('/api/v1/groups', 'POST', { name: word() }, owner.auth)).group;
		const changes: Record<string, () => Promise<unknown>> = {
			'a person': () => addThingAclEntries(viewer, id, [`tt:user/${editor.username}/write`]),
			'a group': () => addThingAclEntries(viewer, id, [`tt:group/${group.id}/write`]),
			'a person less': () => removeThingAclEntries(viewer, id, [`tt:user/${editor.username}/write`]),
			'a new list': () => share(id)
		};
		for (const [name, change] of Object.entries(changes)) {
			const before = await docOf(id);
			await change();
			const after = await docOf(id);
			assert.ok(after.aclRevision && after.aclRevision !== before.aclRevision, name);
			assert.ok(new Date(after.updatedAt) > new Date(before.updatedAt), name);
		}
		// A group counts by its name on the document, whoever is in it.
		const shared = await make('webpage', owner.auth, { acl: ['tt:custom', `tt:group/${group.id}/write`] });
		await things.deleteMany({ $or: [{ targetId: shared, 'crystal.family': 'approval' }, { targetId: shared, thingtime: 'timeline-event' }] });
		assert.deepEqual(await state(shared), PENDING);
	});

	await t.test('a document from before the rows', async () => {
		for (const [name, last, wanted] of [['only its owner', owner, APPROVED], ['also an editor', editor, PENDING]] as const) {
			const id = await make('action');
			await share(id);
			await patch(id, edits.action(word()), last.auth);
			await things.deleteMany({ targetId: id, 'crystal.family': 'approval' });
			assert.deepEqual(await state(id), wanted, name);
			await things.deleteMany({ targetId: id, 'crystal.family': 'approval' });
			await patch(id, edits.action(word()));
			await written(id);
			assert.deepEqual(await state(id), wanted, `${name}, and then a save`);
		}
		for (const [acl, wanted] of [[['tt:user'], APPROVED], [editable, PENDING]] as const) {
			const id = await make('webpage', owner.auth, { acl });
			await things.deleteMany({ $or: [{ targetId: id, 'crystal.family': 'approval' }, { targetId: id, thingtime: 'timeline-event' }] });
			assert.deepEqual(await state(id), wanted, `no history, ${acl.length} entries`);
		}
	});
});
