import assert from 'node:assert/strict';
import test from 'node:test';
import { forkComposition } from './forkComposition';
import type { SharedComposition } from './sharedComposition';
import { resolveTemplate } from '../../../components/ComponentsLibrary/componentTemplate';
import { compositionAttachmentIds } from './compositionMediaCore';

const url = (id: string) => `/api/v1/attachments/content?id=${id}`;
const fixture = () => {
	const component: any = { shareId: 'component', ownerId: 'author', thingtime: ['component'], acl: ['tt:user'], crystal: {
		savedArgs: { image: url('att_source') }, render: { tag: 'img', props: { src: '{image}' } }
	} };
	const root: any = { shareId: 'page', ownerId: 'author', thingtime: ['webpage'], acl: ['tt:hidden'], crystal: {
		blocks: [{ type: 'component', component: 'component' }, { type: 'media', src: url('att_other') }]
	} };
	const composition: SharedComposition = { root, docs: new Map([['page', root], ['component', component]]),
		actions: new Map(), children: new Map(), data: new Map(), references: new Map([['page:component:component', component]]),
		requiredReferences: new Set(['page:component:component']), contexts: new Map(), boundaries: new Map() };
	const created: any[] = [], bound: any[] = [], removed: string[] = [], copied: any[] = [], removedFiles: any[] = [];
	let serial = 0;
	const deps: Parameters<typeof forkComposition>[2] = {
		uuid: () => `new-${++serial}`, waits: async () => false, revalidate: async () => composition,
		listBoundFiles: async () => [],
		inspect: async (_owner, ids) => ({ ok: true, hasAny: !!ids.length, hasVisual: !!ids.length }),
		inspectComment: async (_owner, ids) => ({ ok: true, hasAny: !!ids.length, hasVisual: !!ids.length, attachments: [] }),
		bindComment: (ids) => async (doc, session) => { bound.push({ ids, doc, session, comment: true }); },
		copyFile: async (viewer, id, signal) => { copied.push({ viewer, id, signal }); return { ok: true, id: `copy-${id}`, attachment: {} }; },
		removeFile: async (owner, input) => { removedFiles.push({ owner, input }); return { ok: true, deferred: false }; },
		bind: (ids) => async (doc, session) => { bound.push({ ids, doc, session }); },
		create: async (owner, input, viewer, app, hooks) => {
			const doc: any = { ...input, ownerId: owner };
			await hooks?.afterInsert?.(doc, 'transaction'); created.push(doc);
			return { ok: true, doc } as any;
		},
		remove: async (_viewer, id) => { removed.push(id as string); return { ok: true } as any; }
	};
	return { composition, deps, created, bound, removed, copied, removedFiles };
};
const viewer = { id: 'copier', linkKeys: new Set(['shared-key']) };

test('a copy records only the parts it holds, except for the owner', async () => {
	for (const [id, rest] of [['copier', []], ['author', ['elsewhere']]] as const) {
		const f = fixture(), recorded: any[] = [], { create } = f.deps;
		(f.composition.root as any).sharedPartIds = ['component', 'elsewhere'];
		const result = await forkComposition({ ...viewer, id }, f.composition, { ...f.deps, create: (owner, input, by, app, hooks) => { recorded.push(hooks?.sharedPartIds); return create(owner, input, by, app, hooks); } });
		assert.equal(result.ok, true);
		assert.deepEqual(recorded[0], [f.created[1].shareId, ...rest]);
	}
});

test('fork creates independently owned media once, binds it transactionally and retargets every instance', async () => {
	const f = fixture(); const before = JSON.stringify([...f.composition.docs]);
	const result = await forkComposition(viewer, f.composition, f.deps);
	assert.equal(result.ok, true); if (!result.ok) return;
	assert.equal(result.filesCopied, 2);
	assert.equal(f.copied.length, 2);
	assert.equal(f.copied[0].viewer.id, viewer.id);
	assert.equal(f.copied[0].viewer.sharedRoot, 'page');
	assert.deepEqual([...f.copied[0].viewer.linkThingIds], ['page'], 'a page that is shared by link is copied with its files');
	assert.equal(f.copied[0].viewer.linkKeys, viewer.linkKeys);
	assert.ok(f.copied.every((call) => call.signal instanceof AbortSignal));
	assert.deepEqual(f.bound[0].ids, ['copy-att_source', 'copy-att_other']);
	assert.equal(f.bound[0].session, 'transaction');
	assert.equal(f.bound[0].doc.ownerId, viewer.id);
	assert.ok(f.created.every((doc) => doc.acl.join() === 'tt:user'));
	assert.equal(f.created[0].crystal.blocks[0].component, f.created[1].shareId);
	assert.equal(f.created[1].crystal.savedArgs.image, url('copy-att_source'));
	assert.equal(JSON.stringify([...f.composition.docs]), before);
});

test('a composition fork drops the automatic Action opt-in and leaves its source unchanged', async () => {
	const f = fixture();
	const activationAction = { action: 'existing-private-action', cadence: 'open' };
	assert.ok(f.composition.root.crystal);
	f.composition.root.crystal.activationAction = activationAction;
	const result = await forkComposition(viewer, f.composition, f.deps);
	assert.equal(result.ok, true);
	assert.equal(f.created.find(doc => doc.thingtime.includes('webpage')).crystal.activationAction, undefined);
	assert.deepEqual(f.composition.root.crystal.activationAction, activationAction);
});

test('fork refuses unavailable files and cleans only its new partial uploads', async () => {
	const f = fixture(); const copy = f.deps.copyFile;
	f.deps.copyFile = async (...args) => args[1] === 'att_other' ? { ok: false, status: 404, error: 'Attachment not found' } : copy(...args);
	assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, false);
	assert.equal(f.created.length, 0);
	assert.deepEqual(f.removedFiles, [{ owner: 'copier', input: { id: 'copy-att_source', targetId: 'new-1' } }]);
});

test('fork copies a file in a dialog trigger when the copier can read it, and otherwise leaves it', async () => {
	for (const readable of [true, false]) {
		const f = fixture(), copy = f.deps.copyFile;
		f.composition.docs.get('component')!.crystal!.render = { tag: 'tt-dialog', props: { triggerContent: { tag: 'img', props: { src: url('att_trigger') } } }, children: [{ tag: 'img', props: { src: '{image}' } }] };
		f.deps.copyFile = async (...args) => args[1] === 'att_trigger' && !readable ? { ok: false, status: 404, error: 'Attachment not found' } : copy(...args);
		const result = await forkComposition(viewer, f.composition, f.deps);
		assert.ok(result.ok, JSON.stringify(result));
		assert.equal(result.filesCopied, readable ? 3 : 2);
		const { crystal } = f.created.find((doc) => doc.thingtime.includes('component'));
		assert.equal(crystal.render.props.triggerContent.props.src, url(readable ? 'copy-att_trigger' : 'att_trigger'));
		assert.equal(crystal.savedArgs.image, url('copy-att_source'));
	}
});

test('fork copies relational galleries and preserves their binding when also embedded in a page', async () => {
	const f = fixture();
	const data: any = { shareId: 'data', ownerId: 'author', thingtime: ['data'], crystal: { title: 'Gallery' } };
	f.composition.docs.set('data', data);
	f.deps.listBoundFiles = async (docs) => {
		assert.ok(docs.some((doc) => doc.shareId === 'data'));
		return [{ id: 'att_source', targetId: 'component' }, { id: 'att_gallery', targetId: 'data' }];
	};
	const result = await forkComposition(viewer, f.composition, f.deps);
	assert.equal(result.ok, true); if (!result.ok) return;
	assert.equal(result.filesCopied, 3);
	assert.equal(f.copied.filter((call) => call.id === 'att_source').length, 1);
	assert.deepEqual(f.bound.map(({ ids, doc }) => [doc.shareId, ids]), [
		['new-1', ['copy-att_other']], ['new-2', ['copy-att_source']], ['new-3', ['copy-att_gallery']]
	]);
});

test('bound-file discovery errors and excessive galleries fail before upload writes', async () => {
	for (const oversized of [false, true]) {
		const f = fixture();
		f.deps.listBoundFiles = async () => {
			if (!oversized) throw new Error('Gallery unavailable');
			return Array.from({ length: 26 }, (_, index) => ({ id: `gallery-${index}`, targetId: 'page' }));
		};
		assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, false);
		assert.equal(f.copied.length, 0);
		assert.equal(f.created.length, 0);
	}
});

test('fork cleans copied Things and files after a write failure, including deferred cleanup', async () => {
	const f = fixture(); const create = f.deps.create;
	f.deps.create = async (...args) => f.created.length ? { ok: false, status: 422, error: 'Write failed' } : create(...args);
	f.deps.removeFile = async (owner, input) => { f.removedFiles.push({ owner, input }); return { ok: true, deferred: true }; };
	const result = await forkComposition(viewer, f.composition, f.deps);
	assert.equal(result.ok, false); if (result.ok) return;
	assert.match(result.error, /cleanup is pending/);
	assert.deepEqual(f.removed, ['new-1']);
	assert.equal(f.removedFiles.length, 2);
	assert.ok(f.removedFiles.every((call) => call.input.id.startsWith('copy-')));
});

test('fork retargets stored attachment-ID templates without changing template behavior', async () => {
	const f = fixture(); const doc = f.composition.docs.get('component')!;
	doc.crystal = { savedArgs: { image: 'att_source' }, render: { tag: 'img', props: { src: '/api/v1/attachments/content?id={image}' } } };
	f.composition.contexts.set('component', [{ image: 'att_source' }]);
	f.composition.root.crystal.blocks[0].args = { image: 'att_source' };
	const result = await forkComposition(viewer, f.composition, f.deps);
	assert.equal(result.ok, true);
	assert.equal(f.created[0].crystal.blocks[0].args.image, 'copy-att_source');
	assert.equal(f.created[1].crystal.savedArgs.image, 'copy-att_source');
	assert.equal(f.created[1].crystal.render.props.src, '/api/v1/attachments/content?id={image}');
	assert.equal(doc.crystal.savedArgs.image, 'att_source');
});

test('fork binds split media fragments after interpolation without changing stored inputs', async () => {
	const f = fixture(); const doc = f.composition.docs.get('component')!;
	doc.crystal = { savedArgs: { prefix: 'att_', image: 'source' }, render: { tag: 'img', props: { src: '/api/v1/attachments/content?id={prefix}{image}' } } };
	assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, true);
	const copied = f.created.find((value) => value.thingtime.includes('component')).crystal;
	assert.deepEqual(copied.savedArgs, doc.crystal.savedArgs);
	assert.equal((resolveTemplate(copied.render, copied.savedArgs) as any).props.src, url('copy-att_source'));
	assert.deepEqual([...compositionAttachmentIds(['component'], copied)], ['copy-att_source']);
	assert.equal(doc.crystal.render.ttMediaRefs, undefined);
});

test('fork fails before writes for excessive per-Thing files', async () => {
	const f = fixture();
	f.composition.root.crystal = { blocks: Array.from({ length: 26 }, (_, index) => ({ type: 'media', src: url(`att_${index}`) })) };
	assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, false);
	assert.equal(f.copied.length, 0);
});

test('fork checks root revocation before writes and after creation, with cleanup on late revocation', async () => {
	for (const failAt of [1, 3]) {
		const f = fixture(); let checks = 0;
		f.deps.revalidate = async () => ++checks === failAt ? { ok: false, status: 404, error: 'Not found' } : f.composition;
		assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, false);
		assert.equal(f.copied.length, failAt === 1 ? 0 : 2);
		assert.equal(f.removed.length, failAt === 1 ? 0 : 2);
	}
});

test('anonymous copying and missing executable dependencies never start file copies', async () => {
	const f = fixture();
	assert.equal((await forkComposition(null, f.composition, f.deps)).ok, false);
	f.composition.requiredReferences.add('page:component:missing');
	assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, false);
	assert.equal(f.copied.length, 0);
});

test('image-only posts and deep rich replies validate with copied media and bind to fresh parents', async () => {
 const f = fixture();
 const { validateThingtimeCrystal } = await import('../../../schemas/registry');
 const root: any = { shareId: 'post', ownerId: 'author', thingtime: ['post'], crystal: { type: 'image', images: [], text: '', subspaceId: 'old-community' } };
 const comment: any = { shareId: 'comment', ownerId: 'second-author', targetId: 'post', thingtime: ['post', 'comment'], crystal: { type: 'image', images: [], text: '' } };
 const reply: any = { shareId: 'reply', ownerId: 'author', targetId: 'comment', thingtime: ['comment'], crystal: { text: 'Nested reply' } };
 f.composition = { ...f.composition, root, docs: new Map([['post', root], ['comment', comment], ['reply', reply]]), references: new Map(), requiredReferences: new Set() };
 f.deps.revalidate = async () => f.composition;
 f.deps.listBoundFiles = async () => [{ id: 'post-image', targetId: 'post' }, { id: 'comment-image', targetId: 'comment' }];
 const create = f.deps.create;
 f.deps.create = async (...args) => {
  assert.equal(validateThingtimeCrystal(args[1].thingtime, args[1].crystal, { postAttachments: args[4]?.postAttachments }).ok, true);
  return create(...args);
 };
 const copyFile = f.deps.copyFile;
 f.deps.copyFile = async (...args) => { assert.equal(args[3], args[1] === 'comment-image' ? 'comment' : 'post'); return copyFile(...args); };
 assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, true);
 assert.equal(f.created[1].targetId, f.created[0].shareId);
 assert.equal(f.created[2].targetId, f.created[1].shareId);
 assert.equal(f.created[0].crystal.subspaceId, undefined);
 assert.equal(f.bound[1].comment, true);
 assert.ok(f.created.every(doc => doc.ownerId === viewer.id));
});

test('attachment inspection refusal cleans copied files without creating an invalid post', async () => {
 const f = fixture();
 f.deps.inspect = async () => ({ ok: false, status: 409, error: 'Attachment unavailable' });
 assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, false);
 assert.equal(f.created.length, 0);
 assert.equal(f.removedFiles.length, 2);
});

test('a changed source or new nested reply invalidates the snapshot before writes', async () => {
 for (const added of [true, false]) {
  const f = fixture();
  const fresh = structuredClone(f.composition);
  if (added) fresh.docs.set('new-comment', { shareId: 'new-comment' } as any);
  else fresh.docs.get('page')!.crystal.name = 'Edited';
  f.deps.revalidate = async () => fresh;
  assert.equal((await forkComposition(viewer, f.composition, f.deps)).ok, false);
  assert.equal(f.copied.length, 0);
 }
});

test('a copied Action points at the Things copied with it by exact id, never by key or name', async () => {
	const f = fixture();
	const schemaId = 'a1b2c3d4-0000-4000-8000-000000000001', strangerId = 'c1b2c3d4-0000-4000-8000-000000000003';
	const doc = (shareId: string, thingtime: string, crystal: any): any => ({ shareId, ownerId: 'author', thingtime: [thingtime], acl: ['tt:user'], crystal });
	const program = (list: string) => [
		{ op: 'actions.invoke', action: 'save', inputs: { mode: 'save', list } },
		{ op: 'compute', value: { [list]: strangerId } },
		{ op: 'return', value: { ttExpr: ['concat', 'save ', 'list-schema ', list] } }
	];
	const action = doc('action', 'action', { name: 'Open', capabilities: [{ capability: 'actions.invoke', actions: ['save'] }], steps: program(schemaId) });
	const save = doc('save-action', 'action', { name: 'Save', actionKey: 'save', steps: [{ op: 'return', value: 1 }] });
	const row = doc('row', 'data', { schemaId, note: `See /things/${schemaId}`, link: schemaId });
	for (const added of [action, save, row, doc(schemaId, 'schema', { name: 'list-schema', fields: [] })]) f.composition.docs.set(added.shareId, added);
	f.composition.references.set('action:action:save', save);
	let serial = 0;
	f.deps!.uuid = () => `${serial++ % 10}0000000-0000-4000-8000-${String(serial).padStart(12, '0')}`;
	const result = await forkComposition(viewer, f.composition, f.deps);
	assert.equal(result.ok, true, JSON.stringify(result));
	const copy = (kind: string, name?: string) => f.created.find((input) => input.thingtime[0] === kind && (!name || input.crystal.name === name));
	const copiedSchema = copy('schema').shareId, copiedAction = copy('action', 'Open').crystal;
	assert.ok(f.created.every((input) => /^[a-f]/.test(input.shareId)), 'A copied id can be an object key in a step');
	assert.deepEqual(copiedAction.steps, [{ ...program(copiedSchema)[0], action: copy('action', 'Save').shareId }, ...program(copiedSchema).slice(1)]);
	assert.deepEqual(copiedAction.capabilities, [{ capability: 'actions.invoke', actions: [copy('action', 'Save').shareId] }]);
	assert.deepEqual(copy('data').crystal, { ...row.crystal, schemaId: copiedSchema }, 'What a row holds is not program text');
});
