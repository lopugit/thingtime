import { CHARACTER_HEADER } from '../Characters/CharacterScope';
import { EXPECTED_ACTOR_HEADER } from '~/api/utils/auth/expectedActor';
import { EXPECTED_DATA_PLANE_HEADER } from '~/utils/dataPlane';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { MAX_ATTACHMENT_RANGE_BYTES, readExactRange } from '~/api/utils/attachments/attachmentRanges';

/** An attachment pinned to one exact stored version. Every read is a bounded,
 * same-origin range request that fails if the bytes changed underneath. */
export type PinnedAttachmentBytes = {
	version: string;
	size: number;
	read: (begin: number, end: number) => Promise<Uint8Array>;
};

export type PinnedAttachmentOptions = {
	// The first-party content URL (already carrying any shared-media key).
	url: string;
	expectedSize: number;
	expectedVersion?: string;
	actorId?: string;
	characterId?: string;
	plane: string | null;
	signal: AbortSignal;
};

export class AttachmentBytesChanged extends Error {}

/** Negotiates `api.attachment-content` (fingerprint + exact ranges), reads the
 * version fingerprint and returns a reader bound to that version. Signed
 * storage URLs never reach the caller; authorization stays on the server. */
export async function openPinnedAttachmentBytes(options: PinnedAttachmentOptions): Promise<PinnedAttachmentBytes> {
	const { url, expectedSize, expectedVersion, actorId, characterId, plane, signal } = options;
	const headers: Record<string, string> = {
		...(characterId ? { [CHARACTER_HEADER]: characterId } : {}),
		...(actorId ? { [EXPECTED_ACTOR_HEADER]: actorId } : {}),
		...(plane ? { [EXPECTED_DATA_PLANE_HEADER]: plane } : {})
	};
	const request = async (params: Record<string, string>) => {
		const endpoint = new URL(url, window.location.origin);
		if (endpoint.origin !== window.location.origin || endpoint.pathname !== '/api/v1/attachments/content') throw Error('Untrusted attachment source');
		for (const [key, value] of Object.entries(params)) endpoint.searchParams.set(key, value);
		const response = await fetch(endpoint, {
			credentials: 'same-origin',
			cache: 'no-store',
			redirect: 'error',
			headers,
			signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
		});
		if (!response.ok) {
			await response.body?.cancel();
			throw Error('Attachment bytes unavailable');
		}
		return response;
	};
	await requireThingtimeCapability('api.attachment-content', '1.14.0');
	const metadata = await request({ fingerprint: '1' }).then((response) => response.json());
	const version = metadata?.version,
		size = metadata?.size;
	if (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version) || !Number.isSafeInteger(size) || size !== expectedSize || (expectedVersion && version !== expectedVersion))
		throw new AttachmentBytesChanged('Attachment version changed');
	const read = async (begin: number, end: number) => {
		const stop = Math.min(end, size);
		if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(stop) || begin < 0 || stop < begin) throw Error('Invalid attachment read');
		const bytes = new Uint8Array(stop - begin);
		for (let offset = begin; offset < stop; offset += MAX_ATTACHMENT_RANGE_BYTES) {
			const range = { version, offset, length: Math.min(MAX_ATTACHMENT_RANGE_BYTES, stop - offset) };
			const response = await request({ range: '1', version, offset: String(offset), length: String(range.length) });
			if (response.headers.get('ETag') !== `"${version}"`) {
				await response.body?.cancel();
				throw new AttachmentBytesChanged('Attachment version changed');
			}
			bytes.set(await readExactRange(response, range, size, () => signal.throwIfAborted()), offset - begin);
		}
		return bytes;
	};
	return { version, size, read };
}
