import { decodeEncodedBytes, sniffEncodedBytes, sniffNeedsWholeFile, type DecodedFile, type EncodedSniff } from './encodedFileCore';

// Random-access byte layers for the file preview. The stored file is read
// through exact-version ranges; a compressed file becomes a derived layer that
// decompresses forward only as far as a view has asked to read, so large or
// highly compressed files never need to be inflated up front.

export type ByteSource = {
	// null until a derived (decompressed) layer has reached its end.
	size: () => number | null;
	// Bytes in [begin, end), clipped at the end of the layer.
	read: (begin: number, end: number) => Promise<Uint8Array>;
};

export const memorySource = (bytes: Uint8Array): ByteSource => ({
	size: () => bytes.length,
	read: async (begin, end) => bytes.subarray(begin, Math.min(end, bytes.length))
});

/** Serves reads that fall inside the longest prefix already fetched from
 * memory, so opening a small file costs one range read for every view. */
export const prefixCachedSource = (base: ByteSource): ByteSource => {
	let prefix: Uint8Array = new Uint8Array(0);
	return {
		size: base.size,
		read: async (begin, end) => {
			const size = base.size();
			if (end <= prefix.length || (size !== null && prefix.length >= size)) return prefix.subarray(begin, Math.min(end, prefix.length));
			const bytes = await base.read(begin, end);
			if (begin === 0 && bytes.length > prefix.length) prefix = bytes;
			return bytes;
		}
	};
};

// Bytes of the outer layer pulled per step while inflating.
export const INPUT_CHUNK_BYTES = 1024 * 1024;
// Leading bytes read to recognise a format.
export const SNIFF_BYTES = 64 * 1024;
// Whole-file formats (property lists, JSON, RTF) decode on open up to this
// many bytes; larger ones wait for the viewer's "Decode whole file". This is a
// work-on-open budget, not a limit: every byte stays reachable.
export const AUTO_DECODE_BYTES = 8 * 1024 * 1024;

export type DisposableSource = ByteSource & { cancel: () => void };

export const decompressedSource = (base: ByteSource, format: 'gzip' | 'deflate'): DisposableSource => {
	let position = 0;
	const input = new ReadableStream<Uint8Array>({
		async pull(controller) {
			const size = base.size();
			if (size !== null && position >= size) {
				controller.close();
				return;
			}
			const chunk = await base.read(position, size === null ? position + INPUT_CHUNK_BYTES : Math.min(size, position + INPUT_CHUNK_BYTES));
			if (!chunk.length) {
				controller.close();
				return;
			}
			position += chunk.length;
			controller.enqueue(chunk);
		}
	});
	const reader = input.pipeThrough(new DecompressionStream(format) as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
	let buffer = new Uint8Array(0),
		length = 0,
		ended = false;
	let queue: Promise<unknown> = Promise.resolve();
	const fill = async (end: number) => {
		while (!ended && length < end) {
			const next = await reader.read();
			if (next.done) {
				ended = true;
				break;
			}
			if (length + next.value.length > buffer.length) {
				const grown = new Uint8Array(Math.max(buffer.length * 2, length + next.value.length, 64 * 1024));
				grown.set(buffer.subarray(0, length));
				buffer = grown;
			}
			buffer.set(next.value, length);
			length += next.value.length;
		}
	};
	return {
		size: () => (ended ? length : null),
		read: (begin, end) => {
			// Reads share one forward-only stream, so they run in order.
			const run = queue.then(() => fill(end)).then(() => buffer.slice(begin, Math.min(end, length)));
			queue = run.catch(() => undefined);
			return run;
		},
		cancel: () => void reader.cancel().catch(() => undefined)
	};
};

export const readAll = async (source: ByteSource): Promise<Uint8Array> => {
	const known = source.size();
	if (known !== null) return source.read(0, known);
	const parts: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const chunk = await source.read(total, total + INPUT_CHUNK_BYTES);
		if (!chunk.length) break;
		parts.push(chunk);
		total += chunk.length;
		if (source.size() !== null && total >= (source.size() as number)) break;
	}
	const all = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		all.set(part, offset);
		offset += part.length;
	}
	return all;
};

export type FileAnalysis = {
	// Encodings unwrapped around the innermost layer, outermost first.
	layers: string[];
	inner: ByteSource;
	sniff: EncodedSniff;
	// Present once the whole innermost layer has been decoded.
	decoded: DecodedFile | null;
	// The inner layer needs a whole-file decode the viewer has not run yet.
	wholePending: boolean;
	dispose: () => void;
};

const MAX_LAYERS = 8;

export const analyzeSource = async (source: ByteSource, autoDecodeBytes = AUTO_DECODE_BYTES, layers: string[] = [], disposers: Array<() => void> = []): Promise<FileAnalysis> => {
	const dispose = () => disposers.forEach((cancel) => cancel());
	const known = source.size();
	const head = await source.read(0, known === null ? SNIFF_BYTES : Math.min(known, SNIFF_BYTES));
	const size = source.size();
	const complete = size !== null ? head.length >= size : head.length < SNIFF_BYTES;
	const sniff = sniffEncodedBytes(head, complete);
	if ((sniff.kind === 'gzip' || sniff.kind === 'zlib') && layers.length < MAX_LAYERS) {
		const label = sniff.kind === 'gzip' ? 'GZIP' : 'zlib';
		const inflated = decompressedSource(source, sniff.kind === 'gzip' ? 'gzip' : 'deflate');
		disposers.push(inflated.cancel);
		try {
			return await analyzeSource(inflated, autoDecodeBytes, [...layers, label], disposers);
		} catch {
			return { layers: [...layers, `Damaged ${label} stream`], inner: source, sniff: { kind: 'binary' }, decoded: null, wholePending: false, dispose };
		}
	}
	if (sniff.kind === 'empty') return { layers, inner: source, sniff, decoded: { kind: 'empty', layers }, wholePending: false, dispose };
	if (!sniffNeedsWholeFile(sniff)) return { layers, inner: source, sniff, decoded: null, wholePending: false, dispose };
	let whole: Uint8Array | null = null;
	if (complete) whole = head;
	else if (size !== null) whole = size <= autoDecodeBytes ? await source.read(0, size) : null;
	else {
		const probe = await source.read(0, autoDecodeBytes + 1);
		whole = probe.length <= autoDecodeBytes ? probe : null;
	}
	return { layers, inner: source, sniff, decoded: whole ? await decodeEncodedBytes(whole, layers) : null, wholePending: !whole, dispose };
};

/** Decodes the whole inner layer on request (past the work-on-open budget). */
export const decodeWholeAnalysis = async (analysis: FileAnalysis): Promise<FileAnalysis> => ({
	...analysis,
	decoded: await decodeEncodedBytes(await readAll(analysis.inner), analysis.layers),
	wholePending: false
});
