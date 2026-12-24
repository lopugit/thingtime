import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { waitToRetry } from '../../../tests/waitToRetry';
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
	const capture = (role: string) => async (chatId: string, text: string) => {
		await post('/api/v1/lopu/voice/capture', { ownerId, sessionId: randomUUID(), eventId: randomUUID(), chatId, role, text }, await mint(owner, [VOICE]));
	};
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
			const { status, text } = await send('/api/v1/lopu/voice/reply', 'POST', { transcribeMode: true, chatId, transcript, sessionId: randomUUID(), requestId: randomUUID() }, await mint(owner, [VOICE]));
			assert.ok(status === 200 && !text.includes('"error"'), text);
		}
	};

	for (const mode of ['full', 'ask']) for (const [name, write] of Object.entries(WRITERS)) await t.test(`${name}, ${mode} access`, async () => {
		const chatId = await newChat(mode), changed = await note(), read = await note();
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

	await t.test('the credential itself is not part of any answer', async () => {
		const auth = await mint(owner, [CHAT, 'things.read']), opened = await turn(auth, { text: 'Hello' }), chatId = opened.events.find(({ type }) => type === 'meta')!.chatId, [row] = await messages(chatId);
		for (const path of [`chats/messages?chatId=${chatId}`, 'lopu/chats', `things?id=${row.id}`, `things?id=${chatId}`]) for (const who of [owner, auth]) {
			const { text } = await send(`/api/v1/${path}`, 'GET', undefined, who);
			assert.equal(/writtenBy|token:/.test(text), false, `${path} ${text.slice(0, 300)}`);
		}
	});
});
