// Pure view model for the agent-requests page and approval popup. No React,
// no network: the adapter (AgentRequests.tsx) feeds it server projections and
// local draft state, and it returns display rows and the decision payload.

import {
  AGENT_REQUEST_DEFAULT_EXPIRY_MS,
  AGENT_TOKEN_PRESETS,
  agentTokenPreset,
  type AgentTokenPresetId,
  type PublicAgentRequest
} from '~/api/utils/agents/tokenRequestCore';

export const AGENT_REQUESTS_FEATURE = 'api.tokens-requests';
export const AGENT_REQUESTS_MIN_VERSION = '1.0.0';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const AGENT_EXPIRY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: String(HOUR), label: '1 hour' },
  { value: String(DAY), label: '1 day' },
  { value: String(7 * DAY), label: '7 days' },
  { value: String(30 * DAY), label: '30 days' },
  { value: String(365 * DAY), label: '1 year' },
  { value: 'never', label: 'Never' }
];
export const AGENT_DEFAULT_EXPIRY = String(AGENT_REQUEST_DEFAULT_EXPIRY_MS);

export const relativeTime = (iso: string | null | undefined, now: number): string => {
  if (!iso) return '';
  const delta = new Date(iso).getTime() - now;
  if (!Number.isFinite(delta)) return '';
  const abs = Math.abs(delta);
  const unit = abs < 60_000 ? 'less than a minute' : abs < HOUR ? `${Math.round(abs / 60_000)} min` : abs < DAY ? `${Math.round(abs / HOUR)} h` : `${Math.round(abs / DAY)} d`;
  return delta >= 0 ? `in ${unit}` : `${unit} ago`;
};

const STATUS_LABEL: Record<PublicAgentRequest['status'], string> = {
  pending: 'Waiting for you',
  approving: 'Approving…',
  approved: 'Approved',
  denied: 'Denied'
};

export const agentAskLabel = (request: Pick<PublicAgentRequest, 'ask'>): string => {
  const preset = agentTokenPreset(request.ask?.preset);
  const parts: string[] = [];
  if (preset) parts.push(preset.title.toLowerCase());
  if (request.ask?.things?.length) parts.push(`${request.ask.things.length} specific thing${request.ask.things.length === 1 ? '' : 's'}`);
  if (request.ask?.maxUses) parts.push(`${request.ask.maxUses} use${request.ask.maxUses === 1 ? '' : 's'}`);
  return parts.join(' · ');
};

export type AgentRequestRow = {
  id: string;
  title: string;
  reason: string;
  statusLabel: string;
  meta: string;
  askLabel: string;
  grantLabel: string;
  pending: boolean;
};

export const agentRequestTitle = (request: Pick<PublicAgentRequest, 'agent'>): string => request.agent?.name || 'An unnamed agent';

export const agentRequestRow = (request: PublicAgentRequest, now: number): AgentRequestRow => {
  const pending = request.status === 'pending';
  const meta = [`Asked ${relativeTime(request.createdAt, now)}`];
  if (pending) meta.push(`expires ${relativeTime(request.expiresAt, now)}`);
  else if (request.decidedAt) meta.push(`${request.status === 'denied' ? 'denied' : 'answered'} ${relativeTime(request.decidedAt, now)}`);
  if (request.agent?.userAgent) meta.push(request.agent.userAgent);
  const grantLabel = request.status === 'approved' && request.grant
    ? `${request.grant.mode === 'existing' ? 'Handed over an existing token' : 'Issued a new token'}${request.grant.things.length ? ` · ${request.grant.things.length} thing${request.grant.things.length === 1 ? '' : 's'} granted` : ''}${request.delivered ? ' · collected by the agent' : ' · waiting for the agent to collect it'}`
    : '';
  return {
    id: request.id,
    title: agentRequestTitle(request),
    reason: request.agent?.reason || '',
    statusLabel: STATUS_LABEL[request.status] ?? request.status,
    meta: meta.join(' · '),
    askLabel: agentAskLabel(request),
    grantLabel,
    pending
  };
};

export type AgentApprovalDraft = {
  mode: 'preset' | 'existing';
  presetId: AgentTokenPresetId;
  tokenId: string;
  things: string[];
  expiry: string;
  maxUses: string;
  visibility: string;
  /** null = follow the preset's own read fence. */
  sandboxReads: boolean | null;
};

/** The popup opens pre-filled from what the agent asked for (the owner decides). */
export const initialApprovalDraft = (request: PublicAgentRequest | null): AgentApprovalDraft => {
  const asked = agentTokenPreset(request?.ask?.preset)?.id;
  const presetId: AgentTokenPresetId = asked ?? (request?.ask?.things?.length ? 'specific-things' : 'read-write-new');
  const expiryMs = request?.ask?.expiresInMs;
  const expiry = expiryMs && AGENT_EXPIRY_OPTIONS.some(option => option.value === String(expiryMs)) ? String(expiryMs) : AGENT_DEFAULT_EXPIRY;
  return {
    mode: 'preset',
    presetId,
    tokenId: '',
    things: [...(request?.ask?.things ?? [])],
    expiry,
    maxUses: request?.ask?.maxUses ? String(request.ask.maxUses) : '',
    visibility: 'all',
    sandboxReads: null
  };
};

export const draftSandboxReads = (draft: AgentApprovalDraft): boolean =>
  draft.sandboxReads ?? agentTokenPreset(draft.presetId)?.sandboxReads ?? false;

/** Specific-things always shows the picker; other rules show it once something is picked. */
export const draftShowsThings = (draft: AgentApprovalDraft): boolean =>
  draft.mode === 'preset' && (agentTokenPreset(draft.presetId)?.needsThings === true || draft.things.length > 0);

export const draftThingsHeading = (draft: AgentApprovalDraft): string =>
  agentTokenPreset(draft.presetId)?.needsThings ? 'Things this token may read and edit' : 'Also grant these things';

export type ApprovalPayload = { ok: true; body: Record<string, unknown> } | { ok: false; error: string };

export const approvalPayload = (requestId: string, draft: AgentApprovalDraft): ApprovalPayload => {
  if (draft.mode === 'existing') {
    if (!draft.tokenId) return { ok: false, error: 'Choose one of your tokens, or pick a rule instead.' };
    return { ok: true, body: { requestId, decision: 'approve', tokenId: draft.tokenId, things: draft.things } };
  }
  const preset = agentTokenPreset(draft.presetId) ?? AGENT_TOKEN_PRESETS[0];
  if (preset.needsThings && !draft.things.length) return { ok: false, error: 'Select at least one thing this token may use.' };
  let maxUses: number | null = null;
  if (draft.maxUses.trim()) {
    const parsed = Number(draft.maxUses);
    if (!Number.isInteger(parsed) || parsed < 1) return { ok: false, error: 'Maximum uses must be a whole number of at least 1, or empty for unlimited.' };
    maxUses = parsed;
  }
  const expiresInMs = draft.expiry === 'never' ? null : Number(draft.expiry) || AGENT_REQUEST_DEFAULT_EXPIRY_MS;
  return {
    ok: true,
    body: {
      requestId,
      decision: 'approve',
      token: {
        preset: preset.id,
        expiresInMs,
        maxUses,
        visibility: draft.visibility || 'all',
        sandboxReads: draftSandboxReads(draft)
      },
      things: draft.things
    }
  };
};

export const agentRequestExampleUrl = (origin: string, username: string | null | undefined): string => {
  const payload = JSON.stringify({ user: username || '<your username>', name: 'My agent', reason: 'What it will do' });
  return `${origin}/api/v1/user-request-token-get?payload=${encodeURIComponent(payload)}`;
};
