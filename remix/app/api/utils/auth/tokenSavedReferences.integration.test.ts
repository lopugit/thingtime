import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { makePng } from '../../../../scripts/seed-fixture.mjs';
import { AGENT_TOKEN_PRESETS } from '../agents/tokenRequestCore';

// What an access token with a read limit may name in a document it saves: the
// Things it can read itself. Needs a disposable stack: TT_SHARED_TEST_URL. The
// file rows also need TT_SHARED_ADMIN_COOKIE, an administrator of that stack, and the
// import row its database, TT_SHARED_TEST_MONGO: no route imports with a token.
const base = process.env.TT_SHARED_TEST_URL, mongo = process.env.TT_SHARED_TEST_MONGO, admin = process.env.TT_SHARED_ADMIN_COOKIE;
type Json = Record<string, any>;
type Auth = Record<string, string>;

const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, data: text.startsWith('{') ? JSON.parse(text) : { bytes: text.length } };
		await new Promise((resolve) => setTimeout(resolve, 1000 * (Number(response.headers.get('retry-after')) || 5)));
	}
};
const signUp = async (): Promise<Auth> => {
	const username = `saved${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') };
};
const create = (auth: Auth, kind: string, crystal: Json, acl: string[], more: Json = {}) => request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl, ...more }, auth);
const save = async (...args: Parameters<typeof create>): Promise<Json> => {
	const { data } = await create(...args);
	assert.ok(data.thing, `${args[1]}: ${JSON.stringify(data)}`);
	return data.thing;
};
const patch = (auth: Auth, id: string, body: Json) => request('/api/v1/things', 'PATCH', { id, ...body }, auth);
const mint = async (auth: Auth, limits: Json, scopes = ['things', 'actions.run']) => {
	const { data } = await request('/api/v1/tokens', 'POST', { name: 'Saved references', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { auth: { Authorization: `Bearer ${data.token}` } as Auth, id: data.tokenInfo.id as string, raw: data.token as string };
};

const PRIVATE = ['tt:user'], PUBLIC = ['tt:all'], LINK = ['tt:hidden'];
const LIMITS = [
	{ name: 'public only', limits: { visibility: 'public' }, shared: PUBLIC, grants: false },
	{ name: 'hidden only', limits: { visibility: 'hidden' }, shared: LINK, grants: false },
	{ name: 'granted reads', limits: { sandboxReads: true }, shared: PUBLIC, grants: true },
	{ name: 'private only, granted reads', limits: { visibility: 'private', sandboxReads: true }, shared: LINK, grants: true },
	{ name: 'public only, both flags', limits: { visibility: 'public', sandboxReads: true, onlyCreatedThings: true }, shared: PUBLIC, grants: false }
];

test('a limited token names what it can read', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const owner = await signUp(), ownerId: string = (await request('/api/v1/auth/me', 'GET', undefined, owner)).data.user.id, key = `saved-${randomUUID().slice(0, 8)}`;
	if (admin) {
		const { status, data: allowed } = await request('/api/v1/admin/users/public-uploads', 'POST', { userId: ownerId, scope: 'all', enabled: true }, { Cookie: admin });
		assert.equal(status, 200, JSON.stringify(allowed));
	}
	let made = 0;
	const next = () => `${key}-${++made}`;
	const fields = [{ name: 'title', type: 'string' }];
	const schema = await save(owner, 'schema', { name: key, fields }, PUBLIC);
	const reading = (id: string, actionKey = next()) => ({ name: 'Read', actionKey, version: 1, capabilities: [{ capability: 'things.read', schemas: [schema.id, key] }], steps: [{ op: 'things.get', id }, { op: 'return', value: '$step.1.crystal.title' }] });
	const calling = (action: string) => ({ name: 'Call', actionKey: next(), version: 1, capabilities: [{ capability: 'actions.invoke', actions: [action] }], steps: [{ op: 'actions.invoke', action }, { op: 'return', value: '$step.1' }] });
	const answering = (value: string, actionKey = next(), version = 1) => ({ name: 'Answer', actionKey, version, capabilities: [], steps: [{ op: 'return', value }] });
	const control = (ttAction?: string) => ({ name: 'Control', componentKey: next(), version: 1, render: { tag: 'button', ...(ttAction ? { ttAction } : {}), children: ['Go'] } });
	const page = (...blocks: Json[]) => ({ name: 'Page', blocks });
	const button = (action: string) => ({ id: `b${++made}`, type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': action } });
	const part = (component: string) => ({ id: `p${++made}`, type: 'component', component });
	const picture = (id: string) => ({ id: `i${++made}`, type: 'media', src: `/api/v1/attachments/content?id=${id}` });
	const upload = async (): Promise<string> => {
		const bytes = makePng(4, 4, 7) as Buffer, checksumSha256 = createHash('sha256').update(bytes).digest('base64');
		const started = await request('/api/v1/attachments/uploads', 'POST', { requestId: randomUUID(), filename: 'a.png', contentType: 'image/png', sizeBytes: bytes.byteLength, purpose: 'post' }, owner);
		assert.ok(started.data.upload, JSON.stringify(started.data));
		const uploadId = started.data.upload.id;
		const signed = await request('/api/v1/attachments/uploads/parts', 'POST', { uploadId, parts: [{ partNumber: 1, checksumSha256 }] }, owner);
		const put = await fetch(new URL(signed.data.parts[0].url, base), { method: 'PUT', headers: { ...signed.data.parts[0].headers, ...owner }, body: new Uint8Array(bytes) });
		assert.equal(put.ok, true, `upload ${put.status}`);
		const done = await request('/api/v1/attachments/uploads/complete', 'POST', { uploadId }, owner);
		assert.ok(done.data.attachment, JSON.stringify(done.data));
		return done.data.attachment.id;
	};

	// The owner's private Things. A signed-out reader sees none of them directly.
	const note = await save(owner, 'data', { schema: key, schemaId: schema.id, title: 'kept' }, PRIVATE);
	const answer = await save(owner, 'action', answering('kept'), PRIVATE);
	const card = await save(owner, 'component', { ...control(), description: 'kept' }, PRIVATE);
	const shape = await save(owner, 'schema', { name: next(), fields, description: 'kept' }, PRIVATE);

	const runs = async (root: string, action: string, auth: Auth = {}) => (await request('/api/v1/actions/run', 'POST', { action, inputs: {}, sharedRoot: root }, auth)).data.result === 'kept';
	const reads = async (root: string, id: string, auth: Auth = {}) => (await request(`/api/v1/things?id=${id}&sharedRoot=${root}`, 'GET', undefined, auth)).data.ok === true;
	const shows = async (root: string, id: string, auth: Auth = {}) => {
		const { data } = await request(`/api/v1/things?id=${root}`, 'GET', undefined, owner), link = data.thing?.linkKey;
		return (await request(`/api/v1/attachments/content?id=${id}&sharedRoot=${root}${link ? `&key=${link}` : ''}`, 'GET', undefined, auth)).status < 400;
	};

	type Row = { name: string; kind: string; empty: Json; full: Json; open: (root: string, auth?: Auth) => Promise<boolean> };
	const rows = async (): Promise<Row[]> => {
		const bound = admin ? await upload() : '', loose = admin ? await upload() : '';
		if (bound) await save(owner, 'webpage', page(picture(bound)), PRIVATE);
		return [
			{ name: 'Action, a Thing by id', kind: 'action', empty: answering('own'), full: reading(note.id), open: (root, auth) => runs(root, root, auth) },
			{ name: 'Action, an Action by id', kind: 'action', empty: answering('own'), full: calling(answer.id), open: (root, auth) => runs(root, root, auth) },
			{ name: 'Component, an Action by id', kind: 'component', empty: control(), full: control(answer.id), open: (root, auth) => runs(root, answer.id, auth) },
			{ name: 'Component, an Action by key', kind: 'component', empty: control(), full: control(answer.crystal.actionKey), open: (root, auth) => runs(root, answer.crystal.actionKey, auth) },
			{ name: 'page, an Action by id', kind: 'webpage', empty: page(), full: page(button(answer.id)), open: (root, auth) => runs(root, answer.id, auth) },
			{ name: 'page, a Component by id', kind: 'webpage', empty: page(), full: page(part(card.id)), open: (root, auth) => reads(root, card.id, auth) },
			{ name: 'page, a Component by key', kind: 'webpage', empty: page(), full: page(part(card.crystal.componentKey)), open: (root, auth) => reads(root, card.id, auth) },
			{ name: 'Action, a schema by name', kind: 'action', empty: answering('own'), full: { ...answering('own'), capabilities: [{ capability: 'things.read', schemas: [shape.crystal.name] }], steps: [{ op: 'things.search', schema: shape.crystal.name, limit: 1 }] }, open: (root, auth) => reads(root, shape.id, auth) },
			...(admin ? [{ name: 'page, a stored file', kind: 'webpage', empty: page(), full: page(picture(bound)), open: (root: string, auth?: Auth) => shows(root, bound, auth) },
			{ name: 'page, a file not on a page yet', kind: 'webpage', empty: page(), full: page(picture(loose)), open: (root: string, auth?: Auth) => shows(root, loose, auth) }] : [])
		];
	};
	// Refused with one answer, and the Thing stays closed to the token and to everyone.
	const closed = async (row: Row, saved: { status: number; data: Json }, root: string | undefined, auth: Auth) => {
		const open = root ? [await row.open(root), await row.open(root, auth)] : [false, false];
		assert.deepEqual({ status: saved.status, signedOut: open[0], token: open[1] }, { status: 403, signedOut: false, token: false });
	};

	for (const { name, limits, shared, grants } of LIMITS) await t.test(name, async (t) => {
		const token = await mint(owner, limits), all = await rows();
		for (const row of all) {
			await t.test(`create: ${row.name}`, async () => {
				const saved = await create(token.auth, row.kind, row.full, shared);
				await closed(row, saved, saved.data.thing?.id, token.auth);
			});
			await t.test(`update: ${row.name}`, async () => {
				const mine = await save(token.auth, row.kind, row.empty, shared);
				await closed(row, await patch(token.auth, mine.id, { crystal: row.full, replaceCrystal: true }), mine.id, token.auth);
			});
			if (grants) for (const way of ['things', 'things/update', 'things/acl']) await t.test(`audience by ${way}: ${row.name}`, async () => {
				const theirs = await save(owner, row.kind, { ...row.full, ...(row.full.actionKey ? { actionKey: next() } : row.full.componentKey ? { componentKey: next() } : {}) }, PRIVATE, { tokenAcl: [`tt:token/${token.id}`] });
				const changed = way === 'things' ? await patch(token.auth, theirs.id, { acl: shared })
					: way === 'things/update' ? await request('/api/v1/things/update', 'POST', { id: theirs.id, acl: shared }, token.auth)
						: await request('/api/v1/things/acl', 'POST', { id: theirs.id, operation: 'add', entries: shared }, token.auth);
				await closed(row, changed, theirs.id, token.auth);
			});
		}
		if (grants) await t.test('a document that reaches further through its parts', async () => {
			// The token reads the middle Action, not the Thing that Action names.
			const middle = await save(owner, 'action', reading(note.id), PRIVATE, { tokenAcl: [`tt:token/${token.id}`] });
			assert.equal(await runs(middle.id, middle.id), false);
			const saved = await create(token.auth, 'action', calling(middle.id), shared), root = saved.data.thing?.id;
			assert.deepEqual([saved.status, !!root && await runs(root, root)], [403, false]);
		});
		await t.test('a missing name, and one that exists later', async () => {
			for (const how of ['created', 'renamed']) {
				const later = next(), saved = await create(token.auth, 'component', control(later), shared), root = saved.data.thing?.id;
				const theirs = await save(owner, 'action', answering('kept', how === 'created' ? later : next()), PRIVATE);
				if (how === 'renamed') assert.equal((await patch(owner, theirs.id, { crystal: { actionKey: later } })).status, 200);
				assert.deepEqual([how, saved.status, !!root && await runs(root, later)], [how, 403, false]);
			}
		});
		await t.test('a name of its own that is gone later', async () => {
			const shape = next(), mine = await save(token.auth, 'action', answering('own', shape, 9), shared);
			const saved = await save(token.auth, 'component', control(shape), shared);
			await save(owner, 'action', answering('kept', shape), PRIVATE);
			assert.equal(await runs(saved.id, shape), false, 'before');
			assert.equal((await request(`/api/v1/things?id=${mine.id}`, 'DELETE', { id: mine.id }, token.auth)).status, 200);
			assert.equal(await runs(saved.id, shape), false, 'after');
		});
		await t.test('a name that the owner’s own page already uses', async () => {
			const used = next();
			await save(owner, 'action', answering('kept', used), PRIVATE);
			const theirs = await save(owner, 'webpage', page(button(used)), PUBLIC);
			assert.equal(await runs(theirs.id, used), true);
			const taken = await create(token.auth, 'action', answering('other', used, 9), shared);
			const pressed = (await request('/api/v1/actions/run', 'POST', { action: used, inputs: {}, source: 'component', page: theirs.id }, owner)).data;
			t.diagnostic(`taking a used key: ${taken.status}; the owner's own press then returns ${JSON.stringify(pressed.result)}`);
			assert.deepEqual([await runs(theirs.id, used), pressed.result], [true, 'kept']);
		});
		await t.test('the owner saves the document afterwards', async () => {
			// An old name stays with what it named; a part that the owner adds is shared.
			const own = next(), mine = await save(token.auth, 'action', answering('own', own), shared);
			const saved = await save(token.auth, 'component', control(own), shared);
			assert.equal((await patch(owner, saved.id, { crystal: { name: 'Renamed' } })).status, 200);
			assert.equal((await request(`/api/v1/things?id=${mine.id}`, 'DELETE', { id: mine.id }, owner)).status, 200);
			await save(owner, 'action', answering('kept', own), PRIVATE);
			assert.equal(await runs(saved.id, own), false, 'the old name');
			const added = await save(owner, 'action', answering('kept'), PRIVATE);
			assert.equal((await patch(owner, saved.id, { crystal: { render: { tag: 'div', children: [control(own).render, control(added.crystal.actionKey).render] } } })).status, 200);
			assert.deepEqual([await runs(saved.id, added.crystal.actionKey), await runs(saved.id, own)], [true, false]);
		});
		await t.test('a new version of its own part', async () => {
			const own = next(), hidden = grants || limits.visibility === 'private' ? PRIVATE : shared;
			await save(token.auth, 'action', answering('own', own), hidden);
			const saved = await save(token.auth, 'component', control(own), shared);
			await save(token.auth, 'action', answering('kept', own, 2), hidden);
			assert.equal(await runs(saved.id, own), true);
		});
		await t.test('a name that only the args of a page give', async () => {
			const own = next(), piece = await save(token.auth, 'component', { ...control('{press}'), args: [{ name: 'press', type: 'string' }] }, shared);
			const refused = await create(token.auth, 'webpage', page({ ...part(piece.id), args: { press: answer.id } }), shared);
			assert.equal(refused.status, 403);
			const mine = await save(token.auth, 'action', answering('own', own), shared);
			const saved = await save(token.auth, 'webpage', page({ ...part(piece.id), args: { press: own } }), shared);
			assert.equal((await request(`/api/v1/things?id=${mine.id}`, 'DELETE', { id: mine.id }, owner)).status, 200);
			await save(owner, 'action', answering('kept', own), PRIVATE);
			assert.equal(await runs(saved.id, own), false);
		});
		await t.test('a page that names a Component by a key that is gone later', async () => {
			const own = next(), mine = await save(token.auth, 'component', { ...control(), componentKey: own }, shared);
			const saved = await save(token.auth, 'webpage', { ...page(part(own)), pageKey: next() }, shared);
			const link = shared === LINK ? `&key=${saved.linkKey}` : '';
			const drawn = async () => ((await request(`/api/v1/webpages/resolve?id=${saved.id}${link}`)).data.components || []).map(({ id }: Json) => id);
			assert.deepEqual(await drawn(), [mine.id]);
			assert.equal((await request(`/api/v1/things?id=${mine.id}`, 'DELETE', { id: mine.id }, owner)).status, 200);
			const theirs = await save(owner, 'component', { ...control(), componentKey: own, description: 'kept' }, PRIVATE);
			assert.deepEqual([await drawn(), await reads(saved.id, theirs.id)], [[], false]);
		});
		await t.test('the record is not shown and cannot be set', async () => {
			const fields = ['sharedPartIds', 'sharedPartTokens', 'limitedCreator'];
			const mine = await save(token.auth, 'action', answering('kept'), shared);
			const saved = await create(token.auth, 'component', control(mine.id), shared, { sharedPartIds: [answer.id], sharedPartTokens: [token.id] });
			for (const auth of [token.auth, owner, {}]) {
				const text = JSON.stringify((await request(`/api/v1/things?id=${saved.data.thing.id}`, 'GET', undefined, auth)).data);
				for (const field of fields) assert.equal(text.includes(field), false, field);
			}
			assert.equal((await patch(owner, saved.data.thing.id, { sharedPartIds: null, crystal: { name: 'Renamed' } })).status, 200);
			assert.equal(await runs(saved.data.thing.id, mine.id), true);
		});
		await t.test('a copy keeps its parts and no others', async () => {
			const own = next(), hidden = grants ? PRIVATE : shared, mine = await save(token.auth, 'action', answering('kept', own), hidden);
			const saved = await save(token.auth, 'component', control(own), shared);
			const copy = await request('/api/v1/things/fork', 'POST', { id: saved.id, ...(saved.linkKey ? { key: saved.linkKey } : {}) }, owner);
			assert.equal(copy.status < 300, true, JSON.stringify(copy.data));
			const id = copy.data.id || copy.data.thing?.id;
			assert.equal((await patch(owner, id, { acl: PUBLIC })).status, 200);
			const shown = await request(`/api/v1/things?id=${id}`, 'GET', undefined, owner);
			assert.equal(await runs(id, shown.data.thing.crystal.render.ttAction), true, mine.id);
		});
		await t.test('a document that comes back from History or from a file', async () => {
			const own = next(), mine = await save(token.auth, 'action', answering('own', own), shared), stays = await save(token.auth, 'action', answering('kept'), shared);
			const saved = await save(token.auth, 'component', { ...control(own), render: { tag: 'div', children: [control(own).render, control(stays.id).render] } }, shared);
			const file = await request('/api/v1/things/export', 'POST', { ids: [saved.id], includeDependencies: false }, owner);
			for (const id of [mine.id, saved.id]) assert.equal((await request(`/api/v1/things?id=${id}`, 'DELETE', { id }, owner)).status, 200);
			await save(owner, 'action', answering('kept', own), PRIVATE);

			const imported = await request('/api/v1/things/import', 'POST', { manifest: { format: 'thingtime.transfer', version: 1, ...file.data.plan } }, owner);
			assert.equal(imported.status, 200, JSON.stringify(imported.data));
			assert.equal((await patch(owner, imported.data.roots[0], { acl: PUBLIC })).status, 200);
			assert.deepEqual([await runs(imported.data.roots[0], own), await runs(imported.data.roots[0], stays.id)], [false, true]);

			const scope = `ownerId=${ownerId}&dataPlane=home`;
			const { data } = await request(`/api/v1/timeline?${scope}&thingId=${saved.id}`, 'GET', undefined, owner);
			const created = data.entries.find(({ event }: Json) => event.operation === 'create').event.id;
			const wanted = { mode: 'restore', recover: true, eventId: created, choices: {}, componentMode: 'recorded', componentChoices: {} };
			const { preview } = (await request(`/api/v1/timeline?${scope}`, 'POST', { command: 'preview-version', ...wanted }, owner)).data;
			const restored = await request(`/api/v1/timeline?${scope}`, 'POST', { command: 'apply-version', ...wanted, operationId: randomUUID(), expectedHeadId: preview.expectedHeadId, expectedComponents: preview.components?.fingerprint, expectedRecovery: preview.recoveryFingerprint }, owner);
			assert.equal(restored.status, 200, JSON.stringify(restored.data));
			assert.equal((await patch(owner, saved.id, { acl: PUBLIC })).status, 200);
			assert.deepEqual([await runs(saved.id, own), await runs(saved.id, stays.id)], [false, true]);
		});
		await t.test('a part of the owner’s public page', async () => {
			const theirs = await save(owner, 'component', control(), limits.visibility === 'hidden' ? LINK : limits.visibility === 'private' ? PRIVATE : PUBLIC, grants ? { tokenAcl: [`tt:token/${token.id}`] } : {});
			const root = await save(owner, 'webpage', page(part(theirs.id)), PUBLIC);
			const saved = await patch(token.auth, theirs.id, { crystal: { render: control(answer.id).render } });
			assert.deepEqual([saved.status, await runs(root.id, answer.id)], [limits.sandboxReads && !grants ? 404 : 403, false]);
		});
		await t.test('a post with an attached Thing', async () => {
			const linked = await save(owner, 'data', { schema: key, schemaId: schema.id, title: 'kept' }, limits.visibility === 'hidden' ? PRIVATE : LINK);
			const saved = await create(token.auth, 'post', { type: 'thingtime', text: 'With a Thing', thing: { kind: 'thing-collection', items: [{ id: linked.id, mode: 'interactive' }] } }, shared);
			const seen = saved.data.thing ? JSON.stringify((await request(`/api/v1/things?id=${saved.data.thing.id}`)).data).includes('"kept"') : false;
			t.diagnostic(`post: ${saved.status} ${saved.data.error ?? ''} attached Thing shown signed out: ${seen}`);
			assert.equal(seen, false);
		});
		await t.test('its own and public parts still save and share', async () => {
			const open = limits.visibility === 'public' || limits.visibility === undefined ? shared : LINK;
			const mine = await save(token.auth, 'action', answering('kept'), open), piece = await save(token.auth, 'component', control(mine.id), open);
			const readable = { ...page(part(piece.id), button(mine.crystal.actionKey)) };
			const saved = await create(token.auth, 'webpage', readable, open);
			assert.equal(saved.status, 200, saved.data.error);
			assert.equal(await runs(saved.data.thing.id, mine.id), true);
			assert.equal((await patch(token.auth, saved.data.thing.id, { crystal: { ...readable, blocks: [...readable.blocks, button(mine.id)] } })).status, 200);
			assert.equal((await patch(token.auth, saved.data.thing.id, { acl: open })).status, 200);
		});
		if (grants) await t.test('an edit that adds nothing still saves', async () => {
			for (const row of all) {
				const theirs = await save(owner, row.kind, { ...row.full, ...(row.full.actionKey ? { actionKey: next() } : row.full.componentKey ? { componentKey: next() } : {}) }, PRIVATE, { tokenAcl: [`tt:token/${token.id}`] });
				const saved = await patch(token.auth, theirs.id, { crystal: { name: 'Renamed' } });
				assert.equal(saved.status, 200, `${row.name}: ${saved.data.error}`);
			}
		});
	});

	await t.test('other ways to save', async (t) => {
		const token = await mint(owner, { sandboxReads: true });
		for (const path of ['things/bulk', 'things/fork', 'things/import', 'things/share-items', 'webpages/suites/install', 'timeline', 'things/actions', 'attachments/uploads', 'attachments/link']) {
			const { status } = await request(`/api/v1/${path}`, 'POST', { id: note.id, ids: [note.id], operation: 'share', action: 'archive' }, token.auth);
			t.diagnostic(`${path}: ${status}`);
			assert.ok([401, 403].includes(status), `${path}: ${status}`);
		}
	});
	await t.test('an import by a limited viewer', { skip: !mongo && 'Set TT_SHARED_TEST_MONGO to the database of that stack' }, async (t) => {
		assert.match(new URL(mongo!).hostname, /^(127\.0\.0\.1|localhost)$/);
		process.env.MONGODB_CONNECTION_STRING = mongo;
		const { importTransfer } = await import('../things/importTransfer');
		const { viewerOf } = await import('../things/things');
		const { getThingsCollection } = await import('../mongodb/collections');
		t.after(async () => (await getThingsCollection()).client.close());
		const file = (crystal: Json, sharedPartIds: string[]) => ({ format: 'thingtime.transfer', version: 1, roots: ['doc'], things: [{ id: 'doc', thingtime: ['component'], crystal, sharedPartIds }], files: [] });
		const mine = await save(owner, 'action', answering('kept'), PUBLIC);
		for (const [name, limits, scopes] of [['granted reads', { sandboxReads: true }, ['things']], ['public only', { visibility: 'public' }, ['things']], ['no read scope', {}, ['things.create']]] as [string, Json, string[]][]) await t.test(name, async () => {
			const viewer = viewerOf({ id: ownerId, username: '' }, { jti: randomUUID(), ...limits, scopes });
			const refused = await importTransfer(viewer, { manifest: file(control(answer.id), [answer.id]) }) as Json;
			assert.deepEqual([refused.ok, refused.status], [false, 403], JSON.stringify(refused));
		});
		await t.test('its record names only what the save checked', async () => {
			const viewer = viewerOf({ id: ownerId, username: '' }, { jti: randomUUID(), scopes: ['things.create'] });
			const own = next(), imported = await importTransfer(viewer, { manifest: file(control(own), [answer.id]) }) as Json;
			assert.equal(imported.ok, false, 'a missing name');
			const saved = await importTransfer(viewer, { manifest: file(control(mine.id), [answer.id]) }) as Json;
			assert.equal(saved.ok, true, JSON.stringify(saved));
			assert.equal((await patch(owner, saved.roots[0], { acl: PUBLIC, crystal: { name: 'Renamed' } })).status, 200);
			assert.deepEqual([await runs(saved.roots[0], mine.id), await runs(saved.roots[0], answer.id)], [true, false]);
		});
	});
	await t.test('a page attached to a Thing that gets a new audience', async () => {
		const draws = async (id: string) => ((await request(`/api/v1/webpages/resolve?id=${id}`)).data.components || []).some(({ id }: Json) => id === card.id);
		for (const [name, limits, scopes] of [['granted reads', { sandboxReads: true }, ['things', 'actions.run']], ['no read scope', {}, ['things.update']]] as [string, Json, string[]][]) for (const depth of [1, 2]) for (const route of ['update', 'acl']) {
			const token = await mint(owner, limits, scopes);
			const root = await save(owner, 'data', { title: 'Root' }, PRIVATE, { tokenAcl: [`tt:token/${token.id}`] });
			let above = root;
			if (depth === 2) above = (await request('/api/v1/things', 'POST', { thingtime: ['comment'], crystal: { text: 'Between' }, targetId: root.id }, owner)).data.thing;
			const under = await request('/api/v1/things', 'POST', { thingtime: ['comment', 'webpage'], crystal: { text: 'Under', ...page(part(card.id)) }, targetId: above.id }, owner);
			assert.ok(under.data.thing, JSON.stringify(under.data));
			const widen = (auth: Auth) => route === 'update' ? patch(auth, root.id, { acl: PUBLIC }) : request('/api/v1/things/acl', 'POST', { id: root.id, family: 'audience', operation: 'add', entries: PUBLIC }, auth);
			const { status } = await widen(token.auth);
			assert.deepEqual([status, await draws(under.data.thing.id)], [403, false], `${name}, ${depth}, ${route}`);
			const renamed = await patch(token.auth, root.id, { crystal: { title: 'Renamed' } });
			assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
			assert.equal((await widen(owner)).status, 200);
			assert.equal(await draws(under.data.thing.id), true, 'the owner decides');
		}
	});
	await t.test('an exclusion that goes away', async (t) => {
		const other = await signUp(), { username, id: otherId } = (await request('/api/v1/auth/me', 'GET', undefined, other)).data.user;
		for (const [auth, userId, intent] of [[owner, otherId, 'request'], [other, ownerId, 'accept']] as [Auth, string, string][])
			assert.equal((await request('/api/v1/users/friend', 'POST', { userId, intent }, auth)).status, 200);
		const draws = async (id: string) => ((await request(`/api/v1/webpages/resolve?id=${id}`, 'GET', undefined, other)).data.components || []).some(({ id }: Json) => id === card.id);
		for (const [name, limits, scopes] of [['granted reads', { sandboxReads: true }, ['things']], ['no read scope', {}, ['things.update']]] as [string, Json, string[]][])
			for (const [base, gone] of [[['tt:userFriends', 'tt:user'], `-tt:user/${username}`], [['tt:all'], '-tt:all'], [['tt:all'], `-tt:user/${username}`]] as [string[], string][])
				for (const route of ['update', 'acl']) for (const attached of [false, true]) await t.test(`${name}: ${base[0]} without ${gone.startsWith('-tt:user/') ? 'one person' : gone}, ${route}${attached ? ', a page below' : ''}`, async () => {
					const token = await mint(owner, limits, scopes), granted = { tokenAcl: [`tt:token/${token.id}`] }, crystal = page(part(card.id));
					const root = await save(owner, attached ? 'data' : 'webpage', attached ? { title: 'Root' } : crystal, [...base, gone], granted);
					const shown = attached ? (await request('/api/v1/things', 'POST', { thingtime: ['comment', 'webpage'], crystal: { text: 'Under', ...crystal }, targetId: root.id }, owner)).data.thing : root;
					assert.equal(await draws(shown.id), false, 'excluded');
					const change = (auth: Auth, operation: 'add' | 'remove', entry: string, next: string[]) => route === 'update' ? patch(auth, root.id, { acl: next }) : request('/api/v1/things/acl', 'POST', { id: root.id, family: 'audience', operation, entries: [entry] }, auth);
					const { status } = await change(token.auth, 'remove', gone, base);
					assert.deepEqual([status, await draws(shown.id)], [403, false]);
					assert.equal((await change(token.auth, 'add', '-tt:user/nobody', [...base, gone, '-tt:user/nobody'])).status, 200, 'another exclusion');
					assert.equal((await change(token.auth, 'remove', base[0], [gone, '-tt:user/nobody', 'tt:user'])).status, 200, 'a smaller audience');
					assert.equal((await patch(owner, root.id, { acl: base })).status, 200);
					assert.equal(await draws(shown.id), true, 'the owner decides');
				});
	});
	await t.test('an edit that leaves the audience alone', async () => {
		const { username } = (await request('/api/v1/auth/me', 'GET', undefined, await signUp())).data.user;
		for (const [limits, scopes] of [[{ sandboxReads: true }, ['things']], [{}, ['things.update']]] as [Json, string[]][]) for (const relational of [false, true]) {
			const token = await mint(owner, limits, scopes), entry = `-tt:user/${username}`;
			const root = await save(owner, 'webpage', page(part(card.id)), relational ? ['tt:all'] : ['tt:all', entry], { tokenAcl: [`tt:token/${token.id}`] });
			if (relational) assert.equal((await request('/api/v1/things/acl', 'POST', { id: root.id, family: 'audience', operation: 'add', entries: [entry] }, owner)).status, 200);
			assert.equal((await patch(token.auth, root.id, { crystal: { description: 'Edited' } })).status, 200);
			const { status, data } = await request('/api/v1/things/export', 'POST', { ids: [root.id], includeDependencies: false }, owner);
			assert.equal(status, 200, JSON.stringify(data));
			assert.equal(data.plan.things.find(({ id }: Json) => id === root.id).sharedPartIds, undefined, 'no record');
		}
	});
	await t.test('a file that another person exports', async () => {
		const token = await mint(owner, { sandboxReads: true }), other = await signUp();
		const own = next(), hidden = await save(token.auth, 'action', answering('kept', own), LINK), saved = await save(token.auth, 'component', control(own), PUBLIC);
		const record = async (auth: Auth, includeDependencies: boolean) => {
			const { status, data } = await request('/api/v1/things/export', 'POST', { ids: [saved.id], includeDependencies }, auth);
			assert.equal(status, 200, JSON.stringify(data));
			return data.plan.things.find(({ id }: Json) => id === saved.id).sharedPartIds;
		};
		assert.deepEqual([await record(other, true), await record(other, false)], [[hidden.id], []]);
		assert.deepEqual([await record(owner, true), await record(owner, false)], [[hidden.id], [hidden.id]]);
	});
	await t.test('a move changes no audience', async () => {
		const token = await mint(owner, { sandboxReads: true }), granted = { tokenAcl: [`tt:token/${token.id}`] };
		const open = await save(owner, 'folder', { name: 'Open' }, PUBLIC, granted), closed = await save(owner, 'folder', { name: 'Closed' }, PRIVATE, granted);
		const piece = await save(owner, 'component', control(answer.id), PRIVATE, granted);
		assert.equal((await patch(token.auth, piece.id, { folderId: open.id })).status, 200);
		assert.equal(await runs(piece.id, answer.id), false, 'in a public folder');
		assert.equal((await patch(token.auth, piece.id, { folderId: closed.id })).status, 200);
		assert.equal((await patch(token.auth, closed.id, { acl: PUBLIC })).status, 200);
		assert.equal(await runs(piece.id, answer.id), false, 'in a folder that becomes public');
	});
	await t.test('link requests', async () => {
		const { raw, auth } = await mint(owner, { sandboxReads: true, allowGet: true });
		const saved = await request(`/api/v1/get?token=${encodeURIComponent(raw)}&op=create&body=${encodeURIComponent(JSON.stringify({ thingtime: ['action'], crystal: reading(note.id), acl: PUBLIC }))}`);
		const root = saved.data.thing?.id;
		assert.deepEqual([saved.status, !!root && await runs(root, root), !!root && await runs(root, root, auth)], [403, false, false]);
	});
	await t.test('a collaborator’s token', async () => {
		const friend = await signUp(), friendId = (await request('/api/v1/auth/me', 'GET', undefined, friend)).data.user.id;
		const { data: made } = await request('/api/v1/groups', 'POST', { name: 'Editors', memberIds: [friendId] }, owner);
		const theirs = await save(friend, 'action', { name: 'Kept', actionKey: next(), version: 1, steps: [{ op: 'return', value: 'theirs' }] }, PRIVATE);
		const open = await save(friend, 'action', { name: 'Open', actionKey: next(), version: 1, steps: [{ op: 'return', value: 'theirs' }] }, PUBLIC);
		const doc = await save(owner, 'component', { ...control(), render: { tag: 'p', children: ['Empty'] } }, ['tt:custom', `tt:group/${made.group.id}/write`]);
		const limited = await mint(friend, {}, ['things.update']);
		assert.equal((await patch(limited.auth, doc.id, { crystal: { render: control(theirs.id).render } })).status, 403);
		const added = await patch(limited.auth, doc.id, { crystal: { render: control(open.id).render } });
		assert.equal(added.status, 200, JSON.stringify(added.data));
	});
	await t.test('a private part that the owner passes to a Component that a token saved', async () => {
		// The Component names nothing itself, so the owner's own page decides.
		const token = await mint(owner, { visibility: 'public' });
		const piece = await save(token.auth, 'component', { ...control('{press}'), args: [{ name: 'press', type: 'string' }] }, PUBLIC);
		const secret = await save(owner, 'action', answering('kept'), PRIVATE);
		const saved = await save(owner, 'webpage', page({ ...part(piece.id), args: { press: secret.id } }), PUBLIC);
		assert.equal(await runs(saved.id, secret.id), true);
	});
	await t.test('a token that may create and not read', async () => {
		const token = await mint(owner, {}, ['things.create']);
		for (const [kind, crystal] of [['action', reading(note.id)], ['component', control(answer.id)], ['webpage', page(part(card.id))]] as [string, Json][])
			assert.equal((await create(token.auth, kind, crystal, PUBLIC)).status, 403, kind);
		const mine = await save(token.auth, 'action', answering('kept'), PUBLIC), saved = await save(token.auth, 'component', control(mine.id), PUBLIC);
		assert.equal(await runs(saved.id, mine.id), true);
	});
	await t.test('tokens without a read limit are unchanged', async () => {
		for (const limits of [{}, { onlyCreatedThings: true }]) {
			const token = await mint(owner, limits), saved = await create(token.auth, 'action', reading(note.id), PUBLIC);
			assert.equal(saved.status, 200, saved.data.error);
		}
		assert.equal((await create(owner, 'action', reading(note.id), PUBLIC)).status, 200);
	});
	for (const preset of AGENT_TOKEN_PRESETS.filter(({ sandboxReads }) => sandboxReads)) await t.test(`preset ${preset.id}`, async () => {
		const token = await mint(owner, { onlyCreatedThings: preset.onlyCreatedThings, sandboxReads: preset.sandboxReads }, preset.scopes);
		if (preset.scopes.includes('things')) {
			const mine = await save(token.auth, 'component', control(), PUBLIC), shown = await save(token.auth, 'webpage', page(part(mine.id)), PUBLIC);
			assert.equal((await patch(token.auth, shown.id, { crystal: { name: 'Renamed' } })).status, 200);
			assert.equal(await reads(shown.id, mine.id), true);
		}
		const picked = await save(owner, 'component', control(answer.id), PRIVATE, { tokenAcl: [`tt:token/${token.id}`] });
		const edited = await patch(token.auth, picked.id, { crystal: { name: 'Renamed' } });
		assert.equal(edited.status, 200, edited.data.error);
	});
});
