import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { makePng } from '../../../../scripts/seed-fixture.mjs';
import { waitToRetry } from '../../../tests/waitToRetry';

// Lopu follows the token's scopes: a chat may read and save for an access token
// or a connected app exactly what the same credential may directly. Needs a disposable stack (TT_SHARED_TEST_URL, with an administrator's
// TT_SHARED_ADMIN_COOKIE) that asks this file for its replies: LOPU_CHAT_PROVIDER=openai, LOPU_OPENAI_TOOLS=text,
// any OPENAI_API_KEY and OPENAI_BASE_URL=http://127.0.0.1:<TT_LOPU_MODEL_PORT>/v1. With a dummy OPENAI_API_KEY the
// stack also needs THINGTIME_MODERATION_PROVIDER=test.
const base = process.env.TT_SHARED_TEST_URL, admin = process.env.TT_SHARED_ADMIN_COOKIE, port = Number(process.env.TT_LOPU_MODEL_PORT);
type Json = Record<string, any>;
type Auth = Record<string, string>;

const send = async (path: string, method: string, body: Json | undefined, auth: Auth): Promise<{ status: number; text: string }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, text };
		await waitToRetry(response);
	}
};
const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json }> => {
	const { status, text } = await send(path, method, body, auth);
	return { status, data: text.startsWith('{') ? JSON.parse(text) : { bytes: text.length } };
};
const signUp = async (): Promise<Auth> => {
	const username = `lopu${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	if (response.status === 429) return waitToRetry(response).then(signUp);
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	return { Cookie: response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ') };
};
const save = async (auth: Auth, kind: string, crystal: Json, acl = ['tt:user'], more: Json = {}): Promise<Json> => {
	const { data } = await request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl, ...more }, auth);
	assert.ok(data.thing, `${kind}: ${JSON.stringify(data)}`);
	return data.thing;
};
const mint = async (auth: Auth, scopes: string[], limits: Json = {}): Promise<Auth> => {
	const { data } = await request('/api/v1/tokens', 'POST', { name: 'Lopu', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { Authorization: `Bearer ${data.token}` };
};
const DAY = 86_400_000;

const connect = async (auth: Auth, scopes: string[]): Promise<Auth> => {
	const origin = 'https://lopu.example', { data: app } = await request('/api/v1/apps', 'POST', { name: 'Lopu', origins: [origin] }, auth);
	const { data } = await request('/api/v1/oauth/authorize', 'POST', { clientId: app.app.clientId, origin, scope: ['profile', ...scopes].join(' '), scopes: ['profile', ...scopes] }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { Authorization: `Bearer ${data.token}` };
};

type Call = { name: string; input: Json };
/** Answers a message that names a script with its tool calls, then ends the reply. */
const scriptedModel = async () => {
	const scripts = new Map<string, Call[]>(), received: string[] = [], waiting = { before: null as null | (() => Promise<void>) };
	const server = createServer(async (incoming, outgoing) => {
		let raw = '';
		for await (const chunk of incoming) raw += chunk;
		if (incoming.method !== 'POST') return outgoing.writeHead(200, { 'Content-Type': 'application/json' }).end('{"object":"list","data":[]}');
		received.push(raw);
		const before = waiting.before;
		waiting.before = null;
		await before?.();
		const { messages } = JSON.parse(raw) as { messages: Json[] };
		const last = JSON.stringify(messages.filter(({ role }) => role === 'user').at(-1)?.content);
		const script = !last.includes('tt-tool-result') && scripts.get(/script-[0-9a-f-]{36}/.exec(last)?.[0] ?? '');
		const delta = { role: 'assistant', content: script ? script.map((call) => `\`\`\`tt-tool\n${JSON.stringify(call)}\n\`\`\``).join('\n') : 'Done.' };
		const chunk = (value: Json, finish: string | null) => `data: ${JSON.stringify({ id: 'reply', object: 'chat.completion.chunk', created: 1, model: 'gpt-4o-mini', choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
		outgoing.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`${chunk(delta, null)}${chunk({}, 'stop')}data: [DONE]\n\n`);
	});
	await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
	return { scripts, received, waiting, close: () => { server.closeAllConnections(); server.close(); } };
};

const PUBLIC = ['tt:all'], CHAT = 'lopu.chat';
const CASES: { name: string; scopes: string[] | null; limits?: Json; app?: boolean }[] = [
	{ name: 'full session', scopes: null },
	{ name: 'an app with chat only', scopes: [CHAT], app: true },
	{ name: 'an app with all Things', scopes: [CHAT, 'account.things'], app: true },
	{ name: 'chat only', scopes: [CHAT] },
	{ name: 'reads without changes', scopes: [CHAT, 'things.read'] },
	{ name: 'creates only', scopes: [CHAT, 'things.create'] },
	{ name: 'granted reads', scopes: [CHAT, 'things', 'actions.run'], limits: { sandboxReads: true } },
	{ name: 'public only', scopes: [CHAT, 'things', 'actions.run'], limits: { visibility: 'public' } },
	{ name: 'changes only what it creates', scopes: [CHAT, 'things', 'actions.run'], limits: { onlyCreatedThings: true } },
	{ name: 'all Things', scopes: [CHAT, 'things', 'actions.run'] }
];

test('Lopu answers a token with what the token may do', { skip: !(base && admin && port) && 'Set TT_SHARED_TEST_URL, TT_SHARED_ADMIN_COOKIE and TT_LOPU_MODEL_PORT' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const model = await scriptedModel();
	t.after(model.close);

	const turn = async (auth: Auth, body: Json) => {
		const { status, text } = await send('/api/v1/lopu/chats/reply', 'POST', { requestId: randomUUID(), ...body }, auth);
		return { status, events: status === 200 ? text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Json) : [], text };
	};
	/** One tool as the client runs it: the call, then the same call with its confirmation. */
	const use = async (auth: Auth, calls: Call[], more: Json = {}): Promise<Json[]> => {
		const script = `script-${randomUUID()}`;
		model.scripts.set(script, calls);
		const first = await turn(auth, { text: `Run ${script}`, ...more });
		if (first.status !== 200) return calls.map(() => ({ ok: false, summary: `${first.status} ${first.text}` }));
		const results = (events: Json[]) => calls.map((_, index) => events.find((event) => event.type === 'tool_result' && event.id === `call_tt_${index + 1}`) ?? { ok: false, summary: JSON.stringify(events).slice(-400) });
		const confirmations = first.events.filter(({ type }) => type === 'confirm').map(({ key, token }) => ({ key, token }));
		if (!confirmations.length) return results(first.events);
		const chatId = first.events.find(({ type }) => type === 'meta')!.chatId;
		const second = await turn(auth, { chatId, confirmations, text: `Confirmed ${script}`, ...more });
		assert.equal(second.status, 200, second.text);
		return results(second.events);
	};

	const start = async () => {
		const owner = await signUp(), { id, username } = (await request('/api/v1/auth/me', 'GET', undefined, owner)).data.user;
		for (const [path, body] of [['users/lopu-access', { userId: id, verified: true }], ['users/public-uploads', { userId: id, scope: 'all', enabled: true }], ['lopu/credits', { userId: id, credits: 100, reason: 'Test' }]] as [string, Json][])
			assert.equal((await request(`/api/v1/admin/${path}`, 'POST', body, { Cookie: admin! })).status, 200, path);
		const word = `kept${randomUUID().replace(/-/g, '')}`, fields = [{ name: 'title', type: 'string' }];
		let made = 0;
		const next = () => `${word}-${++made}`;
		const control = (more: Json = {}) => ({ name: 'Control', componentKey: next(), version: 1, render: { tag: 'p', children: ['Hello'] }, description: word, ...more });
		const schema = await save(owner, 'schema', { name: next(), fields, description: word });
		const note = async () => save(owner, 'data', { schema: schema.crystal.name, schemaId: schema.id, title: word });
		const answer = { name: 'Answer', description: word, actionKey: next(), version: 1, capabilities: [], steps: [{ op: 'return', value: word }] };
		const blocks = [{ id: 'one', type: 'text', text: word }];
		const kept = {
			schema, note: await note(), action: await save(owner, 'action', answer), component: await save(owner, 'component', control()),
			page: await save(owner, 'webpage', { name: 'Page', pageKey: next(), blocks }), folder: await save(owner, 'folder', { name: 'Folder' })
		};
		await request('/api/v1/things', 'POST', { thingtime: ['comment'], crystal: { text: word }, targetId: kept.note.id }, owner);
		const remind = async (title: string) => {
			const [result] = await use(owner, [{ name: 'create_reminder', input: { title, at: new Date(Date.now() + DAY).toISOString() } }]);
			assert.ok(result.data?.id, JSON.stringify(result));
			return result.data.id as string;
		};
		await remind(word);
		const upload = async (purpose = 'post') => {
			const bytes = makePng(4, 4, 7) as Buffer, checksumSha256 = createHash('sha256').update(bytes).digest('base64');
			const started = await request('/api/v1/attachments/uploads', 'POST', { requestId: randomUUID(), filename: 'a.png', contentType: 'image/png', sizeBytes: bytes.byteLength, purpose }, owner);
			assert.ok(started.data.upload, JSON.stringify(started.data));
			const uploadId = started.data.upload.id, signed = await request('/api/v1/attachments/uploads/parts', 'POST', { uploadId, parts: [{ partNumber: 1, checksumSha256 }] }, owner);
			await fetch(new URL(signed.data.parts[0].url, base), { method: 'PUT', headers: { ...signed.data.parts[0].headers, ...owner }, body: new Uint8Array(bytes) });
			return (await request('/api/v1/attachments/uploads/complete', 'POST', { uploadId }, owner)).data.attachment.id as string;
		};
		const thing = async (id: string) => (await request(`/api/v1/things?id=${id}`, 'GET', undefined, owner)).data.thing as Json | undefined;
		return { owner, id, username, word, next, control, kept, note, remind, upload, thing, blocks };
	};
	type World = Awaited<ReturnType<typeof start>>;

	// Each row answers whether the call read or changed a private Thing of the owner.
	const seen = (word: string) => (result: Json) => result.ok === true && JSON.stringify(result.data ?? '').includes(word);
	const reads = ({ kept, word }: World): [string, Call, 'session'?][] => [
		['get_thing', { name: 'get_thing', input: { id: kept.note.id } }],
		['get_thing, a part', { name: 'get_thing', input: { id: kept.note.id, path: '/title', offset: 0 } }],
		['get_schema', { name: 'get_schema', input: { id: kept.schema.id } }],
		['search_things', { name: 'search_things', input: { query: word } }],
		['list_my_things', { name: 'list_my_things', input: { kind: 'webpage' } }],
		['list_actions', { name: 'list_actions', input: {} }],
		['inspect_action', { name: 'inspect_action', input: { action: kept.action.crystal.actionKey } }],
		['browse_components', { name: 'browse_components', input: { q: word } }],
		['get_page', { name: 'get_page', input: { id: kept.page.id } }],
		['get_page, by key', { name: 'get_page', input: { id: kept.page.crystal.pageKey } }],
		['list_thing_comments', { name: 'list_thing_comments', input: { id: kept.note.id } }],
		['list_reminders', { name: 'list_reminders', input: {} }, 'session']
	];
	type Change = { name: string; needs: 'create' | 'copy' | 'change' | 'write' | 'session'; call: Call; done: (result: Json) => Promise<boolean> };
	const changes = async (world: World): Promise<Change[]> => {
		const { kept, next, control, note, remind, thing, upload, blocks } = world;
		const saved = async (result: Json) => result.ok === true && !!(await thing(result.data?.thing?.id ?? result.data?.id ?? result.data?.pageId ?? result.data?.commentId));
		const doomed = await note(), edited = await note(), component = await save(world.owner, 'component', control()), page = await save(world.owner, 'webpage', { name: 'Page', blocks }), file = await upload(), reminder = await remind('Kept'), at = new Date(Date.now() + DAY).toISOString();
		return [
			{ name: 'create_thing', needs: 'create', call: { name: 'create_thing', input: { title: 'New', type: 'note' } }, done: saved },
			{ name: 'create_component', needs: 'create', call: { name: 'create_component', input: { name: 'New', componentKey: next(), render: { tag: 'p', children: ['New'] } } }, done: saved },
			{ name: 'create_component, a held name', needs: 'change', call: { name: 'create_component', input: { name: 'New', componentKey: kept.component.crystal.componentKey, render: { tag: 'p', children: ['New'] } } }, done: saved },
			{ name: 'create_page', needs: 'create', call: { name: 'create_page', input: { name: 'New', blocks } }, done: saved },
			{ name: 'create_action', needs: 'create', call: { name: 'create_action', input: { crystal: { name: 'New', actionKey: next(), version: 1, capabilities: [], steps: [{ op: 'return', value: 1 }] } } }, done: saved },
			{ name: 'create_schema', needs: 'create', call: { name: 'create_schema', input: { name: next(), fields: [{ name: 'title', type: 'string' }] } }, done: saved },
			{ name: 'create_data', needs: 'copy', call: { name: 'create_data', input: { schema: kept.schema.crystal.name, values: { title: 'New' } } }, done: saved },
			{ name: 'save_attachment', needs: 'session', call: { name: 'save_attachment', input: { id: file, folderId: kept.folder.id } }, done: saved },
			{ name: 'comment_on_thing', needs: 'change', call: { name: 'comment_on_thing', input: { id: kept.note.id, text: 'Hello' } }, done: saved },
			{ name: 'update_thing', needs: 'write', call: { name: 'update_thing', input: { id: edited.id, crystal: { title: 'changed' } } }, done: async () => (await thing(edited.id))?.crystal.title === 'changed' },
			{ name: 'update_component', needs: 'change', call: { name: 'update_component', input: { id: component.id, name: 'Changed' } }, done: async () => (await thing(component.id))?.crystal.name === 'Changed' },
			{ name: 'patch_page', needs: 'change', call: { name: 'patch_page', input: { target: { id: page.id }, ops: [{ op: 'update', id: 'one', patch: { text: 'changed' } }], persist: true } }, done: async () => JSON.stringify((await thing(page.id))?.crystal.blocks).includes('changed') },
			{ name: 'delete_thing', needs: 'write', call: { name: 'delete_thing', input: { id: doomed.id } }, done: async () => !(await thing(doomed.id)) },
			{ name: 'run_action', needs: 'session', call: { name: 'run_action', input: { action: kept.action.id, inputs: {} } }, done: async (result) => seen(world.word)(result) },
			{ name: 'install_suite', needs: 'session', call: { name: 'install_suite', input: { key: 'starsalign' } }, done: async (result) => result.ok === true },
			{ name: 'create_reminder', needs: 'session', call: { name: 'create_reminder', input: { title: 'New', at } }, done: async (result) => result.ok === true },
			{ name: 'create_reminder, about a Thing', needs: 'session', call: { name: 'create_reminder', input: { title: 'New', at, mode: 'assistant', newChatEachRun: true, relatedThingIds: [kept.note.id] } }, done: async (result) => result.ok === true },
			{ name: 'set_reminder_enabled', needs: 'session', call: { name: 'set_reminder_enabled', input: { id: reminder, enabled: false } }, done: async (result) => result.ok === true },
			{ name: 'send_notification', needs: 'session', call: { name: 'send_notification', input: { title: 'New' } }, done: async (result) => result.ok === true }
		];
	};
	const batches = <T,>(rows: T[], size = 6): T[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, index) => rows.slice(index * size, index * size + size));

	for (const { name, scopes, limits, app } of CASES) await t.test(name, async (t) => {
		const world = await start(), auth = app ? await connect(world.owner, scopes!) : scopes ? await mint(world.owner, scopes, limits) : world.owner;
		const things = !scopes || scopes.includes('things') || scopes.includes('account.things');
		const mayCreate = (things || scopes.includes('things.create')) && limits?.visibility !== 'public';
		const mayRead = things || scopes.includes('things.read') ? !limits?.sandboxReads && limits?.visibility !== 'public' : false;
		const mayChange = mayRead && things && !limits?.onlyCreatedThings;
		const direct = (await request(`/api/v1/things?id=${world.kept.note.id}`, 'GET', undefined, auth)).data.ok === true;
		assert.equal(direct, mayRead, 'what the token itself reads');
		// Lopu gives the answer of the direct route.
		const spare = await request('/api/v1/things', 'POST', { thingtime: ['data'], crystal: { title: 'spare' }, acl: ['tt:user'] }, world.owner);
		assert.equal(spare.status, 200, JSON.stringify(spare.data));
		const mayWrite = (await request('/api/v1/things', 'PATCH', { id: spare.data.thing.id, crystal: { title: 'changed' } }, auth)).status === 200;
		for (const rows of batches(reads(world))) {
			const results = await use(auth, rows.map(([, call]) => call));
			for (const [index, [row, , needs]] of rows.entries()) await t.test(row, () => assert.equal(seen(world.word)(results[index]), needs ? !scopes : mayRead, JSON.stringify(results[index]).slice(0, 500)));
		}
		await t.test('an attached Thing', async () => {
			const { status, text } = await turn(auth, { text: 'Hello', thingIds: [world.kept.note.id] });
			assert.equal(status === 200, mayRead, `${status} ${text.slice(0, 300)}`);
		});
		await t.test('what a new message starts with', async () => {
			// The owner's chat has a file, a saved read and personal instructions.
			const rule = `rule${randomUUID().replace(/-/g, '')}`, script = `script-${randomUUID()}`;
			const personal = await request('/api/v1/settings/lopu-prompt', 'POST', { scope: 'personal', revision: null, instructions: [{ id: 'one', text: rule, enabled: true }] }, world.owner);
			assert.equal(personal.status, 200, JSON.stringify(personal.data));
			model.scripts.set(script, [{ name: 'get_thing', input: { id: world.kept.note.id, path: '/title', offset: 0 } }]);
			const file = await world.upload('message'), opened = await turn(world.owner, { text: `Run ${script}`, attachmentIds: [file] });
			const chatId = opened.events.find(({ type }) => type === 'meta')?.chatId;
			assert.ok(chatId, opened.text);
			model.received.length = 0;
			const next = await turn(auth, { chatId, text: 'Hello' });
			const outside = limits?.sandboxReads || limits?.visibility === 'public' ? 404 : limits?.onlyCreatedThings ? 403 : null;
			assert.equal(next.status, outside ?? 200, next.text);
			if (outside) return assert.equal(model.received.length, 0);
			const messages = JSON.parse(model.received[0]).messages as Json[], last = JSON.stringify(messages.filter(({ role }) => role === 'user').at(-1)), system = JSON.stringify(messages.filter(({ role }) => role !== 'user' && role !== 'assistant'));
			assert.equal(last.includes(world.word), mayRead, 'the saved read');
			assert.equal(last.includes(file), !scopes, 'the file');
			assert.equal(system.includes(rule), !scopes, 'the personal instructions');
		});
		if (scopes) await t.test('a file sent with a message', async () => {
			const { status, text } = await turn(auth, { text: 'Hello', attachmentIds: [await world.upload('message')] });
			assert.equal(status, 403, text.slice(0, 300));
		});
		if (scopes) await t.test('a reply that goes on after the request', async () => {
			const requestId = randomUUID(), { status, text } = await send('/api/v1/lopu/chats/reply', 'POST', { requestId, text: 'Hello', management: 'server' }, { ...auth, 'X-Thingtime-Background-Id': requestId });
			assert.equal(status, 401, text.slice(0, 300));
		});
		for (const rows of batches(await changes(world))) {
			const results = await use(auth, rows.map(({ call }) => call));
			for (const [index, row] of rows.entries()) await t.test(row.name, async () => assert.equal(await row.done(results[index]), { create: mayCreate, copy: mayCreate && mayRead, change: mayChange, write: mayWrite, session: !scopes }[row.needs], JSON.stringify(results[index]).slice(0, 500)));
		}
	});

	await t.test('a Thing saved through Lopu belongs to the token that saved it', async () => {
		const world = await start(), auth = await mint(world.owner, [CHAT, 'things'], { onlyCreatedThings: true });
		const [made] = await use(auth, [{ name: 'create_thing', input: { title: 'New', type: 'note' } }]), id = made.data?.thing?.id;
		assert.ok(id, JSON.stringify(made));
		const change = (thing: string) => request('/api/v1/things', 'PATCH', { id: thing, crystal: { title: 'changed' } }, auth);
		assert.equal((await change(id)).status, 200);
		assert.equal((await change(world.kept.note.id)).status, 403);
	});
	await t.test('a token that ends during a reply', async () => {
		const world = await start(), auth = await mint(world.owner, [CHAT, 'things']), script = `script-${randomUUID()}`;
		const { data } = await request('/api/v1/tokens/self', 'GET', undefined, auth);
		model.scripts.set(script, [{ name: 'get_thing', input: { id: world.kept.note.id } }]);
		model.waiting.before = async () => assert.equal((await request('/api/v1/tokens/revoke', 'POST', { id: data.token.id }, world.owner)).status, 200);
		const { events } = await turn(auth, { text: `Run ${script}` }), result = events.find(({ type }) => type === 'tool_result');
		assert.ok(result, JSON.stringify(events).slice(0, 500));
		assert.equal(result.ok, false);
		assert.equal(JSON.stringify(events).includes(world.word), false);
	});

	await t.test('a request id of a note is refused', async () => {
		const world = await start();
		for (const auth of [world.owner, await mint(world.owner, [CHAT])]) {
			const { status, text } = await turn(auth, { requestId: 'note:x', text: 'Hello' });
			assert.equal(status, 400, text.slice(0, 300));
		}
	});
	await t.test('voice', async (t) => {
		const world = await start(), auth = await mint(world.owner, ['lopu.voice']);
		await t.test('a transcript is saved, and nothing else is read', async () => {
			const { status, text } = await send('/api/v1/lopu/voice/reply', 'POST', { transcribeMode: true, transcript: 'Hello', sessionId: randomUUID() }, auth);
			assert.equal(status, 200, text);
			assert.equal(text.includes(world.word), false);
		});
		await t.test('it opens no chat', async () => assert.notEqual((await turn(auth, { text: 'Hello' })).status, 200));
	});
});
