import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { waitToRetry } from '../../../tests/waitToRetry';
import { ACTION_REQUEST_HEADER } from '../../../schemas/browserActions';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';

// The owner looks at what waits and approves exactly what the screen showed.
// Opt-in: set TT_SHARED_TEST_URL to a dev stack on its own disposable MongoDB
// replica set, and TT_SHARED_TEST_MONGO to that database.
const base = process.env.TT_SHARED_TEST_URL, mongoUrl = process.env.TT_SHARED_TEST_MONGO;
type Json = Record<string, any>;
type Auth = Record<string, string>;
type Person = { auth: Auth; id: string; username: string };
type Shown = { id: string; hash: string };
const REVIEW = '/api/v1/things/review';

const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, data: text.startsWith('{') ? JSON.parse(text) : {} };
		await waitToRetry(response);
	}
};
const done = async (path: string, method: string, body: Json | undefined, auth: Auth): Promise<Json> => {
	const { status, data } = await request(path, method, body, auth);
	assert.ok(status === 200 || status === 201, `${method} ${path} ${status} ${data.error}`);
	return data;
};
const signUp = async (): Promise<Person> => {
	const username = `review${randomUUID().replace(/-/g, '').slice(0, 12)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	if (response.status === 429) return waitToRetry(response).then(signUp);
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { auth: { Cookie: response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') }, id: (await response.json()).user.id, username };
};
const word = () => `w${randomUUID().replace(/-/g, '').slice(0, 12)}`;

test('what waits for its owner', { skip: !(base && mongoUrl) && 'Set TT_SHARED_TEST_URL and TT_SHARED_TEST_MONGO' }, async (t) => {
	for (const url of [base!, mongoUrl!]) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost)$/);
	const client = await MongoClient.connect(mongoUrl!);
	t.after(() => client.close());
	const things = client.db().collection<Json>('things_v2');
	const owner = await signUp(), editor = await signUp();
	const editable = ['tt:custom', `tt:user/${editor.username}/write`];
	const make = async (kind: string, crystal: Json, acl = ['tt:user'], auth = owner.auth): Promise<Json> => (await done('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl }, auth)).thing;
	const save = (id: string, crystal: Json, auth: Auth) => done('/api/v1/things', 'PATCH', { id, crystal }, auth);
	const returns = (value: string): Json => ({ steps: [{ op: 'return', value }] });
	const action = (value = 'one', acl?: string[], auth?: Auth, fields: Json = {}) => make('action', { name: 'Go', actionKey: `go-${word()}`, version: 1, capabilities: [], ...returns(value), ...fields }, acl, auth);
	const component = (render: Json, acl?: string[], auth?: Auth) => make('component', { name: 'Card', componentKey: `card-${word()}`, version: 1, render }, acl, auth);
	const text = (value: string): Json => ({ tag: 'p', children: [value] });
	const button = (id: string, value = 'Go'): Json => ({ tag: 'button', ttAction: id, children: [value] });
	const page = (ids: string[], acl?: string[], auth?: Auth) => make('webpage', { name: 'Page', blocks: ids.map((id, index) => ({ id: `b${index}`, type: 'component', component: id })) }, acl, auth);
	const mint = async (name: string, scopes: string[], limits: Json = {}, person = owner): Promise<{ auth: Auth; id: string }> => {
		const minted = await done('/api/v1/tokens', 'POST', { name, scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, person.auth);
		return { auth: { Authorization: `Bearer ${minted.token}` }, id: minted.tokenInfo.id };
	};
	const look = async (ids: string[], person = owner): Promise<Json[]> => (await done(`${REVIEW}?ids=${ids.join(',')}`, 'GET', undefined, person.auth)).documents;
	const decide = async (documents: Shown[]): Promise<Auth> => ({ [OWNER_EDIT_HEADER]: await usedPartsHash(documents) });
	const send = async (documents: Shown[], person = owner, extra: Auth = {}) => request(REVIEW, 'POST', { documents }, { ...person.auth, Origin: new URL(base!).origin, ...(await decide(documents)), ...extra });
	const approve = async (ids: string[], person = owner) => {
		const documents = (await look(ids, person)).map(({ id, hash }) => ({ id, hash })), { status, data } = await send(documents, person);
		assert.deepEqual([status, data], [200, { ok: true, approved: ids }], JSON.stringify(data));
	};
	const drawn = async (id: string, person = owner) => (await done(`/api/v1/webpages/resolve?id=${id}`, 'GET', undefined, person.auth)).drawn;
	const run = (id: string, fields: Json = {}, auth = owner.auth) => request('/api/v1/actions/run', 'POST', { action: id, inputs: {}, ...fields }, auth);
	const press = async (id: string, home: string) => run(id, { source: 'component', page: home, drawn: await drawn(home) });
	const ran = async (answer: Promise<{ status: number; data: Json }>, value: string) => { const { status, data } = await answer; assert.deepEqual([status, data.result], [200, value], JSON.stringify(data)); };
	const waits = async (answer: Promise<{ status: number; data: Json }>, documents: string[]): Promise<Json> => { const { status, data } = await answer; assert.deepEqual([status, data.reason, data.review?.documents], [409, 'review_needed', documents], JSON.stringify(data)); return data; };
	const questions = async (id: string, person = owner) => things.find({ thingtime: 'notification', ownerId: person.id, 'crystal.type': 'action-run', targetId: id }).toArray();
	const row = (id: string, person = owner) => things.findOne({ targetId: id, ownerId: person.id, 'crystal.family': 'approval' });

	await t.test('one approval of all that a page draws', async () => {
		const go = await action(), one = await component(button(go.id), editable), theirs = await component(text('theirs'), ['tt:all'], editor.auth), home = await page([one.id, theirs.id], editable);
		await save(one.id, { render: button(go.id, 'New') }, editor.auth);
		await save(home.id, { name: 'New' }, editor.auth);
		const documents = [home.id, one.id, theirs.id];
		await waits(press(go.id, home.id), documents);
		const seen = await look(documents);
		assert.deepEqual(seen.map(({ id, kind, own, approved, savedBy }) => [id, kind, own, approved, savedBy.by, savedBy.name]), [
			[home.id, 'webpage', true, false, 'person', editor.username], [one.id, 'component', true, false, 'person', editor.username], [theirs.id, 'component', false, false, 'person', editor.username]]);
		assert.deepEqual(seen[1].content.render, button(go.id, 'New'));
		await approve(documents);
		await ran(press(go.id, home.id), 'one');
		assert.deepEqual((await look(documents)).map(({ approved }) => approved), [true, true, true]);
	});

	await t.test('the hash is the one that the screen showed', async () => {
		const go = await action('one', editable), other = await action('one', editable);
		for (const id of [go.id, other.id]) await save(id, returns('two'), editor.auth);
		const shown = (await look([go.id, other.id])).map(({ id, hash }) => ({ id, hash }));
		await save(other.id, returns('three'), editor.auth);
		const late = await send(shown);
		assert.deepEqual([late.status, late.data.changed], [409, [other.id]]);
		// All of it or nothing.
		for (const id of [go.id, other.id]) await waits(run(id), [id]);
		await approve([go.id, other.id]);
		await ran(run(other.id), 'three');
	});

	await t.test('who may approve', async () => {
		const go = await action('one', editable);
		await save(go.id, returns('two'), editor.auth);
		const shown = (await look([go.id])).map(({ id, hash }) => ({ id, hash })), full = await mint('Full', ['things', 'actions.run']);
		for (const [label, answer, status] of [
			['without the header', request(REVIEW, 'POST', { documents: shown }, { ...owner.auth, Origin: new URL(base!).origin }), 403],
			['with the header of other content', send(shown, owner, await decide([{ id: go.id, hash: 'a'.repeat(64) }])), 403],
			['from an Action', send(shown, owner, { [ACTION_REQUEST_HEADER]: '1' }), 403],
			['from another website', send(shown, owner, { Origin: 'https://example.invalid' }), 403],
			['an access token', send(shown, { ...owner, auth: full.auth }), 401],
			['nobody', send(shown, { ...owner, auth: {} }), 401]
		] as const) assert.equal((await answer).status, status, label);
		await waits(run(go.id), [go.id]);
		// Somebody else approves for themselves only.
		assert.equal((await send(shown, editor)).status, 200);
		await waits(run(go.id), [go.id]);
		const secret = await action();
		assert.equal((await send([{ id: secret.id, hash: 'a'.repeat(64) }], editor)).status, 409);
		assert.deepEqual(await look([secret.id], editor), []);
		assert.equal((await request(`${REVIEW}?ids=${go.id}`, 'GET', undefined, full.auth)).status, 401);
		await approve([go.id]);
		await ran(run(go.id), 'two');
	});

	await t.test('the run scope is the owner’s own decision as well', async () => {
		const go = await action(), now = await done(`/api/v1/actions/run-scope?action=${go.id}`, 'GET', undefined, owner.auth);
		const body = { action: go.id, program: now.program, expectedRevision: null, scope: { read: [], create: [], update: [] } }, auth = { ...owner.auth, Origin: new URL(base!).origin }, mark = await decide([{ id: go.id, hash: now.program }]);
		for (const headers of [auth, { ...auth, ...mark, [ACTION_REQUEST_HEADER]: '1' }]) assert.equal((await request('/api/v1/actions/run-scope', 'POST', body, headers)).status, 403);
		await done('/api/v1/actions/run-scope', 'POST', body, { ...auth, ...mark });
	});

	await t.test('a save of an Action that waits leaves it waiting, and the review approves it', async () => {
		const go = await action('one', editable), auth = { ...owner.auth, Origin: new URL(base!).origin };
		await save(go.id, returns('theirs'), editor.auth);
		for (const crystal of [{ version: 2 }, returns('mine')]) for (const named of [false, true]) {
			const [shown] = await look([go.id]);
			await done('/api/v1/things', 'PATCH', { id: go.id, crystal, expectedUpdatedAt: (await done(`/api/v1/things?id=${go.id}`, 'GET', undefined, owner.auth)).thing.updatedAt }, { ...auth, ...(named ? { [OWNER_EDIT_HEADER]: shown.hash } : {}) });
			await waits(run(go.id), [go.id]);
		}
		await approve([go.id]);
		await ran(run(go.id), 'mine');
	});

	await t.test('the own save of a page runs what the person had on screen, unless the page waited', async () => {
		const go = await action(), home = await page([], editable), button = (text: string) => [{ id: text, type: 'element', tag: 'button', text, props: { 'data-tt-action': go.id } }];
		const saveNamed = async (blocks: Json[]) => done('/api/v1/things', 'PATCH', { id: home.id, crystal: { blocks }, expectedUpdatedAt: (await done(`/api/v1/things?id=${home.id}`, 'GET', undefined, owner.auth)).thing.updatedAt }, owner.auth);
		await saveNamed(button('first'));
		await ran(press(go.id, home.id), 'one');
		// Another person wrote it once and the owner approved that: the save that names the version still counts.
		await save(home.id, { name: 'Theirs' }, editor.auth);
		await approve([home.id]);
		await saveNamed(button('second'));
		await ran(press(go.id, home.id), 'one');
		await save(home.id, { name: 'Theirs again' }, editor.auth);
		await saveNamed(button('third'));
		await waits(press(go.id, home.id), [home.id]);
	});

	await t.test('a save that names a review waits, and nothing else changes', async () => {
		const go = await action(), blocks = [{ id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': go.id } }], id = () => randomUUID();
		const crystal = (name = 'Page') => ({ name, blocks }), fields = { thingtime: ['webpage'], crystal: crystal(), acl: ['tt:user'], needsReview: true };
		const own = await page([]), other = await page([]), chosen = id();
		const saved: [string, Json][] = [
			['a page that only its owner changed', await done('/api/v1/things', 'PATCH', { id: own.id, crystal: crystal(), expectedUpdatedAt: own.updatedAt, needsReview: true }, owner.auth)],
			['the other way to change it', await done('/api/v1/things/update', 'POST', { id: other.id, crystal: crystal(), needsReview: true }, owner.auth)],
			['a new page', await done('/api/v1/things', 'POST', fields, owner.auth)],
			['a new page with a chosen id', await done('/api/v1/things', 'PUT', { ...fields, id: chosen }, owner.auth)],
			['the same page once more', await done('/api/v1/things', 'PUT', { ...fields, id: chosen, crystal: crystal('Again') }, owner.auth)]
		];
		for (const [label, answer] of saved) {
			assert.deepEqual(answer.drawn, { documents: { [answer.thing.id]: null } }, label);
			assert.equal((await questions(answer.thing.id)).length, 0, label);
			assert.equal(JSON.stringify([answer, await things.find({ $or: [{ shareId: answer.thing.id }, { targetId: answer.thing.id }] }).toArray()]).includes('needsReview'), false, label);
		}
		for (const page of new Set(saved.map(([, answer]) => answer.thing.id))) {
			await waits(press(go.id, page), [page]);
			assert.deepEqual((await look([page]))[0].savedBy, { by: 'you' });
			// The next save of the owner does not end it.
			await save(page, { name: 'Mine' }, owner.auth);
			await waits(press(go.id, page), [page]);
			await approve([page]);
			await ran(press(go.id, page), 'one');
			const { updatedAt } = (await done(`/api/v1/things?id=${page}`, 'GET', undefined, owner.auth)).thing;
			await done('/api/v1/things', 'PATCH', { id: page, crystal: { name: 'Mine again' }, expectedUpdatedAt: updatedAt, needsReview: false }, owner.auth);
			await ran(press(go.id, page), 'one');
		}
		// It approves nothing, and a page that runs nothing asks nothing.
		const shared = await page([], editable);
		await save(shared.id, { name: 'Theirs' }, editor.auth);
		for (const needsReview of [false, true]) { await done('/api/v1/things', 'PATCH', { id: shared.id, crystal: crystal('Mine'), needsReview }, owner.auth); await waits(press(go.id, shared.id), [shared.id]); }
		const still = await done('/api/v1/things', 'POST', { ...fields, crystal: { name: 'Notes', blocks: [{ id: 'text', type: 'text', text: 'One' }] } }, owner.auth);
		assert.equal((await done(`/api/v1/webpages/resolve?id=${still.thing.id}`, 'GET', undefined, owner.auth)).reason, undefined);
		assert.equal((await questions(still.thing.id)).length, 0);
	});

	await t.test('one question for each change, at a press and never at a save', async () => {
		const connection = await mint('Claude on my Mac', ['things']), go = await action(), home = await page([(await component(button(go.id))).id]), part = home.crystal.blocks[0].component;
		await ran(press(go.id, home.id), 'one');
		const saves = async () => { for (let count = 0; count < 10; count += 1) { const answer = await save(part, { render: button(go.id, word()) }, connection.auth); assert.deepEqual([answer.ok, answer.reason, answer.review], [true, undefined, undefined]); } };
		await saves();
		assert.equal((await questions(part)).length, 0);
		const refused = await waits(press(go.id, home.id), [part]);
		assert.deepEqual(refused.review.savedBy, [{ id: part, by: 'connection', name: 'Claude on my Mac', runsActions: false }]);
		assert.match(refused.error, /“Claude on my Mac”/);
		await waits(press(go.id, home.id), [part]);
		await saves();
		await waits(press(go.id, home.id), [part]);
		const asked = await questions(part);
		assert.equal(asked.length, 1);
		assert.equal(asked[0].crystal.href, `/thing/${home.id}?review=1`);
		assert.match(asked[0].crystal.preview, /“Claude on my Mac”/);
		assert.equal(JSON.stringify([refused, asked]).includes(connection.id), false, 'the id of the connection stays on the server');
		await approve([part]);
		await saves();
		await waits(press(go.id, home.id), [part]);
		assert.equal((await questions(part)).length, 2, 'a new change after the approval');
	});

	await t.test('who saved last', async () => {
		const go = await action('one', editable), last = async () => (await look([go.id]))[0].savedBy;
		assert.deepEqual(await last(), { by: 'you' });
		await save(go.id, returns('two'), editor.auth);
		assert.deepEqual(await last(), { by: 'person', name: editor.username });
		const theirs = await mint('Private name', ['things'], {}, editor);
		await save(go.id, returns('three'), theirs.auth);
		assert.deepEqual(await last(), { by: 'person', name: editor.username });
		const full = await mint('Agent', ['things', 'actions.run']);
		await save(go.id, returns('four'), full.auth);
		assert.deepEqual(await last(), { by: 'connection', name: 'Agent', runsActions: true });
		// A token of the owner learns no name of another one.
		const limited = await waits(run(go.id, {}, full.auth), [go.id]);
		assert.equal(limited.review.savedBy, undefined);
		await save(go.id, returns('five'), { ...owner.auth, [ACTION_REQUEST_HEADER]: '1' });
		assert.deepEqual(await last(), { by: 'action' });
		// A row from before the server kept it.
		await things.updateOne({ _id: (await row(go.id))!._id }, { $unset: { 'crystal.savedBy': 1 } });
		assert.deepEqual(await last(), { by: 'unknown' });
		await save(go.id, returns('six'), editor.auth);
		await things.updateOne({ _id: (await row(go.id))!._id }, { $unset: { 'crystal.savedBy': 1 } });
		assert.deepEqual(await last(), { by: 'person', name: editor.username });
	});

	await t.test('a document that runs nothing asks nothing, and a source through an Action waits', async () => {
		const notes = await make('schema', { name: word(), fields: [{ name: 'title', type: 'string' }] }), connection = await mint('Writer', ['things']);
		const quiet = await component({ tag: 'p', children: ['one'] }, undefined, connection.auth), still = await page([quiet.id], undefined, connection.auth);
		for (const id of [quiet.id, still.id]) assert.equal((await look([id]))[0].approved, false);
		const opened = await done(`/api/v1/webpages/resolve?id=${still.id}`, 'GET', undefined, owner.auth);
		assert.equal(opened.reason, undefined);
		for (const id of [quiet.id, still.id]) { await done(`/api/v1/things?id=${id}`, 'GET', undefined, owner.auth); assert.equal((await questions(id)).length, 0); }
		const list = await action('', undefined, undefined, { capabilities: [{ capability: 'things.read', schemas: [notes.id] }], steps: [{ op: 'things.search', schema: notes.id }, { op: 'return', value: 'rows' }] });
		const live = await make('component', { name: 'List', componentKey: word(), version: 1, render: text('list'), source: { action: list.id } }, undefined, connection.auth), home = await page([live.id]);
		await waits(press(list.id, home.id), [live.id]);
		assert.equal((await questions(live.id)).length, 1);
		await approve([live.id]);
		await ran(press(list.id, home.id), 'rows');
	});

	await t.test('an Action that a limited token wrote runs for that token', async () => {
		const limits = { onlyCreatedThings: true }, scopes = ['things', 'actions.run'];
		const token = await mint('One', scopes, limits), second = await mint('Two', scopes, limits);
		const mine = await action('one', undefined, token.auth);
		await ran(run(mine.id, {}, token.auth), 'one');
		await save(mine.id, returns('two'), token.auth);
		await ran(run(mine.id, {}, token.auth), 'two');
		// For nobody else, and not from drawn content.
		await waits(run(mine.id), [mine.id]);
		await waits(run(mine.id, { source: 'component', page: (await page([])).id }, token.auth), [mine.id]);
		const all = await mint('All', scopes);
		await waits(run(mine.id, {}, all.auth), [mine.id]);
		// Another person changed it: one field, or all of it, does not make it the token's again.
		await done('/api/v1/things', 'PATCH', { id: mine.id, acl: editable }, owner.auth);
		await ran(run(mine.id, {}, token.auth), 'two');
		await save(mine.id, returns('three'), editor.auth);
		await waits(run(mine.id, {}, token.auth), [mine.id]);
		await save(mine.id, { version: 2 }, token.auth);
		await waits(run(mine.id, {}, token.auth), [mine.id]);
		const { crystal } = (await done(`/api/v1/things?id=${mine.id}`, 'GET', undefined, token.auth)).thing;
		await done('/api/v1/things', 'PUT', { id: mine.id, thingtime: ['action'], crystal: { ...crystal, version: 3 } }, token.auth);
		await waits(run(mine.id, {}, token.auth), [mine.id]);
		// The owner approves, and it goes on from there.
		await approve([mine.id]);
		await ran(run(mine.id, {}, token.auth), 'three');
		await save(mine.id, returns('four'), token.auth);
		await ran(run(mine.id, {}, token.auth), 'four');
		assert.equal((await look([mine.id]))[0].approved, false, 'the review stays open');
		// The owner's own change, without an approval, waits for everybody.
		await save(mine.id, returns('five'), owner.auth);
		await waits(run(mine.id, {}, token.auth), [mine.id]);
		// A change by another token takes it away, and the first one does not get it back.
		const both = await action('one', undefined, token.auth);
		await done('/api/v1/things', 'PATCH', { id: both.id, tokenAcl: [`tt:token/${token.id}`, `tt:token/${second.id}`] }, owner.auth);
		await save(both.id, returns('two'), second.auth);
		await waits(run(both.id, {}, second.auth), [both.id]);
		await save(both.id, { version: 2 }, token.auth);
		await waits(run(both.id, {}, token.auth), [both.id]);
	});

	await t.test('each called Action is judged by itself', async () => {
		const token = await mint('Caller', ['things', 'actions.run'], { visibility: 'private' }), second = await mint('Other', ['things', 'actions.run'], { visibility: 'private' });
		const calls = (id: string) => ({ capabilities: [{ capability: 'actions.invoke', actions: [id] }], steps: [{ op: 'actions.invoke', action: id }, { op: 'return', value: '$step.1' }] });
		const own = await action('own', undefined, token.auth), theirs = await action('theirs', undefined, second.auth);
		await ran(run((await action('', undefined, token.auth, calls(own.id))).id, {}, token.auth), 'own');
		await waits(run((await action('', undefined, token.auth, calls(theirs.id))).id, {}, token.auth), [theirs.id]);
	});

	await t.test('an Action from before the rows, and copies', async () => {
		const token = await mint('Old', ['things', 'actions.run'], { visibility: 'private' }), old = await action('one', undefined, token.auth);
		await things.deleteOne({ _id: (await row(old.id))!._id });
		await save(old.id, returns('two'), token.auth);
		await ran(run(old.id, {}, token.auth), 'two');
		// A copy does not take it along. Only the owner's own session makes one.
		assert.equal((await request('/api/v1/things/bulk', 'POST', { op: 'copy', ids: [old.id], folderId: null }, token.auth)).status, 401);
		await done('/api/v1/things/bulk', 'POST', { op: 'copy', ids: [old.id], folderId: null }, owner.auth);
		const copy = await things.findOne({ ownerId: owner.id, thingtime: 'action', 'crystal.name': 'Copy of Go' });
		assert.deepEqual([(await row(old.id))!.crystal.limitedWriter.credential, (await row(copy!.shareId))!.crystal.limitedWriter], [token.id, null]);
	});

	await t.test('an app that connects again is another credential', async () => {
		const origin = 'https://example.com', { app } = await done('/api/v1/apps', 'POST', { name: 'Review app', origins: [origin] }, owner.auth);
		const connect = async (scopes: string[]): Promise<Auth> => ({ Authorization: `Bearer ${(await done('/api/v1/oauth/authorize', 'POST', { clientId: app.clientId, origin, scope: scopes.join(' '), scopes }, owner.auth)).token}`, Origin: origin });
		const scopes = ['profile', 'account.things.create', 'actions.run'], first = await connect([...scopes, 'account.things.update']);
		const go = await action('one', undefined, first);
		await save(go.id, returns('two'), first);
		await ran(run(go.id, {}, first), 'two');
		const again = await connect(scopes);
		await waits(run(go.id, {}, again), [go.id]);
		assert.deepEqual((await look([go.id]))[0].savedBy, { by: 'connection', name: 'Review app' });
	});

	await t.test('a copy of the own document is approved as its original is', async () => {
		const origin = { ...owner.auth, Origin: new URL(base!).origin };
		const copy = async (id: string) => (await done('/api/v1/things/bulk', 'POST', { op: 'copy', ids: [id], folderId: null }, origin)).results[0].newId as string;
		const fork = async (id: string, scope?: string) => (await done('/api/v1/things/fork', 'POST', { id, ...(scope ? { scope } : {}) }, origin)).ids as string[];
		const inside = async (folderId: string, kind: string) => (await things.findOne({ ownerId: owner.id, folderId, thingtime: kind }))!.shareId as string;
		const among = async (ids: string[], kind: string) => (await things.findOne({ shareId: { $in: ids }, thingtime: kind }))!.shareId as string;
		for (const changed of [true, false]) {
			const app = await make('folder', { name: 'App', builderApp: true }, editable), go = await action('one', editable), card = await component(button(go.id), editable), home = await page([card.id], editable);
			for (const { id } of [go, card, home]) await done('/api/v1/things', 'PATCH', { id, folderId: app.id }, owner.auth);
			if (changed) {
				await save(go.id, returns('two'), editor.auth);
				await save(home.id, { blocks: [...home.crystal.blocks, { id: 'z', type: 'text', text: 'New' }] }, editor.auth);
				await save(app.id, { description: 'New' }, editor.auth);
			}
			const copies: [string, string, string, string?][] = [['a copy', await copy(go.id), await copy(home.id)]];
			const folder = await copy(app.id);
			copies.push(['a copied folder', await inside(folder, 'action'), await inside(folder, 'webpage'), folder]);
			const forked = await fork(home.id);
			copies.push(['a fork', await among(forked, 'action'), await among(forked, 'webpage')]);
			const whole = await fork(home.id, 'app');
			copies.push(['a fork of the app', await among(whole, 'action'), await among(whole, 'webpage'), await among(whole, 'folder')]);
			for (const [label, ...ids] of copies) {
				const shown = await look(ids.filter((id): id is string => !!id));
				assert.deepEqual(shown.map(({ approved }) => approved), shown.map(() => !changed), `${label}, changed: ${changed}`);
				assert.equal(shown.length, ids.filter(Boolean).length, label);
				if (changed) await waits(run(ids[0]!), [ids[0]!]); else await ran(run(ids[0]!), 'one');
			}
		}
	});

	await t.test('a copy of an own page with parts of another person', async () => {
		const origin = { ...owner.auth, Origin: new URL(base!).origin };
		for (const state of ['never approved', 'changed since', 'approved']) for (const whole of [false, true]) {
			const label = `${state}${whole ? ', the whole app' : ''}`, go = await action('one', ['tt:all'], editor.auth), card = await component(button(go.id), ['tt:all'], editor.auth), home = await page([card.id]);
			if (state !== 'never approved') await approve([card.id, go.id]);
			if (state === 'changed since') { await save(go.id, returns('two'), editor.auth); await save(card.id, { render: button(go.id, 'New') }, editor.auth); }
			const { ids } = await done('/api/v1/things/fork', 'POST', { id: home.id, ...(whole ? { scope: 'app' } : {}) }, origin);
			const shown = Object.fromEntries((await look(ids)).map(({ kind, own, approved, id }) => [kind, { own, approved, id }])), ok = state === 'approved';
			assert.deepEqual([shown.webpage.approved, shown.component.approved, shown.action.approved, shown.component.own], [true, ok, ok, true], label);
			if (ok) await ran(press(shown.action.id, shown.webpage.id), 'one'); else await waits(press(shown.action.id, shown.webpage.id), [shown.component.id]);
		}
		// A copy of somebody else's page is the copier's own choice.
		const go = await action('one', ['tt:all'], editor.auth), card = await component(button(go.id), ['tt:all'], editor.auth), home = await page([card.id], ['tt:all'], editor.auth);
		const { ids } = await done('/api/v1/things/fork', 'POST', { id: home.id }, origin);
		assert.deepEqual((await look(ids)).map(({ approved }) => approved), ids.map(() => true));
	});

	await t.test('a run of a token asks about own documents', async () => {
		const runs = await mint('Runs', ['actions.run']), theirs = await component(text('theirs'), ['tt:all'], editor.auth), mine = await component(text('mine'), editable), go = await action();
		await save(mine.id, { render: text('new') }, editor.auth);
		const pressed = (auth: Auth) => run(go.id, { source: 'component', page: theirs.id, drawn: { root: theirs.id, documents: { [theirs.id]: null, [mine.id]: null } } }, auth);
		assert.equal((await pressed(runs.auth)).data.reason, 'review_needed');
		assert.deepEqual([(await questions(mine.id)).length, (await questions(theirs.id)).length, !!(await row(theirs.id))?.crystal.asked], [1, 0, false]);
		assert.equal((await pressed(owner.auth)).data.reason, 'review_needed');
		assert.equal((await questions(theirs.id)).length, 1);
	});

	await t.test('a new document that its owner makes from another one', async () => {
		const card = async (from: 'own' | 'theirs', waiting: boolean) => {
			const theirs = from === 'theirs', one = await component(button((await action()).id), theirs ? ['tt:all'] : editable, theirs ? editor.auth : undefined);
			if (theirs) await approve([one.id]);
			if (waiting) await save(one.id, { render: { ...one.crystal.render, children: ['New'] } }, editor.auth);
			return one;
		};
		const create = async (kind: string, crystal: Json, fields: Json = {}, method = 'POST', auth = owner.auth) => (await done('/api/v1/things', method, { thingtime: [kind], crystal, acl: ['tt:user'], ...fields }, auth)).thing as Json;
		const version = (forkOf: string) => ({ name: 'Version', version: 2, render: text('from'), forkOf });
		const approved = async (thing: Json) => (await look([thing.id]))[0].approved;
		for (const waiting of [true, false]) {
			const own = await card('own', waiting);
			assert.equal(await approved(await create('component', version(own.id))), !waiting, `a version, waiting: ${waiting}`);
			assert.equal(await approved(await create('component', version(own.id), { id: `c-${word()}` }, 'PUT')), !waiting, `with an own id, waiting: ${waiting}`);
			const drawing = { name: 'Shape', fields: [{ name: 'one', type: 'string' }], render: button((await action()).id) }, schema = await make('schema', drawing, editable);
			if (waiting) await save(schema.id, { ...drawing, render: text('New') }, editor.auth);
			assert.equal(await approved(await create('schema', { ...drawing, forkOf: schema.id })), !waiting, `a schema, waiting: ${waiting}`);
			for (const from of ['own', 'theirs'] as const) assert.equal(await approved(await create('component', { name: 'Part', render: text('part') }, { madeFrom: (await card(from, waiting)).id })), !waiting, `a part of ${from}, waiting: ${waiting}`);
		}
		// What Thingtime or another person made, and what is gone, is no source of one's own.
		const built = `component-test-${word()}`;
		await things.insertOne({ shareId: built, schemaVersion: 2, ownerId: 'system', thingtime: ['component'], crystal: { name: 'Built in', render: text('built in') }, acl: ['tt:all'], createdAt: new Date(), updatedAt: new Date() });
		try {
			for (const [label, id] of [['built in', built], ['gone', `gone-${word()}`], ['of another person', (await card('theirs', true)).id]]) assert.equal(await approved(await create('component', version(id))), true, label);
			assert.equal(await approved(await create('component', { name: 'Part', render: text('part') }, { madeFrom: built })), true);
		} finally { await things.deleteOne({ shareId: built }); }
		// A named source that cannot be read waits, and a document that names none does not.
		const hidden = await component(text('hidden'), ['tt:user'], editor.auth);
		for (const madeFrom of [`gone-${word()}`, hidden.id, '', 7]) assert.equal(await approved(await create('component', { name: 'Part', render: text('part') }, { madeFrom })), false, String(madeFrom));
		assert.equal(await approved(await create('component', { name: 'Part', render: text('part') })), true);
		// The name of the source is only for the request.
		const source = await card('own', true), answer = await done('/api/v1/things', 'POST', { thingtime: ['component'], crystal: { name: 'Part', render: text('part') }, acl: ['tt:user'], madeFrom: source.id }, owner.auth), { id } = answer.thing;
		const history = await done(`/api/v1/timeline?ownerId=${owner.id}&dataPlane=home&thingId=${id}`, 'GET', undefined, owner.auth), stored = await things.find({ $or: [{ shareId: id }, { targetId: id }] }).toArray();
		assert.ok(history.entries.length && stored.length > 1);
		for (const shown of [answer, await done(`/api/v1/things?id=${id}`, 'GET', undefined, owner.auth), history, stored]) assert.doesNotMatch(JSON.stringify(shown), new RegExp(`madeFrom|${source.id}`));
	});

	await t.test('what a sync brings from a linked deployment', async (t) => {
		const remote: Json[] = [], id = `remote-${word()}`;
		const server = createServer((incoming, response) => {
			const path = new URL(incoming.url!, 'http://localhost').pathname;
			response.setHeader('Content-Type', 'application/json');
			response.end(JSON.stringify(path === '/api/v1/auth/me' ? { ok: true, user: { id, username: 'remote' } } : path === '/api/v1/things' ? { ok: true, things: remote, nextCursor: null } : { ok: false }));
		});
		await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
		t.after(() => server.close());
		const person = await signUp(), { port } = server.address() as AddressInfo;
		const { link } = await done('/api/v1/deployment-links', 'POST', { baseUrl: `http://127.0.0.1:${port}`, token: 'made-up', syncMode: 'pull', pathRules: [{ path: 'profile', mode: 'off' }] }, person.auth);
		const pull = async (...brought: Json[]) => {
			remote.splice(0, remote.length, ...brought.map((thing) => ({ targetId: null, extended: null, tags: [], acl: ['tt:user'], updatedAt: new Date().toISOString(), ...thing })));
			const { report } = await done('/api/v1/deployment-links/sync', 'POST', { id: link.id }, person.auth);
			assert.deepEqual(report.errors, []);
		};
		const shown = async (thing: string) => { const [{ approved, savedBy }] = await look([thing], person); return [approved, savedBy.by]; };
		const content = async (thing: string) => (await done(`/api/v1/things?id=${thing}`, 'GET', undefined, person.auth)).thing.crystal;
		// New here.
		const fresh = { id: `m-${word()}`, thingtime: ['component'], crystal: { name: 'New', render: text('new') } };
		await pull(fresh);
		assert.deepEqual(await shown(fresh.id), [false, 'unknown']);
		await approve([fresh.id], person);
		// Changed there.
		const mine = await component(text('mine'), ['tt:user'], person.auth), before = await content(mine.id);
		assert.deepEqual(await shown(mine.id), [true, 'you']);
		await pull(fresh, { id: mine.id, thingtime: ['component'], crystal: { ...before, render: text('theirs') } });
		assert.deepEqual((await content(mine.id)).render, text('theirs'));
		assert.deepEqual([await shown(mine.id), await shown(fresh.id)], [[false, 'unknown'], [true, 'unknown']]);
		// The content that the person approved here comes back.
		await pull(fresh, { id: mine.id, thingtime: ['component'], crystal: before });
		assert.deepEqual((await content(mine.id)).render, text('mine'));
		assert.deepEqual(await shown(mine.id), [true, 'unknown']);
	});
});
