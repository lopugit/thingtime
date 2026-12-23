import assert from 'node:assert/strict';
import test from 'node:test';
import { exportTransferPlan } from './exportTransfer';
import { importTransfer } from './importTransfer';
import type { ThingDoc } from './things';
import { thingUniqueKey } from '../mongodb/uniqueKeys';
import type { SharedComposition } from '../actions/sharedComposition';

const doc = (id: string, kinds = ['note'], crystal: Record<string, unknown> = {}): ThingDoc => ({ shareId: id, ownerId: 'owner', thingtime: kinds, crystal, acl: ['tt:user'], extended: ['kept', { value: 3 }], tags: [] } as unknown as ThingDoc);
const project = async (docs: ThingDoc[]) => docs.map((item) => ({ id: item.shareId, thingtime: item.thingtime, crystal: item.crystal, extended: item.extended,
  tags: item.tags || [], author: { id: item.ownerId }, acl: item.acl, visibility: 'private', folderId: item.folderId || null, targetId: item.targetId || null, linkKey: 'NEVER-EXPORT', createdAt: '', updatedAt: '' })) as any;
const composition = (root: ThingDoc, children: ThingDoc[] = []): SharedComposition => ({ root, docs: new Map([root, ...children].map((item) => [item.shareId, item])), actions: new Map(), children: new Map(), data: new Map(), references: new Map(), requiredReferences: new Set(), contexts: new Map(), boundaries: new Map() });

test('file exclusions reach the authorized descriptor and omit only its excluded results', async () => {
  const result = await exportTransferPlan({ id: 'owner' }, { ids: ['note'], includeFiles: false }, undefined, {
    read: async () => doc('note'), project,
    bound: async () => [{ id: 'stored', targetId: 'note' }, { id: 'linked', targetId: 'note' }],
    describe: async (_viewer, id, options) => {
      assert.deepEqual(options, { includeFiles: false, includeLinks: true });
      return id === 'stored' ? { ok: true, excluded: true } : { ok: true, linked: true, attachment: {
        id: 'linked', name: 'Link', contentType: 'image/png', size: 0, mediaKind: 'image', url: 'https://example.com/image.png'
      } };
    }
  });
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.plan.files.length, 0);
  assert.deepEqual(result.plan.links?.map(link => link.id), ['linked']);
});

test('recording roots use distinct portable byte IDs and cannot omit their bytes', async () => {
  const deps = { read: async () => doc('audio', ['attachment']),
    readRecording: async () => ({ id: 'audio', thingtime: ['attachment'], crystal: { recordingFileId: 'pending' } }),
    bound: async () => [], describe: async () => ({ ok: true as const, linked: false as const,
      attachment: { id: 'audio', name: 'a.wav', contentType: 'audio/wav', size: 4, mediaKind: 'audio' as const, title: 'Saved voice' } }) };
  const result = await exportTransferPlan({ id: 'owner' }, { ids: ['audio'] }, undefined, deps);
  assert.ok(result.ok); if (!result.ok) return;
  assert.notEqual(result.plan.files[0].id, 'audio');
  assert.equal(result.plan.files[0].sourceId, 'audio');
  assert.equal(result.plan.files[0].targetId, 'audio');
  assert.equal(result.plan.things[0].crystal.recordingFileId, result.plan.files[0].id);
  const collision = await exportTransferPlan({ id: 'owner' }, { ids: ['audio', 'recording-file:0'] }, undefined, {
    ...deps, project, read: async id => doc(String(id), id === 'audio' ? ['attachment'] : ['note'])
  });
  assert.ok(collision.ok); if (collision.ok) assert.equal(collision.plan.files[0].id, 'recording-file:1');
  const missingBytes = await exportTransferPlan({ id: 'owner' }, { ids: ['audio'], includeFiles: false }, undefined, deps);
  assert.equal(missingBytes.ok, false);
});

test('recording export retains included folders but drops outside folder references', async () => {
  const folder = doc('folder', ['folder']);
  const recording = { ...doc('audio', ['attachment']), folderId: 'folder' };
  const deps = {
    read: async (id: unknown) => id === 'folder' ? folder : recording,
    project,
    readRecording: async () => ({ id: 'audio', thingtime: ['attachment'], folderId: 'folder', crystal: { recordingFileId: 'pending' } }),
    list: async () => ({ ok: true as const, things: await project([recording]), nextCursor: null }),
    bound: async () => [],
    describe: async () => ({ ok: true as const, linked: false as const, attachment: {
      id: 'audio', name: 'a.wav', contentType: 'audio/wav', size: 4, mediaKind: 'audio' as const
    } })
  };
  const nested = await exportTransferPlan({ id: 'owner' }, { ids: ['folder'] }, undefined, deps);
  assert.ok(nested.ok); if (!nested.ok) return;
  assert.equal(nested.plan.things.find(item => item.id === 'audio')?.folderId, 'folder');
  const standalone = await exportTransferPlan({ id: 'owner' }, { ids: ['audio'] }, undefined, deps);
  assert.ok(standalone.ok); if (!standalone.ok) return;
  assert.equal(standalone.plan.things[0].folderId, undefined);
});

test('export follows every folder page, preserves JSON extended values and excludes authority', async () => {
  const folder = doc('folder', ['folder']);
  const children = Array.from({ length: 102 }, (_, index) => ({ ...doc(`child-${index}`), folderId: 'folder' }));
  const docs = new Map([folder, ...children].map((item) => [item.shareId, item]));
  const result = await exportTransferPlan({ id: 'owner' }, { ids: ['folder'] }, undefined, {
    read: async (id) => docs.get(String(id)) || null, project,
    list: async (_viewer, query) => ({ ok: true, things: await project(query.cursor ? children.slice(100) : children.slice(0, 100)), nextCursor: query.cursor ? null : 'next' }),
    bound: async () => []
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.plan.things.length, 103);
  assert.deepEqual(result.plan.things[0].extended, ['kept', { value: 3 }]);
  for (const thing of result.plan.things) assert.deepEqual(Object.keys(thing).filter((key) => ['acl', 'author', 'linkKey', 'ownerId', 'secure'].includes(key)), []);
});

test('composition aliases are canonicalized and gallery targets win over embedded reuse', async () => {
  const root = doc('page', ['webpage'], { blocks: [{ type: 'component', component: 'my-card', id: 'one' }] });
  const child = doc('card-id', ['component'], { render: { tag: 'img', props: { src: '/api/v1/attachments/content?id=photo' } } });
  const graph = composition(root, [child]);
  graph.references.set('page:component:my-card', child); graph.requiredReferences.add('page:component:my-card');
  let descriptions = 0;
  const result = await exportTransferPlan({ id: 'viewer' }, { ids: ['page'] }, undefined, {
    read: async () => root, resolve: async () => graph, project,
    bound: async () => [{ id: 'photo', targetId: 'card-id' }],
    describe: async (viewer, id) => { descriptions++; assert.equal(viewer?.sharedRoot, 'page'); assert.equal(id, 'photo'); return { ok: true, linked: false, attachment: { id: 'photo', name: 'pic.png', contentType: 'image/png', size: 42, mediaKind: 'image', title: 'Title', description: 'One\nTwo', filenamePreview: 'Friendly name', detectedContentType: 'image/png', nsfw: true } }; }
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal((result.plan.things[0].crystal.blocks as any)[0].component, 'card-id');
  assert.equal(result.plan.files[0].targetId, 'card-id');
  assert.equal(result.plan.files[0].title, 'Title');
  assert.equal(result.plan.files[0].description, 'One\nTwo');
  assert.equal(result.plan.files[0].filenamePreview, 'Friendly name');
  assert.equal('nsfw' in result.plan.files[0], false);
  assert.equal('detectedContentType' in result.plan.files[0], false);
  assert.equal(descriptions, 1);
});

test('unreadable roots and required dependencies fail without a partial export', async () => {
  const missing = await exportTransferPlan(null, { ids: ['private'] }, undefined, { read: async () => null, readTheme: async () => null });
  assert.equal(missing.ok, false);
  const root = doc('page', ['webpage']); const graph = composition(root); graph.requiredReferences.add('page:component:private');
  const result = await exportTransferPlan(null, { ids: ['page'] }, undefined, { read: async () => root, project, resolve: async () => graph });
  assert.equal(result.ok, false);
  assert.match((result as any).error, /unavailable/);
});

test('only the exporter’s own app data folder leaves unreadable app definitions out, and says so', async () => {
  const folder = { ...doc('data', ['folder']), uniqueKeys: [thingUniqueKey('viewerAppData', 'hash')] } as ThingDoc;
  const nested = { ...doc('nested', ['folder']), folderId: 'data' } as ThingDoc;
  const record = { ...doc('entry', ['data'], { title: 'Mine', schema: 'Place', schemaId: 'private' }), folderId: 'nested' } as ThingDoc;
  const readable = doc('open-schema', ['schema']);
  const plan = (docs: ThingDoc[], viewer = 'owner') => {
    const all = new Map(docs.map((item) => [item.shareId, item]));
    const root = all.get('entry')!;
    const graph = composition(root, [readable]);
    graph.references.set('entry:schema:open', readable);
    graph.requiredReferences.add('entry:schema:open').add('entry:schema:private');
    return exportTransferPlan({ id: viewer }, { ids: ['entry'], includeFiles: false, includeLinks: false }, undefined, { read: async (id) => all.get(String(id)) || null, project, resolve: async () => graph });
  };
  const own = await plan([folder, nested, record]);
  assert.ok(own.ok); if (!own.ok) return;
  assert.equal(own.definitionsSkipped, true);
  assert.deepEqual(own.plan.things.map((item) => item.id).sort(), ['entry', 'open-schema'], 'a readable definition still comes along');
  assert.deepEqual(own.plan.things.find((item) => item.id === 'entry')!.crystal, { title: 'Mine', schema: 'Place' }, 'only the link that an import would refuse is left out');
  const labelled = { ...doc('data', ['folder'], { metadata: { appData: true } }) } as ThingDoc;
  for (const refused of [
    await plan([labelled, nested, record]),
    await plan([folder, nested, record], 'someone-else'),
    await plan([{ ...folder, ownerId: 'someone-else' } as ThingDoc, nested, record]),
    await plan([{ ...folder, folderId: 'nested', uniqueKeys: [] } as unknown as ThingDoc, nested, record])
  ]) { assert.equal(refused.ok, false); assert.match((refused as any).error, /unavailable/); }
});

test('mixed gallery ordering and independent link/file inclusion survive export planning', async () => {
  const root = doc('note');
  const deps = { read: async () => root, project, bound: async () => ['a', 'file', 'b'].map(id => ({ id, targetId: 'note' })),
    describe: async (_viewer: any, id: any) => ({ ok: true as const, linked: id !== 'file', attachment: { id, name: 'a.pdf', contentType: 'application/pdf', size: id === 'file' ? 4 : 0, mediaKind: 'file' as const, ...(id !== 'file' ? { url: `https://example.com/${id}.pdf`, title: id } : {}) } }) };
  const all = await exportTransferPlan(null, { ids: ['note'] }, undefined, deps);
  assert.ok(all.ok); if (!all.ok) return;
  assert.deepEqual(all.plan.attachmentOrder, ['a', 'file', 'b']);
  const json = await exportTransferPlan(null, { ids: ['note'], includeFiles: false }, undefined, deps);
  assert.ok(json.ok); if (!json.ok) return;
  assert.deepEqual(json.plan.files, []); assert.deepEqual(json.plan.attachmentOrder, ['a', 'b']);
  const onlyFiles = await exportTransferPlan(null, { ids: ['note'], includeLinks: false }, undefined, deps);
  assert.ok(onlyFiles.ok); if (!onlyFiles.ok) return;
  assert.equal(onlyFiles.plan.links, undefined); assert.deepEqual(onlyFiles.plan.attachmentOrder, ['file']);
});

test('live file denial fails, while authorized linked galleries retain URL metadata and order', async () => {
  const root = doc('note');
  const base = { read: async () => root, project, bound: async () => [{ id: 'file', targetId: 'note' }] };
  const denied = await exportTransferPlan(null, { ids: ['note'] }, undefined, { ...base, describe: async () => ({ ok: false, status: 404, error: 'Attachment not found' }) });
  assert.equal(denied.ok, false);
  const linked = await exportTransferPlan(null, { ids: ['note'] }, undefined, { ...base, describe: async () => ({ ok: true, linked: true, attachment: { id: 'file', name: 'link', contentType: 'text/plain', size: 0, mediaKind: 'file', url: 'https://example.com' } }) });
  assert.equal(linked.ok, true);
  if (!linked.ok) return;
  assert.deepEqual(linked.plan.attachmentOrder, ['file']);
  assert.deepEqual(linked.plan.links, [{ id: 'file', targetId: 'note', url: 'https://example.com', mediaKind: 'file' }]);
  assert.deepEqual(linked.plan.files, []);
});

test('import and export hide unexpected failures from the client and keep authored refusals', async () => {
  const secret = 'connect ECONNREFUSED db-internal.example:27017';
  const broken = async () => { throw Object.assign(new Error(secret), { name: 'MongoServerSelectionError' }); };
  assert.deepEqual(await exportTransferPlan({ id: 'owner' }, { ids: ['note'] }, undefined, { read: broken }),
    { ok: false, status: 422, error: 'Export failed' });
  const manifest = { format: 'thingtime.transfer', version: 1, roots: ['note'], files: [],
    things: [{ id: 'note', thingtime: ['note'], crystal: { name: 'Note' } }] };
  assert.deepEqual(await importTransfer({ id: 'owner' }, { manifest }, undefined, { create: broken }),
    { ok: false, status: 400, error: 'Import failed' });

  // A plain Error is not proof of an authored message, so the class decides.
  const emoji = { read: async () => doc('smile', ['custom-emoji']),
    readEmoji: async () => ({ thing: { id: 'smile', thingtime: ['custom-emoji'], crystal: { name: 'smile', emojiFileId: 'pending' } } }) };
  assert.match((await exportTransferPlan({ id: 'owner' }, { ids: ['smile'], includeFiles: false }, undefined, emoji) as any).error, /download a ZIP with files included/);
  assert.match((await importTransfer({ id: 'owner' }, { manifest: { ...manifest, surprise: true } }) as any).error, /Unsupported transfer field: surprise/);
  // An attachment refusal keeps its retry hint.
  assert.deepEqual(await exportTransferPlan({ id: 'owner' }, { ids: ['note'] }, undefined, {
    read: async () => { throw { ok: false, status: 409, error: 'Still storing', code: 'upload_initializing', retryable: true, stack: secret }; }
  }), { ok: false, status: 409, error: 'Still storing', code: 'upload_initializing', retryable: true });
});
