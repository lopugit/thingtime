import { Unzip, UnzipInflate } from 'fflate';
import { sha256 } from '@noble/hashes/sha2.js';
import { parseTransfer, serializeTransfer, TransferFormatError, type ThingTransfer } from './format';

// Portable archives of any size. File bytes live in Blobs, which the browser
// may keep on disk, so an archive never has to fit in the tab's memory:
// - writing builds the ZIP from small headers around the original file Blobs
//   (stored, ZIP64 where needed) without copying their bytes;
// - reading streams the archive twice, hashing each declared file as it
//   passes and handing it back as a Blob.
// How many Things, files and bytes one export or import may carry is a tier
// setting (format.ts transferLimitRefusal), never a format limit.

export const TRANSFER_MANIFEST_PATH = 'thingtime.json';
export type TransferBundle = { manifest: ThingTransfer; files: Map<string, Blob> };
const FILE_ENTRY = /^files\/[0-9]{6,}$/;
// The manifest is parsed as one JavaScript string; V8 strings stop just short
// of 2^29 characters. A larger manifest cannot be read by any browser tab.
const MANIFEST_READABLE_BYTES = 2 ** 29 - 24;
// Compressed input is fed in small slices so a hostile deflate entry cannot
// expand into one huge allocation before its declared size is checked.
const SLICE = 4096;
const BLOB_PART = 8 * 1024 * 1024;

const fail = (message: string): never => { throw new TransferFormatError(message); };
const abort = (signal?: AbortSignal) => { signal?.throwIfAborted(); };
const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
const crcUpdate = (crc: number, bytes: Uint8Array) => {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Read a Blob in order, one chunk at a time. */
export async function* blobChunks(blob: Blob, signal?: AbortSignal): AsyncGenerator<Uint8Array> {
  const reader = blob.stream().getReader();
  try {
    while (true) {
      abort(signal);
      const part = await reader.read();
      if (part.done) return;
      yield part.value;
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

/** Collects streamed bytes into a Blob a few megabytes at a time, so large
 * files leave the JavaScript heap as they arrive. */
export class BlobCollector {
  private chunks: Uint8Array[] = [];
  private pending = 0;
  private parts: Blob[] = [];
  private readonly type: string;
  size = 0;
  constructor(type = '') {
    this.type = type;
  }
  push(chunk: Uint8Array) {
    this.chunks.push(chunk);
    this.pending += chunk.byteLength;
    this.size += chunk.byteLength;
    if (this.pending >= BLOB_PART) this.flush();
  }
  private flush() {
    if (this.chunks.length) this.parts.push(new Blob(this.chunks as BlobPart[]));
    this.chunks = [];
    this.pending = 0;
  }
  blob(): Blob {
    this.flush();
    return new Blob(this.parts, this.type ? { type: this.type } : undefined);
  }
}

/** SHA-256, CRC-32 and size in one pass over the bytes. */
export const digestTransferBytes = async (source: Blob | Uint8Array, signal?: AbortSignal): Promise<{ sha256: string; crc32: number; size: number }> => {
  const hash = sha256.create();
  let crc = 0;
  let size = 0;
  const take = (chunk: Uint8Array) => { hash.update(chunk); crc = crcUpdate(crc, chunk); size += chunk.byteLength; };
  if (source instanceof Uint8Array) take(source);
  else for await (const chunk of blobChunks(source, signal)) take(chunk);
  abort(signal);
  return { sha256: hex(hash.digest()), crc32: crc, size };
};

export const transferChecksum = async (bytes: Uint8Array | Blob, signal?: AbortSignal): Promise<string> => {
  if (bytes instanceof Uint8Array) {
    const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes));
    return hex(new Uint8Array(digest));
  }
  return (await digestTransferBytes(bytes, signal)).sha256;
};

/** Validate actual bytes, not the ZIP headers' untrusted size claims. */
export const verifyTransferFiles = async (bundle: TransferBundle, signal?: AbortSignal): Promise<Map<string, number>> => {
  if (bundle.files.size !== bundle.manifest.files.length) fail('The transfer has missing or unexpected files');
  const crcs = new Map<string, number>();
  for (const file of bundle.manifest.files) {
    abort(signal);
    const data = bundle.files.get(file.id);
    if (!data || data.size !== file.bytes) fail('A transferred file has the wrong size');
    const digest = await digestTransferBytes(data!, signal);
    if (digest.size !== file.bytes) fail('A transferred file has the wrong size');
    if (digest.sha256 !== file.sha256) fail('A transferred file failed its checksum');
    crcs.set(file.id, digest.crc32);
  }
  abort(signal);
  return crcs;
};

// ── Writing ────────────────────────────────────────────────────────────────

export type ZipEntry = { name: string; data: Blob | Uint8Array; size: number; crc32: number };
const U32 = 0xffffffff;
const U16 = 0xffff;
const setU64 = (view: DataView, at: number, value: number) => {
  view.setUint32(at, value % 2 ** 32, true);
  view.setUint32(at + 4, Math.floor(value / 2 ** 32), true);
};
const ascii = (name: string) => {
  if (!/^[\x20-\x7e]+$/.test(name)) fail('Archive entry names must be plain ASCII');
  return new TextEncoder().encode(name);
};
// 1980-01-01 00:00, the ZIP epoch: archives are byte-identical for identical
// content, and no local clock or timezone leaks into them.
const DOS_DATE = 0x21;

/** A stored (uncompressed) ZIP of these entries, as one Blob. Sizes, offsets and
 * the entry count switch to ZIP64 records as soon as the classic fields cannot
 * hold them; `forceZip64` writes them always (tests). */
export const zipBlob = (entries: ZipEntry[], options: { forceZip64?: boolean } = {}): Blob => {
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = ascii(entry.name);
    const big = !!options.forceZip64 || entry.size >= U32;
    const farOffset = !!options.forceZip64 || offset >= U32;
    const local = new Uint8Array(30 + name.length + (big ? 20 : 0));
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, big ? 45 : 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, entry.crc32, true);
    lv.setUint32(18, big ? U32 : entry.size, true);
    lv.setUint32(22, big ? U32 : entry.size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, big ? 20 : 0, true);
    local.set(name, 30);
    if (big) {
      lv.setUint16(30 + name.length, 0x0001, true);
      lv.setUint16(32 + name.length, 16, true);
      setU64(lv, 34 + name.length, entry.size);
      setU64(lv, 42 + name.length, entry.size);
    }
    const extra = (big ? 16 : 0) + (farOffset ? 8 : 0);
    const header = new Uint8Array(46 + name.length + (extra ? 4 + extra : 0));
    const cv = new DataView(header.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 45, true);
    cv.setUint16(6, big || farOffset ? 45 : 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, entry.crc32, true);
    cv.setUint32(20, big ? U32 : entry.size, true);
    cv.setUint32(24, big ? U32 : entry.size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, extra ? 4 + extra : 0, true);
    cv.setUint32(42, farOffset ? U32 : offset, true);
    header.set(name, 46);
    if (extra) {
      let at = 46 + name.length;
      cv.setUint16(at, 0x0001, true);
      cv.setUint16(at + 2, extra, true);
      at += 4;
      if (big) { setU64(cv, at, entry.size); setU64(cv, at + 8, entry.size); at += 16; }
      if (farOffset) setU64(cv, at, offset);
    }
    parts.push(local, entry.data as BlobPart);
    central.push(header);
    offset += local.length + entry.size;
  }
  const directoryOffset = offset;
  const directorySize = central.reduce((total, header) => total + header.length, 0);
  parts.push(...central);
  const zip64 = !!options.forceZip64 || entries.length >= U16 || directoryOffset >= U32 || directorySize >= U32;
  if (zip64) {
    const record = new Uint8Array(56 + 20);
    const rv = new DataView(record.buffer);
    rv.setUint32(0, 0x06064b50, true);
    setU64(rv, 4, 44);
    rv.setUint16(12, 45, true);
    rv.setUint16(14, 45, true);
    setU64(rv, 24, entries.length);
    setU64(rv, 32, entries.length);
    setU64(rv, 40, directorySize);
    setU64(rv, 48, directoryOffset);
    rv.setUint32(56, 0x07064b50, true);
    setU64(rv, 64, directoryOffset + directorySize);
    rv.setUint32(72, 1, true);
    parts.push(record);
  }
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, zip64 ? U16 : entries.length, true);
  ev.setUint16(10, zip64 ? U16 : entries.length, true);
  ev.setUint32(12, zip64 ? U32 : directorySize, true);
  ev.setUint32(16, zip64 ? U32 : directoryOffset, true);
  parts.push(end);
  return new Blob(parts, { type: 'application/zip' });
};

export const encodeTransferArchive = async (bundle: TransferBundle, signal?: AbortSignal): Promise<Blob> => {
  abort(signal);
  const manifest = new TextEncoder().encode(serializeTransfer(bundle.manifest));
  const crcs = await verifyTransferFiles(bundle, signal);
  // Files are commonly already-compressed media. Store them without another
  // compression pass; the resulting ZIP is readable by ordinary ZIP tools.
  const entries: ZipEntry[] = [{ name: TRANSFER_MANIFEST_PATH, data: manifest, size: manifest.byteLength, crc32: crcUpdate(0, manifest) }];
  for (const file of bundle.manifest.files) entries.push({ name: file.path, data: bundle.files.get(file.id)!, size: file.bytes, crc32: crcs.get(file.id)! });
  abort(signal);
  return zipBlob(entries);
};

// ── Reading ────────────────────────────────────────────────────────────────

type Wanted = { size: number; sha256?: string; type?: string };
type Read = { blob: Blob; sha256: string };

/** Two passes allow a re-zipped archive to put its manifest anywhere.
 * Pass one reads only the manifest; pass two reads only declared files.
 * No archive filename is ever passed to the filesystem or used as a URL.
 */
const readEntries = async (archive: Blob, wanted: Map<string, Wanted>, signal?: AbortSignal, exact = false): Promise<Map<string, Read>> => {
  const result = new Map<string, Read>();
  const seen = new Set<string>();
  let failure: Error | undefined;
  const active = new Set<{ terminate: () => void }>();
  const unzip = new Unzip((file) => {
    if (failure) return;
    if (seen.has(file.name) || (file.name !== TRANSFER_MANIFEST_PATH && !FILE_ENTRY.test(file.name))) {
      failure = new TransferFormatError('Duplicate or unsafe archive entries'); return;
    }
    seen.add(file.name);
    const want = wanted.get(file.name);
    if (!want) return;
    if (file.originalSize !== undefined && file.originalSize > want.size) {
      failure = new TransferFormatError('An archive entry exceeds its declared size'); return;
    }
    const hash = sha256.create();
    const collect = new BlobCollector(want.type);
    active.add(file);
    file.ondata = (error, data, final) => {
      if (failure) return;
      if (error) { failure = error; return; }
      if (collect.size + data.byteLength > want.size) {
        failure = new TransferFormatError(file.name === TRANSFER_MANIFEST_PATH ? 'The manifest is larger than a browser can read' : 'An archive entry expands beyond its declared size');
        file.terminate(); return;
      }
      hash.update(data);
      collect.push(data);
      if (final) {
        result.set(file.name, { blob: collect.blob(), sha256: hex(hash.digest()) });
        active.delete(file);
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    let read = 0;
    const total = archive.size;
    for await (const chunk of blobChunks(archive, signal)) {
      for (let at = 0; at < chunk.byteLength; at += SLICE) {
        const slice = chunk.subarray(at, at + SLICE);
        read += slice.byteLength;
        unzip.push(slice, read >= total);
        if (failure) throw failure;
      }
    }
    if (read !== total) fail('The archive could not be read completely');
    if (active.size || [...wanted.keys()].some((path) => !result.has(path))) fail('The archive is incomplete');
    // During pass two every entry must be declared. Pass one deliberately
    // admits yet-unread files so ordering is immaterial.
    if (exact && [...seen].some((path) => !wanted.has(path))) fail('The archive contains undeclared files');
    return result;
  } finally { for (const file of active) file.terminate(); }
};

export const decodeTransferArchive = async (input: Blob | Uint8Array, signal?: AbortSignal): Promise<TransferBundle> => {
  abort(signal);
  const archive = input instanceof Blob ? input : new Blob([input as Uint8Array<ArrayBuffer>]);
  if (!archive.size) fail('Invalid archive size');
  const first = await readEntries(archive, new Map([[TRANSFER_MANIFEST_PATH, { size: MANIFEST_READABLE_BYTES }]]), signal);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(await first.get(TRANSFER_MANIFEST_PATH)!.blob.arrayBuffer()));
  const manifest = parseTransfer(text);
  const wanted = new Map<string, Wanted>([[TRANSFER_MANIFEST_PATH, { size: MANIFEST_READABLE_BYTES }], ...manifest.files.map((file): [string, Wanted] => [file.path, { size: file.bytes, sha256: file.sha256, type: file.mime }])]);
  const entries = await readEntries(archive, wanted, signal, true);
  const files = new Map<string, Blob>();
  for (const file of manifest.files) {
    const entry = entries.get(file.path)!;
    if (entry.blob.size !== file.bytes) fail('A transferred file has the wrong size');
    if (entry.sha256 !== file.sha256) fail('A transferred file failed its checksum');
    files.set(file.id, entry.blob);
  }
  abort(signal);
  return { manifest, files };
};
