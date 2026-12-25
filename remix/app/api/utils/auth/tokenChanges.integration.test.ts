import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { makePng } from '../../../../scripts/seed-fixture.mjs';
import { waitToRetry } from '../../../tests/waitToRetry';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../../../utils/ownerEdit';

// Writes by id with an access token. A Thing outside the token's read limit is
// not found. Without things.read a write works and answers with the id, kind,
// revision and dates; who can see a Thing stays with its owner. Needs a disposable stack: TT_SHARED_TEST_URL.
// The upload row also needs TT_SHARED_ADMIN_COOKIE, an administrator of that stack, and its database, TT_SHARED_TEST_MONGO.
const base = process.env.TT_SHARED_TEST_URL, mongo = process.env.TT_SHARED_TEST_MONGO, admin = process.env.TT_SHARED_ADMIN_COOKIE;
type Json = Record<string, any>;
type Auth = Record<string, string>;

const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json; text: string }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, data: text.startsWith('{') ? JSON.parse(text) : {}, text };
		await waitToRetry(response);
	}
};
const signUp = async (): Promise<Auth> => {
	const username = `changes${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	if (response.status === 429) return await waitToRetry(response), signUp();
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') };
};
const post = (path: string, body: Json, auth: Auth) => request(`/api/v1/${path}`, 'POST', body, auth);
const save = async (auth: Auth, kind: string, crystal: Json, acl: string[], more: Json = {}): Promise<Json> => {
	const { data, text } = await post('things', { thingtime: [kind], crystal, acl, ...more }, auth);
	const saved = data.thing ?? data.post;
	assert.ok(saved, `${kind}: ${text}`);
	return saved;
};

const PRIVATE = ['tt:user'], PUBLIC = ['tt:all'], LINK = ['tt:hidden'];
const WRITES = ['create', 'update', 'delete', 'comment', 'react', 'save', 'vote', 'updown', 'share'];
// What a write by id answers for each kind of token.
type Rule = 'not found' | 'no content' | 'refused';
// `target`: the audience of the Thing. `own`: one for the token's own Things.
type Kind = { name: string; rule: Rule; limits?: Json; scopes?: string[]; app?: string[]; target: string[]; own: string[] };
const KINDS: Kind[] = [
	{ name: 'granted reads', rule: 'not found', limits: { sandboxReads: true }, target: PRIVATE, own: PRIVATE },
	{ name: 'both flags', rule: 'not found', limits: { sandboxReads: true, onlyCreatedThings: true }, target: PRIVATE, own: PRIVATE },
	{ name: 'public only', rule: 'not found', limits: { visibility: 'public' }, target: PRIVATE, own: PUBLIC },
	{ name: 'private only', rule: 'not found', limits: { visibility: 'private' }, target: PUBLIC, own: PRIVATE },
	{ name: 'hidden only', rule: 'not found', limits: { visibility: 'hidden' }, target: PRIVATE, own: LINK },
	{ name: 'no read permission', rule: 'no content', scopes: [...WRITES.map((id) => `things.${id}`)], target: PRIVATE, own: PRIVATE },
	{ name: 'an app without read', rule: 'no content', app: ['profile', ...WRITES.map((id) => `account.things.${id}`)], target: PRIVATE, own: PRIVATE },
	{ name: 'only what it created', rule: 'refused', limits: { onlyCreatedThings: true }, target: PRIVATE, own: PRIVATE },
	{ name: 'create only', rule: 'refused', scopes: ['things.create'], target: PRIVATE, own: PRIVATE },
	{ name: 'an app with its own data', rule: 'refused', app: ['profile', 'app-data'], target: PRIVATE, own: PRIVATE }
];
type Target = { id: string; field?: string };
const bridge = (op: string, body: Json, auth: Auth) => request(`/api/v1/get?${new URLSearchParams({ token: auth.Authorization.slice(7), op, body: JSON.stringify(body) })}`);
type Write = { name: string; on: 'data' | 'post' | 'folder' | 'component'; session?: true; invalid?: true; files?: true; makes?: true; audience?: true; send: (target: Target, auth: Auth, token: { id: string }) => ReturnType<typeof request> };
const OPERATIONS: Write[] = [
	{ name: 'PATCH things', on: 'data', send: ({ id }, auth) => request('/api/v1/things', 'PATCH', { id, crystal: { note: 'changed' } }, auth) },
	{ name: 'POST things/update', on: 'data', send: ({ id }, auth) => post('things/update', { id, crystal: { note: 'changed' } }, auth) },
	{ name: 'PUT things', on: 'data', send: ({ id }, auth) => request('/api/v1/things', 'PUT', { id, thingtime: ['data'], crystal: { note: 'changed' } }, auth) },
	{ name: 'PATCH things, folderId', on: 'data', send: ({ id }, auth) => request('/api/v1/things', 'PATCH', { id, folderId: null }, auth) },
	{ name: 'PATCH things, acl', on: 'data', audience: true, send: ({ id }, auth) => request('/api/v1/things', 'PATCH', { id, acl: LINK }, auth) },
	{ name: 'PATCH things, tokenAcl', on: 'data', audience: true, send: ({ id }, auth, token) => request('/api/v1/things', 'PATCH', { id, tokenAcl: [`tt:token/${token.id}`] }, auth) },
	{ name: 'POST things/acl, audience', on: 'data', audience: true, send: ({ id }, auth) => post('things/acl', { id, operation: 'add', entries: LINK }, auth) },
	{ name: 'POST things/acl, token', on: 'data', audience: true, send: ({ id }, auth, token) => post('things/acl', { id, operation: 'add', family: 'token', entries: [`tt:token/${token.id}`] }, auth) },
	{ name: 'PATCH things, visibility', on: 'data', audience: true, send: ({ id }, auth) => request('/api/v1/things', 'PATCH', { id, visibility: 'public' }, auth) },
	{ name: 'POST things/update, acl', on: 'data', audience: true, send: ({ id }, auth) => post('things/update', { id, acl: PUBLIC }, auth) },
	{ name: 'PUT things, acl', on: 'data', audience: true, send: ({ id }, auth) => request('/api/v1/things', 'PUT', { id, thingtime: ['data'], crystal: { note: 'changed' }, acl: PUBLIC }, auth) },
	{ name: 'GET get, update, acl', on: 'data', audience: true, send: ({ id }, auth) => bridge('update', { id, acl: PUBLIC }, auth) },
	{ name: 'DELETE things', on: 'data', send: ({ id }, auth) => request(`/api/v1/things?id=${id}`, 'DELETE', undefined, auth) },
	{ name: 'POST things/delete', on: 'data', send: ({ id }, auth) => post('things/delete', { id }, auth) },
	{ name: 'POST things, folderId', on: 'folder', files: true, send: ({ id }, auth) => post('things', { thingtime: ['data'], crystal: { title: 'New' }, folderId: id }, auth) },
	{ name: 'POST things, share', on: 'post', makes: true, send: ({ id }, auth) => post('things', { thingtime: ['post', 'share'], targetId: id, crystal: { type: 'text', text: 'New' } }, auth) },
	{ name: 'POST things, a post that shows it', on: 'data', makes: true, send: ({ id }, auth) => post('things', { thingtime: ['post'], crystal: { type: 'thingtime', text: 'New', thing: { kind: 'thing-collection', items: [{ id, mode: 'data' }] } } }, auth) },
	{ name: 'POST things/comment', on: 'post', send: ({ id }, auth) => post('things/comment', { id, text: 'Hello' }, auth) },
	{ name: 'POST things, comment', on: 'post', send: ({ id }, auth) => post('things', { thingtime: ['comment'], targetId: id, crystal: { text: 'Hello' } }, auth) },
	{ name: 'POST things/react', on: 'post', send: ({ id }, auth) => post('things/react', { id, emoji: '🌸' }, auth) },
	{ name: 'POST things, reaction', on: 'post', send: ({ id }, auth) => post('things', { thingtime: ['reaction'], targetId: id, crystal: { emoji: '🌸' } }, auth) },
	{ name: 'POST things/save', on: 'post', send: ({ id }, auth) => post('things/save', { id }, auth) },
	{ name: 'POST things/vote', on: 'post', send: ({ id }, auth) => post('things/vote', { id, optionIndex: 0 }, auth) },
	{ name: 'POST things/updown', on: 'post', send: ({ id }, auth) => post('things/updown', { id, direction: 'up' }, auth) },
	{ name: 'POST things/share', on: 'post', send: ({ id }, auth) => post('things/share', { id }, auth) },
	{ name: 'GET get, update', on: 'data', send: ({ id }, auth) => bridge('update', { id, crystal: { note: 'changed' } }, auth) },
	{ name: 'GET get, upsert', on: 'data', send: ({ id }, auth) => bridge('upsert', { id, thingtime: ['data'], crystal: { note: 'changed' } }, auth) },
	{ name: 'GET get, delete', on: 'data', send: ({ id }, auth) => bridge('delete', { id }, auth) },
	{ name: 'GET get, share', on: 'post', send: ({ id }, auth) => bridge('share', { id }, auth) },
	{ name: 'PATCH things, invalid', on: 'component', invalid: true, send: ({ id }, auth) => request('/api/v1/things', 'PATCH', { id, crystal: { args: [], render: 5 } }, auth) },
	{ name: 'POST things/fork', on: 'data', session: true, send: ({ id }, auth) => post('things/fork', { id }, auth) },
	{ name: 'POST things/bulk, move', on: 'data', session: true, send: ({ id }, auth) => post('things/bulk', { op: 'move', ids: [id], folderId: null }, auth) },
	{ name: 'POST things/bulk, share', on: 'data', session: true, send: ({ id }, auth) => post('things/bulk', { op: 'share', ids: [id], acl: PUBLIC }, auth) },
	{ name: 'POST things/bulk, delete', on: 'data', session: true, send: ({ id }, auth) => post('things/bulk', { op: 'delete', ids: [id] }, auth) },
	{ name: 'POST things/storage-policy', on: 'data', session: true, send: ({ id }, auth) => post('things/storage-policy', { id }, auth) },
	{ name: 'POST things/metadata', on: 'data', session: true, send: ({ id }, auth) => request(`/api/v1/things/metadata?id=${id}`, 'POST', undefined, auth) },
	{ name: 'PATCH things, attachmentIds', on: 'post', session: true, send: ({ id }, auth) => request('/api/v1/things', 'PATCH', { id, attachmentIds: [] }, auth) },
	{ name: 'POST attachments/delete', on: 'post', session: true, send: ({ id }, auth) => post('attachments/delete', { id }, auth) },
	{ name: 'POST attachments/annotate', on: 'post', session: true, send: ({ id }, auth) => post('attachments/annotate', { id, description: 'New' }, auth) },
	{ name: 'POST attachments/link', on: 'post', session: true, send: ({ id }, auth) => post('attachments/link', { targetId: id, url: 'https://example.com/a.png' }, auth) },
	{ name: 'POST timeline', on: 'data', session: true, send: ({ id }, auth) => post('timeline', { action: 'restore', thingId: id }, auth) }
];

test('changes by id with a limited token', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const owner = await signUp(), origin = 'https://changes.example';
	const { data: { app } } = await post('apps', { name: 'Changes', origins: [origin] }, owner);
	assert.ok(app?.clientId);
	const credential = async ({ limits, scopes, app: granted }: Pick<Kind, 'limits' | 'scopes' | 'app'>): Promise<{ auth: Auth; id: string }> => {
		if (granted) {
			const { data } = await post('oauth/authorize', { clientId: app.clientId, origin, scope: granted.join(' '), scopes: granted }, owner);
			assert.ok(data.token, JSON.stringify(data));
			return { auth: { Authorization: `Bearer ${data.token}` }, id: 'app' };
		}
		const { data } = await post('tokens', { name: 'Changes', scopes: scopes ?? ['things'], expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, allowGet: true, ...limits }, owner);
		assert.ok(data.token, JSON.stringify(data));
		return { auth: { Authorization: `Bearer ${data.token}` }, id: data.tokenInfo.id };
	};
	const target = async (on: Write['on'], acl: string[]) => {
		const word = `word${randomUUID().replace(/-/g, '')}`;
		if (on === 'folder') return { id: (await save(owner, 'folder', { name: word }, acl)).id as string, word };
		if (on === 'post') return { id: (await save(owner, 'post', { text: word, type: 'thingtime', thing: { question: 'Which?', options: ['One', 'Two'] } }, acl)).id as string, word };
		if (on === 'component') return { id: (await save(owner, 'component', { name: word, componentKey: word.toLowerCase(), version: 1, args: [{ name: word, type: 'string' }], savedArgs: { [word]: word }, render: { tag: 'p', children: ['Go'] } }, acl)).id as string, field: word, word };
		const folder = (await save(owner, 'folder', { name: 'Folder' }, acl)).id as string;
		return { id: (await save(owner, 'data', { title: word }, acl, { folderId: folder })).id as string, word };
	};
	const stored = async (id: string) => (await request(`/api/v1/things?id=${id}`, 'GET', undefined, owner)).text;

	const SHOWN = ['id', 'thingtime', 'timelineHeadId', 'createdAt', 'updatedAt'];
	for (const { name, rule, target: audience, ...kind } of KINDS) {
		const { auth, id: tokenId } = await credential(kind);
		await t.test(name, async (t) => {
			for (const operation of OPERATIONS) await t.test(operation.name, async (t) => {
				const thing = await target(operation.on, audience), before = await stored(thing.id);
				const answer = await operation.send(thing, auth, { id: tokenId }), after = await stored(thing.id);
				const carries = answer.text.includes(thing.word), changed = before !== after;
				t.diagnostic(`answer | ${operation.name} | ${name} | ${answer.status} | ${carries} | ${changed} | ${answer.data.error ?? ''}`);
				// This token reads every Thing, so a post that it makes shows one.
				if (operation.makes && name === 'only what it created') return;
				assert.equal(carries, false, 'the answer holds no content');
				if (operation.makes) return;
				if (operation.files) return assert.equal(answer.status, rule === 'not found' ? 404 : 200, answer.text.slice(0, 200));
				if (operation.session) return assert.ok([401, 403].includes(answer.status), `${answer.status}`);
				if (rule === 'no content') {
					if (operation.invalid) return assert.equal(answer.status, 400, answer.text.slice(0, 200));
					if (operation.audience) {
						assert.equal(changed, false, 'the Thing is as before');
						return assert.ok([401, 403].includes(answer.status), `${answer.status}`);
					}
					// A connected app has no GET bridge.
					if (kind.app && operation.name.startsWith('GET get')) return assert.equal(answer.status, 401);
					assert.equal(answer.status, 200, answer.text.slice(0, 200));
					// A Thing that the write made holds what was sent.
					for (const shown of [answer.data.thing, answer.data.post].filter((item) => item?.id === thing.id)) assert.deepEqual(Object.keys(shown).filter((key) => !SHOWN.includes(key)), []);
					return;
				}
				assert.equal(changed, false, 'the Thing is as before');
				if (rule === 'not found') assert.equal(answer.status, 404, answer.text.slice(0, 200));
				else assert.ok([401, 403, 404].includes(answer.status), `${answer.status}`);
			});
		});
	}

	// What others read after a change by a token without things.read.
	const guest = await signUp(), guestName: string = (await request('/api/v1/auth/me', 'GET', undefined, guest)).data.user.username;
	const patch = (id: string, more: Json, auth: Auth) => request('/api/v1/things', 'PATCH', { id, ...more }, auth);
	const page = (...blocks: Json[]) => ({ name: 'Page', blocks });
	const part = (component: string) => ({ id: `p${randomUUID().slice(0, 8)}`, type: 'component', component });
	const collection = (id: string) => ({ kind: 'thing-collection', items: [{ id, mode: 'data' }] });
	type Seen = { on: Write['on']; name: string; make: (thing: Target, auth: Auth) => Promise<string[]> };
	const read = (id: string) => `things?id=${id}`;
	const ofThing = (data: Json) => data.thing ?? data.post ?? {};
	const CHANGES: Seen[] = [
		{ name: 'acl', on: 'data', make: async ({ id }, auth) => { await patch(id, { acl: PUBLIC }, auth); return [read(id)]; } },
		{ name: 'visibility', on: 'data', make: async ({ id }, auth) => { await patch(id, { visibility: 'public' }, auth); return [read(id)]; } },
		{ name: 'a link', on: 'data', make: async ({ id }, auth) => { const { data } = await patch(id, { acl: LINK }, auth); return [`${read(id)}&key=${ofThing(data).linkKey}`]; } },
		{ name: 'one person', on: 'data', make: async ({ id }, auth) => { await patch(id, { acl: [`tt:user/${guestName}`] }, auth); return [read(id)]; } },
		{ name: 'things/acl', on: 'data', make: async ({ id }, auth) => { await post('things/acl', { id, operation: 'add', entries: PUBLIC }, auth); return [read(id)]; } },
		{ name: 'a public folder', on: 'data', make: async ({ id }, auth) => {
			const folder = (await save(owner, 'folder', { name: 'Public' }, PUBLIC)).id as string;
			await patch(id, { folderId: folder }, auth);
			return [read(id), `things?folder=${folder}`, `things/share-items?id=${folder}`, read(folder)];
		} },
		{ name: 'another target', on: 'data', make: async ({ id }, auth) => {
			const target = (await save(owner, 'post', { text: 'Public', type: 'text' }, PUBLIC)).id as string;
			await patch(id, { targetId: target, parentId: target }, auth);
			return [read(id), read(target), `things?target=${target}`];
		} },
		{ name: 'an earlier public post', on: 'data', make: async ({ id }, auth) => {
			const shown = (await save(owner, 'post', { text: 'Public', type: 'thingtime', thing: { title: 'Public' } }, PUBLIC)).id as string;
			await patch(shown, { crystal: { thing: collection(id) } }, auth);
			return [read(shown), read(id), `${read(id)}&sharedRoot=${shown}`];
		} },
		{ name: 'a new post', on: 'data', make: async ({ id }, auth) => {
			const shown = ofThing((await post('things', { thingtime: ['post'], crystal: { text: 'New', type: 'thingtime', thing: collection(id) }, acl: PUBLIC }, auth)).data).id;
			return [read(shown), read(id), `${read(id)}&sharedRoot=${shown}`];
		} },
		{ name: 'things/share', on: 'post', make: async ({ id }, auth) => { const shown = ofThing((await post('things/share', { id }, auth)).data).id; return [read(shown), read(id)]; } },
		{ name: 'a new page', on: 'component', make: async ({ id }, auth) => {
			const shown = ofThing((await post('things', { thingtime: ['webpage'], crystal: page(part(id)), acl: PUBLIC }, auth)).data).id;
			return [read(shown), `webpages/resolve?id=${shown}`, `${read(id)}&sharedRoot=${shown}`];
		} },
		{ name: 'a new page, by key', on: 'component', make: async ({ id, field }, auth) => {
			const shown = ofThing((await post('things', { thingtime: ['webpage'], crystal: page(part(field!.toLowerCase())), acl: PUBLIC }, auth)).data).id;
			return [`webpages/resolve?id=${shown}`, `${read(id)}&sharedRoot=${shown}`];
		} },
		{ name: 'an earlier public page', on: 'component', make: async ({ id }, auth) => {
			const shown = (await save(owner, 'webpage', page({ id: 'h', type: 'element', tag: 'p', text: 'Public' }), PUBLIC)).id as string;
			await patch(shown, { crystal: page(part(id)) }, auth);
			return [`webpages/resolve?id=${shown}`, `${read(id)}&sharedRoot=${shown}`];
		} },
		{ name: 'an Action of a new page', on: 'data', make: async ({ id }, auth) => {
			const action = ofThing((await post('things', { thingtime: ['action'], crystal: { name: 'Read', actionKey: `read-${randomUUID().slice(0, 8)}`, version: 1, capabilities: [{ capability: 'things.read' }], steps: [{ op: 'things.get', id }, { op: 'return', value: '$step.1' }] }, acl: PUBLIC }, auth)).data).id;
			const shown = ofThing((await post('things', { thingtime: ['webpage'], crystal: page({ id: 'b', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': action } }), acl: PUBLIC }, auth)).data).id;
			return [`run ${action} ${shown}`];
		} }
	];
	// A Thing keeps its own audience in a folder and in a share, and its target is fixed when it is made.
	const OWN_AUDIENCE = ['a public folder', 'another target', 'things/share'];
	const shownBy = async (change: Seen, auth: Auth) => {
		const thing = await target(change.on, PRIVATE), shown: string[] = [];
		for (const path of await change.make(thing, auth)) for (const [who, reader] of [['anyone', {}], ['a person', guest]] as [string, Auth][]) {
			const [, action, root] = path.split(' ');
			const { text } = action ? await post('actions/run', { action, inputs: {}, sharedRoot: root }, reader) : await request(`/api/v1/${path}`, 'GET', undefined, reader);
			if (text.includes(thing.word)) shown.push(`${who} ${path.replace(/[0-9a-f-]{36}/g, 'id').replace(/key=.*/, 'key')}`);
		}
		return shown;
	};
	// A private Thing is what 'private only' may read, so it is not one of these.
	for (const kind of KINDS.filter(({ name, rule }) => rule !== 'refused' && name !== 'private only')) await t.test(`${kind.name}: what others read`, async (t) => {
		const { auth } = await credential(kind);
		for (const change of CHANGES) await t.test(change.name, async (t) => {
			const shown = await shownBy(change, auth);
			t.diagnostic(`shown | ${kind.name} | ${change.name} | ${shown.join('; ') || 'none'}`);
			assert.deepEqual(shown, []);
		});
	});
	await t.test('the owner: what others read', async (t) => {
		for (const change of CHANGES) await t.test(change.name, async (t) => {
			const shown = await shownBy(change, owner);
			t.diagnostic(`shown | the owner | ${change.name} | ${shown.join('; ') || 'none'}`);
			assert.equal(shown.length > 0, !OWN_AUDIENCE.includes(change.name));
		});
	});

	// Action steps on a Thing that exists already. An Action that declares
	// things.read comes from someone who may read, so it returns what it read.
	const other = await signUp(), named = `changes-${randomUUID().slice(0, 8)}`;
	const schema = await save(owner, 'schema', { name: named, fields: [{ name: 'title', type: 'string' }] }, PUBLIC);
	const program = (step: Json, ...names: string[]) => ({ name: 'Step', actionKey: `step-${randomUUID().slice(0, 8)}`, version: 1, inputs: ['id', 'title'].map((name) => ({ name, type: 'string' })), capabilities: names.map((capability) => ({ capability })), steps: [step, { op: 'return', value: '$step.1' }] });
	const update = (...more: string[]) => program({ op: 'things.update', id: '$input.id', values: { note: 'changed' } }, 'things.update', ...more);
	const run = async (auth: Auth, action: string, inputs: Json) => {
		const answer = await post('actions/run', { action, inputs }, auth);
		return { ...answer, result: (answer.data.result ?? {}) as Json };
	};
	for (const [name, kind] of [['a token', { scopes: [...WRITES.map((id) => `things.${id}`), 'actions.run'] }], ['an app', { app: ['profile', 'actions.run', ...WRITES.map((id) => `account.things.${id}`)] }]] as [string, Pick<Kind, 'scopes' | 'app'>][]) {
		const { auth } = await credential(kind), full = (await credential({ scopes: ['things', 'actions.run'] })).auth;
		for (const [whose, author] of [['its own', auth], ['the owner’s', owner], ['anyone else’s', other]] as [string, Auth][]) await t.test(`${name} without read: update step, ${whose} Action`, async () => {
			const action = await save(author, 'action', update(), author === other ? PUBLIC : PRIVATE), thing = await target('data', PRIVATE);
			const { data, text, result } = await run(auth, action.id, { id: thing.id });
			assert.equal(data.status, 'ok', text);
			assert.equal(text.includes(thing.word), false, 'the answer holds no content');
			assert.deepEqual([result.id, Object.keys(result).filter((key) => !SHOWN.includes(key))], [thing.id, []]);
			assert.equal((await stored(thing.id)).includes('changed'), true);
			// What a token without things.read wrote waits for its owner, except for that token.
			if (author === auth) {
				const waits = await run(full, action.id, { id: thing.id });
				assert.deepEqual([waits.status, waits.data.reason], [409, 'review_needed'], waits.text);
				const [{ id, hash }] = (await request(`/api/v1/things/review?ids=${action.id}`, 'GET', undefined, owner)).data.documents;
				const approved = await request('/api/v1/things/review', 'POST', { documents: [{ id, hash }] }, { ...owner, Origin: new URL(base!).origin, [OWNER_EDIT_HEADER]: await usedPartsHash([{ id, hash }]) });
				assert.equal(approved.data.ok, true, approved.text);
			}
			assert.equal((await run(full, action.id, { id: thing.id })).text.includes(thing.word), true, 'with things.read');
		});
		await t.test(`${name} without read: update step, a Thing it created`, async () => {
			const action = await save(auth, 'action', update(), PRIVATE), mine = await save(auth, 'data', { title: 'mine' }, PRIVATE);
			assert.equal((await run(auth, action.id, { id: mine.id })).result.crystal?.title, 'mine');
		});
		await t.test(`${name} without read: update step, the owner’s Action that reads`, async () => {
			const action = await save(owner, 'action', update('things.read'), PRIVATE), thing = await target('data', PRIVATE);
			assert.equal((await run(auth, action.id, { id: thing.id })).text.includes(thing.word), true);
		});
		await t.test(`${name} without read: create step`, async () => {
			const action = await save(auth, 'action', program({ op: 'things.create', schema: schema.id, values: { title: '$input.title' } }, 'things.create'), PRIVATE);
			const [first, second] = [await run(auth, action.id, { title: 'one' }), await run(auth, action.id, { title: 'one' })];
			assert.deepEqual([first.result.crystal?.title, second.result.crystal?.title], ['one', 'one']);
			assert.notEqual(first.result.id, second.result.id, 'each run makes a new Thing');
		});
		await t.test(`${name} without read: ensure step`, async () => {
			const crystal = () => program({ op: 'things.ensure', schema: schema.id, key: 'row', values: { title: '$input.title' } }, 'things.create', 'things.read'), word = `word${randomUUID().slice(0, 8)}`;
			assert.equal((await post('things', { thingtime: ['action'], crystal: crystal(), acl: PRIVATE }, auth)).status, 403);
			const foreign = await save(other, 'action', crystal(), PUBLIC), mine = await save(owner, 'action', crystal(), PRIVATE);
			for (const action of [foreign, mine]) assert.equal((await run(owner, action.id, { title: word })).result.crystal?.title, word);
			const refused = await run(auth, foreign.id, { title: 'new' });
			assert.deepEqual([refused.status, refused.text.includes(word)], [403, false]);
			assert.equal((await run(auth, mine.id, { title: 'new' })).result.crystal?.title, word, 'the owner’s Action reads');
		});
	}

	// Uses that keep working.
	for (const kind of KINDS.filter(({ name }) => !['create only', 'an app with its own data'].includes(name))) await t.test(`${kind.name}: a Thing it created`, async (t) => {
		const { auth } = await credential(kind), mine = await save(auth, 'data', { title: 'mine' }, kind.own);
		const patched = await request('/api/v1/things', 'PATCH', { id: mine.id, crystal: { title: 'changed' } }, auth), removed = await request(`/api/v1/things?id=${mine.id}`, 'DELETE', undefined, auth);
		t.diagnostic(`own | ${kind.name} | ${patched.status} | ${removed.status}`);
		assert.deepEqual([patched.status, removed.status], [200, 200]);
	});
	await t.test('granted reads: a Thing that the owner granted', async () => {
		const { auth, id } = await credential(KINDS[0]), thing = await save(owner, 'data', { title: 'granted' }, PRIVATE, { tokenAcl: [`tt:token/${id}`] });
		assert.equal((await request('/api/v1/things', 'PATCH', { id: thing.id, crystal: { title: 'changed' } }, auth)).status, 200);
	});
	for (const { name, ...kind } of KINDS.filter(({ rule }) => rule === 'no content')) await t.test(`${name}: who sees a Thing it created`, async () => {
		const { auth } = await credential(kind), mine = await save(auth, 'data', { title: 'mine' }, PRIVATE);
		assert.equal((await patch(mine.id, { acl: PUBLIC }, auth)).status, 200);
		assert.equal((await request(`/api/v1/things?id=${mine.id}`)).text.includes('mine'), true);
	});
	await t.test('an upload that the token cannot read stays unbound', { skip: !(mongo && admin) && 'Set TT_SHARED_ADMIN_COOKIE and TT_SHARED_TEST_MONGO' }, async (t) => {
		assert.match(new URL(mongo!).hostname, /^(127\.0\.0\.1|localhost)$/);
		const client = await MongoClient.connect(mongo!);
		t.after(() => client.close());
		const { data: { user } } = await request('/api/v1/auth/me', 'GET', undefined, owner);
		assert.equal((await post('admin/users/public-uploads', { userId: user.id, scope: 'all', enabled: true }, { Cookie: admin! })).status, 200);
		const bytes = makePng(4, 4, 7) as Buffer, checksumSha256 = createHash('sha256').update(bytes).digest('base64');
		const upload = async (): Promise<string> => {
			const uploadId = (await post('attachments/uploads', { requestId: randomUUID(), filename: 'a.png', contentType: 'image/png', sizeBytes: bytes.byteLength, purpose: 'post' }, owner)).data.upload.id;
			const [part] = (await post('attachments/uploads/parts', { uploadId, parts: [{ partNumber: 1, checksumSha256 }] }, owner)).data.parts;
			assert.equal((await fetch(new URL(part.url, base), { method: 'PUT', headers: { ...part.headers, ...owner }, body: new Uint8Array(bytes) })).ok, true);
			return (await post('attachments/uploads/complete', { uploadId }, owner)).data.attachment.id;
		};
		const block = { id: 'h', type: 'element', tag: 'p', text: 'x' };
		// A PUT also needs the create permission.
		for (const [name, kindOf] of [['a token', (ids) => ({ scopes: ids })], ['an app', (ids) => ({ app: ['profile', ...ids.map((id) => `account.${id}`)] })]] as [string, (ids: string[]) => Pick<Kind, 'scopes' | 'app'>][]) {
			for (const [method, path] of [['PATCH', 'things'], ['PUT', 'things'], ['POST', 'things/update']]) await t.test(`${name}, ${method} ${path}`, async () => {
				const { auth } = await credential(kindOf(method === 'PUT' ? ['things.create', 'things.update'] : ['things.update']));
				const id = await upload(), shown = await save(owner, 'webpage', page(block), PUBLIC);
				const { status, text } = await request(`/api/v1/${path}`, method, { id: shown.id, ...(method === 'PUT' ? { thingtime: ['webpage'] } : {}), crystal: page({ ...block, src: `/api/v1/attachments/content?id=${id}` }) }, auth);
				assert.equal(status, 200, text);
				const saved = await client.db().collection('things_v2').findOne({ shareId: id });
				assert.deepEqual([saved?.acl, saved?.targetId], [PRIVATE, undefined]);
			});
		}
	});
	await t.test('the owner and a token without a limit', async () => {
		for (const auth of [owner, (await credential({})).auth]) {
			const thing = await target('data', PRIVATE);
			const { status, text } = await request('/api/v1/things', 'PATCH', { id: thing.id, crystal: { note: 'changed' } }, auth);
			assert.equal(status, 200);
			assert.equal(text.includes(thing.word), true);
		}
	});
});
