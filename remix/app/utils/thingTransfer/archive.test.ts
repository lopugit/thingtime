import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync } from 'fflate';
import { decodeTransferArchive, digestTransferBytes, encodeTransferArchive, transferChecksum, zipBlob, type TransferBundle } from './archive';
import { TRANSFER_FORMAT, serializeTransfer, type ThingTransfer } from './format';

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const fixture = async (): Promise<TransferBundle> => {
  const bytes = new TextEncoder().encode('An actual file 🥰\n');
  return {
    manifest: { format: TRANSFER_FORMAT, version: 1, roots: ['root'], things: [{ id: 'root', thingtime: ['post'], crystal: { text: 'Hello' } }],
      files: [{ id: 'photo', targetId: 'root', path: 'files/000000', name: 'hello.txt', mime: 'text/plain', bytes: bytes.length, sha256: await transferChecksum(bytes) }] },
    files: new Map([['photo', new Blob([bytes])]])
  };
};
const same = async (actual: TransferBundle, expected: TransferBundle) => {
  assert.deepEqual(actual.manifest, expected.manifest);
  assert.deepEqual([...actual.files.keys()], [...expected.files.keys()]);
  for (const [id, blob] of expected.files) assert.deepEqual(await bytesOf(actual.files.get(id)!), await bytesOf(blob));
};
const plain = async (bundle: TransferBundle) => bytesOf(bundle.files.get('photo')!);

test('ZIP round trip preserves actual bytes, Unicode filenames and manifest', async () => {
  const bundle = await fixture();
  bundle.manifest.files[0].name = 'hello 🥰.txt';
  const archive = await encodeTransferArchive(bundle);
  assert.ok(archive instanceof Blob);
  await same(await decodeTransferArchive(archive), bundle);
  // Ordinary ZIP tools read it too.
  const entries = unzipSync(await bytesOf(archive));
  assert.deepEqual(entries['files/000000'], await plain(bundle));
});

test('imports deflated files when a ZIP tool reordered the manifest last', async () => {
  const bundle = await fixture();
  const bytes = zipSync({ 'files/000000': await plain(bundle), 'thingtime.json': new TextEncoder().encode(serializeTransfer(bundle.manifest)) }, { level: 6 });
  await same(await decodeTransferArchive(bytes), bundle);
});

test('ZIP64 records are written correctly and read back', async () => {
  const bundle = await fixture();
  const manifest = new TextEncoder().encode(serializeTransfer(bundle.manifest));
  const file = await plain(bundle);
  const archive = zipBlob([
    { name: 'thingtime.json', data: manifest, size: manifest.length, crc32: (await digestTransferBytes(manifest)).crc32 },
    { name: 'files/000000', data: new Blob([file]), size: file.length, crc32: (await digestTransferBytes(file)).crc32 }
  ], { forceZip64: true });
  const raw = await bytesOf(archive);
  const view = new DataView(raw.buffer);
  assert.equal(view.getUint32(raw.length - 22 - 20, true), 0x07064b50, 'ZIP64 end locator');
  assert.equal(view.getUint32(raw.length - 22 - 20 - 56, true), 0x06064b50, 'ZIP64 end record');
  assert.equal(view.getUint16(raw.length - 22 + 10, true), 0xffff, 'classic entry count points to ZIP64');
  await same(await decodeTransferArchive(archive), bundle);
  assert.deepEqual(unzipSync(raw)['files/000000'], file, 'an independent reader agrees');
});

test('no Thing, file or byte count limits the archive itself', async () => {
  const things = 1200, files = 2500;
  const manifest: ThingTransfer = { format: TRANSFER_FORMAT, version: 1, roots: ['t0'],
    things: Array.from({ length: things }, (_, index) => ({ id: `t${index}`, thingtime: ['post'], crystal: { text: `Thing ${index}` } })), files: [] };
  const blobs = new Map<string, Blob>();
  for (let index = 0; index < files; index++) {
    const bytes = new TextEncoder().encode(`file ${index}`);
    manifest.files.push({ id: `f${index}`, targetId: `t${index % things}`, path: `files/${index.toString().padStart(6, '0')}`, name: `${index}.txt`, mime: 'text/plain', bytes: bytes.length, sha256: await transferChecksum(bytes) });
    blobs.set(`f${index}`, new Blob([bytes]));
  }
  const bundle = { manifest, files: blobs };
  const back = await decodeTransferArchive(await encodeTransferArchive(bundle));
  assert.equal(back.manifest.things.length, things);
  assert.equal(back.files.size, files);
  assert.equal(new TextDecoder().decode(await bytesOf(back.files.get('f2499')!)), 'file 2499');
});

test('refuses missing and tampered bytes before creating an archive', async () => {
  const bundle = await fixture();
  bundle.files.set('photo', new Blob([new Uint8Array(bundle.manifest.files[0].bytes)]));
  await assert.rejects(encodeTransferArchive(bundle), /checksum/);
  bundle.files.clear();
  await assert.rejects(encodeTransferArchive(bundle), /missing/);
});

test('refuses undeclared paths, missing files and zip-slip entries', async () => {
  const bundle = await fixture();
  const manifest = new TextEncoder().encode(serializeTransfer(bundle.manifest));
  await assert.rejects(decodeTransferArchive(zipSync({ 'thingtime.json': manifest })), /incomplete/);
  for (const path of ['../escape', '/tmp/escape', 'files/000001']) {
    await assert.rejects(decodeTransferArchive(zipSync({ 'thingtime.json': manifest, 'files/000000': await plain(bundle), [path]: new Uint8Array() })));
  }
});

test('checks actual inflated size and digest, not just a valid manifest', async () => {
  const bundle = await fixture();
  const manifest = new TextEncoder().encode(serializeTransfer(bundle.manifest));
  await assert.rejects(decodeTransferArchive(zipSync({ 'thingtime.json': manifest, 'files/000000': new Uint8Array(100000) })), /size/);
  await assert.rejects(decodeTransferArchive(zipSync({ 'thingtime.json': manifest, 'files/000000': new Uint8Array(bundle.manifest.files[0].bytes) })), /checksum/);
});

test('cancellation stops processing without returning a partial bundle', async () => {
  const bundle = await fixture();
  const signal = AbortSignal.abort(new Error('cancelled'));
  await assert.rejects(encodeTransferArchive(bundle, signal), /cancelled/);
  await assert.rejects(decodeTransferArchive(await encodeTransferArchive(bundle), signal), /cancelled/);
});

test('zero-file manifests do not hide undeclared archive entries', async () => {
  const bundle = await fixture();
  bundle.manifest.files = [];
  const archive = zipSync({ 'thingtime.json': new TextEncoder().encode(serializeTransfer(bundle.manifest)), 'files/000000': new Uint8Array() });
  await assert.rejects(decodeTransferArchive(archive), /undeclared/);
});

test('forged ZIP size headers cannot bypass the streaming output check', async () => {
  const bundle = await fixture();
  const archive = zipSync({ 'thingtime.json': new TextEncoder().encode(serializeTransfer(bundle.manifest)), 'files/000000': new Uint8Array(100000) }, { level: 9 });
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  for (let offset = 0; offset + 46 < archive.length; offset++) {
    const signature = view.getUint32(offset, true);
    const header = signature === 0x04034b50 ? 30 : signature === 0x02014b50 ? 46 : 0;
    if (header && new TextDecoder().decode(archive.subarray(offset + header, offset + header + 12)) === 'files/000000') {
      view.setUint32(offset + (header === 30 ? 22 : 24), bundle.manifest.files[0].bytes, true);
    }
  }
  await assert.rejects(decodeTransferArchive(archive), /expands beyond/);
});
