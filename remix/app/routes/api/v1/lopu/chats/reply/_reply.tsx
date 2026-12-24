import { resolveOwnedChatGPTPlan } from '~/api/utils/ai/chatgptPlanAdmission';
import type { OwnedPlanAdmission } from '~/api/utils/ai/chatgptPlanAdmissionCore';
import { chatGPTPlanFailure, isChatGPTPlanProvider } from '~/api/utils/ai/chatgptPlanScope';
import { isLopuAccessActor, lopuAccessMode } from '~/api/utils/lopu/accessMode';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import type { ResolveActionActor } from '~/api/utils/actions/firstPartyActionHost';
import { LOPU_CONTINUE_PROMPT, continuationRequestId, lopuProviderManagement, LOPU_RECOVERABLE_STOPS, lopuRecoveryFailures } from '~/api/utils/lopu/continuationCore';
import { lopuPageReference, lopuPageReferences } from '~/utils/lopuPageContext';
import { accountTierAllowances } from '~/api/utils/subscriptions/tierAllowances';
import { checkTierAllowances, TIER_ALLOWANCE_CODE } from '~/api/utils/subscriptions/tierCatalog';
import { resolveLopuMedia } from '~/api/utils/lopu/chatMedia.server';
import { json, readJsonBody, requireJsonContentType } from '~/api/http';
import { lopuReferenceIds, resolveLopuThingReferences, lopuReferenceContext } from '~/api/utils/lopu/chatAttachments';
import { AI_TASK_MAX_REQUEST_BYTES } from '~/api/utils/lopu/backgroundTaskCore';
import { listAiModels, resolveLopuModelChoice } from '~/api/utils/ai/models';
import { isAiModelEffort } from '~/api/utils/ai/modelsCore';
import { LOPU_TEST_MODEL_ID } from '~/api/utils/ai/pricing';
import { getScopedActor, scopedActorLive, type ScopedActor } from '~/api/utils/auth/scopedUser';
import { LOPU_TURN_LIMIT_CODE } from '~/api/utils/lopu/accessCore';
import { sentTranscript, transcriptGuard } from '~/api/utils/lopu/transcriptCheck';
import { patScopeCovers } from '~/api/utils/auth/patScopes';
import { viewerOf } from '~/api/utils/things/things';
import { chatReach } from '~/api/utils/lopu/credentialReach';
import { assertLopuAccess, billingForProvider, lopuAccessResponse, resolveLopuBilling } from '~/api/utils/lopu/access';
import { debitLopuUsage } from '~/api/utils/lopu/accounting';
import { hasLopuChatProviderConfigured, lopuChatProviderMode, streamLopuChatTurn, type LopuVaultTurnProvider } from '~/api/utils/lopu/chat';
import type { LopuChatContext, LopuChatEvent, LopuChatTurnOutcome } from '~/api/utils/lopu/chatEvents';
import type { LopuApprovedAction } from '~/api/utils/lopu/chatTools';
import { parseLopuConfirmations, verifyLopuConfirmation, type LopuConfirmationInput } from '~/api/utils/lopu/confirmations';
import { getUserVaultProvider, userVaultConfigured } from '~/api/utils/lopu/userVault';
import { safeVaultId } from '~/api/utils/lopu/userVaultCore';
import { readLopuContinuation, createLopuNoteReader, createLopuChat, deleteLopuChat, getLopuChat, loadLopuHistory, persistLopuAssistantTurn, persistLopuUserTurn, updateLopuChat } from '~/api/utils/messenger/lopuChats';
import type { PublicChatMessage } from '~/api/utils/messenger/messenger';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import type { AiWorkflowModelChoice } from '~/api/utils/settings/prConflictResolverModelWaterfallCore';

// POST /api/v1/lopu/chats/reply — one streamed Lopu turn.
//
// Flow: session → fail-closed rate limit → validate the body → find the
// conversation → resolve the viewer's own provider (providerId, design note
// §1.3) → resolve the model choice against the catalog → create the
// conversation / persist overrides → load the history → persist the user turn
// → stream events as NDJSON → persist the assistant turn (ALWAYS, in a
// finally — a client that disconnects mid-reply still gets the transcript) →
// `done`. Tools run as the viewer inside streamLopuChatTurn; request/stream
// cancellation aborts the provider call.
//
// providerId: an explicit id must be one of the caller's Secure Vault
// provider connections (else 400, before anything is persisted) and becomes
// the chat's setting (null clears it); a stored id that no longer resolves is
// dropped and the turn runs on Thingtime's models. Vault turns count against
// the same lopu.chat bucket.
//
// confirmations: [{ key, token }] — the grants from Lopu's Confirm cards
// (design note §2.4). Each token is verified here (this user, this chat, this
// action key, unexpired) before the executor may run the destructive action
// it names; an invalid one is a 400 and nothing is persisted. The body is
// JSON-only (415 otherwise — the CSRF fence, before the rate limit is spent).

// Transport bound only (shared with the background-task wrapper): room for the
// 8k-character prompt, a 48 KB draft snapshot and tens of thousands of
// attachment/Thing ids. There is no attachment or Thing count ceiling.
const MAX_BODY_BYTES = AI_TASK_MAX_REQUEST_BYTES;
const MAX_TEXT_CHARS = 8000;
const MAX_REQUEST_ID_CHARS = 128;
const MAX_ROUTE_CHARS = 300;
const MAX_CONTEXT_BLOCKS_BYTES = 48 * 1024;
const MAX_CONTEXT_ID_CHARS = 128;
const HISTORY_TURNS = 40;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

type ReplyBody = {
  accessMode?: 'ask' | 'full';
  management?: 'client' | 'server';
  continueFromRequestId?: string;
  automaticContinuation?: boolean;
  attachmentIds: string[];
  thingIds: string[];
  chatId: string | null;
  text: string;
  requestId: string;
  model: string | null;
  effort: string | null;
  speed: string | null;
  // undefined = not sent (keep the chat's setting); null = run on Thingtime's
  // models and clear the chat's pinned provider; string = a vault provider id
  providerId: string | null | undefined;
  context: LopuChatContext | null;
  // grants from Confirm cards, verified against the user + chat before use
  confirmations: LopuConfirmationInput[];
};

type Validation = { ok: true; value: ReplyBody } | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const optionalToken = (value: unknown, max: number): string | null => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max && !/[\s$]/.test(trimmed) ? trimmed : null;
};

const parseContext = (raw: unknown): { ok: true; context: LopuChatContext | null } | { ok: false; error: string } => {
  if (raw === undefined || raw === null) return { ok: true, context: null };
  if (!isRecord(raw)) return { ok: false, error: 'context must be an object' };
  const context: LopuChatContext = {};
  if (raw.pages !== undefined) {
    // No count ceiling here: the account's tier allowance is checked once the
    // caller is known (lopuPagesPerMessage, Unlimited by default).
    if (!Array.isArray(raw.pages) || raw.pages.some(page => !lopuPageReference(page))) return { ok: false, error: 'context.pages must contain Thingtime page links' };
    context.pages = lopuPageReferences(raw.pages);
  }
  if (raw.route !== undefined && raw.route !== null) {
    if (typeof raw.route !== 'string' || raw.route.length > MAX_ROUTE_CHARS) return { ok: false, error: 'context.route must be a short path' };
    context.route = raw.route;
  }
  if (raw.viewport === 'mobile' || raw.viewport === 'desktop') context.viewport = raw.viewport;
  if (raw.selectedBlockId !== undefined && raw.selectedBlockId !== null) {
    const id = optionalToken(raw.selectedBlockId, 64);
    if (!id) return { ok: false, error: 'context.selectedBlockId must be a block id' };
    context.selectedBlockId = id;
  }
  if (raw.page !== undefined && raw.page !== null) {
    if (!isRecord(raw.page)) return { ok: false, error: 'context.page must be an object' };
    const page: NonNullable<LopuChatContext['page']> = {};
    for (const field of ['dirty', 'ready'] as const) {
      if (raw.page[field] !== undefined && typeof raw.page[field] !== 'boolean') return { ok: false, error: `context.page.${field} must be a boolean` };
      if (typeof raw.page[field] === 'boolean') page[field] = raw.page[field];
    }
    if (raw.page.id !== undefined && raw.page.id !== null) {
      const id = optionalToken(raw.page.id, MAX_CONTEXT_ID_CHARS);
      if (!id) return { ok: false, error: 'context.page.id must be a webpage id' };
      page.id = id;
    }
    if (raw.page.source === 'user' || raw.page.source === 'system') page.source = raw.page.source;
    if (typeof raw.page.pageKey === 'string' && raw.page.pageKey.length <= MAX_CONTEXT_ID_CHARS) page.pageKey = raw.page.pageKey;
    if (typeof raw.page.siteRoute === 'string' && raw.page.siteRoute.length <= MAX_ROUTE_CHARS) page.siteRoute = raw.page.siteRoute;
    if (typeof raw.page.name === 'string' && raw.page.name.length <= 120) page.name = raw.page.name;
    if (typeof raw.page.updatedAt === 'string' && !Number.isNaN(new Date(raw.page.updatedAt).getTime())) page.updatedAt = raw.page.updatedAt;
    if (raw.page.blocks !== undefined && raw.page.blocks !== null) {
      if (!Array.isArray(raw.page.blocks)) return { ok: false, error: 'context.page.blocks must be a list of blocks' };
      let serialized = '';
      try {
        serialized = JSON.stringify(raw.page.blocks) || '';
      } catch {
        return { ok: false, error: 'context.page.blocks must be JSON-serialisable' };
      }
      if (serialized.length > MAX_CONTEXT_BLOCKS_BYTES) return { ok: false, error: `context.page.blocks is too large (max ${MAX_CONTEXT_BLOCKS_BYTES} bytes)` };
      page.blocks = raw.page.blocks as NonNullable<LopuChatContext['page']>['blocks'];
    }
    context.page = page;
  }
  return { ok: true, context };
};

const parseBody = (body: unknown): Validation => {
  if (!isRecord(body)) return { ok: false, error: 'Send a JSON body with text and requestId' };
  let attachmentIds: string[], thingIds: string[];
  try { attachmentIds = lopuReferenceIds(body.attachmentIds); thingIds = lopuReferenceIds(body.thingIds); }
  catch (error) { return { ok: false, error: (error as Error).message }; }
  if (body.accessMode !== undefined && body.accessMode !== 'ask' && body.accessMode !== 'full') return { ok: false, error: 'accessMode must be ask or full.' };
  if (body.management !== undefined && body.management !== 'client' && body.management !== 'server') return { ok: false, error: 'management must be client or server.' };
  const continuation = typeof body.continueFromRequestId === 'string' ? body.continueFromRequestId : undefined;
  if (body.continueFromRequestId !== undefined && !continuation) return { ok: false, error: 'Invalid continuation request.' };
  if (continuation !== undefined && (typeof continuation !== 'string' || !REQUEST_ID_PATTERN.test(continuation))) return { ok: false, error: 'Invalid continuation request.' };
  const text = continuation ? LOPU_CONTINUE_PROMPT : typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return { ok: false, error: 'Say something first' };
  if (Array.from(text).length > MAX_TEXT_CHARS) return { ok: false, error: `Messages to Lopu cap at ${MAX_TEXT_CHARS} characters` };
  const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
  // `note:` ids belong to notes on a running reply; only the tasks route writes those.
  if (!requestId || requestId.length > MAX_REQUEST_ID_CHARS || !REQUEST_ID_PATTERN.test(requestId) || requestId.startsWith('note:')) {
    return { ok: false, error: 'requestId must be a client-generated id (letters, digits, - _ . :)' };
  }
  const chatId = body.chatId === undefined || body.chatId === null || body.chatId === '' ? null : optionalToken(body.chatId, MAX_CONTEXT_ID_CHARS);
  if (body.chatId !== undefined && body.chatId !== null && body.chatId !== '' && !chatId) return { ok: false, error: 'chatId must be a chat id' };
  for (const key of ['model', 'effort', 'speed'] as const) {
    const value = body[key];
    if (value !== undefined && value !== null && value !== '' && (typeof value !== 'string' || value.length > 128)) {
      return { ok: false, error: `${key} must be a string` };
    }
  }
  let providerId: string | null | undefined;
  if (body.providerId === undefined) providerId = undefined;
  else if (body.providerId === null || body.providerId === '') providerId = null;
  else {
    const id = typeof body.providerId === 'string' ? safeVaultId(body.providerId) : null;
    if (!id) return { ok: false, error: 'providerId must be one of your Secure Vault provider ids' };
    providerId = id;
  }
  const context = parseContext(body.context);
  if (context.ok === false) return context;
  const confirmations = parseLopuConfirmations(body.confirmations);
  if (confirmations.ok === false) return confirmations;
  if (continuation && (attachmentIds.length || thingIds.length || confirmations.confirmations.length || context.context?.page?.blocks)) return { ok: false, error: 'Continuations use saved progress without attachments, confirmations or draft snapshots.' };
  if (confirmations.confirmations.length && !chatId) return { ok: false, error: 'Confirmations belong to an existing conversation — send its chatId' };
  return {
    ok: true,
    value: {
      attachmentIds, thingIds,
      ...(body.accessMode ? { accessMode: body.accessMode as 'ask' | 'full' } : {}),
      ...(body.management ? { management: body.management as 'client' | 'server' } : {}),
      ...(continuation ? { continueFromRequestId: continuation, automaticContinuation: body.automaticContinuation === true } : {}),
      chatId,
      text,
      requestId,
      model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : null,
      effort: typeof body.effort === 'string' && body.effort.trim() ? body.effort.trim() : null,
      speed: typeof body.speed === 'string' && body.speed.trim() ? body.speed.trim() : null,
      providerId,
      context: context.context,
      confirmations: confirmations.confirmations
    }
  };
};

export const LOPU_CONFIRMATION_INVALID_ERROR = 'That confirmation is no longer valid — ask Lopu again and press Confirm afresh';

// A conversation title from the first message: first line, tidy, ≤ 60 chars.
export const titleFromMessage = (text: string): string => {
  const line = text.split(/\r?\n/).find((entry) => entry.trim()) || '';
  const tidy = line.replace(/\s+/g, ' ').replace(/[`*_#>]+/g, '').trim();
  if (!tidy) return 'Lopu';
  if (tidy.length <= 60) return tidy.replace(/[.,;:!?]+$/, '') || 'Lopu';
  const cut = tidy.slice(0, 60);
  const atSpace = cut.lastIndexOf(' ');
  return `${(atSpace > 24 ? cut.slice(0, atSpace) : cut).replace(/[.,;:!?]+$/, '')}…`;
};

const interruptedNote = (outcome: LopuChatTurnOutcome | null): string => {
  if (!outcome) return 'Lopu’s reply was interrupted before it started — ask again in a moment.';
  const text = outcome.text.trim();
  if (outcome.stopReason === 'checkpoint') return text || 'Progress saved. Continuing…';
  if (outcome.stopReason === 'aborted') return text ? `${text}\n\n_(reply stopped)_` : 'Lopu’s reply was stopped before it started.';
  if (outcome.stopReason === 'error') return text ? `${text}\n\n_(reply interrupted — try again)_` : 'Lopu lost the thread before replying — try again.';
  return text || 'Lopu went quiet for a moment — ask again in a little while.';
};

export const action = async ({ request }: { request: Request }) => {
  const actor = await getScopedActor(request, 'lopu.chat');
  return replyAsUser(request, actor?.user ?? null, { actor });
};

// Internal entry point for an explicitly requested recording handoff. The
// public action always authenticates above; no caller-supplied user is accepted.
// `actor` is null for a turn of the owner's own.
export const replyAsUser = async (request: Request, user: ScopedActor['user'] | null, execution: { actor: ScopedActor | null; scheduled?: boolean; resolveActionActor?: ResolveActionActor; recording?: { jobId: string; transcript: string } }) => {
  if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, { status: 405 });
  if (request.headers.get('X-Thingtime-Device-Inference') === '1') return json({ ok: false, error: 'Open this conversation on the device that owns its connection.' }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
  if (!user) return json({ ok: false, error: 'Sign in to talk to Lopu' }, { status: 401 });
  if (user.temporary) return json({ ok: false, error: 'Create an account to chat with Lopu — conversations are saved to your account' }, { status: 403 });
  const unsupported = requireJsonContentType(request);
  if (unsupported) return unsupported;

  const limit = await enforceRateLimit(request, 'lopu.chat', `user:${user.id}`, { failClosed: true });
  if (!limit.allowed) {
    return json(
      { ok: false, error: limit.unavailable ? 'Lopu cannot check its rate limit right now — try again shortly' : 'Lopu needs a breather — try again in a few minutes 🦄', ...(limit.unavailable ? {} : { code: LOPU_TURN_LIMIT_CODE }) },
      rateLimitedResponseInit(limit)
    );
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  const parsed = parseBody(body);
  if (parsed.ok === false) return json({ ok: false, error: parsed.error }, { status: 400 });
  const input = parsed.value;
  if (input.accessMode !== undefined && (input.chatId || input.continueFromRequestId)) return json({ ok: false, error: 'Change existing chat access through chat settings.' }, { status: 400 });
  const resolveActionActor = execution.resolveActionActor ?? (() => getCurrentUser(request));
  if (input.accessMode !== undefined && !isLopuAccessActor(await resolveActionActor(), user.id)) return json({ ok: false, error: 'Change chat access from your first-party account session' }, { status: 403 });
  // A token or connected app keeps its own scopes and limits in the whole reply.
  const actor = execution.actor;
  const pat = actor && actor.kind !== 'account' ? actor.pat : null, writer = actor?.writer;
  const credential = actor && pat ? { writer: actor.writer!, scopes: pat.scopes, live: () => scopedActorLive(request, actor, 'lopu.chat') } : undefined;
  const viewer = { ...viewerOf(user, pat)!, username: user.username };
  if (pat && input.attachmentIds.length) return json({ ok: false, error: 'Files need the owner’s full session.' }, { status: 403 });
  if (pat && input.thingIds.length && !patScopeCovers(pat.scopes, 'things.read')) return json({ ok: false, error: 'Attached Things need the things.read permission.' }, { status: 403 });
  const outside = actor && input.chatId ? await chatReach(actor, input.chatId) : null;
  if (outside) return json({ ok: false, error: outside.error }, { status: outside.status });
  let previousRecoveryFailures = 0;
  if (input.continueFromRequestId) {
    if (!input.chatId) return json({ ok: false, error: 'A continuation requires its conversation.' }, { status: 400 });
    const continuation = await readLopuContinuation(user.id, input.chatId, input.continueFromRequestId, input.automaticContinuation === true, writer);
    if (continuation.ok === false) return json({ ok: false, error: continuation.error }, { status: continuation.status });
    if (input.automaticContinuation === true) previousRecoveryFailures = lopuRecoveryFailures(continuation.meta.recoveryFailures);
    const expectedRequestId = await continuationRequestId(input.chatId, input.continueFromRequestId);
    if (input.requestId !== expectedRequestId) return json({ ok: false, error: 'Use the continuation request id for this saved checkpoint.' }, { status: 400 });
  }

  // The account's tier allowances (every built-in tier is Unlimited; admins can
  // set numbers per tier or account). Checked before any reference read,
  // conversation creation or billed turn.
  const allowances = await accountTierAllowances(user);
  const overAllowance = checkTierAllowances(allowances, {
    lopuFilesPerMessage: input.attachmentIds.length,
    lopuThingsPerMessage: input.thingIds.length,
    lopuPagesPerMessage: input.context?.pages?.length ?? 0
  });
  if (overAllowance) return json({ ok: false, error: overAllowance.error, code: TIER_ALLOWANCE_CODE, allowance: overAllowance.field }, { status: 403 });

  // Reject inaccessible references before creating a conversation or reserving
  // a billed turn. Store stable links alongside the user's original prompt.
  let references: Awaited<ReturnType<typeof resolveLopuThingReferences>>;
  try { references = await resolveLopuThingReferences(viewer, input.thingIds); }
  catch { return json({ ok: false, error: 'One or more attached Things are unavailable.' }, { status: 400 }); }
  // Persisted after the prompt without counting against its character cap.
  const thingLinks = input.thingIds.length ? `\n\nAttached Things:\n${input.thingIds.map(id => `/thing/${id}`).join('\n')}` : '';
  const linkedReferences = thingLinks + (input.context?.pages?.length ? `\n\nAttached pages:\n${input.context.pages.map(page => `${page.title}: ${page.url}`).join('\n')}` : '');

  // --- conversation -----------------------------------------------------
  let chatId = input.chatId;
  let settings: { model: string | null; effort: string | null; speed: string | null; providerId: string | null } = { model: null, effort: null, speed: null, providerId: null };
  if (chatId) {
    const existing = await getLopuChat(user.id, chatId);
    if (existing.ok === false) return json({ ok: false, error: existing.error }, { status: existing.status });
    settings = { model: existing.settings.model, effort: existing.settings.effort, speed: existing.settings.speed, providerId: existing.settings.providerId ?? null };
  }

  // --- confirmations (design note §2.4) --------------------------------------
  // every grant must be this user's, for this chat, for exactly the key the
  // client names, and unexpired — anything else is a 400 before persistence
  const approved: LopuApprovedAction[] = [];
  for (const entry of input.confirmations) {
    const action = chatId ? await verifyLopuConfirmation(entry.token, { userId: user.id, chatId, key: entry.key }) : null;
    if (!action) return json({ ok: false, error: LOPU_CONFIRMATION_INVALID_ERROR }, { status: 400 });
    approved.push(action);
  }

  // --- the viewer's own provider (design note §1.3) -------------------------
  // An explicit providerId is strict: it must resolve to one of the caller's
  // own vault connections (else 400, nothing persisted yet) and it becomes
  // the chat's setting; null clears it. A stored providerId is lenient — a
  // connection deleted from the vault since (or a vault that is no longer
  // configured) is dropped and the turn runs on Thingtime's models.
  const providerExplicit = input.providerId !== undefined;
  const wantedProviderId = providerExplicit ? input.providerId : settings.providerId;
  let vaultProvider: LopuVaultTurnProvider | null = null;
  let ownedPlan: OwnedPlanAdmission | null = null;
  let clearStoredProvider = false;
  if (wantedProviderId) {
    if (isChatGPTPlanProvider(wantedProviderId)) {
      try {
        const resolved = await resolveOwnedChatGPTPlan(request, user.id, wantedProviderId, execution.resolveActionActor);
        ownedPlan = resolved.admission;
        input.management = lopuProviderManagement(input.management, resolved.provider.id);
        vaultProvider = { ...resolved.provider, effort: null, requestedModel: null };
      } catch (error) {
        // A saved plan pin is strict too: losing a runtime must never spend API credits.
        return json({ ok: false, ...chatGPTPlanFailure(error) }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
      }
    } else if (!userVaultConfigured()) {
      if (providerExplicit) return json({ ok: false, error: 'Secure Vault is not configured on this server — pick a Thingtime model instead' }, { status: 400 });
      clearStoredProvider = true;
    } else {
      try {
        const resolved = await getUserVaultProvider(user.id, wantedProviderId);
        vaultProvider = { ...resolved, effort: null, requestedModel: null };
      } catch (error: any) {
        if (providerExplicit) return json({ ok: false, error: String(error?.message || 'Selected AI provider was not found.') }, { status: 400 });
        clearStoredProvider = true;
      }
    }
  }

  // --- the access gate (verified-access design note §1) --------------------
  // BEFORE any provider call and before anything is persisted: a guest or an
  // unverified account is a 403 (LOPU_UNVERIFIED), an exhausted balance on
  // Thingtime's keys a 402 (LOPU_NO_CREDITS). A vault turn bills the viewer
  // (byo); the canned fallback is free; the test provider bills like the
  // server keys so accounting is observable end to end.
  // A billed turn also takes an in-flight slot on the account (`reserve`):
  // the balance below was read seconds before the debit lands, so without it
  // every concurrent reply spends the same last credit. The slot is released
  // in the finally below (early return or throw) or once the stream has
  // finished accounting for the turn.
  const expectedBilling = resolveLopuBilling({ vault: !!vaultProvider, mode: lopuChatProviderMode(), configured: hasLopuChatProviderConfigured() });
  const access = await assertLopuAccess(user, { billing: expectedBilling, reserve: true, ownedPlan });
  if (access.ok === false) return lopuAccessResponse(access);
  let released = false;
  const releaseTurn = async () => {
    if (released || !access.release) return;
    released = true;
    await access.release().catch(() => null);
  };
  // set once the stream owns the slot, so the finally below stops releasing it
  let streaming = false;

  try {
    // --- model choice -------------------------------------------------------
    const catalog = await listAiModels({ id: user.id });
    const overrides = !!(input.model || input.effort || input.speed);
    // a chat with no stored effort/speed inherits the admin defaults (the
    // resolver's `undefined` branch); a stored null must not read as "the
    // provider's own default", which is spelled 'default' on the wire
    const requested = { model: input.model ?? settings.model, effort: input.effort ?? settings.effort ?? undefined, speed: input.speed ?? settings.speed ?? undefined };
    let choice: AiWorkflowModelChoice | null = null;
    if (catalog.models.length) {
      // explicit overrides are strict (a bad model is a 400); stored settings
      // are lenient (an admin may have disabled the chat's model since), and so
      // is everything on a vault turn — the connection's own model runs it
      const resolved = resolveLopuModelChoice(requested, catalog.models, { defaults: catalog.defaults, lenient: !overrides || !!vaultProvider });
      if (resolved.ok === false) {
        if (overrides) return json({ ok: false, error: resolved.error }, { status: 400 });
      } else if (catalog.defaults.model || resolved.available) {
        choice = resolved.choice;
      }
    }
    if (vaultProvider) {
      // Keep the chat preference; the provider boundary normalizes effective
      // effort against the resolved saved model's catalog. The model is the
      // connection's own, or the requested one for a connection saved without
      vaultProvider.effort = isAiModelEffort(requested.effort) ? requested.effort : (choice?.effort ?? null);
      vaultProvider.requestedModel = requested.model;
    }

    let createdHere = false;
    if (!chatId) {
      const created = await createLopuChat(user.id, {
        title: titleFromMessage(input.text),
        accessMode: lopuAccessMode(input.accessMode),
        ...(input.management ? { management: input.management } : {}),
        ...(choice ? { model: choice.model, effort: choice.effort, speed: choice.speed } : {}),
        ...(providerExplicit && vaultProvider ? { providerId: vaultProvider.id } : {})
      }, undefined, ownedPlan, writer);
      if (created.ok === false) return json({ ok: false, error: created.error }, { status: created.status });
      chatId = created.chat.id;
      createdHere = true;
    } else {
      // a per-turn override becomes the conversation's setting (best effort —
      // the turn itself already carries the resolved choice); an explicit
      // providerId (or null) does too, and a stored connection that no longer
      // resolves is cleared so the picker stops showing it
      const patch: { management?: 'client' | 'server'; model?: string; effort?: string | null; speed?: string; providerId?: string | null } = {};
      if (input.management) patch.management = input.management;
      if (overrides && choice) Object.assign(patch, { model: choice.model, effort: choice.effort, speed: choice.speed });
      if (providerExplicit) patch.providerId = vaultProvider?.id ?? null;
      else if (clearStoredProvider) patch.providerId = null;
      if (Object.keys(patch).length) {
        if (ownedPlan && providerExplicit) {
          // A newly selected plan must be pinned before inference. Do not
          // present a successful turn while silently retaining another provider.
          try {
            const updated = await updateLopuChat(user.id, chatId, patch, ownedPlan);
            if (updated.ok === false) return json({ ok: false, error: updated.error }, { status: updated.status });
          } catch {
            return json({ ok: false, error: 'Could not save the selected ChatGPT plan. Try again.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
          }
        } else await updateLopuChat(user.id, chatId, patch, ownedPlan).catch(() => null);
      }
    }

    // --- history + the user turn ------------------------------------------
    const loaded = await loadLopuHistory(user.id, chatId, { limit: HISTORY_TURNS, recalledFiles: allowances.lopuRecalledFiles, writer, viewer });
    const history = loaded.ok === false ? [] : loaded.history;
    // The chat itself names the recording that was sent in it.
    const recordingJobId = execution.recording?.jobId ?? (loaded.ok ? loaded.recordingJobId : undefined);
    const transcript = recordingJobId ? transcriptGuard(user.id, recordingJobId) : undefined;
    if (transcript && references.length) references = await transcript.read(() => resolveLopuThingReferences(viewer, input.thingIds));

    // a conversation created by THIS request must not outlive a first turn
    // that failed to persist (an empty, titled chat would surface on reload)
    const discardCreated = async () => {
      if (createdHere && chatId) await deleteLopuChat(user.id, chatId).catch(() => null);
    };
    let userTurn: Awaited<ReturnType<typeof persistLopuUserTurn>>;
    try {
      userTurn = await persistLopuUserTurn(user.id, { chatId, requestId: input.requestId, text: input.text, ...(linkedReferences ? { references: linkedReferences } : {}), attachmentIds: input.attachmentIds, unread: execution.scheduled, continuation: !!input.continueFromRequestId, ...(execution.recording ? { recordingJobId: execution.recording.jobId } : {}), writer });
    } catch (error) {
      await discardCreated();
      throw error;
    }
    if (userTurn.ok === false) {
      await discardCreated();
      return json({ ok: false, error: userTurn.error }, { status: userTurn.status });
    }
    if (userTurn.existing) return json({ ok: false, error: 'A message with this requestId already exists — send a fresh message' }, { status: 409 });
    const userMessageId = userTurn.message.id;

    // --- the stream -----------------------------------------------------------
    const startedAt = Date.now();
    const abort = new AbortController();
    const requestSignal = (request as Request & { signal?: AbortSignal }).signal;
    if (requestSignal) {
      if (requestSignal.aborted) abort.abort();
      else requestSignal.addEventListener('abort', () => abort.abort(), { once: true });
    }
    const encoder = new TextEncoder();
    const persistedChatId = chatId;

    const stream = new ReadableStream({
      async start(controller) {
        let closed = false;
        const pendingTools = new Set<string>();
        let awaitingConfirmation = false;
        const send = (event: LopuChatEvent) => {
          if ((event.type === 'meta' || event.type === 'accepted') && input.continueFromRequestId) event = { ...event, continuation: true };
          if (event.type === 'tool_use' || event.type === 'tool_use_start') pendingTools.add(event.id);
          if (event.type === 'tool_result') { pendingTools.delete(event.id); awaitingConfirmation ||= event.needsConfirmation === true; }
          if (event.type === 'confirm') awaitingConfirmation = true;
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
          } catch {
            closed = true;
          }
        };

        let renewing = false;
        const leaseHeartbeat = access.renew ? setInterval(async () => {
          if (renewing) return;
          renewing = true;
          try { await access.renew?.(); }
          catch { abort.abort(); }
          finally { renewing = false; }
        }, 30_000) : null;
        let outcome: LopuChatTurnOutcome | null = null;
        // The user turn is saved: say so before attachments load or a model
        // starts thinking (a high-effort model can be silent for minutes), so
        // the client binds the conversation and the background task its chat.
        send({ type: 'accepted', chatId: persistedChatId, userMessageId, requestId: input.requestId });
        try {
          const attachedContent = await resolveLopuMedia(user.id, pat ? [] : [...input.attachmentIds, ...references.filter(ref => typeof ref.crystal === "object" && ref.crystal && "contentType" in ref.crystal).map(ref => ref.id), ...(loaded.ok ? loaded.attachmentIds ?? [] : [])], abort.signal);
          const generator = streamLopuChatTurn({
            readNotes: createLopuNoteReader(user.id, persistedChatId, input.requestId, writer, viewer),
            readOnly: execution.scheduled,
            resolveActionActor: execution.scheduled ? undefined : resolveActionActor,
            readAccessMode: async () => {
              const actor = await resolveActionActor();
              if (!actor || actor.id !== user.id || actor.temporary || actor.accountKind !== 'user') return 'ask';
              const current = await getLopuChat(user.id, persistedChatId);
              if (current.ok === false) throw new Error('This chat is no longer available');
              return lopuAccessMode(current.settings.accessMode);
            },
            viewer,
            credential,
            chatId: persistedChatId,
            userMessageId,
            requestId: input.requestId,
            text: input.text + (execution.recording ? sentTranscript(execution.recording.transcript) : '') + lopuReferenceContext(references) + attachedContent.text,
            media: attachedContent.media,
            history,
            readReferences: loaded.ok ? loaded.readReferences : undefined,
            transcript,
            checkpointResults: input.continueFromRequestId
              ? await (await import('~/api/utils/lopu/backgroundTasks')).readCheckpointToolResults(request, chatId, input.continueFromRequestId)
              : undefined,
            choice,
            vaultProvider,
            context: input.context,
            approvedConfirmations: approved,
            signal: abort.signal
          });
          for (;;) {
            const step = await generator.next();
            if (step.done === true) {
              outcome = step.value;
              break;
            }
            send(step.value);
          }
        } catch (error: any) {
          console.error('[lopu] reply stream failed:', error?.message || error);
          send({ type: 'error', message: 'The AI connection was interrupted. Saved progress is kept — use Retry / Continue to pick up from here.', retryable: true });
        } finally {
          if (leaseHeartbeat) clearInterval(leaseHeartbeat);
          // persist whatever streamed, even after an error or a disconnect
          const finished = outcome?.stopReason === 'checkpoint' || outcome?.stopReason === 'end_turn' || outcome?.stopReason === 'fallback' || outcome?.stopReason === 'tool_limit' || outcome?.stopReason === 'hop_limit' || outcome?.stopReason === 'time_limit' || outcome?.stopReason === 'max_tokens';
          const stopReason = outcome?.stopReason || 'error';
          const recoveryFailures = stopReason === 'error' ? previousRecoveryFailures + 1 : 0;
          const continuationSafe = !!outcome && !abort.signal.aborted && !pendingTools.size && !awaitingConfirmation && !(input.context?.page && !input.context.page.id) && LOPU_RECOVERABLE_STOPS.includes(stopReason);
          const text = (finished || continuationSafe) && outcome?.text.trim() ? outcome.text : continuationSafe ? 'Progress saved.' : interruptedNote(outcome);

          // --- accounting (verified-access design note §2) ----------------------
          // price what the provider reported and record the turn; thingtime
          // billing is debited (the test provider prices against `test-model`),
          // byo/free turns are recorded only. Never a chat error — the reply
          // already streamed; the writer logs and retries once on its own.
          const turnProvider = outcome?.provider ?? 'fallback';
          const billing = billingForProvider(turnProvider);
          const turnModel = outcome?.model ?? choice?.model ?? null;
          const accounted = await debitLopuUsage(user.id, {
            surface: 'chat',
            billing,
            provider: turnProvider,
            providerLabel: outcome?.providerLabel ?? null,
            model: turnModel,
            pricingModel: turnProvider === 'test' ? LOPU_TEST_MODEL_ID : turnModel,
            usage: outcome?.usage ?? null,
            chatId: persistedChatId,
            requestId: input.requestId,
            toolCalls: outcome?.toolCalls?.length ?? 0,
            hops: outcome?.hops ?? 0,
            durationMs: Date.now() - startedAt
          });
          // the turn is on the ledger: hand the in-flight slot back so the
          // next turn sees the balance this one moved
          await releaseTurn();
          const costMicros = accounted.ok ? accounted.costMicros : 0;
          const priced = accounted.ok ? accounted.priced : false;
          const balanceMicros: number | null = accounted.ok ? accounted.balanceMicros : access.account?.crystal.balanceMicros ?? null;

          let assistantMessageId = '';
          let messages: PublicChatMessage[] = [];
          try {
            const persisted = await persistLopuAssistantTurn(user.id, {
              writer,
              unread: execution.scheduled,
              chatId: persistedChatId,
              requestId: input.requestId,
              text,
              readReferences: outcome?.readReferences,
              lopu: {
                model: outcome?.model ?? choice?.model ?? null,
                effort: outcome?.effort ?? choice?.effort ?? null,
                speed: outcome?.speed ?? choice?.speed ?? 'normal',
                provider: outcome?.provider ?? 'fallback',
                ...(outcome?.providerLabel ? { providerLabel: outcome.providerLabel } : {}),
                usage: outcome?.usage,
                billing,
                costMicros,
                priced,
                balanceMicros,
                toolCalls: outcome?.toolCalls ?? [],
                continuationSafe,
                recoveryFailures,
                stopReason
              }
            });
            if (persisted.ok !== false) {
              messages = persisted.messages;
              assistantMessageId = persisted.messages[0]?.id || '';
            } else {
              console.error('[lopu] assistant turn not persisted:', persisted.error);
            }
          } catch (error: any) {
            console.error('[lopu] assistant turn persist threw:', error?.message || error);
          }
          send({ type: 'done', assistantMessageId, messages, ...(outcome?.usage ? { usage: outcome.usage } : {}), billing, costMicros, priced, balanceMicros, stopReason, continuationSafe, recoveryFailures });
          try {
            controller.close();
          } catch {
            // already closed by a cancel
          }
        }
      },
      cancel() {
        abort.abort();
      }
    });

    // the stream owns the in-flight slot from here: it releases it once the
    // turn is accounted for, whatever the outcome
    streaming = true;
    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        'X-Thingtime-Lopu-RateLimit-Remaining': String(limit.remaining)
      }
    });
  } finally {
    // every path that never reaches the provider — a 400/409, a throw —
    // hands the slot straight back
    if (!streaming) await releaseTurn();
  }
};
