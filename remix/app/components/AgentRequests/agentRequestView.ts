// Pure view model for the agent-requests page and approval popup. No React,
// no network: the adapter (AgentRequests.tsx) feeds it server projections and
// local draft state, and it returns display rows and the decision payload.

import {
  AGENT_REQUEST_DEFAULT_EXPIRY_MS,
  AGENT_TOKEN_PRESETS,
  agentTokenPreset,
  normalizeAgentTokenAsk,
  type AgentTokenPreset,
  type AgentTokenPresetId,
  type PublicAgentRequest
} from '~/api/utils/agents/tokenRequestCore';
import {
  PAT_AUDIENCE_CATALOG,
  PAT_SCOPE_CATALOG,
  patAudiencesOfVisibility,
  patScopeCovers,
  patScopeSelected,
  patScopesIncludeCapability,
  togglePatAudience,
  togglePatScope,
  type PatVisibilityMode
} from '~/api/utils/auth/patScopes';

export const AGENT_REQUESTS_FEATURE = 'api.tokens-requests';
// 1.1.0: approvals carry ticked presets plus explicit catalog scopes and fences.
export const AGENT_REQUESTS_MIN_VERSION = '1.1.0';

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
  const ask = normalizeAgentTokenAsk(request.ask);
  const parts: string[] = ask.presets.map(id => agentTokenPreset(id)!.title.toLowerCase());
  for (const id of ask.scopes) {
    const scope = PAT_SCOPE_CATALOG.find(entry => entry.id === id);
    parts.push(scope ? `${scope.emoji} ${scope.title.toLowerCase()}` : id);
  }
  if (ask.things.length) parts.push(`${ask.things.length} specific thing${ask.things.length === 1 ? '' : 's'}`);
  if (ask.maxUses) parts.push(`${ask.maxUses} use${ask.maxUses === 1 ? '' : 's'}`);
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

/** The popup's editable state. Every option is an independent tick box: presets
 * are derived views over the effective scopes and fences, never a radio. */
export type AgentApprovalDraft = {
  /** Hand over an existing token instead of minting a new one. */
  useExisting: boolean;
  tokenId: string;
  /** Effective permissions of the new token (PAT catalog ids). */
  scopes: string[];
  /** Write sandbox: changes only things it created or was given. */
  onlyCreatedThings: boolean;
  /** Read fence: reads only things it created or was given. */
  sandboxReads: boolean;
  /** The 🎯 picker is ticked (at least one thing must be picked). */
  pickThings: boolean;
  things: string[];
  expiry: string;
  maxUses: string;
  visibility: PatVisibilityMode;
};

const emptyDraft = (): AgentApprovalDraft => ({
  useExisting: false,
  tokenId: '',
  scopes: [],
  onlyCreatedThings: false,
  sandboxReads: false,
  pickThings: false,
  things: [],
  expiry: AGENT_DEFAULT_EXPIRY,
  maxUses: '',
  visibility: 'all'
});

/** Is this preset's rule fully present in the draft? */
export const presetSelected = (draft: AgentApprovalDraft, preset: AgentTokenPreset): boolean => {
  if (!preset.scopes.every(scope => patScopeSelected(draft.scopes, scope))) return false;
  if (preset.fence === 'on' && !(draft.onlyCreatedThings && draft.sandboxReads)) return false;
  if (preset.fence === 'off' && (draft.onlyCreatedThings || draft.sandboxReads)) return false;
  return !preset.needsThings || draft.pickThings;
};

export const selectedPresetIds = (draft: AgentApprovalDraft): AgentTokenPresetId[] =>
  AGENT_TOKEN_PRESETS.filter(preset => presetSelected(draft, preset)).map(preset => preset.id);

/** A ticked preset whose whole rule another ticked preset already includes (shown ticked and locked). */
export const presetIncludedBy = (draft: AgentApprovalDraft, preset: AgentTokenPreset): AgentTokenPreset | null => {
  if (preset.fence !== 'any' || preset.needsThings || !presetSelected(draft, preset)) return null;
  return AGENT_TOKEN_PRESETS.find(other => other.id !== preset.id && presetSelected(draft, other) &&
    preset.scopes.every(scope => patScopeCovers(other.scopes, scope))) ?? null;
};

const withScopes = (scopes: readonly string[], add: readonly string[]) =>
  add.reduce((next, scope) => (patScopeSelected(next, scope) ? next : togglePatScope(next, scope, true)), [...scopes]);

/** Tick or untick one rule. Ticking adds its permissions (a union) and sets its fence;
 * unticking removes what only it contributes and keeps every other ticked rule intact. */
export const togglePreset = (draft: AgentApprovalDraft, id: unknown, selected?: boolean): AgentApprovalDraft => {
  const preset = agentTokenPreset(id);
  if (!preset) return draft;
  const isSelected = presetSelected(draft, preset);
  const want = selected ?? !isSelected;
  if (want === isSelected) return draft;
  if (want) {
    return {
      ...draft,
      useExisting: false,
      scopes: withScopes(draft.scopes, preset.scopes),
      onlyCreatedThings: preset.fence === 'on' ? true : preset.fence === 'off' ? false : draft.onlyCreatedThings,
      sandboxReads: preset.fence === 'on' ? true : preset.fence === 'off' ? false : draft.sandboxReads,
      // "All user data" makes a hand-picked fence meaningless; picked things stay as extra grants.
      pickThings: preset.needsThings ? true : preset.fence === 'off' ? false : draft.pickThings
    };
  }
  // Rules shown as "included by" this one were never separate choices, so they go with it.
  const impliedBy = (other: AgentTokenPreset) => other.fence === 'any' && !other.needsThings && other.scopes.every(scope => patScopeCovers(preset.scopes, scope));
  const others = AGENT_TOKEN_PRESETS.filter(other => other.id !== preset.id && presetSelected(draft, other) && !impliedBy(other));
  let scopes = preset.scopes.reduce((next, scope) => togglePatScope(next, scope, false), [...draft.scopes]);
  scopes = withScopes(scopes, others.flatMap(other => other.scopes));
  const keepFence = others.some(other => other.fence === 'on');
  return {
    ...draft,
    scopes,
    onlyCreatedThings: preset.fence === 'on' && !keepFence ? false : draft.onlyCreatedThings,
    sandboxReads: preset.fence === 'on' && !keepFence ? false : draft.sandboxReads,
    pickThings: preset.needsThings ? false : draft.pickThings
  };
};

/** Tick or untick one permission from the PAT scope catalog. */
export const toggleDraftScope = (draft: AgentApprovalDraft, id: unknown, selected?: boolean): AgentApprovalDraft =>
  typeof id === 'string' ? { ...draft, scopes: togglePatScope(draft.scopes, id, selected) } : draft;

/** Tick or untick one audience box; refuses to leave no audience at all. */
export const toggleDraftAudience = (draft: AgentApprovalDraft, audience: unknown): AgentApprovalDraft => {
  if (audience !== 'public' && audience !== 'private' && audience !== 'hidden') return draft;
  const next = togglePatAudience(draft.visibility, audience);
  return next ? { ...draft, visibility: next } : draft;
};

/** The popup opens pre-filled from what the agent asked for (the owner decides). */
export const initialApprovalDraft = (request: PublicAgentRequest | null): AgentApprovalDraft => {
  const ask = normalizeAgentTokenAsk(request?.ask);
  // Nothing asked at all → the cautious "only new data" default. An agent that
  // names exact permissions gets just those, pre-ticked (least privilege).
  const presets: AgentTokenPresetId[] = ask.presets.length ? ask.presets
    : ask.things.length ? ['specific-things']
      : request && !ask.scopes.length ? ['read-write-new'] : [];
  let draft = presets.reduce((next, id) => togglePreset(next, id, true), emptyDraft());
  draft = { ...draft, scopes: withScopes(draft.scopes, ask.scopes), things: [...ask.things] };
  const expiryMs = ask.expiresInMs;
  const expiry = expiryMs && AGENT_EXPIRY_OPTIONS.some(option => option.value === String(expiryMs)) ? String(expiryMs) : AGENT_DEFAULT_EXPIRY;
  return { ...draft, expiry, maxUses: ask.maxUses ? String(ask.maxUses) : '' };
};

/** Specific-things always shows the picker; other rules show it once something is picked. */
export const draftShowsThings = (draft: AgentApprovalDraft): boolean => !draft.useExisting && (draft.pickThings || draft.things.length > 0);

const SPECIFIC_THINGS = agentTokenPreset('specific-things')!;
/** The 🎯 rule is in force, so at least one thing must be picked. */
export const draftPicksThings = (draft: AgentApprovalDraft): boolean => !draft.useExisting && presetSelected(draft, SPECIFIC_THINGS);

export const draftThingsHeading = (draft: AgentApprovalDraft): string =>
  draftPicksThings(draft) ? 'Things this token may read and edit' : 'Also grant these things';

/** Turn a Things fence on or off from Customise. */
export const setDraftFence = (draft: AgentApprovalDraft, fence: 'onlyCreatedThings' | 'sandboxReads', on: boolean): AgentApprovalDraft =>
  ({ ...draft, [fence]: on });

const SCOPES_BY_ID = new Map(PAT_SCOPE_CATALOG.map(scope => [scope.id, scope]));

/** One line naming every effective permission, for the collapsed Permissions heading. */
export const draftScopeSummary = (draft: AgentApprovalDraft): string =>
  draft.scopes.length
    ? draft.scopes.map(id => { const scope = SCOPES_BY_ID.get(id); return scope ? `${scope.emoji} ${scope.title}` : id; }).join(' · ')
    : 'none ticked yet';

export type AgentScopeRow = { id: string; emoji: string; title: string; description: string; selected: boolean };
export const draftScopeRows = (draft: AgentApprovalDraft): AgentScopeRow[] =>
  PAT_SCOPE_CATALOG.map(scope => ({ id: scope.id, emoji: scope.emoji, title: scope.title, description: scope.description, selected: patScopeSelected(draft.scopes, scope.id) }));

export type AgentPresetRow = { id: string; emoji: string; title: string; description: string; selected: boolean; locked: boolean; includedBy: string };
export const draftPresetRows = (draft: AgentApprovalDraft): AgentPresetRow[] =>
  AGENT_TOKEN_PRESETS.map(preset => {
    const includedBy = draft.useExisting ? null : presetIncludedBy(draft, preset);
    return {
      id: preset.id, emoji: preset.emoji, title: preset.title, description: preset.description,
      selected: !draft.useExisting && presetSelected(draft, preset),
      locked: draft.useExisting || !!includedBy,
      includedBy: includedBy ? `Included by ${includedBy.emoji} ${includedBy.title.toLowerCase()}` : ''
    };
  });

export type AgentAudienceRow = { id: string; label: string; description: string; selected: boolean };
export const draftAudienceRows = (draft: AgentApprovalDraft): AgentAudienceRow[] => {
  const selected = patAudiencesOfVisibility(draft.visibility);
  return PAT_AUDIENCE_CATALOG.map(audience => ({ id: audience.id, label: `${audience.emoji} ${audience.title}`, description: audience.description, selected: selected.includes(audience.id) }));
};

/** Lopu and Action permissions act as the account; say so whenever they are ticked. */
export const draftCapabilityNote = (draft: AgentApprovalDraft): string =>
  !draft.useExisting && patScopesIncludeCapability(draft.scopes)
    ? 'Lopu and Action permissions act as you through those features. Lopu chat and Action runs use Things only as the permissions, rules and audience below allow; voice and recordings are not narrowed by them.'
    : '';

export type ApprovalPayload = { ok: true; body: Record<string, unknown> } | { ok: false; error: string };

export const approvalPayload = (requestId: string, draft: AgentApprovalDraft): ApprovalPayload => {
  if (draft.useExisting) {
    if (!draft.tokenId) return { ok: false, error: 'Choose one of your tokens, or untick “Use an existing token” and tick rules instead.' };
    return { ok: true, body: { requestId, decision: 'approve', tokenId: draft.tokenId, things: draft.things } };
  }
  if (!draft.scopes.length) return { ok: false, error: 'Tick at least one rule or permission for this token.' };
  if (draftPicksThings(draft) && !draft.things.length) return { ok: false, error: 'Select at least one thing this token may use.' };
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
        presets: selectedPresetIds(draft),
        scopes: draft.scopes,
        onlyCreatedThings: draft.onlyCreatedThings,
        sandboxReads: draft.sandboxReads,
        expiresInMs,
        maxUses,
        visibility: draft.visibility || 'all'
      },
      things: draft.things
    }
  };
};

export const agentRequestExampleUrl = (origin: string, username: string | null | undefined): string => {
  const payload = JSON.stringify({ user: username || '<your username>', name: 'My agent', reason: 'What it will do' });
  return `${origin}/api/v1/user-request-token-get?payload=${encodeURIComponent(payload)}`;
};
