import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTransfer, serializeTransfer, transferLimitRefusal, validateTransfer, TRANSFER_FORMAT, TRANSFER_MAX_DEPTH, type ThingTransfer } from './format';
import { DEFAULT_FEATURE_LIMITS, everyFeatureLimit, UNLIMITED } from '../../api/utils/subscriptions/featureLimits';

const fixture = (): ThingTransfer => ({
  format: TRANSFER_FORMAT, version: 1, roots: ['folder'], files: [], things: [
    { id: 'folder', thingtime: ['folder'], crystal: { name: 'Trip 🥰' } },
    { id: 'data', thingtime: ['data', 'custom-kind'], folderId: 'folder', crystal: { title: 'Photo', values: [null, true, 3.5] }, tags: ['travel'] }
  ]
});

test('portable JSON round-trips Unicode, arbitrary content, kinds, and folder structure', () => {
  assert.deepEqual(parseTransfer(serializeTransfer(fixture())), fixture());
});

test('linked galleries reject unsafe URLs, forged metadata, missing targets and incomplete mixed ordering', () => {
  const value = fixture();
  value.links = [{ id: 'link', targetId: 'data', url: 'https://example.com/a.png', mediaKind: 'image', description: 'First line\nSecond 🥰' }];
  value.attachmentOrder = ['link'];
  assert.deepEqual(parseTransfer(serializeTransfer(value)), value);
  for (const url of ['javascript:alert(1)', 'https://user:secret@example.com/a.png', '//example.com/a.png', 'https://example.com/ a.png']) {
    assert.throws(() => validateTransfer({ ...value, links: [{ ...value.links[0], url }] }), /URL/);
  }
  for (const mutate of [
    (v: any) => { delete v.attachmentOrder; },
    (v: any) => { v.attachmentOrder = []; },
    (v: any) => { v.attachmentOrder = ['link', 'link']; },
    (v: any) => { v.links[0].targetId = 'absent'; },
    (v: any) => { v.links[0].mediaKind = 'video'; },
    (v: any) => { v.links[0].nsfw = false; },
    (v: any) => { v.links[0].id = 'data'; },
    (v: any) => { v.links[0].title = 'title\ncontrol'; }
  ]) { const copy = structuredClone(value); mutate(copy); assert.throws(() => validateTransfer(copy)); }
});

test('rejects ownership, ACLs, tokens and raw database metadata at the record boundary', () => {
  for (const field of ['ownerId', 'author', 'acl', 'linkKey', 'secure', '_id', 'uniqueKeys', 'objectSizeBytes']) {
    const value = fixture();
    Object.assign(value.things[0], { [field]: 'untrusted' });
    assert.throws(() => validateTransfer(value), /Unsupported transfer field/);
  }
});

test('the app mark is true or absent, and names no app', () => {
  const value = fixture();
  Object.assign(value.things[0], { appWritten: true });
  assert.equal(validateTransfer(value).things[0].appWritten, true);
  Object.assign(value.things[0], { sharedPartIds: ['part'] });
  assert.deepEqual(validateTransfer(value).things[0].sharedPartIds, ['part']);
  Object.assign(value.things[0], { sharedPartIds: 'part' });
  assert.throws(() => validateTransfer(value));
  Object.assign(value.things[0], { sharedPartIds: [] });
  for (const mark of [false, null, { rootId: 'app' }]) {
    Object.assign(value.things[0], { appWritten: mark });
    assert.throws(() => validateTransfer(value), /Invalid app mark/);
  }
});

test('rejects unsupported formats, duplicate IDs, missing roots and missing relations', () => {
  for (const mutate of [
    (v: any) => { v.version = 2; },
    (v: any) => { v.things.push(v.things[0]); },
    (v: any) => { v.roots = ['missing']; },
    (v: any) => { v.things[1].folderId = 'missing'; },
    (v: any) => { v.things[1].targetId = 'missing'; },
    (v: any) => { v.things[0].folderId = 'folder'; }
  ]) {
    const value = fixture(); mutate(value);
    assert.throws(() => validateTransfer(value));
  }
});

test('rejects prototype payloads and excessive JSON depth before import', () => {
  const value = fixture();
  value.things[1].crystal = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => validateTransfer(value), /Unsafe property/);
  value.things[1].crystal = {};
  let cursor = value.things[1].crystal;
  for (let n = 0; n <= TRANSFER_MAX_DEPTH; n++) { cursor.child = {}; cursor = cursor.child; }
  assert.throws(() => validateTransfer(value), /nested too deeply/);
  assert.equal(({} as any).polluted, undefined);
});

test('files use numbered paths and bounded checksummed manifests, never display names as paths', () => {
  const value = fixture();
  value.files.push({ id: 'file', targetId: 'data', path: 'files/000000', name: 'photo.png', mime: 'image/png', bytes: 12, sha256: 'a'.repeat(64), title: 'Photo 🥰', description: 'First\nSecond', filenamePreview: 'Friendly filename' });
  assert.deepEqual(parseTransfer(serializeTransfer(value)), value);
  for (const patch of [{ title: 'bad\nline' }, { description: 'bad\u0000control' }, { nsfw: false }, { detectedContentType: 'image/png' }]) {
    assert.throws(() => validateTransfer({ ...value, files: [{ ...value.files[0], ...patch }] }));
  }
  for (const path of ['../photo', '/etc/file', 'files/../file', 'files\\photo', 'https://example.com/photo', 'files/000001']) {
    assert.throws(() => validateTransfer({ ...value, files: [{ ...value.files[0], path }] }), /archive file path/);
  }
  // The format has no size limit: 8 GiB of declared file bytes is valid.
  value.files[0].bytes = 8 * 1024 ** 3;
  assert.doesNotThrow(() => validateTransfer(value));
});

test('malformed JSON fails without a partial result', () => {
  assert.throws(() => parseTransfer('{'), /valid JSON/);
});

test('counts and bytes are tier settings: unlimited on every tier, a finite value still refuses', () => {
  const value = fixture();
  value.things = Array.from({ length: 1500 }, (_, index) => ({ id: `t${index}`, thingtime: ['data'], crystal: {} }));
  value.roots = ['t0'];
  value.files = Array.from({ length: 2500 }, (_, index) => ({ id: `f${index}`, targetId: 't0', path: `files/${index.toString().padStart(6, '0')}`, name: 'a', mime: 'text/plain', bytes: 1024 ** 2, sha256: 'a'.repeat(64) }));
  assert.doesNotThrow(() => parseTransfer(serializeTransfer(value)), 'beyond the old 1,000 Things, 2,000 files and 512 MB');
  assert.equal(transferLimitRefusal(value, DEFAULT_FEATURE_LIMITS), null);
  assert.equal(transferLimitRefusal(value, everyFeatureLimit(UNLIMITED)), null);
  assert.match(transferLimitRefusal(value, { ...DEFAULT_FEATURE_LIMITS, transferThings: 1000 })!, /1,000 Things.*1,500/);
  assert.match(transferLimitRefusal(value, { ...DEFAULT_FEATURE_LIMITS, transferFiles: 2000 })!, /2,500/);
  assert.match(transferLimitRefusal(value, { ...DEFAULT_FEATURE_LIMITS, transferFileBytes: 512 * 1024 ** 2 })!, /bytes/);
});

test('portable metadata roundtrips long shared names, annotations, URLs and tags within archive framing', () => {
 const value = fixture();
 value.things[1].tags = Array.from({ length: 30 }, (_, index) => `tag-${index}-${'long'.repeat(200)}`);
 const metadata = { name: `  ${'original'.repeat(150)}.custom  `, title: 'title'.repeat(300), description: 'description\n'.repeat(300), filenamePreview: 'shown'.repeat(300) };
 metadata.description = metadata.description.trim();
 value.files.push({ id: 'file', targetId: 'data', path: 'files/000000', mime: 'application/octet-stream', bytes: 0, sha256: 'a'.repeat(64), ...metadata });
 value.links = [{ id: 'long-link', targetId: 'data', url: `https://example.test/${'path'.repeat(1000)}.png`, mediaKind: 'image', title: metadata.title }];
 value.attachmentOrder = ['file', 'long-link'];
 assert.deepEqual(parseTransfer(serializeTransfer(value)), value);
});
