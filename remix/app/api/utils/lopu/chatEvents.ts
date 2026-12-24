import type { LopuReadReference } from './readContext';
import type { LopuPageReference } from '~/utils/lopuPageContext';
import type { LopuToolLink } from '~/utils/lopuLinks';
// The Lopu chat wire protocol — one JSON object per NDJSON line, streamed by
// POST /api/v1/lopu/chats/reply. Types only (no runtime imports beyond other
// type modules), so the client reducer imports this file directly and the
// server generator and the browser agree on one union.
//
// Ordering guarantees: `accepted` is always first (1.27.0) — the route sends
// it the moment the user turn is persisted, before any provider work, so a
// client learns the conversation id even when the model thinks for minutes or
// the turn is stopped before replying. `meta` follows once a provider starts
// answering (a client that predates `accepted` treats `meta` as acceptance,
// so every acceptance consumer must accept either); for one tool call the events
// arrive as tool_use_start → tool_input_delta* → tool_use → (patch | thing |
// navigate | confirm)* → tool_result; `done` is always last (it is emitted by
// the route after the assistant turn is persisted, never by the provider
// loop).
//
// `confirm` (design note §2.4, "Confirmations"): a destructive tool the user
// has not approved yet stops with tool_result { ok:false, needsConfirmation }
// right after a `confirm` event carrying a server-signed token for that exact
// action. The client renders a Confirm card; pressing it sends the next
// /lopu/chats/reply with confirmations: [{ key, token }], which the route
// verifies (user, chat, key, expiry) before the executor will run the action.
// The model never sees the token — only the user's client holds it.
//
// `id` on every tool-scoped event (tool_use_start, tool_input_delta,
// tool_use, tool_result, patch, thing, navigate) is the TOOL CALL id, so a
// client can attach patches and created things to the tool card that made
// them. A created/updated thing's own id is `thing.id`.

import type { WebpageBlock } from '~/components/Builder/webpageBlocks';
import type { PublicChatMessage } from '../messenger/messenger';
import type { PageOp, PatchTarget } from './pageOps';

// 'vault' = the viewer's own Secure Vault provider connection ran the turn
// (design note §1.3); the meta event then also names it in `providerLabel`.
export type LopuChatProvider = 'claude' | 'openai' | 'vault' | 'test' | 'fallback';

// Provider-reported tokens for a turn. Cache tokens appear only when the
// provider reported them (Anthropic cache_read/cache_creation, OpenAI
// prompt_tokens_details.cached_tokens — subtracted from inputTokens so
// `inputTokens` is always the UNCACHED input on every provider).
export type LopuChatUsage = { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number };

// Who pays for a turn (design note "Lopu verified access, usage accounting and
// credits" §1): Thingtime's server keys (credits), the viewer's own Secure
// Vault provider ("bring your own"), or nobody (the canned fallback).
export type LopuBilling = 'thingtime' | 'byo' | 'free';

export type LopuChatStopReason =
  | 'end_turn'
  | 'checkpoint'
  | 'max_tokens'
  | 'tool_limit'
  | 'hop_limit'
  | 'time_limit'
  | 'aborted'
  | 'error'
  | 'fallback';

// What the client knows about the builder draft it has open (request
// context.page). `blocks` is the LIVE draft (≤ 48KB), so patch_page can
// operate on what the user actually sees; `source: 'user'` means the viewer
// owns the doc and a patch may be persisted (with expectedUpdatedAt).
export type LopuChatPageContext = {
  // Missing blocks never mean an empty page. Dirty/unknown omitted drafts
  // must not be replaced with the saved page during a tool mutation.
  dirty?: boolean;
  ready?: boolean;
  id?: string;
  source?: 'user' | 'system';
  pageKey?: string;
  siteRoute?: string;
  name?: string;
  updatedAt?: string;
  blocks?: WebpageBlock[];
};

export type LopuChatContext = {
	pages?: LopuPageReference[];
  route?: string;
  page?: LopuChatPageContext | null;
  selectedBlockId?: string;
  viewport?: 'mobile' | 'desktop';
};

// Persisted on the assistant message (crystal.lopu.toolCalls) — bounded there
// to 20 entries per message segment / 240-char summaries by the messenger util.
export type LopuToolCallSummary = { name: string; ok: boolean; summary: string; thingId?: string; links?: LopuToolLink[] };

// What a `confirm` event asks the user to approve: the exact action (`key`
// binds the tool to its target and input), a human line for the card, and
// the thing/action it concerns. The `token` is the server-signed grant the
// client hands back; `expiresAt` is when it stops being accepted.
export type LopuConfirmSubject = { id?: string; kind?: string; name?: string };
export type LopuConfirmRequest = { key: string; token: string; expiresAt: string; summary: string; subject?: LopuConfirmSubject };

export type LopuChatEvent =
  // The user turn is persisted: the conversation (created by this request
  // when the body had no chatId) and the saved user message's id.
  | { type: 'accepted'; continuation?: boolean; chatId: string; userMessageId: string; requestId: string }
  | {
      type: 'meta'; continuation?: boolean;
      chatId: string;
      userMessageId: string;
      requestId: string;
      model: string | null;
      effort: string | null;
      speed: string;
      provider: LopuChatProvider;
      label: string;
      // the vault connection's name when provider === 'vault'
      providerLabel?: string;
      // who pays for this turn (byo for a vault turn, free for the canned
      // fallback, thingtime for the server keys and the test provider)
      billing?: LopuBilling;
    }
  | { type: 'delta'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_use_start'; id: string; name: string }
  | { type: 'tool_input_delta'; id: string; name: string; partial: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  // needsConfirmation: the tool stopped for the user's approval (a `confirm`
  // event for the same call id precedes it)
  | { type: 'tool_result'; id: string; name: string; ok: boolean; summary: string; data?: unknown; needsConfirmation?: boolean }
  | { type: 'patch'; id: string; target: PatchTarget; ops: PageOp[]; pageId?: string; persisted: boolean }
  | { type: 'thing'; id: string; kind: string; thing: unknown }
  | { type: 'navigate'; id: string; path: string }
  | ({ type: 'confirm'; id: string; name: string } & LopuConfirmRequest)
  | { type: 'error'; message: string; retryable: boolean; code?: 'model-input-full' }
  | {
      type: 'done'; continuationSafe?: boolean; recoveryFailures?: number;
      assistantMessageId: string;
      messages: PublicChatMessage[];
      usage?: LopuChatUsage;
      // accounting (design note §2): who paid, the list price of the turn in
      // micro-USD, whether the model was in the pricing table, and the
      // account balance after the debit (null when no account is involved)
      billing?: LopuBilling;
      costMicros?: number;
      priced?: boolean;
      balanceMicros?: number | null;
      stopReason: LopuChatStopReason;
    };

// Everything the provider/tool loop streams; `accepted` and `done` are the route's.
export type LopuChatStreamEvent = Exclude<LopuChatEvent, { type: 'done' } | { type: 'accepted' }>;

// The generator's return value: what the route persists as the assistant turn.
export type LopuChatTurnOutcome = {
  text: string;
  provider: LopuChatProvider;
  model: string | null;
  effort: string | null;
  speed: string;
  // the vault connection's name on a 'vault' turn (persisted with the row so
  // history reads "via <name>" after a reload)
  providerLabel?: string;
  usage?: LopuChatUsage;
  // model hops the turn took (the accounting row records it)
  hops?: number;
  toolCalls: LopuToolCallSummary[];
  // Server-only locators; never included in wire metadata or message projections.
  readReferences?: LopuReadReference[];
  stopReason: LopuChatStopReason;
  error?: string;
};

// ---------------------------------------------------------------------------
// Provider protocol (server-internal). Every provider — Anthropic, OpenAI
// (native or fenced-text tools), the scripted test provider — is an async
// generator speaking this one vocabulary, and chat.ts runs the tool loop
// around it: a provider streams one "hop" (text / tool calls) and ends it
// with `hop_end`; the loop executes the requested tools and resumes the
// generator with their results via next({ results, finalHop }). A provider
// returns (generator done) when its last hop asked for no tools, or after
// the hop it was told was final.

export type LopuProviderEvent =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_use_start'; id: string; name: string }
  | { type: 'tool_input_delta'; id: string; name: string; partial: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'hop_end'; stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'pause_turn'; usage?: LopuChatUsage };

export type LopuProviderToolResult = {
  id: string;
  name: string;
  ok: boolean;
  summary: string;
  data?: unknown;
  error?: string;
};

export type LopuProviderHopInput = { results: LopuProviderToolResult[]; finalHop: boolean; notes?: string[] };

export type LopuProviderStream = AsyncGenerator<LopuProviderEvent, void, LopuProviderHopInput | undefined>;
