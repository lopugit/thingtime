import { ownsPlanAdmission, type OwnedPlanAdmission } from '../ai/chatgptPlanAdmissionCore';
import { Binary } from 'mongodb';
import { normalizeReadReferences, type LopuReadReference } from '../lopu/readContext';
import { transcriptForTurn } from '../lopu/transcriptCheck';
import { lopuAccessMode, type LopuAccessMode } from '../lopu/accessMode';
// Lopu conversations — the assistant's chats, stored as messenger rows.
//
// A Lopu chat is an ordinary `chat` thing (group, exactly one member: the
// user) discriminated by crystal.externalSource { access: 'lopu', provider:
// 'lopu' }. There is no Lopu user thing: assistant turns are chat-message rows
// OWNED BY THE USER that carry a read-only externalSource with role
// 'assistant' — the deviceLiveAi mirror pattern — so every existing messenger
// read path (list, messages, reactions, receipts) renders them unchanged and
// the generic /api/v1/things paths keep refusing the kinds. Every util here
// gates on active membership (resolveChatAccess) AND the lopu discriminator,
// then writes through the accounted messenger writers. FUNDAMENTALS §3 shape:
// turns stay relational child rows; the chat carries only the bounded
// replace-on-write lastMessage preview plus a small `lopu` settings block.
//
// Settings (`crystal.lopu`): { model, effort, speed } are the conversation's
// preference, validated here against the static base catalog
// (AI_WORKFLOW_BASE_MODELS). null means "catalog default", which the reply
// route resolves through the admin defaults + provider availability
// (api/utils/ai/models.ts) on every turn. `providerId` pins one of the owner's
// own Secure Vault AI connections (design note §1.3) — null means Thingtime's
// models; the id is validated for shape here and for ownership on write.
// `turns` counts persisted assistant replies and `lastModel` remembers the
// provider-native id that answered last.
import { canAutomaticallyResume } from '../lopu/continuationCore';
import { createHash, randomUUID } from 'node:crypto';

import { MAX_CHAT_NAME_CHARS, MAX_MESSAGE_CHARS } from '~/schemas/registry';
import { prepareAttachmentCascadeForThing, createReadyAttachmentMessageInsertHook } from '../attachments/attachments';
import { splitLiveMessageText } from '../devices/deviceLiveAiCore';
import { hasUserVaultProvider } from '../lopu/userVault';
import { safeVaultId } from '../lopu/userVaultCore';
import { getThingsCollection, getHomeThingsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import {
	AI_MODEL_EFFORT_LABELS,
	getAiWorkflowBaseModel,
	parseAiWorkflowModelOptionId,
	type AiModelEffort,
	type AiModelSpeed
} from '../settings/prConflictResolverModelWaterfallCore';
import { LOPU_MAX_TOOL_CALLS, publicLopuMessageMeta, type PublicLopuMessageMeta, type PublicLopuToolCall } from './externalAi';
import {
	chatListEntryFor,
	chatPreviewOf,
	insertChatMember,
	listChatsById,
	projectMessages,
	resolveChatAccess,
	type ChatAccess,
	type ChatListEntry,
	type PublicChatMessage
} from './messenger';
import { messageIdForRequest, normalizedMessengerRequestId } from './messengerMediaCore';
import { boundedTrimmed, fail, newThingDoc, type Fail } from './shared';
import { firstAllowed } from '../lopu/firstAllowed';
import { canViewInherited, readableReceipts, tokenLimitsReads, type Viewer } from '../things/things';
import { deleteMessengerThing, deleteMessengerThings, insertMessengerThing, updateMessengerThing, withMessengerStorageTransaction } from './storage';

export const LOPU_CHAT_SHARE_ID_PREFIX = 'lopu-chat-';
export const DEFAULT_LOPU_CHAT_NAME = 'Lopu';
export const LOPU_CHAT_TOPIC = 'Lopu, the Thingtime assistant';
export const LOPU_ASSISTANT_LABEL = 'Lopu';
// A quota-accounted thing per conversation is already bounded by storage; the
// cap only keeps the list endpoint honest for a runaway client.
export const MAX_LOPU_CHATS_PER_USER = 500;
export const MAX_LISTED_LOPU_CHATS = 300;
export const DEFAULT_LISTED_LOPU_CHATS = 100;
// Typed input accepts 8k and voice accepts 12k. Bounded attached Thing/page
// references can extend the persisted turn to 16k, split into 4k message rows.
export const LOPU_USER_TURN_MAX_CHARS = 16000;
export const LOPU_HISTORY_MAX_CHARS = 60_000;
export const DEFAULT_LOPU_HISTORY_TURNS = 40;
export const MAX_LOPU_HISTORY_TURNS = 200;
export const LOPU_EMPTY_REPLY_TEXT = 'Lopu went quiet for a moment — ask again in a little while.';

// The chat-level discriminator; assistant rows add role/authorName/messageId
// and flip readOnly (lopuAssistantSource). Both project through
// publicExternalAiSource as the 'lopu' access branch.
export const LOPU_CHAT_SOURCE = Object.freeze({
	access: 'lopu',
	provider: 'lopu',
	sourceId: 'lopu',
	label: LOPU_ASSISTANT_LABEL,
	connector: 'thingtime',
	readOnly: false
} as const);

export type LopuChatSettings = {
 accessMode?: LopuAccessMode;
 management?: 'client' | 'server';
	model: string | null; // provider-native id from AI_WORKFLOW_BASE_MODELS; null = catalog default
	effort: AiModelEffort | null; // null = catalog default (the reply route inherits the admin default effort); 'default' on the wire means the provider's own default
	speed: AiModelSpeed | null; // null = catalog default (the admin default speed, else 'normal')
	providerId?: string | null; // one of the owner's Secure Vault provider connections; null/absent = Thingtime's models
};
export type LopuChatState = LopuChatSettings & { turns: number; lastModel: string | null; archived?: boolean };
export type LopuChatSettingsInput = { accessMode?: unknown; management?: unknown; model?: unknown; effort?: unknown; speed?: unknown; providerId?: unknown };
export type LopuTurnProvider = NonNullable<PublicLopuMessageMeta['provider']>;
export type LopuAssistantTurnMeta = {
	deviceTranscript?: true;
	model?: unknown;
	effort?: unknown;
	speed?: unknown;
	provider?: unknown;
	// the vault connection's name on a 'vault' turn (design note §1.3)
	providerLabel?: unknown;
	usage?: unknown;
	// accounting (verified-access design note §2): who paid, the list price in
	// micros, whether the model was priced, the balance after the debit
	billing?: unknown;
	costMicros?: unknown;
	priced?: unknown;
	balanceMicros?: unknown;
	toolCalls?: unknown;
	stopReason?: unknown;
	continuationSafe?: boolean;
	recoveryFailures?: number;
};
/** `added` is the transcript that a recording was sent with. It counts against no limit, so it is never cut. */
export type LopuHistoryTurn = { role: 'user' | 'assistant'; text: string; added?: string };

// A Lopu conversation in the messenger list-entry shape plus its own model
// settings (`crystal.lopu`), so the client can adopt a chat's model/effort/
// speed when it is selected without a second round trip.
export type LopuChatEntry = ChatListEntry & { lopu: LopuChatState };
export type LopuChatResult = Fail | { ok: true; chat: LopuChatEntry };
export type ListLopuChatsResult = Fail | { ok: true; chats: LopuChatEntry[] };
export type GetLopuChatResult = Fail | { ok: true; chat: LopuChatEntry; myMember: ChatListEntry['myMember']; settings: LopuChatState };
export type DeleteLopuChatResult = Fail | { ok: true };
// `message` is the first (usually only) row; `messages` lists every segment.
export type LopuUserTurnResult = Fail | { ok: true; message: PublicChatMessage; messages: PublicChatMessage[]; existing?: boolean };
export type LopuAssistantTurnResult = Fail | { ok: true; messages: PublicChatMessage[]; existing?: boolean };
export type LoadLopuHistoryResult = Fail | { ok: true; history: LopuHistoryTurn[]; chars: number; truncated: boolean; attachmentIds?: string[]; readReferences?: LopuReadReference[]; recordingJobId?: string };

export const EMPTY_LOPU_SETTINGS: LopuChatSettings = Object.freeze({ model: null, effort: null, speed: null, providerId: null });

const EFFORT_VALUES: readonly string[] = Object.keys(AI_MODEL_EFFORT_LABELS);
const isEffort = (value: unknown): value is AiModelEffort => typeof value === 'string' && EFFORT_VALUES.includes(value);
const baseModelOf = (id: string | null) => (id ? getAiWorkflowBaseModel(id) : null);
const clampInt = (value: unknown, fallback: number, min: number, max: number): number => {
	const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
	if (!Number.isFinite(num)) return fallback;
	return Math.min(Math.max(min, Math.floor(num)), max);
};
const chunk = <T>(items: T[], size: number): T[][] => {
	const out: T[][] = [];
	for (let offset = 0; offset < items.length; offset += size) out.push(items.slice(offset, offset + size));
	return out;
};

// ── pure parts (unit-tested without Mongo) ──

export const isLopuSource = (source: unknown): boolean =>
	!!source && typeof source === 'object' && (source as any).access === 'lopu' && (source as any).provider === 'lopu';

export const isLopuChatDoc = (chat: unknown): boolean => isLopuSource((chat as any)?.crystal?.externalSource);

export const lopuChatShareId = (): string => `${LOPU_CHAT_SHARE_ID_PREFIX}${randomUUID()}`;

// Row ids are owner-scoped hashes of the client's requestId (same rule as
// sendMessage), so a retried turn collides with itself and never with another
// user. Segment n > 0 keys off `<requestId>:<n>`; the assistant reply keys off
// `<requestId>:assistant[:<n>]`.
export const lopuUserMessageShareId = (viewerId: string, requestId: string, segmentIndex = 0): string =>
	messageIdForRequest(viewerId, segmentIndex === 0 ? requestId : `${requestId}:${segmentIndex}`);

export const lopuAssistantMessageShareId = (viewerId: string, requestId: string, segmentIndex = 0): string =>
	messageIdForRequest(viewerId, segmentIndex === 0 ? `${requestId}:assistant` : `${requestId}:assistant:${segmentIndex}`);

export const lopuAssistantSource = (requestId: string, segmentIndex: number, segmentCount: number) => ({
	...LOPU_CHAT_SOURCE,
	readOnly: true as const,
	role: 'assistant' as const,
	authorName: LOPU_ASSISTANT_LABEL,
	messageId: requestId,
	revision: 1,
	segmentIndex,
	segmentCount
});

// Reads a stored crystal.lopu block back into the public settings shape —
// forgiving, so a row written by a newer catalog never breaks the read path.
export const lopuChatStateOf = (value: unknown): LopuChatState => {
	const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
	const model = typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim().slice(0, 128) : null;
	const effort = isEffort(raw.effort) ? raw.effort : null;
	const speed = raw.speed === 'fast' ? 'fast' : raw.speed === 'normal' ? 'normal' : null;
	const turns = Number.isSafeInteger(raw.turns) && Number(raw.turns) >= 0 ? Number(raw.turns) : 0;
	const lastModel = typeof raw.lastModel === 'string' && raw.lastModel.trim() ? raw.lastModel.trim().slice(0, 128) : null;
	const providerId = safeVaultId(raw.providerId);
	return { model, effort, speed, providerId, turns, lastModel, accessMode: lopuAccessMode(raw.accessMode), ...(raw.management === 'client' || raw.management === 'server' ? { management: raw.management } : {}), ...(raw.archived === true ? { archived: true } : {}) };
};

const withLopuState = (entry: ChatListEntry, lopu: unknown): LopuChatEntry => ({ ...entry, lopu: lopuChatStateOf(lopu) });

export type NormalizedLopuChatSettings = { ok: true; settings: LopuChatSettings; changed: boolean };

// Validates a requested { model?, effort?, speed? } against the static base
// catalog. `model` also accepts a composed option id (`claude-opus-5:high:fast`)
// whose segments become effort/speed. undefined keeps the current value; null
// or '' resets a field to "catalog default". An effort/speed the chosen model
// does not offer is a 400 when it was asked for in this call, and is clamped
// (prefer 'high', else the model's last tier; fast → normal) when it was only
// inherited from the previous settings under a model switch. Availability and
// admin enable flags are the reply route's concern (api/utils/ai/models.ts).
// `providerId` is shape-checked here (a Secure Vault record id); ownership is
// verified by the Mongo-backed writers below.
export const normalizeLopuChatSettings = (input: LopuChatSettingsInput, current: LopuChatSettings = EMPTY_LOPU_SETTINGS): Fail | NormalizedLopuChatSettings => {
	if (input.accessMode !== undefined && input.accessMode !== 'ask' && input.accessMode !== 'full') return fail(400, 'accessMode must be ask or full.');
	const accessMode = lopuAccessMode(input.accessMode ?? current.accessMode);
	let management = current.management;
 if (input.management !== undefined) {
  if (input.management !== 'client' && input.management !== 'server') return fail(400, 'management must be client or server.');
  management = input.management;
 }
	let model = current.model;
	let effort = current.effort;
	let speed = current.speed;
	let providerId = current.providerId ?? null;
	let effortExplicit = false;
	let speedExplicit = false;

	if (input.providerId !== undefined) {
		if (input.providerId === null || input.providerId === '') {
			providerId = null;
		} else {
			const id = safeVaultId(input.providerId);
			if (!id) return fail(400, 'providerId must be one of your Secure Vault provider ids');
			providerId = id;
		}
	}

	if (input.model !== undefined) {
		if (input.model === null || input.model === '') {
			model = null;
		} else if (typeof input.model !== 'string') {
			return fail(400, 'model must be a catalog model id');
		} else {
			const choice = parseAiWorkflowModelOptionId(input.model.trim());
			if (!choice) return fail(400, `Unknown model "${input.model.trim().slice(0, 64)}"`);
			model = choice.model === 'default' ? null : choice.model;
			if (choice.effort) {
				effort = choice.effort;
				effortExplicit = true;
			}
			if (choice.speed === 'fast') {
				speed = 'fast';
				speedExplicit = true;
			}
		}
	}
	if (input.effort !== undefined) {
		if (input.effort === null || input.effort === '') {
			effort = null;
		} else if (!isEffort(input.effort)) {
			return fail(400, `effort must be one of ${EFFORT_VALUES.join(', ')}`);
		} else {
			effort = input.effort;
		}
		effortExplicit = true;
	}
	if (input.speed !== undefined) {
		if (input.speed === null || input.speed === '') {
			speed = null;
		} else if (input.speed !== 'normal' && input.speed !== 'fast') {
			return fail(400, 'speed must be "normal" or "fast"');
		} else {
			speed = input.speed;
		}
		speedExplicit = true;
	}

	const base = baseModelOf(model);
	if (base) {
		if (effort && !base.efforts.includes(effort)) {
			if (effortExplicit) return fail(400, `${base.label} does not offer ${effort} effort`);
			effort = base.efforts.includes('high') ? 'high' : base.efforts[base.efforts.length - 1] ?? null;
		}
		if (speed === 'fast' && !base.speeds.includes('fast')) {
			if (speedExplicit) return fail(400, `${base.label} has no fast lane`);
			speed = null;
		}
	}

	const settings: LopuChatSettings = { accessMode, model, effort, speed, providerId, ...(management ? { management } : {}) };
	const changed = accessMode !== lopuAccessMode(current.accessMode) || settings.management !== current.management ||
		settings.model !== current.model ||
		settings.effort !== current.effort ||
		settings.speed !== current.speed ||
		settings.providerId !== (current.providerId ?? null);
	return { ok: true, settings, changed };
};

export const LOPU_PROVIDER_NOT_IN_VAULT_ERROR = 'That AI provider is not in your Secure Vault';

// A pinned providerId must name one of the viewer's own provider connections
// (never someone else's, never a deleted one) before it is stored.
const assertOwnVaultProvider = async (viewerId: string, providerId: string | null, ownedPlan?: OwnedPlanAdmission | null): Promise<Fail | null> =>
	!providerId || ownsPlanAdmission(ownedPlan, viewerId, providerId) || (await hasUserVaultProvider(viewerId, providerId)) ? null : fail(400, LOPU_PROVIDER_NOT_IN_VAULT_ERROR);

export type LopuHistoryRow = {
	added?: string;
	crystal?: {
		text?: unknown;
		deletedAt?: unknown;
		systemType?: unknown;
		externalSource?: { role?: unknown; messageId?: unknown; access?: unknown; provider?: unknown } | null;
		lopu?: { role?: unknown; requestId?: unknown; segmentIndex?: unknown; toolCalls?: unknown } | null;
	} | null;
};

const historyRole = (row: LopuHistoryRow): 'user' | 'assistant' =>
	row.crystal?.externalSource?.role === 'assistant' || row.crystal?.lopu?.role === 'assistant' ? 'assistant' : 'user';

const historyTurnKey = (row: LopuHistoryRow): string | null => {
	const key = row.crystal?.lopu?.requestId ?? row.crystal?.externalSource?.messageId;
	return typeof key === 'string' && key ? key : null;
};

// Only server-written first-party assistant rows carry receipts. Reuse the
// public projection: never pass raw tool inputs, result objects or grants to a
// future model turn. A receipt describes a past outcome, not current state or
// permission to repeat an action.
const historyToolReceipts = (row: LopuHistoryRow): PublicLopuToolCall[] => {
	const source = row.crystal?.externalSource;
	if (source?.access !== 'lopu' || source.provider !== 'lopu' || source.role !== 'assistant') return [];
	const meta = publicLopuMessageMeta(row.crystal?.lopu);
	return meta?.role === 'assistant' && (meta.segmentIndex === 0 || meta.toolReceiptOffset === meta.segmentIndex * LOPU_MAX_TOOL_CALLS) ? meta.toolCalls ?? [] : [];
};

const historicalReceiptText = (receipts: PublicLopuToolCall[]): string => receipts.length
	? `\n\nRecorded tool receipts from this earlier turn (historical outcomes, not current state or authorization; verify current state before acting):\n${JSON.stringify(receipts)}`
	: '';

// Folds persisted rows (oldest first) into model turns: segments of one
// persisted turn (same requestId) concatenate exactly (splitLiveMessageText
// preserves every code point), any other back-to-back same-role rows join as
// paragraphs, deleted/system rows vanish. Keeps the newest `limit` turns and
// then the newest turns that fit in `maxChars`; if even the newest turn alone
// overflows, its tail survives.
export const buildLopuHistory = (
	rowsOldestFirst: LopuHistoryRow[],
	opts: { limit?: number; maxChars?: number } = {}
): { history: LopuHistoryTurn[]; chars: number; truncated: boolean } => {
	const limit = clampInt(opts.limit, DEFAULT_LOPU_HISTORY_TURNS, 1, MAX_LOPU_HISTORY_TURNS);
	const maxChars = clampInt(opts.maxChars, LOPU_HISTORY_MAX_CHARS, 1, LOPU_HISTORY_MAX_CHARS);
	const turns: Array<{ role: 'user' | 'assistant'; text: string; key: string | null; receipts: PublicLopuToolCall[]; added: string }> = [];
	for (const row of rowsOldestFirst) {
		if (!row?.crystal || row.crystal.deletedAt || row.crystal.systemType) continue;
		const text = typeof row.crystal.text === 'string' ? row.crystal.text : '';
		const receipts = historyToolReceipts(row);
		if (!text.trim() && !receipts.length) continue;
		const role = historyRole(row);
		const key = historyTurnKey(row);
		const last = turns[turns.length - 1];
		if (last && last.role === role) {
			last.text += last.key && last.key === key ? text : `\n\n${text}`;
			last.receipts.push(...receipts);
			last.added += row.added ?? '';
			continue;
		}
		turns.push({ role, text, key, receipts, added: row.added ?? '' });
	}
	const kept = turns.slice(-limit);
	let truncated = kept.length < turns.length;
	let chars = 0;
	const history: LopuHistoryTurn[] = [];
	for (let index = kept.length - 1; index >= 0; index -= 1) {
		const turn = kept[index]!;
		const receiptText = historicalReceiptText(turn.receipts);
		// Never emit a partial receipt if a caller chooses a tiny context budget.
		const text = turn.text + (receiptText.length <= maxChars ? receiptText : '');
		if (receiptText.length > maxChars) truncated = true;
		const added = turn.added ? { added: turn.added } : {};
		if (!text.trim()) continue;
		if (chars + text.length > maxChars) {
			if (!history.length) {
				const tail = text.slice(-maxChars);
				history.unshift({ role: turn.role, text: tail, ...added });
				chars += tail.length;
			}
			truncated = true;
			break;
		}
		history.unshift({ role: turn.role, text, ...added });
		chars += text.length;
	}
	return { history, chars, truncated };
};

// ── gate ──

const resolveLopuChat = async (viewerId: string, chatId: unknown): Promise<ChatAccess | Fail> => {
	const access = await resolveChatAccess(viewerId, chatId, { requireActive: true });
	if ('ok' in access && access.ok === false) return access;
	const { chat } = access as ChatAccess;
	if (!isLopuChatDoc(chat)) return fail(400, 'That chat is not a Lopu conversation');
	return access as ChatAccess;
};

// Re-checks membership INSIDE the write transaction (sendMessage does the
// same): a concurrent delete must not resurrect a row into a dead chat.
const assertLopuChatLive = async (things: any, chat: any, member: any, viewerId: string, session: any, expectedProviderId?: string): Promise<void> => {
	const [freshChat, freshMember] = await Promise.all([
		things.findOne({ shareId: chat.shareId, thingtime: 'chat' } as any, { session }),
		things.findOne({ shareId: member.shareId, thingtime: 'chat-member', ownerId: viewerId } as any, { session })
	]);
	if (!freshChat || !freshMember || freshMember.crystal?.state !== 'active' ||
		(expectedProviderId !== undefined && (freshChat.ownerId !== viewerId || freshChat.crystal?.lopu?.providerId !== expectedProviderId || freshChat.crystal?.lopu?.archived === true))) throw new Error('lopu_membership_changed');
};

const isDuplicateWrite = (error: any): boolean => error?.code === 11000 || !!error?.errorLabels?.includes?.('UnknownTransactionCommitResult');

const previewOf = (lastRow: any, fullText: string) => ({
	...chatPreviewOf(lastRow),
	text: fullText.slice(0, 140),
	...(lastRow.crystal?.externalSource ? { externalSource: lastRow.crystal.externalSource } : {})
});

/** The credential that wrote a chat or a message (`ScopedActor.writer`); null is the owner.
 * Every function that writes or reads one for a turn requires it. */
export type LopuWriter = string | null | undefined;

/** The messages a turn reads: the owner's, and those of the credential that asks. */
const readBy = (writer: LopuWriter) => ({ writtenBy: { $in: writer ? [null, writer] : [null] } });
/** Whether a credential with a read limit may not read this chat. It still has the messages that it wrote there. */
export const readsOnlyItsOwn = async (chat: any, viewer: Viewer): Promise<boolean> => tokenLimitsReads(viewer) && !(await canViewInherited(chat, viewer));
const readIn = async (chat: any, writer: LopuWriter, viewer: Viewer) => (writer && (await readsOnlyItsOwn(chat, viewer)) ? { writtenBy: writer } : readBy(writer));

/** The credential on a chat or message row. The direct chat is always the owner's, also when its row names a credential. */
const writerOf = (row: any): string | null => (row?.shareId === lopuDirectChatId(String(row?.ownerId)) ? null : row?.writtenBy ?? null);
/** The ids of the given chats and messages that a turn leaves out, whichever way it finds them. */
export const writtenByOthers = async (ids: string[], writer: LopuWriter): Promise<Set<string>> => {
	if (!ids.length) return new Set();
	const rows = await (await getThingsCollection()).find({ shareId: { $in: ids }, thingtime: { $in: ['chat', 'chat-message'] }, writtenBy: { $nin: readBy(writer).writtenBy.$in } } as any).project({ shareId: 1, ownerId: 1, writtenBy: 1 }).toArray();
	return new Set(rows.filter(writerOf).map((row: any) => String(row.shareId)));
};
const sameWriter = (row: any, writer: LopuWriter) => (row.writtenBy ?? null) === (writer ?? null);
/** Whether this credential started the chat. */
export const startedBy = (chat: any, writer: LopuWriter): boolean => !!writer && writerOf(chat) === writer;
/** Refuses a credential that writes into a chat which it did not start. */
export const startedByWriter = async (chatId: string, writer: LopuWriter): Promise<Fail | null> =>
	!writer || startedBy(await (await getThingsCollection()).findOne({ shareId: chatId, thingtime: 'chat' } as any, { projection: { shareId: 1, ownerId: 1, writtenBy: 1 } }), writer) ? null : fail(404, 'Chat not found');
const stamp = (writer: LopuWriter) => (writer ? { writtenBy: writer } : {});

const messageRow = (
	viewerId: string,
	chatId: string,
	shareId: string,
	text: string,
	createdAt: Date,
	extra: Record<string, unknown>,
	writer: LopuWriter
) => {
	const doc = newThingDoc('chat-message', {
		ownerId: viewerId,
		targetId: chatId,
		shareId,
		crystal: { text, threadRootId: null, replyToId: null, editedAt: null, deletedAt: null, systemType: null, systemMeta: null, ...extra }
	});
	doc.createdAt = createdAt;
	doc.updatedAt = createdAt;
	return { ...doc, ...stamp(writer) };
};

const turnRows = async (things: any, chatId: string, requestId: string, role: 'user' | 'assistant'): Promise<any[]> =>
	things
		.find({ thingtime: 'chat-message', targetId: chatId, 'crystal.lopu.requestId': requestId, 'crystal.lopu.role': role } as any)
		.sort({ createdAt: 1, shareId: 1 })
		.toArray();

// ── chats ──

export const stableLopuChatId = (viewerId: string, key: string) =>
	`${LOPU_CHAT_SHARE_ID_PREFIX}${createHash('sha256').update(`${viewerId}:${key}`).digest('hex')}`;

// The viewer's fixed 1:1 conversation with Lopu: what "New message → Lopu"
// and incoming shares open, found-or-created the way a DM with a person is.
// Its id is stable per account, so concurrent opens converge on one chat.
// Other creation keys are namespaced (`device-turn:`, `transcript:`,
// `voice-capture:`, `recording:`), so this bare key cannot collide with them.
export const LOPU_DIRECT_CREATION_KEY = 'direct';
export const lopuDirectChatId = (viewerId: string): string => stableLopuChatId(viewerId, LOPU_DIRECT_CREATION_KEY);

export const createLopuChat = async (
	viewerId: string,
	input: LopuChatSettingsInput & { title?: unknown } = {},
	identity: { creationKey: string; transcriptProviderId?: string } | undefined,
	ownedPlan: OwnedPlanAdmission | null | undefined,
	writer: LopuWriter
): Promise<LopuChatResult> => {
	const stableId = identity ? stableLopuChatId(viewerId, identity.creationKey) : null;
	if (stableId) { const existing = await getLopuChat(viewerId, stableId); if (existing.ok) return existing; }
	const wantsTitle = input.title !== undefined && input.title !== null && input.title !== '';
	const title = wantsTitle ? boundedTrimmed(input.title, MAX_CHAT_NAME_CHARS) : null;
	if (wantsTitle && !title) return fail(400, 'That title did not survive validation');
	const normalized = normalizeLopuChatSettings(input);
	if (normalized.ok === false) return normalized;
	// Device transcript import records its opaque connection name on a newly
	// created chat. It cannot give that pin inference or tool authority.
	const transcriptPin = identity?.creationKey.startsWith('device-turn:') && identity.transcriptProviderId === normalized.settings.providerId;
	const foreignProvider = transcriptPin ? null : await assertOwnVaultProvider(viewerId, normalized.settings.providerId, ownedPlan);
	if (foreignProvider) return foreignProvider;

	const things = await getThingsCollection();
	const count = await things.countDocuments({ thingtime: 'chat', ownerId: viewerId, 'crystal.externalSource.provider': 'lopu' } as any);
	if (count >= MAX_LOPU_CHATS_PER_USER) return fail(400, 'Tidy up some older Lopu conversations first');

	const chat = newThingDoc('chat', {
		shareId: stableId || lopuChatShareId(),
		ownerId: viewerId,
		targetId: null,
		crystal: {
			chatType: 'group',
			name: title || DEFAULT_LOPU_CHAT_NAME,
			topic: LOPU_CHAT_TOPIC,
			communityId: null,
			sectionId: null,
			channelVisibility: null,
			dmKey: null,
			externalSource: { ...LOPU_CHAT_SOURCE, ...(identity?.creationKey === LOPU_DIRECT_CREATION_KEY ? { direct: true } : {}) },
			lopu: { ...normalized.settings, turns: 0, lastModel: null }
		}
	});
	try {
		await withMessengerStorageTransaction(async (session) => {
			await insertMessengerThing(things, { ...chat, ...stamp(writer) } as any, { session });
			await insertChatMember(chat.shareId, viewerId, { role: 'owner', state: 'active' }, session);
		});
	} catch (error) {
		if (stableId && isDuplicateWrite(error)) return getLopuChat(viewerId, stableId);
		throw error;
	}
	const entry = await chatListEntryFor(viewerId, chat.shareId);
	if (entry.ok === false) return entry;
	return { ok: true, chat: withLopuState(entry.chat, chat.crystal.lopu) };
};

export type OpenLopuDirectChatResult = Fail | { ok: true; chat: LopuChatEntry; existing: boolean };

// Reads the direct chat without creating one (null = none yet). An archived
// direct chat is restored first: the reply route refuses turns into archived
// chats, and opening Lopu like a person must always land somewhere sendable.
export const findLopuDirectChat = async (viewerId: string): Promise<OpenLopuDirectChatResult | null> => {
	const found = await getLopuChat(viewerId, lopuDirectChatId(viewerId));
	if (found.ok === false) return found.status === 404 ? null : found;
	if (!found.settings.archived) return { ok: true, chat: found.chat, existing: true };
	const restored = await updateLopuChat(viewerId, found.chat.id, { archived: false });
	return restored.ok === false ? restored : { ok: true, chat: restored.chat, existing: true };
};

// Find-or-create. Settings in `input` apply only when the chat is created;
// a fresh direct chat is always named "Lopu" (renaming it later is fine).
export const openLopuDirectChat = async (
	viewerId: string,
	input: LopuChatSettingsInput = {},
	ownedPlan?: OwnedPlanAdmission | null
): Promise<OpenLopuDirectChatResult> => {
	const found = await findLopuDirectChat(viewerId);
	if (found) return found;
	const { accessMode, management, model, effort, speed, providerId } = input;
	const created = await createLopuChat(viewerId, { accessMode, management, model, effort, speed, providerId }, { creationKey: LOPU_DIRECT_CREATION_KEY }, ownedPlan, null);
	return created.ok === false ? created : { ok: true, chat: created.chat, existing: false };
};

// Lopu chats are always owned by their one member, so the list is an owner
// query rather than a walk over every membership; the rows then take the
// same summary path as /api/v1/chats (unread, preview, membership).
export const listLopuChats = async (viewerId: string, input: { limit?: unknown; allowed?: (chats: any[]) => Promise<any[]> } = {}): Promise<ListLopuChatsResult> => {
	const limit = clampInt(input.limit, DEFAULT_LISTED_LOPU_CHATS, 1, MAX_LISTED_LOPU_CHATS);
	const things = await getThingsCollection();
	const cursor = things
		.find({ thingtime: 'chat', ownerId: viewerId, 'crystal.externalSource.provider': 'lopu' } as any, input.allowed ? {} : { projection: { shareId: 1, 'crystal.lopu': 1 } })
		.sort({ updatedAt: -1, shareId: 1 });
	const docs = input.allowed ? await firstAllowed(cursor, limit, input.allowed) : await cursor.limit(limit).toArray();
	const stateById = new Map<string, unknown>(docs.map((doc: any) => [String(doc.shareId), doc.crystal?.lopu]));
	const entries = await listChatsById(viewerId, [...stateById.keys()]);
	const chats = entries
		.filter((entry) => isLopuSource(entry.externalSource))
		.sort((a, b) => (b.lastMessage?.createdAt || b.updatedAt).localeCompare(a.lastMessage?.createdAt || a.updatedAt))
		.map((entry) => withLopuState(entry, stateById.get(entry.id)));
	return { ok: true, chats };
};

export const getLopuChat = async (viewerId: string, chatId: unknown): Promise<GetLopuChatResult> => {
	const access = await resolveLopuChat(viewerId, chatId);
	if ('ok' in access && access.ok === false) return access;
	const { chat } = access as ChatAccess;
	const entry = await chatListEntryFor(viewerId, chat.shareId);
	if (entry.ok === false) return entry;
	const settings = lopuChatStateOf(chat.crystal?.lopu);
	return { ok: true, chat: { ...entry.chat, lopu: settings }, myMember: entry.chat.myMember, settings };
};

// Title + model/effort/speed. No system message: a Lopu conversation is a
// private notebook, not a room that needs to be told it was renamed (the
// messenger rename path via updateChat still works and does announce).
export const updateLopuChat = async (
	viewerId: string,
	chatId: unknown,
	input: LopuChatSettingsInput & { title?: unknown; archived?: unknown } = {},
	ownedPlan?: OwnedPlanAdmission | null
): Promise<LopuChatResult> => {
	const access = await resolveLopuChat(viewerId, chatId);
	if ('ok' in access && access.ok === false) return access;
	const { chat } = access as ChatAccess;
	const patch: Record<string, unknown> = {};
	if (input.accessMode !== undefined && String(chat.ownerId) !== viewerId) return fail(403, 'Only the owner can change Lopu access');
	if (input.archived !== undefined) {
		if (typeof input.archived !== 'boolean') return fail(400, 'archived must be a boolean');
		if (String(chat.ownerId) !== viewerId) return fail(403, 'Only the owner can archive a Lopu conversation');
		// Explicit assignment is idempotent; never touches turns or membership.
		patch['crystal.lopu.archived'] = input.archived;
	}
	if (input.title !== undefined) {
		const title = boundedTrimmed(input.title, MAX_CHAT_NAME_CHARS);
		if (!title) return fail(400, 'Lopu conversations need a title');
		if (title !== chat.crystal?.name) patch['crystal.name'] = title;
	}
	const current = lopuChatStateOf(chat.crystal?.lopu);
	const normalized = normalizeLopuChatSettings(input, current);
	if (normalized.ok === false) return normalized;
	// Explicit permission writes must commit even if a concurrent read saw
	// the same mode; an unrelated settings update never writes this field.
	if (input.accessMode !== undefined) patch['crystal.lopu.accessMode'] = normalized.settings.accessMode;
	// Repeated explicit pins still require live ownership, including no-op updates.
	if (input.providerId !== undefined || normalized.settings.providerId !== current.providerId) {
		const foreignProvider = await assertOwnVaultProvider(viewerId, normalized.settings.providerId, ownedPlan);
		if (foreignProvider) return foreignProvider;
	}
	if (normalized.changed) {
		patch['crystal.lopu.model'] = normalized.settings.model;
		patch['crystal.lopu.effort'] = normalized.settings.effort;
		patch['crystal.lopu.speed'] = normalized.settings.speed;
		patch['crystal.lopu.providerId'] = normalized.settings.providerId;
  if (normalized.settings.management) patch['crystal.lopu.management'] = normalized.settings.management;
	}
	const explicitSetting = ['title', 'model', 'effort', 'speed', 'providerId', 'management', 'accessMode', 'archived'].some(key => (input as Record<string, unknown>)[key] !== undefined);
	if (!Object.keys(patch).length && !explicitSetting) return fail(400, 'Nothing to update');
	if (Object.keys(patch).length) {
		const things = await getThingsCollection();
		await updateMessengerThing(things, { shareId: chat.shareId, thingtime: 'chat' } as any, { $set: { ...patch, updatedAt: new Date() } });
	}
	const entry = await chatListEntryFor(viewerId, chat.shareId);
	if (entry.ok === false) return entry;
	return { ok: true, chat: withLopuState(entry.chat, { ...(chat.crystal?.lopu || {}), ...(normalized.changed ? normalized.settings : {}), ...(input.archived !== undefined ? { archived: input.archived } : {}) }) };
};

// Owner only. Chat + membership + every message (+ their reactions) go in one
// accounted transaction, so quota and rows move together. Attachments bound
// to user rows (sent through /chats/messages) release their objects first,
// exactly like deleteMessage. With `onlyWriter`, a chat that holds a message of
// anybody else stays.
export const deleteLopuChat = async (viewerId: string, chatId: unknown, onlyWriter?: string): Promise<DeleteLopuChatResult> => {
	const access = await resolveLopuChat(viewerId, chatId);
	if ('ok' in access && access.ok === false) return access;
	const { chat, member } = access as ChatAccess;
	if (String(chat.ownerId) !== viewerId || member.crystal?.role !== 'owner') {
		return fail(403, 'Only the owner can delete a Lopu conversation');
	}
	const things = await getThingsCollection();
	const holdsOthers = async (session?: any) => !!onlyWriter && !!(await things.findOne({ thingtime: 'chat-message', targetId: chat.shareId, writtenBy: { $ne: onlyWriter } } as any, { projection: { _id: 1 }, session }));
	const kept = fail(403, 'This chat holds messages that this credential did not write. Delete it in your own session.');
	if (await holdsOthers()) return kept;
	const messageDocs = await things
		.find({ thingtime: 'chat-message', targetId: chat.shareId } as any, { projection: { shareId: 1, ownerId: 1 } })
		.toArray();
	const messageIds = messageDocs.map((doc: any) => String(doc.shareId));
	if (messageIds.length) {
		const attached = new Set<string>();
		for (const ids of chunk(messageIds, 500)) {
			const docs = await things
				.find({ thingtime: 'attachment', targetId: { $in: ids }, attachmentPurpose: 'message' } as any, { projection: { targetId: 1 } })
				.toArray();
			for (const doc of docs as any[]) attached.add(String(doc.targetId));
		}
		for (const doc of messageDocs as any[]) {
			if (!attached.has(String(doc.shareId))) continue;
			const cleanup = await prepareAttachmentCascadeForThing({ shareId: String(doc.shareId), ownerId: String(doc.ownerId) });
			if (cleanup.ok === false) return fail(cleanup.status, cleanup.error);
		}
	}
	let deleted = true;
	await withMessengerStorageTransaction(async (session) => {
		// A message that arrived meanwhile also changed the chat row, so this read and the delete below agree.
		deleted = !(await holdsOthers(session));
		if (!deleted) return;
		for (const ids of chunk(messageIds, 500)) {
			await deleteMessengerThings(things, { thingtime: 'reaction', targetId: { $in: ids } } as any, { session });
		}
		await deleteMessengerThings(things, { thingtime: 'chat-message', targetId: chat.shareId } as any, { session });
		await deleteMessengerThings(things, { thingtime: 'chat-member', targetId: chat.shareId } as any, { session });
		await deleteMessengerThing(things, { thingtime: 'chat', shareId: chat.shareId } as any, { session });
	});
	return deleted ? { ok: true } : kept;
};

// ── turns ──

// The user's side of a turn: plain rows owned by the user (no externalSource,
// so they stay editable/deletable through the messenger endpoints). Idempotent
// per requestId: an exact retry answers the committed rows, a different text
// under the same id is a 409 — the sendMessage rule. Attachments have no count
// ceiling (the messenger rule). `references` is the server-built list of
// attached Thing/page links: it is persisted after the text but never counts
// against the user's own character cap, however many references there are.
export const persistLopuUserTurn = async (
	viewerId: string,
	input: { chatId?: unknown; requestId?: unknown; text?: unknown; references?: string; attachmentIds?: string[]; unread?: boolean; continuation?: boolean; recordingJobId?: string; expectedProviderId?: string; writer: LopuWriter }
): Promise<LopuUserTurnResult> => {
	const access = await resolveLopuChat(viewerId, input.chatId);
	if ('ok' in access && access.ok === false) return access;
	const { chat, member } = access as ChatAccess;
	const requestId = normalizedMessengerRequestId(input.requestId);
	if (!requestId) return fail(400, 'Invalid message request id');
	const typed = typeof input.text === 'string' ? input.text.trim() : '';
	const attachmentIds = input.attachmentIds ?? [];
	if (!Array.isArray(attachmentIds) || attachmentIds.some(id => typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id))) return fail(400, 'Attachments must be valid ids.');
	if (!typed) return fail(400, 'Say something first');
	if (Array.from(typed).length > LOPU_USER_TURN_MAX_CHARS) return fail(400, `Messages to Lopu cap at ${LOPU_USER_TURN_MAX_CHARS} characters`);
	const text = input.references ? `${typed}${input.references}` : typed;

	const parts = splitLiveMessageText(text, MAX_MESSAGE_CHARS);
	const base = new Date();
	const rows = parts.map((part, index) =>
		messageRow(viewerId, chat.shareId, lopuUserMessageShareId(viewerId, requestId, index), part, new Date(base.getTime() + index), {
			lopu: { role: 'user', requestId, segmentIndex: index, segmentCount: parts.length, ...(input.continuation ? { continuation: true } : {}) }
		}, input.writer)
	);
	const things = await getThingsCollection();
	const last = rows[rows.length - 1]!;
	if (input.recordingJobId) Object.assign(last, { recordingJobId: input.recordingJobId });
	try {
		const transact = attachmentIds.length ? withHomeMongoTransaction : withMessengerStorageTransaction;
		await transact(async (session) => {
			await assertLopuChatLive(things, chat, member, viewerId, session, input.expectedProviderId);
			for (const row of rows) await insertMessengerThing(things, row as any, { session });
			if (attachmentIds.length) await createReadyAttachmentMessageInsertHook(attachmentIds)(rows[0] as any, session);
			if (!input.unread) await updateMessengerThing(
				things,
				{ shareId: member.shareId, thingtime: 'chat-member', ownerId: viewerId } as any,
				{ $set: { 'crystal.lastReadMessageId': last.shareId, 'crystal.lastReadAt': last.createdAt.toISOString(), updatedAt: new Date() } },
				{ session }
			);
			await updateMessengerThing(
				things,
				{ shareId: chat.shareId, thingtime: 'chat' } as any,
				{ $set: { updatedAt: new Date(), 'crystal.lastMessage': previewOf(last, text), ...(input.recordingJobId ? { recordingJobId: input.recordingJobId } : {}) } },
				{ session }
			);
		});
	} catch (error: any) {
		if (isDuplicateWrite(error)) {
			const existing = await turnRows(things, chat.shareId, requestId, 'user');
			const first = existing[0];
			const exact =
				!!first &&
				String(first.ownerId) === viewerId &&
				sameWriter(first, input.writer) &&
				!first.crystal?.deletedAt &&
				existing.map((doc: any) => String(doc.crystal?.text || '')).join('') === text;
			if (!exact) return fail(409, 'That message request id is already in use');
			const projected = await projectMessages(viewerId, chat.shareId, existing, { withThreadCounts: false });
			const existingIds = (projected.messages[0]?.attachments ?? []).map(item => item.id).sort();
			if (JSON.stringify(existingIds) !== JSON.stringify([...attachmentIds].sort())) return fail(409, 'That message request has different attachments');
			return { ok: true, message: projected.messages[0]!, messages: projected.messages, existing: true };
		}
		if (error?.message === 'lopu_membership_changed') return fail(409, 'This Lopu conversation changed — try again');
		throw error;
	}
	const projected = await projectMessages(viewerId, chat.shareId, rows, { withThreadCounts: false });
	return { ok: true, message: projected.messages[0]!, messages: projected.messages };
};

// Store every receipt in bounded relational message segments, rather than
// silently losing tools after the first twenty when long jobs checkpoint.
export const splitLopuAssistantSegments = (text: string, toolCalls: unknown) => {
 const parts = splitLiveMessageText(text || LOPU_EMPTY_REPLY_TEXT, MAX_MESSAGE_CHARS);
 const receipts = Array.isArray(toolCalls) ? chunk(toolCalls, LOPU_MAX_TOOL_CALLS) : [];
 return Array.from({ length: Math.max(parts.length, receipts.length) }, (_, index) => ({
  text: parts[index] ?? 'Tool results (continued).',
  toolCalls: receipts[index],
  ...(index > 0 && receipts[index]?.length ? { toolReceiptOffset: index * LOPU_MAX_TOOL_CALLS } : {})
 }));
};

// Lopu's side of a turn: rows owned by the user carrying the read-only
// assistant externalSource (+ per-turn metadata under crystal.lopu — model,
// provider, usage, tool calls — sanitised through publicLopuMessageMeta, tool
// calls on the first segment only). Also advances the member's read receipt
// past the reply (the user's own conversation never bolds), rewrites the
// chat's lastMessage preview and bumps crystal.lopu.turns / lastModel.
export const persistLopuAssistantTurn = async (
	viewerId: string,
	input: { chatId?: unknown; requestId?: unknown; text?: unknown; lopu?: LopuAssistantTurnMeta | null; unread?: boolean; requireExactReplay?: boolean; readReferences?: LopuReadReference[]; expectedProviderId?: string; writer: LopuWriter }
): Promise<LopuAssistantTurnResult> => {
	const access = await resolveLopuChat(viewerId, input.chatId);
	if ('ok' in access && access.ok === false) return access;
	const { chat, member } = access as ChatAccess;
	const requestId = normalizedMessengerRequestId(input.requestId);
	if (!requestId) return fail(400, 'Invalid message request id');
	const rawText = typeof input.text === 'string' ? input.text.trim() : '';
	const text = rawText || LOPU_EMPTY_REPLY_TEXT;
	const meta = input.lopu && typeof input.lopu === 'object' ? input.lopu : {};

	const parts = splitLopuAssistantSegments(text, meta.toolCalls);
	const base = new Date();
	const rows = parts.map((part, index) => {
		const lopu = publicLopuMessageMeta({
			...meta,
			role: 'assistant',
			requestId,
			segmentIndex: index,
			segmentCount: parts.length,
			toolCalls: part.toolCalls,
      toolReceiptOffset: part.toolReceiptOffset,
			...(index === 0 ? {} : { usage: undefined })
		});
		const row = messageRow(viewerId, chat.shareId, lopuAssistantMessageShareId(viewerId, requestId, index), part.text, new Date(base.getTime() + index), {
			externalSource: lopuAssistantSource(requestId, index, parts.length),
			lopu
		}, input.writer);
    if (index === 0) Object.assign(row, { secure: new Binary(Buffer.from(JSON.stringify({ lopuReadReferences: normalizeReadReferences(input.readReferences) }))) });
    return row;
	});
	const model = typeof meta.model === 'string' && meta.model.trim() ? meta.model.trim().slice(0, 128) : null;
	const things = await getThingsCollection();
	const last = rows[rows.length - 1]!;
	try {
		await withMessengerStorageTransaction(async (session) => {
			await assertLopuChatLive(things, chat, member, viewerId, session, input.expectedProviderId);
			for (const row of rows) await insertMessengerThing(things, row as any, { session });
			if (!input.unread) await updateMessengerThing(
				things,
				{ shareId: member.shareId, thingtime: 'chat-member', ownerId: viewerId } as any,
				{ $set: { 'crystal.lastReadMessageId': last.shareId, 'crystal.lastReadAt': last.createdAt.toISOString(), updatedAt: new Date() } },
				{ session }
			);
			await updateMessengerThing(
				things,
				{ shareId: chat.shareId, thingtime: 'chat' } as any,
				{
					$set: { updatedAt: new Date(), 'crystal.lastMessage': previewOf(last, text), 'crystal.lopu.lastModel': model },
					$inc: { 'crystal.lopu.turns': 1 }
				},
				{ session }
			);
		});
	} catch (error: any) {
		if (isDuplicateWrite(error)) {
			const existing = await turnRows(things, chat.shareId, requestId, 'assistant');
			if (!existing.length || String(existing[0].ownerId) !== viewerId || !sameWriter(existing[0], input.writer)) return fail(409, 'That reply was already recorded under another request id');
			if (input.requireExactReplay && (existing.length !== parts.length || existing.map((row: any) => String(row.crystal?.text || '')).join('') !== text)) return fail(409, 'That reply request id is already in use for different text');
			const projected = await projectMessages(viewerId, chat.shareId, existing, { withThreadCounts: false });
			return { ok: true, messages: projected.messages, existing: true };
		}
		if (error?.message === 'lopu_membership_changed') return fail(409, 'This Lopu conversation changed — try again');
		throw error;
	}
	const projected = await projectMessages(viewerId, chat.shareId, rows, { withThreadCounts: false });
	return { ok: true, messages: projected.messages };
};

// Bounded owner-private locators expire independently of the chat transcript.
export function decodeLopuReadReferences(row: any, now = Date.now()): LopuReadReference[] {
  if (!(row?.secure instanceof Binary) || row.secure.length() > 20_000 || !(new Date(row.createdAt).getTime() >= now - 86_400_000)) return [];
  try { return normalizeReadReferences(JSON.parse(Buffer.from(row.secure.value()).toString('utf8')).lopuReadReferences); } catch { return []; }
}

// The transcript the model sees: the newest `limit` turns, oldest first,
// capped at LOPU_HISTORY_MAX_CHARS. Reads the main list only (threads and
// system rows never reach the model), and only what `readIn` allows, together
// with the receipts, files and saved reads of those messages.
export const loadLopuHistory = async (viewerId: string, chatId: unknown, opts: { limit?: unknown; recalledFiles?: number | null; writer: LopuWriter; viewer: Viewer }): Promise<LoadLopuHistoryResult> => {
	const access = await resolveLopuChat(viewerId, chatId);
	if ('ok' in access && access.ok === false) return access;
	const { chat } = access as ChatAccess;
	const limit = clampInt(opts.limit, DEFAULT_LOPU_HISTORY_TURNS, 1, MAX_LOPU_HISTORY_TURNS);
	const things = await getThingsCollection();
	// a turn is at most 2 user + 15 assistant rows, and the char cap ends
	// the fold long before 8 rows per turn could matter — bounded either way
	const rows = await things
		.find(
			{ thingtime: 'chat-message', targetId: chat.shareId, 'crystal.threadRootId': null, 'crystal.deletedAt': null, 'crystal.systemType': null, ...(await readIn(chat, opts.writer, opts.viewer)) } as any,
			{ projection: { crystal: 1, createdAt: 1, shareId: 1, ownerId: 1, recordingJobId: 1 } }
		)
		.sort({ createdAt: -1, shareId: 1 })
		.limit(Math.min(limit * 8, 400))
		.toArray();
	for (const row of rows as any[]) if (Array.isArray(row.crystal?.lopu?.toolCalls)) row.crystal.lopu.toolCalls = await readableReceipts(row.crystal.lopu.toolCalls, opts.viewer);
	const changedParts = new Set<string>();
	for (const row of rows as any[]) if (row.recordingJobId && String(row.ownerId) === viewerId) {
		const transcript = await transcriptForTurn(viewerId, row.recordingJobId);
		row.added = transcript.text;
		if (transcript.changed) for (const id of transcript.commentIds) changedParts.add(id);
	}
	const folded = buildLopuHistory([...(rows as LopuHistoryRow[])].reverse(), { limit, maxChars: LOPU_HISTORY_MAX_CHARS });
	// Read relational attachments only from this already-authorized conversation:
	// every file on the user turns in this history window, newest first, up to
	// the account's lopuRecalledFiles tier allowance (null/undefined = Unlimited).
	// Each is reauthorized again immediately before provider disclosure, and
	// resolveLopuMedia applies the provider/context budgets.
	const recalled = opts.recalledFiles;
	const messageIds = rows.filter(row => historyRole(row as LopuHistoryRow) === 'user').map(row => row.shareId);
	const attachmentQuery = messageIds.length && recalled !== 0 ? things.find(
		{ thingtime: 'attachment', targetId: { $in: messageIds }, attachmentPurpose: 'message', attachmentState: 'ready' } as any,
		{ projection: { shareId: 1 } }
	).sort({ createdAt: -1, shareId: 1 }) : null;
	const attachments = attachmentQuery ? await (typeof recalled === 'number' ? attachmentQuery.limit(recalled) : attachmentQuery).toArray() : [];
  // Only the newest first-party assistant's private locators, scoped to this
  // owner/chat. No imported messages, old results, grants or caller payloads.
  const latest = rows.find(row => row.ownerId === viewerId && historyRole(row as LopuHistoryRow) === 'assistant' && row.crystal?.externalSource?.access === 'lopu' && row.crystal?.externalSource?.provider === 'lopu' && row.crystal?.lopu?.segmentIndex === 0);
  const privateRow = latest ? await things.findOne({ shareId: latest.shareId, ownerId: viewerId, targetId: chat.shareId, thingtime: 'chat-message', 'crystal.deletedAt': null } as any, { projection: { secure: 1, createdAt: 1 } }) : null;
  const readReferences = decodeLopuReadReferences(privateRow).filter(({ id }) => !changedParts.has(id));

	return { ok: true, ...folded, readReferences, ...(typeof (chat as any).recordingJobId === 'string' ? { recordingJobId: (chat as any).recordingJobId } : {}), ...(attachments.length ? { attachmentIds: attachments.map(row => String(row.shareId)) } : {}) };
};

/** Exact same account/chat/provider receipt for device transcript recovery. */
export const readLopuDeviceTurn = async (viewerId: string, chatId: string, providerId: string, requestId: string, text: string) => {
	const access = await resolveLopuChat(viewerId, chatId);
	if ('ok' in access && access.ok === false) return access;
	const { chat } = access as ChatAccess;
	if (chat.ownerId !== viewerId || chat.crystal?.lopu?.providerId !== providerId || chat.crystal?.lopu?.archived === true)
		return fail(409, 'The device conversation changed.');
	const things = await getThingsCollection();
	const userRows = await turnRows(things, chatId, requestId, 'user');
	if (!userRows.length) return { ok: true as const, receipt: null };
	if (userRows.some(row => row.ownerId !== viewerId || !sameWriter(row, null) || row.crystal?.deletedAt) || userRows.map(row => row.crystal?.text).join('') !== text.trim())
		return fail(409, 'That device turn has different text.');
	const assistantRows = await turnRows(things, chatId, requestId, 'assistant');
	if (!assistantRows.length || assistantRows.some(row => row.ownerId !== viewerId || !sameWriter(row, null) || row.crystal?.deletedAt))
		return fail(409, 'That device turn was not fully saved.');
	const { messages } = await projectMessages(viewerId, chatId, assistantRows, { withThreadCounts: false });
	return { ok: true as const, receipt: { chatId, userMessageId: String(userRows[0].shareId), messages, answer: assistantRows.map(row => row.crystal?.text).join('') } };
};

/** Only the latest persisted assistant boundary can authorize recovery, and only
 * for the one that asked for that reply: the owner or the same credential. */
export const readLopuContinuation = async (viewerId: string, chatId: string, requestId: string, automatic: boolean, writer: LopuWriter) => {
 const access = await getLopuChat(viewerId, chatId);
 if (access.ok === false) return access;
 if (access.settings.archived) return fail(409, 'This conversation is archived.');
 const things = await getThingsCollection();
 const latest = await things.findOne({ thingtime: 'chat-message', targetId: chatId,
  'crystal.threadRootId': null, 'crystal.deletedAt': null, 'crystal.systemType': null
 } as any, { sort: { createdAt: -1, shareId: 1 }, projection: { crystal: 1, writtenBy: 1 } });
 if (latest && !sameWriter(latest, writer)) return fail(409, 'Somebody else asked for this reply. Send a message to go on.');
 const meta = publicLopuMessageMeta(latest?.crystal?.lopu);
 if (meta?.role !== 'assistant' || meta.requestId !== requestId) return fail(409, 'The conversation has newer work or is still saving.');
 if (automatic) {
  const homeThings = await getHomeThingsCollection();
  const stopped = await homeThings.findOne({ ownerId: viewerId, targetId: chatId, thingtime: 'lopu-background-task', 'crystal.requestId': requestId, cancelRequested: true } as any, { projection: { _id: 1 } });
  if (stopped) return fail(409, 'This reply was stopped. Continue it manually when ready.');
 }
 if (automatic && !canAutomaticallyResume(meta)) {
  return fail(409, 'This reply needs your review before it can continue.');
 }
 return { ok: true as const, meta };
};

/** Notes are ordinary, membership-gated relational user messages, scoped to one run. */
export const createLopuNoteReader = (viewerId: string, chatId: string, requestId: string, writer: LopuWriter, viewer: Viewer) => {
 const seen = new Set<string>();
 const prefix = `note:${createHash('sha256').update(requestId).digest('hex').slice(0, 32)}:`;
 return async (): Promise<string[]> => {
  const access = await getLopuChat(viewerId, chatId);
  if (access.ok === false) throw new Error('Conversation is no longer available');
  const things = await getThingsCollection();
  const rows = await things.find({ thingtime: 'chat-message', targetId: chatId, ownerId: viewerId,
   'crystal.lopu.role': 'user', 'crystal.lopu.requestId': { $regex: '^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') },
   'crystal.deletedAt': null, shareId: { $nin: [...seen] }, ...(await readIn(writer && (await things.findOne({ shareId: chatId, thingtime: 'chat' } as any)), writer, viewer))
  } as any).sort({ createdAt: 1, shareId: 1 }).limit(100).toArray();
  let chars = 0;
  const fresh = rows.filter(row => { const size = String(row.crystal?.text || '').length; if (chars + size > 16000) return false; chars += size; return true; });
  for (const row of fresh) seen.add(row.shareId);
  return fresh.map(row => String(row.crystal?.text || ''));
 };
};
