import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { waitToRetry } from '../../../tests/waitToRetry';
import { callThingtimeTool } from '../chatgpt/plugin';
import { lopuDirectChatId } from '../messenger/lopuChats';
import { recordingControlDoc, recordingId, recordingStateBlob } from './recordingsStore';

// A credential reaches a conversation or a recording only with its scope and
// inside its own limits. Needs the same disposable stack as
// tokenScopes.integration.test.ts, with TT_SHARED_TEST_MONGO.
const base = process.env.TT_SHARED_TEST_URL, admin = process.env.TT_SHARED_ADMIN_COOKIE, port = Number(process.env.TT_LOPU_MODEL_PORT), mongoUrl = process.env.TT_SHARED_TEST_MONGO;
type Json = Record<string, any>;
type Auth = Record<string, string>;
type Call = { name: string; input: Json };

const send = async (path: string, method: string, body: Json | undefined, auth: Auth): Promise<{ status: number; text: string }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, text };
		await waitToRetry(response);
	}
};
const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json; text: string }> => {
	const { status, text } = await send(path, method, body, auth);
	return { status, text, data: text.startsWith('{') ? JSON.parse(text) : {} };
};
const post = async (path: string, body: Json, auth: Auth): Promise<Json> => {
	const { status, data } = await request(path, 'POST', body, auth);
	assert.ok(status === 200 || status === 201, `${path} ${status} ${data.error}`);
	return data;
};
const signUp = async (): Promise<Auth & { id: string; username: string }> => {
	const username = `lopu${randomUUID().replace(/-/g, '').slice(0, 14)}`;
	const response = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
	if (response.status === 429) return waitToRetry(response).then(signUp);
	assert.equal(response.ok, true, `sign-up ${response.status}`);
	const auth = { Cookie: response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') };
	return { ...auth, id: (await request('/api/v1/auth/me', 'GET', undefined, auth)).data.user.id, username };
};
const mint = async ({ Cookie }: Auth, scopes: string[], limits: Json = {}): Promise<Auth> => ({
	Authorization: `Bearer ${(await post('/api/v1/tokens', { name: 'Lopu', scopes, expiresInMs: 3_600_000, visibility: 'all', onlyCreatedThings: false, sandboxReads: false, ...limits }, { Cookie })).token}`
});
const ORIGIN = 'https://lopu.example';
const apps = new Map<string, string>();
const connect = async ({ Cookie }: Auth, scopes: string[]): Promise<Auth> => {
	const clientId = apps.get(Cookie) ?? (await post('/api/v1/apps', { name: 'Lopu', origins: [ORIGIN] }, { Cookie })).app.clientId;
	apps.set(Cookie, clientId);
	return { Authorization: `Bearer ${(await post('/api/v1/oauth/authorize', { clientId, origin: ORIGIN, scope: ['profile', ...scopes].join(' '), scopes: ['profile', ...scopes] }, { Cookie })).token}` };
};
const word = (name = 'word') => `${name}${randomUUID().replace(/-/g, '')}`;

/** Answers a message that names a script with its tool calls, then ends the reply. */
const scriptedModel = async () => {
	const scripts = new Map<string, Call[]>(), received: string[] = [];
	const server = createServer(async (incoming, outgoing) => {
		let raw = '';
		for await (const chunk of incoming) raw += chunk;
		if (incoming.method !== 'POST') return outgoing.writeHead(200, { 'Content-Type': 'application/json' }).end('{"object":"list","data":[]}');
		received.push(raw);
		const last = JSON.stringify((JSON.parse(raw).messages as Json[]).filter(({ role }) => role === 'user').at(-1)?.content);
		const script = !last.includes('tt-tool-result') && scripts.get(/script-[0-9a-f-]{36}/.exec(last)?.[0] ?? '');
		const chunk = (delta: Json, finish: string | null) => `data: ${JSON.stringify({ id: 'reply', object: 'chat.completion.chunk', created: 1, model: 'gpt-4o-mini', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
		const content = script ? script.map((call) => `\`\`\`tt-tool\n${JSON.stringify(call)}\n\`\`\``).join('\n') : 'Done.';
		outgoing.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`${chunk({ role: 'assistant', content }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`);
	});
	await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
	return { scripts, received, close: () => { server.closeAllConnections(); server.close(); } };
};

const CHAT = 'lopu.chat', VOICE = 'lopu.voice', RECORDINGS = 'lopu.recordings', ALL = [CHAT, VOICE, RECORDINGS, 'things'];
const GRANTED = { sandboxReads: true }, PUBLIC = { visibility: 'public' }, PRIVATE = { visibility: 'private' }, CREATED = { onlyCreatedThings: true };

test('what a credential reaches', { skip: !(base && admin && port && mongoUrl) && 'Set TT_SHARED_TEST_URL, TT_SHARED_ADMIN_COOKIE, TT_LOPU_MODEL_PORT and TT_SHARED_TEST_MONGO' }, async (t) => {
	for (const url of [base!, mongoUrl!]) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost)$/);
	const model = await scriptedModel();
	t.after(model.close);
	const { MongoClient } = await import('mongodb'), mongo = await new MongoClient(mongoUrl!).connect(), rows = mongo.db().collection('things_v2');
	t.after(() => mongo.close());
	const adminAuth = { Cookie: admin! };
	const person = async () => {
		const who = await signUp();
		await post('/api/v1/admin/users/lopu-access', { userId: who.id, verified: true }, adminAuth);
		await post('/api/v1/admin/lopu/credits', { userId: who.id, credits: 100, reason: 'Test' }, adminAuth);
		return who;
	};
	const owner = await person(), session = { Cookie: owner.Cookie };
	const turn = async (auth: Auth, body: Json) => {
		const from = model.received.length, { status, text } = await send('/api/v1/lopu/chats/reply', 'POST', { requestId: randomUUID(), ...body }, auth);
		const events = status === 200 ? text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Json) : [];
		return { status, text, chatId: events.find(({ type }) => type === 'accepted')?.chatId as string, read: model.received.slice(from).join('\n') };
	};
	const newChat = async (auth: Auth = session, text = 'Hello') => {
		const { status, text: answer, chatId } = await turn(auth, { text });
		assert.equal(status, 200, answer);
		return chatId;
	};
	const script = (...calls: Call[]) => { const name = `script-${randomUUID()}`; model.scripts.set(name, calls); return name; };
	const save = async (kind: string, crystal: Json, more: Json = {}, auth: Auth = session): Promise<Json> => { const { thing, post: made } = await post('/api/v1/things', { thingtime: [kind], crystal, acl: ['tt:user'], ...more }, auth); return thing ?? made; };
	const chats = async (auth: Auth, query = ''): Promise<string[]> => (await request(`/api/v1/lopu/chats${query}`, 'GET', undefined, auth)).data.chats.map(({ id }: Json) => id);
	const chat = async (id: string): Promise<Json | undefined> => (await request('/api/v1/lopu/chats?limit=300', 'GET', undefined, session)).data.chats.find((entry: Json) => entry.id === id);
	const change = (path: string, auth: Auth, body: Json) => request(`/api/v1/lopu/chats${path}`, 'POST', body, auth);
	const messages = async (chatId: string): Promise<Json[]> => (await request(`/api/v1/chats/messages?chatId=${chatId}`, 'GET', undefined, session)).data.messages;

	for (const [name, credential] of [['a token', () => mint(owner, [CHAT])], ['an app', () => connect(owner, [CHAT])], ['a token for what is private', () => mint(owner, ALL, PRIVATE)]] as const) await t.test(`${name} works with every Lopu chat`, async () => {
		const chatId = await newChat(), auth = await credential();
		assert.ok((await chats(auth)).includes(chatId));
		assert.equal((await turn(auth, { chatId, text: 'Hello' })).status, 200);
		assert.equal((await change('/update', auth, { chatId, title: 'Renamed' })).status, 200);
		assert.equal((await chat(chatId))?.name, 'Renamed');
		const limited = name === 'a token for what is private';
		assert.equal((await change('/delete', auth, { chatId })).status, limited ? 403 : 200);
		assert.equal(!!(await chat(chatId)), limited);
	});

	for (const [name, limits] of [['only what it was granted', GRANTED], ['only what is public', PUBLIC]] as const) await t.test(`chats, for a token that reads ${name}`, async () => {
		const auth = await mint(owner, ALL, limits), chatId = await newChat(), said = word(), mine = await newChat(auth, said), had = (await messages(chatId)).length;
		await turn(session, { chatId, text: 'Newer' });
		assert.deepEqual(await chats(auth), [mine]);
		assert.deepEqual(await chats(auth, '?limit=1'), [mine]);
		assert.equal((await turn(auth, { chatId, text: 'Hello' })).status, 404);
		for (const path of ['/update', '/delete']) assert.equal((await change(path, auth, { chatId, title: 'Renamed' })).status, 404, path);
		assert.equal((await messages(chatId)).length, had + 2);
		assert.notEqual((await chat(chatId))?.name, 'Renamed');
		assert.ok((await turn(auth, { chatId: mine, text: 'Hello' })).read.includes(said));
		assert.equal((await change('/update', auth, { chatId: mine, title: 'Renamed' })).status, 200);
		assert.equal((await change('/delete', auth, { chatId: mine })).status, 200);
	});

	await t.test('chats, for a token that changes only what it created', async () => {
		const auth = await mint(owner, ALL, CREATED), chatId = await newChat(), mine = await newChat(auth), had = (await messages(chatId)).length;
		assert.ok((await chats(auth)).includes(chatId));
		assert.equal((await turn(auth, { chatId, text: 'Hello' })).status, 403);
		for (const path of ['/update', '/delete']) assert.equal((await change(path, auth, { chatId, title: 'Renamed' })).status, 403, path);
		assert.equal((await messages(chatId)).length, had);
		assert.equal((await turn(auth, { chatId: mine, text: 'Hello' })).status, 200);
		for (const path of ['/update', '/delete']) assert.equal((await change(path, auth, { chatId: mine, title: 'Renamed' })).status, 200, path);
	});

	await t.test('the direct chat', async () => {
		const someone = await person(), own = { Cookie: someone.Cookie }, { chat: direct } = await post('/api/v1/lopu/chats', { direct: true }, own);
		assert.equal(direct.id, lopuDirectChatId(someone.id));
		await post('/api/v1/lopu/chats/update', { chatId: direct.id, archived: true }, own);
		const archived = async () => (await rows.findOne({ shareId: direct.id }))!.crystal.lopu.archived;
		for (const [limits, status] of [[GRANTED, 404], [PUBLIC, 404], [CREATED, 403]] as const) {
			const answer = await change('', await mint(someone, ALL, limits), { direct: true });
			assert.equal(answer.status, status, answer.text);
			assert.equal(await archived(), true);
		}
		assert.equal((await change('', await mint(someone, [CHAT]), { direct: true })).data.chat.id, direct.id);
		assert.equal(await archived(), false);
	});

	// ── a chat that a credential started, and the owner's words in it ──
	const BOTH = { ...GRANTED, ...CREATED }, idOf = (auth: Auth) => JSON.parse(Buffer.from(auth.Authorization.split('.')[1], 'base64url').toString()).jti as string;
	const entry = async (auth: Auth, id: string): Promise<Json | undefined> => (await request('/api/v1/lopu/chats?limit=300', 'GET', undefined, auth)).data.chats.find((one: Json) => one.id === id);
	const conversation = (id: string) => rows.find({ $or: [{ shareId: id }, { targetId: id }] } as any).sort({ _id: 1 }).toArray();
	const lopu = (auth: Auth, path: string, body: Json) => request(`/api/v1/lopu/chats${path}`, 'POST', body, auth);

	for (const [name, limits, status] of [['only what it was granted', GRANTED, 404], ['only what is public', PUBLIC, 404], ['only what it created', CREATED, 403], ['only what it was granted and created', BOTH, 404]] as const) await t.test(`the direct chat is the owner's, for a token of ${name}`, async () => {
		const someone = await person(), own = { Cookie: someone.Cookie }, id = lopuDirectChatId(someone.id), auth = await mint(someone, ALL, limits), said = word();
		const first = await lopu(auth, '', { direct: true });
		assert.equal(first.status, status, first.text);
		assert.equal((await conversation(id)).length, 0);
		assert.equal((await lopu(own, '', { direct: true })).status, 200);
		assert.equal((await turn(own, { chatId: id, text: said })).status, 200);
		// A row from an earlier release may name a credential.
		for (const stamp of [null, `token:${idOf(auth)}`]) {
			if (stamp) await rows.updateOne({ shareId: id }, { $set: { writtenBy: stamp } });
			const kept = await conversation(id), again = await lopu(auth, '', { direct: true });
			assert.deepEqual([again.status, again.data], [first.status, first.data]);
			const asked = await turn(auth, { chatId: id, text: 'Hello' });
			assert.deepEqual([asked.status, asked.read], [status, '']);
			for (const path of ['/update', '/delete']) assert.equal((await lopu(auth, path, { chatId: id, title: 'Renamed' })).status, status, path);
			if (limits !== CREATED) assert.equal(await entry(auth, id), undefined);
			assert.equal((await request('/api/v1/lopu/voice/capture', 'POST', { ownerId: someone.id, sessionId: randomUUID(), eventId: randomUUID(), chatId: id, role: 'user', text: 'Hello' }, auth)).status, 404);
			assert.ok((await send('/api/v1/lopu/voice/reply', 'POST', { transcribeMode: true, transcript: 'Hello', sessionId: randomUUID(), requestId: randomUUID(), chatId: id }, auth)).text.includes('"error"'));
			assert.deepEqual(await conversation(id), kept);
		}
	});

	await t.test('the direct chat that a credential without limits opens', async () => {
		const someone = await person(), auth = await mint(someone, [CHAT, VOICE]), id = lopuDirectChatId(someone.id);
		assert.equal((await lopu(auth, '', { direct: true })).data.chat.id, id);
		assert.equal((await turn(auth, { chatId: id, text: 'Hello' })).status, 200);
		const [chatRow, ...others] = (await conversation(id)).filter(({ thingtime }) => !thingtime.includes('chat-member'));
		assert.equal(chatRow.writtenBy, undefined);
		assert.ok(others.length && others.every(({ writtenBy }) => writtenBy === `token:${idOf(auth)}`));
		const open = await mint(someone, ALL, PRIVATE), other = await person();
		assert.equal((await lopu(open, '', { direct: true })).status, 200);
		assert.equal((await lopu(await mint(other, ALL, PRIVATE), '', { direct: true })).status, 200);
	});

	await t.test('the direct chat in a turn, with a row from an earlier release', async () => {
		const someone = await person(), own = { Cookie: someone.Cookie }, auth = await mint(someone, [CHAT, 'things']), other = await mint(someone, [CHAT, 'things']), direct = lopuDirectChatId(someone.id);
		assert.equal((await lopu(own, '', { direct: true })).status, 200);
		const started = await newChat(auth, 'Hello');
		const finds = async (by: Auth, id: string) => {
			const { status, read } = await turn(by, { text: `Run ${script({ name: 'get_thing', input: { id } })}` });
			assert.deepEqual([status, read.includes('tt-tool-result')], [200, true]);
			return !read.includes('Thing not found');
		};
		for (const stamp of [null, `token:${idOf(auth)}`]) {
			if (stamp) await rows.updateOne({ shareId: direct }, { $set: { writtenBy: stamp } });
			for (const [name, by, found] of [['the owner', own, [true, false]], ['the token that started the other chat', auth, [true, true]], ['another token', other, [true, false]]] as const) {
				assert.deepEqual([await finds(by, direct), await finds(by, started)], found, `${name}, ${stamp ? 'with' : 'without'} a credential on the row`);
			}
		}
	});

	for (const [name, limits] of [['only what it was granted', GRANTED], ['only what is public', PUBLIC], ['only what it was granted and created', BOTH], ['only public things that it created', { ...PUBLIC, ...CREATED }]] as const) await t.test(`the owner writes in the chat of a token that reads ${name}`, async () => {
		const auth = await mint(owner, ALL, limits), kept = await save('data', { title: word('kept') }), [one, two, said, later] = [word(), word(), word(), word()], chatId = await newChat(auth, one);
		const ownersWords = async (text: string) => assert.equal((await turn(session, { chatId, text: `${text} ${script({ name: 'get_thing', input: { id: kept.id } })}` })).status, 200);
		await ownersWords(said);
		assert.equal((await turn(auth, { chatId, text: two })).status, 200);
		const shown = async () => JSON.stringify([await entry(auth, chatId), (await lopu(auth, '/update', { chatId, title: 'Kept' })).data.chat]);
		await shown();
		const before = await shown();
		await ownersWords(later);
		assert.equal(await shown(), before);
		const holds = (text: string) => [one, two, said, later, kept.crystal.title].map((part) => text.includes(part));
		const mine = new Set((await rows.find({ targetId: chatId, writtenBy: `token:${idOf(auth)}` }).toArray()).map(({ shareId }) => shareId));
		const [listed, renamed] = [(await entry(auth, chatId))!, (await lopu(auth, '/update', { chatId, title: 'Renamed' })).data.chat as Json];
		for (const one of [listed, renamed]) {
			assert.ok(mine.has(one.lastMessage.id));
			assert.deepEqual([one.unreadCount, one.lopu.turns, one.updatedAt], [0, 2, one.lastMessage.createdAt]);
			assert.ok(!one.myMember.lastReadMessageId || mine.has(one.myMember.lastReadMessageId));
		}
		assert.deepEqual(holds((await turn(auth, { chatId, text: 'Hello' })).read), [true, true, false, false, false]);
		// Search and the list of messages as Things keep to the same limit.
		for (const { text } of [await request('/api/v1/things/search', 'POST', { q: said }, auth), await request(`/api/v1/things?target=${chatId}`, 'GET', undefined, auth), await request(`/api/v1/things?id=${chatId}`, 'GET', undefined, auth)]) assert.deepEqual(holds(text).slice(3), [false, false]);
		assert.equal((await request('/api/v1/things/search', 'POST', { q: said }, auth)).data.things?.length ?? 0, 0);
		const { status: read } = await request(`/api/v1/chats/messages?chatId=${chatId}`, 'GET', undefined, auth);
		assert.equal(read, 401);
		if (!('sandboxReads' in limits)) return;
		// The owner opens the chat to the token.
		assert.equal((await request('/api/v1/things/acl', 'POST', { id: chatId, operation: 'add', family: 'token', entries: [`tt:token/${idOf(auth)}`] }, session)).status, 200);
		await ownersWords(said);
		assert.equal((await entry(auth, chatId))!.lastMessage.id, (await chat(chatId))!.lastMessage.id);
		const opened = (await turn(auth, { chatId, text: 'Hello' })).read;
		assert.deepEqual(holds(opened).slice(0, 4), [true, true, true, true]);
		// A receipt still names only what the token may read.
		assert.equal(opened.includes(kept.crystal.title), false);
	});

	await t.test('the owner writes in the chat of a token without a read limit', async () => {
		for (const limits of [{}, CREATED, PRIVATE]) {
			const auth = await mint(owner, ALL, limits), said = word(), chatId = await newChat(auth);
			await turn(session, { chatId, text: said });
			assert.ok((await turn(auth, { chatId, text: 'Hello' })).read.includes(said));
			await turn(session, { chatId, text: said });
			assert.equal((await entry(auth, chatId))!.lastMessage.id, (await chat(chatId))!.lastMessage.id);
		}
	});

	await t.test('a token with a limit deletes a chat that holds only its own messages', async () => {
		for (const limits of [GRANTED, PUBLIC, PRIVATE, CREATED, BOTH]) {
			const name = JSON.stringify(limits), auth = await mint(owner, ALL, limits), shared = await newChat(auth), alone = await newChat(auth);
			await turn(session, { chatId: shared, text: 'Hello' });
			assert.equal((await lopu(auth, '/update', { chatId: shared, title: 'Renamed' })).status, 200, name);
			const kept = await conversation(shared);
			assert.equal((await lopu(auth, '/delete', { chatId: shared })).status, 403, name);
			assert.deepEqual(await conversation(shared), kept, name);
			assert.equal((await lopu(auth, '/delete', { chatId: alone })).status, 200, name);
			assert.equal((await conversation(alone)).length, 0, name);
		}
		const auth = await mint(owner, [CHAT]), chatId = await newChat(auth);
		await turn(session, { chatId, text: 'Hello' });
		assert.equal((await lopu(auth, '/delete', { chatId })).status, 200);
	});

	await t.test('the URL name of a chat', async () => {
		const chatId = await newChat(), title = word('title'), name = word('name'), names = '/api/v1/things/url-names';
		await post('/api/v1/lopu/chats/update', { chatId, title }, session);
		await post(names, { operation: 'set', id: chatId, name }, session);
		for (const [limits, scopes, open] of [[{}, ['things'], false], [GRANTED, ['things', CHAT], false], [{}, ['things', CHAT], true]] as const) {
			const auth = await mint(owner, [...scopes], limits), own = await save('data', { title: 'Own' }, {}, auth);
			const taken = await request(names, 'POST', { operation: 'set', id: own.id, name }, auth);
			assert.deepEqual([taken.status, taken.text.includes(title), taken.text.includes(chatId)], [open ? 409 : 403, open, open], taken.text);
			assert.equal((await request(`/api/v1/things?id=${name}`, 'GET', undefined, auth)).status, open ? 200 : 404);
			if (!open) assert.equal((await request(names, 'POST', { operation: 'release', name }, auth)).status, 403);
		}
	});

	// ── recordings ──
	const wav = Buffer.alloc(1644);
	wav.write('RIFF', 0); wav.writeUInt32LE(1636, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
	const uploadSound = async (auth: Auth, purpose: string): Promise<Json> => {
		const { upload } = await post('/api/v1/attachments/uploads', { requestId: randomUUID(), filename: `${word('file')}.wav`, contentType: 'audio/wav', sizeBytes: wav.length, purpose }, auth);
		const { parts: [part] } = await post('/api/v1/attachments/uploads/parts', { uploadId: upload.id, parts: [{ partNumber: 1, checksumSha256: createHash('sha256').update(wav).digest('base64') }] }, auth);
		assert.equal((await fetch(new URL(part.url, base), { method: 'PUT', headers: part.headers ?? {}, body: wav })).ok, true);
		await post('/api/v1/attachments/uploads/complete', { uploadId: upload.id }, auth);
		return upload;
	};
	for (const scope of ['public', 'private']) await post('/api/v1/admin/users/public-uploads', { userId: owner.id, enabled: true, scope }, adminAuth);
	const watch = await (async () => {
		const device = { name: 'Watch', platform: 'watchos' }, { pairing } = await post('/api/v1/watch/pairing', { op: 'start', device, descriptor: device }, {}), credential = `ttnode_${randomBytes(32).toString('base64url')}`;
		await post('/api/v1/watch/pairing', { op: 'approve', pairingId: pairing.pairingId, userCode: pairing.userCode }, session);
		await post('/api/v1/watch/pairing', { op: 'claim', pairingId: pairing.pairingId, deviceCode: pairing.deviceCode, credential }, {});
		return { Authorization: `Bearer ${credential}` };
	})();
	await post('/api/v1/lopu/recordings', { op: 'settings', settings: { enabled: true } }, session);
	/** A recording as the paired worker leaves it: a transcript, a job and a todo. */
	const recording = async () => {
		const upload = await uploadSound(watch, 'post');
		const made = await post('/api/v1/watch/things', { shareId: `watch-upload-${randomUUID()}`, attachmentIds: [upload.id], title: 'Recording', text: '', metadata: {} }, watch), postId = made.post.id ?? made.post.shareId;
		await post('/api/v1/lopu/recordings', { op: 'queue', postId }, session);
		const spoken = word('spoken'), { comment } = await post('/api/v1/things/comment', { id: postId, text: `🦄 Lopu transcription\n\n${spoken}` }, session);
		const todo = await save('data', { title: word('todo'), completed: false }), job = recordingId('job', owner.id, postId, upload.id), kind = 'lopu-recording-job';
		assert.equal((await rows.updateOne({ shareId: job, thingtime: kind }, { $set: { 'crystal.status': 'failed', secure: recordingStateBlob({ commentIds: [comment.id], commentIndex: 1, insightIndex: 0, resultIds: [todo.id] }) } })).matchedCount, 1);
		await rows.insertOne(recordingControlDoc('lopu-recording-reminder', recordingId('reminder', randomUUID()), owner.id, { enabled: true, sourcePostId: postId }, todo.id) as any);
		return { postId, attachmentId: upload.id as string, spoken, todo, job };
	};
	const recordings = async (auth: Auth, query = '') => (await request(`/api/v1/lopu/recordings${query}`, 'GET', undefined, auth));
	const act = (auth: Auth, op: string, body: Json) => request('/api/v1/lopu/recordings', 'POST', { op, ...body }, auth);
	const status = async (job: string) => (await rows.findOne({ shareId: job }))!.crystal.status;

	for (const [name, credential] of [['a token', () => mint(owner, [RECORDINGS])], ['an app', () => connect(owner, [RECORDINGS])], ['a token for what is private', () => mint(owner, ALL, PRIVATE)]] as const) await t.test(`${name} works with every recording`, async () => {
		const { postId, attachmentId, spoken, todo, job } = await recording(), auth = await credential(), { data } = await recordings(auth);
		assert.ok(data.jobs.some(({ id }: Json) => id === job));
		assert.ok(data.todos.some(({ title }: Json) => title === todo.crystal.title));
		assert.ok((await recordings(auth, `?transcriptAttachmentIds=${attachmentId}`)).text.includes(spoken));
		assert.equal((await act(auth, 'todo', { id: todo.id, completed: true })).status, 200);
		assert.equal((await act(auth, 'queue', { postId })).status, 200);
		assert.equal((await act(auth, 'retry', { id: job })).status, 200);
		if (name !== 'a token for what is private') assert.equal((await act(auth, 'settings', { settings: { reminderHour: 9 } })).status, 200);
	});

	for (const [name, limits] of [['only what it was granted', GRANTED], ['only what is public', PUBLIC]] as const) await t.test(`recordings, for a token that reads ${name}`, async () => {
		const { postId, attachmentId, spoken, todo, job } = await recording(), auth = await mint(owner, ALL, limits), { status: answered, data } = await recordings(auth);
		assert.equal(answered, 200);
		assert.deepEqual([data.jobs, data.todos], [[], []]);
		assert.equal((await recordings(auth, `?transcriptAttachmentIds=${attachmentId}`)).text.includes(spoken), false);
		for (const [op, body] of [['todo', { id: todo.id, completed: true }], ['todo', { id: todo.id, reminders: false }], ['queue', { postId }], ['retry', { id: job }]] as const) assert.equal((await act(auth, op, body)).status, 404, op);
		assert.equal((await act(auth, 'settings', { settings: { reminderHour: 7 } })).status, 403);
		assert.equal((await request(`/api/v1/things?id=${todo.id}`, 'GET', undefined, session)).data.thing.crystal.completed, false);
		assert.equal(await status(job), 'failed');
	});

	await t.test('recordings, for a token that changes only what it created', async () => {
		const { postId, todo, job } = await recording(), auth = await mint(owner, ALL, CREATED);
		assert.ok((await recordings(auth)).data.jobs.some(({ id }: Json) => id === job));
		for (const [op, body] of [['todo', { id: todo.id, completed: true }], ['todo', { id: todo.id, reminders: false }], ['queue', { postId }], ['retry', { id: job }], ['settings', { settings: { reminderHour: 7 } }]] as const) assert.equal((await act(auth, op, body)).status, 403, op);
		assert.equal((await request(`/api/v1/things?id=${todo.id}`, 'GET', undefined, session)).data.thing.crystal.completed, false);
		assert.equal(await status(job), 'failed');
	});

	await t.test('a granted recording, and more recordings than one page', async () => {
		const { postId, attachmentId, job, todo } = await recording(), auth = await mint(owner, ALL, GRANTED), tokenId = JSON.parse(Buffer.from(auth.Authorization.split('.')[1], 'base64url').toString()).jti;
		for (const id of [postId, attachmentId, todo.id]) assert.equal((await rows.updateOne({ shareId: id }, { $set: { tokenAcl: [`tt:token/${tokenId}`] } })).matchedCount, 1);
		const later = Array.from({ length: 60 }, () => ({ ...recordingControlDoc('lopu-recording-job', recordingId('job', randomUUID()), owner.id, { status: 'failed', attachmentId: 'none', filename: 'other.wav', attempts: 0 }, 'none'), createdAt: new Date(Date.now() + 1000) }));
		await rows.insertMany(later as any);
		try {
			const { data } = await recordings(auth);
			assert.deepEqual(data.jobs.map(({ id }: Json) => id), [job]);
			assert.deepEqual(data.todos.map(({ id }: Json) => id), [todo.id]);
		} finally { await rows.deleteMany({ shareId: { $in: later.map(({ shareId }) => shareId) } }); }
	});

	// ── Things ──
	const tool = (auth: Auth, name: string, args: Json) => {
		process.env.THINGTIME_CHATGPT_ALLOWED_ENDPOINTS = new URL(base!).origin;
		return callThingtimeTool(name, args, {
			session: { jti: 'session', userId: owner.id, meta: {} }, connection: null,
			bundle: { version: 1, defaultConnectionId: 'one', connections: [{ id: 'one', label: 'One', endpoint: base, token: auth.Authorization.slice(7), user: { id: owner.id, username: 'lopu', displayName: 'Lopu' }, scopes: ['things'], connectedAt: new Date().toISOString() }] }
		} as any).catch((error) => ({ error: String(error) })) as Promise<Json>;
	};
	/** Every way to read one conversation and its messages as Things: what each answered. */
	const asThings = async (auth: Auth, chatId: string, ids: string[], said: string) => {
		const since = new Date(Date.now() - 600_000).toISOString(), answers: Record<string, string> = {};
		const get = async (name: string, path: string) => { answers[name] = (await send(path, 'GET', undefined, auth)).text; };
		const search = async (name: string, body: Json) => { answers[name] = (await send('/api/v1/things/search', 'POST', body, auth)).text; };
		await get('the chat', `/api/v1/things?id=${chatId}`);
		for (const [index, id] of ids.entries()) {
			await get(`message ${index}`, `/api/v1/things?id=${id}`);
			await get(`metadata ${index}`, `/api/v1/things/metadata?id=${id}`);
			await get(`comments ${index}`, `/api/v1/things?target=${id}&thingtime=comment`);
		}
		await get('ids', `/api/v1/things?ids=${encodeURIComponent(JSON.stringify([chatId, ...ids]))}`);
		await get('target', `/api/v1/things?target=${chatId}`);
		await get('target, one kind', `/api/v1/things?target=${chatId}&thingtime=chat-message`);
		await get('count', `/api/v1/things?target=${chatId}&count=true`);
		await get('list', '/api/v1/things?thingtime=chat-message,chat,chat-member&limit=50');
		await search('search', { q: said });
		await search('search, one kind', { q: said, thingtime: 'chat-message' });
		await search('search a field', { conditions: [{ field: 'text', op: 'contains', value: said }] });
		await search('members', { conditions: [{ field: 'updatedAt', op: 'gte', value: since }], thingtime: 'chat-member' });
		for (const [name, args] of [
			['get_thingtime_thing', { id: ids[0] }], ['get_thingtime_things', { ids: [chatId, ...ids] }], ['search_thingtime_things', { query: said }], ['list_thingtime_things', { thingtime: 'chat-message' }],
			['list_thingtime_changes', { since, limit: 50 }], ['list_thingtime_related', { id: chatId, relation: 'children' }], ['list_thingtime_related', { id: ids[0], relation: 'thread' }], ['list_thingtime_comments', { targetId: ids[0] }]
		] as const) answers[`${name} ${JSON.stringify(args).slice(0, 30)}`] = JSON.stringify(await tool(auth, name, args));
		return answers;
	};
	const readers = async (): Promise<[string, Auth, boolean][]> => [
		['things', await mint(owner, ['things']), false], ['things.read', await mint(owner, ['things.read', 'things.create']), false], ['an app', await connect(owner, ['account.things']), false],
		['with Lopu', await mint(owner, ['things', CHAT]), true], ['an app with Lopu', await connect(owner, ['account.things', CHAT]), true], ['with Lopu, public', await mint(owner, ['things', CHAT], PUBLIC), false], ['with Lopu, granted', await mint(owner, ['things', CHAT], GRANTED), false]
	];

	await t.test('a Lopu conversation as Things', async () => {
		const said = word(), chatId = await newChat(session, said), ids = (await messages(chatId)).sort((one) => (one.text.includes(said) ? -1 : 1)).map(({ id }) => id);
		assert.equal(ids.length, 2);
		for (const [name, auth, reads] of await readers()) {
			const answers = await asThings(auth, chatId, ids, said), found = Object.entries(answers).filter(([, answer]) => answer.includes(said)).map(([way]) => way);
			if (!reads) {
				assert.deepEqual(found, [], name);
				if (!name.includes('Lopu')) assert.equal(JSON.parse(answers.search).total, 0, name);
				assert.equal(/"chat-(message|member)"/.test(answers.members + answers.ids + answers.target), false, name);
			} else for (const way of ['message 0', 'ids', 'target', 'search', 'search, one kind']) assert.ok(found.includes(way), `${name}, ${way}: ${answers[way].slice(0, 200)}`);
			for (const method of ['PATCH', 'DELETE']) assert.ok((await request(`/api/v1/things?id=${ids[0]}`, method, { id: ids[0], crystal: { text: 'changed' } }, auth)).status >= 400);
			if (name === 'things') assert.equal((await send('/api/v1/things/export', 'POST', { ids: [ids[0]] }, auth)).text.includes(said), false, 'export');
			if (!reads) assert.ok((await request('/api/v1/things/comment', 'POST', { id: ids[0], text: 'Hello' }, auth)).status >= 400, name);
		}
		assert.ok((await messages(chatId)).some(({ text }) => text.includes(said)));
	});

	await t.test('a direct message and a group as Things', async () => {
		const other = await signUp();
		for (const body of [{ chatType: 'dm', memberIds: [other.id] }, { chatType: 'group', name: 'Group', memberIds: [other.id] }]) {
			const said = word(), { chat: made } = await post('/api/v1/chats', body, session), { message } = await post('/api/v1/chats/messages', { chatId: made.id, text: said, requestId: randomUUID() }, session);
			await post('/api/v1/chats/react', { messageId: message.id, emoji: '🌸' }, session);
			for (const [name, auth] of await readers()) {
				const answers = await asThings(auth, made.id, [message.id], said);
				assert.deepEqual(Object.entries(answers).filter(([, answer]) => answer.includes(said)).map(([way]) => way), [], `${name}, ${body.chatType}`);
				if (!name.includes('Lopu')) assert.equal(JSON.parse(answers.search).total, 0, name);
				assert.equal((await send('/api/v1/things/search', 'POST', { thingtime: 'reaction', conditions: [{ field: 'updatedAt', op: 'gte', value: new Date(Date.now() - 600_000).toISOString() }] }, auth)).text.includes(message.id), false, `${name}, reactions`);
			}
		}
	});

	const newGroup = async (person: Auth) => {
		const { chat } = await post('/api/v1/chats', { chatType: 'group', name: 'Group', memberIds: [(await signUp()).id] }, person), said: Json[] = [];
		for (const text of ['Hello', 'Hello again']) said.push((await post('/api/v1/chats/messages', { chatId: chat.id, text, requestId: randomUUID() }, person)).message);
		return { chatId: chat.id as string, said };
	};

	await t.test('the own list of a credential, by every filter', async () => {
		const person = await signUp(), auth = await mint(person, ['things']), app = await connect(person, ['account.things']), { chatId, said: [first, second] } = await newGroup(person), schemaId = randomUUID(), KINDS = ['chat', 'chat-message', 'chat-member'];
		const member = await rows.findOne({ targetId: chatId, thingtime: 'chat-member', ownerId: person.id } as any);
		const ids = [chatId, first.id, member!.shareId as string];
		// Each row matches the filters too, so only its kind keeps it out.
		await rows.updateMany({ shareId: { $in: [...ids, second.id] } } as any, { $set: { 'crystal.parentId': chatId, 'crystal.schemaId': schemaId } } as any);
		await rows.updateOne({ shareId: second.id } as any, { $set: { 'crystal.parentId': first.id } } as any);
		const kept = await Promise.all([chatId, first.id].map((parentId) => save('data', { title: 'Kept', parentId }, {}, person)));
		await rows.updateMany({ shareId: { $in: kept.map(({ id }) => id) } } as any, { $set: { 'crystal.schemaId': schemaId } } as any);
		const listed = async (query: string, by: Auth) => (await request(`/api/v1/things?limit=50&${query}`, 'GET', undefined, by)).data.things as Json[];
		const counted = async (query: string, by: Auth) => (await request(`/api/v1/things?count=true&${query}`, 'GET', undefined, by)).data.count;
		for (const by of [auth, app]) {
			for (const query of [...KINDS, KINDS.join(','), 'chat-archive'].flatMap((kinds) => ['', '&excludeArchived=true', `&schemaId=${schemaId}`, `&parentId=${chatId}`].map((more) => `thingtime=${kinds}${more}`))) {
				assert.deepEqual(await listed(query, by), [], query);
				assert.equal(await counted(query, by), 0, query);
			}
			for (const kind of KINDS) for (const more of ['offset=0', 'appId=any', 'builderApp=true&folder=root', 'folder=root']) assert.deepEqual(await listed(`thingtime=${kind}&${more}`, by), [], `${kind}, ${more}`);
			for (const [query, found] of [[`parentId=${chatId}`, [kept[0].id]], [`parentId=${first.id}`, [kept[1].id]], [`schemaId=${schemaId}`, kept.map(({ id }) => id)], [`thingtime=chat-message,data&schemaId=${schemaId}`, kept.map(({ id }) => id)]] as [string, string[]][]) {
				assert.deepEqual((await listed(query, by)).map(({ id }) => id).sort(), [...found].sort(), query);
				assert.equal(await counted(query, by), found.length, query);
			}
			assert.deepEqual((await request(`/api/v1/things?ids=${encodeURIComponent(JSON.stringify(ids))}`, 'GET', undefined, by)).data.things, [null, null, null]);
			for (const path of ['feed?limit=50', `user?username=${person.username}`, 'saved']) for (const id of [...ids, second.id]) assert.equal((await request(`/api/v1/things/${path}`, 'GET', undefined, by)).text.includes(`"id":"${id}"`), false, path);
		}
	});

	await t.test('full pages of the own list', async () => {
		const person = await signUp(), auth = await mint(person, ['things']), { said: [message] } = await newGroup(person), hello = await save('post', { type: 'text', text: 'Hello' }, {}, person);
		const samples = (await Promise.all([hello.id, message.id].map((shareId) => rows.findOne({ shareId } as any)))).map(({ _id, uniqueKeys, timelineHeadId, ...row }: any) => row), now = Date.now();
		const copies = Array.from({ length: 119 }, (_, index) => ({ ...samples[index % 2 ? 0 : 1], shareId: randomUUID(), createdAt: new Date(now - index * 1000), updatedAt: new Date(now - index * 1000) }));
		await rows.insertMany(copies as any);
		assert.ok((await rows.countDocuments({ ownerId: person.id, thingtime: 'chat-message' } as any)) >= 60);
		const posts = new Set([hello.id, ...copies.filter(({ thingtime }) => thingtime[0] === 'post').map(({ shareId }) => shareId)]);
		assert.equal(posts.size, 60);
		const page = async (cursor?: string) => (await request(`/api/v1/things?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, 'GET', undefined, auth)).data, one = await page(), two = await page(one.nextCursor);
		// The account's two default folders come last.
		assert.deepEqual([one.things.length, two.things.length, two.nextCursor ?? null], [50, 12, null]);
		assert.deepEqual(new Set([...one.things, ...two.things].filter(({ thingtime }: Json) => thingtime[0] !== 'folder').map(({ id }: Json) => id)), posts);
		assert.equal((await request('/api/v1/things?count=true&thingtime=post,chat,chat-message,chat-member', 'GET', undefined, auth)).data.count, 60);
	});

	await t.test('the rows of a conversation, changed as Things', async () => {
		const other = await signUp(), { chat: direct } = await post('/api/v1/chats', { chatType: 'dm', memberIds: [other.id] }, session);
		await post('/api/v1/chats/messages', { chatId: direct.id, text: 'Hello', requestId: randomUUID() }, session);
		const accepted: string[] = [], withLopu = await mint(owner, ['things', CHAT]), people: [string, Auth][] = [['things', await mint(owner, ['things'])], ['an app', await connect(owner, ['account.things'])]];
		for (const [chatId, writers] of [[await newChat(), people], [direct.id, [...people, ['with Lopu', withLopu]]]] as [string, [string, Auth][]][]) {
			const conversation = () => rows.find({ thingtime: { $in: ['chat', 'chat-message', 'chat-member'] }, $or: [{ shareId: chatId }, { targetId: chatId }] } as any).sort({ _id: 1 }).toArray();
			const kept = await conversation(), ids = kept.map(({ shareId }) => shareId as string), oneOfEach = kept.filter(({ thingtime }, index) => kept.findIndex((row) => String(row.thingtime) === String(thingtime)) === index), linked = () => rows.countDocuments({ $or: ['targetId', 'parentId', 'rootId', 'folderId', 'crystal.thingId', 'crystal.shareOf'].map((field) => ({ [field]: { $in: ids } })) } as any), before = await linked();
			assert.deepEqual([...new Set(kept.flatMap(({ thingtime }) => thingtime as string[]))].sort(), ['chat', 'chat-member', 'chat-message']);
			for (const [name, auth] of writers) for (const { shareId: id, thingtime } of oneOfEach) {
				const changes: [string, string, Json][] = [
					['PATCH', '/api/v1/things', { id, crystal: { text: 'changed', name: 'changed' } }], ['PATCH', '/api/v1/things', { id, archived: true }], ['PATCH', '/api/v1/things', { id, acl: ['tt:all'] }], ['PATCH', '/api/v1/things', { id, parentId: null }],
					['PUT', '/api/v1/things', { id, thingtime: ['data'], crystal: { title: 'changed' } }], ['DELETE', `/api/v1/things?id=${id}`, { id }],
					['POST', '/api/v1/things/update', { id, text: 'changed' }], ['POST', '/api/v1/things/delete', { id }], ['POST', '/api/v1/things/acl', { id, operation: 'add', entries: ['tt:all'] }], ['POST', '/api/v1/things/actions', { id, action: 'archive' }], ['POST', '/api/v1/things/bulk', { action: 'delete', ids: [id] }],
					['POST', '/api/v1/things/comment', { id, text: 'Hello' }], ['POST', '/api/v1/things/react', { id, emoji: '🌸' }], ['POST', '/api/v1/things/save', { id }], ['POST', '/api/v1/things/vote', { id, optionIndex: 0 }], ['POST', '/api/v1/things/updown', { id, direction: 'up' }], ['POST', '/api/v1/things/share', { id }], ['POST', '/api/v1/things/fork', { id }],
					...['comment', 'reaction', 'save', 'chat-message'].map((kind) => ['POST', '/api/v1/things', { thingtime: [kind], targetId: id, crystal: { text: 'Hello', emoji: '🌸' } }] as [string, string, Json]),
					['POST', '/api/v1/things', { thingtime: ['data'], targetId: id, crystal: { title: 'New' } }]
				];
				for (const [method, path, body] of changes) {
					const { status } = await request(path, method, body, auth);
					if (status < 400 || status > 499) accepted.push(`${name}, ${thingtime}, ${method} ${path} ${JSON.stringify(body).replace(id as string, 'id')}: ${status}`);
				}
			}
			// A new Thing has no parent of its own, so the name is left out of it.
			await save('data', { title: 'New' }, { parentId: chatId }, people[0][1]);
			// What may read a chat with Lopu changes it in Lopu, not as a Thing.
			for (const [method, path, body] of [['PATCH', '/api/v1/things', { acl: ['tt:all'] }], ['DELETE', '/api/v1/things', {}], ['POST', '/api/v1/things/acl', { operation: 'add', entries: ['tt:all'] }]] as [string, string, Json][])
				for (const { shareId: id, thingtime } of kept) if ((await request(path + (method === 'DELETE' ? `?id=${id}` : ''), method, { id, ...body }, withLopu)).status < 400) accepted.push(`with Lopu, ${thingtime}, ${method} ${path}`);
			assert.deepEqual(accepted, []);
			assert.deepEqual(await conversation(), kept);
			assert.equal(await linked(), before);
		}
	});

	await t.test('an app reads a Lopu chat as a Thing only with its own grant', async () => {
		const said = word(), chatId = await newChat(session, said), [{ id }] = await messages(chatId);
		for (const [scopes, reads] of [[['account.things'], false], [['account.things', 'actions.run', VOICE, RECORDINGS], false], [[CHAT], false], [['account.things', CHAT], true]] as const) for (const one of [chatId, id]) assert.equal((await request(`/api/v1/things?id=${one}`, 'GET', undefined, await connect(owner, [...scopes]))).status === 200, reads, scopes.join(' '));
	});

	await t.test('the file of a message', async () => {
		const other = await signUp(), upload = await uploadSound(session, 'message'), { chat: made } = await post('/api/v1/chats', { chatType: 'dm', memberIds: [other.id] }, session);
		await post('/api/v1/chats/messages', { chatId: made.id, text: 'Hello', attachmentIds: [upload.id], requestId: randomUUID() }, session);
		const open = (auth: Auth) => fetch(`${base}/api/v1/attachments/content?id=${upload.id}`, { headers: auth, redirect: 'manual' }).then(({ status }) => status);
		assert.ok((await open(session)) < 400);
		for (const [name, auth] of await readers()) {
			assert.equal(await open(auth), 404, name);
			assert.equal((await request(`/api/v1/things?id=${upload.id}`, 'GET', undefined, auth)).status, 404, name);
		}
	});

	await t.test('a direct message and the tools of a turn', async () => {
		const other = await signUp(), said = word(), { chat: made } = await post('/api/v1/chats', { chatType: 'dm', memberIds: [other.id] }, session), { message } = await post('/api/v1/chats/messages', { chatId: made.id, text: said, requestId: randomUUID() }, session);
		const read = async (auth: Auth) => (await Promise.all([{ name: 'get_thing', input: { id: message.id } }, { name: 'list_my_things', input: { kind: 'chat-message' } }].map(async (call) => (await turn(auth, { text: `Run ${script(call)}` })).read))).map((text) => text.includes(said));
		assert.deepEqual(await read(session), [true, true]);
		assert.deepEqual(await read(await mint(owner, [CHAT, 'things'])), [false, false]);
	});

	await t.test('posts, custom emojis and follows stay Things', async () => {
		const slug = `s${randomUUID().replace(/-/g, '').slice(0, 14)}`, { subspace } = await post('/api/v1/subspaces', { slug, name: slug, access: 'private' }, session), id = subspace.id;
		const kept = ['custom-emoji', 'follow'].map((kind) => ({ ...recordingControlDoc(kind, randomUUID(), owner.id, { name: word('emoji'), followKey: word('follow') }), storageClass: 'user' }));
		await rows.insertMany(kept as any);
		for (const [name, auth] of [['things', await mint(owner, ['things'])], ['an app', await connect(owner, ['account.things'])], ['only created', await mint(owner, ['things'], CREATED)]] as const) {
			const said = word(), created = await save('post', { type: 'text', text: said, subspaceId: id }, { acl: ['tt:all'] }, auth);
			assert.ok((await request(`/api/v1/things?id=${created.id}`, 'GET', undefined, auth)).text.includes(said), `${name}, the post`);
			const note = word('comment');
			assert.equal((await request('/api/v1/things/comment', 'POST', { id: created.id, text: note }, auth)).status, 200, `${name}, a comment`);
			assert.ok((await request(`/api/v1/things?target=${created.id}&thingtime=comment`, 'GET', undefined, auth)).text.includes(note), `${name}, its comments`);
			const open = word(), other = await save('post', { type: 'text', text: open }, { acl: ['tt:all'] }, auth);
			assert.ok((await request('/api/v1/things/search', 'POST', { q: open }, auth)).text.includes(other.id), `${name}, search`);
			assert.ok((await request(`/api/v1/subspaces/feed?slug=${slug}`, 'GET', undefined, session)).text.includes(said), `${name}, the subspace`);
			for (const { shareId, thingtime } of kept) assert.ok((await request(`/api/v1/things?id=${shareId}`, 'GET', undefined, auth)).status === 200, `${name}, ${thingtime}`);
		}
		const schema = await save('schema', { name: `writes-${slug}`, fields: [{ name: 'title', type: 'string' }] }), title = word('report'), runner = await mint(owner, ['things', 'actions.run']);
		const report = await save('action', { name: 'Report', actionKey: `report-${randomUUID().slice(0, 8)}`, version: 1, inputs: [], capabilities: [{ capability: 'things.create' }], steps: [{ op: 'things.create', schema: schema.id, values: { title } }, { op: 'return', value: '$step.1' }] });
		const { data } = await request('/api/v1/actions/run', 'POST', { action: report.id, inputs: {} }, runner), written = data.run?.result ?? data.result;
		assert.ok((await request(`/api/v1/things?id=${written.id}`, 'GET', undefined, runner)).text.includes(title));
	});

	// ── voice ──
	const capture = (auth: Auth, chatId: string | null, role = 'user', sessionId: string = randomUUID()) => request('/api/v1/lopu/voice/capture', 'POST', { ownerId: owner.id, sessionId, eventId: randomUUID(), chatId, role, text: 'Hello' }, auth);
	const transcribe = async (auth: Auth, more: Json = {}) => (await send('/api/v1/lopu/voice/reply', 'POST', { transcribeMode: true, transcript: 'Hello', sessionId: randomUUID(), requestId: randomUUID(), ...more }, auth)).text;

	await t.test('voice writes into a chat that the credential started', async () => {
		for (const [name, credential] of [['a token', () => mint(owner, [VOICE])], ['an app', () => connect(owner, [VOICE])], ['with chat', () => mint(owner, [CHAT, VOICE])]] as const) {
			const auth = await credential(), chatId = await newChat(), had = (await messages(chatId)).length, voice = randomUUID(), requestId = randomUUID();
			for (const role of ['user', 'assistant']) assert.equal((await capture(auth, chatId, role)).status, 404, `${name}, ${role}`);
			assert.ok((await transcribe(auth, { chatId })).includes('"error"'), name);
			assert.equal((await messages(chatId)).length, had, name);
			const started = await capture(auth, null, 'user', voice);
			assert.equal(started.status, 200, started.text);
			assert.equal((await capture(auth, started.data.chatId, 'assistant')).status, 200);
			assert.equal((await capture(auth, null, 'user', voice)).data.chatId, started.data.chatId);
			assert.equal((await transcribe(auth, { chatId: started.data.chatId })).includes('"error"'), false);
			// The same voice session or request id of the owner is the owner's chat.
			const own = randomUUID(), { chatId: ownChat } = (await capture(session, null, 'user', own)).data;
			assert.equal((await capture(auth, null, 'user', own)).status, 404, `${name}, the session of the owner`);
			assert.equal((await transcribe(session, { requestId })).includes('"error"'), false);
			assert.ok((await transcribe(auth, { requestId })).includes('"error"'), `${name}, the request of the owner`);
			assert.equal((await messages(ownChat)).length, 1);
		}
		const mine = await newChat();
		assert.equal((await capture(session, mine)).status, 200);
		assert.equal((await transcribe(session, { chatId: mine })).includes('"error"'), false);
	});

	await t.test('a transcript page needs the permission to create', async () => {
		const quote = (text: string) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line)).find(({ type }: Json) => type === 'quote');
		for (const [auth, page] of [[await mint(owner, [VOICE]), false], [await mint(owner, [VOICE, 'things.create']), true], [session, true]] as [Auth, boolean][]) {
			const text = await transcribe(auth);
			assert.equal(text.includes('"error"'), false, text);
			assert.equal(!!quote(text).page?.id, page, text);
			assert.equal((await messages(JSON.parse(text.split('\n')[0]).chatId)).length, 2);
		}
	});

	// ── receipts ──
	await t.test('a receipt names a Thing that the reader may read', async () => {
		const kept = await save('data', { title: word('kept') }), open = await save('data', { title: word('open') }, { acl: ['tt:all'] }), calls = [kept, open].map(({ id }) => ({ name: 'get_thing', input: { id } })), title = (thing: Json) => thing.crystal.title as string;
		const chatId = await newChat();
		assert.ok((await turn(session, { chatId, text: `Run ${script(calls[0])}` })).read.includes(title(kept)));
		assert.ok((await turn(session, { chatId, text: `Run ${script(calls[1])}` })).read.includes(title(open)));
		assert.ok((await turn(session, { chatId, text: `Run ${script({ name: 'search_things', input: { query: title(kept) } })}` })).status === 200);
		const receipts = (read: string) => read.slice(read.indexOf('Recorded tool receipts'));
		for (const [name, auth, reads] of [['a token', await mint(owner, [CHAT]), false], ['an app', await connect(owner, [CHAT]), false], ['with things.read', await mint(owner, [CHAT, 'things.read']), true], ['the owner', session, true]] as [string, Auth, boolean][]) {
			const read = receipts((await turn(auth, { chatId, text: 'Hello' })).read);
			assert.ok(read.includes('get_thing'), `${name}, the tool`);
			assert.equal(read.includes(title(kept)), reads, `${name}, the private title`);
			assert.ok(read.includes(title(open)), `${name}, the public title`);
		}
		// A stored link that is not an address names nothing.
		const [{ id: replyId }] = (await messages(chatId)).filter(({ lopu }) => lopu?.toolCalls?.length);
		assert.equal((await rows.updateOne({ shareId: replyId }, { $set: { 'crystal.lopu.toolCalls': ['/thing/%zz', 'http://['].map((href) => ({ name: 'get_thing', ok: true, summary: title(kept), links: [{ label: title(kept), href }] })) } } as any)).matchedCount, 1);
		const reader = await mint(owner, [CHAT, 'things'], { visibility: 'private' }), asThing = await request(`/api/v1/things?id=${replyId}`, 'GET', undefined, reader);
		assert.equal(asThing.status, 200, asThing.text.slice(0, 200));
		assert.equal(asThing.text.includes(title(kept)), false);
		assert.equal((await turn(await mint(owner, [CHAT]), { chatId, text: 'Hello' })).status, 200);
		const granted = await mint(owner, [CHAT, 'things'], GRANTED), mine = await newChat(granted), made = await save('data', { title: word('made') }, {}, granted);
		await turn(session, { chatId: mine, text: `Run ${script(calls[0], { name: 'get_thing', input: { id: made.id } })}` });
		assert.equal((await request('/api/v1/things/acl', 'POST', { id: mine, operation: 'add', family: 'token', entries: [`tt:token/${idOf(granted)}`] }, session)).status, 200);
		const { read } = await turn(granted, { chatId: mine, text: 'Hello' });
		assert.deepEqual([read.includes(title(kept)), read.includes(title(made))], [false, true]);
	});
});
