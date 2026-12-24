import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { waitToRetry } from '../../../tests/waitToRetry';
import { callThingtimeTool } from '../chatgpt/plugin';
import { mutationDigest, type MutationStore } from '../chatgpt/mutationStore';
import { continuationRequestId } from './continuationCore';
import { usedPartsRequests } from '../../../utils/ownerEdit';
import { recordingId, recordingJobState } from './recordingsStore';

// Send to Lopu uses a transcript as its owner last saw it. "Condition n" and
// "point n" name the rule that a test covers. Needs the same disposable stack
// as credentialReach.integration.test.ts; the
// worker runs in this process and saves the text that a test gives it.
const base = process.env.TT_SHARED_TEST_URL, admin = process.env.TT_SHARED_ADMIN_COOKIE, port = Number(process.env.TT_LOPU_MODEL_PORT), mongoUrl = process.env.TT_SHARED_TEST_MONGO;
type Json = Record<string, any>;
type Auth = Record<string, string>;
type Call = { name: string; input: Json };

const raw = async (path: string, method: string, body: Json | undefined, auth: Auth): Promise<{ status: number; text: string }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', ...auth }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const text = await response.text();
		if (response.status !== 429) return { status: response.status, text };
		await waitToRetry(response);
	}
};
const request = async (path: string, method = 'GET', body?: Json, auth: Auth = {}): Promise<{ status: number; data: Json; text: string }> => {
	const { status, text } = await raw(path, method, body, auth);
	return { status, text, data: text.startsWith('{') && !text.includes('\n') ? JSON.parse(text) : {} };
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
});const word = (name = 'word') => `${name}${randomUUID().replace(/-/g, '')}`;
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const ELSEWHERE = 'transcript_as_seen_elsewhere';
const JOB = 'lopu-recording-job', CHANGED = 'transcript-changed';
/** What the comment editor sends with the owner's own edit. */
const editor = (text: string) => ({ 'X-Thingtime-Owner-Edit': sha256(text.trim()) });
type Used = { id: string; hash: string };
const usedBy = (parts: Used[]) => editor(parts.map(({ id, hash }) => `${id}:${hash}`).join('\n'));
/** One part of a transcript of several parts, without its heading. */
const PART = 930;

/** Runs the tool calls of a script that a message names. */
const provider = async () => {
	const scripts = new Map<string, Json[]>(), received: string[] = [], state = { failure: '', cut: false, next: '', first: null as null | (() => Promise<unknown>) };
	const server = createServer(async (incoming, outgoing) => {
		let raw = '';
		for await (const chunk of incoming) raw += chunk;
		const answer = (value: Json, status = 200) => outgoing.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
		if (incoming.method !== 'POST') return answer({ object: 'list', data: [] });
		received.push(raw);
		const first = state.first;
		state.first = null;
		await first?.();
		if (state.failure) return answer({ error: { message: state.failure, type: 'invalid_request_error', code: 'context_length_exceeded' } }, 400);
		const chunk = (delta: Json, finish: string | null) => `data: ${JSON.stringify({ id: 'reply', object: 'chat.completion.chunk', created: 1, model: 'gpt-4o-mini', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
		if (state.cut) { outgoing.writeHead(200, { 'Content-Type': 'text/event-stream' }).write(chunk({ role: 'assistant', content: 'One moment' }, null)); setTimeout(() => outgoing.destroy(), 100); return; }
		const last = JSON.stringify((JSON.parse(raw).messages as Json[]).filter(({ role }) => role === 'user').at(-1)?.content);
		const script = !last.includes('tt-tool-result') && scripts.get(state.next || (/script-[0-9a-f-]{36}/.exec(last)?.[0] ?? ''));
		const content = script ? script.map((call) => `\`\`\`tt-tool\n${JSON.stringify(call)}\n\`\`\``).join('\n') : 'Done.';
		outgoing.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`${chunk({ role: 'assistant', content }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`);
	});
	await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
	return { scripts, received, state, close: () => { server.closeAllConnections(); server.close(); } };
};

test('a transcript as its owner last saw it', { skip: !(base && admin && port && mongoUrl) && 'Set TT_SHARED_TEST_URL, TT_SHARED_ADMIN_COOKIE, TT_LOPU_MODEL_PORT and TT_SHARED_TEST_MONGO' }, async (t) => {
	for (const url of [base!, mongoUrl!]) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost)$/);
	process.env.MONGODB_CONNECTION_STRING = mongoUrl;
	const { processRecordingJob } = await import('./recordingsWorker');
	const model = await provider(), mongo = await new MongoClient(mongoUrl!).connect(), rows = mongo.db().collection('things_v2');
	t.after(async () => { model.close(); await mongo.db(ELSEWHERE).dropDatabase(); await mongo.close(); });
	const adminAuth = { Cookie: admin! }, adminId = (await request('/api/v1/auth/me', 'GET', undefined, adminAuth)).data.user.id;
	const recordingWork = (on: boolean) => post('/api/v1/admin/automation-switches', { changes: { 'scheduled.recordings-run': on } }, { ...adminAuth, 'x-thingtime-expected-actor': adminId });
	await recordingWork(false);
	let owner: Auth & { id: string }, session: Auth, token: Auth, watch: Auth;
	/** An account answers forty turns in ten minutes, so each group of tests has its own. */
	const nextOwner = async () => {
		owner = await signUp();
		session = { Cookie: owner.Cookie };
		await post('/api/v1/admin/users/lopu-access', { userId: owner.id, verified: true }, adminAuth);
		await post('/api/v1/admin/lopu/credits', { userId: owner.id, credits: 1000, reason: 'Test' }, adminAuth);
		token = await mint(owner, ['things', 'lopu.recordings', 'lopu.chat'], { allowGet: true });
		for (const scope of ['public', 'private']) await post('/api/v1/admin/users/public-uploads', { userId: owner.id, enabled: true, scope }, adminAuth);
		watch = await (async () => {
			const device = { name: 'Watch', platform: 'watchos' }, { pairing } = await post('/api/v1/watch/pairing', { op: 'start', device, descriptor: device }, {}), credential = `ttnode_${randomBytes(32).toString('base64url')}`;
			await post('/api/v1/watch/pairing', { op: 'approve', pairingId: pairing.pairingId, userCode: pairing.userCode }, session);
			await post('/api/v1/watch/pairing', { op: 'claim', pairingId: pairing.pairingId, deviceCode: pairing.deviceCode, credential }, {});
			return { Authorization: `Bearer ${credential}` };
		})();
		await post('/api/v1/lopu/recordings', { op: 'settings', settings: { enabled: true, createNotes: false, createTodos: false } }, session);
	};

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
	// ── a recording, from the worker to Send ──
	const act = (op: string, body: Json, auth: Auth = session) => request('/api/v1/lopu/recordings', 'POST', { op, ...body }, auth);
	const settled = async (id: string, done: (job: Json) => boolean): Promise<Json> => {
		await recordingWork(true);
		try {
			for (let round = 0; round < 60; round += 1) {
				const job = await jobOf(id);
				if (done(job)) return job;
				await request('/api/v1/lopu/recordings/run', 'POST', {}, adminAuth);
				await new Promise((resolve) => setTimeout(resolve, 200));
			}
			throw new Error('The recording did not settle.');
		} finally { await recordingWork(false); }
	};
	type Recording = { postId: string; job: string; ids: string[]; attachmentId: string };
	/** A recording that the worker transcribed; `old` as an earlier release left it. */
	const recorded = async (transcript: string, { old = false } = {}): Promise<Recording> => {
		const upload = await uploadSound(watch, 'post');
		const made = await post('/api/v1/watch/things', { shareId: `watch-upload-${randomUUID()}`, attachmentIds: [upload.id], title: 'Recording', text: '', metadata: {} }, watch), postId = made.post.id ?? made.post.shareId;
		assert.equal((await act('queue', { postId })).status, 200);
		const id = recordingId('job', owner.id, postId, upload.id);
		const claimed = await rows.findOneAndUpdate({ shareId: id, thingtime: JOB, 'crystal.status': 'queued' }, { $set: { lease: randomUUID(), leaseUntil: new Date(Date.now() + 300_000), 'crystal.status': 'processing' }, $inc: { 'crystal.attempts': 1 } }, { returnDocument: 'after' });
		assert.equal(await processRecordingJob(claimed, { transcribe: async () => transcript, analyze: async () => [] }), 'done', (await jobOf(id)).crystal.error);
		const job = await jobOf(id);
		if (old) await rows.updateOne({ shareId: id }, { $unset: { transcriptHashes: '' } });
		return { postId, job: id, ids: recordingJobState(job).commentIds, attachmentId: upload.id };
	};
	const jobOf = async (id: string) => (await rows.findOne({ shareId: id, thingtime: JOB })) as Json;
	const textOf = async (id: string) => ((await rows.findOne({ shareId: id })) as Json)?.crystal.text as string;
	const handedOver = ({ job }: Recording) => settled(job, ({ crystal }) => !['queued', 'started'].includes(crystal.handoffStatus));
	const send = async (recording: Recording) => {
		const from = model.received.length, asked = await act('send-to-lopu', { postId: recording.postId });
		assert.equal(asked.status, 200, asked.text);
		const { crystal } = await handedOver(recording);
		return { status: crystal.handoffStatus as string, reason: crystal.handoffReason as string | undefined, chatId: crystal.handoffChatId as string | undefined, read: model.received.slice(from).join('\n') };
	};
	const sent = async (recording: Recording, ...words: string[]) => {
		const result = await send(recording);
		assert.equal(result.status, 'sent');
		for (const said of words) assert.ok(result.read.includes(said), 'The model reads the transcript.');
		return result;
	};
	const refused = async (recording: Recording, ...words: string[]) => {
		const { status, reason, chatId, read } = await send(recording);
		assert.deepEqual({ status, reason, chatId, read }, { status: 'needs-attention', reason: CHANGED, chatId: undefined, read: '' });
		for (const said of words) assert.equal(read.includes(said), false);
	};
	const raw429 = async (path: string, body: Json) => (await fetch(new URL(path, base), { method: 'POST', headers: { 'Content-Type': 'application/json', ...session }, body: JSON.stringify(body) })).status;
	const patch = (auth: Auth, id: string, body: Json) => request('/api/v1/things', 'PATCH', { id, ...body }, auth);
	const changed = async (auth: Auth, id: string, text: string) => {
		const answer = await patch(auth, id, { crystal: { text } });
		assert.equal(answer.status, 200, answer.text);
	};
	const shown = async ({ job }: Recording, auth: Auth = session, query = '') => request(`/api/v1/lopu/recordings?transcriptJobId=${job}${query}`, 'GET', undefined, auth);
	const use = ({ job }: Recording, parts: Used[], auth: Auth = session, header: Auth = usedBy(parts.map(({ id, hash }) => ({ id, hash })))) =>
		act('use-transcript', { id: job, parts: parts.map(({ id, hash }) => ({ id, hash })) }, { ...auth, ...header });
	const both = [['a saved transcript', {}], ['a transcript from an earlier release', { old: true }]] as const;

	/** Brings back the version `back` changes before the newest one. */
	const fromHistory = async (id: string, back: number, recover = false) => {
		const scope = `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home`, { data } = await request(`${scope}&thingId=${id}`, 'GET', undefined, session);
		const step = { mode: 'restore', eventId: data.entries[back].event.id, ...(recover ? { recover } : { choices: {} }) };
		const { preview } = await post(scope, { command: 'preview-version', ...step }, session);
		return request(scope, 'POST', { command: 'apply-version', ...step, operationId: randomUUID(), expectedHeadId: preview.expectedHeadId, expectedRecovery: preview.recoveryFingerprint }, session);
	};

	// ── who writes the text ──
	await nextOwner();
	for (const [name, options] of both) await t.test(`${name} is sent as it was saved`, async () => {
		const said = word();
		await sent(await recorded(said, options), said);
	});

	await t.test('point 4: the text is compared as it is stored', async () => {
		const tail = word();
		for (const [name, transcript] of [['a part that ends in a space', `${'a'.repeat(PART - 1)} ${tail}`], ['a part of exactly the full length', `${'a'.repeat(PART)}${tail}`], ['one full part', 'a'.repeat(PART)], ['a wide character at the cut', `${'a'.repeat(PART - 1)}🦄${tail}`]] as const) {
			const recording = await recorded(transcript), { transcriptHashes } = await jobOf(recording.job);
			assert.deepEqual(transcriptHashes, Object.fromEntries(await Promise.all(recording.ids.map(async (id) => [id, sha256(await textOf(id))]))), name);
			await sent(recording, ...(transcript.includes(tail) ? [tail] : []));
		}
	});

	for (const [name, options] of both) await t.test(`ruling 5: ${name}, changed by`, async (t) => {
		await t.test('its owner in the comment editor', async () => {
			const recording = await recorded(word(), options), said = word();
			await changed({ ...session, ...editor(said) }, recording.ids[0], said);
			await sent(recording, said);
		});
		await t.test('a token', async () => {
			const recording = await recorded(word(), options), said = word();
			await changed(token, recording.ids[0], said);
			await refused(recording, said);
		});
		await t.test('a token that names the editor', async () => {
			const recording = await recorded(word(), options), said = word();
			await changed({ ...token, ...editor(said) }, recording.ids[0], said);
			await refused(recording, said);
		});
		await t.test('an Action step in the owner’s browser', async () => {
			const recording = await recorded(word(), options), said = word();
			await changed(session, recording.ids[0], said);
			await refused(recording, said);
		});
		await t.test('a Lopu tool in the owner’s turn', async () => {
			const recording = await recorded(word(), options), said = word(), script = `script-${randomUUID()}`, chat = await post('/api/v1/lopu/chats', { title: 'Edits', accessMode: 'full' }, session);
			model.scripts.set(script, [{ name: 'update_thing', input: { id: recording.ids[0], crystal: { text: said } } }]);
			const turn = await request('/api/v1/lopu/chats/reply', 'POST', { requestId: randomUUID(), chatId: chat.chat.id, text: script }, session);
			assert.equal(turn.status, 200, turn.text);
			assert.equal(await textOf(recording.ids[0]), said, turn.text);
			await refused(recording, said);
		});
		await t.test('a saved Action', async () => {
			const first = word(), recording = await recorded(first, options), said = word();
			const action = (await post('/api/v1/things', { thingtime: ['action'], acl: ['tt:user'], crystal: { name: 'Edit', inputs: [], capabilities: [{ capability: 'things.update' }], steps: [{ op: 'things.update', id: recording.ids[0], values: { text: said } }] } }, session)).thing;
			await request('/api/v1/actions/run', 'POST', { action: action.id, inputs: {} }, session);
			await (await textOf(recording.ids[0]) === said ? refused(recording, said) : sent(recording, first));
		});
		await t.test('an earlier version from History', async () => {
			const recording = await recorded(word(), options), [said, last] = [word(), word()], id = recording.ids[0];
			await changed(token, id, said);
			await changed({ ...session, ...editor(last) }, id, last);
			await fromHistory(id, 1);
			await (await textOf(id) === said ? refused(recording, said) : sent(recording, last));
		});
		await t.test('a recovery from History', async () => {
			const recording = await recorded(word(), options), said = word(), id = recording.ids[0];
			await changed(token, id, said);
			assert.equal((await request('/api/v1/things', 'DELETE', { id }, session)).status, 200);
			await fromHistory(id, 0, true).catch(() => null);
			assert.ok([said, undefined].includes(await textOf(id)));
			await refused(recording, said);
		});
	});

	// ── the sign of the comment editor ──
	await nextOwner();
	const unsigned = async (name: string, write: (id: string, said: string, sign: Auth) => Promise<unknown>) => t.test(`the editor’s sign counts for nothing with ${name}`, async () => {
		const recording = await recorded(word()), said = word(), [id] = recording.ids;
		await write(id, said, { ...session, ...editor(said) });
		if (await textOf(id) === said) await refused(recording, said);
		else assert.deepEqual((await jobOf(recording.job)).transcriptHashes, { [id]: sha256(await textOf(id)) });
	});
	await unsigned('the hash of another text', (id, said) => changed({ ...session, ...editor(word()) }, id, said));
	await unsigned('a value that is no hash', (id, said) => changed({ ...session, 'X-Thingtime-Owner-Edit': '1' }, id, said));
	await unsigned('PUT', async (id, text, auth) => request('/api/v1/things', 'PUT', { id, thingtime: ['comment'], targetId: (await rows.findOne({ shareId: id }))!.targetId, crystal: { text } }, auth));
	await unsigned('the update route', (id, text, auth) => request('/api/v1/things/update', 'POST', { id, crystal: { text } }, auth));
	await unsigned('a bulk change', (id, text, auth) => request('/api/v1/things/bulk', 'POST', { op: 'update', ids: [id], crystal: { text } }, auth));
	await unsigned('the GET bridge', (id, text) => request(`/api/v1/get?token=${encodeURIComponent(token.Authorization.slice(7))}&op=update&body=${encodeURIComponent(JSON.stringify({ id, crystal: { text } }))}`, 'GET', undefined, editor(text)));
	await unsigned('a paired device', (id, said) => patch({ ...watch, ...editor(said) }, id, { crystal: { text: said } }));
	await unsigned('another website', (id, said, auth) => patch({ ...auth, Origin: 'https://example.com' }, id, { crystal: { text: said } }));
	await t.test('no website may send the editor’s sign', async () => {
		for (const path of ['/api/v1/things', '/api/v1/lopu/recordings', '/api/v1/capabilities']) for (const [Origin, method] of [['https://example.com', 'PATCH'], ['https://example.com', 'POST'], ['null', 'PATCH']] as const) {
			const response = await fetch(new URL(path, base), { method: 'OPTIONS', headers: { Origin, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'content-type, x-thingtime-owner-edit' } });
			assert.equal(/owner-edit|\*/i.test(response.headers.get('access-control-allow-headers') ?? ''), false, path);
		}
	});

	// ── every way to write ──
	await nextOwner();
	const WRITES: Record<string, (id: string, said: string, recording: Recording) => Promise<unknown>> = {
		'PATCH /things': (id, text) => changed(token, id, text),
		'POST /things/update': (id, text) => post('/api/v1/things/update', { id, crystal: { text } }, token),
		'PUT /things': async (id, text) => { const answer = await request('/api/v1/things', 'PUT', { id, thingtime: ['comment'], targetId: (await rows.findOne({ shareId: id }))!.targetId, crystal: { text } }, token); assert.equal(answer.status, 200, answer.text); },
		'the GET bridge': async (id, text) => { const answer = await request(`/api/v1/get?token=${encodeURIComponent(token.Authorization.slice(7))}&op=update&body=${encodeURIComponent(JSON.stringify({ id, crystal: { text } }))}`); assert.equal(answer.status, 200, answer.text); },
		'a mutation plan': async (id, text) => {
			const { receipt } = await tool('preview_thingtime_mutation', { operations: [{ action: 'update', id, patch: { crystal: { text } } }] });
			const applied = await tool('apply_thingtime_mutation', { receipt, confirmed: true });
			assert.equal(applied.error, undefined, applied.error);
		},
		'a delete': async (id) => { const answer = await request('/api/v1/things', 'DELETE', { id }, token); assert.equal(answer.status, 200, answer.text); },
		'a delete and a new comment with its id': async (id, text, { postId }) => {
			assert.equal((await request('/api/v1/things', 'DELETE', { id }, token)).status, 200);
			await post('/api/v1/things', { shareId: id, thingtime: ['comment'], targetId: postId, crystal: { text } }, token);
		}
	};
	const kept = new Map<string, { value: unknown; digest: string }>(), keptAt = (...parts: unknown[]) => JSON.stringify(parts);
	const mutationStore: MutationStore = {
		put: async (scope, kind, id, value) => { kept.set(keptAt(scope, kind, id), { value: JSON.parse(JSON.stringify(value)), digest: mutationDigest(value) }); return 'saved'; },
		get: async (scope, kind, id) => kept.get(keptAt(scope, kind, id)) ?? null,
		claim: async () => true,
		historyIds: async () => []
	};
	const tool = (name: string, args: Json) => {
		process.env.THINGTIME_CHATGPT_ALLOWED_ENDPOINTS = new URL(base!).origin;
		return callThingtimeTool(name, args, {
			session: { jti: 'session', userId: owner.id, meta: { resource: base } }, connection: null, mutationStore,
			bundle: { version: 1, defaultConnectionId: 'one', connections: [{ id: 'one', label: 'One', endpoint: base, token: token.Authorization.slice(7), user: { id: owner.id, username: 'lopu', displayName: 'Lopu' }, scopes: ['things'], connectedAt: new Date().toISOString() }] }
		} as any) as Promise<Json>;
	};
	for (const [name, options] of both) await t.test(`ruling 6: ${name}, after a credential’s`, async (t) => {
		for (const [way, write] of Object.entries(WRITES)) await t.test(way, async () => {
			const recording = await recorded(word(), options), said = word();
			await write(recording.ids[0], said, recording);
			if (!way.startsWith('a delete') || way.endsWith('id')) assert.equal(await textOf(recording.ids[0]), said);
			await refused(recording, said);
		});
	});

	await t.test('ruling 6: a write that leaves the text sends it', async () => {
		const said = word(), recording = await recorded(said), [id] = recording.ids;
		assert.equal((await patch(token, id, { tags: ['kept'] })).status, 200);
		const folder = (await post('/api/v1/things', { thingtime: ['folder'], crystal: { name: 'Folder' } }, session)).thing.id;
		assert.equal((await patch(token, id, { folderId: folder })).status, 200);
		assert.equal((await post('/api/v1/things/bulk', { op: 'archive', ids: [id] }, session)).succeeded, 1);
		for (const op of ['archive', 'delete']) assert.equal((await request('/api/v1/things/bulk', 'POST', { op, ids: [id] }, token)).status, 401);
		await sent(recording, said);
	});

	await t.test('condition 6: the earliest text stays the one to compare with', async () => {
		const first = word(), recording = await recorded(first, { old: true }), [id] = recording.ids, saved = await textOf(id);
		for (const text of [word(), word()]) await changed(token, id, text);
		assert.deepEqual((await jobOf(recording.job)).transcriptHashes, { [id]: sha256(saved) });
		await refused(recording);
	});
	await t.test('condition 6: a text that is back as it was is sent', async () => {
		const first = word(), recording = await recorded(first, { old: true }), [id] = recording.ids, saved = await textOf(id);
		await changed(token, id, word());
		await changed(token, id, saved);
		await sent(recording, first);
	});
	await t.test('condition 6: a comment stays with its recording', async () => {
		const said = word(), recording = await recorded(said, { old: true }), other = await recorded(word()), [id] = recording.ids;
		for (const body of [{ targetId: other.postId }, { thingtime: ['data'] }, { deletedAt: new Date().toISOString() }, { parentId: other.postId }]) await patch(token, id, body);
		const row = (await rows.findOne({ shareId: id }))!;
		assert.deepEqual([row.targetId, row.thingtime, row.deletedAt, row.parentId], [recording.postId, ['comment'], undefined, undefined]);
		await sent(recording, said);
	});

	await t.test('condition 4 and 5: an owner’s edit that keeps the text', async () => {
		const recording = await recorded(word()), [id] = recording.ids, said = word();
		await changed(token, id, said);
		assert.equal((await patch({ ...session, ...editor(await textOf(id)) }, id, { tags: ['kept'] })).status, 200);
		await changed({ ...session, ...editor(said) }, id, said);
		await refused(recording, said);
	});

	await t.test('condition 7: a part that is gone', async () => {
		const recording = await recorded(`${'a'.repeat(PART)}${word()}`);
		assert.equal((await request('/api/v1/things', 'DELETE', { id: recording.ids[0] }, session)).status, 200);
		await refused(recording);
		const { data } = await shown(recording);
		assert.deepEqual([data.transcript.changed, data.transcript.missing], [[], [1]]);
		const used = await use(recording, data.transcript.parts);
		assert.equal(used.status, 200, used.text);
		assert.equal((await handedOver(recording)).crystal.handoffStatus, 'sent');
	});

	// ── a selected database ──
	await nextOwner();
	const elsewhereUrl = (() => { const url = new URL(mongoUrl!); url.pathname = `/${ELSEWHERE}`; return url.href; })();
	const there = mongo.db(ELSEWHERE).collection('things_v2');
	const copied = async (id: string, text: string) => { const { _id, timelineHeadId, ...row } = (await rows.findOne({ shareId: id }))!; await there.insertOne({ ...row, crystal: { ...row.crystal, text } } as any); };
	await t.test('point 5: a change in a selected database, then the same text at home', async () => {
		const recording = await recorded(word(), { old: true }), [id] = recording.ids, said = word();
		await copied(id, said);
		await changed({ ...token, 'x-tt-mongo-url': elsewhereUrl }, id, word());
		await changed(token, id, said);
		await refused(recording, said);
	});
	for (const [name, auth] of [['a credential', () => token], ['the owner', (text: string) => ({ ...session, ...editor(text) })]] as const) await t.test(`point 5: a change in a selected database by ${name} leaves the recording as it was`, async () => {
		for (const old of [false, true]) {
			const said = word(), other = word(), recording = await recorded(said, { old }), [id] = recording.ids, before = await jobOf(recording.job);
			await copied(id, await textOf(id));
			await changed({ ...auth(other), 'x-tt-mongo-url': elsewhereUrl }, id, other);
			assert.deepEqual(await jobOf(recording.job), before);
			await sent(recording, said);
		}
	});
	await t.test('point 5: a change that is refused leaves no hash', async () => {
		const recording = await recorded(word(), { old: true });
		assert.equal((await patch(token, recording.ids[0], { crystal: { text: word() }, expectedUpdatedAt: new Date(0).toISOString() })).status, 409);
		assert.equal((await jobOf(recording.job)).transcriptHashes, undefined);
	});

	await t.test('a change that adds no History keeps the text to compare with', async (t) => {
		const { createThing, updateThing, deleteThing, deleteThingsAtomically } = await import('../things/things'), noHistory = { recordsOwnHistory: true };
		const versions = async (id: string) => (await request(`/api/v1/timeline?ownerId=${owner.id}&dataPlane=home&thingId=${id}`, 'GET', undefined, session)).data.entries?.length;
		await t.test('an update', async () => {
			const said = word(), text = word(), recording = await recorded(said, { old: true }), [id] = recording.ids, saved = await textOf(id), before = await versions(id);
			assert.equal((await updateThing(owner.id, id, { crystal: { text: `🦄 Lopu transcription\n\n${text}` } }, noHistory)).ok, true);
			assert.equal(await versions(id), before);
			assert.deepEqual((await jobOf(recording.job)).transcriptHashes, { [id]: sha256(saved) });
			await refused(recording, text);
		});
		await t.test('a part that comes back', async () => {
			const text = word(), recording = await recorded(word(), { old: true }), [id] = recording.ids;
			await rows.deleteOne({ shareId: id });
			const made = await createThing(owner.id, { shareId: id, thingtime: ['comment'], crystal: { text: `🦄 Lopu transcription\n\n${text}` }, targetId: recording.postId } as any, null, null, noHistory);
			assert.equal(made.ok, true, JSON.stringify(made));
			await refused(recording, text);
		});
		for (const [name, remove] of [['a deletion', (row: any) => deleteThing(owner.id, row.shareId)], ['a deletion with others', (row: any) => deleteThingsAtomically([row])]] as const) await t.test(name, async () => {
			const recording = await recorded(word(), { old: true }), [id] = recording.ids, saved = await textOf(id);
			const row = await rows.findOneAndUpdate({ shareId: id }, { $set: { sandboxExpiresAt: new Date(Date.now() + 3_600_000) } }, { returnDocument: 'after' });
			await remove(row);
			assert.equal(await rows.countDocuments({ shareId: id }), 0);
			assert.deepEqual((await jobOf(recording.job)).transcriptHashes, { [id]: sha256(saved) });
			await refused(recording);
		});
	});

	await t.test('a comment keeps its owner', async () => {
		const recording = await recorded(word(), { old: true }), [id] = recording.ids, other = await signUp();
		for (const auth of [token, session]) for (const body of [{ ownerId: other.id }, { ownerId: other.id, crystal: { text: await textOf(id), ownerId: other.id } }]) {
			await patch(auth, id, body);
			await request('/api/v1/things', 'PUT', { id, thingtime: ['comment'], targetId: recording.postId, crystal: { text: await textOf(id) }, ...body }, auth);
			await request('/api/v1/things/bulk', 'POST', { op: 'update', ids: [id], ...body }, auth);
		}
		assert.equal((await rows.findOne({ shareId: id }))!.ownerId, owner.id);
	});

	await t.test('a change that stops half way leaves no hash', async () => {
		const { withMongoTransaction } = await import('../mongodb/collections'), { keepTranscriptHash } = await import('./transcriptCheck');
		const recording = await recorded(word(), { old: true }), [id] = recording.ids, before = (await rows.findOne({ shareId: id }))!, after = { ...before, crystal: { ...before.crystal, text: word() } };
		let kept: unknown;
		await assert.rejects(withMongoTransaction(async (session: any) => {
			const { getHomeThingsCollection } = await import('../mongodb/collections'), things = await getHomeThingsCollection();
			await things.updateOne({ _id: before._id } as any, { $set: { crystal: after.crystal } }, { session });
			await keepTranscriptHash(things, before as any, after as any, undefined, session);
			kept = ((await things.findOne({ shareId: recording.job } as any, { session })) as any).transcriptHashes;
			throw new Error('Stopped');
		}), /Stopped/);
		assert.deepEqual(kept, { [id]: sha256(before.crystal.text) });
		assert.equal((await jobOf(recording.job)).transcriptHashes, undefined);
		assert.equal(await textOf(id), before.crystal.text);
	});

	// ── what the turn reads ──
	await nextOwner();
	await t.test('a recording that was loaded before a change', async (t) => {
		const { readTranscriptParts, seenTranscript } = await import('./transcriptCheck'), headed = (text: string) => `🦄 Lopu transcription\n\n${text}`;
		const seenOf = async (job: Json) => { const parts = await readTranscriptParts(job); return [parts.map(({ seen }) => seen), seenTranscript(parts)]; };
		await t.test('a part that changed', async () => {
			const said = word(), recording = await recorded(said, { old: true }), job = await jobOf(recording.job);
			assert.deepEqual(await seenOf(job), [[true], headed(said)]);
			await changed(token, recording.ids[0], headed(word()));
			assert.deepEqual(await seenOf(job), [[false], null]);
		});
		await t.test('a part that changed during the turn of another recording', async () => {
			const said = word(), [one, two] = [await recorded(word()), await recorded(word(), { old: true })], from = model.received.length;
			for (const { postId } of [one, two]) assert.equal((await act('send-to-lopu', { postId })).status, 200);
			// One run, in this process, loads both before the first turn starts.
			Object.assign(process.env, { LOPU_CHAT_PROVIDER: 'openai', LOPU_OPENAI_TOOLS: 'text', LOPU_OPENAI_MODEL: 'gpt-4o-mini', OPENAI_API_KEY: 'test', OPENAI_BASE_URL: `http://127.0.0.1:${port}/v1` });
			model.state.failure = 'This model’s maximum context length is 8192 tokens.';
			model.state.first = () => changed(token, two.ids[0], headed(said));
			try { assert.deepEqual(await (await import('./recordingHandoff')).runRecordingHandoffs(), { sent: 0 }); } finally { model.state.failure = ''; }
			assert.equal(await textOf(two.ids[0]), headed(said));
			const states = await Promise.all([one, two].map(async ({ job }) => { const { crystal } = await jobOf(job); return [crystal.handoffStatus, crystal.handoffReason, !!crystal.handoffChatId]; }));
			assert.deepEqual(states, [['needs-attention', 'model-input-full', true], ['needs-attention', CHANGED, false]]);
			assert.equal(model.received.slice(from).join('\n').includes(said), false);
		});
		for (const [name, options] of both) await t.test(`${name}, whose job is gone`, async () => {
			const recording = await recorded(word(), options), job = await jobOf(recording.job);
			await rows.deleteOne({ shareId: recording.job });
			assert.deepEqual(await seenOf(job), [[false], null]);
		});
	});

	await t.test('condition 1 and 3: a transcript of 25 parts is sent in full', async () => {
		const marks = Array.from({ length: 25 }, () => word()), recording = await recorded(marks.map((mark) => mark.padEnd(PART, 'x')).join(''));
		assert.equal(recording.ids.length, 25);
		const { read } = await sent(recording, ...marks);
		for (const id of recording.ids) assert.equal(read.includes(id), false, 'The message names no comment to read.');
	});
	const long = () => { const first = word(), last = word(); return { first, last, transcript: `${first.padEnd(8 * PART, 'x')}${last}` }; };
	const reply = async (body: Json) => { const from = model.received.length, answer = await request('/api/v1/lopu/chats/reply', 'POST', { requestId: randomUUID(), ...body }, session); assert.equal(answer.status, 200, answer.text); return model.received.slice(from).join('\n'); };
	await t.test('condition 2: a later turn reads the transcript that was sent', async () => {
		const { first, last, transcript } = long(), { chatId } = await sent(await recorded(transcript), first, last);
		const read = await reply({ chatId, text: 'Go on' });
		assert.deepEqual([read.includes(first), read.includes(last)], [true, true]);
	});
	await t.test('condition 2: a later turn after a change', async () => {
		const { first, transcript } = long(), recording = await recorded(transcript), { chatId } = await sent(recording, first), said = word();
		await changed(token, recording.ids[1], said);
		const read = await reply({ chatId, text: 'Go on' });
		assert.deepEqual([read.includes(said), read.includes(first), recording.ids.some((id) => read.includes(id))], [false, false, false]);
		assert.match(read, /transcript of this recording changed after it was sent/);
		const { data } = await request(`/api/v1/chats/messages?chatId=${chatId}`, 'GET', undefined, session);
		assert.deepEqual((data.messages as Json[]).filter((message) => message.recording).map((message) => message.recording), [{ thingId: recording.postId, changed: true }]);
	});
	await t.test('condition 2: a later turn after a change does not read the comments again by itself', async () => {
		const { first, transcript } = long(), recording = await recorded(transcript), { chatId } = await sent(recording, first), said = word(), script = `script-${randomUUID()}`;
		await changed(token, recording.ids[1], said);
		model.scripts.set(script, [{ name: 'get_thing', input: { id: recording.ids[1], path: '/' } }]);
		await reply({ chatId, text: script });
		const read = await reply({ chatId, text: 'Go on' });
		assert.equal(read.includes(said), false);
		assert.match(read, /transcript of this recording changed after it was sent/);
	});
	await t.test('condition 2: a confirmed step after a change', async () => {
		const { transcript } = long(), recording = await recorded(transcript), { chatId } = await sent(recording), said = word(), script = `script-${randomUUID()}`;
		const note = (await post('/api/v1/things', { thingtime: ['data'], crystal: { title: 'Note' } }, session)).thing.id;
		model.scripts.set(script, [{ name: 'delete_thing', input: { id: note } }]);
		const asked = await request('/api/v1/lopu/chats/reply', 'POST', { requestId: randomUUID(), chatId, text: script }, session), card = asked.text.split('\n').filter(Boolean).map((line) => JSON.parse(line)).find(({ type }) => type === 'confirm');
		assert.ok(card, asked.text);
		await changed(token, recording.ids[1], said);
		const read = await reply({ chatId, text: 'Confirmed', confirmations: [{ key: card.key ?? card.confirmKey, token: card.token }] });
		assert.equal(read.includes(said), false);
		assert.match(read, /transcript of this recording changed after it was sent/);
	});
	// ── what the tools of that chat return ──
	await nextOwner();
	const NOT_HERE = 'This part of the transcript changed after it was sent and is not available here.';
	/** A sent recording with a part that changed, one that was added and one that is gone; `ask` runs every reading tool on them. */
	const withChanges = async (chatId: string, recording: Recording, first: string, accessMode = 'full') => {
		const said = `${word()} the changed words of this part`, added = `${word()} the added words of this part`, note = word(), [kept, moved, gone] = recording.ids;
		await post('/api/v1/lopu/chats/update', { chatId, accessMode }, session);
		await changed(token, moved, said);
		await post('/api/v1/things/comment', { id: recording.postId, text: `🦄 Lopu transcription (99/99)\n\n${added}` }, token);
		await post('/api/v1/things/comment', { id: recording.postId, text: note }, session);
		assert.equal((await request(`/api/v1/things?id=${gone}`, 'DELETE', undefined, token)).status, 200);
		const reads = async (query: Json, value: unknown) => (await post('/api/v1/things', { thingtime: ['action'], acl: ['tt:user'], crystal: {
			name: word('Read'), runtime: 'browser', inputs: [], capabilities: [{ capability: 'http.request', endpoints: ['GET /api/v1/things'] }],
			steps: [{ op: 'http.request', method: 'GET', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.49.0', query }, { op: 'return', value }]
		} }, session)).thing.id as string;
		const calls = [
			['get_thing', { id: moved }], ['get_thing', { id: moved, path: '' }], ['get_thing', { id: gone }],
			['list_thing_comments', { id: recording.postId }],
			['search_things', { query: said.split(' ')[0] }], ['search_things', { query: added.split(' ')[0] }],
			['run_action', { action: await reads({ targetId: recording.postId, thingtime: 'comment' }, '$step.1'), inputs: {} }],
			['run_action', { action: await reads({ id: moved }, { ttConcat: ['It says ', '$step.1.thing.crystal.text'] }), inputs: {} }],
			['get_thing', { id: kept }]
		] as const, script = `script-${randomUUID()}`;
		model.scripts.set(script, calls.map(([name, input]) => ({ name, input: { ...input } })));
		/** `run` sends one message in the chat and answers with every model input of its turn. */
		const ask = async (t: { test: (name: string, run: () => void) => Promise<unknown> }, run: (text: string) => Promise<string>) => {
			const read = await run(script), results = [...JSON.stringify([JSON.parse(read.split('\n').at(-1)!).messages.at(-1)]).matchAll(/```tt-tool-result\\n(.*?)\\n```/g)].map(([, json]) => JSON.parse(JSON.parse(`"${json}"`)) as Json);
			assert.equal(results.length, calls.length, read.slice(-2000));
			for (const [index, [name, input]] of calls.entries()) await t.test(`${name} ${Object.keys(input).join(' ')} ${index + 1}`, () => {
				const result = JSON.stringify(results[index]);
				assert.deepEqual([said, added].map((text) => result.includes(text.split(' ')[0]) && !(name === 'search_things' && result.includes(`for \\"${text.split(' ')[0]}`) && !result.includes(text))), [false, false]);
				const last = index === calls.length - 1;
				if (last || name === 'list_thing_comments') assert.ok(result.includes(first), 'A part that still matches is returned.');
				if (name === 'list_thing_comments') assert.ok(result.includes(note), 'Another comment is returned.');
				assert.equal(result.includes(NOT_HERE), !last, result.slice(0, 600));
			});
			await t.test('every model input', () => assert.deepEqual([read.includes(said), read.includes(added)], [false, false]));
		};
		return { ask, said, added, moved, kept, script };
	};
	await t.test('the tools of the next message after a change', async (t) => {
		const { first, transcript } = long(), recording = await recorded(transcript), { chatId } = await sent(recording, first), { ask, said, added, moved, kept } = await withChanges(chatId!, recording, first);
		await ask(t, (text) => reply({ chatId, text }));
		await t.test('attached Things', async () => {
			const read = await reply({ chatId, text: 'What is this?', thingIds: [moved, kept] });
			assert.deepEqual([read.includes(said), read.includes(added), read.includes(NOT_HERE), read.includes(first)], [false, false, true, true]);
		});
		await t.test('a message long after the recording', async () => {
			for (let turn = 0; turn < 3; turn += 1) await reply({ chatId, text: 'Go on' });
			await rows.updateMany({ thingtime: 'chat-message', targetId: chatId, recordingJobId: { $exists: true } }, { $set: { createdAt: new Date(0) } });
			await rows.insertMany(Array.from({ length: 400 }, (_, index) => ({ shareId: randomUUID(), ownerId: owner.id, targetId: chatId, thingtime: ['chat-message'], crystal: { text: 'x', threadRootId: null, deletedAt: null, systemType: null, lopu: { role: 'user', requestId: `old-${index}`, segmentIndex: 0, segmentCount: 1 } }, createdAt: new Date(), updatedAt: new Date() })) as any);
			const again = `script-${randomUUID()}`;
			model.scripts.set(again, [{ name: 'get_thing', input: { id: moved } }]);
			const read = await reply({ chatId, text: again });
			await rows.deleteMany({ targetId: chatId, 'crystal.lopu.requestId': /^old-/ });
			assert.deepEqual([read.includes(said), read.includes(NOT_HERE)], [false, true]);
		});
		await t.test('another chat', async () => {
			const again = `script-${randomUUID()}`, other = (await post('/api/v1/lopu/chats', { title: 'Other', accessMode: 'full' }, session)).chat.id;
			model.scripts.set(again, [{ name: 'get_thing', input: { id: moved } }]);
			const read = await reply({ chatId: other, text: again });
			assert.deepEqual([read.includes(said), read.includes(NOT_HERE)], [true, false]);
		});
	});
	await t.test('the tools of a confirmed step after a change', async (t) => {
		const { first, transcript } = long(), recording = await recorded(transcript), { chatId } = await sent(recording, first), wish = `script-${randomUUID()}`;
		const thing = (await post('/api/v1/things', { thingtime: ['data'], crystal: { title: 'Note' } }, session)).thing.id;
		model.scripts.set(wish, [{ name: 'delete_thing', input: { id: thing } }]);
		const asked = await request('/api/v1/lopu/chats/reply', 'POST', { requestId: randomUUID(), chatId, text: wish }, session), card = asked.text.split('\n').filter(Boolean).map((line) => JSON.parse(line)).find(({ type }) => type === 'confirm');
		const { ask } = await withChanges(chatId!, recording, first);
		await ask(t, (text) => reply({ chatId, text, confirmations: [{ key: card.key ?? card.confirmKey, token: card.token }] }));
	});
	await t.test('an Action of that chat', async (t) => {
		const { first, transcript } = long(), recording = await recorded(transcript), { chatId } = await sent(recording, first), said = word('Shopping');
		await post('/api/v1/lopu/chats/update', { chatId, accessMode: 'full' }, session);
		await changed(token, recording.ids[1], said);
		await changed(token, recording.ids[2], '🦄 Lopu transcription\n\n');
		const ticks = async (name: string) => {
			const id = (await post('/api/v1/things', { thingtime: ['data'], crystal: { name, text: '', done: false } }, session)).thing.id as string, script = `script-${randomUUID()}`;
			const call = { op: 'http.request', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.49.0' };
			const action = (await post('/api/v1/things', { thingtime: ['action'], acl: ['tt:user'], crystal: {
				name: word('Tick'), runtime: 'browser', inputs: [], capabilities: [{ capability: 'http.request', endpoints: ['GET /api/v1/things', 'PATCH /api/v1/things'] }],
				steps: [{ ...call, method: 'GET', query: { id } }, { ...call, method: 'PATCH', body: { id, crystal: { name: '$step.1.thing.crystal.name', text: '$step.1.thing.crystal.text', done: true } } }, { op: 'return', value: 'Ticked' }]
			} }, session)).thing.id;
			model.scripts.set(script, [{ name: 'run_action', input: { action, inputs: {} } }]);
			const read = await reply({ chatId, text: script }), { name: named, text, done } = ((await rows.findOne({ shareId: id })) as Json).crystal;
			return { saved: { name: named, text, done }, told: read.includes(NOT_HERE), ticked: read.includes('Ticked') };
		};
		await t.test('saves a Thing that it read', async () => {
			const name = word('Garden');
			assert.deepEqual(await ticks(name), { saved: { name, text: '', done: true }, told: false, ticked: true });
		});
		await t.test('stops at a Thing with the words of a part that changed', async () => {
			assert.deepEqual(await ticks(said), { saved: { name: said, text: '', done: false }, told: true, ticked: false });
		});
	});
	await t.test('a tool call beside a thousand added comments', async (t) => {
		const { transcriptGuard } = await import('./transcriptCheck'), recording = await recorded(word()), added = 'crystal.added';
		const letters = (length: number) => randomBytes(length).toString('base64').slice(0, length);
		await rows.insertMany(Array.from({ length: 1000 }, () => ({ shareId: randomUUID(), ownerId: owner.id, targetId: recording.postId, thingtime: ['comment'], crystal: { text: `🦄 Lopu transcription (9/9)\n\n${letters(9000)}`, added: true }, createdAt: new Date(), updatedAt: new Date() })) as any);
		try {
			const answer = { things: Array.from({ length: 200 }, () => ({ id: randomUUID(), crystal: { text: letters(900) } })) }, guard = transcriptGuard(owner.id, recording.job), took: number[] = [];
			for (let round = 0; round < 3; round += 1) {
				const from = performance.now();
				assert.deepEqual(await guard.tool(undefined, async () => answer, (error) => ({ error }) as any), answer);
				took.push(Math.round(performance.now() - from));
			}
			t.diagnostic(`one tool call took ${took.join(', ')} ms`);
			assert.ok(Math.min(...took) < 1000, `${took} ms`);
		} finally { await rows.deleteMany({ targetId: recording.postId, [added]: true }); }
	});
	// ── Use this text ──
	await nextOwner();
	const stopped = async (transcript = word()) => { const recording = await recorded(transcript), said = word(); await changed(token, recording.ids[0], said); await refused(recording, said); return { recording, said }; };
	await t.test('ruling 3: the parts that changed, and Use this text', async () => {
		const { recording, said } = await stopped(`${'a'.repeat(2 * PART)}${word()}`), { data } = await shown(recording);
		assert.deepEqual([data.transcript.total, data.transcript.changed, data.transcript.missing], [3, [1], []]);
		assert.equal(data.transcript.parts[0].text, said);
		const used = await use(recording, data.transcript.parts);
		assert.equal(used.status, 200, used.text);
		const { crystal } = await handedOver(recording);
		assert.deepEqual([crystal.handoffStatus, crystal.handoffReason], ['sent', undefined]);
		assert.ok(model.received.at(-1)!.includes(said));
	});
	await t.test('ruling 3: Use this text after the text moved', async () => {
		const { recording } = await stopped(), { data } = await shown(recording);
		await changed(token, recording.ids[0], word());
		assert.equal((await use(recording, data.transcript.parts)).status, 409);
		assert.equal((await jobOf(recording.job)).crystal.handoffStatus, 'needs-attention');
	});
	await t.test('ruling 3: Use this text for a recording that was sent', async () => {
		const recording = await recorded(word());
		await sent(recording);
		assert.equal((await use(recording, [{ id: recording.ids[0], hash: sha256(await textOf(recording.ids[0])) }])).status, 409);
	});
	await t.test('Send and Use this text need the owner’s own session', async () => {
		const { recording } = await stopped(), parts = [{ id: recording.ids[0], hash: sha256(await textOf(recording.ids[0])) }];
		for (const auth of [token, watch]) {
			assert.ok([401, 403].includes((await use(recording, parts, auth)).status));
			if (auth === watch) continue;
			assert.equal((await act('send-to-lopu', { postId: recording.postId }, auth)).status, 401);
			assert.ok((await request('/api/v1/things/actions', 'POST', { id: recording.postId, action: 'send-to-lopu' }, auth)).status >= 400);
			assert.equal((await shown(recording, auth)).status, 401);
		}
	});
	await t.test('condition 4: the text to use is the text that is compared', async () => {
		const { recording } = await stopped(), [id] = recording.ids;
		await rows.updateOne({ shareId: id }, { $set: { 'crystal.richText': { blocks: [{ type: 'paragraph', data: { text: 'Another text' } }] } } });
		const { data } = await shown(recording);
		assert.equal(data.transcript.parts[0].text, await textOf(id));
		assert.equal(data.transcript.parts[0].hash, sha256(await textOf(id)));
	});
	await t.test('point 5: a long transcript is shown in full, page by page', async () => {
		const marks = Array.from({ length: 45 }, () => word()), recording = await recorded(marks.map((mark) => mark.padEnd(PART, 'x')).join('')), parts: Json[] = [];
		for (let from: number | null = 0; from !== null;) {
			const { data } = await shown(recording, session, `&from=${from}`);
			parts.push(...data.transcript.parts);
			from = data.transcript.next;
		}
		assert.deepEqual(parts.map(({ part }) => part), marks.map((_, index) => index + 1));
		for (const [index, mark] of marks.entries()) assert.ok(parts[index].text.includes(mark));
	});

	await t.test('Use this text needs its own sign', async () => {
		const { recording } = await stopped(), parts = [{ id: recording.ids[0], hash: sha256(await textOf(recording.ids[0])) }], before = await jobOf(recording.job);
		for (const header of [{}, { 'X-Thingtime-Owner-Edit': '1' }, usedBy([{ id: recording.ids[0], hash: sha256('x') }]), editor(await textOf(recording.ids[0]))]) assert.equal((await use(recording, parts, session, header)).status, 403);
		assert.ok((await use(recording, parts, { ...session, 'x-tt-mongo-url': elsewhereUrl })).status >= 400);
		assert.ok((await use(recording, parts, { ...session, Origin: 'https://example.com' })).status >= 400);
		assert.deepEqual(await jobOf(recording.job), before);
	});
	await t.test('Use this text takes the parts of this recording only', async () => {
		const { recording } = await stopped(), other = await stopped(), before = await jobOf(recording.job), here = { id: recording.ids[0], hash: sha256(await textOf(recording.ids[0])) }, elsewhere = { id: other.recording.ids[0], hash: sha256(await textOf(other.recording.ids[0])) };
		for (const parts of [[elsewhere], [here, elsewhere], [{ id: randomUUID(), hash: 'gone' }], [{ ...here, hash: 'gone' }]]) assert.equal((await use(recording, parts)).status, 409);
		const stranger = await signUp();
		assert.equal((await use(recording, [here], { Cookie: stranger.Cookie })).status, 409);
		assert.deepEqual(await jobOf(recording.job), before);
	});
	await t.test('Use this text while the text moves', async () => {
		const { withHomeMongoTransaction } = await import('../mongodb/collections'), { keepTranscriptHash, useTranscriptParts } = await import('./transcriptCheck');
		const { recording } = await stopped(), [id] = recording.ids, before = (await rows.findOne({ shareId: id }))!, said = word();
		let using: Promise<{ ok: boolean }> | undefined;
		await withHomeMongoTransaction(async (session: any) => {
			const things = await (await import('../mongodb/collections')).getHomeThingsCollection(), after = { ...before, crystal: { ...before.crystal, text: said } };
			await things.updateOne({ _id: before._id } as any, { $set: { crystal: after.crystal } }, { session });
			await keepTranscriptHash(things, before as any, after as any, undefined, session);
			using ??= useTranscriptParts(owner.id, recording.job, [{ id, hash: sha256(before.crystal.text) }]);
			await new Promise((resolve) => setTimeout(resolve, 300));
		});
		assert.equal((await using!).ok, false);
		assert.equal((await jobOf(recording.job)).crystal.handoffStatus, 'needs-attention');
	});
	await t.test('Use this text part by part', async () => {
		const recording = await recorded(`${'a'.repeat(PART)}${word()}`), [one, two] = [word(), word()];
		await changed(token, recording.ids[0], one);
		await changed(token, recording.ids[1], two);
		await refused(recording);
		const { data } = await shown(recording);
		assert.equal((await use(recording, [data.transcript.parts[0]])).status, 200);
		assert.deepEqual([(await jobOf(recording.job)).crystal.handoffStatus, (await shown(recording)).data.transcript.changed], ['needs-attention', [2]]);
		assert.equal((await act('send-to-lopu', { postId: recording.postId })).status, 409);
		assert.equal((await use(recording, [data.transcript.parts[1]])).status, 200);
		assert.equal((await handedOver(recording)).crystal.handoffStatus, 'sent');
		assert.deepEqual([one, two].map((said) => model.received.at(-1)!.includes(said)), [true, true]);
	});
	await t.test('Use this text for four hundred changed parts', async () => {
		const recording = await recorded('a'.repeat(400 * PART)), said = recording.ids.map(() => word());
		assert.equal(recording.ids.length, 400);
		await rows.bulkWrite(recording.ids.map((shareId, index) => ({ updateOne: { filter: { shareId }, update: { $set: { 'crystal.text': said[index] } } } })));
		await refused(recording, ...said);
		const parts: Used[] = [], requests = usedPartsRequests(said.map((text, index) => ({ id: recording.ids[index], hash: sha256(text) })));
		for (const [index, batch] of requests.entries()) {
			assert.ok(JSON.stringify({ op: 'use-transcript', id: recording.job, parts: batch }).length < 16 * 1024);
			assert.equal((await jobOf(recording.job)).crystal.handoffStatus, 'needs-attention');
			assert.equal((await use(recording, batch)).status, 200, `request ${index + 1}`);
			parts.push(...batch);
		}
		assert.deepEqual(parts.map(({ id }) => id), recording.ids);
		assert.equal((await jobOf(recording.job)).crystal.handoffStatus, 'queued');
		assert.equal((await handedOver(recording)).crystal.handoffStatus, 'sent');
		for (const text of said) assert.ok(model.received.at(-1)!.includes(text));
	});
	await t.test('Use this text with no part left', async () => {
		const recording = await recorded(word());
		assert.equal((await request('/api/v1/things', 'DELETE', { id: recording.ids[0] }, session)).status, 200);
		await refused(recording);
		const answer = await use(recording, (await shown(recording)).data.transcript.parts);
		assert.deepEqual([answer.status, answer.data.error], [409, 'Nothing is left of this transcript to send.']);
	});
	await t.test('an owner’s edit of the changed part opens Send', async () => {
		const { recording } = await stopped(), said = word();
		await changed({ ...session, ...editor(said) }, recording.ids[0], said);
		await sent(recording, said);
	});

	// ── a refusal before a turn ──
	await t.test('a refused Send can be sent again, into one chat', async () => {
		const recording = await recorded(word()), chats = () => rows.find({ thingtime: 'chat', ownerId: owner.id }).toArray(), before = (await chats()).length;
		const verified = (on: boolean) => post('/api/v1/admin/users/lopu-access', { userId: owner.id, verified: on }, adminAuth);
		await verified(false);
		try { for (let round = 0; round < 2; round += 1) assert.deepEqual([(await send(recording)).reason, (await chats()).length], ['not-verified', before + 1]); } finally { await verified(true); }
		await sent(recording);
		assert.equal((await chats()).length, before + 1);
		assert.equal((await rows.countDocuments({ thingtime: 'chat-message', 'crystal.lopu.requestId': `recording-${recording.job}`, 'crystal.lopu.role': 'user' })), 1);
	});
	await t.test('a refused Send whose chat was archived is sent into that chat', async () => {
		const recording = await recorded(word()), verified = (on: boolean) => post('/api/v1/admin/users/lopu-access', { userId: owner.id, verified: on }, adminAuth);
		await verified(false);
		const { reason, chatId } = await send(recording).finally(() => verified(true));
		assert.equal(reason, 'not-verified');
		await post('/api/v1/lopu/chats/update', { chatId, archived: true }, session);
		assert.equal((await sent(recording)).chatId, chatId);
	});
	await t.test('the turn limit', async () => {
		await nextOwner();
		const recording = await recorded(word());
		for (let turn = 0; turn < 41; turn += 1) if ((await raw429('/api/v1/lopu/chats/reply', { text: ' ', requestId: randomUUID() })) === 429) break;
		const { status, reason } = await send(recording);
		assert.deepEqual([status, reason], ['needs-attention', 'turn-limit']);
		assert.equal((await act('send-to-lopu', { postId: recording.postId })).status, 200);
		assert.equal((await handedOver(recording)).crystal.handoffReason, 'turn-limit');
	});
	await t.test('a turn that started is not sent again', async () => {
		await nextOwner();
		const recording = await recorded(word());
		const first = await sent(recording);
		await rows.updateOne({ shareId: recording.job }, { $set: { 'crystal.handoffStatus': 'needs-attention' } });
		assert.equal((await act('send-to-lopu', { postId: recording.postId })).status, 200);
		assert.deepEqual([(await jobOf(recording.job)).crystal.handoffStatus, first.status], ['needs-attention', 'sent']);
	});

	// ── what stays private ──
	await nextOwner();
	await t.test('ruling 1 and condition 8: a credential neither writes nor reads the hashes', async () => {
		const recording = await recorded(word()), [id] = recording.ids, before = (await jobOf(recording.job)).transcriptHashes, hash = sha256(await textOf(id)), other = { [id]: sha256(word()) };
		assert.deepEqual(before, { [id]: hash });
		// The counter that makes two writes of one row exclude each other.
		const fence = 765432109;
		await rows.updateOne({ shareId: id }, { $set: { recordingWriteFence: fence } });
		for (const auth of [token, session]) for (const target of [recording.job, id]) for (const body of [{ transcriptHashes: other, recordingWriteFence: 1 }, { crystal: { text: await textOf(id), transcriptHashes: other } }]) {
			await patch(auth, target, body);
			await request('/api/v1/things/update', 'POST', { id: target, ...body }, auth);
			await request('/api/v1/things', 'PUT', { id: target, thingtime: [target === id ? 'comment' : JOB], targetId: recording.postId, crystal: { text: 'x' }, ...body }, auth);
			await request('/api/v1/things/fork', 'POST', { id: target, ...body }, auth);
			await request('/api/v1/things/save', 'POST', { id: target, ...body }, auth);
			await request('/api/v1/things/bulk', 'POST', { op: 'copy', ids: [target], ...body }, auth);
			await request('/api/v1/things/import', 'POST', { manifest: { format: 'thingtime.transfer', version: 1, roots: [target], things: [{ id: target, thingtime: [JOB], crystal: {}, ...body }], files: [] } }, auth);
			await tool('preview_thingtime_mutation', { operations: [{ action: 'update', id: target, patch: body }] }).then((answer) => tool('apply_thingtime_mutation', { receipt: answer.receipt, confirmed: true })).catch(() => null);
		}
		assert.deepEqual((await jobOf(recording.job)).transcriptHashes, before);
		assert.deepEqual((await rows.find({ ownerId: owner.id, recordingWriteFence: { $exists: true }, thingtime: 'comment', targetId: recording.postId }).toArray()).map((row) => [row.shareId, row.recordingWriteFence]), [[id, fence]]);
		const hidden = (text: string, path: string) => assert.equal([hash, 'transcriptHashes', 'recordingWriteFence', String(fence)].some((value) => text.includes(value)), false, path);
		assert.equal(await rows.countDocuments({ ownerId: owner.id, thingtime: { $ne: JOB }, $or: [{ transcriptHashes: { $exists: true } }, { 'crystal.transcriptHashes': { $exists: true } }] }), 0);
		for (const path of ['/api/v1/lopu/recordings', `/api/v1/lopu/recordings?transcriptAttachmentIds=${recording.attachmentId}`, `/api/v1/things?id=${recording.job}`, `/api/v1/things?id=${id}`, `/api/v1/things?target=${recording.postId}`, '/api/v1/things?mine=true&limit=100', `/api/v1/things/metadata?id=${recording.job}`, `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home&thingId=${recording.job}`, `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home&thingId=${id}`]) for (const auth of [token, session]) {
			const { text } = await request(path, 'GET', undefined, auth);
			hidden(text, path);
		}
		for (const auth of [token, session]) for (const [path, body] of [['/api/v1/things/search', { thingtime: [JOB] }], ['/api/v1/things/export', { ids: [recording.job, id, recording.postId], includeDependencies: true }]] as const) {
			const { text } = await request(path, 'POST', body, auth);
			hidden(text, path);
		}
	});
	await t.test('condition 9: the name of the sound is a title only', async () => {
		const said = word('name'), recording = await recorded(word());
		await patch(token, recording.attachmentId, { crystal: { name: said } });
		await patch(token, recording.postId, { crystal: { title: said, text: said } });
		assert.equal((await sent(recording)).read.includes(said), false);
	});
	await t.test('a credential neither adds the sound nor a transcription provider', async () => {
		assert.ok((await request('/api/v1/attachments/uploads', 'POST', { requestId: randomUUID(), filename: 'a.wav', contentType: 'audio/wav', sizeBytes: wav.length, purpose: 'post' }, token)).status >= 400);
		assert.ok((await request('/api/v1/user/vault/providers', 'POST', { provider: 'openai', token: 'x', endpoint: 'https://api.example.com/v1' }, token)).status >= 400);
	});

	// Last: a provider that failed rests for a while.
	await t.test('condition 2: Continue after a change', async () => {
		const { first, transcript } = long(), recording = await recorded(transcript), said = word(), asked = `recording-${recording.job}`;
		model.state.cut = true;
		const { chatId } = await send(recording);
		model.state.cut = false;
		await changed(token, recording.ids[1], said);
		const continued = await request('/api/v1/lopu/chats/reply', 'POST', { requestId: await continuationRequestId(chatId!, asked), chatId, text: 'Continue', continueFromRequestId: asked }, session);
		assert.equal(continued.status, 200, continued.text);
		const read = model.received.at(-1)!;
		assert.deepEqual([read.includes(said), recording.ids.some((id) => read.includes(id))], [false, false]);
		assert.match(read, /transcript of this recording changed after it was sent/);
	});
	await t.test('the tools of Continue after a change', async (t) => {
		await nextOwner();
		const { first, transcript } = long(), recording = await recorded(transcript), asked = `recording-${recording.job}`;
		model.state.cut = true;
		const { chatId } = await send(recording);
		model.state.cut = false;
		const { ask } = await withChanges(chatId!, recording, first);
		await ask(t, async (script) => {
			model.state.next = script;
			try { return await reply({ requestId: await continuationRequestId(chatId!, asked), chatId, text: 'Continue', continueFromRequestId: asked }); } finally { model.state.next = ''; }
		});
	});
	await t.test('point 5: a transcript that the model cannot hold', async () => {
		const recording = await recorded(long().transcript);
		model.state.failure = 'This model’s maximum context length is 8192 tokens.';
		try { assert.equal((await send(recording)).reason, 'model-input-full'); } finally { model.state.failure = ''; }
	});
});
