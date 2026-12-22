import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { StorageMutationError } from '../storage/storageCore';
import { createLinkUpload, parseLinkUpload, regroup, type LinkUploadStaging } from './linkUpload';

const sha = (value: Uint8Array | string) => createHash('sha256').update(value);
const PART = 8;
const now = new Date('2026-12-22T00:00:00Z');

const harness = (options: { remainingBytes?: number | null; failPuts?: number; loseCommitReply?: boolean } = {}) => {
	const state = {
		staged: new Map<string, Map<number, Buffer>>(), objects: new Map<string, Buffer>(), files: new Map<string, any>(), receipts: new Map<string, any>(),
		grants: [] as string[], revoked: false, starts: [] as any[], puts: 0, failPuts: options.failPuts ?? 0, loseCommitReply: options.loseCommitReply ?? false
	};
	const uploads = new Map<string, any>();
	const staging: LinkUploadStaging = {
		async add({ key }, input, remaining) {
			const rows = state.staged.get(key) ?? new Map<number, Buffer>();
			const held = rows.get(input.part);
			if (held && !held.equals(input.bytes)) throw new StorageMutationError(409, 'storage_conflict', 'different content');
			const size = [...rows.values()].reduce((sum, row) => sum + row.byteLength, held ? 0 : input.bytes.byteLength);
			if (remaining !== null && size > remaining) throw new StorageMutationError(507, 'quota_exceeded', 'needs more storage');
			rows.set(input.part, input.bytes);
			state.staged.set(key, rows);
			return { receivedParts: rows.size, receivedBytes: size, expiresAt: now };
		},
		async partNumbers({ key }) { return [...(state.staged.get(key)?.keys() ?? [])]; },
		async *bytes({ key }) { for (const [, bytes] of [...(state.staged.get(key) ?? [])].sort(([a], [b]) => a - b)) yield bytes; },
		async clear({ key }) { state.staged.delete(key); }
	};
	const upload = createLinkUpload({
		staging,
		now: () => now,
		storage: (async () => ({ status: 'ready', remainingBytes: options.remainingBytes ?? null })) as any,
		start: (async (_owner: string, input: any) => {
			state.starts.push(input);
			const existing = uploads.get(input.requestId);
			if (existing && (existing.sizeBytes !== input.sizeBytes || existing.filename !== input.filename)) return { ok: false, status: 409, error: 'different metadata' };
			const row = existing ?? { id: `attachment-${uploads.size}`, partSizeBytes: PART, state: input.sizeBytes ? 'uploading' : 'ready', parts: new Map(), ...input };
			uploads.set(input.requestId, row);
			return { ok: true, upload: row };
		}) as any,
		signParts: (async (_owner: string, input: any) => ({ ok: true, parts: [{ url: `${input.uploadId}/${input.parts[0].partNumber}`, headers: { checksum: input.parts[0].checksumSha256 } }] })) as any,
		put: async (url, headers, body) => {
			state.puts += 1;
			if (state.failPuts-- > 0) return new Response(null, { status: 503 });
			const [id, part] = url.split('/');
			assert.equal(headers.checksum, sha(body).digest('base64'));
			[...uploads.values()].find((row) => row.id === id).parts.set(Number(part), Buffer.from(body));
			return new Response(null);
		},
		complete: (async (_owner: string, { uploadId }: any) => {
			[...uploads.values()].find((row) => row.id === uploadId).state = 'ready';
			return { ok: true };
		}) as any,
		fingerprint: (async (_viewer: any, id: string) => {
			const row = [...uploads.values()].find((entry) => entry.id === id);
			const parts = [...row.parts].sort(([a], [b]) => a - b).map(([, bytes]) => bytes as Buffer);
			state.objects.set(id, Buffer.concat(parts));
			return { ok: true, id, version: 'v1', size: row.sizeBytes, fingerprint: { partCount: parts.length, sha256: sha(Buffer.concat(parts.map((bytes) => sha(bytes).digest()))).digest('hex') } };
		}) as any,
		files: {
			read: (async (_owner: string, id: string, operationId?: string) => {
				if (operationId) return { ok: true, receipt: state.receipts.has(operationId) ? { file: state.receipts.get(operationId) } : null };
				return state.files.has(id) ? { ok: true, file: state.files.get(id) } : { ok: false, status: 404, error: 'File not found' };
			}) as any,
			commit: (async (_owner: string, command: any) => {
				const bytes = state.objects.get(command.attachmentId)!;
				const fingerprint = { partCount: Math.ceil(bytes.byteLength / PART), sha256: sha(bytes.byteLength ? sha(bytes).digest() : '').digest('hex') };
				const file = { id: command.id, name: command.name, content: { size: bytes.byteLength, fingerprint }, bytes };
				state.files.set(command.id, file);
				state.receipts.set(command.operationId, file);
				if (state.loseCommitReply) { state.loseCommitReply = false; throw new Error('connection lost'); }
				return { ok: true, file };
			}) as any
		},
		grant: async (_user, id, token) => { if (state.revoked) return { ok: false }; state.grants.push(`${id}:${token}`); return { ok: true }; }
	});
	const actor = { user: { id: 'owner', username: 'ada' }, tokenId: 'token-1' };
	return { state, upload: (value: unknown, who: any = actor): Promise<any> => upload(who, value) };
};
const only = (h: ReturnType<typeof harness>) => { assert.equal(h.state.files.size, 1); return [...h.state.files.values()][0]; };

test('parses text, base64 and base64url, and explains every refusal', () => {
	const base = { requestId: 'r1', filename: 'a.bin' };
	const bytes = Buffer.from([251, 255, 190, 0, 1]);
	for (const data of [bytes.toString('base64'), bytes.toString('base64url'), bytes.toString('base64').replace(/\+/g, ' '), `${bytes.toString('base64').slice(0, 4)}\r\n${bytes.toString('base64').slice(4)}\n`]) {
		const parsed = parseLinkUpload({ ...base, data });
		assert.ok(parsed.ok);
		assert.deepEqual(parsed.input.bytes, bytes);
	}
	const text = parseLinkUpload({ ...base, text: 'héllo 😮' });
	assert.ok(text.ok && text.input.bytes.equals(Buffer.from('héllo 😮')));
	for (const [value, reason] of [
		[null, /Send/], [{ ...base }, /either text/], [{ ...base, text: 'a', data: 'YQ' }, /either text/], [{ ...base, text: 'a', extra: 1 }, /Unknown field "extra"/],
		[{ filename: 'a', text: 'a' }, /requestId/], [{ ...base, requestId: '../x', text: 'a' }, /requestId/], [{ ...base, filename: 'a/b', text: 'a' }, /filename/],
		[{ ...base, data: 'a' }, /base64/], [{ ...base, data: 'YQ!!' }, /base64/], [{ ...base, text: '\ud83d' }, /paired/], [{ ...base, text: 'a', parts: 0 }, /parts/],
		[{ ...base, text: 'a', parts: 2 }, /part must/], [{ ...base, text: 'a', part: 3, parts: 2 }, /part must/], [{ ...base, text: '', part: 1, parts: 2 }, /empty/], [{ ...base, text: 'a', sha256: 'nope' }, /sha256/]
	] as const) {
		const parsed = parseLinkUpload(value);
		assert.ok(parsed.ok === false && parsed.status === 400);
		assert.match(parsed.error, reason);
	}
});

test('regroup keeps every byte and cuts exact part sizes', async () => {
	const source = Buffer.from(Array.from({ length: 41 }, (_, index) => index));
	for (const cuts of [[41], [1, 2, 3, 35], [8, 8, 25], [20, 21]]) {
		let offset = 0;
		const chunks = cuts.map((size) => source.subarray(offset, (offset += size)));
		const parts: Buffer[] = [];
		for await (const part of regroup(chunks, PART)) parts.push(part);
		assert.deepEqual(parts.map((part) => part.byteLength), [8, 8, 8, 8, 8, 1]);
		assert.deepEqual(Buffer.concat(parts), source);
	}
});

test('one request saves a file, grants the token, and is safe to repeat', async () => {
	const h = harness();
	const body = { requestId: 'r1', filename: 'notes.md', text: 'hi 😮' };
	const first = await h.upload(body);
	assert.deepEqual([first.ok, first.done, first.file.name, first.file.size, first.sha256], [true, true, 'notes.md', 7, sha('hi 😮').digest('hex')]);
	assert.equal(only(h).bytes.toString(), 'hi 😮');
	assert.deepEqual(await h.upload(body), first);
	assert.deepEqual([h.state.starts.length, h.state.grants[0]], [1, `${first.file.id}:token-1`]);
	assert.equal((await h.upload({ ...body, text: 'ho 😮' })).status, 409);
	assert.equal((await h.upload({ ...body, filename: 'other.md' })).status, 409);
	h.state.files.clear();
	assert.equal((await h.upload(body)).status, 410, 'a repeated old link never brings a deleted file back');
});

test('an empty file and a session without a token work', async () => {
	const h = harness();
	const result = await h.upload({ requestId: 'empty', filename: 'empty.txt', text: '' }, { user: { id: 'owner', username: 'ada' } });
	assert.deepEqual([result.done, result.file.size, h.state.puts, h.state.grants.length], [true, 0, 0, 0]);
});

test('parts arrive in any order, repeats are free, and the last one saves the file', async () => {
	const h = harness();
	const source = Buffer.from(Array.from({ length: 50 }, (_, index) => (index * 37) % 256));
	const part = (number: number, from: number, to: number) => ({ requestId: 'big', filename: 'big.bin', part: number, parts: 3, data: source.subarray(from, to).toString('base64url'), sha256: sha(source).digest('hex') });
	const waiting = await h.upload(part(3, 30, 50));
	assert.deepEqual([waiting.done, waiting.received, waiting.missing, waiting.missingCount], [false, 1, [1, 2], 2]);
	assert.deepEqual(await h.upload(part(3, 30, 50)), waiting);
	assert.equal((await h.upload(part(3, 29, 50))).status, 409);
	assert.deepEqual((await h.upload(part(1, 0, 3))).missing, [2]);
	const done = await h.upload(part(2, 3, 30));
	assert.deepEqual([done.done, done.file.size, done.sha256], [true, 50, sha(source).digest('hex')]);
	assert.deepEqual(only(h).bytes, source);
	assert.equal(h.state.staged.size, 0, 'staged parts are removed');
	const replay = await h.upload(part(2, 3, 30));
	assert.deepEqual([replay.done, replay.file.id], [true, done.file.id]);
	assert.equal(h.state.staged.size, 0, 'a late repeat stages nothing');
});

test('a wrong sha256 saves nothing', async () => {
	const h = harness();
	const result = await h.upload({ requestId: 'r', filename: 'a.txt', text: 'abc', sha256: '0'.repeat(64) });
	assert.deepEqual([result.status, result.code, h.state.starts.length, h.state.files.size], [422, 'checksum_mismatch', 0, 0]);
});

test('a storage outage and a lost reply both recover by opening the same link again', async () => {
	const outage = harness({ failPuts: 1 });
	const body = { requestId: 'r', filename: 'a.txt', text: 'abc' };
	const failed = await outage.upload(body);
	assert.deepEqual([failed.status, failed.retryable], [503, true]);
	assert.equal((await outage.upload(body)).done, true);
	only(outage);

	const lost = harness({ loseCommitReply: true });
	await assert.rejects(lost.upload(body), /connection lost/);
	assert.equal((await lost.upload(body)).done, true);
	only(lost);
});

test('staged parts respect the storage that is left', async () => {
	const h = harness({ remainingBytes: 4 });
	assert.equal((await h.upload({ requestId: 'r', filename: 'a.txt', part: 1, parts: 2, text: 'abcd' })).done, false);
	const refused = await h.upload({ requestId: 'r', filename: 'a.txt', part: 2, parts: 2, text: 'e' });
	assert.deepEqual([refused.status, refused.code], [507, 'quota_exceeded']);
});

test('the same requestId from another token or owner is a separate file, and removed access stays removed', async () => {
	const h = harness();
	const body = { requestId: 'same', filename: 'a.txt', text: 'abc' };
	const ids = new Set();
	for (const who of [{ user: { id: 'owner', username: 'ada' }, tokenId: 'a' }, { user: { id: 'owner', username: 'ada' }, tokenId: 'b' }, { user: { id: 'other', username: 'bob' }, tokenId: 'a' }]) ids.add((await h.upload(body, who)).file.id);
	assert.equal(ids.size, 3);
	h.state.revoked = true;
	const revoked = await h.upload(body, { user: { id: 'owner', username: 'ada' }, tokenId: 'a' });
	assert.deepEqual([revoked.status, revoked.code], [409, 'file_not_granted']);
});
