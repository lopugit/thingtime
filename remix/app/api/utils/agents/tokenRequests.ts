import { createHash, randomBytes, randomUUID } from 'node:crypto';

import {
  AGENT_REQUEST_CLAIM_STALE_MS,
  AGENT_REQUEST_PENDING_MS,
  AGENT_REQUEST_POLL_MS,
  AGENT_REQUEST_RESULT_MS,
  agentRequestHref,
  agentRequestNotificationPreview,
  agentRequestNotificationTitle,
  normalizeAgentTokenAsk,
  type AgentRequestCreateInput,
  type AgentRequestDecision,
  type AgentRequestKind,
  type AgentRequestStatus,
  type AgentTokenAsk,
  type PublicAgentRequest
} from './tokenRequestCore';
import { enablePatGetLinks, findLivePatForOwner, issuePatTokenString, mintPatToken, revokePatToken, toPublicPatToken, type PublicPatToken } from '../auth/patTokens';
import type { SessionDoc } from '../auth/sessions';
import { findUserByUsername, toPublicUser, type PublicUser } from '../auth/users';
import { getAuthOtpsCollection, getSessionsCollection } from '../mongodb/collections';
import { emitSystemNotification } from '../notifications/notifications';
import { grantThingAclEntries, removeThingAclEntries, tokenAclEntryFor, viewerOf } from '../things/things';
import { getLayerUrl } from '../http/getLayer';

// Agent requests are short-lived, server-only control intents. They reuse the
// home `authOtps` satellite exactly like credential-import intents: its unique
// `challenge` index keys the agent's poll secret (stored only as a SHA-256),
// its `userId` index lists one owner's requests, and its `expiresAt` TTL index
// removes every record after its window. No new collection or index exists,
// and generic Things routes can never read or write these records.

const KIND = 'agent-request-v1';
const challengeOf = (secretHash: string) => `${KIND}:${secretHash}`;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

export type AgentRequestDoc = {
  type: typeof KIND;
  challenge: string;
  requestId: string;
  userId: string;
  kind: AgentRequestKind;
  status: AgentRequestStatus;
  agent: { name: string | null; reason: string | null; userAgent: string | null };
  ask: AgentTokenAsk;
  createdAt: Date;
  expiresAt: Date;
  decidedAt?: Date;
  claimId?: string;
  grant?: { tokenId: string; mode: 'minted' | 'existing'; things: string[] };
  deliveredAt?: Date;
};

export const toPublicAgentRequest = (doc: AgentRequestDoc): PublicAgentRequest => ({
  id: doc.requestId,
  kind: doc.kind,
  status: doc.status,
  agent: { name: doc.agent?.name ?? null, reason: doc.agent?.reason ?? null, userAgent: doc.agent?.userAgent ?? null },
  ask: normalizeAgentTokenAsk(doc.ask),
  createdAt: new Date(doc.createdAt).toISOString(),
  expiresAt: new Date(doc.expiresAt).toISOString(),
  decidedAt: doc.decidedAt ? new Date(doc.decidedAt).toISOString() : null,
  grant: doc.grant ? { tokenId: doc.grant.tokenId, mode: doc.grant.mode, things: doc.grant.things } : null,
  delivered: !!doc.deliveredAt
});

const live = (doc: AgentRequestDoc | null, now = Date.now()): doc is AgentRequestDoc => !!doc && new Date(doc.expiresAt).getTime() > now;

/** The account an agent may ask: an ordinary, permanent, non-Character user. */
export const findAgentRequestTarget = async (username: string): Promise<PublicUser | null> => {
  const doc = await findUserByUsername(username);
  if (!doc) return null;
  const user = toPublicUser(doc);
  if (user.accountKind !== 'user' || user.temporary || user.isCharacter) return null;
  return user;
};

export type CreateAgentRequestResult = Fail | { ok: true; created: boolean; secret: string; doc: AgentRequestDoc };

/**
 * File one request and notify the owner on every device. The poll secret is
 * the request's identity: an agent that supplies its own secret can retry an
 * uncertain create and get the same request back (no second notification).
 */
export const createAgentTokenRequest = async (target: PublicUser, input: AgentRequestCreateInput, userAgent: string | null): Promise<CreateAgentRequestResult> => {
  const secret = input.secret ?? randomBytes(32).toString('base64url');
  const challenge = challengeOf(sha256(secret));
  const now = new Date();
  const doc: AgentRequestDoc = {
    type: KIND,
    challenge,
    requestId: randomUUID(),
    userId: target.id,
    kind: 'token',
    status: 'pending',
    agent: { name: input.name, reason: input.reason, userAgent: userAgent?.trim() || null },
    ask: input.ask,
    createdAt: now,
    expiresAt: new Date(now.getTime() + AGENT_REQUEST_PENDING_MS)
  };
  const collection = await getAuthOtpsCollection();
  try {
    await collection.insertOne(doc as any);
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
    const existing = (await collection.findOne({ type: KIND, challenge })) as AgentRequestDoc | null;
    if (!live(existing) || existing.userId !== target.id) return fail(409, 'That secret is already in use — send a new random secret');
    return { ok: true, created: false, secret, doc: existing };
  }
  // Delivery is best effort after the record exists (emitNotification never
  // throws and saves the bell row before any push/email attempt).
  void emitSystemNotification({
    recipientId: target.id,
    type: 'agent-request',
    title: agentRequestNotificationTitle,
    preview: agentRequestNotificationPreview(doc.agent.name, doc.agent.reason),
    href: agentRequestHref(doc.requestId),
    delivery: 'urgent'
  });
  return { ok: true, created: true, secret, doc };
};

const patSessionOf = async (userId: string, tokenId: string): Promise<SessionDoc | null> =>
  ((await (await getSessionsCollection()).findOne({ jti: tokenId, userId, purpose: 'pat' })) as SessionDoc | null) ?? null;

export type AgentRequestStatusResult =
  | Fail
  | {
      ok: true;
      requestId: string;
      kind: AgentRequestKind;
      status: 'pending' | 'approved' | 'denied';
      expiresAt: string;
      pollAfterMs?: number;
      token?: string | null;
      tokenType?: 'Bearer';
      tokenInfo?: PublicPatToken | null;
      tokenStatus?: PublicPatToken['status'] | 'missing';
      usage?: Record<string, string>;
    };

/** The agent's poll. Knowing the secret is the authorization; nothing else is read. */
export const agentTokenRequestStatus = async (secret: unknown, origin: string): Promise<AgentRequestStatusResult> => {
  if (typeof secret !== 'string' || !secret.trim()) return fail(400, 'secret is required — the one returned when you asked');
  const collection = await getAuthOtpsCollection();
  const doc = (await collection.findOne({ type: KIND, challenge: challengeOf(sha256(secret.trim())) })) as AgentRequestDoc | null;
  if (!live(doc)) return fail(404, 'Unknown or expired request — ask again');
  const base = { ok: true as const, requestId: doc.requestId, kind: doc.kind, expiresAt: new Date(doc.expiresAt).toISOString() };
  if (doc.status === 'pending' || doc.status === 'approving') return { ...base, status: 'pending', pollAfterMs: AGENT_REQUEST_POLL_MS };
  if (doc.status === 'denied' || !doc.grant) return { ...base, status: 'denied' };

  const session = await patSessionOf(doc.userId, doc.grant.tokenId);
  const info = session ? toPublicPatToken(session) : null;
  if (!session || info?.status !== 'active') {
    return { ...base, status: 'approved', token: null, tokenInfo: info, tokenStatus: info?.status ?? 'missing' };
  }
  const token = await issuePatTokenString(session);
  if (!token) return { ...base, status: 'approved', token: null, tokenInfo: info, tokenStatus: 'revoked' };
  await collection.updateOne({ type: KIND, challenge: doc.challenge, deliveredAt: { $exists: false } }, { $set: { deliveredAt: new Date() } });
  return {
    ...base,
    status: 'approved',
    token,
    tokenType: 'Bearer',
    tokenInfo: info,
    tokenStatus: 'active',
    usage: {
      whoAmI: getLayerUrl(origin, '/api/v1/tokens/self', { token }),
      listThings: getLayerUrl(origin, '/api/v1/things', { token }),
      createThing: getLayerUrl(origin, '/api/v1/things', { token, method: 'POST', body: { thingtime: ['data'], crystal: { note: 'hello from an agent' } } }),
      uploadFile: getLayerUrl(origin, '/api/v1/files/upload', { token, requestId: 'one-new-id-per-file', filename: 'hello.txt', text: 'hello from an agent' }),
      docs: `${origin}/api/docs`
    }
  };
};

/** The owner's view of their open and recently decided requests, newest first. */
export const listAgentRequests = async (userId: string, requestId?: string | null): Promise<PublicAgentRequest[]> => {
  const collection = await getAuthOtpsCollection();
  const docs = (await collection
    .find({ userId, type: KIND, expiresAt: { $gt: new Date() }, ...(requestId ? { requestId } : {}) })
    .toArray()) as unknown as AgentRequestDoc[];
  return docs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map(toPublicAgentRequest);
};

export type DecideAgentRequestResult = Fail | { ok: true; request: PublicAgentRequest; token: PublicPatToken | null; alreadyDecided: boolean };

const grantThings = async (user: PublicUser, tokenId: string, things: string[]): Promise<Fail | null> => {
  const viewer = viewerOf(user, null);
  const entry = tokenAclEntryFor(tokenId);
  const granted: string[] = [];
  for (const id of things) {
    const result = await grantThingAclEntries(viewer, id, [entry], { family: 'token' });
    if (result.ok === false) {
      // Leave no half-applied selection behind.
      for (const done of granted) await removeThingAclEntries(viewer, done, [entry], { family: 'token' }).catch(() => null);
      return fail(result.status, `Could not grant “${id}”: ${result.error}`);
    }
    granted.push(id);
  }
  return null;
};

/**
 * Approve (mint a token or hand over an existing one) or deny. An atomic
 * pending → approving claim serialises competing tabs/devices; any failure
 * releases the claim and undoes a freshly minted token, so a retry starts
 * clean. Retrying a decision that already landed returns it unchanged.
 */
export const decideAgentRequest = async (user: PublicUser, decision: AgentRequestDecision): Promise<DecideAgentRequestResult> => {
  const collection = await getAuthOtpsCollection();
  const doc = (await collection.findOne({ userId: user.id, type: KIND, requestId: decision.requestId })) as AgentRequestDoc | null;
  if (!live(doc)) return fail(404, 'This request expired or does not exist');
  if (doc.status === 'approved' || doc.status === 'denied') {
    const same = (doc.status === 'approved') === (decision.decision === 'approve');
    if (!same) return fail(409, `This request was already ${doc.status}`);
    const session = doc.grant ? await patSessionOf(user.id, doc.grant.tokenId) : null;
    return { ok: true, request: toPublicAgentRequest(doc), token: session ? toPublicPatToken(session) : null, alreadyDecided: true };
  }

  const now = new Date();
  const claimable = { _id: (doc as any)._id, $or: [{ status: 'pending' }, { status: 'approving', decidedAt: { $lt: new Date(now.getTime() - AGENT_REQUEST_CLAIM_STALE_MS) } }] };
  const resultExpiry = new Date(now.getTime() + AGENT_REQUEST_RESULT_MS);

  if (decision.decision === 'deny') {
    const denied = await collection.findOneAndUpdate(claimable, { $set: { status: 'denied', decidedAt: now, expiresAt: resultExpiry }, $unset: { claimId: '' } }, { returnDocument: 'after' });
    if (!denied) return fail(409, 'Someone is already answering this request — refresh');
    return { ok: true, request: toPublicAgentRequest(denied as unknown as AgentRequestDoc), token: null, alreadyDecided: false };
  }

  const claimId = randomUUID();
  const claim = await collection.updateOne(claimable, { $set: { status: 'approving', decidedAt: now, claimId } });
  if (!claim.modifiedCount) return fail(409, 'Someone is already answering this request — refresh');
  const release = () => collection.updateOne({ _id: (doc as any)._id, claimId }, { $set: { status: 'pending' }, $unset: { claimId: '', decidedAt: '' } });

  const { approval } = decision;
  let tokenId: string;
  let minted = false;
  if (approval.mode === 'existing') {
    const session = await findLivePatForOwner(user.id, approval.tokenId);
    if (!session) {
      await release();
      return fail(404, 'That token is not active — pick another or create a new one');
    }
    tokenId = session.jti;
  } else {
    const result = await mintPatToken(user.id, {
      name: approval.name ?? doc.agent?.name ?? 'Agent request',
      scopes: approval.scopes,
      expiresInMs: approval.expiresInMs,
      maxUses: approval.maxUses,
      onlyCreatedThings: approval.onlyCreatedThings,
      sandboxReads: approval.sandboxReads,
      visibility: approval.visibility,
      allowGet: true,
      createdVia: 'agent-request'
    });
    if (result.ok === false) {
      await release();
      return result;
    }
    tokenId = result.tokenInfo.id;
    minted = true;
  }

  const undo = async () => {
    if (minted) await revokePatToken(user.id, tokenId).catch(() => null);
    await release();
  };

  const grantFailure = await grantThings(user, tokenId, approval.things);
  if (grantFailure) {
    await undo();
    return grantFailure;
  }
  // Approving a GET-only agent with an existing token is consent to URL
  // delivery for that token; minted tokens carry the tick from birth.
  if (!minted && !(await enablePatGetLinks(user.id, tokenId))) {
    await undo();
    return fail(409, 'That token changed while approving — try again');
  }

  const approved = await collection.findOneAndUpdate(
    { _id: (doc as any)._id, claimId },
    { $set: { status: 'approved', grant: { tokenId, mode: minted ? 'minted' : 'existing', things: approval.things }, expiresAt: resultExpiry }, $unset: { claimId: '' } },
    { returnDocument: 'after' }
  );
  if (!approved) {
    if (minted) await revokePatToken(user.id, tokenId).catch(() => null);
    return fail(409, 'This request changed while approving — refresh');
  }
  const session = await patSessionOf(user.id, tokenId);
  return { ok: true, request: toPublicAgentRequest(approved as unknown as AgentRequestDoc), token: session ? toPublicPatToken(session) : null, alreadyDecided: false };
};
