import { createHash } from 'node:crypto';
import { Binary } from 'mongodb';
import { COLLECTION_SCHEMA_VERSIONS, FILE_UPLOAD_STAGING_ID_PREFIX, FILE_UPLOAD_STAGING_THINGTIME } from '../../../schemas/registry';
import { validFileName } from '../../../fileSync/cloudFile';
import { completeAttachmentUpload, getAttachmentFingerprint, signAttachmentUploadParts, startAttachmentUpload } from '../attachments/attachments';
import { fetchStoredObject } from '../attachments/localAttachmentStorage';
import { getHomeThingsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { StorageMutationError } from '../storage/storageCore';
import { getUserStorageUsage } from '../storage/userStorage';
import { grantThingAclEntries, tokenAclEntryFor, viewerOf } from '../things/things';
import { cloudFiles } from './files';

// Upload a file through requests that carry the bytes in a JSON body, so an
// agent that can only open -get links can do it. A small file is one request;
// a larger one is numbered parts, in any order. Parts wait in short-lived
// control Things until the last arrives. Then the normal attachment lifecycle
// (quota, checksums, type detection, moderation) stores the bytes and the
// normal file commit publishes a private file in My Things.

export const LINK_UPLOAD_STAGING_MS = 24 * 60 * 60 * 1000;
// MongoDB stores at most 16 MiB per document; leave room for the envelope.
export const LINK_UPLOAD_MAX_STAGED_PART_BYTES = 15 * 1024 * 1024;
const MISSING_SHOWN = 50;

type Fail = { ok: false; status: number; error: string; code?: string; retryable?: boolean };
export type LinkUploadResult =
	| Fail
	| { ok: true; done: true; file: { id: string; name: string; size: number }; sha256?: string }
	| { ok: true; done: false; received: number; parts: number; missing: number[]; missingCount: number; expiresAt: string };
export type LinkUploadActor = { user: { id: string; username: string }; tokenId?: string | null };
type LinkUploadInput = { requestId: string; filename: string; part: number; parts: number; bytes: Buffer; sha256: string | null };

const fail = (status: number, error: string, extra: Pick<Fail, 'code' | 'retryable'> = {}): Fail => ({ ok: false, status, error, ...extra });
const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest();

export const parseLinkUpload = (value: unknown): Fail | { ok: true; input: LinkUploadInput } => {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(400, 'Send { requestId, filename, text } or { requestId, filename, data }');
	const raw = value as Record<string, unknown>;
	const unknown = Object.keys(raw).find((key) => !['requestId', 'filename', 'part', 'parts', 'text', 'data', 'sha256'].includes(key));
	if (unknown) return fail(400, `Unknown field "${unknown.slice(0, 40)}". Use requestId, filename, part, parts, text or data, and sha256`);
	if (typeof raw.requestId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(raw.requestId))
		return fail(400, 'requestId is required: choose one new id per file (letters, digits, . _ : -, up to 128) and repeat it on every part and retry');
	if (!validFileName(raw.filename)) return fail(400, 'filename is required, without slashes or control characters');
	const parts = raw.parts ?? 1;
	const part = raw.part ?? (parts === 1 ? 1 : undefined);
	if (!Number.isSafeInteger(parts) || Number(parts) < 1) return fail(400, 'parts must be the total number of parts, 1 or more');
	if (!Number.isSafeInteger(part) || Number(part) < 1 || Number(part) > Number(parts)) return fail(400, 'part must be a number from 1 to parts');
	if ((raw.text === undefined) === (raw.data === undefined)) return fail(400, 'Send either text (plain text) or data (base64 or base64url), not both');
	let bytes: Buffer;
	if (raw.text !== undefined) {
		if (typeof raw.text !== 'string') return fail(400, 'text must be a string');
		if (/\p{Surrogate}/u.test(raw.text)) return fail(400, 'text contains half of an emoji or other paired character. Split the parts between whole characters');
		bytes = Buffer.from(raw.text, 'utf8');
	} else {
		// An unescaped + in a link arrives as a space, so a space is data here and
		// must never be trimmed. Line breaks come from tools that wrap base64.
		const encoded = typeof raw.data === 'string' ? raw.data.replace(/[\r\n\t]/g, '').replace(/[ +]/g, '-').replace(/\//g, '_').replace(/={1,2}$/, '') : null;
		if (encoded === null || !/^[A-Za-z0-9_-]*$/.test(encoded) || encoded.length % 4 === 1) return fail(400, 'data must be base64 or base64url');
		bytes = Buffer.from(encoded, 'base64url');
	}
	if (Number(parts) > 1 && !bytes.byteLength) return fail(400, 'A part of a larger file cannot be empty');
	if (raw.sha256 !== undefined && (typeof raw.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(raw.sha256))) return fail(400, 'sha256 must be the hex SHA-256 of the whole file');
	return {
		ok: true,
		input: { requestId: raw.requestId, filename: raw.filename, part: Number(part), parts: Number(parts), bytes, sha256: typeof raw.sha256 === 'string' ? raw.sha256.toLowerCase() : null }
	};
};

type Staged = { receivedParts: number; receivedBytes: number; expiresAt: Date };
type StagedUpload = { ownerId: string; key: string };
export type LinkUploadStaging = {
	add(upload: StagedUpload, input: LinkUploadInput, remainingBytes: number | null, now: Date): Promise<Staged>;
	partNumbers(upload: StagedUpload): Promise<number[]>;
	bytes(upload: StagedUpload): AsyncIterable<Uint8Array>;
	clear(upload: StagedUpload): Promise<void>;
};

const conflict = (status: number, message: string) => new StorageMutationError(status, status === 507 ? 'quota_exceeded' : 'storage_conflict', message);
const headPrefix = (ownerId: string) => `${FILE_UPLOAD_STAGING_ID_PREFIX}head:${sha256(ownerId).toString('hex')}:`;
const partPrefix = (key: string) => `${FILE_UPLOAD_STAGING_ID_PREFIX}part:${key}:`;
// Zero-padded so the unique shareId index returns parts in order.
const partId = (key: string, part: number) => `${partPrefix(key)}${String(part).padStart(16, '0')}`;
const withPrefix = (prefix: string) => ({ shareId: { $gte: prefix, $lt: `${prefix}\uffff` } });

/** One small head row per upload keeps its identity and running totals; every
 * part is its own row. All reads are ranges on the unique shareId index. */
export const linkUploadStaging: LinkUploadStaging = {
	async add({ ownerId, key }, input, remainingBytes, now) {
		const things = await getHomeThingsCollection();
		const headId = `${headPrefix(ownerId)}${key}`;
		const digest = sha256(input.bytes).toString('hex');
		const identity = { filename: input.filename, parts: input.parts, sha256: input.sha256 };
		const attempt = () =>
			withHomeMongoTransaction(async (session): Promise<Staged> => {
				const head: any = await things.findOne({ shareId: headId }, { session });
				if (head && head.expiresAt <= now) throw conflict(410, 'This upload expired before every part arrived. Start again with a new requestId');
				if (head && (head.crystal.filename !== identity.filename || head.crystal.parts !== identity.parts || head.crystal.sha256 !== identity.sha256))
					throw conflict(409, 'This requestId is already used with a different filename, parts or sha256. Use a new requestId for another file');
				const stored: any = await things.findOne({ shareId: partId(key, input.part) }, { session, projection: { 'crystal.sha256': 1 } });
				if (stored && stored.crystal.sha256 !== digest) throw conflict(409, `Part ${input.part} was already received with different content. Start again with a new requestId`);
				if (head && stored) return { ...head.crystal, expiresAt: head.expiresAt };
				if (remainingBytes !== null) {
					const heads: any[] = await things.find(withPrefix(headPrefix(ownerId)), { session, projection: { 'crystal.receivedBytes': 1 } }).toArray();
					if (heads.reduce((total, row) => total + row.crystal.receivedBytes, input.bytes.byteLength) > remainingBytes)
						throw conflict(507, 'This file needs more account storage than is left');
				}
				const expiresAt = head?.expiresAt ?? new Date(now.getTime() + LINK_UPLOAD_STAGING_MS);
				const row = { schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, thingtime: [FILE_UPLOAD_STAGING_THINGTIME], storageClass: 'control', ownerId, acl: [], targetId: null, tags: [], createdAt: now, updatedAt: now, expiresAt };
				await things.insertOne({ ...row, shareId: partId(key, input.part), crystal: { sha256: digest }, secure: new Binary(input.bytes) } as any, { session });
				const totals = { receivedParts: (head?.crystal.receivedParts ?? 0) + 1, receivedBytes: (head?.crystal.receivedBytes ?? 0) + input.bytes.byteLength };
				if (head) await things.updateOne({ shareId: headId }, { $inc: { 'crystal.receivedParts': 1, 'crystal.receivedBytes': input.bytes.byteLength }, $set: { updatedAt: now } }, { session });
				else await things.insertOne({ ...row, shareId: headId, crystal: { ...identity, ...totals } } as any, { session });
				return { ...totals, expiresAt };
			});
		// Two links opened together can race to create the same row; the loser reads it.
		return attempt().catch((error) => (error?.code === 11000 ? attempt() : Promise.reject(error)));
	},
	async partNumbers({ key }) {
		const rows = await (await getHomeThingsCollection()).find(withPrefix(partPrefix(key)), { projection: { _id: 0, shareId: 1 } }).toArray();
		return rows.map((row: any) => Number(row.shareId.slice(partPrefix(key).length)));
	},
	async *bytes({ key }) {
		for await (const row of (await getHomeThingsCollection()).find(withPrefix(partPrefix(key)), { projection: { secure: 1 }, batchSize: 8 }).sort({ shareId: 1 })) yield Buffer.from((row as any).secure.value());
	},
	async clear({ ownerId, key }) {
		const things = await getHomeThingsCollection();
		await things.deleteMany(withPrefix(partPrefix(key)));
		await things.deleteOne({ shareId: `${headPrefix(ownerId)}${key}` });
	}
};

/** Regroup staged parts into the exact part size the stored object needs. */
export async function* regroup(chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>, size: number): AsyncGenerator<Buffer<ArrayBuffer>> {
	let held: Uint8Array[] = [];
	let length = 0;
	for await (let chunk of chunks) {
		while (length + chunk.byteLength >= size) {
			const take = size - length;
			yield Buffer.concat([...held, chunk.subarray(0, take)]);
			chunk = chunk.subarray(take);
			held = [];
			length = 0;
		}
		if (chunk.byteLength) held.push(chunk);
		length += chunk.byteLength;
	}
	if (length) yield Buffer.concat(held);
}

const uuidFrom = (value: string): string => {
	const bytes = sha256(value).subarray(0, 16);
	bytes[6] = (bytes[6] & 0x0f) | 0x40;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
};

const defaultDependencies = {
	staging: linkUploadStaging,
	files: cloudFiles as Pick<typeof cloudFiles, 'read' | 'commit'>,
	start: startAttachmentUpload,
	signParts: signAttachmentUploadParts,
	complete: completeAttachmentUpload,
	fingerprint: getAttachmentFingerprint,
	storage: getUserStorageUsage,
	put: (url: string, headers: Record<string, string>, body: Uint8Array<ArrayBuffer>) => fetchStoredObject(url, { method: 'PUT', headers, body, redirect: 'error', signal: AbortSignal.timeout(60_000) }),
	// refuseRevoked: repeating an old link never restores access the owner removed.
	grant: (user: LinkUploadActor['user'], fileId: string, tokenId: string): Promise<{ ok: boolean }> =>
		grantThingAclEntries(viewerOf(user), fileId, [tokenAclEntryFor(tokenId)], { family: 'token', refuseRevoked: true }),
	now: () => new Date()
};

export const createLinkUpload = (overrides: Partial<typeof defaultDependencies> = {}) => {
	const deps = { ...defaultDependencies, ...overrides };

	const store = async (ownerId: string, key: string, filename: string, sizeBytes: number, chunks: () => Iterable<Uint8Array> | AsyncIterable<Uint8Array>, fileId: string, operationId: string) => {
		const started = await deps.start(ownerId, { requestId: `link-${key}`, filename, contentType: 'application/octet-stream', sizeBytes, purpose: 'file' });
		if (started.ok === false) return started;
		const { id: uploadId, partSizeBytes, state } = started.upload as { id: string; partSizeBytes: number; state?: string };
		const digests = createHash('sha256');
		let partNumber = 0;
		for await (const bytes of regroup(chunks(), partSizeBytes)) {
			partNumber += 1;
			const digest = sha256(bytes);
			digests.update(digest);
			if (state === 'ready') continue;
			const signed = await deps.signParts(ownerId, { uploadId, parts: [{ partNumber, checksumSha256: digest.toString('base64') }], reconcileAcceptedParts: true });
			if (signed.ok === false) return signed;
			const target = signed.parts[0] as { url: string; headers: Record<string, string>; alreadyUploaded?: boolean };
			if (target.alreadyUploaded) continue;
			const response = await deps.put(target.url, target.headers, bytes).catch(() => null);
			if (!response?.ok) return fail(503, 'File storage is temporarily unavailable. Open the same link again', { code: 'storage_unavailable', retryable: true });
		}
		if (state !== 'ready') {
			const completed = await deps.complete(ownerId, { uploadId });
			if (completed.ok === false) return completed;
		}
		const verified = await deps.fingerprint({ id: ownerId }, uploadId);
		if (verified.ok === false) return verified;
		if (verified.fingerprint.sha256 !== digests.digest('hex')) return fail(409, 'This requestId is already used with different content. Use a new requestId for another file');
		return deps.files.commit(ownerId, { id: fileId, operationId, expectedRevision: null, name: filename, folderId: null, attachmentId: uploadId, contentVersion: verified.version, trashed: false });
	};

	return async ({ user, tokenId = null }: LinkUploadActor, value: unknown): Promise<LinkUploadResult> => {
		const parsed = parseLinkUpload(value);
		if (parsed.ok === false) return parsed;
		const { input } = parsed;
		// Scoped by token as well as owner: one token can never probe or join
		// another token's upload by guessing its requestId.
		const key = sha256(JSON.stringify([user.id, tokenId, input.requestId])).toString('hex');
		const fileId = uuidFrom(`${key}:file`);
		const operationId = uuidFrom(`${key}:commit`);
		const upload = { ownerId: user.id, key };
		const saved = async (file: { id: string; name: string; content: { size: number } }, hash?: string): Promise<LinkUploadResult> => {
			if (tokenId && !(await deps.grant(user, file.id, tokenId)).ok)
				return fail(409, 'The file is saved, but this token has no access to it. The owner can find it in My Things', { code: 'file_not_granted' });
			return { ok: true, done: true, file: { id: file.id, name: file.name, size: file.content.size }, ...(hash ? { sha256: hash } : {}) };
		};
		try {
			const prior = await deps.files.read(user.id, fileId, operationId);
			if (prior.ok === false) return prior;
			const receipt = 'receipt' in prior ? prior.receipt?.file : null;
			if (receipt) {
				if (receipt.name !== input.filename || (input.parts === 1 && receipt.content.size !== input.bytes.byteLength) ||
					(input.parts === 1 && receipt.content.fingerprint.partCount <= 1 && receipt.content.fingerprint.sha256 !== createHash('sha256').update(input.bytes.byteLength ? sha256(input.bytes) : '').digest('hex')))
					return fail(409, 'This requestId is already used for another file. Use a new requestId');
				const current = await deps.files.read(user.id, fileId);
				if (current.ok === false) return current.status === 404 ? fail(410, 'This file was uploaded and later deleted. Use a new requestId to upload it again') : current;
				return await saved(receipt, input.parts === 1 ? sha256(input.bytes).toString('hex') : undefined);
			}

			let sizeBytes = input.bytes.byteLength;
			let chunks: () => Iterable<Uint8Array> | AsyncIterable<Uint8Array> = () => [input.bytes];
			if (input.parts > 1) {
				if (sizeBytes > LINK_UPLOAD_MAX_STAGED_PART_BYTES) return fail(413, `One part can hold at most ${LINK_UPLOAD_MAX_STAGED_PART_BYTES} bytes because of the database record size. Use more parts; the whole file can be larger`);
				const usage = await deps.storage(user.id);
				if (usage.status !== 'ready') return fail(503, 'Account storage accounting is unavailable. Open the same link again shortly', { code: 'accounting_unavailable', retryable: true });
				const staged = await deps.staging.add(upload, input, usage.remainingBytes, deps.now());
				if (staged.receivedParts < input.parts) {
					const numbers = new Set(await deps.staging.partNumbers(upload));
					const missing: number[] = [];
					for (let part = 1; part <= input.parts && missing.length < MISSING_SHOWN; part += 1) if (!numbers.has(part)) missing.push(part);
					return { ok: true, done: false, received: staged.receivedParts, parts: input.parts, missing, missingCount: input.parts - staged.receivedParts, expiresAt: staged.expiresAt.toISOString() };
				}
				sizeBytes = staged.receivedBytes;
				chunks = () => deps.staging.bytes(upload);
			}

			const whole = createHash('sha256');
			let hashedBytes = 0;
			for await (const chunk of chunks()) { whole.update(chunk); hashedBytes += chunk.byteLength; }
			// Another link finished this upload and removed the staged parts meanwhile.
			if (hashedBytes !== sizeBytes) return fail(409, 'This upload is finishing. Open the same link again in a few seconds', { code: 'upload_finishing', retryable: true });
			const hash = whole.digest('hex');
			if (input.sha256 && input.sha256 !== hash) {
				if (input.parts > 1) await deps.staging.clear(upload);
				return fail(422, `The content does not match sha256. Received ${sizeBytes} bytes with SHA-256 ${hash}. Nothing was saved; send ${input.parts > 1 ? 'every part' : 'the file'} again`, { code: 'checksum_mismatch' });
			}
			const committed = await store(user.id, key, input.filename, sizeBytes, chunks, fileId, operationId);
			if (committed.ok === false) return committed;
			if (input.parts > 1) await deps.staging.clear(upload);
			return await saved(committed.file, hash);
		} catch (error) {
			if (error instanceof StorageMutationError) return fail(error.status, error.message, { code: error.code });
			throw error;
		}
	};
};

export const uploadFileFromLink = createLinkUpload();
