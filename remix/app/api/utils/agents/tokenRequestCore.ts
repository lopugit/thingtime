// Agent token requests — pure contract shared by the server (tokenRequests.ts),
// the routes and the approval popup. No Mongo or Node-only imports.
//
// Flow: an agent that can only send GET requests asks for access with
//   GET /api/v1/user-request-token-get?payload={"user":"<username>"}
// The account owner gets a notification on every device ("Please click here
// to approve or deny request."). Clicking opens the approval popup, where the
// owner denies, ticks any combination of the rule presets below and of the
// individual permissions in the PAT scope catalog (or customises them), or
// hands over an existing token. The agent polls
//   GET /api/v1/user-request-token-status-get?payload={"secret":"<secret>"}
// and receives the token once approved. Every token issued this way works
// through the -get layer (allowGet), so the agent can then call any
// `<endpoint>-get` with payload.token.
//
// Requests are a general "agent request" record with `kind`, so later agent
// asks (run an action, share a thing, …) can reuse the same notification,
// popup and polling path. Today the only kind is 'token'.

import { isKnownPatScope, isKnownPatVisibility, normalizePatScopes, PAT_SCOPE_CATALOG, type PatVisibilityMode } from '../auth/patScopes';

export const AGENT_REQUEST_KINDS = ['token'] as const;
export type AgentRequestKind = (typeof AGENT_REQUEST_KINDS)[number];
export type AgentRequestStatus = 'pending' | 'approving' | 'approved' | 'denied';

/** Pending asks expire if nobody answers; decided asks stay readable so the agent can collect the result. */
export const AGENT_REQUEST_PENDING_MS = 24 * 60 * 60 * 1000;
export const AGENT_REQUEST_RESULT_MS = 24 * 60 * 60 * 1000;
/** An interrupted approval claim can be retried after this long. */
export const AGENT_REQUEST_CLAIM_STALE_MS = 2 * 60 * 1000;
export const AGENT_REQUEST_POLL_MS = 5000;
/** Agent-supplied secrets double as the retry identity, so they must be unguessable. */
export const AGENT_REQUEST_MIN_SECRET_LENGTH = 24;
export const AGENT_REQUEST_DEFAULT_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

export type AgentTokenPresetId = 'create' | 'read-write-all' | 'read-write-new' | 'specific-things';

/** How a preset sets the Things fences: on (sandbox + read fence), off (none), or leaves them. */
export type AgentTokenFence = 'on' | 'off' | 'any';

export type AgentTokenPreset = {
  id: AgentTokenPresetId;
  title: string;
  emoji: string;
  description: string;
  scopes: string[];
  onlyCreatedThings: boolean;
  sandboxReads: boolean;
  needsThings: boolean;
  fence: AgentTokenFence;
};

// The rules the owner ticks in the approval popup — any combination, plus any
// individual permission from the PAT scope catalog. They compose the existing
// token axes (scopes, the onlyCreatedThings write sandbox, the sandboxReads
// read fence and tt:token grants) — no preset-specific server branch exists,
// so a customised token behaves identically. "All user data" (fence off) and
// "only new data" (fence on) contradict each other, so ticking one unticks the
// other; every other combination is a plain union.
export const AGENT_TOKEN_PRESETS: readonly AgentTokenPreset[] = [
  {
    id: 'create',
    title: 'Can create new data',
    emoji: '✨',
    description: 'Create new things. On its own it cannot read, change or delete anything, including what it creates.',
    scopes: ['things.create'],
    onlyCreatedThings: false,
    sandboxReads: false,
    needsThings: false,
    fence: 'any'
  },
  {
    id: 'read-write-all',
    title: 'Can read and write all user data',
    emoji: '🗝️',
    description: 'Full things access: read, create, update, delete, comment, react, save and share everything your account can.',
    scopes: ['things'],
    onlyCreatedThings: false,
    sandboxReads: false,
    needsThings: false,
    fence: 'off'
  },
  {
    id: 'read-write-new',
    title: 'Can read and write only new data',
    emoji: '🧸',
    description: 'Full verbs, but only over things this token creates. Everything else in your account stays invisible and untouchable to it.',
    scopes: ['things'],
    onlyCreatedThings: true,
    sandboxReads: true,
    needsThings: false,
    fence: 'on'
  },
  {
    id: 'specific-things',
    title: 'Select specific things',
    emoji: '🎯',
    description: 'Read and edit only the things you pick. Nothing else in your account is visible to it.',
    scopes: ['things.read', 'things.update'],
    onlyCreatedThings: true,
    sandboxReads: true,
    needsThings: true,
    fence: 'on'
  }
];

const PRESETS_BY_ID = new Map(AGENT_TOKEN_PRESETS.map((preset) => [preset.id, preset]));
export const agentTokenPreset = (id: unknown): AgentTokenPreset | null =>
  typeof id === 'string' ? PRESETS_BY_ID.get(id as AgentTokenPresetId) ?? null : null;

/** Union of several presets' scopes, in catalog order. */
export const agentPresetScopes = (presets: readonly AgentTokenPresetId[]): string[] =>
  normalizePatScopes(presets.flatMap((id) => agentTokenPreset(id)?.scopes ?? []));

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
const isFail = (value: unknown): value is Fail => !!value && typeof value === 'object' && (value as Fail).ok === false;

const text = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed || null;
};

const thingIds = (value: unknown): string[] | Fail => {
  if (value === undefined || value === null) return [];
  const list = typeof value === 'string' ? value.split(',') : value;
  if (!Array.isArray(list)) return fail(400, 'things must be a list of thing ids');
  const out = new Set<string>();
  for (const entry of list) {
    if (typeof entry !== 'string' || !entry.trim() || !/^[A-Za-z0-9_.:-]+$/.test(entry.trim())) return fail(400, 'things must be a list of thing ids');
    out.add(entry.trim());
  }
  return [...out];
};

const list = (value: unknown): unknown[] | null =>
  value === undefined || value === null ? [] : typeof value === 'string' ? value.split(/[\s,]+/).filter(Boolean) : Array.isArray(value) ? value : null;

/** One preset id or a list of them (array or comma/space string), deduped in catalog order. */
const presetList = (value: unknown, field: string): AgentTokenPresetId[] | Fail => {
  const entries = list(value);
  const allowed = AGENT_TOKEN_PRESETS.map((entry) => entry.id).join(', ');
  if (!entries) return fail(400, `${field} must be one of ${allowed}, or a list of them`);
  const picked = new Set<AgentTokenPresetId>();
  for (const entry of entries) {
    const preset = agentTokenPreset(typeof entry === 'string' ? entry.trim() : entry);
    if (!preset) return fail(400, `${field} must be one of ${allowed}, or a list of them`);
    picked.add(preset.id);
  }
  return AGENT_TOKEN_PRESETS.map((entry) => entry.id).filter((id) => picked.has(id));
};

/** A list of PAT catalog scopes (array or comma/space string). Unknown names fail loudly. */
const scopeList = (value: unknown, field: string): string[] | Fail => {
  const entries = list(value);
  if (!entries) return fail(400, `${field} must be a list of scopes — see /api/v1/tokens-docs`);
  if (entries.length > PAT_SCOPE_CATALOG.length * 2) return fail(400, `Too many ${field}`);
  for (const entry of entries) if (!isKnownPatScope(typeof entry === 'string' ? entry.trim() : entry)) return fail(400, `Unknown scope: ${String(entry)}`);
  return normalizePatScopes(entries.map((entry) => String(entry).trim()));
};

const optionalPositive = (value: unknown, field: string): number | null | Fail => {
  if (value === undefined || value === null) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || Math.floor(parsed) < 1) return fail(400, `${field} must be a number ≥ 1, or null`);
  return Math.floor(parsed);
};

/** What the agent asked for — informational; it only pre-fills the owner's popup. */
export type AgentTokenAsk = {
  /** First asked preset — kept for 1.0 readers; `presets` is the full list. */
  preset: AgentTokenPresetId | null;
  presets: AgentTokenPresetId[];
  /** Extra catalog permissions the agent asks for, e.g. lopu.chat. */
  scopes: string[];
  things: string[];
  expiresInMs: number | null;
  maxUses: number | null;
};

/** Read a stored ask, including records saved before multi-select (preset only). */
export const normalizeAgentTokenAsk = (ask: Partial<AgentTokenAsk> | null | undefined): AgentTokenAsk => {
  const presets = presetList(ask?.presets ?? (ask?.preset ? [ask.preset] : []), 'presets');
  const scopes = Array.isArray(ask?.scopes) ? normalizePatScopes(ask!.scopes) : [];
  const things = Array.isArray(ask?.things) ? ask!.things.filter((id): id is string => typeof id === 'string') : [];
  const picked = Array.isArray(presets) ? presets : [];
  return {
    preset: picked[0] ?? null,
    presets: picked,
    scopes,
    things,
    expiresInMs: typeof ask?.expiresInMs === 'number' ? ask.expiresInMs : null,
    maxUses: typeof ask?.maxUses === 'number' ? ask.maxUses : null
  };
};

export type AgentRequestCreateInput = {
  username: string;
  name: string | null;
  reason: string | null;
  secret: string | null;
  ask: AgentTokenAsk;
};

/** Parse POST /api/v1/user-request-token. `user` names the account to ask. */
export const parseAgentRequestCreate = (body: Record<string, unknown> | null | undefined): Fail | { ok: true; input: AgentRequestCreateInput } => {
  const source = body && typeof body === 'object' ? body : {};
  const raw = text(source.user ?? source.username);
  const username = raw ? raw.replace(/^@/, '').toLowerCase() : '';
  if (!username) return fail(400, 'user is required — the username of the account to ask, e.g. {"user":"ada"}');
  let secret: string | null = null;
  if (source.secret !== undefined && source.secret !== null) {
    if (typeof source.secret !== 'string' || source.secret.length < AGENT_REQUEST_MIN_SECRET_LENGTH || !/^[A-Za-z0-9_~.-]+$/.test(source.secret)) {
      return fail(400, `secret must be at least ${AGENT_REQUEST_MIN_SECRET_LENGTH} URL-safe characters (letters, digits, - _ . ~), or omitted`);
    }
    secret = source.secret;
  }
  const presetsRaw = [source.preset, source.presets, source.rules].filter((value) => value !== undefined && value !== null);
  const asked = presetList(presetsRaw.flatMap((value) => list(value) ?? [value]), 'preset');
  if (isFail(asked)) return asked;
  const scopes = scopeList(source.scopes ?? source.scope, 'scopes');
  if (isFail(scopes)) return scopes;
  const things = thingIds(source.things);
  if (!Array.isArray(things)) return things;
  const expiresInMs = optionalPositive(source.expiresInMs, 'expiresInMs');
  if (isFail(expiresInMs)) return expiresInMs;
  const maxUses = optionalPositive(source.maxUses, 'maxUses');
  if (isFail(maxUses)) return maxUses;
  const presets: AgentTokenPresetId[] = asked.length ? asked : things.length ? ['specific-things'] : [];
  return {
    ok: true,
    input: {
      username,
      name: text(source.name ?? source.agent),
      reason: text(source.reason ?? source.message),
      secret,
      ask: { preset: presets[0] ?? null, presets, scopes, things, expiresInMs, maxUses }
    }
  };
};

/** The owner's approval choice (POST /api/v1/tokens/requests). */
export type AgentTokenApproval =
  | { mode: 'existing'; tokenId: string; things: string[] }
  | {
      mode: 'mint';
      name: string | null;
      scopes: string[];
      onlyCreatedThings: boolean;
      sandboxReads: boolean;
      visibility: PatVisibilityMode;
      expiresInMs: number | null;
      maxUses: number | null;
      things: string[];
      /** Presets the owner ticked — informational; scopes and fences are authoritative. */
      presets: AgentTokenPresetId[];
    };

export type AgentRequestDecision = { requestId: string; decision: 'deny' } | { requestId: string; decision: 'approve'; approval: AgentTokenApproval };

export const parseAgentRequestDecision = (body: Record<string, unknown> | null | undefined): Fail | { ok: true; decision: AgentRequestDecision } => {
  const source = body && typeof body === 'object' ? body : {};
  const requestId = text(source.requestId ?? source.id);
  if (!requestId || !/^[A-Za-z0-9-]+$/.test(requestId)) return fail(400, 'requestId is required');
  if (source.decision === 'deny') return { ok: true, decision: { requestId, decision: 'deny' } };
  if (source.decision !== 'approve') return fail(400, 'decision must be approve or deny');
  const things = thingIds(source.things);
  if (!Array.isArray(things)) return things;
  if (source.tokenId !== undefined && source.tokenId !== null) {
    const tokenId = text(source.tokenId);
    if (!tokenId) return fail(400, 'tokenId must name one of your tokens');
    return { ok: true, decision: { requestId, decision: 'approve', approval: { mode: 'existing', tokenId, things } } };
  }
  const token = source.token && typeof source.token === 'object' && !Array.isArray(source.token) ? (source.token as Record<string, unknown>) : {};
  const presetsRaw = [token.preset, token.presets].filter((value) => value !== undefined && value !== null);
  const presets = presetList(presetsRaw.flatMap((value) => list(value) ?? [value]), 'token.presets');
  if (isFail(presets)) return presets;
  const picked = presets.map((id) => agentTokenPreset(id)!);
  // Explicit scopes are authoritative (the popup sends the ticked catalog
  // entries); without them the ticked presets' union applies.
  const scopes = token.scopes !== undefined && token.scopes !== null ? scopeList(token.scopes, 'token.scopes') : agentPresetScopes(presets);
  if (isFail(scopes)) return scopes;
  if (!scopes.length) return fail(400, 'Tick a rule or at least one permission');
  const visibility = token.visibility ?? 'all';
  if (!isKnownPatVisibility(visibility)) return fail(400, `Unknown visibility: ${String(visibility)}`);
  const expiresInMs = token.expiresInMs === undefined ? AGENT_REQUEST_DEFAULT_EXPIRY_MS : optionalPositive(token.expiresInMs, 'token.expiresInMs');
  if (isFail(expiresInMs)) return expiresInMs;
  const maxUses = optionalPositive(token.maxUses, 'token.maxUses');
  if (isFail(maxUses)) return maxUses;
  // Without explicit fences, any fenced preset turns the fence on (the safe side).
  const onlyCreatedThings = typeof token.onlyCreatedThings === 'boolean' ? token.onlyCreatedThings : picked.some((preset) => preset.onlyCreatedThings);
  const sandboxReads = typeof token.sandboxReads === 'boolean' ? token.sandboxReads : picked.some((preset) => preset.sandboxReads);
  if (picked.some((preset) => preset.needsThings) && !things.length) return fail(400, 'Select at least one thing for this token');
  return {
    ok: true,
    decision: {
      requestId,
      decision: 'approve',
      approval: { mode: 'mint', name: text(token.name), scopes, onlyCreatedThings, sandboxReads, visibility, expiresInMs, maxUses, things, presets }
    }
  };
};

/** Owner-facing projection of one request. */
export type PublicAgentRequest = {
  id: string;
  kind: AgentRequestKind;
  status: AgentRequestStatus;
  agent: { name: string | null; reason: string | null; userAgent: string | null };
  ask: AgentTokenAsk;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  grant: { tokenId: string; mode: 'minted' | 'existing'; things: string[] } | null;
  delivered: boolean;
};

export const agentRequestHref = (requestId: string) => `/agent-requests?request=${encodeURIComponent(requestId)}`;

export const agentRequestNotificationTitle = 'Agent request — please click here to approve or deny request.';

export const agentRequestNotificationPreview = (name: string | null, reason: string | null): string => {
  const who = name ? `“${name}”` : 'An agent';
  return reason ? `${who} asks for an access token · ${reason}` : `${who} asks for an access token`;
};
