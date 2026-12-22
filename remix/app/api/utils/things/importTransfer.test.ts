import test from 'node:test';
import assert from 'node:assert/strict';
import { importTransfer, orderTransferImports } from './importTransfer';
import { TRANSFER_FORMAT, TRANSFER_LIMITS, type ThingTransfer } from '../../../utils/thingTransfer/format';
import { rewriteTransferMedia } from './transferMediaCore';
import { resolveTemplate } from '../../../components/ComponentsLibrary/componentTemplate';
import { compositionAttachmentIds } from '../actions/compositionMediaCore';
import { CHAT_ARCHIVE_KINDS } from '../../../utils/thingTransfer/chatArchive';
import { isProtectedThingtime } from '../../../schemas/registry';
import { DEFAULT_FEATURE_LIMITS } from '../subscriptions/featureLimits';

const fixture = (): ThingTransfer => ({ format: TRANSFER_FORMAT, version: 1, roots: ['folder'], files: [], things: [
  { id: 'data', thingtime: ['data'], folderId: 'folder', crystal: { schemaId: 'schema', name: 'note', text: 'schema' }, extended: { custom: 42 } },
  { id: 'schema', thingtime: ['schema'], folderId: 'folder', crystal: { name: 'My schema' } },
  { id: 'folder', thingtime: ['folder'], crystal: { name: 'Folder' } }
] });

const harness = () => {
  const writes: any[] = [];
  const removed: string[] = [];
  let next = 0;
  return { writes, removed, deps: {
    uuid: () => `new-${++next}`,
    create: async (owner: string, input: any, viewer: any) => { writes.push({ owner, input, viewer }); return { ok: true, doc: { shareId: input.shareId } } as any; },
    remove: async (_viewer: any, id: any) => { removed.push(id); return { ok: true } as any; }
  } };
};

const largeFileFixture = () => {
  const manifest = fixture();
  manifest.files = ['first', 'second'].map((id, index) => ({ id, targetId: 'data', path: `files/${String(index).padStart(6, '0')}`,
    name: `${id}.bin`, mime: 'application/octet-stream', bytes: 300 * 1024 * 1024, sha256: 'a'.repeat(64) }));
  return manifest;
};

test('metadata-only account imports above 512 MiB preserve ownership, ready-upload inspection and binding', async () => {
  const manifest = largeFileFixture(), { deps, writes } = harness(); let bound = false;
  const result = await importTransfer({ id: 'recipient' }, { manifest, files: { first: 'upload-first', second: 'upload-second' } }, undefined, {
    ...deps,
    inspectFiles: async (owner, ids) => { assert.equal(owner, 'recipient'); assert.deepEqual(ids, ['upload-first', 'upload-second']); return { ok: true, hasAny: true, hasVisual: false }; },
    getFile: async (owner, id) => { assert.equal(owner, 'recipient'); assert.match(id, /^upload-/); return { crystal: { size: manifest.files[0].bytes } } as any; },
    bindFiles: ids => { assert.deepEqual(ids, ['upload-first', 'upload-second']); bound = true; return undefined as any; }
  });
  assert.equal(result.ok, true); assert.equal(bound, true);
  assert.ok(writes.every(row => row.owner === 'recipient' && row.input.acl[0] === 'tt:user'));
});

test('large imports refuse malformed or unsafe aggregate sizes before inspecting or writing', async () => {
  for (const sizes of [[-1, 1], [0.5, 1], [Number.MAX_SAFE_INTEGER + 1, 1], [Number.MAX_SAFE_INTEGER, 1]]) {
    const manifest = largeFileFixture(); manifest.files.forEach((file, i) => { file.bytes = sizes[i]; });
    const { deps, writes, removed } = harness();
    const result = await importTransfer({ id: 'recipient' }, { manifest, files: { first: 'upload-first', second: 'upload-second' } }, undefined, {
      ...deps, inspectFiles: async () => { assert.fail('Invalid sizes must fail before file inspection'); }
    });
    assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 400);
    assert.deepEqual(writes, []); assert.deepEqual(removed, []);
  }
});

test('large import access, quota and cancellation failures preserve rollback without retrying', async () => {
  for (const failure of ['access', 'quota', 'cancel']) {
    const manifest = largeFileFixture(), { deps, writes, removed } = harness(), controller = new AbortController();
    const result = await importTransfer({ id: 'recipient' }, { manifest, files: { first: 'upload-first', second: 'upload-second' } }, controller.signal, {
      ...deps,
      inspectFiles: async () => failure === 'access' ? { ok: false, status: 403, error: 'Not an owned ready upload' } : { ok: true, hasAny: true, hasVisual: false },
      getFile: async () => ({ crystal: { size: manifest.files[0].bytes } }) as any,
      bindFiles: () => undefined as any,
      create: async (...args: Parameters<typeof deps.create>) => {
        if (failure === 'quota' && writes.length === 1) return { ok: false, status: 413, error: 'Storage quota exceeded' } as any;
        const made = await deps.create(...args);
        if (failure === 'cancel') controller.abort();
        return made;
      }
    });
    assert.equal(result.ok, false);
    if (failure === 'access') assert.deepEqual(writes, []);
    else { assert.equal(writes.length, 1); assert.deepEqual(removed, [writes[0].input.shareId]); }
  }
});

const archiveFixture = (id = 'archive'): ThingTransfer['things'] => {
  const at = '2026-09-01T00:00:00.000Z';
  return [
    { id, thingtime: ['chat-archive'], folderId: 'folder', crystal: { name: 'History', topic: '', chatType: 'dm', createdAt: at, selfParticipantId: `${id}-self` } },
    { id: `${id}-self`, targetId: id, thingtime: ['chat-archive-participant'], crystal: { username: 'original', displayName: 'Original', nickname: '', joinedAt: at } },
    { id: `${id}-other`, targetId: id, thingtime: ['chat-archive-participant'], crystal: { username: 'friend', displayName: 'Friend', nickname: '', joinedAt: at } },
    { id: `${id}-message`, targetId: id, thingtime: ['chat-archive-message'], crystal: { participantId: `${id}-self`, text: 'Exact\n history 🥰', createdAt: at, deleted: false } }
  ];
};

test('imports entire archives after folders through the dedicated writer and returns its actual identities', async () => {
  const { writes, deps } = harness();
  const manifest = fixture(); manifest.things.push(...archiveFixture()); manifest.roots.push('archive');
  const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, {
    ...deps,
    createArchive: async (owner, input, root, resources) => {
      assert.equal(owner, 'recipient'); assert.equal(root, 'archive'); assert.deepEqual(input, manifest);
      assert.equal(resources.folderId, writes[0].input.shareId);
      assert.deepEqual([...resources.files], []); assert.deepEqual([...resources.emojis!], []);
      assert.deepEqual(writes.map(row => row.input.thingtime[0]), ['folder', 'schema', 'data']);
      return { rootId: 'copied-archive', ids: Object.fromEntries(archiveFixture().map(row => [row.id, `copied-${row.id}`])), imported: 4 };
    }
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.imported, 7); assert.equal(result.ids['archive-message'], 'copied-archive-message');
  assert.deepEqual(result.roots, [writes[0].input.shareId, 'copied-archive']);
  for (const kind of CHAT_ARCHIVE_KINDS) assert.equal(isProtectedThingtime([kind]), true);
});

test('invalid archive authorities and orphan rows are rejected before any writes', async () => {
  for (const invalid of ['authority', 'orphan', 'mixed']) {
    const { writes, deps } = harness(); const manifest = fixture(); const rows = archiveFixture();
    if (invalid === 'authority') rows[1].crystal.userId = 'victim';
    if (invalid === 'orphan') rows.shift();
    if (invalid === 'mixed') rows[1].thingtime.push('user');
    manifest.things.push(...rows);
    const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, {
      ...deps, createArchive: async () => { assert.fail('must not write an invalid archive'); }
    });
    assert.equal(result.ok, false); assert.deepEqual(writes, []);
  }
});

test('archive avatars use fresh prepared uploads and are not bound by generic Thing creation', async () => {
  const { deps, writes } = harness(); const manifest = fixture(); const rows = archiveFixture();
  rows[2].crystal.avatarFileId = 'avatar'; manifest.things.push(...rows);
  manifest.files.push({ id: 'avatar', targetId: 'archive-other', name: 'avatar.png', mime: 'image/png', bytes: 68, path: 'files/000000', sha256: 'a'.repeat(64) });
  let inspected = false;
  const result = await importTransfer({ id: 'recipient' }, { manifest, files: { avatar: 'fresh-upload' } }, undefined, {
    ...deps,
    inspectFiles: async (owner, ids) => { assert.equal(owner, 'recipient'); assert.deepEqual(ids, ['fresh-upload']); inspected = true; return { ok: true, hasAny: true, hasVisual: true }; },
    getFile: async () => ({ crystal: { size: 68 } }) as any,
    bindFiles: () => { assert.fail('archive writer owns the binding transaction'); },
    createArchive: async (_owner, input, _root, resources) => {
      assert.equal(inspected, true); assert.equal(resources.files.get('avatar'), 'fresh-upload');
      assert.equal(input.things.find(row => row.id === 'archive-other')!.crystal.avatarFileId, 'avatar');
      return { rootId: 'copied-archive', ids: Object.fromEntries(rows.map(row => [row.id, `copied-${row.id}`])), imported: rows.length };
    }
  });
  assert.equal(result.ok, true); assert.equal(writes.length, 3);
});

test('failed later archive uses whole-archive cleanup and retains dependencies when cleanup fails', async () => {
  for (const cleanupFails of [false, true]) {
    const { writes, removed, deps } = harness(); const manifest = fixture();
    manifest.things.push(...archiveFixture(), ...archiveFixture('second'));
    const archiveRemovals: string[] = [];
    const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, {
      ...deps,
      createArchive: async (_owner, _input, root) => {
        if (root === 'second') throw new Error('quota exhausted');
        return { rootId: 'copied-archive', ids: Object.fromEntries(archiveFixture().map(row => [row.id, `copied-${row.id}`])), imported: 4 };
      },
      removeArchive: async (owner, root) => {
        assert.equal(owner, 'recipient'); archiveRemovals.push(root);
        if (cleanupFails) throw new Error('object deletion deferred');
        return { ok: true, deleted: 4 };
      }
    });
    assert.equal(result.ok, false); assert.deepEqual(archiveRemovals, ['copied-archive']);
    assert.deepEqual(removed, cleanupFails ? [] : writes.map(row => row.input.shareId).reverse());
    if (cleanupFails) {
      assert.ok('remainingIds' in result);
      assert.deepEqual(result.remainingIds, ['copied-archive', ...writes.map(row => row.input.shareId).reverse()]);
    }
  }
});

test('abort during the final archive commit cleans the returned archive instead of claiming success', async () => {
  const { deps, removed } = harness(); const controller = new AbortController();
  const manifest = fixture(); manifest.things.push(...archiveFixture());
  const result = await importTransfer({ id: 'recipient' }, { manifest }, controller.signal, {
    ...deps,
    createArchive: async () => { controller.abort(); return { rootId: 'copied-archive', ids: {}, imported: 4 }; },
    removeArchive: async (_owner, id) => { removed.push(id); return { ok: true, deleted: 4 }; }
  });
  assert.equal(result.ok, false); assert.equal(removed[0], 'copied-archive');
});

test('imports fresh private linked galleries in mixed attachment order through normal link writers', async () => {
  const { writes, deps } = harness();
  const manifest = fixture();
  manifest.links = [{ id: 'link', targetId: 'data', url: 'https://example.com/a.png', mediaKind: 'image', title: 'Title', description: 'Line\nTwo' }];
  manifest.files = [{ id: 'file', targetId: 'data', path: 'files/000000', name: 'a.txt', mime: 'text/plain', bytes: 4, sha256: 'a'.repeat(64) }];
  manifest.attachmentOrder = ['link', 'file'];
  let annotations: unknown;
  let bound: readonly string[] = [];
  const result = await importTransfer({ id: 'recipient' }, { manifest, files: { file: 'upload' } }, undefined, {
    ...deps,
    link: async (owner, input) => { assert.equal(owner, 'recipient'); assert.deepEqual(input, { url: manifest.links![0].url, mediaKind: 'image', purpose: 'post' }); return { ok: true, attachment: { id: 'new-link' } } as any; },
    annotate: async (_owner, input) => { annotations = input; return { ok: true } as any; },
    inspectFiles: async (_owner, ids) => { assert.deepEqual(ids, ['new-link', 'upload']); return { ok: true, hasAny: true, hasVisual: true }; },
    getFile: async (_owner, id) => id === 'new-link' ? { attachmentLinked: true, crystal: { url: manifest.links![0].url } } as any : { crystal: { size: 4 } } as any,
    bindFiles: (ids) => { bound = ids; return (async () => {}) as any; }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(bound, ['new-link', 'upload']);
  assert.deepEqual(annotations, { id: 'new-link', title: 'Title', description: 'Line\nTwo', filenamePreview: undefined });
  assert.ok(result.ok && result.linksImported === 1 && result.filesImported === 1);
  assert.ok(writes.every((write) => JSON.stringify(write.input.acl) === '["tt:user"]'));
});

test('failed link annotation cleans only the new unbound draft and reports deferred cleanup', async () => {
  for (const deferred of [false, true]) {
    const { writes, deps } = harness();
    const manifest = fixture();
    manifest.links = [{ id: 'source-link', targetId: 'data', url: 'https://example.com/a.png', mediaKind: 'image', title: 'Title' }];
    manifest.attachmentOrder = ['source-link'];
    const removed: unknown[] = [];
    const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, {
      ...deps,
      link: async () => ({ ok: true, attachment: { id: 'new-link' } }) as any,
      annotate: async () => ({ ok: false, status: 403, error: 'quota' }),
      getFile: async () => ({ targetId: null }) as any,
      removeFile: async (_owner, input) => { removed.push(input); return { ok: true, deferred }; }
    });
    assert.equal(result.ok, false); assert.equal(writes.length, 0);
    assert.deepEqual(removed, [{ id: 'new-link' }]);
    assert.equal('remainingIds' in result, deferred);
  }
});

test('imports folders and schemas before dependent data, with private fresh ownership and preserved extended content', async () => {
  const { writes, deps } = harness();
  const original = fixture();
  const result = await importTransfer({ id: 'recipient' }, { manifest: original, folderId: 'destination' }, undefined, deps);
  assert.equal(result.ok, true);
  assert.deepEqual(writes.map((write) => write.input.thingtime[0]), ['folder', 'schema', 'data']);
  for (const write of writes) { assert.equal(write.owner, 'recipient'); assert.deepEqual(write.input.acl, ['tt:user']); assert.equal(write.viewer.id, 'recipient'); }
  assert.equal(writes[0].input.folderId, 'destination');
  assert.equal(writes[2].input.folderId, writes[0].input.shareId);
  assert.equal(writes[2].input.crystal.schemaId, writes[1].input.shareId);
  assert.equal(writes[2].input.crystal.text, 'schema');
  assert.deepEqual(writes[2].input.extended, { custom: 42 });
  assert.deepEqual(original, fixture());
});

test('rejects forged account records, caller ACL/owner fields, and unresolved structural cycles before writes', async () => {
  const { writes, deps } = harness();
  const managed = fixture(); managed.things[0].thingtime = ['user'];
  assert.equal((await importTransfer({ id: 'recipient' }, { manifest: managed }, undefined, deps)).ok, false);
  const forged = fixture(); Object.assign(forged.things[0], { ownerId: 'victim', acl: ['tt:all'] });
  assert.equal((await importTransfer({ id: 'recipient' }, { manifest: forged }, undefined, deps)).ok, false);
  const cycle = fixture(); cycle.things[0].targetId = 'schema'; cycle.things[1].targetId = 'data';
  assert.throws(() => orderTransferImports(cycle), /Circular/);
  assert.equal((await importTransfer({ id: 'recipient' }, { manifest: cycle }, undefined, deps)).ok, false);
  assert.equal(writes.length, 0);
});

test('failure cleans only newly created records in reverse order and reports failed cleanup', async () => {
  const { writes, removed, deps } = harness();
  const create = deps.create;
  deps.create = async (...args) => writes.length === 2 ? { ok: false, status: 403, error: 'quota denied' } : create(...args);
  const result = await importTransfer({ id: 'recipient' }, { manifest: fixture() }, undefined, deps);
  assert.equal(result.ok, false);
  assert.deepEqual(removed, writes.map((write) => write.input.shareId).reverse());
  const second = harness();
  const createForSecond = second.deps.create;
  second.deps.create = async (...args) => second.writes.length ? { ok: false, status: 403, error: 'quota denied' } : createForSecond(...args);
  second.deps.remove = async () => ({ ok: false, status: 503, error: 'cleanup unavailable' });
  const failed = await importTransfer({ id: 'recipient' }, { manifest: fixture() }, undefined, second.deps);
  assert.equal(failed.ok, false);
  assert.ok('remainingIds' in failed && Array.isArray(failed.remainingIds) && failed.remainingIds.length === 1);
});

test('file imports require distinct authorized ready uploads before any Thing writes', async () => {
  const { writes, deps } = harness();
  const manifest = fixture();
  manifest.files = [{ id: 'old-file', targetId: 'data', name: 'test.txt', mime: 'text/plain', path: 'files/000000', bytes: 4, sha256: 'a'.repeat(64) }];
  const absent = await importTransfer({ id: 'recipient' }, { manifest }, undefined, deps);
  assert.equal(absent.ok, false);
  const denied = await importTransfer({ id: 'recipient' }, { manifest, files: { 'old-file': 'foreign-upload' } }, undefined, {
    ...deps, inspectFiles: async () => ({ ok: false, status: 403, error: 'not your upload' })
  });
  assert.equal(denied.ok, false);
  assert.equal(writes.length, 0);
});

test('failed or uncertain child rollback preserves its earlier folder and schema dependencies', async () => {
  for (const throws of [false, true]) {
    const { writes, removed, deps } = harness(); const originalCreate = deps.create;
    const manifest = fixture();
    manifest.things.push({ id: 'last', thingtime: ['data'], crystal: { name: 'Fail here' } });
    deps.create = async (...args) => writes.length === 3 ? { ok: false, status: 403, error: 'quota' } : originalCreate(...args);
    deps.remove = async (_viewer, id) => {
      removed.push(id);
      if (throws) throw new Error('Deletion response lost');
      return { ok: false, status: 503, error: 'Deferred child cleanup' };
    };
    const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, deps);
    assert.equal(result.ok, false);
    const createdIds = writes.map(write => write.input.shareId);
    assert.deepEqual(removed, [createdIds[2]], 'never attempt to delete the surviving child\'s earlier schema/folder');
    assert.equal('status' in result && result.status, 503);
    assert.deepEqual('remainingIds' in result && result.remainingIds, [...createdIds].reverse());
  }
});

test('incomplete rollback preserves linked resources and reports them with recovery dependencies', async () => {
  const { writes, deps } = harness(); const originalCreate = deps.create; const fileDeletes: unknown[] = [];
  const manifest = fixture();
  manifest.things.push({ id: 'last', thingtime: ['data'], crystal: {} });
  manifest.links = [{ id: 'link', targetId: 'data', url: 'https://example.com/photo.png', mediaKind: 'image' }];
  manifest.attachmentOrder = ['link'];
  deps.create = async (...args) => writes.length === 3 ? { ok: false, status: 403, error: 'quota' } : originalCreate(...args);
  const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, {
    ...deps, remove: async () => ({ ok: false, status: 503, error: 'Deferred child cleanup' }),
    link: async () => ({ ok: true, attachment: { id: 'new-link' } }) as any,
    inspectFiles: async () => ({ ok: true, hasAny: true, hasVisual: true }),
    getFile: async () => ({ attachmentLinked: true, crystal: { url: manifest.links![0].url } }) as any,
    bindFiles: () => (async () => {}) as any,
    removeFile: async (_owner, input) => { fileDeletes.push(input); return { ok: true, deferred: false }; }
  });
  assert.equal(result.ok, false); assert.deepEqual(fileDeletes, []);
  assert.deepEqual('remainingIds' in result && result.remainingIds, [...writes.map(write => write.input.shareId).reverse(), 'new-link']);
});

test('stored-file annotations use a fresh-unbound fence after upload validation and before Thing writes', async () => {
  for (const rejected of [false, true]) {
    const { writes, deps } = harness();
    const manifest = fixture();
    manifest.files = [{ id: 'file', targetId: 'data', name: 'a.txt', mime: 'text/plain', path: 'files/000000', bytes: 4, sha256: 'a'.repeat(64), title: 'Title 🥰', description: 'One\nTwo', filenamePreview: 'Display name' }];
    let inspected = false;
    let annotated = false;
    const result = await importTransfer({ id: 'recipient' }, { manifest, files: { file: 'fresh-upload' } }, undefined, {
      ...deps,
      inspectFiles: async () => { inspected = true; return { ok: true, hasAny: true, hasVisual: false }; },
      getFile: async () => ({ crystal: { size: 4 } }) as any,
      annotate: async (owner, input, options) => {
        assert.ok(inspected); assert.equal(writes.length, 0); assert.equal(owner, 'recipient');
        assert.deepEqual(options, { unboundPostOnly: true });
        assert.deepEqual(input, { id: 'fresh-upload', title: 'Title 🥰', description: 'One\nTwo', filenamePreview: 'Display name' });
        annotated = true;
        return rejected ? { ok: false, status: 409, error: 'concurrent bind' } : { ok: true, attachment: {} } as any;
      },
      bindFiles: () => (async () => {}) as any
    });
    assert.ok(annotated); assert.equal(result.ok, !rejected);
    if (rejected) assert.equal(writes.length, 0);
  }
});

test('cancelled imports perform no writes and do not retry creation', async () => {
  const { writes, deps } = harness();
  const result = await importTransfer({ id: 'recipient' }, { manifest: fixture() }, AbortSignal.abort(new Error('cancelled')), deps);
  assert.equal(result.ok, false);
  assert.equal(writes.length, 0);
});

test('imported split-template media preserves saved and page-instance arguments and composes on re-import', () => {
  const things: ThingTransfer['things'] = [
    { id: 'component', thingtime: ['component'], crystal: {
      savedArgs: { prefix: 'att_', suffix: 'default' },
      render: { tag: 'img', props: { src: '/api/v1/attachments/content?id={prefix}{suffix}', title: '{prefix}{suffix}',
        _hover: { backgroundImage: 'url(/api/v1/attachments/content?id={prefix}{suffix})' } }
      }
    } },
    { id: 'page', thingtime: ['webpage'], crystal: { blocks: [
      { id: 'a', type: 'component', component: 'component', args: { prefix: 'att_', suffix: 'instance' } },
      { id: 'b', type: 'component', component: 'component', args: { prefix: 'att_', suffix: 'second' } }
    ] } }
  ];
  const original = structuredClone(things);
  const copies = new Map([['att_default', 'copy_default'], ['att_instance', 'copy_instance'], ['att_second', 'copy_second']]);
  const crystals = rewriteTransferMedia(things, copies);
  const component = crystals.get('component')!;
  for (const suffix of ['default', 'instance', 'second']) {
    const rendered = resolveTemplate(component.render, { prefix: 'att_', suffix }) as any;
    assert.equal(rendered.props.src, `/api/v1/attachments/content?id=copy_${suffix}`);
    assert.equal(rendered.props.title, `att_${suffix}`);
    assert.match(rendered.props._hover.backgroundImage, new RegExp(`copy_${suffix}`));
  }
  const pageMedia = compositionAttachmentIds(['webpage'], crystals.get('page')!, { component: () => component });
  assert.deepEqual([...pageMedia].sort(), ['copy_instance', 'copy_second']);
  const again = rewriteTransferMedia(things.map(thing => ({ ...thing, crystal: crystals.get(thing.id)! })),
    new Map([...copies.values()].map(id => [id, `again_${id}`]))).get('component')!;
  assert.equal((resolveTemplate(again.render, { prefix: 'att_', suffix: 'instance' }) as any).props.src, '/api/v1/attachments/content?id=again_copy_instance');
  assert.deepEqual(things, original);
});

test('import service persists late bindings only after normal ready-upload checks', async () => {
  const { writes, deps } = harness();
  const manifest: ThingTransfer = { format: TRANSFER_FORMAT, version: 1, roots: ['component'], things: [
    { id: 'component', thingtime: ['component'], crystal: { savedArgs: { suffix: 'source' }, render: {
      tag: 'img', props: { src: '/api/v1/attachments/content?id=att_{suffix}' }
    } } }
  ], files: [{ id: 'att_source', targetId: 'component', name: 'photo.png', mime: 'image/png', bytes: 1, path: 'files/000000', sha256: 'a'.repeat(64) }] };
  let inspected = false;
  const result = await importTransfer({ id: 'recipient' }, { manifest, files: { att_source: 'uploaded_copy' } }, undefined, {
    ...deps,
    inspectFiles: async () => { inspected = true; return { ok: true, hasAny: true, hasVisual: true } as any; },
    getFile: async () => ({ crystal: { size: 1 } } as any),
    bindFiles: () => (async () => {}) as any
  });
  assert.equal(result.ok, true); assert.equal(inspected, true); assert.equal(writes.length, 1);
  const crystal = writes[0].input.crystal;
  assert.equal((resolveTemplate(crystal.render, crystal.savedArgs) as any).props.src, '/api/v1/attachments/content?id=uploaded_copy');
});

test('a portable webpage imports without its automatic Action opt-in', async () => {
  const { writes, deps } = harness();
  const manifest = fixture();
  const activationAction = { action: 'existing-private-action', cadence: 'open' };
  const blocks = [{ id: 'title', type: 'text', text: 'Imported page' }];
  manifest.things.push({ id: 'page', folderId: 'folder', thingtime: ['webpage'],
    crystal: { name: 'Imported page', blocks, activationAction } });

  const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, deps);
  assert.equal(result.ok, true);
  const page = writes.find(row => row.input.thingtime.includes('webpage'));
  assert.deepEqual(page?.input.crystal, { name: 'Imported page', blocks });
  assert.deepEqual(manifest.things.find(thing => thing.id === 'page')?.crystal.activationAction, activationAction);
});

test('an imported Builder app opens at its imported entry page', async () => {
  const { writes, deps } = harness();
  const manifest = fixture();
  manifest.things.push({ id: 'page', folderId: 'folder', thingtime: ['webpage'], crystal: { name: 'Entry', blocks: [{ id: 'title', type: 'text', text: 'Entry' }] } });
  const folder = manifest.things.find(thing => thing.id === 'folder')!;
  folder.crystal = { name: 'App', builderApp: true, metadata: { entryPointThingId: 'page', note: 'kept' } };

  const result = await importTransfer({ id: 'recipient' }, { manifest }, undefined, deps);
  assert.equal(result.ok, true);
  const page = writes.find(row => row.input.thingtime.includes('webpage'));
  const app = writes.find(row => row.input.thingtime.includes('folder'));
  assert.deepEqual(app?.input.crystal.metadata, { entryPointThingId: page?.input.shareId, note: 'kept' });
  assert.notEqual(page?.input.shareId, 'page');
  assert.deepEqual(folder.crystal.metadata, { entryPointThingId: 'page', note: 'kept' });

  // An entry page that is not part of the import is left as it was written.
  const outside = harness();
  const other = fixture();
  other.things.find(thing => thing.id === 'folder')!.crystal = { name: 'App', builderApp: true, metadata: { entryPointThingId: 'elsewhere' } };
  assert.equal((await importTransfer({ id: 'recipient' }, { manifest: other }, undefined, outside.deps)).ok, true);
  assert.deepEqual(outside.writes.find(row => row.input.thingtime.includes('folder'))?.input.crystal.metadata, { entryPointThingId: 'elsewhere' });
});

test('imports past the old 1,000-Thing cap on every tier; a finite tier setting refuses before any write', async () => {
  const many = (): ThingTransfer => {
    const manifest = fixture();
    manifest.things.push(...Array.from({ length: 1200 }, (_, index) => ({ id: `note-${index}`, thingtime: ['data'], folderId: 'folder', crystal: { name: `Note ${index}` } })));
    return manifest;
  };
  const whole = harness();
  const result = await importTransfer({ id: 'recipient' }, { manifest: many() }, undefined, whole.deps);
  assert.equal(result.ok, true);
  assert.equal(whole.writes.length, 1203);
  const capped = harness();
  const refused = await importTransfer({ id: 'recipient' }, { manifest: many() }, undefined, capped.deps, { ...DEFAULT_FEATURE_LIMITS, transferThings: 1000 });
  assert.equal(refused.ok, false);
  if (!refused.ok) { assert.equal(refused.status, 413); assert.match(refused.error, /1,000 Things/); }
  assert.equal(capped.writes.length, 0);
});
