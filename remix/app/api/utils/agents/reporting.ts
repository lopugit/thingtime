import { randomUUID } from 'node:crypto';
import { validateThingtimeCrystal } from '~/schemas/registry';
import { resolveThingsActor, revalidateThingsActor } from '../auth/patTokens';
import { findUserById, userPublicUploadsEnabled } from '../auth/users';
import { canManageCharacters, createCharacter } from '../auth/characters';
import { characterIdentity } from '../auth/characterCore';
import { resolvePublicOrigin } from '../auth/publicOrigin';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { getThingsCollection } from '../mongodb/collections';
import { thingUniqueKey, thingUniqueKeyFilter } from '../mongodb/uniqueKeys';
import { attachmentModerationStatus } from '../moderation/moderationCore';
import { annotateAttachment, completeAttachmentUpload, createReadyAttachmentPostInsertHook, inspectReadyAttachmentsForPost, signAttachmentUploadParts, startAttachmentUpload } from '../attachments/attachments';
import { enforceRateLimit } from '../rateLimit/enforce';
import { newThingDoc } from '../messenger/shared';
import { findSubspaceById, findSubspaceBySlug, accessOf, canModerate, isActiveMember, membershipOf } from '../subspaces/gate';
import { listSubspaces, mutateMember } from '../subspaces/subspaces';
import { createThing, getThing, updateThing, grantThingAclEntries, readAllThingAclEntries, viewerOf, type Fail, type PublicPost, type PublicThing, type Viewer } from '../things/things';
import { hasRelationalAclEntries } from '../things/relationalAcl';
import { StorageMutationError } from '../storage/storageCore';
import { runAction, type ActionOperationPolicy } from '../actions/execute';
import { emitQuestionNotification, markQuestionNotificationRead } from '../notifications/questions';
import { isOpenQuestion } from './overviewCore';
import { withGatewayWork } from '../deployment/environmentGateway';
import { waitUntil } from '@vercel/functions';
import { REPORT_ACTION_ROLES, privateReportingAcl, reportingDigest, reportingUuid, validReportingWorkspace, type ReportAction, type ReportingWorkspace } from './reportingCore';
import type { TokenPermissionId } from '../auth/permissions';

const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const reportScope: TokenPermissionId = 'agents.report';
// Files and further posts are their own permission: a reporting grant never gains them.
const publishScopes: TokenPermissionId[] = ['agents.report', 'agents.publish'];
const ref = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const uuidV4 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const safeBinding = (binding: any) => ({ id: binding.shareId, externalTaskId: binding.crystal.externalTaskId,
  characterId: binding.crystal.characterId, parentTaskId: binding.crystal.parent?.taskId || null, sharedTaskId: binding.crystal.parent?.sharedTaskId || binding.crystal.records?.taskId || null, coordinationPostId: binding.crystal.coordinationPostId || null, workspace: binding.crystal.workspace, records: binding.crystal.records || {} });
const requireOk = (result: any) => { if (!result || result.ok === false) throw new ReportingError(result?.status || 503, result?.error || 'Reporting dependency unavailable'); return result; };
class ReportingError extends Error { constructor(public status: number, message: string) { super(message); } }
type CoordinationRead = { ok: true; thing: PublicThing; post: PublicPost | null };
const isSubspacePostAcl = (acl: unknown) => Array.isArray(acl) && acl.length === 1 && acl[0] === 'tt:all';
const isPrivateCoordinationPost = (post: any, subspaceId: string) => post?.subspacePrivate === true &&
  post.crystal?.subspaceId === subspaceId && !post.targetId && !post.appId && isSubspacePostAcl(post.acl) && !hasRelationalAclEntries(post);
const privateCoordinationProjection = (read: Fail | CoordinationRead, postId: string, characterId: string, subspaceId: string): read is CoordinationRead =>
  read.ok === true && read.thing.id === postId && read.thing.targetId === null && read.thing.author?.id === characterId &&
  isSubspacePostAcl(read.thing.acl) && read.post?.id === postId &&
  read.post.subspace?.id === subspaceId && read.post.subspace.access === 'private' &&
  !!read.post.subspace.viewerRole && !read.post.subspaceMod?.removed;
// Reporting admits private-only PATs for this closed workflow. A subspace post
// uses tt:all *within* its stamped private subspace, but generic PAT filtering
// buckets it as public. Only after verifying that exact bound post and the
// current private membership may we check the owner's ordinary member view.
// The canonical read still enforces moderation and live subspace access.
const readCoordinationAsOwner = (ownerViewer: Viewer, id: string) =>
  readReportingThing(ownerViewer?.pat?.visibility === 'private' ? { id: ownerViewer.id, username: ownerViewer.username } : ownerViewer, id);

/** The scope delegates only this closed task workflow. No session/token is
 * minted, and the Character is never returned as a general account actor. */
export async function agentReporting(request: Request, input: any) {
  try {
    if (isCustomMongoEndpointActive()) return fail(400, 'Private agent reporting requires the home database; custom database selection is not supported');
    const publicOrigin = resolvePublicOrigin(request).origin;
    if (!input || !ref(input.externalTaskId) || !ref(input.origin) || input.origin !== publicOrigin)
      return fail(400, 'origin must match this selected origin and externalTaskId is required');
    if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || (request.headers.get('Origin') && request.headers.get('Origin') !== publicOrigin))
      return fail(403, 'Same-origin request required');
    const scope = input.operation === 'upload' || input.operation === 'publish' ? publishScopes : reportScope;
    const admitted = requireOk(await resolveThingsActor(request, scope)).actor;
    if (!admitted.user) return fail(401, 'Sign in with the owning account or an agents.report token');
    if (admitted.pat && (admitted.pat.onlyCreatedThings || !['all', 'private'].includes(admitted.pat.visibility)))
      return fail(403, 'Private reporting requires a non-sandbox agents.report token with private visibility');
    const ownerId = admitted.user.id;
    const owner = await findUserById(ownerId);
    if (!canManageCharacters(owner)) return fail(403, 'Private reporting requires the owning account');
    const ownerViewer = viewerOf(admitted.user, admitted.pat);
    const assertOwner = async () => {
      const latest = requireOk(admitted.pat ? await revalidateThingsActor(request, scope, admitted.pat) : await resolveThingsActor(request, scope));
      if (latest.actor.user?.id !== ownerId) throw new ReportingError(401, 'Reporting credential was revoked or changed');
    };
    const things = await getThingsCollection();
    const key = reportingDigest([ownerId, publicOrigin, input.externalTaskId]);
    const filter = { thingtime: 'agent-reporting-binding', ownerId, ...thingUniqueKeyFilter('agentReportingBinding', key) };
    let binding = await things.findOne(filter as any);
    if (input.operation === 'prepare') {
      if (!validReportingWorkspace(input.workspace) || !ref(input.displayName)) return fail(400, 'A displayName and exact saved workspace references are required');
      const workspace: ReportingWorkspace = structuredClone(input.workspace);
      const parentExternalTaskId = input.parentExternalTaskId === undefined ? null : input.parentExternalTaskId;
      if (parentExternalTaskId !== null && (!ref(parentExternalTaskId) || parentExternalTaskId === input.externalTaskId)) return fail(400, 'parentExternalTaskId must name a different prepared task');
      if (binding && (binding.crystal.parentExternalTaskId || null) !== parentExternalTaskId) return fail(409, 'This task is already bound to a different parent');
      let parentBinding: any = null;
      if (parentExternalTaskId) {
        parentBinding = await things.findOne({ thingtime: 'agent-reporting-binding', ownerId,
          ...thingUniqueKeyFilter('agentReportingBinding', reportingDigest([ownerId, publicOrigin, parentExternalTaskId])) } as any);
        if (!parentBinding?.crystal.prepared || !parentBinding.crystal.records?.taskId || !parentBinding.crystal.records?.projectId ||
            reportingDigest(parentBinding.crystal.workspaceRequest) !== reportingDigest(workspace)) return fail(409, 'The parent must be a prepared task with project and task records in this exact workspace');
        await verifyBinding(parentBinding, ownerId, ownerViewer);
      }

      if (binding && reportingDigest(binding.crystal.workspaceRequest) !== reportingDigest(workspace)) return fail(409, 'This task is already bound to different workspace references');
      // Verify every exact reference before creating the Character or changing ACLs.
      await verifyWorkspace(ownerId, ownerViewer, workspace);
      const subspace = await resolveReportingSubspace(ownerViewer, workspace);
      if (!subspace || accessOf(subspace) !== 'private' || !canModerate(await membershipOf(String(subspace.shareId), ownerId)))
        return fail(403, 'The existing private Thingtime Agents subspace requires owner or moderator access');
      if (!binding) {
        await assertOwner();
        const created = requireOk(await createCharacter(owner, { requestId: reportingUuid(key), displayName: input.displayName, loginMode: 'switch' }));
        const characterId = created.character.user.id;
        const doc = { ...newThingDoc('agent-reporting-binding', { ownerId, shareId: `agent-reporting-${randomUUID()}`,
          uniqueKeys: [thingUniqueKey('agentReportingBinding', key)], crystal: { externalTaskId: input.externalTaskId,
            origin: publicOrigin, characterId, workspaceRequest: workspace, workspace: { ...workspace, subspaceId: String(subspace.shareId) },
            parentExternalTaskId, ...(parentBinding ? { parent: { bindingId: parentBinding.shareId, characterId: parentBinding.crystal.characterId,
              taskId: parentBinding.crystal.records.taskId, projectId: parentBinding.crystal.records.projectId,
              projectCharacterId: parentBinding.crystal.parent?.projectCharacterId || parentBinding.crystal.characterId,
              sharedTaskId: parentBinding.crystal.parent?.sharedTaskId || parentBinding.crystal.records.taskId } } : {}),
            records: parentBinding ? { projectId: parentBinding.crystal.records.projectId } : {} } }), storageClass: 'control' };
        try { await things.insertOne(doc as any); binding = doc; }
        catch (error: any) { if (error?.code !== 11000) throw error; binding = await things.findOne(filter as any); if (!binding) throw error; }
      }
      if ((binding.crystal.parentExternalTaskId || null) !== parentExternalTaskId) return fail(409, 'This task is already bound to a different parent');
      if (reportingDigest(binding.crystal.workspaceRequest) !== reportingDigest(workspace)) return fail(409, 'This task is already bound to different workspace references');
      if (binding.crystal.prepared === true) {
        await assertOwner(); await verifyBinding(binding, ownerId, ownerViewer);
        return { ok: true as const, binding: safeBinding(binding) };
      }
      const character = await requireLiveCharacter(binding, ownerId);
      const existing = await membershipOf(String(subspace.shareId), String(character._id));
      if (existing && !isActiveMember(existing)) return fail(403, 'Task Character membership was revoked; reporting will not re-enable it');
      if (!existing) { await assertOwner(); requireOk(await mutateMember(ownerViewer, { id: String(subspace.shareId), userId: String(character._id), action: 'add' }, { insertOnly: true })); }
      // Completed per-reference grants fence interrupted preparation: a later
      // removal must remain revoked rather than silently being restored. This
      // map is bounded by the fixed saved-workspace roles, never task count.
      const characterViewer: Viewer = { id: String(character._id), username: character.username };
      const grantReference = async (viewer: Viewer, id: string, current: any) => {
        const progressKey = reportingDigest(id);
        if (binding.crystal.preparationGrants?.[progressKey]) {
          if (!(await readReportingThing(characterViewer, id)).ok)
            throw new ReportingError(403, 'Task Character workspace access was revoked during preparation');
          return;
        }
        let intent = binding.crystal.preparationIntents?.[progressKey];
        if (!intent) {
          intent = { generation: current.aclGeneration ?? null };
          // First writer fixes the intended generation. A concurrent prepare
          // must reload this intent instead of replacing it after revocation.
          await things.updateOne({ ...filter, [`crystal.preparationIntents.${progressKey}`]: { $exists: false } } as any,
            { $set: { [`crystal.preparationIntents.${progressKey}`]: intent } });
          const latest = await things.findOne(filter as any);
          intent = latest?.crystal.preparationIntents?.[progressKey];
          if (!intent) throw new ReportingError(409, 'Task preparation intent is unavailable');
        }
        requireOk(await grantThingAclEntries(viewer, id, ['tt:custom', `tt:user/${character.username}`], { refuseRevoked: true, expectedAclGeneration: intent.generation, captureTimeline: false }));
        await things.updateOne(filter as any, { $set: { [`crystal.preparationGrants.${progressKey}`]: true } });
      };
      // Explicit agents.report consent covers read grants only to the exact
      // supplied owner-private references. It never changes their visibility.
      for (const id of referenceIds(workspace)) {
        await assertOwner();
        const current = await requirePrivateReference(ownerId, ownerViewer, id);
        // The consent covers this grant, so a token needs no Things permission for it.
        await grantReference({ id: ownerId, username: owner!.username }, id, current);
      }
      if (binding.crystal.parent) {
        const parent = binding.crystal.parent;
        const parentCharacter = await requireLiveCharacter(parentBinding, ownerId);
        const projectCharacter = await requireLiveCharacter({ crystal: { characterId: parent.projectCharacterId } }, ownerId);
        for (const [id, actor] of [[parent.projectId, projectCharacter], [parent.taskId, parentCharacter]] as const) {
          await assertOwner();
          const grantViewer: Viewer = { id: String(actor._id), username: actor.username };
          const current = await requirePrivateReference(String(actor._id), grantViewer, id, 'data');
          await grantReference(grantViewer, id, current);
        }
      }
      await verifyBinding(binding, ownerId, ownerViewer);
      await things.updateOne(filter as any, { $set: { 'crystal.prepared': true } });
      return { ok: true as const, binding: safeBinding(binding) };
    }
    if (!binding) return fail(404, 'Prepare this stable task identity first');
    if (!binding.crystal.prepared) return fail(409, 'Task preparation is incomplete; resume prepare with the same externalTaskId and workspace references');
    const verified = await verifyBinding(binding, ownerId, ownerViewer);
    await assertOwner();
    if (input.operation === 'get') {
      const ids = input.recordIds === undefined ? Object.values(binding.crystal.records || {}) : input.recordIds;
      if (!Array.isArray(ids) || !ids.every(ref)) return fail(400, 'recordIds must be an array of exact task record IDs');
      const records = [];
      const readPolicy = reportingPolicy(things, binding, verified.character, owner.username, 'readOverview', '');
      for (const id of [...new Set(ids)] as string[]) {
        await assertOwner(); await readPolicy.access(id, 'read');
        records.push(requireOk(await readReportingThing(ownerViewer, id)).thing);
      }
      const activeId = binding.crystal.activeOperation;
      const active = activeId ? await things.findOne({ thingtime: 'agent-reporting-operation', ownerId, targetId: binding.shareId,
        ...thingUniqueKeyFilter('agentReportingOperation', reportingDigest([binding.shareId, activeId])) } as any) : null;
      const postId = binding.crystal.coordinationPostId;
      let coordinationPost = null;
      const characterId = String(verified.character._id), subspaceId = binding.crystal.workspace.subspaceId;
      if (postId && isPrivateCoordinationPost(await things.findOne({ shareId: postId, ownerId: characterId, thingtime: 'post' }), subspaceId)) {
        await assertOwner();
        const read = await readCoordinationAsOwner(ownerViewer, postId);
        if (privateCoordinationProjection(read, postId, characterId, subspaceId)) coordinationPost = read.thing;
      }
      const postIds = input.postIds === undefined ? [] : input.postIds;
      if (!Array.isArray(postIds) || !postIds.every(ref)) return fail(400, 'postIds must be an array of exact post IDs of this task');
      const posts = [];
      for (const id of [...new Set(postIds)] as string[]) {
        await assertOwner();
        const post = await readTaskPost(things, verified.viewer, subspaceId, id);
        if (!post) return fail(404, 'That post is not a post of this task in its bound private subspace');
        posts.push(post);
      }
      return { ok: true as const, binding: safeBinding(binding), records, coordinationPost, posts,
        activeOperation: activeId ? { requestId: activeId, status: active?.crystal.status || 'unknown',
          createdIds: active?.crystal.createdIds || [], mutationAttempted: active?.crystal.mutationAttempted === true } : null };

    }
    if (input.operation === 'coordinate') return await coordinateReporting({ things, binding, filter, ownerId, ownerViewer, character: verified.character, viewer: verified.viewer, assertOwner, input });
    if (input.operation === 'upload') return await uploadTaskFile({ request, publicOrigin, owner, characterId: String(verified.character._id), assertOwner, input });
    if (input.operation === 'publish') return await publishTaskPost({ request, things, binding, ownerId, ownerViewer, viewer: verified.viewer, assertOwner, input });
    if (input.operation !== 'report') return fail(400, 'operation must be prepare, get, report, coordinate, upload or publish');
    if (!ref(input.requestId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId) ||
        !Object.prototype.hasOwnProperty.call(REPORT_ACTION_ROLES, input.actionName) || !input.inputs || typeof input.inputs !== 'object' || Array.isArray(input.inputs))
      return fail(400, 'A stable UUID requestId, reporting actionName and object inputs are required');
    const actionName = input.actionName as ReportAction;
    if (actionName === 'readOverview') return fail(409, 'Use get for independently authorized task record readback; this endpoint does not execute HTTP Actions');
    const actionId = binding.crystal.workspace.actions[actionName];
    if (!actionId) return fail(409, 'This saved workspace has no configured Action for that reporting operation');
    const receiptKey = reportingDigest([binding.shareId, input.requestId]);
    const receiptFilter = { thingtime: 'agent-reporting-operation', ownerId, ...thingUniqueKeyFilter('agentReportingOperation', receiptKey) };
    const digest = reportingDigest([actionName, input.inputs]);
    const prior = await things.findOne(receiptFilter as any);
    if (prior) return receiptResponse(prior, digest, binding);
    // A task-wide lock serializes different operations as well as duplicate
    // request IDs. No timeout takeover: an interrupted write is ambiguous.
    const locked = await things.updateOne({ ...filter, 'crystal.activeOperation': { $exists: false } } as any, { $set: { 'crystal.activeOperation': input.requestId } });
    if (!locked.modifiedCount) return fail(409, 'Another reporting operation is active or has an uncertain outcome; inspect its receipt before continuing');
    let receipt: any;
    let mutationAttempted = false;
    let touchedQuestions: string[] = [];
    try {
      binding = await things.findOne({ ...filter, 'crystal.activeOperation': input.requestId } as any);
      if (!binding) throw new ReportingError(409, 'Reporting task changed before execution');
      const raced = await things.findOne(receiptFilter as any);
      if (raced) { receipt = raced; return receiptResponse(raced, digest, binding); }
      receipt = { ...newThingDoc('agent-reporting-operation', { ownerId, targetId: binding.shareId,
        uniqueKeys: [thingUniqueKey('agentReportingOperation', receiptKey)], crystal: { requestId: input.requestId, digest, status: 'pending', actionName } }), storageClass: 'control' };
      try { await things.insertOne(receipt); } catch (error: any) { if (error?.code !== 11000) throw error; return receiptResponse(await things.findOne(receiptFilter as any), digest, binding); }
      const policy = reportingPolicy(things, binding, verified.character, owner.username, actionName, input.requestId, async ids => {
        mutationAttempted = true;
        await things.updateOne(receiptFilter as any, { $set: { 'crystal.mutationAttempted': true, 'crystal.createdIds': ids } });
      });
      const result = await runAction(verified.viewer, { action: actionId, inputs: input.inputs }, undefined, {
        assertAuthorized: async () => { await assertOwner(); await verifyBinding(binding, ownerId, ownerViewer); }, operationPolicy: policy
      });
      if (result.ok === false || result.status !== 'ok') {
        await things.updateOne(receiptFilter as any, { $set: { 'crystal.status': 'failed', 'crystal.noDataEffects': !mutationAttempted, updatedAt: new Date() } });
        return fail(result.ok === false ? result.status : 409, ('error' in result && result.error) || 'Saved reporting Action did not complete; this request will not be replayed');
      }
      // Read all new rows independently; do not trust a saved Action's return
      // value to nominate a foreign task or substitute a public artifact.
      const ids = policy.createdIds;
      const records = { ...binding.crystal.records };
      for (const id of ids) {
        const doc = await requirePrivateReference(String(verified.character._id), ownerViewer, id, 'data');
        for (const role of ['project', 'task', 'agent'] as const) if (doc.crystal?.schemaId === binding.crystal.workspace.schemas[role]) records[`${role}Id`] = id;
      }
      await assertOwner(); await verifyBinding(binding, ownerId, ownerViewer);
      await things.updateOne(filter as any, { $set: { 'crystal.records': records, updatedAt: new Date() } });
      binding.crystal.records = records;
      await things.updateOne(receiptFilter as any, { $set: { 'crystal.status': 'complete', 'crystal.result': { ids }, updatedAt: new Date() } });
      if (REPORT_ACTION_ROLES[actionName] === 'question') touchedQuestions = [...ids, ...policy.updatedIds];
      return { ok: true as const, binding: safeBinding(binding), receipt: { requestId: input.requestId, status: 'complete', result: { ids } } };
    } finally {
      // Release only complete operations or failures proven to precede every
      // data mutation. Ambiguous outcomes require explicit reconciliation.
      if (receipt) {
        const final = await things.findOne(receiptFilter as any);
        if (final?.crystal.status === 'complete' || (final?.crystal.status === 'failed' && final.crystal.noDataEffects === true)) await things.updateOne({ ...filter, 'crystal.activeOperation': input.requestId } as any, { $unset: { 'crystal.activeOperation': '' } });
      }
      // The report is saved and the task is free again. A push can take longer than
      // an agent waits for its answer, so the notification goes on after the reply.
      if (touchedQuestions.length) waitUntil(withGatewayWork(async () => {
        for (const id of touchedQuestions) await syncQuestionNotification(things, binding, verified.character, ownerId, id);
      }).catch(() => {}));
    }
  } catch (error) {
    if (error instanceof ReportingError) return fail(error.status, error.message);
    return fail(503, 'Private reporting could not complete; inspect the stable request receipt before retrying');
  }
}

/** An open question rings its owner once; one that is no longer open leaves the bell. */
async function syncQuestionNotification(things: any, binding: any, character: any, ownerId: string, questionId: string) {
  const readData = (id: string) => things.findOne({ shareId: id, ownerId: String(character._id), thingtime: 'data' });
  const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  try {
    const { taskId } = binding.crystal.records;
    const task = await readData(taskId);
    const taskTitle = text(task?.crystal?.title) || text(task?.crystal?.name);
    const readOpen = async () => {
      const { crystal } = await readData(questionId) || {};
      return crystal && isOpenQuestion({ status: text(crystal.status), answer: text(crystal.answer) }) ? crystal : null;
    };
    await emitQuestionNotification(questionId, async () => {
      const crystal = await readOpen();
      return crystal && {
        recipientId: ownerId,
        asker: { id: String(character._id), username: character.username, displayName: character.displayName },
        // The asker is often named after its task: do not say it twice.
        about: taskTitle === text(character.displayName) ? null : taskTitle,
        question: [...new Set([text(crystal.title) || text(crystal.name), text(crystal.body)])].filter(Boolean).join(' — '),
        href: `/p/${encodeURIComponent(binding.crystal.workspace.pages.taskDetail)}?taskId=${encodeURIComponent(taskId)}`
      };
    });
    if (!await readOpen()) await markQuestionNotificationRead(ownerId, questionId);
  } catch { /* The report is saved; its notification is best effort. */ }
}

function receiptResponse(receipt: any, digest: string, binding: any) {
  if (receipt.crystal.digest !== digest) return fail(409, 'This requestId belongs to a different immutable reporting payload');
  if (receipt.crystal.status !== 'complete') return fail(409, `Reporting operation is ${receipt.crystal.status}; it will not be replayed`);
  return { ok: true as const, binding: safeBinding(binding), receipt: { requestId: receipt.crystal.requestId, status: 'complete', result: receipt.crystal.result } };
}
const referenceIds = (workspace: ReportingWorkspace): string[] => [...new Set([...Object.values(workspace.pages), ...Object.values(workspace.schemas), ...Object.values(workspace.actions)])] as string[];
// Shared workspace grants can change while another task reads its references.
// Retry only reads with a proven ACL snapshot conflict. Stable access refusals
// remain refusals; no grant, Action, or receipt is replayed by this helper.
async function readReportingReference(viewer: Viewer, id: string, required?: { ownerId: string; kind?: string }) {
  const things = await getThingsCollection();
  const conflict = () => new ReportingError(409, 'Reporting reference access changed while it was being read; retry the same task request');
  const privateRefusal = () => new ReportingError(403, 'Reporting references must be exact, accessible, owner-private saved Things of the expected kind');
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const raw = await things.findOne({ shareId: id, ...(required ? { ownerId: required.ownerId } : {}) } as any);
      const revision = raw ? JSON.stringify([raw.ownerId, raw.aclGeneration, raw.aclRevision]) : null;
      if (required && (!raw || raw.appId || raw.targetId ||
          (required.kind && !raw.thingtime.includes(required.kind)) || !privateReportingAcl(await readAllThingAclEntries(raw)))) throw privateRefusal();
      const read = await getThing(viewer, id);
      if (read.ok === false && read.status === 404 && raw) {
        const current = await things.findOne({ shareId: id } as any, { projection: { ownerId: 1, aclGeneration: 1, aclBaseline: 1, aclBaselineVersion: 1, aclRevision: 1 } });
        if (current && current.ownerId === raw.ownerId &&
            JSON.stringify([current.ownerId, current.aclGeneration, current.aclRevision]) !== revision) {
          if (attempt < 2) continue;
          throw conflict();
        }
      }
      if (required && !read.ok) throw privateRefusal();
      return { raw, read };
    } catch (error) {
      if (!(error instanceof StorageMutationError) || error.status !== 409) throw error;
      if (attempt === 2) throw conflict();
    }
  }
  throw conflict();
}
async function readReportingThing(viewer: Viewer, id: string) {
  return (await readReportingReference(viewer, id)).read;
}
async function requirePrivateReference(ownerId: string, viewer: Viewer, id: string, kind?: string) {
  return (await readReportingReference(viewer, id, { ownerId, kind })).raw;
}
async function verifyWorkspace(ownerId: string, viewer: Viewer, workspace: ReportingWorkspace) {
  for (const id of Object.values(workspace.pages)) await requirePrivateReference(ownerId, viewer, id, 'webpage');
  for (const id of Object.values(workspace.schemas)) await requirePrivateReference(ownerId, viewer, id, 'schema');
  for (const id of Object.values(workspace.actions)) await requirePrivateReference(ownerId, viewer, id!, 'action');
}
async function requireLiveCharacter(binding: any, ownerId: string) {
  const character = await findUserById(binding.crystal.characterId);
  const identity = characterIdentity(character);
  if (!character || identity?.ownerId !== ownerId || identity.loginMode !== 'switch' || identity.disabled)
    throw new ReportingError(403, 'Task Character is disabled, revoked, or no longer owned by this account');
  return character;
}
async function verifyBinding(binding: any, ownerId: string, ownerViewer: Viewer) {
  const character = await requireLiveCharacter(binding, ownerId);
  const workspace: ReportingWorkspace = binding.crystal.workspace;
  const subspace = await findSubspaceById(workspace.subspaceId);
  if (!subspace || accessOf(subspace) !== 'private' || !canModerate(await membershipOf(workspace.subspaceId!, ownerId)) ||
      !isActiveMember(await membershipOf(workspace.subspaceId!, String(character._id)))) throw new ReportingError(403, 'Private coordination membership or administration was revoked');
  await verifyWorkspace(ownerId, ownerViewer, workspace);
  const viewer: Viewer = { id: String(character._id), username: character.username };
  for (const id of referenceIds(workspace)) if (!(await readReportingThing(viewer, id)).ok) throw new ReportingError(403, 'Task Character workspace access was revoked');
  if (binding.crystal.parent) {
    const parent = binding.crystal.parent;
    const parentBinding = await (await getThingsCollection()).findOne({ shareId: parent.bindingId, thingtime: 'agent-reporting-binding', ownerId } as any);
    if (!parentBinding?.crystal.prepared || parentBinding.crystal.characterId !== parent.characterId || parentBinding.crystal.records?.taskId !== parent.taskId ||
        parentBinding.crystal.records?.projectId !== parent.projectId || parent.projectCharacterId !== (parentBinding.crystal.parent?.projectCharacterId || parentBinding.crystal.characterId) || reportingDigest(parentBinding.crystal.workspaceRequest) !== reportingDigest(binding.crystal.workspaceRequest))
      throw new ReportingError(403, 'Parent task binding is no longer available in this private workspace');
    const parentCharacter = await requireLiveCharacter(parentBinding, ownerId);
    const projectCharacter = await requireLiveCharacter({ crystal: { characterId: parent.projectCharacterId } }, ownerId);
    await requirePrivateReference(String(projectCharacter._id), { id: String(projectCharacter._id), username: projectCharacter.username }, parent.projectId, 'data');
    if (!isActiveMember(await membershipOf(workspace.subspaceId!, String(projectCharacter._id)))) throw new ReportingError(403, 'Project Character membership was revoked');
    if (!isActiveMember(await membershipOf(workspace.subspaceId!, String(parentCharacter._id)))) throw new ReportingError(403, 'Parent task Character membership was revoked');
    for (const id of [parent.projectId, parent.taskId]) if (!(await readReportingThing(viewer, id)).ok) throw new ReportingError(403, 'Child task access to its exact parent roots was revoked');
  }
  return { character, viewer };
}
async function resolveReportingSubspace(viewer: Viewer, workspace: ReportingWorkspace) {
  if (workspace.subspaceId) return findSubspaceById(workspace.subspaceId);
  if (workspace.subspaceSlug) return findSubspaceBySlug(workspace.subspaceSlug);
  const page = requireOk(await listSubspaces(viewer, { mine: true, q: 'Thingtime Agents', limit: 50 }));
  const exact = page.subspaces.filter((entry: any) => entry.name === 'Thingtime Agents');
  if (exact.length !== 1 || page.nextCursor) throw new ReportingError(409, 'The existing private Thingtime Agents subspace could not be identified uniquely; pass its exact ID');
  return findSubspaceById(exact[0].id);
}

function reportingPolicy(things: any, binding: any, character: any, ownerUsername: string, actionName: ReportAction, requestId: string, onAttempt: (ids: string[]) => Promise<void> = async () => {}): ActionOperationPolicy & { createdIds: string[]; updatedIds: string[] } {
  const workspace: ReportingWorkspace = binding.crystal.workspace;
  const schemaIds = Object.values(workspace.schemas);
  const createdIds: string[] = [], updatedIds: string[] = [];
  const role = REPORT_ACTION_ROLES[actionName];
  const records = binding.crystal.records || {};
  const primaryUpdate = actionName === 'updateWorkItem' || actionName.startsWith('record');
  const creates = ['createProject', 'createTask', 'createAgent', 'addTodo', 'addProgress', 'askQuestion'].includes(actionName);
  return {
    createdIds,
    updatedIds,
    step: async op => { if (!['return', 'compute', 'fail', 'things.get', 'things.search', 'things.update', 'things.create'].includes(op)) throw new ReportingError(403, 'This operation is outside private reporting'); },
    create: async (schemaId, values, step) => {
      if (!creates || !role || schemaId !== workspace.schemas[role] || (['project', 'task', 'agent'].includes(role) && records[`${role}Id`])) throw new ReportingError(409, 'This task already has that reporting record or the Action creates the wrong schema');
      if (createdIds.length) throw new ReportingError(403, 'A reporting operation creates one relational record');
      const id = reportingUuid(`${binding.shareId}:${requestId}:${step}`);
      const crystal: Record<string, unknown> = { ...values };
      if (role !== 'project' && records.projectId) crystal.projectId = records.projectId;
      if (role !== 'project' && !records.projectId && crystal.projectId) throw new ReportingError(403, 'Reporting project must belong to this binding');
      if (role !== 'project' && role !== 'task') {
        if (!records.taskId) throw new ReportingError(409, 'Create the task before its child reporting records');
        crystal.taskId = binding.crystal.parent?.sharedTaskId || records.taskId; crystal.parentId = records.taskId;
      }
      if (['todo', 'progress', 'question'].includes(role!) && records.agentId) crystal.agentId = records.agentId;
      else if (crystal.agentId) throw new ReportingError(403, 'Reporting agent must belong to this binding');
      if (role === 'project' && (crystal.parentId || crystal.projectId || crystal.taskId)) throw new ReportingError(403, 'Project roots cannot refer to foreign reporting records');
      if (role === 'task' && !records.projectId && crystal.projectId) throw new ReportingError(403, 'Task project must belong to this reporting binding');
      if (role === 'task' && !binding.crystal.parent) delete crystal.taskId;
      if (role === 'task' && binding.crystal.parent) { crystal.parentId = binding.crystal.parent.taskId; crystal.taskId = binding.crystal.parent.sharedTaskId; }
      if (role === 'task' && crystal.parentId && crystal.parentId !== (binding.crystal.parent?.taskId || records.projectId)) throw new ReportingError(403, 'Task parent must belong to this reporting binding');
      createdIds.push(id);
      await onAttempt([...createdIds]);
      return { shareId: id, acl: ['tt:user', 'tt:custom', `tt:user/${ownerUsername}/write`], crystal };
    },
    access: async (id, operation) => {
      if (operation === 'delete') throw new ReportingError(403, 'Reporting cannot delete workspace records');
      const parentRoot = binding.crystal.parent && [binding.crystal.parent.projectId, binding.crystal.parent.taskId].includes(id);
      if (parentRoot && operation !== 'read') throw new ReportingError(403, 'Child reporting cannot update parent task or project roots');
      const expectedOwner = parentRoot ? (id === binding.crystal.parent.projectId ? binding.crystal.parent.projectCharacterId : binding.crystal.parent.characterId) : String(character._id);
      const doc = await requirePrivateReference(expectedOwner, { id: String(character._id), username: character.username }, id, 'data');
      if (!schemaIds.includes(doc.crystal?.schemaId)) throw new ReportingError(403, 'Reporting may access only this task Character’s private workspace records');
      if (operation === 'update' && (creates || (!primaryUpdate && (!role || doc.crystal.schemaId !== workspace.schemas[role])) || (primaryUpdate && !(['project', 'task', 'agent'] as const).some(key => workspace.schemas[key] === doc.crystal.schemaId)))) throw new ReportingError(403, 'This Action updates the wrong reporting role');
      if (operation === 'update' && (primaryUpdate || ['project', 'task', 'agent'].includes(role!)) && !Object.values(records).includes(id)) throw new ReportingError(403, 'This record is not bound to the task');
    },
    update: async (id, values) => {
      const doc = await things.findOne({ shareId: id, ownerId: String(character._id), thingtime: 'data' });
      for (const field of ['parentId', 'projectId', 'taskId', 'agentId', 'schema', 'schemaId'])
        if (Object.prototype.hasOwnProperty.call(values, field) && values[field] !== doc?.crystal?.[field]) throw new ReportingError(403, 'Reporting cannot reparent or relabel a workspace record');
      updatedIds.push(id);
      await onAttempt([...createdIds]);
    },
    search: async (schema, searchScope) => { if ((searchScope && searchScope !== 'own') || !schemaIds.includes(String(schema))) throw new ReportingError(403, 'Reporting search requires an exact workspace schema and own scope'); }
  };
}

/** Coordination follows the existing private-subspace contract. It never
 * changes subspace visibility; a later deliberate owner visibility change
 * retains its ordinary product semantics, and further reporting is refused. */
async function coordinateReporting(context: {
  things: any; binding: any; filter: any; ownerId: string; ownerViewer: Viewer; character: any; viewer: Viewer;
  assertOwner: () => Promise<void>; input: any;
}) {
  const { things, filter, ownerId, ownerViewer, character, viewer, assertOwner, input } = context;
  let binding = context.binding;
  if (!ref(input.requestId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId) ||
      !ref(input.title) || !ref(input.text) || !input.renderComponent || typeof input.renderComponent !== 'object' || Array.isArray(input.renderComponent))
    return fail(400, 'Coordination requires a stable UUID requestId, title, text and explicit renderComponent');
  const subspaceId = binding.crystal.workspace.subspaceId;
  const crystal = { type: 'text', title: input.title, text: input.text, subspaceId, renderComponent: input.renderComponent };
  const validated = validateThingtimeCrystal(['post'], crystal);
  if (validated.ok === false) return fail(validated.status, validated.error);
  if (input.renderComponent.id !== undefined) {
    if (!ref(input.renderComponent.id)) return fail(400, 'renderComponent.id must reference an accessible saved Component');
    const component = requireOk(await readReportingThing(viewer, input.renderComponent.id)).thing;
    if (!component.thingtime.includes('component') || !(await readReportingThing(ownerViewer, input.renderComponent.id)).ok)
      return fail(403, 'The task Character and owner require access to the saved render Component');
  }
  const digest = reportingDigest({ operation: 'coordinate', title: input.title, text: input.text, renderComponent: input.renderComponent });
  const receiptKey = reportingDigest([binding.shareId, input.requestId]);
  const receiptFilter = { thingtime: 'agent-reporting-operation', ownerId, targetId: binding.shareId, ...thingUniqueKeyFilter('agentReportingOperation', receiptKey) };
  const activeFilter = { ...filter, 'crystal.activeOperation': input.requestId };
  const pendingFilter = { ...receiptFilter, 'crystal.status': 'pending', 'crystal.digest': digest };
  const stablePostId = reportingUuid(`${binding.shareId}:coordination-post`);
  const postFilter = (id: string) => ({ shareId: id, ownerId: String(character._id), thingtime: 'post' });
  const releaseLock = () => things.updateOne(activeFilter, { $unset: { 'crystal.activeOperation': '' } });
  const confirmPost = async (postId: string, legacyReceipt?: any) => {
    await assertOwner(); await verifyBinding(binding, ownerId, ownerViewer);
    const saved = await things.findOne(postFilter(postId));
    const sameContent = (candidate: any) => ['type', 'title', 'text', 'subspaceId', 'renderComponent'].every(
      field => reportingDigest([candidate?.[field]]) === reportingDigest([validated.crystal[field]]));
    if (!isPrivateCoordinationPost(saved, subspaceId) || !sameContent(saved.crystal))
      throw new ReportingError(409, 'Saved coordination post does not match this request and private subspace');
    if (legacyReceipt && (!(saved.createdAt instanceof Date) || !(legacyReceipt.createdAt instanceof Date) ||
        saved.createdAt.getTime() < legacyReceipt.createdAt.getTime()))
      throw new ReportingError(409, 'Saved coordination post predates the pending request');
    if (attachmentModerationStatus(saved) === 'pending')
      throw new ReportingError(409, 'Coordination post is saved and waiting for text moderation; retry this same requestId and payload after release');
    if (attachmentModerationStatus(saved) === 'blocked')
      throw new ReportingError(409, 'Coordination post was blocked by text moderation');
    const [authorRead, ownerRead, anonymousRead] = await Promise.all([readReportingThing(viewer, postId), readCoordinationAsOwner(ownerViewer, postId), readReportingThing(null, postId)]);
    const exactPrivateProjection = (read: typeof ownerRead) => privateCoordinationProjection(read, postId, String(character._id), subspaceId) &&
      sameContent(read.thing.crystal);
    if (!exactPrivateProjection(authorRead) || !exactPrivateProjection(ownerRead) || anonymousRead.ok !== false || anonymousRead.status !== 404)
      throw new ReportingError(409, 'Private coordination post readback or audience verification failed');
    await assertOwner(); await verifyBinding(binding, ownerId, ownerViewer);
    // Keep the active request fenced until both the binding and receipt are
    // saved. A second verifier can only complete the same immutable request.
    if (legacyReceipt) await things.updateOne(pendingFilter, { $set: { 'crystal.coordinationWritten': true } });
    const bound = await things.updateOne(activeFilter, { $set: { 'crystal.coordinationPostId': postId, updatedAt: new Date() } });
    if (bound.matchedCount === 1)
      await things.updateOne(pendingFilter, { $set: { 'crystal.status': 'complete', 'crystal.result': { ids: [postId] }, updatedAt: new Date() } });
    const finalized = await things.findOne(receiptFilter);
    if (finalized?.crystal.status !== 'complete') throw new ReportingError(409, 'Coordination receipt changed before completion');
    await releaseLock();
    return receiptResponse(finalized, digest, await things.findOne(filter));
  };
  const existing = async (receipt: any) => {
    if (receipt.crystal.digest !== digest || receipt.crystal.actionName !== 'coordinate')
      return fail(409, 'This requestId belongs to a different immutable reporting payload');
    if (receipt.crystal.status === 'complete') {
      await releaseLock();
      return receiptResponse(receipt, digest, await things.findOne(filter));
    }
    const state = receipt.crystal;
    const [postId] = Array.isArray(state.createdIds) ? state.createdIds : [];
    if (state.status !== 'pending' || state.mutationAttempted !== true || state.createdIds?.length !== 1 ||
        binding.crystal.activeOperation !== input.requestId || postId !== (binding.crystal.coordinationPostId || stablePostId))
      return receiptResponse(receipt, digest, binding);
    // New requests always need a durable write marker. The one legacy case
    // without it is an initial create: its candidate must be the deterministic
    // first post, while the same request still holds the unbound task's lock.
    if (state.coordinationWritten !== true && !(postId === stablePostId &&
      !state.coordinationWrite && !binding.crystal.coordinationPostId))
      return receiptResponse(receipt, digest, binding);
    return confirmPost(postId, state.coordinationWritten === true ? undefined : receipt);
  };
  const prior = await things.findOne(receiptFilter as any);
  if (prior) return existing(prior);
  const locked = await things.updateOne({ ...filter, 'crystal.activeOperation': { $exists: false } } as any, { $set: { 'crystal.activeOperation': input.requestId } });
  if (!locked.modifiedCount) return fail(409, 'Another reporting operation is active or has an uncertain outcome; inspect its receipt before continuing');
  let receipt: any, insertedReceipt = false, attempted = false;
  try {
    binding = await things.findOne(activeFilter);
    if (!binding) throw new ReportingError(409, 'Reporting task changed before coordination');
    const raced = await things.findOne(receiptFilter as any);
    if (raced) { receipt = raced; return await existing(raced); }
    receipt = { ...newThingDoc('agent-reporting-operation', { ownerId, targetId: binding.shareId,
      uniqueKeys: [thingUniqueKey('agentReportingOperation', receiptKey)], crystal: { requestId: input.requestId, digest, status: 'pending', actionName: 'coordinate' } }), storageClass: 'control' };
    try { await things.insertOne(receipt); insertedReceipt = true; }
    catch (error: any) { if (error?.code !== 11000) throw error; return await existing(await things.findOne(receiptFilter)); }
    await assertOwner(); await verifyBinding(binding, ownerId, ownerViewer);
    const updating = !!binding.crystal.coordinationPostId;
    const postId = binding.crystal.coordinationPostId || stablePostId;
    if (updating && !isPrivateCoordinationPost(await things.findOne(postFilter(postId)), subspaceId))
      throw new ReportingError(403, 'Coordination post no longer belongs to this exact private task subspace');
    const markWritten = async (session?: any) => {
      const result = await things.updateOne(pendingFilter, { $set: { 'crystal.coordinationWritten': true } }, session ? { session } : {});
      if (result.matchedCount !== 1) throw new ReportingError(409, 'Coordination receipt changed before the write was recorded');
    };
    attempted = true;
    const marked = await things.updateOne(pendingFilter, { $set: { 'crystal.mutationAttempted': true, 'crystal.createdIds': [postId], 'crystal.coordinationWrite': updating ? 'update' : 'create' } });
    if (marked.matchedCount !== 1) throw new ReportingError(409, 'Coordination receipt changed before the write');
    const written = updating
      ? await updateThing(viewer, postId, { crystal })
      : await createThing(String(character._id), { shareId: postId, thingtime: ['post'], acl: ['tt:all'], crystal }, viewer, null, {
        afterInsert: (_post, session) => markWritten(session)
      });
    if (written.ok === false) attempted = false;
    requireOk(written);
    if (updating) await markWritten();
    return await confirmPost(postId);
  } catch (error) {
    if (!attempted && insertedReceipt) await things.updateOne(pendingFilter, { $set: { 'crystal.status': 'failed', 'crystal.noDataEffects': true } });
    if (error instanceof ReportingError) return fail(error.status, error.message);
    return fail(503, 'Coordination outcome is uncertain; inspect the stable reporting receipt before continuing');
  } finally {
    if (receipt) {
      const final = await things.findOne(receiptFilter as any);
      if (final?.crystal.status === 'complete' || final?.crystal.noDataEffects === true)
        await releaseLock();
    }
  }
}

/** Reserve one post file owned by the task Character and sign its exact parts.
 * The bytes go straight to private storage. Each signed PUT is short-lived and
 * accepts only the declared length and SHA-256, so it is no general credential. */
async function uploadTaskFile(context: { request: Request; publicOrigin: string; owner: any; characterId: string; assertOwner: () => Promise<void>; input: any }) {
  const { request, publicOrigin, owner, characterId, assertOwner, input } = context;
  if (!uuidV4(input.requestId)) return fail(400, 'A stable UUID requestId is required for each file');
  // Every Character starts without upload approval of its own. This closed
  // workflow follows the approval an administrator gave to the owning account.
  if (!userPublicUploadsEnabled(owner)) return fail(403, 'File and media uploads are awaiting admin approval for the owning account');
  const limit = await enforceRateLimit(request, 'attachments.start', `user:${owner._id}`, { failClosed: true });
  if (!limit.allowed) return fail(limit.unavailable ? 503 : 429, limit.unavailable ? 'Attachment service is temporarily unavailable' : 'Too many attachment requests');
  const started = await startAttachmentUpload(characterId, { requestId: input.requestId.toLowerCase(), filename: input.filename,
    contentType: input.contentType, sizeBytes: input.sizeBytes, purpose: 'post' });
  if (started.ok === false) return fail(started.status, started.error);
  const { id, ...plan } = started.upload as { id: string; state?: string };
  const upload = { uploadId: id, ...plan };
  if (input.parts === undefined || plan.state === 'ready') return { ok: true as const, upload, parts: [] };
  const signed = await signAttachmentUploadParts(characterId, { uploadId: id, parts: input.parts });
  if (signed.ok === false) return fail(signed.status, signed.error);
  await assertOwner();
  return { ok: true as const, upload, parts: signed.parts.map(part => ({ partNumber: part.partNumber, method: 'PUT',
    url: new URL(String(part.url), publicOrigin).href, headers: part.headers, expiresAt: part.expiresAt })) };
}

/** Exact author readback of one post of this task, or null when it is not one. */
async function readTaskPost(things: any, viewer: Viewer, subspaceId: string, postId: string) {
  const saved = await things.findOne({ shareId: postId, ownerId: viewer!.id, thingtime: 'post' });
  if (!saved || !isPrivateCoordinationPost(saved, subspaceId)) return null;
  const moderation = attachmentModerationStatus(saved) ?? null;
  if (moderation === 'blocked') throw new ReportingError(409, 'This task post was blocked by moderation');
  const [authorRead, anonymousRead] = await Promise.all([readReportingThing(viewer, postId), readReportingThing(null, postId)]);
  if (!privateCoordinationProjection(authorRead, postId, viewer!.id, subspaceId) || anonymousRead.ok !== false)
    throw new ReportingError(409, 'Private task post readback or audience verification failed');
  return { ...authorRead.thing, attachments: authorRead.post?.attachments || [], moderation };
}

/** One more ordinary post by the task Character in its bound private subspace.
 * The post ID derives from the binding and requestId, so a retry can only find
 * or create that one post. It needs no task lock and has no ambiguous outcome. */
async function publishTaskPost(context: { request: Request; things: any; binding: any; ownerId: string; ownerViewer: Viewer; viewer: Viewer; assertOwner: () => Promise<void>; input: any }) {
  const { request, things, binding, ownerId, ownerViewer, viewer, assertOwner, input } = context;
  const { title, text, richText, tags, attachments = [] } = input;
  if (!uuidV4(input.requestId) || !ref(title)) return fail(400, 'A stable UUID requestId and a title are required');
  if (!Array.isArray(attachments) || !attachments.every(entry => entry && typeof entry === 'object' && ref(entry.uploadId)))
    return fail(400, 'attachments must be a list of { uploadId, title?, description? } from earlier uploads of this task');
  const requestId = input.requestId.toLowerCase(), characterId = viewer!.id, subspaceId = binding.crystal.workspace.subspaceId;
  const postId = reportingUuid(`${binding.shareId}:post:${requestId}`);
  const digest = reportingDigest({ operation: 'publish', title, text, richText, tags, attachments });
  const receiptKey = reportingDigest([binding.shareId, requestId]);
  const receiptFilter = { thingtime: 'agent-reporting-operation', ownerId, targetId: binding.shareId, ...thingUniqueKeyFilter('agentReportingOperation', receiptKey) };
  const mismatch = () => new ReportingError(409, 'This requestId belongs to a different immutable reporting payload');
  const published = async () => {
    const post = await readTaskPost(things, viewer, subspaceId, postId);
    if (!post) return null;
    const recorded = await things.updateOne({ ...receiptFilter, 'crystal.digest': digest }, { $set: { 'crystal.status': 'complete', 'crystal.result': { ids: [postId] }, updatedAt: new Date() } });
    if (recorded.matchedCount !== 1) throw mismatch();
    return { ok: true as const, binding: safeBinding(binding), receipt: { requestId, status: 'complete', result: { ids: [postId] } }, post };
  };
  const prior = await things.findOne(receiptFilter);
  if (prior) {
    if (prior.crystal.digest !== digest) throw mismatch();
    const existing = await published();
    if (existing) return existing;
    if (prior.crystal.status === 'complete') return fail(409, 'This post was published and later removed; use a new requestId to publish again');
  }
  const create = async (): Promise<{ status: number; error: string } | null> => {
    const ids = attachments.map(entry => entry.uploadId.trim());
    if (ids.length) {
      const limit = await enforceRateLimit(request, 'attachments.complete', `user:${ownerId}`, { failClosed: true });
      if (!limit.allowed) return fail(limit.unavailable ? 503 : 429, 'Too many attachment requests');
    }
    // Every lookup is fenced to this Character, so another task's file is "not found".
    for (const uploadId of ids) {
      const completed = await completeAttachmentUpload(characterId, { uploadId });
      if (completed.ok === false) return fail(completed.status, `${completed.error} (${uploadId})`);
    }
    const inspected = await inspectReadyAttachmentsForPost(characterId, ids);
    if (inspected.ok === false) return inspected;
    for (const { uploadId, title: caption, description } of attachments) {
      if (caption === undefined && description === undefined) continue;
      const annotated = await annotateAttachment(characterId, { id: uploadId.trim(), title: caption, description }, { unboundPostOnly: true });
      if (annotated.ok === false) return annotated;
    }
    await assertOwner(); await verifyBinding(binding, ownerId, ownerViewer);
    if (!prior) {
      try { await things.insertOne({ ...newThingDoc('agent-reporting-operation', { ownerId, targetId: binding.shareId,
        uniqueKeys: [thingUniqueKey('agentReportingOperation', receiptKey)], crystal: { requestId, digest, status: 'pending', actionName: 'publish' } }), storageClass: 'control' }); }
      catch (error: any) {
        if (error?.code !== 11000) throw error;
        if ((await things.findOne(receiptFilter))?.crystal.digest !== digest) throw mismatch();
      }
    }
    const written = await createThing(characterId, { shareId: postId, thingtime: ['post'], acl: ['tt:all'], tags,
      crystal: { type: 'text', title, text, richText, subspaceId } }, viewer, null, {
      postAttachments: { hasAny: inspected.hasAny, hasVisual: inspected.hasVisual },
      ...(ids.length ? { afterInsert: createReadyAttachmentPostInsertHook(ids) } : {})
    });
    return written.ok === false ? written : null;
  };
  const failure = await create();
  // A concurrent call with the same requestId may have won the one write.
  return (failure && failure.status !== 409 ? null : await published()) ?? fail(failure?.status ?? 503, failure?.error ?? 'The post could not be read back; retry the same request');
}
