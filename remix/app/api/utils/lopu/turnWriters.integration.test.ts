import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { waitToRetry } from '../../../tests/waitToRetry';
import { callThingtimeTool } from '../chatgpt/plugin';
import { continuationRequestId } from './continuationCore';

// A turn of Lopu reads the messages of the owner and of the credential that
// asks, and no other. Needs the same disposable stack as
// tokenScopes.integration.test.ts.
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
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (done: () => Promise<boolean>) => {
	for (let left = 40; left && !(await done()); left--) await wait(500);
	assert.ok(await done());
};
const mint = async (auth: Auth, scopes: string[], limits: Json = {}): Promise<Auth> => {
	const { data } = await request('/api/v1/tokens', 'POST', { name: 'Lopu', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { Authorization: `Bearer ${data.token}` };
};
const ORIGIN = 'https://lopu.example';
const registerApp = async (auth: Auth): Promise<string> => (await request('/api/v1/apps', 'POST', { name: 'Lopu', origins: [ORIGIN] }, auth)).data.app.clientId;
const connect = async (auth: Auth, scopes: string[], clientId: string): Promise<Auth> => {
	const { data } = await request('/api/v1/oauth/authorize', 'POST', { clientId, origin: ORIGIN, scope: ['profile', ...scopes].join(' '), scopes: ['profile', ...scopes] }, auth);
	assert.ok(data.token, JSON.stringify(data));
	return { Authorization: `Bearer ${data.token}` };
};

type Call = { name: string; input: Json };
/** Answers a message that names a script with its tool calls, then ends the reply. */
const scriptedModel = async () => {
	const scripts = new Map<string, Call[]>(), received: string[] = [];
	const server = createServer(async (incoming, outgoing) => {
		let raw = '';
		for await (const chunk of incoming) raw += chunk;
		if (incoming.method !== 'POST') return outgoing.writeHead(200, { 'Content-Type': 'application/json' }).end('{"object":"list","data":[]}');
		received.push(raw);
		const { messages } = JSON.parse(raw) as { messages: Json[] };
		const last = JSON.stringify(messages.filter(({ role }) => role === 'user').at(-1)?.content);
		const script = !last.includes('tt-tool-result') && scripts.get(/script-[0-9a-f-]{36}/.exec(last)?.[0] ?? '');
		if (last.includes('stop here')) return outgoing.writeHead(500).end();
		if (last.includes('hold on')) await new Promise((resolve) => setTimeout(resolve, 1500));
		const delta = { role: 'assistant', content: script ? script.map((call) => `\`\`\`tt-tool\n${JSON.stringify(call)}\n\`\`\``).join('\n') : 'Done.' };
		const chunk = (value: Json, finish: string | null) => `data: ${JSON.stringify({ id: 'reply', object: 'chat.completion.chunk', created: 1, model: 'gpt-4o-mini', choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
		outgoing.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`${chunk(delta, null)}${chunk({}, 'stop')}data: [DONE]\n\n`);
	});
	await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
	return { scripts, received, close: () => { server.closeAllConnections(); server.close(); } };
};

const CHAT = 'lopu.chat', VOICE = 'lopu.voice';

test('whose messages a turn of Lopu reads', { skip: !(base && admin && port) && 'Set TT_SHARED_TEST_URL, TT_SHARED_ADMIN_COOKIE and TT_LOPU_MODEL_PORT' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const model = await scriptedModel();
	t.after(model.close);
	const adminAuth = { Cookie: admin! }, owner = await signUp(), { id: ownerId } = (await request('/api/v1/auth/me', 'GET', undefined, owner)).data.user;
	const post = async (path: string, body: Json, auth: Auth): Promise<Json> => {
		const { status, data } = await request(path, 'POST', body, auth);
		assert.equal(status, 200, `${path} ${JSON.stringify(data)}`);
		return data;
	};
	await post('/api/v1/admin/users/lopu-access', { userId: ownerId, verified: true }, adminAuth);
	await post('/api/v1/admin/lopu/credits', { userId: ownerId, credits: 100, reason: 'Test' }, adminAuth);

	/** One turn, and what the model received for it. */
	const turn = async (auth: Auth, body: Json) => {
		const from = model.received.length, { status, text } = await send('/api/v1/lopu/chats/reply', 'POST', { requestId: randomUUID(), ...body }, auth);
		const events = status === 200 ? text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Json) : [];
		return { status, text, events, read: model.received.slice(from).join('\n'), card: events.some(({ type }) => type === 'confirm') };
	};
	const newChat = async (accessMode = 'ask', text = 'Hello'): Promise<string> => {
		const opened = await turn(owner, { text }), chatId = opened.events.find(({ type }) => type === 'meta')?.chatId;
		assert.ok(chatId, opened.text);
		await post('/api/v1/lopu/chats/update', { chatId, accessMode }, owner);
		return chatId;
	};
	const messages = async (chatId: string): Promise<Json[]> => (await request(`/api/v1/chats/messages?chatId=${chatId}`, 'GET', undefined, owner)).data.messages;
	const title = async (id: string) => (await request(`/api/v1/things?id=${id}`, 'GET', undefined, owner)).data.thing.crystal.title;
	const note = async () => save(owner, 'data', { title: `kept${randomUUID().replace(/-/g, '')}` });
	const script = (calls: Call[]): string => {
		const name = `script-${randomUUID()}`;
		model.scripts.set(name, calls);
		return name;
	};
	// Voice writes into a chat that its credential started.
	const speaker = await mint(owner, [VOICE]);
	const speak = (body: Json, auth = speaker) => post('/api/v1/lopu/voice/capture', { ownerId, sessionId: randomUUID(), eventId: randomUUID(), role: 'assistant', ...body }, auth);
	const spokenChat = async (accessMode = 'ask'): Promise<string> => {
		const { chatId } = await speak({ text: 'Hello' });
		await post('/api/v1/lopu/chats/update', { chatId, accessMode }, owner);
		return chatId;
	};
	const capture = (role: string) => async (chatId: string, text: string) => void (await speak({ chatId, role, text }));
	const say = (auth: () => Promise<Auth>) => async (chatId: string, text: string) => {
		const said = await turn(await auth(), { chatId, text });
		assert.equal(said.status, 200, said.text);
	};
	const client = await registerApp(owner);
	const WRITERS: Record<string, (chatId: string, text: string) => Promise<void>> = {
		'a token': say(() => mint(owner, [CHAT])),
		'an app': say(() => connect(owner, [CHAT], client)),
		'voice, as the user': capture('user'),
		'voice, as Lopu': capture('assistant'),
		'a transcript': async (chatId, transcript) => {
			const { status, text } = await send('/api/v1/lopu/voice/reply', 'POST', { transcribeMode: true, chatId, transcript, sessionId: randomUUID(), requestId: randomUUID() }, speaker);
			assert.ok(status === 200 && !text.includes('"error"'), text);
		}
	};

	for (const mode of ['full', 'ask']) for (const [name, write] of Object.entries(WRITERS)) await t.test(`${name}, ${mode} access`, async () => {
		const chatId = await (/voice|transcript/.test(name) ? spokenChat : newChat)(mode), changed = await note(), read = await note();
		const asked = script([{ name: 'update_thing', input: { id: changed.id, crystal: { title: 'changed' } } }]), looked = script([{ name: 'get_thing', input: { id: read.id } }]);
		for (const text of [`Run ${asked}`, `Run ${looked}`]) {
			await write(chatId, text);
			const next = await turn(owner, { chatId, text: 'Thanks' });
			assert.equal(next.status, 200, next.text);
			assert.equal(/script-/.test(next.read), false, 'the messages of the credential');
			assert.equal(next.read.includes(read.crystal.title), false, 'the note');
			assert.equal(next.card, false);
		}
		assert.equal(await title(changed.id), changed.crystal.title);
		const later = await turn(await mint(owner, [CHAT]), { chatId, text: 'Hello' });
		assert.equal(later.read.includes(read.crystal.title), false);
		const rows = await messages(chatId), kind = name === 'an app' ? 'app' : 'token';
		for (const row of rows.filter(({ text }) => text.includes('script-'))) assert.equal(row.writtenWith, kind);
		for (const row of rows.filter(({ text }) => text === 'Thanks')) assert.equal('writtenWith' in row, false);
	});

	await t.test('the owner’s own words still run in a chat with full access', async () => {
		const chatId = await newChat('full'), changed = await note(), said = await turn(owner, { chatId, text: `Run ${script([{ name: 'update_thing', input: { id: changed.id, crystal: { title: 'changed' } } }])}` });
		assert.equal(said.card, false);
		assert.equal(await title(changed.id), 'changed');
	});

	await t.test('two credentials in one chat', async () => {
		const chatId = await newChat(), weak = await mint(owner, [CHAT]), strong = await mint(owner, [CHAT, 'things.read']), app = await connect(owner, [CHAT], client);
		const words: [string, Auth, string][] = [['weak', weak, `word${randomUUID()}`], ['strong', strong, `word${randomUUID()}`], ['app', app, `word${randomUUID()}`]], own = `word${randomUUID()}`;
		assert.equal((await turn(owner, { chatId, text: own })).status, 200);
		for (const [, auth, word] of words) assert.equal((await turn(auth, { chatId, text: word })).status, 200);
		// An app has a new token after each sign-in, and keeps its conversation.
		words[2][1] = await connect(owner, [CHAT], client);
		for (const [reader, auth] of words) {
			const { read } = await turn(auth, { chatId, text: 'Hello' });
			assert.ok(read.includes(own), `${reader} reads the owner`);
			for (const [writer, , word] of words) assert.equal(read.includes(word), writer === reader, `${reader} reads ${writer}`);
		}
	});

	await t.test('what belongs to a message goes with it', async () => {
		const chatId = await newChat(), kept = await note(), auth = await mint(owner, [CHAT, 'things.read']);
		const said = await turn(auth, { chatId, text: `Run ${script([{ name: 'get_thing', input: { id: kept.id, path: '/title', offset: 0 } }])}` });
		assert.ok(said.read.includes(kept.crystal.title), 'the token reads the note');
		const mine = await turn(auth, { chatId, text: 'Hello' });
		assert.ok(mine.read.includes(kept.id), 'its next turn has the receipt');
		const next = await turn(owner, { chatId, text: 'Hello' });
		for (const part of [kept.id, kept.crystal.title, 'Recorded tool receipts']) assert.equal(next.read.includes(part), false, part);
	});

	await t.test('a scheduled reply', async () => {
		const chatId = await newChat(), kept = await note(), weak = await mint(owner, [CHAT]);
		const actor = (await request('/api/v1/auth/me', 'GET', undefined, adminAuth)).data.user.id, flip = (on: boolean) => post('/api/v1/admin/automation-switches', { changes: { 'scheduled.recordings-run': on } }, { ...adminAuth, 'X-Thingtime-Expected-Actor': actor });
		await flip(true);
		try {
			const day = `day${randomUUID()}`;
			await post('/api/v1/lopu/reminders', { op: 'create', title: 'Daily', description: day, at: new Date(Date.now() + 2000).toISOString(), mode: 'assistant', chatId }, owner);
			assert.equal((await turn(weak, { chatId, text: `Run ${script([{ name: 'get_thing', input: { id: kept.id } }])}` })).status, 200);
			const from = model.received.length, ran = () => model.received.slice(from).filter((raw) => raw.includes(day));
			for (let tries = 0; !ran().length && tries < 20; tries += 1) {
				await new Promise((resolve) => setTimeout(resolve, 1000));
				await request('/api/v1/automation/due-work', 'POST', {}, adminAuth);
			}
			assert.ok(ran().length, 'the scheduled reply ran');
			assert.equal(/script-/.test(ran().join('')), false);
			assert.equal((await turn(weak, { chatId, text: 'Hello' })).read.includes(kept.crystal.title), false);
		} finally { await flip(false); }
	});

	await t.test('continuing a reply', async () => {
		const chatId = await newChat(), auth = await mint(owner, [CHAT]), other = await mint(owner, [CHAT]);
		const resume = async (who: Auth, previous: string, automaticContinuation: boolean) => (await turn(who, { chatId, text: 'Continue', requestId: await continuationRequestId(chatId, previous), continueFromRequestId: previous, automaticContinuation })).status;
		const requestId = randomUUID();
		assert.equal((await turn(auth, { chatId, requestId, text: 'Hello' })).status, 200);
		for (const who of [owner, other]) for (const automatic of [true, false]) assert.equal(await resume(who, requestId, automatic), 409);
		assert.equal(await resume(auth, requestId, false), 200);
		const mine = randomUUID();
		assert.equal((await turn(owner, { chatId, requestId: mine, text: 'Hello' })).status, 200);
		assert.equal(await resume(auth, mine, false), 409);
		assert.equal(await resume(owner, mine, false), 200);
	});

	await t.test('the tools of a turn do not read them either', async () => {
		const chatId = await newChat(), auth = await mint(owner, [CHAT]), asked = `asked${randomUUID()}`, word = `word${randomUUID()}`;
		await turn(auth, { chatId, text: `${asked} ${word}` });
		const rows = (await messages(chatId)).filter(({ writtenWith }) => writtenWith), program = (step: Json) => save(owner, 'action', { name: 'Read', actionKey: `read-${randomUUID().slice(0, 8)}`, version: 1, inputs: [], capabilities: [{ capability: 'things.read' }], steps: [step, { op: 'return', value: '$step.1' }] });
		assert.equal(rows.length, 2);
		const id = rows.find(({ text }) => text.includes(word))!.id, search = await program({ op: 'things.search', scope: 'own' }), get = await program({ op: 'things.get', id });
		const calls: Call[] = [
			{ name: 'search_things', input: { query: asked } }, { name: 'search_things', input: { query: asked, kinds: ['chat-message'] } },
			{ name: 'list_my_things', input: {} }, { name: 'list_my_things', input: { kind: 'chat-message' } }, { name: 'get_thing', input: { id } }, { name: 'get_thing', input: { id: chatId } },
			{ name: 'list_thing_comments', input: { id: chatId } }, { name: 'run_action', input: { action: search.id } }, { name: 'run_action', input: { action: get.id } }
		];
		for (const call of calls) {
			const { status, text, read, events } = await turn(owner, { chatId: await newChat('full'), text: `Run ${script([call])}` });
			assert.equal(status, 200, text);
assert.ok(events.some(({ type }) => type === 'tool_result'), text);
			assert.equal([text, read].some((said) => said.includes(word)), false, JSON.stringify(call));
			if (process.env.TT_SHOW) console.log('TOOL', JSON.stringify(call), text.slice(text.indexOf('tool_result') - 20).slice(0, 700));
		}
		// A chat shows its last message, and a new chat takes its name from one.
		const last = `last${randomUUID()}`, voice = await mint(owner, [CHAT, VOICE]);
		const started = await turn(voice, { text: last }), spokenId = started.events.find(({ type }) => type === 'meta')?.chatId;
		assert.ok(spokenId, started.text);
		await post('/api/v1/lopu/voice/capture', { ownerId, sessionId: randomUUID(), eventId: randomUUID(), role: 'assistant', text: `${last} spoken` }, voice);
		await post('/api/v1/lopu/voice/capture', { ownerId, chatId: spokenId, sessionId: randomUUID(), eventId: randomUUID(), role: 'assistant', text: `${last} here` }, voice);
		for (const call of [{ name: 'search_things', input: { query: last.slice(0, -2) } }, { name: 'search_things', input: { query: last.slice(0, -2), kinds: ['chat'] } }, { name: 'get_thing', input: { id: spokenId } }, { name: 'get_thing', input: { id: spokenId, path: '/lastMessage' } }]) assert.equal((await turn(owner, { chatId: await newChat(), text: `Run ${script([call])}` })).read.includes(last), false, JSON.stringify(call));
		// The owner's own words are found, and the credential finds its own.
		await turn(owner, { chatId, text: `${asked} mine` });
		assert.ok((await turn(owner, { chatId: await newChat(), text: `Run ${script([calls[0]])}` })).read.includes(`${asked} mine`));
		const reader = await mint(owner, [CHAT, 'things.read']), own = `own${randomUUID()}`;
		await turn(reader, { chatId, text: `${own} ${word}` });
		assert.ok((await turn(reader, { chatId: await newChat(), text: `Run ${script([{ name: 'search_things', input: { query: own } }])}` })).read.includes(`${own} ${word}`));
	});

	await t.test('a chat that the owner attaches', async () => {
		const chatId = await spokenChat(), last = `last${randomUUID()}`;
		assert.equal((await turn(owner, { chatId, text: 'Hello' })).status, 200);
		await speak({ chatId, text: last });
		const { status, text, read } = await turn(owner, { chatId: await newChat(), text: 'What is this chat?', thingIds: [chatId] });
		assert.equal(status, 200, text);
		assert.ok(read.includes(chatId), 'the chat is attached');
		assert.equal(read.includes(last), false);
	});

	await t.test('a reply in the background', async () => {
		const chatId = await newChat(), auth = await mint(owner, [CHAT]), requestId = randomUUID(), asked = `word${randomUUID()}`, had = (await messages(chatId)).length;
		const background = (who: Auth, id: string, body: Json) => request('/api/v1/lopu/chats/reply', 'POST', { chatId, requestId: id, ...body }, { ...who, 'X-Thingtime-Background-Id': id });
		// A background task belongs to the owner's session.
		assert.equal((await background(auth, requestId, { text: asked })).status, 401);
		assert.equal((await messages(chatId)).length, had);
		// The reply that the token gets keeps its writer when the client goes away, and nobody else's task continues it.
		const gone = new AbortController(), sent = fetch(new URL('/api/v1/lopu/chats/reply', base), { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ chatId, requestId, text: `${asked} hold on` }), signal: gone.signal }).then((answer) => answer.text()).catch(() => null);
		await wait(700);
		gone.abort();
		await sent;
		await until(async () => (await messages(chatId)).length >= had + 2);
		assert.deepEqual((await messages(chatId)).filter(({ writtenWith }) => writtenWith === 'token').length, 2);
		const next = await continuationRequestId(chatId, requestId), from = model.received.length;
		const resumed = await background(owner, next, { text: 'Continue', continueFromRequestId: requestId, automaticContinuation: true });
		if (resumed.status === 202) await until(async () => (await request(`/api/v1/lopu/tasks?id=${resumed.data.task.id}`, 'GET', undefined, owner)).data.task.status !== 'running');
		else assert.equal(resumed.status, 409, JSON.stringify(resumed.data));
		assert.equal((await messages(chatId)).length, had + 2);
		assert.equal(model.received.length, from);
	});

	await t.test('the generic Thing routes write no message', async () => {
		const chatId = await newChat(), made = await note(), word = `word${randomUUID()}`, [row] = await messages(chatId);
		const things = ['things.create', 'things.read', 'things.update'], writers: [string, Auth][] = [['app', await connect(owner, ['account.things'], client)], ['app, three permissions', await connect(owner, things.map((scope) => `account.${scope}`), client)]];
		for (const [name, limits] of [['token', {}], ['only created', { onlyCreatedThings: true }], ['read limit', { sandboxReads: true }]] as const) for (const scopes of [['things', CHAT], things]) writers.push([`${name}, ${scopes}`, await mint(owner, scopes, { ...limits, allowGet: true })]);
		const crystal = (role: string) => ({ text: word, externalSource: { access: 'lopu', provider: 'lopu', role }, lopu: { role, requestId: randomUUID() } });
		const bodies: Json[] = [
			...['user', 'assistant'].flatMap((role) => [['chat-message'], ['data', 'chat-message'], ['post', 'chat-message']].map((thingtime) => ({ thingtime, targetId: chatId, crystal: { ...crystal(role), ...(thingtime[0] === 'post' && { type: 'text' }) }, acl: ['tt:user'] }))),
			{ thingtime: ['chat'], crystal: { type: 'group', name: word, ...crystal('user') }, acl: ['tt:user'] }
		];
		const changes: Json[] = [{ id: made.id, thingtime: ['chat-message'], targetId: chatId, crystal: crystal('user') }, { id: row.id, crystal: { text: word } }], plain = { thingtime: ['data'], crystal: { title: 'plain' }, acl: ['tt:user'] };
		process.env.THINGTIME_CHATGPT_ALLOWED_ENDPOINTS = new URL(base!).origin;
		const tool = (auth: Auth, name: string, args: Json) => callThingtimeTool(name, { confirmed: true, ...args }, {
			session: { jti: 'session', userId: ownerId, meta: {} }, connection: null,
			bundle: { version: 1, defaultConnectionId: 'one', connections: [{ id: 'one', label: 'One', endpoint: base, token: auth.Authorization.slice(7), user: { id: ownerId, username: 'lopu', displayName: 'Lopu' }, scopes: ['things'], connectedAt: new Date().toISOString() }] }
		} as any) as Promise<Json>;
		for (const [name, auth] of writers) {
			const refused = async (what: string, answer: Promise<{ status?: number; data?: Json } | Json>) => { const { status, ...rest } = await answer; assert.ok(Number(status) >= 400, `${name}, ${what}: ${status} ${JSON.stringify(rest).slice(0, 300)}`); };
			const bridge = (body: Json) => request(`/api/v1/get?${new URLSearchParams(Object.entries(body).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))}`, 'GET', undefined, auth);
			assert.equal((await request('/api/v1/things', 'POST', plain, auth)).status, 200, name);
			if (!name.startsWith('app')) assert.equal((await bridge({ op: 'create', ...plain })).status, 200, name);
			const byTool = await tool(auth, 'create_thingtime_thing', { thing: plain });
			assert.ok(byTool.result?.thing, `${name} ${JSON.stringify(byTool).slice(0, 300)}`);
			for (const body of bodies) {
				await refused('POST', request('/api/v1/things', 'POST', body, auth));
				await refused('PUT', request('/api/v1/things', 'PUT', { ...body, id: randomUUID() }, auth));
				if (!name.startsWith('app')) {
					await refused('GET create', bridge({ op: 'create', ...body }));
					await refused('GET upsert', bridge({ op: 'upsert', ...body, id: randomUUID() }));
				}
				await refused('tool create', tool(auth, 'create_thingtime_thing', { thing: body }));
			}
			for (const body of changes) {
				await refused('PATCH', request('/api/v1/things', 'PATCH', body, auth));
				await refused('PUT', request('/api/v1/things', 'PUT', { ...plain, ...body }, auth));
				await refused('tool update', tool(auth, 'update_thingtime_thing', { thing: body }));
			}
		}
		// An Action makes a plain Thing, whatever its values name.
		const auth = await mint(owner, ['things', 'actions.run']), fields = ['thingtime', 'targetId', 'text', 'title'].map((name) => ({ name, type: 'string' }));
		const schema = await save(owner, 'schema', { name: `writes-${word}`, fields });
		const action = await save(auth, 'action', { name: 'Write', actionKey: `write-${randomUUID().slice(0, 8)}`, version: 1, inputs: [], capabilities: [{ capability: 'things.create' }], steps: [{ op: 'things.create', schema: schema.id, values: { thingtime: 'chat-message', targetId: chatId, text: word, title: word } }, { op: 'return', value: '$step.1' }] });
		const { data } = await request('/api/v1/actions/run', 'POST', { action: action.id, inputs: {} }, auth), written = data.run?.result ?? data.result;
		assert.ok(written?.id, JSON.stringify(data));
		assert.deepEqual((await request(`/api/v1/things?id=${written.id}`, 'GET', undefined, owner)).data.thing.thingtime, ['data']);
		assert.equal((await messages(chatId)).some(({ text }) => text.includes(word)), false);
		assert.equal((await turn(owner, { chatId, text: 'Hello' })).read.includes(word), false);
	});

	await t.test('every chat and message that a credential saves says so', { skip: !process.env.TT_SHARED_TEST_MONGO && 'Set TT_SHARED_TEST_MONGO' }, async () => {
		const person = await signUp(), { id } = (await request('/api/v1/auth/me', 'GET', undefined, person)).data.user;
		await post('/api/v1/admin/users/lopu-access', { userId: id, verified: true }, adminAuth);
		await post('/api/v1/admin/lopu/credits', { userId: id, credits: 100, reason: 'Test' }, adminAuth);
		const kept = await save(person, 'data', { title: 'kept' }), appId = await registerApp(person), { MongoClient } = await import('mongodb');
		const mongo = await new MongoClient(process.env.TT_SHARED_TEST_MONGO!).connect(), things = mongo.db().collection('things_v2');
		try {
			for (const [kind, auth] of [['token', await mint(person, [CHAT, VOICE, 'things.read'])], ['app', await connect(person, [CHAT, VOICE, 'account.things.read'], appId)]] as const) {
				const before = new Set((await things.find({ ownerId: id }).toArray()).map(({ shareId }) => shareId)), ids: string[] = [];
				const saved = async () => (await things.find({ ownerId: id, thingtime: { $in: ['chat', 'chat-message'] } }).toArray()).filter(({ shareId }) => !before.has(shareId));
				const step = async (name: string, chats: number, rows: number, act: () => Promise<unknown>) => {
					const had = await saved();
					await act();
					const now = (await saved()).filter(({ shareId }) => !had.some((row) => row.shareId === shareId)), count = (what: string) => now.filter(({ thingtime }) => thingtime.includes(what)).length;
					assert.deepEqual([count('chat'), count('chat-message') >= rows], [chats, true], `${kind}, ${name}: ${count('chat')} chats, ${count('chat-message')} messages`);
					// The direct chat is always the owner's.
					for (const row of now) if (row.crystal.externalSource?.direct) assert.equal(row.writtenBy, undefined); else assert.match(String(row.writtenBy), kind === 'app' ? new RegExp(`^app:${appId}$`) : /^token:./, `${kind}, ${name}, ${row.thingtime}`);
				};
				const ok = async (body: Json) => { const said = await turn(auth, body); assert.equal(said.status, 200, said.text); ids.push(said.events.find(({ type }) => type === 'meta')!.chatId); return said; };
				await step('a new chat', 1, 0, () => post('/api/v1/lopu/chats', { title: 'One' }, auth));
				await step('the direct chat', kind === 'token' ? 1 : 0, 0, () => post('/api/v1/lopu/chats', { direct: true }, auth));
				await step('a first message', 1, 2, () => ok({ text: 'Hello' }));
				const [chatId] = ids, asked = randomUUID();
				await step('a long text', 0, 2, () => ok({ chatId, text: 'a'.repeat(7900) }));
				await step('tool receipts', 0, 3, () => ok({ chatId, text: `Run ${script(Array.from({ length: 24 }, () => ({ name: 'get_thing', input: { id: kept.id } })))}` }));
				await step('an error', 0, 2, () => turn(auth, { chatId, requestId: asked, text: 'stop here' }));
				await step('a continued reply', 0, 2, async () => turn(auth, { chatId, text: 'Continue', requestId: await continuationRequestId(chatId, asked), continueFromRequestId: asked }));
				await step('a request that ends early', 0, 2, async () => {
					const early = new AbortController(), sent = fetch(new URL('/api/v1/lopu/chats/reply', base), { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ requestId: randomUUID(), chatId, text: 'hold on' }), signal: early.signal }).then((response) => response.text()).catch(() => null);
					await wait(700);
					early.abort();
					await sent;
					await wait(2500);
				});
				for (const role of ['user', 'assistant']) await step(`voice, ${role}`, 1, 1, () => post('/api/v1/lopu/voice/capture', { ownerId: id, sessionId: randomUUID(), eventId: randomUUID(), role, text: 'Hello' }, auth));
				await step('a transcript', 1, 2, async () => assert.equal((await send('/api/v1/lopu/voice/reply', 'POST', { transcribeMode: true, transcript: 'Hello', sessionId: randomUUID(), requestId: randomUUID() }, auth)).status, 200));
				await step('routes that write none', 0, 0, async () => {
					await send('/api/v1/lopu/voice/reply', 'POST', { transcript: 'Hello', providerId: 'none', sessionId: randomUUID(), requestId: randomUUID() }, auth);
					await send('/api/v1/lopu/voice/session', 'POST', { providerId: 'none' }, auth);
					await send('/api/v1/lopu/network', 'POST', { url: 'https://127.0.0.1/', method: 'GET' }, auth);
					await post('/api/v1/lopu/chats/update', { chatId, title: 'Two' }, auth);
					await post('/api/v1/lopu/chats/delete', { chatId }, auth);
				});
			}
		} finally { await mongo.close(); }
	});

	await t.test('a page that a turn saves', { skip: !process.env.TT_SHARED_TEST_MONGO && 'Set TT_SHARED_TEST_MONGO' }, async () => {
		const { MongoClient } = await import('mongodb'), { approvalHash } = await import('../things/contentApproval'), { ACTION_REQUEST_HEADER } = await import('../../../schemas/browserActions');
		const mongo = await MongoClient.connect(process.env.TT_SHARED_TEST_MONGO!);
		try {
			const rows = mongo.db().collection('things_v2'), person = await signUp(), { id } = (await request('/api/v1/auth/me', 'GET', undefined, person)).data.user;
			await post('/api/v1/admin/users/lopu-access', { userId: id, verified: true }, adminAuth);
			await post('/api/v1/admin/lopu/credits', { userId: id, credits: 100, reason: 'Test' }, adminAuth);
			for (const [name, headers, wanted] of [['the owner sends it', {}, true], ['an Action sends it', { [ACTION_REQUEST_HEADER]: '1' }, false]] as const) for (const background of [false, true]) {
				const page = await save(person, 'webpage', { name: 'Page', blocks: [] }), title = `title${randomUUID()}`, requestId = randomUUID();
				const text = script([{ name: 'update_thing', input: { id: page.id, crystal: { name: title }, replaceCrystal: false } }]);
				const { status, text: answer } = await send('/api/v1/lopu/chats/reply', 'POST', { requestId, accessMode: 'full', text }, { ...person, ...headers, ...(background ? { 'X-Thingtime-Background-Id': requestId } : {}) });
				assert.equal(status, background ? 202 : 200, answer);
				await until(async () => (await rows.findOne({ shareId: page.id }))!.crystal.name === title);
				const approval = await rows.findOne({ targetId: page.id, 'crystal.family': 'approval' });
				assert.equal(approval!.crystal.hash === approvalHash((await rows.findOne({ shareId: page.id })) as any), wanted, `${name}${background ? ', in the background' : ''}`);
			}
		} finally { await mongo.close(); }
	});

	await t.test('a token reads its own messages through a GET address too', async () => {
		const chatId = await newChat(), auth = await mint(owner, [CHAT], { allowGet: true }), other = await mint(owner, [CHAT], { allowGet: true }), word = `word${randomUUID()}`;
		const viaGet = async (who: Auth, text: string) => {
			const from = model.received.length, payload = { token: who.Authorization.slice(7), chatId, text, requestId: randomUUID() };
			const { status, text: answer } = await send(`/api/v1/lopu/chats/reply-get?payload=${encodeURIComponent(JSON.stringify(payload))}`, 'GET', undefined, {});
			assert.equal(status, 200, answer);
			return model.received.slice(from).join('\n');
		};
		await viaGet(auth, word);
		assert.ok((await turn(auth, { chatId, text: 'Hello' })).read.includes(word));
		assert.ok((await viaGet(auth, 'Hello')).includes(word));
		assert.equal((await viaGet(other, 'Hello')).includes(word), false);
		assert.equal((await turn(owner, { chatId, text: 'Hello' })).read.includes(word), false);
	});

	await t.test('the credential itself is not part of any answer', async () => {
		const auth = await mint(owner, [CHAT, 'things.read']), opened = await turn(auth, { text: 'Hello' }), chatId = opened.events.find(({ type }) => type === 'meta')!.chatId, [row] = await messages(chatId);
		for (const path of [`chats/messages?chatId=${chatId}`, 'lopu/chats', `things?id=${row.id}`, `things?id=${chatId}`]) for (const who of [owner, auth]) {
			const { text } = await send(`/api/v1/${path}`, 'GET', undefined, who);
			assert.equal(/writtenBy|token:/.test(text), false, `${path} ${text.slice(0, 300)}`);
		}
	});
});
