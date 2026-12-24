import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { waitToRetry } from '../../../tests/waitToRetry';
import { callThingtimeTool } from '../chatgpt/plugin';
import { mutationDigest, type MutationStore } from '../chatgpt/mutationStore';
import { continuationRequestId } from './continuationCore';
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
const EDITOR = { 'X-Thingtime-Owner-Edit': '1' };
/** One part of a transcript of several parts, without its heading. */
const PART = 930;

/** Runs the tool calls of a script that a message names. */
const provider = async () => {
	const scripts = new Map<string, Json[]>(), received: string[] = [], state = { failure: '', cut: false };
	const server = createServer(async (incoming, outgoing) => {
		let raw = '';
		for await (const chunk of incoming) raw += chunk;
		const answer = (value: Json, status = 200) => outgoing.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
		if (incoming.method !== 'POST') return answer({ object: 'list', data: [] });
		received.push(raw);
		if (state.failure) return answer({ error: { message: state.failure, type: 'invalid_request_error', code: 'context_length_exceeded' } }, 400);
		const chunk = (delta: Json, finish: string | null) => `data: ${JSON.stringify({ id: 'reply', object: 'chat.completion.chunk', created: 1, model: 'gpt-4o-mini', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
		if (state.cut) { outgoing.writeHead(200, { 'Content-Type': 'text/event-stream' }).write(chunk({ role: 'assistant', content: 'One moment' }, null)); setTimeout(() => outgoing.destroy(), 100); return; }
		const last = JSON.stringify((JSON.parse(raw).messages as Json[]).filter(({ role }) => role === 'user').at(-1)?.content);
		const script = !last.includes('tt-tool-result') && scripts.get(/script-[0-9a-f-]{36}/.exec(last)?.[0] ?? '');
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
	const patch = (auth: Auth, id: string, body: Json) => request('/api/v1/things', 'PATCH', { id, ...body }, auth);
	const changed = async (auth: Auth, id: string, text: string) => {
		const answer = await patch(auth, id, { crystal: { text } });
		assert.equal(answer.status, 200, answer.text);
	};
	const shown = async ({ job }: Recording, auth: Auth = session, query = '') => request(`/api/v1/lopu/recordings?transcriptJobId=${job}${query}`, 'GET', undefined, auth);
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
			await changed({ ...session, ...EDITOR }, recording.ids[0], said);
			await sent(recording, said);
		});
		await t.test('a token', async () => {
			const recording = await recorded(word(), options), said = word();
			await changed(token, recording.ids[0], said);
			await refused(recording, said);
		});
		await t.test('a token that names the editor', async () => {
			const recording = await recorded(word(), options), said = word();
			await changed({ ...token, ...EDITOR }, recording.ids[0], said);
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
			await changed({ ...session, ...EDITOR }, id, last);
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
		assert.equal((await patch({ ...session, ...EDITOR }, id, { tags: ['kept'] })).status, 200);
		await changed({ ...session, ...EDITOR }, id, said);
		await refused(recording, said);
	});

	await t.test('condition 7: a part that is gone', async () => {
		const recording = await recorded(`${'a'.repeat(PART)}${word()}`);
		assert.equal((await request('/api/v1/things', 'DELETE', { id: recording.ids[0] }, session)).status, 200);
		await refused(recording);
		const { data } = await shown(recording);
		assert.deepEqual([data.transcript.changed, data.transcript.missing], [[], [1]]);
		const used = await act('use-transcript', { id: recording.job, hashes: data.transcript.parts.map(({ hash }: Json) => hash) });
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
	for (const [name, auth] of [['a credential', token], ['the owner', { ...session, ...EDITOR }]] as const) await t.test(`point 5: a change in a selected database by ${name} leaves the recording as it was`, async () => {
		for (const old of [false, true]) {
			const said = word(), recording = await recorded(said, { old }), [id] = recording.ids, before = await jobOf(recording.job);
			await copied(id, await textOf(id));
			await changed({ ...auth, 'x-tt-mongo-url': elsewhereUrl }, id, word());
			assert.deepEqual(await jobOf(recording.job), before);
			await sent(recording, said);
		}
	});
	await t.test('point 5: a change that is refused leaves no hash', async () => {
		const recording = await recorded(word(), { old: true });
		assert.equal((await patch(token, recording.ids[0], { crystal: { text: word() }, expectedUpdatedAt: new Date(0).toISOString() })).status, 409);
		assert.equal((await jobOf(recording.job)).transcriptHashes, undefined);
	});

	// ── what the turn reads ──
	await nextOwner();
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
	});
	// ── Use this text ──
	await nextOwner();
	const stopped = async (transcript = word()) => { const recording = await recorded(transcript), said = word(); await changed(token, recording.ids[0], said); await refused(recording, said); return { recording, said }; };
	await t.test('ruling 3: the parts that changed, and Use this text', async () => {
		const { recording, said } = await stopped(`${'a'.repeat(2 * PART)}${word()}`), { data } = await shown(recording);
		assert.deepEqual([data.transcript.total, data.transcript.changed, data.transcript.missing], [3, [1], []]);
		assert.equal(data.transcript.parts[0].text, said);
		const used = await act('use-transcript', { id: recording.job, hashes: data.transcript.parts.map(({ hash }: Json) => hash) });
		assert.equal(used.status, 200, used.text);
		const { crystal } = await handedOver(recording);
		assert.deepEqual([crystal.handoffStatus, crystal.handoffReason], ['sent', undefined]);
		assert.ok(model.received.at(-1)!.includes(said));
	});
	await t.test('ruling 3: Use this text after the text moved', async () => {
		const { recording } = await stopped(), { data } = await shown(recording), hashes = data.transcript.parts.map(({ hash }: Json) => hash);
		await changed(token, recording.ids[0], word());
		assert.equal((await act('use-transcript', { id: recording.job, hashes })).status, 409);
		assert.equal((await jobOf(recording.job)).crystal.handoffStatus, 'needs-attention');
	});
	await t.test('ruling 3: Use this text for a recording that was sent', async () => {
		const recording = await recorded(word());
		await sent(recording);
		assert.equal((await act('use-transcript', { id: recording.job, hashes: [sha256(await textOf(recording.ids[0]))] })).status, 409);
	});
	await t.test('Send and Use this text need the owner’s own session', async () => {
		const { recording } = await stopped(), hashes = [sha256(await textOf(recording.ids[0]))];
		for (const auth of [token, { ...token, ...EDITOR }]) {
			assert.equal((await act('use-transcript', { id: recording.job, hashes }, auth)).status, 401);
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

	// ── what stays private ──
	await nextOwner();
	await t.test('ruling 1 and condition 8: a credential neither writes nor reads the hashes', async () => {
		const recording = await recorded(word()), [id] = recording.ids, before = (await jobOf(recording.job)).transcriptHashes, hash = sha256(await textOf(id)), other = { [id]: sha256(word()) };
		assert.deepEqual(before, { [id]: hash });
		for (const auth of [token, session]) for (const target of [recording.job, id]) for (const body of [{ transcriptHashes: other }, { crystal: { text: await textOf(id), transcriptHashes: other } }]) {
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
		assert.equal(await rows.countDocuments({ ownerId: owner.id, thingtime: { $ne: JOB }, $or: [{ transcriptHashes: { $exists: true } }, { 'crystal.transcriptHashes': { $exists: true } }] }), 0);
		for (const path of ['/api/v1/lopu/recordings', `/api/v1/lopu/recordings?transcriptAttachmentIds=${recording.attachmentId}`, `/api/v1/things?id=${recording.job}`, `/api/v1/things?id=${id}`, `/api/v1/things?target=${recording.postId}`, '/api/v1/things?mine=true&limit=100', `/api/v1/things/metadata?id=${recording.job}`, `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home&thingId=${recording.job}`]) for (const auth of [token, session]) {
			const { text } = await request(path, 'GET', undefined, auth);
			assert.equal(text.includes(hash) || text.includes('transcriptHashes'), false, path);
		}
		for (const auth of [token, session]) for (const [path, body] of [['/api/v1/things/search', { thingtime: [JOB] }], ['/api/v1/things/export', { ids: [recording.job, id, recording.postId], includeDependencies: true }]] as const) {
			const { text } = await request(path, 'POST', body, auth);
			assert.equal(text.includes(hash) || text.includes('transcriptHashes'), false, path);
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
	});
	await t.test('point 5: a transcript that the model cannot hold', async () => {
		const recording = await recorded(long().transcript);
		model.state.failure = 'This model’s maximum context length is 8192 tokens.';
		try { assert.equal((await send(recording)).reason, 'model-input-full'); } finally { model.state.failure = ''; }
	});
});
