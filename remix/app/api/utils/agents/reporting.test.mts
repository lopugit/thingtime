import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { validateThingtimeCrystal } from '~/schemas/registry';
import { StorageMutationError } from '../storage/storageCore';
let docs: any[] = [], characters: any[] = [], calls = 0, revoked = false, missingScope = false, reportOnly = false, disabled = false, member = true, customPlane = false, publicSpace = false, wrongAccount = false, badSchema = false, crashAfterWrite = false;
let grantFailureAt: string | null = null;
let files: any[] = [], uploadsApproved = true;
let grantCalls = 0;
let runViewer: any = null;
let snapshotConflicts = 0, projectionConflicts = 0, stableReadDenied = false;
let postModeration: string | undefined, projectionOverride: Record<string, unknown> | null, createPostCalls: number, updatePostCalls: number;
const owner = { _id: 'owner', id: 'owner', username: 'owner' };
const pat = { jti: 'token', scopes: ['agents.report'], visibility: 'private', onlyCreatedThings: false };
const equal = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const get = (value: any, path: string) => path.split('.').reduce((v, key) => v?.[key], value);
const match = (doc: any, filter: any): boolean => Object.entries(filter).every(([key, value]: [string, any]) => {
  const actual = get(doc, key);
  if (value && Object.hasOwn(value, '$exists')) return (actual !== undefined) === value.$exists;
  if (key === 'thingtime') return doc.thingtime.includes(value);
  if (key === 'uniqueKeys') return doc.uniqueKeys?.some((entry: any) => equal(entry, value));
  return equal(actual, value);
});
const set = (doc: any, path: string, value: any) => { const parts = path.split('.'); const key = parts.pop()!; const target = parts.reduce((v, k) => v[k] ??= {}, doc); target[key] = value; };
let lockGate: { requestId: string; reached: () => void; released: Promise<void> } | null = null;
const collection = {
  findOne: async (filter: any) => { const doc = docs.find(doc => match(doc, filter)); return doc ? structuredClone(doc) : null; },
  insertOne: async (doc: any) => { if (doc.uniqueKeys?.some((key: any) => docs.some(other => other.uniqueKeys?.some((entry: any) => equal(key, entry))))) throw Object.assign(new Error(), { code: 11000 }); docs.push(doc); },
  updateOne: async (filter: any, mutation: any) => { if (lockGate && mutation.$set?.['crystal.activeOperation'] === lockGate.requestId) { lockGate.reached(); await lockGate.released; } const doc = docs.find(doc => match(doc, filter)); if (!doc) return { matchedCount: 0, modifiedCount: 0 }; for (const [key, value] of Object.entries(mutation.$set || {})) set(doc, key, value); for (const key of Object.keys(mutation.$unset || {})) { const parts = key.split('.'); const leaf = parts.pop()!; delete parts.reduce((v, k) => v[k], doc)[leaf]; } return { matchedCount: 1, modifiedCount: 1 }; }
};
mock.module('../auth/patTokens', { namedExports: {
  resolveThingsActor: async (_request: any, scope: string | string[]) => reportOnly && [scope].flat().includes('agents.publish') ? { ok: false, status: 403, error: 'This token is missing the agents.publish permission' } : missingScope ? { ok: false, status: 403, error: 'This token was not granted the agents.report scope' } : { ok: true, actor: { user: wrongAccount ? { id: 'foreign', username: 'foreign' } : owner, pat } },
  revalidateThingsActor: async () => ({ ok: true, actor: { user: revoked ? null : owner, pat } })
} });
mock.module('../auth/users', { namedExports: { userPublicUploadsEnabled: (user: any) => user === owner && uploadsApproved, findUserById: async (id: string) => id === 'owner' ? owner : characters.find(c => c._id === id) } });
mock.module('../auth/characters', { namedExports: {
  canManageCharacters: (user: any) => user?._id === 'owner',
  createCharacter: async (_owner: any, input: any) => { let c = characters.find(c => c.requestId === input.requestId); if (!c) { c = { _id: input.requestId, username: `character-${input.requestId}`, requestId: input.requestId, meta: { character: { ownerId: 'owner', loginMode: 'switch', disabled: false } } }; characters.push(c); } return { ok: true, character: { user: { id: c._id } } }; }
} });
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => customPlane } });
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => collection } });
mock.module('../messenger/shared', { namedExports: { newThingDoc: (kind: string, fields: any) => ({ ...fields, shareId: fields.shareId || `receipt-${docs.length}`, thingtime: [kind], acl: ['tt:user'], createdAt: new Date() }) } });
mock.module('../subspaces/gate', { namedExports: {
  findSubspaceById: async (id: string) => id === 'agents' ? { shareId: id, crystal: { access: publicSpace ? 'public' : 'private' } } : null,
  findSubspaceBySlug: async () => null, accessOf: (doc: any) => doc.crystal.access,
  canModerate: (membership: any) => membership?.role === 'owner', isActiveMember: (membership: any) => !!membership && !membership.left,
  membershipOf: async (_subspace: string, userId: string) => userId === 'owner' ? { role: 'owner' } : member ? { role: 'member' } : { role: 'member', left: true }
} });
mock.module('../subspaces/subspaces', { namedExports: { listSubspaces: async () => ({ ok: true, subspaces: [{ id: 'agents', name: 'Thingtime Agents' }], nextCursor: null }), mutateMember: async () => ({ ok: true }) } });
mock.module('../things/things', { namedExports: {
  readAllThingAclEntries: async (doc: any) => {
    if (snapshotConflicts-- > 0) throw new StorageMutationError(409, 'storage_conflict', 'Synthetic concurrent ACL update');
    return [...doc.acl, ...(doc.relationalEntries || [])];
  },
  grantThingAclEntries: async (viewer: any, id: string, entries: readonly string[], options: any = {}) => {
    grantCalls++;
    const doc = docs.find(doc => doc.shareId === id);
    if (Object.hasOwn(options, 'expectedAclGeneration') && options.expectedAclGeneration !== (doc?.aclGeneration ?? null)) return { ok: false, status: 409, error: 'ACL revision changed' };
    if (grantFailureAt === id) return { ok: false, status: 503, error: 'Synthetic grant interruption' };
    if (!doc || viewer.id !== doc.ownerId) return { ok: false, status: 403, error: 'Owner required' };
    doc.acl = [...new Set([...doc.acl, ...entries])];
    return { ok: true, doc };
  },
  createThing: async (ownerId: string, input: any, _viewer: any, _app: any, hooks: any) => {
    createPostCalls++;
    const validated = validateThingtimeCrystal(input.thingtime, input.crystal, { postAttachments: hooks?.postAttachments });
    if (!validated.ok) return validated;
    if (docs.some(doc => doc.shareId === input.shareId)) return { ok: false, status: 409, error: 'Already exists' };
    const doc = { shareId: input.shareId, tags: input.tags, ownerId, thingtime: input.thingtime, acl: input.acl, crystal: validated.crystal, subspacePrivate: true, moderation: { status: postModeration }, createdAt: new Date() };
    await hooks?.afterInsert?.(doc, {});
    docs.push(doc); return { ok: true, doc };
  },
  viewerOf: (user: any, token: any) => ({ id: user.id, username: user.username, pat: token }),
  getThing: async (viewer: any, id: string) => {
    const doc = docs.find(doc => doc.shareId === id);
    if (projectionConflicts-- > 0 && doc) {
      doc.aclRevision = `concurrent-${projectionConflicts}`;
      return { ok: false, status: 404, error: 'Thing not found' };
    }
    if (stableReadDenied) return { ok: false, status: 404, error: 'Thing not found' };
    const isPost = doc?.thingtime.includes('post');
    const author = viewer?.id === doc?.ownerId;
    if (!doc || (viewer?.pat?.visibility === 'private' && doc.acl.includes('tt:all')) ||
        doc.moderation?.status === 'blocked' || (doc.moderation?.status === 'pending' && !author) ||
        !(author || (doc.subspacePrivate ? viewer?.id === 'owner' : (doc.acl.includes(`tt:user/${viewer?.username}`) || doc.acl.includes(`tt:user/${viewer?.username}/write`)))))
      return { ok: false, status: 404, error: 'Thing not found' };
    const thing = { id, targetId: doc.targetId ?? null, thingtime: doc.thingtime, crystal: doc.crystal, author: { id: doc.ownerId }, acl: doc.acl, visibility: isPost ? 'public' : 'private' };
    const post = isPost ? { id, attachments: files.filter(file => file.targetId === id).map(({ id, title }) => ({ id, title })), subspace: { id: doc.crystal.subspaceId, access: 'private', viewerRole: author ? 'member' : 'owner', ...projectionOverride } } : null;
    return { ok: true, thing, post };
  },
  updateThing: async (_viewer: any, id: string, patch: any, options: any = {}) => {
    if (options.expectedUpdatedAt instanceof Date) return { ok: false, status: 400, error: 'expectedUpdatedAt must be an ISO timestamp' };
    const doc = docs.find(doc => doc.shareId === id);
    if (patch.acl) doc.acl = patch.acl;
    if (patch.crystal && doc.thingtime.includes('post')) {
      updatePostCalls++;
      const validated = validateThingtimeCrystal(doc.thingtime, { ...doc.crystal, ...patch.crystal });
      if (!validated.ok) return validated;
      doc.crystal = validated.crystal;
      doc.moderation = { status: postModeration };
    } else if (patch.crystal) doc.crystal = { ...doc.crystal, ...patch.crystal };
    return { ok: true };
  }
} });
// One private file store. As in the real service, every lookup is fenced to the owner.
const mine = (ownerId: string, id: string) => files.find(file => file.ownerId === ownerId && file.id === id);
mock.module('../rateLimit/enforce', { namedExports: { enforceRateLimit: async () => ({ allowed: true }) } });
mock.module('../attachments/attachments', { namedExports: {
  startAttachmentUpload: async (ownerId: string, input: any) => {
    const id = `att_${ownerId}_${input.requestId}`;
    if (!mine(ownerId, id)) files.push({ id, ownerId, ...input, state: 'pending' });
    return { ok: true, upload: { id, partSizeBytes: 8388608, partCount: 1, expiresAt: 'later' } };
  },
  signAttachmentUploadParts: async (_ownerId: string, input: any) => ({ ok: true, parts: input.parts.map((part: any) => ({ partNumber: part.partNumber, url: `/signed/${input.uploadId}`, headers: { 'x-amz-checksum-sha256': part.checksumSha256 }, expiresAt: 'soon' })) }),
  completeAttachmentUpload: async (ownerId: string, input: any) => {
    const file = mine(ownerId, input.uploadId);
    if (!file) return { ok: false, status: 404, error: 'Attachment upload not found' };
    if (!file.sent) return { ok: false, status: 409, error: 'Upload parts are incomplete' };
    file.state = 'ready'; return { ok: true, attachment: { id: file.id } };
  },
  inspectReadyAttachmentsForPost: async (ownerId: string, ids: string[]) => ids.every(id => mine(ownerId, id)?.state === 'ready' && !mine(ownerId, id)!.targetId)
    ? { ok: true, hasAny: ids.length > 0, hasVisual: ids.length > 0 } : { ok: false, status: 409, error: 'One or more attachments are unavailable or already attached' },
  annotateAttachment: async (ownerId: string, input: any) => { Object.assign(mine(ownerId, input.id)!, { title: input.title }); return { ok: true }; },
  createReadyAttachmentPostInsertHook: (ids: string[]) => async (doc: any) => { for (const id of ids) mine(doc.ownerId, id)!.targetId = doc.shareId; }
} });
mock.module('../actions/execute', { namedExports: { runAction: async (viewer: any, request: any, _shared: any, context: any) => {
  runViewer = viewer;
  calls++; await context.assertAuthorized();
  if (disabled) characters[0].meta.character.disabled = true;
  if (request.action === 'action-updateWorkItem') {
    try { await context.operationPolicy.access(request.inputs.recordId, 'update'); await context.operationPolicy.update(request.inputs.recordId, { status: request.inputs.status }); }
    catch (error: any) { return { ok: true, status: 'error', error: error.message }; }
    docs.find(doc => doc.shareId === request.inputs.recordId).crystal.status = request.inputs.status;
    return { ok: true, status: 'ok' };
  }
  if (request.action === 'action-answerQuestion') {
    const { id, ...values } = request.inputs;
    await context.operationPolicy.access(id, 'update'); await context.operationPolicy.update(id, values);
    Object.assign(docs.find(doc => doc.shareId === id).crystal, values);
    return { ok: true, status: 'ok' };
  }
  const role = request.action.replace('action-', '');
  await context.operationPolicy.step('things.create');
  let stamped;
  try { stamped = await context.operationPolicy.create(badSchema ? 'foreign-schema' : role, request.inputs, '1'); }
  catch (error: any) { return { ok: true, status: 'error', error: error.message }; }
  docs.push({ shareId: stamped.shareId, ownerId: viewer.id, thingtime: ['data'], crystal: { ...request.inputs, ...stamped.crystal, schemaId: role }, acl: stamped.acl });
  if (crashAfterWrite) throw new Error('simulated interrupted execution');
  return { ok: true, status: 'ok' };
} } });
// What the owner's bell would hold: one entry per open question.
let asked: Map<string, any>, settledQuestions: string[], notificationsFail = false, notificationsHang = false;
mock.module('../notifications/questions', { namedExports: {
  emitQuestionNotification: async (id: string, read: () => Promise<any>) => { if (notificationsHang) return new Promise(() => {}); if (notificationsFail) throw new Error('Synthetic notification failure'); const question = await read(); if (question && !asked.has(id)) asked.set(id, question); },
  markQuestionNotificationRead: async (recipientId: string, id: string) => { assert.equal(recipientId, 'owner'); settledQuestions.push(id); }
} });
const { agentReporting } = await import('./reporting');
const workspace = { subspaceId: 'agents', pages: { overview: 'overview', taskDetail: 'detail' }, schemas: Object.fromEntries(['project', 'task', 'agent', 'todo', 'progress', 'question'].map(role => [role, role])), actions: { createTask: 'action-task', addProgress: 'action-progress', createProject: 'action-project', createAgent: 'action-agent', updateWorkItem: 'action-updateWorkItem' } };
const request = () => new Request('https://thingtime.test/api/v1/agents/reporting', { headers: { Authorization: 'Bearer token' } });
const body = (operation: string, extra: any = {}) => ({ operation, origin: 'https://thingtime.test', externalTaskId: 'chat-stable', ...extra });
const reset = () => {
  docs = Object.entries({ overview: 'webpage', detail: 'webpage', ...Object.fromEntries(Object.values(workspace.schemas).map(id => [id, 'schema'])), ...Object.fromEntries(Object.values(workspace.actions).map(id => [id, 'action'])) }).map(([shareId, kind]) => ({ shareId, ownerId: 'owner', thingtime: [kind], acl: ['tt:user'], crystal: {}, updatedAt: new Date() }));
  grantFailureAt = null; grantCalls = 0; snapshotConflicts = 0; projectionConflicts = 0; stableReadDenied = false;
  files = []; uploadsApproved = true;
  lockGate = null; characters = []; calls = 0; revoked = false; missingScope = false; reportOnly = false; disabled = false; member = true; customPlane = false; publicSpace = false; wrongAccount = false; badSchema = false; crashAfterWrite = false;
  postModeration = undefined; projectionOverride = null; createPostCalls = 0; updatePostCalls = 0;
};
const prepare = () => agentReporting(request(), body('prepare', { displayName: 'Reporter', workspace }));
const report = (requestId = '12345678-1234-4123-a123-123456789abc', inputs = { title: 'Task' }) => agentReporting(request(), body('report', { requestId, actionName: 'createTask', inputs }));

test('legacy things tokens get a precise missing scope and never create a Character', async () => { reset(); missingScope = true; const result = await prepare(); assert.equal(result.ok, false); assert.equal(result.status, 403); assert.match(result.error, /agents.report/); assert.equal(characters.length, 0); });
test('wrong origin and foreign/public workspace references fail before delegation', async () => {
  reset(); assert.equal((await agentReporting(request(), { ...body('prepare'), origin: 'https://wrong.test', displayName: 'Reporter', workspace })).ok, false);
  for (const field of ['ownerId', 'acl']) { reset(); docs[0][field] = field === 'ownerId' ? 'foreign' : ['tt:all']; assert.equal((await prepare()).ok, false); assert.equal(characters.length, 0); }
});
test('prepare reuses the task Character and exact workspace IDs; revoked membership and Character stay revoked', async () => {
  reset(); const first = await prepare(); const second = await prepare(); assert.equal(first.ok, true); assert.equal(second.ok, true); assert.equal(characters.length, 1); assert.equal(first.binding.characterId, second.binding.characterId);
  member = false; assert.equal((await prepare()).ok, false); member = true; characters[0].meta.character.disabled = true; assert.equal((await prepare()).ok, false);
});
test('immutable request receipt and task lock prevent duplicate and concurrent writes', async () => {
  reset(); await prepare(); const results = await Promise.all([report(), report()]); assert.equal(results.filter(result => result.ok).length >= 1, true); assert.equal(calls, 1);
  const replay = await report(); assert.equal(replay.ok, true); assert.equal(calls, 1);
  assert.equal((await report(undefined, { title: 'changed' })).ok, false); assert.equal(calls, 1);
  assert.equal((await report('22345678-1234-4123-a123-123456789abc')).ok, false); assert.equal(calls, 2);
});
test('get independently reads back Character-authored private rows visible to the owner', async () => {
  reset(); await prepare(); const created = await report(); assert.equal(created.ok, true);
  const read = await agentReporting(request(), body('get')); assert.equal(read.ok, true); assert.equal(read.records.length, 1); assert.equal(read.records[0].author.id, characters[0]._id);
  assert.equal((await agentReporting(request(), body('get', { recordIds: ['overview'] }))).ok, false);
});
test('a report runs the saved Action by id as the task Character, not with the reporting token', async () => {
  for (const sandboxReads of [false, true]) {
    reset(); Object.assign(pat, { sandboxReads }); runViewer = null;
    try { await prepare(); assert.equal((await report()).ok, true); } finally { delete (pat as any).sandboxReads; }
    assert.deepEqual(runViewer, { id: characters[0]._id, username: characters[0].username });
  }
});
test('revocation before a step and disabled Character after a write fence completion', async () => {
  reset(); await prepare(); revoked = true; assert.equal((await report()).ok, false); assert.equal(calls, 0);
  reset(); await prepare(); disabled = true; assert.equal((await report()).ok, false); assert.equal(docs.some(doc => doc.thingtime.includes('agent-reporting-operation') && doc.crystal.status === 'complete'), false);
});


test('custom database, wrong account and public coordination are refused before delegation', async () => {
  for (const condition of ['plane', 'account', 'audience']) {
    reset(); if (condition === 'plane') customPlane = true; if (condition === 'account') wrongAccount = true; if (condition === 'audience') publicSpace = true;
    assert.equal((await prepare()).ok, false); assert.equal(characters.length, 0);
  }
});
test('foreign schema Action is fenced before data effects and a corrected new request can proceed', async () => {
  reset(); await prepare(); badSchema = true;
  assert.equal((await report()).ok, false);
  assert.equal(docs.filter(doc => doc.thingtime.includes('data')).length, 0);
  assert.equal((await agentReporting(request(), body('get'))).activeOperation, null);
  badSchema = false; assert.equal((await report('22345678-1234-4123-a123-123456789abc')).ok, true);
});
test('interruption preserves safe receipt diagnostics and never takes over uncertain effects', async () => {
  reset(); await prepare(); crashAfterWrite = true; assert.equal((await report()).ok, false);
  const inspection = await agentReporting(request(), body('get'));
  assert.equal(inspection.ok, true); assert.equal(inspection.activeOperation.status, 'pending');
  assert.equal(inspection.activeOperation.mutationAttempted, true); assert.equal(inspection.activeOperation.createdIds.length, 1);
  assert.equal((await report('22345678-1234-4123-a123-123456789abc')).ok, false); assert.equal(calls, 1);
});

test('completed prepare never repairs a revoked workspace grant', async () => {
  reset(); await prepare(); const page = docs.find(doc => doc.shareId === 'overview'); page.acl = ['tt:user'];
  assert.equal((await prepare()).ok, false); assert.deepEqual(page.acl, ['tt:user']);
});
test('private data access rejects public rows and legacy-name schema substitution', async () => {
  for (const mode of ['public', 'foreign']) {
    reset(); await prepare(); const created = await report(); const id = created.receipt.result.ids[0]; const row = docs.find(doc => doc.shareId === id);
    if (mode === 'public') row.acl = ['tt:user', 'tt:all']; else { row.crystal.schema = 'task'; row.crystal.schemaId = 'foreign-schema'; }
    assert.equal((await agentReporting(request(), body('get', { recordIds: [id] }))).ok, false);
  }
});
test('concurrent prepare cannot extend the winning immutable workspace with loser references', async () => {
  reset(); docs.push({ shareId: 'alternate-action', ownerId: 'owner', thingtime: ['action'], acl: ['tt:user'], crystal: {} });
  const other = { ...workspace, actions: { ...workspace.actions, createTask: 'alternate-action' } };
  const results = await Promise.all([prepare(), agentReporting(request(), body('prepare', { displayName: 'Reporter', workspace: other }))]);
  assert.equal(results.filter(result => result.ok).length, 1); assert.equal(results.filter(result => !result.ok).length, 1);
  const binding = docs.find(doc => doc.thingtime.includes('agent-reporting-binding'));
  const unused = binding.crystal.workspace.actions.createTask === 'alternate-action' ? 'action-task' : 'alternate-action';
  assert.deepEqual(docs.find(doc => doc.shareId === unused).acl, ['tt:user']);
});

const coordinate = (requestId: string, text = 'Started work') => agentReporting(request(), body('coordinate', { requestId, title: 'Task coordination', text, renderComponent: { render: { tag: 'p', children: ['{text}'] } } }));
test('coordination creates one Character post and reuses it on update and retry', async () => {
  reset(); await prepare();
  const first = await coordinate('12345678-1234-4123-a123-123456789abc'); assert.equal(first.ok, true);
  const second = await coordinate('22345678-1234-4123-a123-123456789abc', 'Completed work'); assert.equal(second.ok, true);
  assert.equal(first.binding.coordinationPostId, second.binding.coordinationPostId);
  assert.equal((await coordinate('22345678-1234-4123-a123-123456789abc', 'Completed work')).ok, true);
  const posts = docs.filter(doc => doc.thingtime.includes('post')); assert.equal(posts.length, 1); assert.equal(posts[0].ownerId, characters[0]._id);
  assert.equal(posts[0].subspacePrivate, true); assert.equal(posts[0].crystal.subspaceId, 'agents');
  const inspection = await agentReporting(request(), body('get')); assert.equal(inspection.coordinationPost.crystal.text, 'Completed work');
  assert.equal(inspection.coordinationPost.visibility, 'public');
  assert.equal(inspection.coordinationPost.crystal.renderComponent.name, 'Thing presentation');
});
test('a saved post pending moderation reconciles a legacy create receipt with the same immutable request only', async () => {
  reset(); await prepare(); postModeration = 'pending';
  const id = '12345678-1234-4123-a123-123456789abc';
  const pending = await coordinate(id);
  assert.equal(pending.status, 409); assert.match(pending.error, /waiting for text moderation/);
  const post = docs.find(doc => doc.thingtime.includes('post'));
  const receipt = docs.find(doc => doc.crystal.requestId === id && doc.crystal.actionName === 'coordinate');
  delete receipt.crystal.coordinationWritten;
  post.moderation = { status: 'clear' };
  assert.match((await coordinate(id)).error, /pending; it will not be replayed/);
  post.moderation = { status: 'pending' };
  delete receipt.crystal.coordinationWrite;
  assert.equal((await coordinate(id)).status, 409);
  assert.equal((await coordinate(id, 'different payload')).status, 409);
  assert.equal((await coordinate('22345678-1234-4123-a123-123456789abc')).status, 409);
  const createdAt = post.createdAt;
  post.createdAt = new Date(receipt.createdAt.getTime() - 1000);
  assert.match((await coordinate(id)).error, /predates the pending request/);
  post.createdAt = createdAt;
  post.moderation = { status: 'blocked' };
  assert.match((await coordinate(id)).error, /blocked by text moderation/);
  post.moderation = { status: 'clear' };
  const results = await Promise.all([coordinate(id), coordinate(id)]);
  for (const result of results) {
    assert.equal(result.ok, true); assert.equal(result.binding.coordinationPostId, post.shareId);
    assert.deepEqual(result.receipt.result.ids, [post.shareId]);
  }
  const readback = await agentReporting(request(), body('get'));
  assert.equal(readback.activeOperation, null);
  assert.equal(readback.coordinationPost.id, post.shareId);
  assert.equal(createPostCalls, 1); assert.equal(updatePostCalls, 0);
});
test('coordination will not bind a mismatched audience, author, subspace or saved payload', async () => {
  for (const alter of [
    (post: any) => { post.acl = ['tt:hidden']; },
    (post: any) => { post.ownerId = 'foreign'; },
    (post: any) => { post.crystal.text = 'not the receipt payload'; },
    (post: any) => { post.crystal.renderComponent.render.children = ['different']; },
    () => { projectionOverride = { id: 'other-subspace' }; },
    () => { projectionOverride = { access: 'public' }; },
    () => { projectionOverride = { viewerRole: null }; }
  ]) {
    reset(); await prepare(); postModeration = 'pending';
    const id = '12345678-1234-4123-a123-123456789abc';
    await coordinate(id);
    const post = docs.find(doc => doc.thingtime.includes('post'));
    post.moderation = { status: 'clear' }; alter(post);
    assert.equal((await coordinate(id)).status, 409);
    const readback = await agentReporting(request(), body('get'));
    assert.equal(readback.binding.coordinationPostId, null);
    assert.equal(readback.activeOperation.requestId, id);
    assert.equal(createPostCalls, 1); assert.equal(updatePostCalls, 0);
  }
});
test('a retry cannot complete an unconfirmed update even when the old post has the same content', async () => {
  reset(); await prepare();
  assert.equal((await coordinate('12345678-1234-4123-a123-123456789abc')).ok, true);
  const id = '22345678-1234-4123-a123-123456789abc';
  postModeration = 'pending'; assert.equal((await coordinate(id)).status, 409);
  const pending = await agentReporting(request(), body('get'));
  assert.equal(pending.coordinationPost, null);
  assert.equal(pending.activeOperation.requestId, id);
  const receipt = docs.find(doc => doc.crystal.requestId === id);
  const post = docs.find(doc => doc.thingtime.includes('post'));
  post.moderation = { status: 'clear' }; delete receipt.crystal.coordinationWritten;
  assert.equal((await coordinate(id)).status, 409);
  receipt.crystal.coordinationWritten = true;
  assert.equal((await coordinate(id)).ok, true);
  assert.equal(createPostCalls, 1); assert.equal(updatePostCalls, 1);
});
test('coordination and reporting refuse a later owner subspace visibility change', async () => {
  reset(); await prepare(); assert.equal((await coordinate('12345678-1234-4123-a123-123456789abc')).ok, true);
  publicSpace = true;
  assert.equal((await coordinate('22345678-1234-4123-a123-123456789abc')).ok, false);
  assert.equal((await agentReporting(request(), body('get'))).ok, false);
  assert.equal((await report('32345678-1234-4123-a123-123456789abc')).ok, false);
});

test('an inaccessible coordination Component returns a structured failure before any post or receipt', async () => {
  reset(); await prepare();
  const result = await agentReporting(request(), body('coordinate', { requestId: '12345678-1234-4123-a123-123456789abc', title: 'Task', text: 'Status', renderComponent: { id: 'missing-component' } }));
  assert.equal(result.ok, false); assert.equal(result.status, 404); assert.equal(result.error, 'Thing not found');
  assert.equal(docs.some(doc => doc.thingtime.includes('post') || doc.thingtime.includes('agent-reporting-operation')), false);
});

test('post-lock refresh rejects a stale second primary create after the first operation completes', async () => {
  reset(); await prepare();
  let reached!: () => void, release!: () => void;
  const waiting = new Promise<void>(resolve => { reached = resolve; });
  lockGate = { requestId: '22345678-1234-4123-a123-123456789abc', reached, released: new Promise<void>(resolve => { release = resolve; }) };
  const later = report(lockGate.requestId); await waiting;
  assert.equal((await report()).ok, true); release();
  assert.equal((await later).ok, false); assert.equal(docs.filter(doc => doc.thingtime.includes('data')).length, 1);
});
test('post-lock refresh updates an intervening coordination post instead of creating it again', async () => {
  reset(); await prepare();
  let reached!: () => void, release!: () => void;
  const waiting = new Promise<void>(resolve => { reached = resolve; });
  lockGate = { requestId: '22345678-1234-4123-a123-123456789abc', reached, released: new Promise<void>(resolve => { release = resolve; }) };
  const later = coordinate(lockGate.requestId, 'Second status'); await waiting;
  assert.equal((await coordinate('12345678-1234-4123-a123-123456789abc')).ok, true); release();
  assert.equal((await later).ok, true); const posts = docs.filter(doc => doc.thingtime.includes('post')); assert.equal(posts.length, 1); assert.equal(posts[0].crystal.text, 'Second status');
});

const reportFor = (externalTaskId: string, actionName: string, requestId: string, inputs: any) => agentReporting(request(), body('report', { externalTaskId, actionName, requestId, inputs }));
test('child preparation derives real parent links and shares only exact parent roots for read', async () => {
  reset(); await prepare();
  const project = await reportFor('chat-stable', 'createProject', '12345678-1234-4123-a123-123456789abc', { title: 'Project' }); assert.equal(project.ok, true);
  const parent = await reportFor('chat-stable', 'createTask', '22345678-1234-4123-a123-123456789abc', { title: 'Parent' }); assert.equal(parent.ok, true);
  const child = await agentReporting(request(), body('prepare', { externalTaskId: 'child-chat', parentExternalTaskId: 'chat-stable', displayName: 'Child reporter', workspace }));
  assert.equal(child.ok, true); assert.notEqual(child.binding.characterId, parent.binding.characterId);
  assert.equal(child.binding.records.projectId, project.binding.records.projectId); assert.equal(child.binding.parentTaskId, parent.binding.records.taskId);
  const task = await reportFor('child-chat', 'createTask', '32345678-1234-4123-a123-123456789abc', { title: 'Child', parentId: 'untrusted' }); assert.equal(task.ok, true);
  const taskRow = docs.find(doc => doc.shareId === task.binding.records.taskId); assert.equal(taskRow.crystal.parentId, parent.binding.records.taskId); assert.equal(taskRow.crystal.taskId, parent.binding.records.taskId);
  const agent = await reportFor('child-chat', 'createAgent', '42345678-1234-4123-a123-123456789abc', { name: 'Worker' }); assert.equal(agent.ok, true);
  const agentRow = docs.find(doc => doc.shareId === agent.binding.records.agentId); assert.equal(agentRow.crystal.parentId, task.binding.records.taskId); assert.equal(agentRow.crystal.taskId, parent.binding.records.taskId);
  const forbidden = await reportFor('child-chat', 'updateWorkItem', '52345678-1234-4123-a123-123456789abc', { recordId: parent.binding.records.taskId, status: 'complete' }); assert.equal(forbidden.ok, false);
  assert.equal((await agentReporting(request(), body('get', { externalTaskId: 'child-chat' }))).ok, true);
});
test('child preparation refuses absent, self and mismatched-workspace parents before creating a Character', async () => {
  reset(); await prepare();
  for (const parentExternalTaskId of ['missing-parent', 'child-chat', 'chat-stable']) {
    const result = await agentReporting(request(), body('prepare', { externalTaskId: 'child-chat', parentExternalTaskId, displayName: 'Child', workspace }));
    assert.equal(result.ok, false); assert.equal(characters.length, 1);
  }
});

test('nested child inherits the root project actor and refuses ancestor revocation', async () => {
  reset(); await prepare();
  const rootProject = await reportFor('chat-stable', 'createProject', '12345678-1234-4123-a123-123456789abc', { title: 'Project' }); assert.equal(rootProject.ok, true);
  const rootTask = await reportFor('chat-stable', 'createTask', '22345678-1234-4123-a123-123456789abc', { title: 'Root' }); assert.equal(rootTask.ok, true);
  const child = await agentReporting(request(), body('prepare', { externalTaskId: 'child-chat', parentExternalTaskId: 'chat-stable', displayName: 'Child', workspace })); assert.equal(child.ok, true);
  const childTask = await reportFor('child-chat', 'createTask', '32345678-1234-4123-a123-123456789abc', { title: 'Child' }); assert.equal(childTask.ok, true);
  const grandchild = await agentReporting(request(), body('prepare', { externalTaskId: 'grandchild-chat', parentExternalTaskId: 'child-chat', displayName: 'Grandchild', workspace })); assert.equal(grandchild.ok, true);
  assert.equal(grandchild.binding.parentTaskId, childTask.binding.records.taskId); assert.equal(grandchild.binding.sharedTaskId, rootTask.binding.records.taskId);
  assert.equal(grandchild.binding.records.projectId, rootProject.binding.records.projectId);
  const read = await agentReporting(request(), body('get', { externalTaskId: 'grandchild-chat' })); assert.equal(read.ok, true); assert.equal(read.records[0].author.id, rootProject.binding.characterId);
  const grandTask = await reportFor('grandchild-chat', 'createTask', '42345678-1234-4123-a123-123456789abc', { title: 'Grandchild' }); assert.equal(grandTask.ok, true);
  const row = docs.find(doc => doc.shareId === grandTask.binding.records.taskId); assert.equal(row.crystal.parentId, childTask.binding.records.taskId); assert.equal(row.crystal.taskId, rootTask.binding.records.taskId);
  const rootCharacter = characters.find(c => c._id === rootProject.binding.characterId); rootCharacter.meta.character.disabled = true;
  assert.equal((await agentReporting(request(), body('get', { externalTaskId: 'grandchild-chat' }))).ok, false);
  rootCharacter.meta.character.disabled = false;
  characters.find(c => c._id === child.binding.characterId).meta.character.disabled = true;
  assert.equal((await agentReporting(request(), body('get', { externalTaskId: 'grandchild-chat' }))).ok, false);
});


test('interrupted preparation resumes its immutable binding and Character, with a precise incomplete read', async () => {
  reset(); grantFailureAt = 'detail';
  const first = await prepare(); assert.equal(first.status, 503);
  assert.equal(characters.length, 1);
  const binding = docs.find(doc => doc.thingtime.includes('agent-reporting-binding'));
  const characterId = binding.crystal.characterId;
  const read = await agentReporting(request(), body('get'));
  assert.equal(read.status, 409); assert.match(read.error, /preparation is incomplete/);
  const attempts = grantCalls; grantFailureAt = null;
  const resumed = await prepare(); assert.equal(resumed.ok, true);
  assert.equal(resumed.binding.id, binding.shareId); assert.equal(resumed.binding.characterId, characterId);
  assert.equal(characters.length, 1);
  assert.equal(grantCalls - attempts, 12); // overview was already granted, thirteen total references
});

test('an explicit grant removal during interrupted preparation stays revoked', async () => {
  reset(); grantFailureAt = 'detail'; assert.equal((await prepare()).status, 503);
  docs.find(doc => doc.shareId === 'overview').acl = ['tt:user'];
  grantFailureAt = null;
  const resumed = await prepare(); assert.equal(resumed.status, 403); assert.match(resumed.error, /revoked during preparation/);
  assert.deepEqual(docs.find(doc => doc.shareId === 'overview').acl, ['tt:user']);
  assert.equal(characters.length, 1);
});

test('more than 64 tasks share exact workspace references and concurrent grants lose no Character', async () => {
  reset();
  const ids = Array.from({ length: 70 }, (_, n) => `shared-workspace-task-${n}`);
  const prepared = await Promise.all(ids.map(externalTaskId => agentReporting(request(), body('prepare', { externalTaskId, displayName: externalTaskId, workspace }))));
  for (const result of prepared) assert.equal(result.ok, true, result.error);
  assert.equal(new Set(prepared.map(result => result.binding.characterId)).size, 70);
  for (const externalTaskId of ids) assert.equal((await agentReporting(request(), body('get', { externalTaskId }))).ok, true);
  for (const doc of docs.filter(doc => doc.ownerId === 'owner' && !doc.thingtime.includes('agent-reporting-binding'))) {
    assert.equal(doc.acl.filter((entry: string) => entry.startsWith('tt:user/')).length, 70);
    assert(!doc.acl.includes('tt:all'));
  }
});


test('interrupted preparation refuses a replacement ACL generation for an unconfirmed grant', async () => {
  reset(); grantFailureAt = 'detail'; assert.equal((await prepare()).status, 503);
  const page = docs.find(doc => doc.shareId === 'detail');
  page.aclGeneration = 'replacement-generation';
  grantFailureAt = null;
  const retry = await prepare(); assert.equal(retry.status, 409); assert.match(retry.error, /ACL revision changed/);
  assert.deepEqual(page.acl, ['tt:user']); assert.equal(characters.length, 1);
});


test('reporting validates complete relational audiences before creating a Character', async () => {
  for (const entry of ['tt:group/foreign', '!tt:user/blocked', 'tt:all']) {
    reset(); docs[0].aclGeneration = 'generation'; docs[0].aclEntryCount = 1; docs[0].relationalEntries = [entry];
    const result = await prepare();
    assert.equal(result.ok, false); assert.equal(result.status, 403); assert.equal(characters.length, 0);
  }
  reset(); docs[0].aclGeneration = 'generation'; docs[0].aclEntryCount = 1; docs[0].relationalEntries = ['tt:user/other'];
  assert.equal((await prepare()).ok, true);
});


test('preparation explicitly preserves the custom read-only audience marker', async () => {
  reset();
  assert.equal((await prepare()).ok, true);
  for (const id of [workspace.pages.overview, workspace.pages.taskDetail, ...Object.values(workspace.schemas)]) {
    const doc = docs.find(item => item.shareId === id);
    assert.ok(doc.acl.includes('tt:custom'));
    assert.ok(doc.acl.includes(`tt:user/${characters[0].username}`));
    assert.ok(!doc.acl.includes(`tt:user/${characters[0].username}/write`));
    assert.ok(!doc.acl.includes(`tt:user/${characters[0].username}/comment`));
  }
});


test('concurrent ACL reads retry proven conflicts without duplicating a task Character', async () => {
  for (const mode of ['snapshot', 'projection']) {
    reset();
    if (mode === 'snapshot') snapshotConflicts = 1;
    else projectionConflicts = 1;
    const result = await prepare();
    assert.equal(result.ok, true, mode);
    assert.equal(characters.length, 1, mode);
  }
});

test('persistent ACL read conflicts remain resumable and stable denial stays forbidden', async () => {
  reset(); snapshotConflicts = 3;
  const conflicted = await prepare();
  assert.equal(conflicted.status, 409);
  assert.match(conflicted.error, /retry the same task request/);
  assert.equal(characters.length, 0);
  assert.equal((await prepare()).ok, true);
  assert.equal(characters.length, 1);
  reset(); stableReadDenied = true;
  assert.equal((await prepare()).status, 403);
  assert.equal(characters.length, 0);
});

const checksumSha256 = Buffer.alloc(32).toString('base64');
const fileRequest = '32345678-1234-4123-a123-123456789abc', postRequest = '42345678-1234-4123-a123-123456789abc';
const upload = (extra: any = {}) => agentReporting(request(), body('upload', { requestId: fileRequest, filename: 'before.png', contentType: 'image/png', sizeBytes: 10, parts: [{ partNumber: 1, checksumSha256 }], ...extra })) as Promise<any>;
const publish = (extra: any = {}) => agentReporting(request(), body('publish', { requestId: postRequest, title: 'Before and after', richText: { blocks: [{ type: 'paragraph', data: { text: 'What changed' } }] }, tags: ['agent-screenshots'], ...extra })) as Promise<any>;
const taskPosts = () => docs.filter(doc => doc.thingtime.includes('post'));
test('a task uploads a file and publishes one Character post with it; a retry returns the same post', async () => {
  reset(); await prepare();
  const started = await upload(); assert.equal(started.ok, true);
  assert.deepEqual(started.parts, [{ partNumber: 1, method: 'PUT', url: `https://thingtime.test/signed/${started.upload.uploadId}`, headers: { 'x-amz-checksum-sha256': checksumSha256 }, expiresAt: 'soon' }]);
  assert.equal(files[0].ownerId, characters[0]._id); assert.equal(files[0].purpose, 'post');
  const attachments = [{ uploadId: started.upload.uploadId, title: 'Before' }];
  const early = await publish({ attachments }); assert.equal(early.status, 409); assert.match(early.error, /incomplete/);
  assert.equal(taskPosts().length, 0); files[0].sent = true;
  const first = await publish({ attachments }); assert.equal(first.ok, true, first.error);
  assert.equal(first.post.author.id, characters[0]._id); assert.equal(first.post.crystal.subspaceId, 'agents');
  assert.equal(first.post.crystal.text, 'What changed'); assert.deepEqual(taskPosts()[0].tags, ['agent-screenshots']);
  assert.deepEqual(first.post.attachments, [{ id: started.upload.uploadId, title: 'Before' }]);
  const again = await publish({ attachments }); assert.equal(again.post.id, first.post.id); assert.equal(taskPosts().length, 1); assert.equal(createPostCalls, 1);
  const read = await agentReporting(request(), body('get', { postIds: [first.post.id] })) as any;
  assert.equal(read.posts[0].id, first.post.id); assert.equal(read.activeOperation, null); assert.equal(read.coordinationPost, null);
  const reused = await publish({ requestId: '52345678-1234-4123-a123-123456789abc', attachments }); assert.equal(reused.status, 409);
  assert.equal(taskPosts().length, 1);
});
test('a requestId keeps one payload, concurrent retries make one post and many posts are allowed', async () => {
  reset(); await prepare();
  const both = await Promise.all([publish(), publish()]); assert.deepEqual(both.map(result => result.ok), [true, true]); assert.equal(taskPosts().length, 1);
  assert.match((await publish({ title: 'Changed' })).error, /different immutable/);
  const raced = await Promise.all([publish({ requestId: fileRequest, title: 'One' }), publish({ requestId: fileRequest, title: 'Two' })]);
  assert.equal(raced.filter(result => result.ok).length, 1); assert.equal(taskPosts().length, 2);
  assert.match((await report(postRequest) as any).error, /different immutable/);
  docs = docs.filter(doc => !doc.thingtime.includes('post'));
  assert.match((await publish()).error, /later removed/); assert.equal(taskPosts().length, 0);
});
test('uploads and posts refuse a missing scope, wrong account, unapproved owner, another task and an unbound post', async () => {
  reset(); await prepare(); await upload(); files[0].sent = true;
  const foreign = [{ uploadId: files[0].id }];
  await agentReporting(request(), { ...body('prepare'), externalTaskId: 'other-task', displayName: 'Other', workspace });
  // The Character mock is keyed by request ID, so the other task has its own.
  assert.equal(characters.length, 2);
  assert.equal((await publish({ externalTaskId: 'other-task', attachments: foreign })).status, 404);
  const own = await publish(); assert.equal(own.ok, true);
  assert.equal((await agentReporting(request(), { ...body('get', { postIds: [own.post.id] }), externalTaskId: 'other-task' }) as any).status, 404);
  taskPosts()[0].crystal.subspaceId = 'elsewhere';
  assert.equal((await agentReporting(request(), body('get', { postIds: [own.post.id] })) as any).status, 404);
  uploadsApproved = false; assert.equal((await upload()).status, 403); uploadsApproved = true;
  missingScope = true; assert.equal((await upload()).status, 403); assert.equal((await publish()).status, 403); missingScope = false;
  wrongAccount = true; assert.equal((await upload()).ok, false); assert.equal((await publish()).ok, false); wrongAccount = false;
  publicSpace = true; assert.equal((await upload()).status, 403); assert.equal((await publish({ requestId: fileRequest })).status, 403);
});
test('a reporting grant without agents.publish cannot upload or publish, but still reports and reads posts', async () => {
  reset(); await prepare(); const own = await publish(); assert.equal(own.ok, true);
  reportOnly = true; const before = { files: files.length, posts: taskPosts().length };
  for (const refused of [await upload(), await publish(), await publish({ requestId: fileRequest })]) { assert.equal(refused.status, 403); assert.match(refused.error, /agents\.publish/); }
  assert.deepEqual({ files: files.length, posts: taskPosts().length }, before);
  assert.equal((await agentReporting(request(), body('get', { postIds: [own.post.id] })) as any).posts[0].id, own.post.id);
  assert.equal((await report() as any).ok, true);
});
test('a post waiting for moderation is reported as pending and is not written twice', async () => {
  reset(); await prepare(); postModeration = 'pending';
  const waiting = await publish(); assert.equal(waiting.ok, true); assert.equal(waiting.post.moderation, 'pending');
  taskPosts()[0].moderation = { status: 'blocked' };
  assert.match((await publish()).error, /blocked by moderation/); assert.equal(createPostCalls, 1);
});

test('an open question reaches the owner once, from the task Character, and an answer settles it', async () => {
  const setup = async (displayName = 'Map review') => {
    reset(); asked = new Map(); settledQuestions = []; notificationsFail = notificationsHang = false;
    for (const name of ['askQuestion', 'answerQuestion']) docs.push({ shareId: `action-${name === 'askQuestion' ? 'question' : name}`, ownerId: 'owner', thingtime: ['action'], acl: ['tt:user'], crystal: {} });
    const actions = { ...workspace.actions, askQuestion: 'action-question', answerQuestion: 'action-answerQuestion' };
    assert.equal((await agentReporting(request(), body('prepare', { displayName, workspace: { ...workspace, actions } }))).ok, true);
    characters[0].displayName = displayName;
    assert.equal((await report(undefined, { title: 'Ship the new map' })).ok, true);
    return docs.find(doc => doc.thingtime.includes('agent-reporting-binding')).crystal.records.taskId;
  };
  // The notification goes on after the reply.
  const send = async (actionName: string, requestId: string, inputs: any) => {
    const reply = await agentReporting(request(), body('report', { requestId, actionName, inputs }));
    await new Promise(setImmediate);
    return reply;
  };
  const ask = (requestId: string, inputs: any) => send('askQuestion', requestId, inputs);
  const answer = (requestId: string, inputs: any) => send('answerQuestion', requestId, inputs);
  const taskId = await setup();
  assert.equal(asked.size, 0);
  const first = await ask('32345678-1234-4123-a123-123456789abc', { title: 'Which colours?', body: 'Soft or bold.', status: 'open' });
  assert.equal(first.ok, true);
  const [questionId] = first.receipt.result.ids;
  assert.deepEqual([...asked], [[questionId, { recipientId: 'owner', asker: { id: characters[0]._id, username: characters[0].username, displayName: 'Map review' },
    about: 'Ship the new map', question: 'Which colours? — Soft or bold.', href: `/p/detail?taskId=${taskId}` }]]);
  assert.deepEqual(settledQuestions, []);
  assert.equal((await ask('32345678-1234-4123-a123-123456789abc', { title: 'Which colours?', body: 'Soft or bold.', status: 'open' })).ok, true);
  assert.equal(asked.size, 1);
  // Still open after an update: it stays in the bell.
  assert.equal((await answer('42345678-1234-4123-a123-123456789abc', { id: questionId, status: 'open' })).ok, true);
  assert.deepEqual(settledQuestions, []);
  assert.equal((await answer('52345678-1234-4123-a123-123456789abc', { id: questionId, answer: 'Soft', status: 'answered' })).ok, true);
  assert.deepEqual(settledQuestions, [questionId]);
  assert.equal(asked.size, 1);
  // Saved with its answer already: nothing to ask.
  assert.equal((await ask('62345678-1234-4123-a123-123456789abc', { body: 'Done?', answer: 'Yes', status: 'answered' })).ok, true);
  assert.equal(asked.size, 1);

  await setup('Ship the new map');
  assert.equal((await ask('32345678-1234-4123-a123-123456789abc', { body: 'Soft or bold?' })).ok, true);
  assert.equal([...asked.values()][0].about, null);

  await setup(); notificationsFail = true;
  const kept = await ask('32345678-1234-4123-a123-123456789abc', { body: 'Soft or bold?' });
  assert.equal(kept.ok, true);
  assert.equal(docs.find(doc => doc.thingtime.includes('agent-reporting-binding')).crystal.activeOperation, undefined);

  // A push that never ends delays neither the reply nor the next report.
  await setup(); notificationsHang = true;
  assert.equal((await ask('32345678-1234-4123-a123-123456789abc', { body: 'Soft or bold?' })).ok, true);
  assert.equal((await ask('42345678-1234-4123-a123-123456789abc', { body: 'Large or small?' })).ok, true);
});
