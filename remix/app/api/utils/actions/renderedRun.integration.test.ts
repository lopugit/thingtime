import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';
import { ACTION_REQUEST_HEADER } from '../../../schemas/browserActions';
import { waitToRetry } from '../../../tests/waitToRetry';

// A run from drawn content uses the documents that its person approved.
// Opt-in: set TT_SHARED_TEST_URL to a dev stack on its own disposable MongoDB
// replica set, and TT_SHARED_TEST_MONGO to that database.
const base = process.env.TT_SHARED_TEST_URL, mongoUrl = process.env.TT_SHARED_TEST_MONGO;
type Json = Record<string, any>;
type Person = { auth: Record<string, string>; id: string; username: string };

const request = async (path: string, method = 'GET', body?: Json, auth: Record<string, string> = {}): Promise<{ status: number; data: Json }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, data: text.startsWith('{') ? JSON.parse(text) : {} };
		await waitToRetry(response);
	}
};
const done = async (path: string, method: string, body: Json | undefined, auth: Record<string, string>): Promise<Json> => {
	const { status, data } = await request(path, method, body, auth);
	assert.ok(status === 200 || status === 201, `${method} ${path} ${status} ${data.error}`);
	return data;
};
const signUp = async (): Promise<Person> => {
	const username = `drawn${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	if (response.status === 429) return waitToRetry(response).then(signUp);
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { auth: { Cookie: response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') }, id: (await response.json()).user.id, username };
};
const word = () => `w${randomUUID().replace(/-/g, '').slice(0, 12)}`;

test('a run from drawn content', { skip: !(base && mongoUrl) && 'Set TT_SHARED_TEST_URL and TT_SHARED_TEST_MONGO' }, async (t) => {
	for (const url of [base!, mongoUrl!]) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost)$/);
	process.env.MONGODB_CONNECTION_STRING = mongoUrl;
	const client = await MongoClient.connect(mongoUrl!);
	t.after(() => client.close());
	const { approvalHash, approveContent } = await import('../things/contentApproval');
	const { getThingsCollection, withMongoTransaction } = await import('../mongodb/collections');
	const things = (await getThingsCollection()) as any;
	const owner = await signUp(), editor = await signUp();
	const editable = ['tt:custom', `tt:user/${editor.username}/write`];

	const make = async (kind: string, crystal: Json, acl = ['tt:user'], person = owner, fields: Json = {}): Promise<Json> =>
		(await done('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl, ...fields }, person.auth)).thing;
	const save = (id: string, crystal: Json, person: Person) => done('/api/v1/things', 'PATCH', { id, crystal }, person.auth);
	const action = async (value: unknown = 'done', acl?: string[], fields: Json = {}, person = owner): Promise<Json> =>
		make('action', { name: 'Go', actionKey: `go-${word()}`, version: 1, capabilities: [], steps: [{ op: 'return', value }], ...fields }, acl, person);
	const card = (text: string): Json => ({ render: { tag: 'p', children: [text] } });
	const component = (text: string, acl?: string[], person = owner) => make('component', { name: 'Card', componentKey: `card-${word()}`, version: 1, ...card(text) }, acl, person);
	const page = (ids: string[], acl?: string[]) => make('webpage', { name: 'Page', blocks: ids.map((id, index) => ({ id: `b${index}`, type: 'component', component: id })) }, acl);
	const approve = async (id: string, person = owner) => { const doc = await things.findOne({ shareId: id }); assert.equal(await withMongoTransaction((session) => approveContent(things, doc, approvalHash(doc), person.id, session)), true); };
	const open = async (id: string, person = owner): Promise<{ root: string; documents: Json }> => (await done(`/api/v1/webpages/resolve?id=${id}`, 'GET', undefined, person.auth)).drawn;
	const read = async (id: string, person = owner): Promise<Json> => (await done(`/api/v1/things?id=${id}`, 'GET', undefined, person.auth)).drawn?.documents;
	const run = (reference: string, fields: Json, person = owner) => request('/api/v1/actions/run', 'POST', { action: reference, inputs: {}, source: 'component', ...fields }, person.auth);
	const runs = async (reference: string, fields: Json, result: unknown = 'done', person = owner) => {
		const { status, data } = await run(reference, fields, person);
		assert.equal(status, 200, data.error);
		assert.deepEqual(data.result, result);
	};
	/** The person's requests as the host of a browser Action sends them. */
	const program = { ...owner, auth: { ...owner.auth, [ACTION_REQUEST_HEADER]: '1' } };
	const waits = async (reference: string, fields: Json, documents: string[], path?: string, person = owner) => {
		const { status, data } = await run(reference, fields, person);
		assert.deepEqual([status, data.reason, data.review?.documents], [409, 'review_needed', documents], JSON.stringify(data));
		if (path) assert.equal(data.review.path, path);
		assert.ok(data.error.includes(data.review.path), data.error);
	};

	await t.test('a page answers a statement for each document that it draws', async () => {
		const go = await action(), one = await component('one'), theirs = await component('theirs', ['tt:all'], editor), home = await page([one.id, theirs.id]);
		const first = await open(home.id);
		assert.deepEqual([first.root, Object.keys(first.documents).sort()], [home.id, [home.id, one.id, theirs.id].sort()]);
		assert.equal(first.documents[theirs.id], null);
		await waits(go.id, { page: home.id, drawn: first }, [theirs.id], `/thing/${home.id}`);
		await approve(theirs.id);
		const drawn = await open(home.id);
		await runs(go.id, { page: home.id, drawn });
		await runs(go.crystal.actionKey, { page: home.id, drawn });
		await runs(go.id, { page: home.id });
		// Another person, another root, another document, changed text.
		await done('/api/v1/things', 'PATCH', { id: one.id, acl: ['tt:all'] }, owner.auth);
		const elsewhere = await page([one.id]), other = await open(elsewhere.id);
		const mine = await make('webpage', { name: 'Page', blocks: [{ id: 'b', type: 'component', component: one.id }] }, ['tt:user'], editor);
		await approve(one.id, editor);
		for (const statement of [other.documents[one.id], (await open(mine.id, editor)).documents[one.id], drawn.documents[theirs.id], drawn.documents[one.id].replace(/^./, (letter: string) => (letter === 'a' ? 'b' : 'a')), null]) {
			await waits(go.id, { page: home.id, drawn: { ...drawn, documents: { ...drawn.documents, [one.id]: statement } } }, [one.id]);
		}
		const { [home.id]: _root, ...parts } = drawn.documents;
		await waits(go.id, { page: home.id, drawn: { root: home.id, documents: parts } }, [home.id]);
		assert.equal(await open(home.id, editor).catch(() => undefined), undefined);
	});

	await t.test('a page of Thingtime needs no approval', async () => {
		const seeded = await things.findOne({ ownerId: 'system', thingtime: 'component', 'crystal.render': { $exists: true } });
		assert.ok(seeded, 'a seeded Component');
		const go = await action(), home = await page([seeded.shareId]), drawn = await open(home.id);
		assert.ok(drawn.documents[seeded.shareId]);
		await runs(go.id, { page: home.id, drawn });
		const alone = await read(seeded.shareId);
		assert.ok(alone[seeded.shareId]);
		await runs(go.id, { page: seeded.shareId, drawn: { root: seeded.shareId, documents: alone } });
		await runs(go.id, { page: seeded.shareId });
	});

	await t.test('a change by somebody else, and the same content back', async () => {
		const go = await action(), one = await component('one', editable), home = await page([one.id]);
		const before = await open(home.id);
		await runs(go.id, { page: home.id });
		await save(one.id, card('two'), editor);
		const during = await open(home.id);
		assert.equal(during.documents[one.id], null);
		await runs(go.id, { page: home.id, drawn: before });
		await waits(go.id, { page: home.id, drawn: during }, [one.id]);
		await waits(go.id, { page: home.id }, [one.id]);
		await save(one.id, card('one'), editor);
		await waits(go.id, { page: home.id, drawn: during }, [one.id]);
		await waits(go.id, { page: home.id }, [one.id]);
		await runs(go.id, { page: home.id, drawn: await open(home.id) });
		await approve(one.id);
		await runs(go.id, { page: home.id });
	});

	await t.test('a save answers a new statement, and an open tab keeps its own', async () => {
		const go = await action(), one = await component('one'), home = await page([one.id]), drawn = await open(home.id);
		const saved = (await save(one.id, card('two'), owner)).drawn.documents;
		assert.notEqual(saved[one.id], drawn.documents[one.id]);
		await runs(go.id, { page: home.id, drawn: { ...drawn, documents: { ...drawn.documents, ...saved } } });
		await runs(go.id, { page: home.id, drawn });
		for (const [path, method, fields] of [['/api/v1/things/update', 'POST', card('three')], ['/api/v1/things', 'PUT', { name: 'Card', componentKey: one.crystal.componentKey, version: 1, ...card('four') }]] as const) {
			const answer = await done(path, method, { id: one.id, thingtime: ['component'], crystal: fields }, owner.auth);
			assert.ok(answer.drawn.documents[one.id], path);
		}
		const created = await done('/api/v1/things', 'POST', { thingtime: ['component'], acl: editable, crystal: { name: 'Card', componentKey: `card-${word()}`, version: 1, ...card('x') } }, owner.auth);
		assert.ok(created.drawn.documents[created.thing.id]);
		await save(created.thing.id, card('y'), editor);
		assert.equal((await save(created.thing.id, card('z'), owner)).drawn.documents[created.thing.id], null);
	});

	await t.test('a Component that is read later, or drawn on its own', async () => {
		const go = await action(), one = await component('one'), later = await component('later', editable), home = await page([one.id]);
		const drawn = await open(home.id), documents = { ...drawn.documents, ...(await read(later.id)) };
		await runs(go.id, { page: home.id, drawn: { root: home.id, documents } });
		await runs(go.id, { page: later.id, drawn: { root: later.id, documents: await read(later.id) } });
		const family = await done(`/api/v1/components/browse?family=${later.crystal.componentKey}`, 'GET', undefined, owner.auth);
		await runs(go.id, { page: later.id, drawn: { root: later.id, documents: family.drawn.documents } });
		await save(later.id, card('changed'), editor);
		await waits(go.id, { page: later.id, drawn: { root: later.id, documents: await read(later.id) } }, [later.id]);
		await waits(go.id, { page: later.id }, [later.id]);
	});

	await t.test('an app folder and data that a schema draws', async () => {
		const go = await action();
		const embedded = (text: string): Json => ({ name: 'App', builderApp: true, metadata: { interactive: true }, renderComponent: card(text) });
		const app = await make('folder', embedded('one'), editable);
		await runs(go.id, { page: app.id });
		await runs(go.id, { page: app.id, drawn: { root: app.id, documents: await read(app.id) } });
		await save(app.id, embedded('two'), editor);
		await waits(go.id, { page: app.id }, [app.id]);
		await waits(go.id, { page: app.id, drawn: { root: app.id, documents: await read(app.id) } }, [app.id]);

		const schema = await make('schema', { name: `Note ${word()}`, fields: [{ name: 'title', type: 'string' }], ...card('one') }, editable);
		const note = await make('data', { schema: schema.crystal.name, schemaId: schema.id, title: 'x' });
		const drawn = async () => (await done(`/api/v1/things?id=${schema.id}&sharedRoot=${note.id}`, 'GET', undefined, owner.auth)).drawn.documents;
		await runs(go.id, { page: note.id });
		await runs(go.id, { page: note.id, drawn: { root: note.id, documents: await drawn() } });
		await waits(go.id, { page: note.id, drawn: { root: note.id, documents: {} } }, [note.id]);
		await save(schema.id, card('two'), editor);
		await waits(go.id, { page: note.id }, [schema.id]);
		await waits(go.id, { page: note.id, drawn: { root: note.id, documents: await drawn() } }, [schema.id]);
	});

	await t.test('data without a schema of its own that draws it', async () => {
		const go = await action(), fields = [{ name: 'title', type: 'string' }];
		const theirs = await make('schema', { name: `Note ${word()}`, fields, ...card('one') }, ['tt:all'], editor), plain = await make('schema', { name: `Note ${word()}`, fields }), part = await component('one');
		for (const [name, schemaId] of [['no schema', undefined], ['a schema of another person', theirs.id], ['a schema that draws nothing', plain.id], ['a schema that is gone', randomUUID()], ['a Component', part.id]] as const) {
			const note = await make('data', { title: name });
			// Written as it could be stored: a save may leave an unknown schemaId out.
			if (schemaId) await things.updateOne({ shareId: note.id }, { $set: { 'crystal.schemaId': schemaId } });
			await waits(go.id, { page: note.id }, [note.id]);
			for (const documents of [{}, await read(part.id)]) await waits(go.id, { page: note.id, drawn: { root: note.id, documents } }, [note.id]);
		}
	});

	await t.test('a page of somebody else, a page that is gone, and a run that names no page', async () => {
		const go = await action(), theirs = await make('webpage', { name: 'Page', blocks: [] }, ['tt:all'], editor);
		for (const id of [theirs.id, randomUUID()]) {
			await waits(go.id, { page: id }, [id]);
			await waits(go.id, { page: id, drawn: { root: id, documents: {} } }, [id]);
		}
		assert.equal((await run(go.id, { executionVersion: '1.55.0' })).status, 400);
		assert.equal((await run(go.id, { drawn: {} })).status, 400);
	});

	await t.test('an own Action that somebody else changed, however it is run', async () => {
		const returns = (value: string): Json => ({ steps: [{ op: 'return', value }] });
		const noted = await make('schema', { name: word(), fields: [{ name: 'title', type: 'string' }] });
		const go = await action('one', editable), home = await page([]), path = `/actions/${go.id}`;
		const parent = await action('', undefined, { capabilities: [{ capability: 'actions.invoke', actions: [go.id] }], steps: [{ op: 'actions.invoke', action: go.id }, { op: 'return', value: '$step.1' }] });
		const token = { Authorization: `Bearer ${(await done('/api/v1/tokens', 'POST', { name: 'Runs', scopes: ['things', 'actions.run'], expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false }, owner.auth)).token}` };
		const direct = { source: undefined };
		await runs(go.id, direct, 'one');
		await runs(parent.id, direct, 'one');
		await save(go.id, returns('two'), editor);
		for (const reference of [go.id, go.crystal.actionKey]) for (const fields of [direct, { page: home.id }, { page: home.id, drawn: await open(home.id) }, { drawn: { root: parent.id, documents: {} } }]) await waits(reference, fields, [go.id], path, program);
		const byToken = await request('/api/v1/actions/run', 'POST', { action: go.id, inputs: {} }, token);
		assert.deepEqual([byToken.status, byToken.data.reason], [409, 'review_needed']);
		// An Action that calls it does not start, however deep the call is.
		const title = word(), saves = { op: 'things.create', schema: noted.crystal.name, values: { title }, as: 'row' };
		const allowed = [{ capability: 'things.create', schemas: [noted.crystal.name] }];
		const job = await action('', undefined, { capabilities: [...allowed, { capability: 'actions.invoke', actions: [parent.id] }], steps: [saves, { op: 'actions.invoke', action: parent.id }] });
		const list = await action('', undefined, { capabilities: [...allowed, { capability: 'actions.invoke', actions: [go.crystal.actionKey] }], steps: [saves, { op: 'each', list: [1, 2], action: go.crystal.actionKey }] });
		for (const caller of [parent, job, list]) await waits(caller.id, direct, [go.id], path);
		assert.equal(await things.countDocuments({ ownerId: owner.id, 'crystal.title': title }), 0);
		await waits(parent.id, { drawn: { root: go.id, documents: {} } }, [go.id], path, program);
		assert.equal((await done(`/api/v1/things?id=${go.id}`, 'GET', undefined, owner.auth)).thing.crystal.steps[0].value, 'two');
		await approve(go.id);
		await runs(go.id, direct, 'two');
		await runs(job.id, direct, null);
		await runs(list.id, direct, null);
		assert.equal(await things.countDocuments({ ownerId: owner.id, 'crystal.title': title }), 2);
		await runs(parent.id, { drawn: { root: go.id, documents: {} } }, 'two', program);
		// Its title runs nothing.
		await save(go.id, { name: 'Another title' }, editor);
		await runs(go.id, direct, 'two');
	});

	await t.test('an Action that is another kind as well', async () => {
		for (const kinds of [['action', 'component'], ['webpage', 'action'], ['schema', 'action']]) {
			const { status, data } = await request('/api/v1/things', 'POST', { thingtime: kinds, crystal: { ...(await action()).crystal, actionKey: `go-${word()}`, componentKey: `card-${word()}`, ...card('one'), blocks: [], fields: [] }, acl: ['tt:user'] }, owner.auth);
			assert.equal(status, 200, data.error);
			await runs(data.thing.id, { source: undefined });
		}
		// Stored by an older version, whatever a save accepts now.
		const go = await action();
		await things.updateOne({ shareId: go.id }, { $set: { thingtime: ['action', 'component'] } });
		await approve(go.id);
		await runs(go.id, { source: undefined });
		await runs(go.crystal.actionKey, { source: undefined });
	});

	await t.test('a browser Action is not prepared, on its own or for another', async () => {
		const browser = await action('one', editable, { runtime: 'browser' });
		const prepared = (fields: Json = {}) => run(browser.id, { execution: 'browser', executionVersion: '1.53.0', ...fields }, program);
		const caller = await action('x', undefined, { runtime: 'browser' }), home = (await page([])).id;
		assert.equal((await prepared({ page: home })).data.status, 'prepared');
		assert.equal((await prepared({ drawn: { root: caller.id, documents: {} } })).data.status, 'prepared');
		await save(browser.id, { steps: [{ op: 'return', value: 'two' }] }, editor);
		for (const answer of [await prepared({ page: home }), await prepared({ drawn: { root: caller.id, documents: {} } })]) assert.deepEqual([answer.status, answer.data.reason], [409, 'review_needed']);
	});

	await t.test('an Action as the root', async () => {
		const go = await action(), caller = await action('x', undefined, { runtime: 'browser' }), one = await component('one', editable), home = await page([one.id]);
		const from = (root: string, fields: Json = {}) => ({ drawn: { root, documents: {} }, ...fields });
		await runs(go.id, from(caller.id), 'done', program);
		// A control sends what was drawn. Only an Action that calls another one names itself.
		for (const fields of [{}, { page: home.id }, { execution: 'browser', executionVersion: '1.55.0' }]) await waits(go.id, from(caller.id, fields), [caller.id]);
		// An Action of another account counts when this person may read it, and is otherwise not there.
		const make2 = (acl: string[]) => make('action', { name: 'Go', actionKey: `go-${word()}`, version: 1, runtime: 'browser', capabilities: [], steps: [{ op: 'return', value: 1 }] }, acl, editor);
		const hidden = await make2(['tt:user']), shared = await make2(['tt:all']), gone = randomUUID();
		await runs(go.id, from(shared.id), 'done', program);
		const answers = await Promise.all([hidden.id, gone].map(async (id) => {
			const { status, data } = await run(go.id, from(id), program);
			return [status, JSON.stringify(data).split(id).join('id')];
		}));
		assert.deepEqual(answers[0], answers[1]);
		assert.equal(answers[0][0], 409);
	});

	await t.test('an Action of another account that the own Action calls', async () => {
		const returns = (value: unknown): Json => ({ steps: [{ op: 'return', value }] }), calls = (id: string): Json => ({ capabilities: [{ capability: 'actions.invoke', actions: [id] }], steps: [{ op: 'actions.invoke', action: id }, { op: 'return', value: '$step.1' }] });
		const direct = { source: undefined };
		const deepest = await action('theirs', ['tt:all'], {}, editor), theirs = await action('', ['tt:all'], calls(deepest.id), editor), go = await action('', undefined, calls(theirs.id));
		await waits(go.id, direct, [theirs.id], `/actions/${theirs.id}`);
		await approve(theirs.id);
		await waits(go.id, direct, [deepest.id], `/actions/${deepest.id}`);
		await approve(deepest.id);
		await runs(go.id, direct, 'theirs');
		await save(deepest.id, returns('changed'), editor);
		await waits(go.id, direct, [deepest.id], `/actions/${deepest.id}`);
		// Their Action, run as it is, was this person's own choice.
		await runs(theirs.id, direct, 'changed');
		const { data } = await run(go.id, {});
		assert.notEqual(data.result, 'changed', 'a control uses own Actions only, also below the first one');
		// An Action of Thingtime needs no approval.
		const seeded = `action-${word()}`;
		await things.insertOne({ ...(await things.findOne({ shareId: deepest.id }, { projection: { _id: 0 } })), shareId: seeded, ownerId: 'system', 'crystal.actionKey': undefined });
		try {
			await runs((await action('', undefined, calls(seeded))).id, direct, 'changed');
		} finally {
			await things.deleteOne({ shareId: seeded });
		}
	});

	await t.test('a run for another person, from the page that names it', async () => {
		const guest = await signUp(), headers = { ...owner.auth, Origin: new URL(base!).origin }, shared = ['tt:custom', `tt:user/${guest.username}`, `tt:user/${editor.username}/write`];
		const notes = await make('schema', { name: word(), fields: [{ name: 'title', type: 'string' }] });
		const go = await action('', ['tt:custom', `tt:user/${editor.username}/write`], { capabilities: [{ capability: 'things.read', schemas: [notes.id] }], steps: [{ op: 'things.search', schema: notes.id }, { op: 'return', value: 'ran' }] });
		const button = (text: string): Json => ({ render: { tag: 'button', ttAction: go.id, children: [text] } });
		const part = await make('component', { name: 'Card', componentKey: `card-${word()}`, version: 1, ...button('one') }, shared), home = await page([part.id], shared);
		const scope = async () => {
			const now = await done(`/api/v1/actions/run-scope?action=${go.id}`, 'GET', undefined, headers);
			await done('/api/v1/actions/run-scope', 'POST', { action: go.id, program: now.program, expectedRevision: now.scope?.revision ?? null, scope: { read: [{ schemaId: notes.id, fields: '*' }], create: [], update: [] }, load: true }, { ...headers, [OWNER_EDIT_HEADER]: await usedPartsHash([{ id: go.id, hash: now.program }]) });
		};
		await scope();
		await done('/api/v1/things/acl', 'POST', { id: go.id, family: 'run', operation: 'add', entries: [`tt:user/${guest.username}`] }, headers);
		await done('/api/v1/things/app-consent', 'POST', { root: home.id, purpose: 'page-load', agreed: true }, { ...guest.auth, Origin: new URL(base!).origin });
		const ways = () => [{ delegated: true, requestId: randomUUID() }, { delegated: true, load: true }];
		const press = (fields: Json) => request('/api/v1/actions/run', 'POST', { action: go.id, inputs: {}, sharedRoot: home.id, ...fields }, guest.auth);
		const works = async (label: string) => { for (const fields of ways()) { const { status, data } = await press(fields); assert.deepEqual([status, data.mode, data.result], [200, 'delegated', 'ran'], `${label} ${JSON.stringify([fields, data])}`); } };
		const ready = async () => (await done(`/api/v1/webpages/resolve?id=${home.id}`, 'GET', undefined, guest.auth)).delegation?.actions.map((entry: Json) => entry.ready);
		const pauses = async (label: string) => {
			for (const fields of ways()) {
				const { status, data } = await press(fields);
				assert.deepEqual([status, data], [409, { ok: false, error: 'The owner needs to review this page', reason: 'owner_review_needed' }], label);
			}
			assert.deepEqual(await ready(), [false], label);
		};
		await works('as the owner made it');
		assert.deepEqual(await ready(), [true]);
		await save(part.id, button('two'), editor);
		await pauses('a changed Component');
		// Without the page, and as an ordinary shared run, nothing changes.
		assert.equal((await press({ delegated: true, sharedRoot: undefined })).data.mode, 'delegated');
		assert.equal((await press({})).data.mode, undefined);
		await approve(part.id);
		await works('approved');
		await save(home.id, { name: 'Changed' }, editor);
		await pauses('a changed page');
		await approve(home.id);
		await works('approved again');
		// The Action itself: its name is not part of what was approved, its version is.
		await save(go.id, { name: 'Named' }, editor);
		await works('a new name');
		await save(go.id, { version: 2 }, editor);
		for (const fields of ways()) { const { status, data } = await press(fields); assert.deepEqual([status, data.error, data.review], [409, 'The owner needs to review this Action', undefined], JSON.stringify(fields)); }
		assert.equal(await things.countDocuments({ thingtime: 'notification', ownerId: owner.id, targetId: go.id }), 1, 'its owner gets one question');
		assert.deepEqual(await ready(), [false]);
		// A visitor who did not agree keeps the ordinary read-only run.
		await done('/api/v1/things/app-consent', 'POST', { root: home.id, purpose: 'page-load', agreed: false }, { ...guest.auth, Origin: new URL(base!).origin });
		const loaded = await press({ delegated: true, load: true });
		assert.deepEqual([loaded.status, loaded.data.mode], [200, undefined], JSON.stringify(loaded.data));
	});

	await t.test('the Action that a page starts when it opens', async () => {
		const once = (text: string) => ({ op: 'return', value: text });
		const go = await action('', undefined, { inputs: [{ name: 'text', type: 'string' }], steps: [once('$input.text')] });
		const opens = (text: string): Json => ({ name: 'Page', blocks: [], activationAction: { action: go.id, cadence: 'open', inputs: { text } } });
		const home = await make('webpage', opens('one'));
		const activate = async () => {
			const now = await things.findOne({ shareId: home.id });
			return request('/api/v1/actions/run', 'POST', { source: 'activation', action: go.id, activationPageId: home.id, activationPageRevision: now.updatedAt.toISOString(), activationOnceKey: 'open' }, { ...owner.auth, Origin: new URL(base!).origin, 'X-Thingtime-Expected-Actor': owner.id, 'X-Thingtime-Expected-Data-Plane': 'home' });
		};
		const first = await activate();
		assert.deepEqual([first.status, first.data.result], [200, 'one'], JSON.stringify(first.data));
		// Shared for a while, changed then, and private again.
		const before = await things.findOne({ shareId: home.id });
		await done('/api/v1/things', 'PATCH', { id: home.id, acl: editable }, owner.auth);
		await save(home.id, { blocks: [{ id: 'a', type: 'text', text: 'a' }] }, editor);
		await done('/api/v1/things', 'PATCH', { id: home.id, acl: ['tt:user'] }, owner.auth);
		assert.equal((await activate()).data.reason, 'review_needed');
		const { status, data } = await activate();
		assert.deepEqual([status, data.review], [409, { path: `/thing/${home.id}`, documents: [home.id], savedBy: [{ id: home.id, by: 'person', name: editor.username }] }]);
		assert.notEqual(before.updatedAt.getTime(), (await things.findOne({ shareId: home.id })).updatedAt.getTime());
		await approve(home.id);
		assert.equal((await activate()).data.result, 'one');
	});

	await t.test('an app data press on the own page is a run from its content', async () => {
		const go = await action('kept', undefined, { appData: true, capabilities: [{ capability: 'things.create', kinds: ['data'] }] }), one = await component('one', editable), home = await page([one.id]);
		const press = () => run(go.id, { source: undefined, page: home.id, appData: true });
		const first = await press();
		assert.equal(first.status, 200, first.data.error);
		await save(one.id, card('two'), editor);
		await waits(go.id, { source: undefined, page: home.id, appData: true }, [one.id]);
	});
});
