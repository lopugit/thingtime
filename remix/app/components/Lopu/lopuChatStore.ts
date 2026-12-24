import { withoutPlanAdmissionHints } from './lopuProviderCore';
import { isRunningLopuChatTask } from '~/api/utils/lopu/backgroundTaskCore';
import { lopuAccessMode, type LopuAccessMode } from '~/api/utils/lopu/accessMode';
import { continuationContext, continuationRequestId, lopuProviderManagement, LOPU_MAX_RECOVERY_FAILURES, type LopuManagement } from '~/api/utils/lopu/continuationCore';
import { bindLopuQueue, pauseLopuQueue } from './lopuQueueStore';
import { LOPU_CONTINUE_PROMPT, shouldAutoContinueLopuReply } from './lopuRecovery';
import { bindAiTaskOwner, getAiTasks, refreshAiTasks, readAiTaskOutput, stopAiTaskRequest } from './aiTasks.client';
// The Lopu chat module store (design note §3.1/§3.2): ONE state shared by the
// /lopu page and the floating window (LopuHost), read through
// useSyncExternalStore in useLopuChat. Holds the conversation list, the
// messages per chat, this session's streamed turns (tool cards outlive a
// turn's completion), the model catalog, the viewer's model/effort/speed
// settings and the in-flight streaming turn. Every network call goes through
// the bound useApi/useMessengerApi client (bindLopuApi) — the store never
// fetches on its own except the reply stream (lopuChatStream), which is the
// same code path useApi's v1.lopu.reply wraps.
//
// Optimistic-render house rule: chats, messages, models and settings seed
// from `tt-lopu-*` localCache lines during hydrate (called in render by the
// hook) and refetch in the background; nothing here ever gates a first paint.
//
// Live build (§2.5): patch / thing / tool_input_delta events are handed to
// lopuBuildBridge, which owns the mounted-draft registry, the per-tool-call
// baseline (so a final `patch` replays from the baseline — never applied
// twice) and the animation-frame coalescing. This store adds the Undo
// snapshots (what the draft showed before Lopu touched it) and the
// auto-revert when a refused/aborted patch had already painted.

import type { WebpageBlock } from '~/components/Builder/webpageBlocks';
import type { ChatMessage, ChatSummary } from '~/components/Messenger/messengerTypes';
import { clearLocalCache, readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { isDeviceAiProvider } from '~/utils/deviceAiProvider';
import { parsePartialJson } from '~/utils/partialJson';
import {
	applyLopuPartialComponent,
	applyLopuPartialPageOps,
	applyLopuPatchEvent,
	applyLopuThingEvent,
	describeActiveWebpageDraft,
	discardLopuPartialComponent,
	discardLopuPartialPageOps,
	getActiveWebpageDraft,
	resolveLopuDraft,
	type LopuDraftHandle
} from './lopuBuildBridge';
import { isAbortError, readNdjson, type LopuReplyBody, type LopuReplyConfirmation, type LopuReplyContext } from './lopuChatStream';
import { beginLopuHttpTrace, clearLopuHttpTraces, dropLopuHttpTrace, endLopuHttpTrace, recordLopuStreamLine, retainLopuHttpTraces } from './lopuHttpTrace';
import {
	findLopuVaultProvider,
	normalizeLopuVaultInfo,
	normalizeLopuVaultProviders,
	type AiModelPublic,
	type LopuVaultInfo,
	type LopuVaultProvider
} from './lopuProviderCore';
import {
	buildAssistantMessages,
	buildUserMessage,
	chatTitleFromText,
	confirmationMessageText,
	initialLopuTurn,
	isLopuConfirmUsable,
	isLopuTurnAccepted,
	isLopuTurnActive,
	isOptimisticLopuMessage,
	lopuGateFromResponse,
	markLopuTurnAborted,
	markLopuTurnFailed,
	markLopuTurnGated,
	mergeMessages,
	reduceLopuTurn,
	resolveLopuToolConfirm,
	type LopuChatEvent,
	type LopuPatchTarget,
	type LopuThingLike,
	type LopuToolActivity,
	type LopuTurnGate,
	type LopuTurnState
} from './lopuTurnCore';
import { applyLopuTurnBilling, noteLopuGate } from './useLopuAccount';

// ——— wire shapes ————————————————————————————————————————————————————————————

export type { AiModelPublic, LopuVaultInfo, LopuVaultProvider } from './lopuProviderCore';

// the admin's stored chat defaults (GET /api/v1/ai/models → defaults)
export type LopuChatDefaults = { model: string | null; effort: string | null; speed: string | null };

// the viewer's per-chat choice: a catalog model (+ effort / speed) OR one of
// their own Secure Vault providers (providerId, which wins over the model)
export type LopuAiDefaults = LopuChatDefaults & { providerId: string | null };
export type LopuChatSettings = LopuChatDefaults & { providerId: string | null; accessMode?: LopuAccessMode; management?: LopuManagement };

// providers.<p>: key presence + the server's probe verdict (never a value)
export type LopuProvidersInfo = Partial<Record<'anthropic' | 'openai', { configured: boolean; verified?: boolean | null; checkedAt?: string | null; reason?: string | null }>>;

export type LopuModelsPayload = {
	models: AiModelPublic[];
	defaults: LopuChatDefaults | null;
	providers: LopuProvidersInfo | null;
	vaultProviders: LopuVaultProvider[];
	vault: LopuVaultInfo | null;
};

// a Lopu conversation row — the messenger chat summary plus the chat's own
// model settings when the list projects them
export type LopuChatSummary = ChatSummary & {
	lopu?: (Partial<LopuChatSettings> & { turns?: number; lastModel?: string | null; archived?: boolean }) | null;
};

export type LopuNotice = { id: number; title: string; description?: string; status: 'success' | 'error' | 'info' };

export type LopuChatWriteArgs = { accessMode?: LopuAccessMode; management?: LopuManagement; title?: string; model?: string; effort?: string; speed?: string; providerId?: string | null };

export type LopuApiClient = {
	models: (options?: { signal?: AbortSignal }) => Promise<any>;
	chats: {
		list: (options?: { signal?: AbortSignal }) => Promise<any>;
		create: (args?: LopuChatWriteArgs) => Promise<any>;
		update: (args: { chatId: string; archived?: boolean } & LopuChatWriteArgs) => Promise<any>;
		delete: (args: { chatId: string }) => Promise<any>;
	};
	// the messenger's message page (GET /api/v1/chats/messages, newest first)
	messages: (args: { chatId: string; limit?: number; cursor?: string | null }) => Promise<any>;
	reply: (body: LopuReplyBody, options?: { signal?: AbortSignal }) => Promise<Response>;
};

export type LopuStoreState = {
	userId: string | null;
	hydrated: boolean;
	chats: LopuChatSummary[];
	chatsLoaded: boolean;
	chatsLoading: boolean;
	messages: Record<string, ChatMessage[]>;
	messagesLoaded: Record<string, boolean>;
	activeChatId: string | null;
	// this session's streamed turns by requestId (tool cards outlive `done`)
	turns: Record<string, LopuTurnState>;
	turnOrder: string[];
	streamingId: string | null;
	sending: boolean;
 recoveryChatIds: string[];
	models: AiModelPublic[];
	modelsLoaded: boolean;
	modelsLoading: boolean;
	defaults: LopuChatDefaults | null;
	providers: LopuProvidersInfo | null;
	// the viewer's own Secure Vault providers (metadata only) + vault status
	vaultProviders: LopuVaultProvider[];
	vault: LopuVaultInfo | null;
	settings: LopuChatSettings;
	aiDefaults: LopuAiDefaults | null;
	// the viewer's device execution-placement preference (settings.lopu.management);
	// null until the hook reports it. Separate from a chat's own stated placement.
	managementDefault: LopuManagement | null;
	error: string | null;
	notices: LopuNotice[];
	navigateSeq: number;
	pendingNavigate: string | null;
	// bumps when something outside the state changes what cards show (undo)
	version: number;
};

// ——— caches ———————————————————————————————————————————————————————————————

export const LOPU_CACHE_PREFIX = 'tt-lopu-';
export const lopuChatsCacheKey = (userId: string) => `tt-lopu-chats-${userId}`;
export const lopuMessagesCacheKey = (chatId: string, ownerId: string | null = state.userId) => `tt-lopu-messages-v2-${encodeURIComponent(ownerId ?? 'guest')}-${encodeURIComponent(chatId)}`;
export const lopuSettingsCacheKey = (userId: string) => `tt-lopu-settings-${userId}`;
export const LOPU_MODELS_CACHE_KEY = 'tt-lopu-models';
export const LOPU_MESSAGES_CACHE_CAP = 50;
export const LOPU_TURNS_CAP = 40;
export const LOPU_CONTEXT_BLOCKS_MAX_CHARS = 48_000;

type ChatsCache = { at: number; chats: LopuChatSummary[] };
type MessagesCache = { at: number; messages: ChatMessage[] };
type ModelsCache = { at: number; ownerId?: string | null } & Partial<LopuModelsPayload>;

const EMPTY_SETTINGS: LopuChatSettings = { model: null, effort: null, speed: null, providerId: null };
const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_VAULT_PROVIDERS: LopuVaultProvider[] = [];

const createInitialState = (): LopuStoreState => ({
	userId: null,
	hydrated: false,
	chats: [],
	chatsLoaded: false,
	chatsLoading: false,
	messages: {},
	messagesLoaded: {},
	activeChatId: null,
	turns: {},
	turnOrder: [],
	streamingId: null,
	sending: false,
 recoveryChatIds: [],
	models: [],
	modelsLoaded: false,
	modelsLoading: false,
	defaults: null,
	providers: null,
	vaultProviders: EMPTY_VAULT_PROVIDERS,
	vault: null,
	settings: EMPTY_SETTINGS,
	aiDefaults: null,
	managementDefault: null,
	error: null,
	notices: [],
	navigateSeq: 0,
	pendingNavigate: null,
	version: 0
});

// ——— the store ————————————————————————————————————————————————————————————

const SERVER_SNAPSHOT: LopuStoreState = createInitialState();
let state: LopuStoreState = createInitialState();
let chatSelectionRevision = 0;
const listeners = new Set<() => void>();
let client: LopuApiClient | null = null;
const controllers = new Map<string, AbortController>();
const deviceTurns = new Set<string>();
const stoppedRequests = new Set<string>();
let noticeSeq = 0;
let emitScheduled = false;

const emit = () => {
	for (const listener of [...listeners]) {
		try {
			listener();
		} catch {
			// a broken subscriber must not stop the others
		}
	}
};

// Hydration runs during render (so the first paint reads cached state); a
// synchronous emit there would update sibling components mid-render, so those
// notifications go out on the microtask queue instead.
const scheduleEmit = () => {
	if (emitScheduled) return;
	emitScheduled = true;
	const flush = () => {
		emitScheduled = false;
		emit();
	};
	if (typeof queueMicrotask === 'function') queueMicrotask(flush);
	else Promise.resolve().then(flush);
};

const setState = (patch: Partial<LopuStoreState> | ((current: LopuStoreState) => Partial<LopuStoreState>)) => {
	const next = typeof patch === 'function' ? patch(state) : patch;
	if ('activeChatId' in next && next.activeChatId !== state.activeChatId) chatSelectionRevision++;
	state = { ...state, ...next };
	emit();
};

export const subscribeLopuStore = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const getLopuStoreSnapshot = (): LopuStoreState => state;
export const getLopuStoreServerSnapshot = (): LopuStoreState => SERVER_SNAPSHOT;

/** Bind the viewer's API client (called by useLopuChat on every render — cheap). */
export const bindLopuApi = (next: LopuApiClient | null) => {
	client = next;
};

const notice = (title: string, options?: { description?: string; status?: LopuNotice['status'] }) => {
	noticeSeq += 1;
	setState((current) => ({
		notices: [...current.notices, { id: noticeSeq, title, description: options?.description, status: options?.status || 'info' }]
	}));
};

/** Drain queued notices — the first mounted hook toasts them via useLopu(). */
export const takeLopuNotices = (): LopuNotice[] => {
	if (!state.notices.length) return [];
	const notices = state.notices;
	setState({ notices: [] });
	return notices;
};

/** Drain the pending `navigate` path (consumed once by whichever hook runs first). */
export const takeLopuNavigation = (): string | null => {
	if (!state.pendingNavigate) return null;
	const path = state.pendingNavigate;
	setState({ pendingNavigate: null });
	return path;
};

const errorText = (error: unknown, fallback: string): string => {
	const record = error as { error?: unknown; message?: unknown } | null;
	if (record && typeof record.error === 'string' && record.error) return record.error;
	if (record && typeof record.message === 'string' && record.message) return record.message;
	return fallback;
};

const errorStatus = (error: unknown): number | null => {
	const status = (error as { status?: unknown } | null)?.status;
	return typeof status === 'number' ? status : null;
};

// A refused request that is really the access gate (403 LOPU_UNVERIFIED /
// 402 LOPU_NO_CREDITS, verified-credits design note §1) — duck-typed so the
// stream transport's LopuStreamError and useApi's ThingtimeApiError both fit.
const gateFromError = (error: unknown): LopuTurnGate | null => {
	const status = errorStatus(error);
	const code = (error as { code?: unknown } | null)?.code;
	return lopuGateFromResponse(status, code, errorText(error, ''));
};

const gateBalance = (error: unknown): number | null => {
	const balance = (error as { balanceMicros?: unknown } | null)?.balanceMicros;
	return typeof balance === 'number' && Number.isFinite(balance) ? balance : null;
};

const uuid = (): string =>
	typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
		? crypto.randomUUID()
		: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// ——— settings ————————————————————————————————————————————————————————————————

const isAvailable = (model: AiModelPublic | undefined | null): boolean => !!model && model.available !== false && model.enabled !== false;

// A saved pin is intent, not availability. Retain it through catalog failures,
// revocation and removal so the server can refuse it without charging credits.
const reconcileProviderId = (requested: string | null | undefined, _providers: LopuVaultProvider[] | null | undefined): string | null => requested || null;

// Execution placement (Vercel-managed vs local) is the viewer's device
// preference, not part of a conversation's credential choice. `aiDefaults` and
// EMPTY_SETTINGS deliberately omit it, so every path that rebuilds settings from
// them must refill it or the send silently falls back to local management and
// drops the server continuation the viewer asked for. The fallback is the device
// preference, never the chat that happened to be open before: a conversation
// that states its own placement wins for itself and must not leak to the next.
// The source is always named at the call site and never defaulted: a default
// parameter also fires for an absent value, so `hydrateLopuStore` — which runs
// while `state` still holds the previous account — would silently refill the
// next viewer's settings from the previous one's placement.
const keepManagement = (management: LopuManagement | null | undefined): { management?: LopuManagement } =>
	management ? { management } : {};

/** Report the device execution-placement preference (settings.lopu.management).
 * Unlike setLopuSettings this never writes to the open conversation; it only
 * supplies the fallback for chats that never stored a placement of their own. */
export const setLopuManagementDefault = (management: LopuManagement) => {
	if (state.managementDefault === management) return;
	setState({ managementDefault: management, ...(!state.activeChatId && !state.settings.management ? { settings: { ...state.settings, management } } : {}) });
};

export const lopuAiDefaultsCacheKey = (ownerId: string) => `tt-lopu-ai-defaults:${ownerId}`;
const aiDefaultsOnly = (raw: Partial<LopuAiDefaults>): LopuAiDefaults => ({
  model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : null,
  effort: typeof raw.effort === 'string' && raw.effort.trim() ? raw.effort.trim() : null,
  speed: typeof raw.speed === 'string' && raw.speed.trim() ? raw.speed.trim() : null,
  providerId: typeof raw.providerId === 'string' && raw.providerId.trim() ? raw.providerId.trim() : null
});

/** Account- and origin-scoped device defaults; existing chats retain their pins.
 * Only public IDs are cached. Tokens remain in the runtime's credential store. */
export const setLopuAiDefaults = (patch: Partial<LopuAiDefaults>, options?: { initialize?: boolean }) => {
  if (!state.userId || (options?.initialize && state.aiDefaults)) return;
  const providers = knownVaultProviders();
  if (!options?.initialize && patch.providerId && providers && !providers.some(row => row.id === patch.providerId && row.available)) {
    notice('That credential is unavailable. Refresh connections before choosing it.', { status: 'error' }); return;
  }
  const aiDefaults = aiDefaultsOnly({ ...(state.aiDefaults || EMPTY_SETTINGS), ...patch });
  writeLocalCache(lopuAiDefaultsCacheKey(state.userId), aiDefaults);
  setState({ aiDefaults, ...(!state.activeChatId ? { settings: reconcileLopuSettings({ ...state.settings, ...aiDefaults }, state.models, state.defaults, providers) } : {}) });
};

/**
 * Clamp a settings choice to the catalog: a known, available model (else the
 * server defaults, else the first available model), an effort that model
 * offers (prefer the requested, then the default, then 'high', then the last),
 * a speed only when offered. An explicit credential pin is never cleared by
 * availability changes; choosing Thingtime credits must be deliberate.
 */
export const reconcileLopuSettings = (
	requested: Partial<LopuChatSettings> | null | undefined,
	models: AiModelPublic[],
	defaults: LopuChatDefaults | null,
	vaultProviders: LopuVaultProvider[] | null = null
): LopuChatSettings => {
	const providerId = reconcileProviderId(requested?.providerId, vaultProviders);
	const management = requested?.management || providerId?.startsWith('chatgpt-plan-') ? { management: lopuProviderManagement(requested?.management, providerId) } : {};
	if (!models.length) {
		return {
			model: requested?.model ?? defaults?.model ?? null,
			effort: requested?.effort ?? defaults?.effort ?? null,
			speed: requested?.speed ?? defaults?.speed ?? null,
			providerId, ...(requested?.accessMode ? { accessMode: lopuAccessMode(requested.accessMode) } : {}), ...management
		};
	}
	const wanted = requested?.model ? models.find((model) => model.id === requested.model) : null;
	const fallback = defaults?.model ? models.find((model) => model.id === defaults.model) : null;
	const model = isAvailable(wanted) ? wanted : isAvailable(fallback) ? fallback : models.find(isAvailable) || null;
	// Execution management is independent of provider access (including new
 // invite-gated accounts whose catalog has no available model).
 if (!model) return { model: null, effort: null, speed: null, providerId, ...(requested?.accessMode ? { accessMode: lopuAccessMode(requested.accessMode) } : {}), ...management };
	const efforts = Array.isArray(model.efforts) ? model.efforts : [];
	const speeds = Array.isArray(model.speeds) ? model.speeds : [];
	const effortCandidates = [requested?.effort, defaults?.effort, 'high'];
	const effort = effortCandidates.find((candidate): candidate is string => !!candidate && efforts.includes(candidate)) ?? efforts[efforts.length - 1] ?? null;
	const speedWanted = requested?.speed ?? defaults?.speed ?? 'normal';
	const speed = speeds.includes(speedWanted) ? speedWanted : speeds.includes('normal') ? 'normal' : speeds[0] ?? null;
	return { model: model.id, effort, speed, providerId, ...(requested?.accessMode ? { accessMode: lopuAccessMode(requested.accessMode) } : {}), ...management };
};

export const sameLopuSettings = (a: LopuChatSettings, b: LopuChatSettings): boolean =>
	a.model === b.model && a.effort === b.effort && a.speed === b.speed && a.providerId === b.providerId && a.management === b.management && lopuAccessMode(a.accessMode) === lopuAccessMode(b.accessMode);

const persistSettings = (userId: string | null, settings: LopuChatSettings) => {
	if (userId) writeLocalCache(lopuSettingsCacheKey(userId), { ...settings, accessMode: 'ask' });
};

// the vault providers the reconciler may trust: null until the catalog has
// been fetched at least once this session (a cached list still counts)
const knownVaultProviders = (): LopuVaultProvider[] | null => (state.modelsLoaded || state.vault ? state.vaultProviders : null);
const unavailableProviderChoice = (providerId: string | null | undefined): boolean => {
  const providers = knownVaultProviders();
  return !!providerId && !!providers && !providers.some(row => row.id === providerId && row.available);
};

// Serialize AI choices per conversation. Preserve the last confirmed choice
// across a refusal, and fence responses against account changes and newer edits.
const providerWrites = new Map<string, { tail: Promise<void>; confirmed: LopuAiDefaults; revision: number }>();
const persistChatProvider = (chatId: string, patch: Partial<LopuAiDefaults>, previous: LopuChatSettings) => {
  if (!client) return;
  const api = client, ownerId = state.userId, generation = accountGeneration;
  const entry = providerWrites.get(chatId) ?? { tail: Promise.resolve(), confirmed: aiDefaultsOnly(previous), revision: 0 };
  const revision = ++entry.revision;
  providerWrites.set(chatId, entry);
  const finishWrite = beginChatWrite();
  entry.tail = entry.tail.catch(() => {}).then(async () => {
    if (generation !== accountGeneration) return;
    try {
      const response = await api.chats.update({ chatId, ...patch });
      if (response?.ok === false) throw new Error(errorText(response, 'Could not save this AI choice'));
      if (generation !== accountGeneration) return;
      entry.confirmed = { ...entry.confirmed, ...patch };
      setState(current => {
        const chats = current.chats.map(chat => chat.id === chatId ? { ...chat, lopu: { ...chat.lopu, ...patch } } : chat);
        writeChatsCache(ownerId, chats);
        return { chats };
      });
    } catch (error) {
      if (generation !== accountGeneration || entry.revision !== revision) return;
      if (state.activeChatId === chatId) {
        const settings = { ...state.settings, ...entry.confirmed };
        persistSettings(ownerId, settings); setState({ settings });
      }
      notice(errorText(error, 'Could not save this AI choice'), { status: 'error' });
      throw error;
    }
  }).finally(() => {
    finishWrite();
    if (entry.revision === revision && providerWrites.get(chatId) === entry) providerWrites.delete(chatId);
  });
  void entry.tail.catch(() => {});
};

// Merge a patch into the current settings and clamp it. A providerId the
// vault does not offer is refused rather than wiping the current provider —
// the picker never offers one, but a stale cache or a per-send override might.
const mergeSettingsPatch = (patch: Partial<LopuChatSettings>, base = state.settings): LopuChatSettings => {
	const vault = knownVaultProviders();
  if (unavailableProviderChoice(patch.providerId)) {
    notice('That credential is unavailable. Refresh connections before choosing it.', { status: 'error' });
    return base;
  }
  const merged = { ...base, ...patch };
	if (!(state.modelsLoaded || state.models.length)) return { ...merged, ...(merged.providerId?.startsWith('chatgpt-plan-') ? { management: 'client' as const } : {}) };
	const reconciled = reconcileLopuSettings(merged, state.models, state.defaults, vault);
	if (patch.providerId && !reconciled.providerId && vault) return { ...reconciled, providerId: base.providerId };
	return reconciled;
};

// Serialize permission writes per chat. Stale sends never restore Full access.
const accessWrites = new Map<string, Promise<void>>();
const accessRevisions = new Map<string, number>();
const persistChatAccess = (chatId: string, accessMode: LopuAccessMode) => {
  const api = client, owner = state.userId, generation = accountGeneration;
  const finishWrite = beginChatWrite();
  const revision = (accessRevisions.get(chatId) ?? 0) + 1;
  accessRevisions.set(chatId, revision);
  const work = (accessWrites.get(chatId) ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (!api || generation !== accountGeneration) return;
    const result = await api.chats.update({ chatId, accessMode });
    if (result?.ok === false) throw new Error(errorText(result, 'Could not save chat access'));
    if (generation !== accountGeneration || state.userId !== owner) return;
    setState(current => {
      const chats = current.chats.map(chat => chat.id === chatId ? { ...chat, lopu: { ...chat.lopu, accessMode } } : chat);
      writeChatsCache(owner, chats);
      return { chats, ...(current.activeChatId === chatId && accessRevisions.get(chatId) === revision ? { settings: { ...current.settings, accessMode } } : {}) };
    });
  }).catch(error => {
    if (generation === accountGeneration && accessRevisions.get(chatId) === revision) {
      if (state.activeChatId === chatId) setState(current => ({ settings: { ...current.settings, accessMode: lopuAccessMode(current.chats.find(chat => chat.id === chatId)?.lopu?.accessMode) } }));
      notice('Could not save chat access', { status: 'error', description: errorText(error, 'Please try again') });
    }
    throw error;
  }).finally(finishWrite);
  accessWrites.set(chatId, work);
  void work.catch(() => {});
};

let aiChoiceRevision = 0;
export const setLopuSettings = (patch: Partial<LopuChatSettings>) => {
	const settings = mergeSettingsPatch(patch);
	if (sameLopuSettings(settings, state.settings)) {
    if (patch.accessMode && state.activeChatId) persistChatAccess(state.activeChatId, patch.accessMode);
    return;
  }
	const previous = state.settings;
  aiChoiceRevision++;
	persistSettings(state.userId, settings);
	setState({ settings });
  if (patch.accessMode && state.activeChatId) persistChatAccess(state.activeChatId, patch.accessMode);
	if (patch.management && state.activeChatId && client) void client.chats.update({ chatId: state.activeChatId, management: settings.management }).catch(() => {});
  const choice = Object.fromEntries((['providerId', 'model', 'effort', 'speed'] as const).filter(key => key in patch && settings[key] !== previous[key]).map(key => [key, settings[key]]));
  if (Object.keys(choice).length && state.activeChatId) persistChatProvider(state.activeChatId, choice, previous);
};

// ——— hydration ————————————————————————————————————————————————————————————

/**
 * Seed the store for a viewer from localCache. Idempotent per user; safe to
 * call during render (no synchronous emit). A viewer change drops the
 * previous account's conversations and any in-flight turn.
 */
let accountGeneration = 0;
// When background tasks were last fetched; reset so a new account loads at once.
let lastTaskRefreshAt = -Infinity;
export const hydrateLopuStore = (userId: string | null): LopuStoreState => {
	if (state.hydrated && state.userId === userId) return state;
	accountGeneration++;
	lastTaskRefreshAt = -Infinity;
	chatWrites = 0;
  providerWrites.clear();
  accessWrites.clear(); accessRevisions.clear();
	for (const controller of controllers.values()) controller.abort();
	controllers.clear();
	deviceTurns.clear();
 stoppedRequests.clear();
	// the network inspector's traces belong to the previous account's turns
	clearLopuHttpTraces();
	bindAiTaskOwner(userId);
 bindLopuQueue(userId);
	const chatsCache = userId ? readLocalCache<ChatsCache>(lopuChatsCacheKey(userId)) : null;
	const modelsCache = readLocalCache<ModelsCache>(LOPU_MODELS_CACHE_KEY);
	const settingsCache = userId ? readLocalCache<LopuChatSettings>(lopuSettingsCacheKey(userId)) : null;
  const savedDefaults = userId ? readLocalCache<LopuAiDefaults>(lopuAiDefaultsCacheKey(userId)) : null;
  const aiDefaults = savedDefaults && typeof savedDefaults === 'object' ? aiDefaultsOnly(savedDefaults) : null;
	const models = Array.isArray(modelsCache?.models) ? modelsCache!.models : state.models;
	const defaults = modelsCache?.defaults && typeof modelsCache.defaults === 'object' ? modelsCache.defaults : state.defaults;
	const providers = modelsCache?.providers && typeof modelsCache.providers === 'object' ? modelsCache.providers : state.providers;
	// the vault list is per viewer — a different account never inherits it
	const vaultProviders = userId && modelsCache?.ownerId === userId ? withoutPlanAdmissionHints(normalizeLopuVaultProviders(modelsCache?.vaultProviders)) : EMPTY_VAULT_PROVIDERS;
	const vault = userId && modelsCache?.ownerId === userId ? normalizeLopuVaultInfo(modelsCache?.vault) : null;
	state = {
		...createInitialState(),
		userId,
		hydrated: true,
		chats: Array.isArray(chatsCache?.chats) ? chatsCache!.chats : [],
		models,
		defaults,
		providers,
		vaultProviders,
		vault,
		// Defaults belong to this account; a new chat must not inherit another chat.
    aiDefaults,
		// Execution placement is a device preference, not a per-chat credential:
    // it must survive hydration even when account defaults supply the AI choice.
    managementDefault: settingsCache?.management ?? null,
    settings: reconcileLopuSettings({ ...keepManagement(settingsCache?.management ?? null), ...(aiDefaults || settingsCache || defaults), accessMode: 'ask' }, models, defaults, null)
	};
	scheduleEmit();
	return state;
};

/** Seed a chat's messages from cache (render-safe, idempotent, no emit). */
export const seedLopuMessages = (chatId: string | null | undefined): void => {
	if (!chatId || state.messages[chatId]) return;
	const cached = readLocalCache<MessagesCache>(lopuMessagesCacheKey(chatId));
	if (!cached || !Array.isArray(cached.messages)) return;
	state = { ...state, messages: { ...state.messages, [chatId]: cached.messages } };
	scheduleEmit();
};

const writeMessagesCache = (chatId: string, messages: ChatMessage[]) => {
	const newest = (count: number) => ({ at: Date.now(), messages: messages.slice(-count) } satisfies MessagesCache);
	writeLocalCache(lopuMessagesCacheKey(chatId), newest(LOPU_MESSAGES_CACHE_CAP), newest(10));
};

const writeChatsCache = (userId: string | null, chats: LopuChatSummary[]) => {
	if (userId) writeLocalCache(lopuChatsCacheKey(userId), { at: Date.now(), chats } satisfies ChatsCache);
};

// ——— loaders ————————————————————————————————————————————————————————————————

export const loadLopuModels = async (): Promise<void> => {
	if (!client || state.modelsLoading) return;
  const generation = accountGeneration;
	setState({ modelsLoading: true });
	try {
		const response = await client.models();
    if (generation !== accountGeneration) return;
    if (response?.ok === false || !Array.isArray(response?.models)) throw new Error('Model catalogue unavailable');
		const models: AiModelPublic[] = Array.isArray(response?.models) ? response.models : [];
		const defaults: LopuChatDefaults | null = response?.defaults && typeof response.defaults === 'object' ? response.defaults : null;
		const providers: LopuProvidersInfo | null = response?.providers && typeof response.providers === 'object' ? response.providers : null;
		// a server that predates vault providers simply lists none
		const vaultProviders = normalizeLopuVaultProviders(response?.vaultProviders);
		const vault = normalizeLopuVaultInfo(response?.vault);
		writeLocalCache(LOPU_MODELS_CACHE_KEY, { at: Date.now(), ownerId: state.userId, models, defaults, providers, vaultProviders: withoutPlanAdmissionHints(vaultProviders), vault } satisfies ModelsCache);
		const settings = reconcileLopuSettings(state.settings, models, defaults, vaultProviders);
		persistSettings(state.userId, settings);
		setState({ models, defaults, providers, vaultProviders, vault, modelsLoaded: true, modelsLoading: false, settings });
	} catch {
		if (generation === accountGeneration) setState({ modelsLoading: false, modelsLoaded: true, vaultProviders: withoutPlanAdmissionHints(state.vaultProviders) });
	}
};

let chatWrites = 0;
// A pending write belongs to the account generation that started it. Its
// eventual completion cannot block or release a newer account's read fence.
const beginChatWrite = (): (() => void) => {
  const generation = accountGeneration;
  chatWrites++;
  return () => { if (generation === accountGeneration) chatWrites--; };
};
let chatsRead: { generation: number; promise: Promise<void> } | null = null;
export const loadLopuChats = (options: { quiet?: boolean } = {}): Promise<void> => {
  if (chatsRead?.generation === accountGeneration) return chatsRead.promise;
  const read = { generation: accountGeneration, promise: readLopuChats(options) };
  chatsRead = read;
  void read.promise.finally(() => { if (chatsRead === read) chatsRead = null; });
  return read.promise;
};
const readLopuChats = async (options: { quiet?: boolean }): Promise<void> => {
	if (!client || !state.userId || state.chatsLoading || chatWrites) return;
	const userId = state.userId;
	const generation = accountGeneration;
	const previous = state.chats;
  const choiceRevision = aiChoiceRevision;
	setState({ chatsLoading: true });
	try {
		const response = await client.chats.list();
		if (generation !== accountGeneration) return;
		if (response?.ok === false || !Array.isArray(response?.chats)) throw response;
		// A read started before a local send/rename/delete must not undo it.
		if (state.chats !== previous || chatWrites) { setState({ chatsLoading: false }); return; }
		const chats: LopuChatSummary[] = response.chats;
		writeChatsCache(userId, chats);
		setState(current => {
      const selected = chats.find(chat => chat.id === current.activeChatId);
      // A cold deep link adopts its saved choice once metadata arrives. A
      // delayed list may not undo a deliberate edit made during that read.
      const saved = choiceRevision === aiChoiceRevision ? settingsFromChat(selected) : null;
      return { chats, chatsLoaded: true, chatsLoading: false, ...(current.activeChatId ? { settings: {
        ...current.settings, ...(saved ? reconcileLopuSettings({ ...current.settings, ...saved }, current.models, current.defaults, knownVaultProviders()) : {}),
        accessMode: lopuAccessMode(selected?.lopu?.accessMode)
      } } : {}) };
    });
	} catch (error) {
		if (generation !== accountGeneration) return;
		setState({ chatsLoading: false, chatsLoaded: true, ...(!options.quiet ? { error: errorText(error, 'Could not load your conversations') } : {}) });
	}
};

const messagesLoading = new Map<string, Promise<boolean>>();

export const loadLopuMessages = (chatId: string): Promise<boolean> => {
	if (!client || !chatId || !state.userId) return Promise.resolve(false);
	// The live turn owns its optimistic rows until persistence finishes.
	if (Object.values(state.turns).some(turn => turn.chatId === chatId && controllers.has(turn.requestId))) return Promise.resolve(false);
	const generation = accountGeneration;
	const loadingKey = `${generation}:${chatId}`;
	const existing = messagesLoading.get(loadingKey);
	if (existing) return existing;
	const boundClient = client;
	const previousMessages = state.messages[chatId];
	const pending = (async () => {
	try {
		const response = await boundClient.messages({ chatId, limit: LOPU_MESSAGES_CACHE_CAP });
		if (generation !== accountGeneration || response?.ok === false || !Array.isArray(response?.messages)) return false;
		if (state.messages[chatId] !== previousMessages || Object.values(state.turns).some(turn => turn.chatId === chatId && controllers.has(turn.requestId))) return false;
		const rows: ChatMessage[] = Array.isArray(response?.messages) ? response.messages : [];
		// the API pages newest-first; the timeline reads oldest-first. The
		// server's rows replace any optimistic Lopu rows (their ids differ).
		const incoming = rows.slice().reverse();
		const merged = mergeMessages((state.messages[chatId] || []).filter((message) => !isOptimisticLopuMessage(message)), incoming);
		writeMessagesCache(chatId, merged);
		setState((current) => ({
			messages: { ...current.messages, [chatId]: merged },
			messagesLoaded: { ...current.messagesLoaded, [chatId]: true }
		}));
		return true;
	} catch (error) {
		if (generation !== accountGeneration) return false;
		const status = errorStatus(error);
		if (status === 403 || status === 404) {
			const wasActive = state.activeChatId === chatId;
			writeMessagesCache(chatId, []);
			setState((current) => ({
				activeChatId: current.activeChatId === chatId ? null : current.activeChatId,
				chats: current.chats.filter((chat) => chat.id !== chatId),
				messages: { ...current.messages, [chatId]: [] },
				turns: Object.fromEntries(Object.entries(current.turns).filter(([, turn]) => turn.chatId !== chatId)),
				messagesLoaded: { ...current.messagesLoaded, [chatId]: true }
			}));
			writeChatsCache(state.userId, state.chats);
			if (wasActive) notice('That conversation is gone', { description: 'Starting a fresh one.', status: 'info' });
		} else {
			setState((current) => ({ messagesLoaded: { ...current.messagesLoaded, [chatId]: true } }));
		}
		return false;
	} finally {
		messagesLoading.delete(loadingKey);
	}
	})();
	messagesLoading.set(loadingKey, pending);
	return pending;
};

// ——— selection ————————————————————————————————————————————————————————————

const settingsFromChat = (chat: LopuChatSummary | undefined): Partial<LopuChatSettings> | null => {
	const raw = (chat as { lopu?: unknown; settings?: unknown } | undefined)?.lopu ?? (chat as { settings?: unknown } | undefined)?.settings;
	if (!raw || typeof raw !== 'object') return null;
	const record = raw as Record<string, unknown>;
	const out: Partial<LopuChatSettings> = { providerId: null, accessMode: lopuAccessMode(record.accessMode) };
	if (typeof record.model === 'string') out.model = record.model;
	if (typeof record.effort === 'string') out.effort = record.effort;
	if (typeof record.speed === 'string') out.speed = record.speed;
 if (record.management === 'server' || record.management === 'client') out.management = record.management;
	// a chat that carries the key (even null) states its provider choice
	if ('providerId' in record) out.providerId = typeof record.providerId === 'string' && record.providerId ? record.providerId : null;
	return Object.keys(out).length ? out : null;
};

/**
 * Make a conversation current (null = a fresh, not-yet-created one). Adopts
 * the chat's own model settings when it carries them. Render-safe when
 * `silent` (the page primes the route param before its first paint).
 */
export const selectLopuChat = (chatId: string | null, options?: { silent?: boolean }): void => {
	if (state.activeChatId === chatId) return;
	seedLopuMessages(chatId);
	const chat = chatId ? state.chats.find((entry) => entry.id === chatId) : undefined;
	const fromChat = settingsFromChat(chat);
	// Existing/legacy chats never inherit a different conversation's credential.
  const requested = chatId
    ? { ...keepManagement(state.managementDefault), ...EMPTY_SETTINGS, ...fromChat }
    : { ...state.settings, ...state.aiDefaults, accessMode: 'ask' as const };
  const settings = reconcileLopuSettings(requested, state.models, state.defaults, knownVaultProviders());
	const next = { activeChatId: chatId, settings };
	if (options?.silent) {
		chatSelectionRevision++;
		state = { ...state, ...next };
		scheduleEmit();
		return;
	}
	setState(next);
};

// ——— conversation CRUD ————————————————————————————————————————————————————

export const createLopuChat = async (args?: { title?: string }): Promise<{ ok: boolean; chat?: LopuChatSummary; error?: string }> => {
	if (!client) return { ok: false, error: 'Lopu is not connected yet' };
	const api = client, ownerId = state.userId, generation = accountGeneration;
	const accountChanged = () => generation !== accountGeneration || ownerId !== state.userId;
	const chosen = state.activeChatId && state.aiDefaults
		? reconcileLopuSettings({ ...keepManagement(state.managementDefault), ...state.aiDefaults }, state.models, state.defaults, knownVaultProviders())
		: state.settings;
	const finishWrite = beginChatWrite();
	try {
		const response = await api.chats.create({
			...(args?.title ? { title: args.title } : {}),
      accessMode: state.activeChatId ? 'ask' : lopuAccessMode(state.settings.accessMode),
			...(chosen.model ? { model: chosen.model } : {}),
			...(chosen.effort ? { effort: chosen.effort } : {}),
			...(chosen.speed ? { speed: chosen.speed } : {}),
			...(chosen.providerId ? { providerId: chosen.providerId } : {})
		});
    if (accountChanged()) return { ok: false, error: 'The active account changed.' };
		const chat: LopuChatSummary | null = response?.chat && typeof response.chat === 'object' ? response.chat : null;
		if (!chat) return { ok: false, error: errorText(response, 'Could not start a chat') };
		setState((current) => {
			const chats = [chat, ...current.chats.filter((entry) => entry.id !== chat.id)];
			writeChatsCache(ownerId, chats);
			return { chats, activeChatId: chat.id, settings: { ...chosen, accessMode: lopuAccessMode(chat.lopu?.accessMode) } };
		});
		return { ok: true, chat };
	} catch (error) {
    if (accountChanged()) return { ok: false, error: 'The active account changed.' };
		// the access gate (unverified / no credits) is not an error to shout
		// about: the surfaces flip to the locked state once the account refetches
		const gate = gateFromError(error);
		if (gate) {
			noteLopuGate(gate, gateBalance(error));
			notice(gate.message, { status: 'info' });
			return { ok: false, error: gate.message };
		}
		const message = errorText(error, 'Could not start a chat');
		notice(message, { status: 'error' });
		return { ok: false, error: message };
	} finally { finishWrite(); }
};

export const renameLopuChat = async (chatId: string, title: string): Promise<{ ok: boolean; error?: string }> => {
	if (!client) return { ok: false, error: 'Lopu is not connected yet' };
	const api = client, ownerId = state.userId, generation = accountGeneration;
	const accountChanged = () => generation !== accountGeneration || ownerId !== state.userId;
	const trimmed = title.trim().slice(0, 120);
	if (!trimmed) return { ok: false, error: 'A name is required' };
	const finishWrite = beginChatWrite();
	const previous = state.chats.find(chat => chat.id === chatId);
	const applyTitle = (title: string | undefined) => {
		if (title === undefined) return;
		setState(current => {
			const chats = current.chats.map(entry => entry.id === chatId && entry.name === trimmed ? { ...entry, name: title } : entry);
			writeChatsCache(ownerId, chats);
			return { chats };
		});
	};
	setState((current) => {
		const chats = current.chats.map((chat) => (chat.id === chatId ? { ...chat, name: trimmed } : chat));
		writeChatsCache(current.userId, chats);
		return { chats };
	});
	try {
		const response = await api.chats.update({ chatId, title: trimmed });
		if (accountChanged()) return { ok: false, error: 'The active account changed.' };
		if (response?.ok === false) throw response;
		const chat: LopuChatSummary | null = response?.chat && typeof response.chat === 'object' ? response.chat : null;
		// The response may predate concurrent credential/access changes.
		applyTitle(chat?.name);
		return { ok: true };
	} catch (error) {
		if (accountChanged()) return { ok: false, error: 'The active account changed.' };
		applyTitle(previous?.name);
		const message = errorText(error, 'Could not rename the chat');
		notice(message, { status: 'error' });
		return { ok: false, error: message };
	} finally { finishWrite(); }
};

// Archive only changes list visibility. Keep the selected transcript and any
// running turn alive; a failed write rolls back only this field, not other chats.
const archivingChats = new Set<string>();
export const archiveLopuChat = async (chatId: string, archived: boolean): Promise<{ ok: boolean; error?: string }> => {
	if (!client || !state.userId) return { ok: false, error: 'Lopu is not connected yet' };
	const previous = state.chats.find(chat => chat.id === chatId);
	const generation = accountGeneration;
	const key = `${generation}:${chatId}`;
	if (!previous || archivingChats.has(key)) return { ok: false, error: 'Conversation is unavailable or already updating' };
	archivingChats.add(key);
	const finishWrite = beginChatWrite();
	const apply = (value: boolean) => {
		if (generation !== accountGeneration) return;
		const chats = state.chats.map(chat => chat.id === chatId ? { ...chat, lopu: { ...chat.lopu, archived: value } } : chat);
		writeChatsCache(state.userId, chats);
		setState({ chats });
	};
	apply(archived);
	try {
		const response = await client.chats.update({ chatId, archived });
		if (response?.ok !== true) throw response;
		return { ok: true };
	} catch (error) {
		apply(previous.lopu?.archived === true);
		const message = errorText(error, archived ? 'Could not archive the chat' : 'Could not restore the chat');
		if (generation === accountGeneration) notice(message, { status: 'error' });
		return { ok: false, error: message };
	} finally {
		archivingChats.delete(key);
		finishWrite();
	}
};

export const deleteLopuChat = async (chatId: string): Promise<{ ok: boolean; error?: string }> => {
	if (!client) return { ok: false, error: 'Lopu is not connected yet' };
	const api = client, ownerId = state.userId, generation = accountGeneration;
	const accountChanged = () => generation !== accountGeneration || ownerId !== state.userId;
	if (state.streamingId && state.turns[state.streamingId]?.chatId === chatId) abortLopuTurn();
	const finishWrite = beginChatWrite();
	const previous = state;
	setState((current) => {
		const chats = current.chats.filter((chat) => chat.id !== chatId);
		writeChatsCache(current.userId, chats);
		const messages = { ...current.messages };
		delete messages[chatId];
		return { chats, messages, ...(current.activeChatId === chatId ? {
			activeChatId: null,
			settings: reconcileLopuSettings({ ...keepManagement(current.managementDefault), ...EMPTY_SETTINGS, ...current.aiDefaults, accessMode: 'ask' }, current.models, current.defaults, knownVaultProviders())
		} : {}) };
	});
	const removedSelectionRevision = chatSelectionRevision;
	const settingsAfterDelete = state.settings;
	try {
		const response = await api.chats.delete({ chatId });
		if (accountChanged()) return { ok: false, error: 'The active account changed.' };
		if (response?.ok === false) throw response;
		writeLocalCache(lopuMessagesCacheKey(chatId, ownerId), { at: Date.now(), messages: [] } satisfies MessagesCache);
		return { ok: true };
	} catch (error) {
		if (accountChanged()) return { ok: false, error: 'The active account changed.' };
		setState(current => {
			const chats = [...current.chats];
			const index = previous.chats.findIndex(chat => chat.id === chatId);
			if (index >= 0 && !chats.some(chat => chat.id === chatId)) chats.splice(Math.min(index, chats.length), 0, previous.chats[index]);
			writeChatsCache(ownerId, chats);
			const messages = { ...current.messages, ...(!current.messages[chatId] && previous.messages[chatId] ? { [chatId]: previous.messages[chatId] } : {}) };
			const restoreSelection = previous.activeChatId === chatId && current.activeChatId === null && chatSelectionRevision === removedSelectionRevision && current.settings === settingsAfterDelete;
			return { chats, messages, ...(restoreSelection ? { activeChatId: chatId, settings: previous.settings } : {}) };
		});
		const message = errorText(error, 'Could not delete the chat');
		notice(message, { status: 'error' });
		return { ok: false, error: message };
	} finally { finishWrite(); }
};

// ——— live-build bridge (design note §2.5) ————————————————————————————————

/** The active editable draft's display name for the composer's context chip (cheap — no block walk). */
export const activeDraftLabel = (): string | null => {
	try {
		const draft = getActiveWebpageDraft();
		if (!draft) return null;
		return (typeof draft.name === 'string' && draft.name) || draft.pageKey || draft.siteRoute || 'this page';
	} catch {
		return null;
	}
};

/** The active builder draft as the reply request's `context.page` (+ a label for the chip). */
export const describeActiveDraft = (): { page: NonNullable<LopuReplyContext['page']> & { name?: string }; label: string } | null => {
	let draft: LopuDraftHandle | null = null;
	let page: ReturnType<typeof describeActiveWebpageDraft> = null;
	try {
		draft = getActiveWebpageDraft();
		page = describeActiveWebpageDraft();
	} catch {
		return null;
	}
	if (!draft || !page) return null;
	const label = (typeof draft.name === 'string' && draft.name) || page.pageKey || page.siteRoute || 'this page';
	// Past the request budget, preserve dirty/readiness/base-version metadata.
	// Only a known clean saved page can be resolved by id; an omitted dirty
	// draft must never become an empty page or a saved-state replacement.
	let blocks: WebpageBlock[] | undefined = page.blocks;
	try {
		if (blocks && JSON.stringify(blocks).length > LOPU_CONTEXT_BLOCKS_MAX_CHARS) blocks = undefined;
	} catch {
		blocks = undefined;
	}
	const { blocks: _blocks, ...rest } = page;
	return { page: { ...rest, name: label, ...(blocks ? { blocks } : {}) }, label };
};

// Undo: what the draft showed before Lopu's first paint for a tool call.
// Keyed by tool call id, pinned to the page the paint landed on.
const undoSnapshots = new Map<string, { draft: LopuDraftHandle; pageId: string | null; before: WebpageBlock[] }>();
// tool call id → the component ref an update_component stream is rebuilding
const streamingComponentRefs = new Map<string, string>();

const snapshotForUndo = (toolId: string, target: LopuPatchTarget | undefined, pageId?: string | null) => {
	if (undoSnapshots.has(toolId)) return;
	let draft: LopuDraftHandle | null = null;
	try {
		draft = resolveLopuDraft(target ?? 'active', pageId).draft;
	} catch {
		draft = null;
	}
	if (!draft || !Array.isArray(draft.blocks)) return;
	undoSnapshots.set(toolId, { draft, pageId: draft.id ?? null, before: draft.blocks });
	if (undoSnapshots.size > LOPU_TURNS_CAP) undoSnapshots.delete(undoSnapshots.keys().next().value as string);
};

const draftStillMounted = (draft: LopuDraftHandle): boolean => {
	try {
		return getActiveWebpageDraft() === draft || resolveLopuDraft(draft.id ? { id: draft.id } : 'active', draft.id).draft === draft;
	} catch {
		return false;
	}
};

/** True while the draft a patch landed on is still mounted (so Undo can restore it). */
export const canUndoLopuPatch = (toolId: string): boolean => {
	const snapshot = undoSnapshots.get(toolId);
	if (!snapshot) return false;
	return draftStillMounted(snapshot.draft) && (snapshot.draft.id ?? null) === snapshot.pageId;
};

export const undoLopuPatch = (toolId: string): boolean => {
	if (!canUndoLopuPatch(toolId)) return false;
	const snapshot = undoSnapshots.get(toolId)!;
	try {
		discardLopuPartialPageOps(toolId, { revert: false });
		snapshot.draft.setBlocks(snapshot.before);
	} catch {
		return false;
	}
	undoSnapshots.delete(toolId);
	// bump so cards re-evaluate canUndo
	setState((current) => ({ version: current.version + 1 }));
	return true;
};

const safeParsePartial = (text: string): { value: unknown; complete: boolean } | null => {
	if (!text) return null;
	try {
		const parsed = parsePartialJson(text);
		return parsed && typeof parsed === 'object' ? parsed : null;
	} catch {
		return null;
	}
};

const normalizeTarget = (target: unknown): LopuPatchTarget => {
	if (target && typeof target === 'object' && typeof (target as { id?: unknown }).id === 'string') return { id: (target as { id: string }).id };
	return 'active';
};

// §2.5: while patch_page streams, ops whose JSON has already closed inside the
// partial array land on the draft one by one — the page grows block by block
const applyStreamingPatchOps = (activity: LopuToolActivity) => {
	const parsed = safeParsePartial(activity.partialInput);
	const value = parsed?.value as { target?: unknown; ops?: unknown } | null;
	if (!parsed || !value || typeof value !== 'object' || !Array.isArray(value.ops)) return;
	const target = normalizeTarget(value.target);
	snapshotForUndo(activity.id, target);
	try {
		applyLopuPartialPageOps(value.ops, { id: activity.id, target, complete: parsed.complete });
	} catch {
		// the bridge is defensive; a throw here must never kill the stream
	}
};

// §2.5: update_component on a component that is on the active page rebuilds
// visibly token by token (the bridge coalesces to one paint per frame)
const pushStreamingComponentRender = (activity: LopuToolActivity) => {
	const parsed = safeParsePartial(activity.partialInput);
	const value = parsed?.value as { id?: unknown; render?: unknown } | null;
	if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id || value.render === undefined || value.render === null) return;
	streamingComponentRefs.set(activity.id, value.id);
	try {
		applyLopuPartialComponent(value.id, value.render);
	} catch {
		// ditto
	}
};

// A tool call that never completed (refused, aborted): put the page back.
const discardToolPaint = (toolId: string) => {
	try {
		discardLopuPartialPageOps(toolId, { revert: true });
	} catch {
		// ignore
	}
	const ref = streamingComponentRefs.get(toolId);
	if (ref) {
		streamingComponentRefs.delete(toolId);
		try {
			discardLopuPartialComponent(ref);
		} catch {
			// ignore
		}
	}
	undoSnapshots.delete(toolId);
};

const safeApplyThing = (thing: LopuThingLike) => {
	try {
		applyLopuThingEvent(thing as any);
	} catch {
		// ditto
	}
};

// ——— the streamed turn ————————————————————————————————————————————————————

const rememberTurn = (turn: LopuTurnState) => {
	setState((current) => {
		const turns = { ...current.turns, [turn.requestId]: turn };
		let turnOrder = current.turnOrder.includes(turn.requestId) ? current.turnOrder : [...current.turnOrder, turn.requestId];
		while (turnOrder.length > LOPU_TURNS_CAP) {
			const oldest = turnOrder[0];
			if (isLopuTurnActive(turns[oldest])) break;
			turnOrder = turnOrder.slice(1);
			delete turns[oldest];
		}
		return { turns, turnOrder };
	});
	// an evicted turn takes its network-inspector trace with it
	retainLopuHttpTraces(Object.keys(state.turns));
};

const forgetTurn = (requestId: string) => {
	setState((current) => {
		const turns = { ...current.turns };
		delete turns[requestId];
		return { turns, turnOrder: current.turnOrder.filter((id) => id !== requestId), streamingId: current.streamingId === requestId ? null : current.streamingId };
	});
	dropLopuHttpTrace(requestId);
};

const upsertChatSummary = (chatId: string, turn: LopuTurnState, assistantRows: ChatMessage[], initialAccessMode?: LopuAccessMode) => {
	setState((current) => {
		const existing = current.chats.find((chat) => chat.id === chatId);
		const now = new Date().toISOString();
		const preview = assistantRows[assistantRows.length - 1];
		const lastMessage = preview
			? {
					id: preview.id,
					authorId: preview.authorId,
					authorName: 'Lopu',
					text: preview.text.slice(0, 160),
					deleted: false,
					systemType: null,
					attachmentCount: 0,
					createdAt: preview.createdAt,
					externalSource: preview.externalSource ?? null
			  }
			: existing?.lastMessage ?? null;
		const base: LopuChatSummary = existing ?? {
			id: chatId,
			chatType: 'group',
			name: chatTitleFromText(turn.userText),
			topic: 'Lopu, the Thingtime assistant',
			communityId: null,
			sectionId: null,
			channelVisibility: null,
			createdBy: current.userId || '',
			createdAt: now,
			updatedAt: now,
			myMember: null,
			members: null,
			memberCount: 1,
			unreadCount: 0,
			lastMessage: null,
			externalSource: { access: 'lopu', provider: 'lopu', sourceId: 'lopu', label: 'Lopu', connector: 'thingtime', readOnly: false } as unknown as ChatSummary['externalSource']
		};
		const updated: LopuChatSummary = {
			...base,
			updatedAt: now,
			lastMessage,
			lopu: {
				...(base.lopu || {}),
        accessMode: lopuAccessMode(base.lopu?.accessMode ?? initialAccessMode),
				...(turn.meta ? { model: turn.meta.model, effort: turn.meta.effort, speed: turn.meta.speed, lastModel: turn.meta.model } : {}),
				// the turn's provider choice is the chat's until it changes
				providerId: turn.meta?.provider === 'vault' ? turn.meta.providerId ?? current.settings.providerId : current.settings.providerId
			}
		};
		const chats = [updated, ...current.chats.filter((chat) => chat.id !== chatId)];
		writeChatsCache(current.userId, chats);
		return { chats };
	});
};

const appendMessages = (chatId: string, rows: ChatMessage[]) => {
	if (!rows.length) return;
	setState((current) => {
		const merged = mergeMessages(current.messages[chatId] || [], rows);
		writeMessagesCache(chatId, merged);
		return { messages: { ...current.messages, [chatId]: merged } };
	});
};

// The persisted user turn, as the server's `accepted` (or older `meta`) frame reported it.
export type LopuTurnAccepted = { chatId: string; requestId: string; userMessageId: string };

export type SendLopuOptions = {
 continuation?: { previousRequestId: string; automatic?: boolean };
 chatId?: string;
 requestId?: string;
	// Fired once the server has persisted the user message, before reply completion.
	onAccepted?: (accepted: LopuTurnAccepted) => void;
	attachmentIds?: string[];
	// Display-only public metadata; only the IDs go to the reply endpoint.
	attachments?: ChatMessage['attachments'];
	thingIds?: string[];
	settings?: Partial<LopuChatSettings>;
	context?: LopuReplyContext;
	// apply Lopu's builder patches to the mounted draft live (settings.lopu.applyPatches)
	applyPatches?: boolean;
	// grants from Confirm cards the viewer pressed (confirmLopuTool sets them)
	confirmations?: LopuReplyConfirmation[];
};

// chatIdKnown: the failed send DID reach the server (it saved the turn) — a Confirm
// card must then stay retired, since its grant may have been spent.
// gate: the server refused the turn at the access gate (403/402); the turn
// stays in the timeline as a Lopu bubble with the friendly copy + action, so
// the text is NOT handed back to the composer
export type SendLopuResult =
	| { ok: true; requestId: string; chatId: string | null }
	| { ok: false; error: string; text: string; chatIdKnown?: boolean; gate?: LopuTurnGate };

/**
 * Send one turn: stream the reply, fold every event into the turn state,
 * bridge patches/things to the builder, and commit the persisted rows when
 * `done` lands. Resolves after the stream ends (or fails).
 */
export const sendLopuMessage = async (text: string, options: SendLopuOptions = {}): Promise<SendLopuResult> => {
 const generation = accountGeneration;
 let recoveryFailures = 0;
 let continuation: LopuContinuation | undefined = options.continuation && (options.chatId || state.activeChatId) ? { chatId: options.chatId || state.activeChatId!, ...options.continuation } : undefined;
 for (;;) {
  const result = await sendLopuMessagePart(text, options, continuation);
  if (!result.next || generation !== accountGeneration) return result;
  if (state.turns[result.next.continuation.previousRequestId]?.stopReason === 'error') {
   recoveryFailures = Math.max(recoveryFailures + 1, state.turns[result.next.continuation.previousRequestId]?.recoveryFailures ?? 0);
   if (recoveryFailures >= LOPU_MAX_RECOVERY_FAILURES) return result;
   const recoveringChatId = result.next.continuation.chatId;
   setState(current => ({ recoveryChatIds: [...new Set([...current.recoveryChatIds, recoveringChatId])] }));
   await new Promise(resolve => setTimeout(resolve, Math.min(30_000, 2000 * 2 ** (recoveryFailures - 1))));
   if (generation === accountGeneration) setState(current => ({ recoveryChatIds: current.recoveryChatIds.filter(id => id !== recoveringChatId) }));
   if (stoppedRequests.has(result.next.continuation.previousRequestId) || generation !== accountGeneration) return result;
  } else recoveryFailures = 0;
  text = LOPU_CONTINUE_PROMPT;
  options = result.next.options;
  continuation = result.next.continuation;
 }
};

type LopuContinuation = { chatId: string; previousRequestId: string; automatic?: boolean };
type LopuPartResult = SendLopuResult & { next?: { options: SendLopuOptions; continuation: LopuContinuation } };
const sendLopuMessagePart = async (text: string, options: SendLopuOptions = {}, continuation?: LopuContinuation): Promise<LopuPartResult> => {
 const chatId = continuation?.chatId ?? options.chatId ?? state.activeChatId;
 const accessGeneration = accountGeneration;
 try {
   if (chatId) {
     let pending: Promise<void> | undefined;
     do { pending = accessWrites.get(chatId); await pending; }
     while (accessGeneration === accountGeneration && pending !== accessWrites.get(chatId));
   }
 }
 catch { return { ok: false, error: 'Save the chat access setting before sending.', text }; }
 if (chatId) {
   try {
     let pending: Promise<void> | undefined;
     do { pending = providerWrites.get(chatId)?.tail; await pending; }
     while (accessGeneration === accountGeneration && providerWrites.get(chatId) && pending !== providerWrites.get(chatId)?.tail);
   } catch { return { ok: false, error: 'Save the AI credential choice before sending.', text }; }
   if (!state.chats.some(chat => chat.id === chatId)) await loadLopuChats({ quiet: true });
 }
 if (accessGeneration !== accountGeneration) return { ok: false, error: 'The active account changed.', text };
	const trimmed = (text || '').trim();
	if (!trimmed) return { ok: false, error: 'Say something first', text };
	if (!client) return { ok: false, error: 'Lopu is not connected yet', text };
	if (!state.userId) {
		notice('Sign in to chat with Lopu 🦄', { status: 'info' });
		return { ok: false, error: 'Sign in to chat with Lopu', text };
	}
	if (Object.values(state.turns).some(turn => turn.chatId === chatId && isLopuTurnActive(turn)) || getAiTasks().some(task => isRunningLopuChatTask(task, chatId) && task.requestId !== continuation?.previousRequestId)) {
		notice('Lopu is still replying — stop it first or wait a moment ✨', { status: 'info' });
		return { ok: false, error: 'Lopu is still replying', text };
	}

	const userId = state.userId;
	const generation = accountGeneration;
	const startingPath = typeof window === 'undefined' ? null : window.location.pathname;
	const foreground = () => state.activeChatId === (turn.chatId || chatId) && (startingPath === null || window.location.pathname === startingPath);
	const targetChat = chatId ? state.chats.find(chat => chat.id === chatId) : null;
  const base = chatId && chatId !== state.activeChatId
    ? reconcileLopuSettings(settingsFromChat(targetChat), state.models, state.defaults, knownVaultProviders()) : state.settings;
  // Refusing a stale picker/queued choice must cancel this send. Retaining the
  // previous choice here could spend credits or disclose text to another provider.
  // Repeating the chat's own pin (a queued send, a resume) switches nothing, so
  // the server decides that one: a failed catalogue read must not block it.
  if (options.settings?.providerId !== base.providerId && unavailableProviderChoice(options.settings?.providerId)) {
    const error = 'That credential is unavailable. Refresh connections before sending.';
    notice(error, { status: 'error' });
    return { ok: false, error, text: trimmed };
  }
  const settings = mergeSettingsPatch(options.settings || {}, base);
	const device = isDeviceAiProvider(settings.providerId);
	// Keep only a local fingerprint and the operation ID across reload. A
	// restored composer draft retries exactly the same encrypted device outbox
	// entry instead of spending the plan again under a new ID.
	const retryKey = device && typeof window !== 'undefined' && globalThis.crypto?.subtle && !continuation ?
		`tt-device-lopu-retry:${Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
			JSON.stringify([window.location.origin, userId, settings.providerId, chatId, trimmed]))))).map(byte => byte.toString(16).padStart(2, '0')).join('')}` : null;
	const storedRequest = retryKey ? readLocalCache<string>(retryKey) : null;
	const requestId = continuation ? await continuationRequestId(chatId!, continuation.previousRequestId) :
		options.requestId ?? (typeof storedRequest === 'string' && /^[\w-]{1,128}$/.test(storedRequest) ? storedRequest : uuid());
	// An asynchronous fingerprint or continuation ID must not cross an account change.
	if (state.userId !== userId || generation !== accountGeneration || !client || (continuation && stoppedRequests.has(continuation.previousRequestId))) return {ok:false,error:'The active account changed before sending.',text:trimmed};
	if (device && Object.values(state.turns).some(turn => turn.chatId === chatId && isLopuTurnActive(turn)))
		return { ok: false, error: 'Lopu is already replying in this chat.', text: trimmed };
	if (retryKey) writeLocalCache(retryKey, requestId);
	if (!continuation && !options.chatId && options.settings && Object.keys(options.settings).length && !sameLopuSettings(settings, state.settings)) {
		persistSettings(userId, settings);
		setState({ settings });
	}
	const applyPatches = options.applyPatches !== false;

	const attachmentIds = new Set(options.attachmentIds ?? []);
	let turn = initialLopuTurn({ requestId, chatId, userText: trimmed,
		userAttachments: (options.attachments ?? []).filter(attachment => attachmentIds.has(attachment.id)) });
 turn = { ...turn, ...(continuation ? { continuation: true } : {}) };
	const abort = new AbortController();
	controllers.set(requestId, abort);
	if (device) { deviceTurns.add(requestId); stoppedRequests.delete(requestId); }
	rememberTurn(turn);
	setState({ streamingId: requestId, sending: true, error: null });

	const commit = (next: LopuTurnState) => {
		turn = next;
		// a viewer change mid-stream (logout/switch) must not leak this turn
		// into the next account's store
		if ((state.userId !== userId || generation !== accountGeneration)) return;
		setState((current) => ({ turns: { ...current.turns, [requestId]: next } }));
	};

	const onEvent = (event: LopuChatEvent) => {
		if ((state.userId !== userId || generation !== accountGeneration)) return;
		const before = turn;
		const next = reduceLopuTurn(before, event);
		if (next === before) return;
		commit(next);
		switch (event.type) {
			// One acceptance path: `accepted` (reply 1.27.0) arrives as soon as
			// the user turn is saved; `meta` stands in for it on an older server.
			// Whichever lands first binds the chat, keeps the saved message and
			// releases the composer — never both.
			case 'accepted':
			case 'meta': {
				const id = next.chatId;
				if (!id || isLopuTurnAccepted(before) || !isLopuTurnAccepted(next)) break;
				options.onAccepted?.({ chatId: id, requestId, userMessageId: next.userMessageId });
				if (!continuation && !options.chatId && state.activeChatId !== id && (state.activeChatId === chatId || state.activeChatId === null)) {
					setState({ activeChatId: id });
				}
				appendMessages(id, [buildUserMessage(next, userId, id)]);
				if (!state.chats.some((chat) => chat.id === id)) upsertChatSummary(id, next, [], !chatId ? lopuAccessMode(settings.accessMode) : 'ask');
				break;
			}
			case 'tool_input_delta': {
				if (!applyPatches || !foreground() || lopuAccessMode(state.settings.accessMode) !== 'full') break;
				const activity = next.tools.find((tool) => tool.id === event.id);
				if (!activity) break;
				if (activity.name === 'patch_page') applyStreamingPatchOps(activity);
				else if (activity.name === 'update_component') pushStreamingComponentRender(activity);
				break;
			}
			case 'tool_result': {
				// a refused tool call whose paint already landed is rolled back;
				// a successful one forgets its partial-component bookkeeping (the
				// final `thing` event swapped the saved version in)
				if (!event.ok) discardToolPaint(event.id);
				else streamingComponentRefs.delete(event.id);
				break;
			}
			case 'patch': {
				if (!applyPatches || !foreground()) break;
				const target = event.target ?? 'active';
				snapshotForUndo(event.id, target, event.pageId);
				try {
					applyLopuPatchEvent({ type: 'patch', id: event.id, target, ops: event.ops, pageId: event.pageId ?? null, persisted: event.persisted === true });
				} catch {
					// never let a bridge throw kill the stream
				}
				break;
			}
			case 'thing': {
				if (event.thing && typeof event.thing === 'object') safeApplyThing(event.thing as LopuThingLike);
				break;
			}
			case 'navigate': {
				if (next.navigate && foreground()) setState((current) => ({ pendingNavigate: next.navigate, navigateSeq: current.navigateSeq + 1 }));
				break;
			}
			case 'error': {
        if (foreground()) void loadLopuModels();
				if (!event.retryable) notice(event.message || 'Lopu hit a snag', { status: 'error', description: event.retryable ? 'You can try again.' : undefined });
				break;
			}
			case 'done': {
				// the balance chip moves from the event's numbers before the
				// account refetch lands (verified-credits design note §4)
				applyLopuTurnBilling({ balanceMicros: next.balanceMicros, costMicros: next.costMicros, billing: next.billing, usage: next.usage });
				break;
			}
			default:
				break;
		}
	};

	// the catalog choice always rides along (the server persists it as the
	// chat's settings); a providerId on top says "think with my provider".
	// Whenever the client knows the chat's own settings (its summary carries a
	// `lopu` block) the provider choice is stated on the wire even when it is
	// null — a pin the server still holds (a refused update, a provider the
	// vault no longer lists) must never route the turn behind the picker's back
	const activeChat = chatId ? state.chats.find((chat) => chat.id === chatId) : null;
	// Unknown/older chats resolve their own saved AI choice on the server;
  // never send an unrelated new-chat default over that choice.
  const knowsChoice = !chatId || !!activeChat?.lopu;
  const statesProvider = knowsChoice || !!(options.settings && 'providerId' in options.settings);
	const body: LopuReplyBody = {
  management: settings.management || 'client',
  ...(!chatId ? { accessMode: lopuAccessMode(settings.accessMode) } : {}),
  ...(continuation ? { continueFromRequestId: continuation.previousRequestId, automaticContinuation: continuation.automatic === true } : {}),
		...(chatId ? { chatId } : {}),
		text: trimmed,
		requestId,
		...(settings.model && (knowsChoice || options.settings?.model) ? { model: settings.model } : {}),
		...(settings.effort && (knowsChoice || options.settings?.effort) ? { effort: settings.effort } : {}),
		...(settings.speed && (knowsChoice || options.settings?.speed) ? { speed: settings.speed } : {}),
		...(statesProvider ? { providerId: settings.providerId ?? null } : {}),
		...(options.context ? { context: options.context } : {}),
		...(options.attachmentIds?.length ? { attachmentIds: options.attachmentIds } : {}),
		...(options.thingIds?.length ? { thingIds: options.thingIds } : {}),
		...(options.confirmations?.length ? { confirmations: options.confirmations } : {})
	};

	let failure: string | null = null;
	let cleanEnd = false;
	// the ⓘ network inspector: this turn's HTTP exchanges and raw stream lines
	beginLopuHttpTrace(requestId);
	try {
		const response = await client.reply(body, { signal: abort.signal });
		await readNdjson(response, onEvent, abort.signal, (line) => {
			if (state.userId === userId && generation === accountGeneration) recordLopuStreamLine(requestId, line);
		});
		cleanEnd = true;
		if (turn.status === 'streaming') commit(markLopuTurnFailed(turn, 'Lopu got cut off before finishing', true));
	} catch (error) {
		if (isAbortError(error) || abort.signal.aborted) {
			commit(markLopuTurnAborted(turn));
		} else {
			// the access gate (403 unverified / 402 no credits) is answered by a
			// Lopu bubble with the friendly copy, never a raw error
			const gate = !isLopuTurnAccepted(turn) ? gateFromError(error) : null;
			if (gate) {
				commit(markLopuTurnGated(turn, gate));
				noteLopuGate(gate, gateBalance(error));
			} else {
				failure = errorText(error, 'Lopu is daydreaming… try again 🔮');
				commit(markLopuTurnFailed(turn, failure, true));
			}
		}
	} finally {
		endLopuHttpTrace(requestId);
		if (controllers.get(requestId) === abort) {
			controllers.delete(requestId);
			deviceTurns.delete(requestId);
		}
	}

	// paints from tool calls that never finished go back to how the page was
	for (const tool of turn.tools) if (tool.status === 'error' && !tool.result) discardToolPaint(tool.id);

	if ((state.userId !== userId || generation !== accountGeneration)) return { ok: false, error: 'The account changed while Lopu was replying', text: trimmed, chatIdKnown: isLopuTurnAccepted(turn) };

	const finalChatId = turn.chatId;
	if (turn.gate && !isLopuTurnAccepted(turn)) {
  pauseLopuQueue(true);
		// the turn stays in the timeline: the viewer's bubble and Lopu's gate
		// bubble (request credits / ask an admin); nothing was persisted
		setState({ sending: controllers.size > 0, streamingId: controllers.keys().next().value ?? null, error: null });
		return { ok: false, error: turn.gate.message, text: '', chatIdKnown: false, gate: turn.gate };
	}
	if (!isLopuTurnAccepted(turn) || !finalChatId) {
		// nothing persisted server-side that we know of — drop the turn, hand
		// the text back to the composer, and say why
		forgetTurn(requestId);
		setState({ sending: controllers.size > 0, streamingId: controllers.keys().next().value ?? null, error: failure });
		if (failure) notice(failure, { status: 'error' });
		return { ok: false, error: failure || 'Lopu did not reply', text: trimmed };
	}

	const assistantRows = buildAssistantMessages(turn, userId);
	if (retryKey && turn.status === 'done') clearLocalCache(retryKey);
	appendMessages(finalChatId, assistantRows);
	upsertChatSummary(finalChatId, turn, assistantRows);
	setState({ sending: controllers.size > 0, streamingId: controllers.keys().next().value ?? null, error: failure });
	if (failure) notice(failure, { status: 'error' });
	// reconcile with the server's view in the background: a chat this turn
	// created gets its server title/settings; a cut-off turn gets whatever
	// the server managed to persist (the turn bubble absorbs those rows)
	if (!chatId) void loadLopuChats();
	if (!turn.messages.length) void loadLopuMessages(finalChatId);
	const stopped = stoppedRequests.has(requestId);
 if (settings.management !== 'server' && cleanEnd && !stopped && !abort.signal.aborted && shouldAutoContinueLopuReply(turn)) {
  // Fresh request IDs let the server persist/account each part independently.
  // Never resend attachments, acceptance callbacks, spent confirmation grants,
  // or an old builder snapshot over changes made by the preceding part.
  const context = continuationContext(options.context);
  return { ok: true, requestId, chatId: finalChatId, next: { options: { settings, context, applyPatches }, continuation: { chatId: finalChatId, previousRequestId: requestId, automatic: true } } };
 }
 if (turn.status !== 'done' || stopped || abort.signal.aborted) pauseLopuQueue(true);
	return { ok: true, requestId, chatId: finalChatId };
};

/** Stop the in-flight reply (what streamed so far is kept). */
export const abortLopuTurn = (): void => {
 pauseLopuQueue(true);
 const turn = Object.values(state.turns).find(turn => turn.chatId === state.activeChatId && isLopuTurnActive(turn));
 if (turn) stoppedRequests.add(turn.requestId);
 if (turn && deviceTurns.has(turn.requestId)) { controllers.get(turn.requestId)?.abort(); return; }
 const pending = [...state.turnOrder].reverse().map(id => state.turns[id]).find(item => item.chatId === state.activeChatId && shouldAutoContinueLopuReply(item));
 if (!turn && pending) { setState(current => ({ recoveryChatIds: current.recoveryChatIds.filter(id => id !== pending.chatId) })); stoppedRequests.add(pending.requestId); void stopAiTaskRequest(pending.requestId).catch(() => notice('Could not stop the recovery.', { status: 'error' })); }
 const runningTask = getAiTasks().find(task => isRunningLopuChatTask(task, state.activeChatId));
 if (!turn && runningTask) { stoppedRequests.add(runningTask.requestId); void stopAiTaskRequest(runningTask.requestId).catch(() => notice('Could not stop the task.', { status: 'error' })); }
 if (turn) void stopAiTaskRequest(turn.requestId).then(() => controllers.get(turn.requestId)?.abort()).catch(() => notice('Could not stop the task. Open Background tasks to try again.', { status: 'error' }));
};

// ——— confirmations (design note §2.4) ——————————————————————————————————————

const setConfirmResolution = (requestId: string, toolId: string, resolution: 'confirmed' | 'declined' | null) => {
	setState((current) => {
		const turn = current.turns[requestId];
		if (!turn) return {};
		const tools = turn.tools.map((tool) => (tool.id === toolId && tool.confirm ? { ...tool, confirm: { ...tool.confirm, resolved: resolution } } : tool));
		return { turns: { ...current.turns, [requestId]: { ...turn, tools, sequence: turn.sequence + 1 } } };
	});
};

export type ConfirmLopuOptions = Pick<SendLopuOptions, 'context' | 'applyPatches'>;

/**
 * The viewer pressed Confirm on a tool card: send the grant back as a normal
 * turn ("Confirmed: …" + confirmations) so the server verifies it and Lopu
 * runs the action. The card is retired first (a grant is never re-sent); a
 * send that never left the client puts it back so they can try again.
 */
export const confirmLopuTool = async (requestId: string, toolId: string, options: ConfirmLopuOptions = {}): Promise<SendLopuResult> => {
	const turn = state.turns[requestId];
	const tool = turn?.tools.find((entry) => entry.id === toolId);
	const confirm = tool?.confirm;
	if (!turn || !confirm) return { ok: false, error: 'That confirmation is gone — ask Lopu again', text: '' };
	if (!isLopuConfirmUsable(confirm)) {
		notice('That confirmation expired — ask Lopu again and confirm afresh', { status: 'info' });
		return { ok: false, error: 'That confirmation expired', text: '' };
	}
	if (!turn.chatId) return { ok: false, error: 'That conversation is gone', text: '' };
	if (state.activeChatId !== turn.chatId) selectLopuChat(turn.chatId);
	setState((current) => (current.turns[requestId] ? { turns: { ...current.turns, [requestId]: resolveLopuToolConfirm(current.turns[requestId], toolId, 'confirmed') } } : {}));
	const result = await sendLopuMessage(confirmationMessageText(confirm), {
		...(options.context ? { context: options.context } : {}),
		...(options.applyPatches !== undefined ? { applyPatches: options.applyPatches } : {}),
		confirmations: [{ key: confirm.key, token: confirm.token }]
	});
	if (result.ok === false && !result.chatIdKnown) setConfirmResolution(requestId, toolId, null);
	return result;
};

/** The viewer pressed Cancel: the card is retired locally; nothing is sent. */
export const declineLopuTool = (requestId: string, toolId: string): void => {
	setConfirmResolution(requestId, toolId, 'declined');
};

// ——— selectors ———————————————————————————————————————————————————————————

export const selectLopuStreaming = (snapshot: LopuStoreState): LopuTurnState | null =>
	snapshot.streamingId ? snapshot.turns[snapshot.streamingId] ?? null : null;

// A new conversation (chatId null) shows only the turn being sent from it and
// an access-gate answer: a reply the server never bound to a chat has no
// conversation to continue, so it must not linger there as an empty bubble.
export const selectLopuTurnsForChat = (snapshot: LopuStoreState, chatId: string | null): LopuTurnState[] =>
	snapshot.turnOrder.map((id) => snapshot.turns[id]).filter((turn): turn is LopuTurnState =>
		!!turn && turn.chatId === chatId && (chatId !== null || isLopuTurnActive(turn) || !!turn.gate));

export const selectLopuChatSummary = (snapshot: LopuStoreState, chatId: string | null): LopuChatSummary | null =>
	chatId ? snapshot.chats.find((chat) => chat.id === chatId) ?? null : null;

export const selectLopuMessages = (snapshot: LopuStoreState, chatId: string | null): ChatMessage[] =>
	chatId ? snapshot.messages[chatId] ?? EMPTY_MESSAGES : EMPTY_MESSAGES;

/** id → label for every catalog model (status lines, chips). */
export const selectLopuModelLabels = (snapshot: LopuStoreState): Record<string, string> => {
	const out: Record<string, string> = {};
	for (const model of snapshot.models) out[model.id] = model.label || model.id;
	return out;
};

/** id → name for every vault provider. */
export const selectLopuProviderNames = (snapshot: LopuStoreState): Record<string, string> => {
	const out: Record<string, string> = {};
	for (const provider of snapshot.vaultProviders) out[provider.id] = provider.name;
	return out;
};

/** Test/HMR hook: reset the module state (never called by the app). */
export const resetLopuStoreForTests = () => {
	for (const controller of controllers.values()) controller.abort();
	controllers.clear();
	deviceTurns.clear();
 stoppedRequests.clear();
	client = null;
	undoSnapshots.clear();
	streamingComponentRefs.clear();
	state = createInitialState();
	emit();
};

let recoveringTasks = false;
const recoveredTaskVersions = new Map<string, string>();
// Without a running task there is nothing to watch: check at most once a
// minute (and on return to the window) instead of every poll tick.
const IDLE_TASK_REFRESH_MS = 60_000;
const hasRunningTask = () => getAiTasks().some(task => task.status === 'running' || task.workflowStatus === 'running');
export const recoverLopuBackgroundTasks = async () => {
 if (recoveringTasks || !state.userId) return;
 if (!hasRunningTask() && Date.now() - lastTaskRefreshAt < IDLE_TASK_REFRESH_MS) return;
 lastTaskRefreshAt = Date.now();
 recoveringTasks = true;
 const owner = state.userId, generation = accountGeneration;
 try {
  await refreshAiTasks();
  for (const task of getAiTasks()) {
   if (task.path !== '/api/v1/lopu/chats/reply' || controllers.has(task.requestId) || (task.chatId && state.recoveryChatIds.includes(task.chatId))) continue;
   if (task.status === 'completed' && task.chatId !== state.activeChatId && !state.turns[task.requestId]) continue;
   const versionKey = `${generation}:${task.id}`;
   if (recoveredTaskVersions.get(versionKey) === task.updatedAt) continue;
   if (task.status === 'completed' && state.turns[task.requestId]?.status === 'done') continue;
   const result = await readAiTaskOutput(task);
   if (state.userId !== owner || accountGeneration !== generation) return;
   if (!result) continue;
   if (!result.output || !result.task.contentType.includes('ndjson')) continue;
   let turn = initialLopuTurn({ requestId: task.requestId, chatId: task.chatId, userText: '', accepted: !!task.chatId });
   const response = new Response(result.output, { headers: { 'Content-Type': 'application/x-ndjson' } });
   await readNdjson(response, event => { turn = reduceLopuTurn(turn, event); });
   if (result.task.status !== 'running' && isLopuTurnActive(turn)) turn = markLopuTurnFailed(turn, result.task.error || 'Reply interrupted. Continue from the saved output.', true);
   if (state.userId !== owner || accountGeneration !== generation) return;
   // Output that never named a saved chat (a task stopped before the user
   // turn was persisted) has nothing to show or continue.
   if (!turn.chatId) { recoveredTaskVersions.set(versionKey, task.updatedAt); continue; }
   await loadLopuMessages(turn.chatId);
   if (state.userId !== owner || accountGeneration !== generation) return;
   rememberTurn(turn);
   recoveredTaskVersions.set(versionKey, task.updatedAt);
   const latest = getAiTasks().find(candidate => candidate.chatId === turn.chatId && candidate.path === task.path);
   const workflowRunning = getAiTasks().some(candidate => candidate.chatId === turn.chatId && candidate.workflowStatus === 'running');
   if (latest?.id === task.id && task.management !== 'server' && !workflowRunning && task.status === 'needs-attention' && !stoppedRequests.has(task.requestId) && turn.chatId && shouldAutoContinueLopuReply(turn)) {
    void resumeLopuChat(turn.chatId, turn.requestId, true);
   }
   if (recoveredTaskVersions.size > 150) recoveredTaskVersions.delete(recoveredTaskVersions.keys().next().value!);
  }
 } finally { recoveringTasks = false; }
};

/** Explicit continuation is protocol metadata, never inferred from typed text. */
export const resumeLopuChat = (chatId: string, previousRequestId: string, automatic = false) => {
 const savedSettings = settingsFromChat(state.chats.find(chat => chat.id === chatId));
 return sendLopuMessage(LOPU_CONTINUE_PROMPT, { chatId, ...(savedSettings ? { settings: savedSettings } : {}), continuation: { previousRequestId, automatic }, applyPatches: true });
};
