// AI accounts saved as Secure Vault provider entries — the same store Lopu
// reads, so a saved account is selectable immediately without a second
// credential store. One provider-configurable catalog covers every vault-backed
// AI account group shown in the Connections library.
//
// Only providers without a public third-party OAuth for their AI product live
// here. Each kind maps to an existing Secure Vault provider kind and the
// official endpoint the vault's provider template uses (userVaultCore.ts;
// aiVaultAccounts.test.ts keeps the two in step).
//
// - Claude: Anthropic offers no third-party OAuth for Claude plans. Claude Code
//   OAuth tokens come from `claude setup-token` and run only in the official
//   Claude Code runtime; Console API keys use the Messages API with API billing.
// - Grok: xAI documents API keys (Authorization: Bearer) for its API. Its Grok
//   subscription sign-in serves xAI's own clients and named partner
//   integrations; there is no public OAuth client registration, and Thingtime
//   never borrows another product's client.
// - Gemini: Gemini API keys come from Google AI Studio. A Google OAuth grant for
//   the Gemini API is a separate named connection (`gemini-account`).

export type AIVaultProviderKind = 'anthropic' | 'anthropic-api-key' | 'xai' | 'google';

export type AIVaultAccountKind = {
  id: AIVaultProviderKind;
  name: string;
  about: string;
  credentialLabel: string;
  help: string;
  guide: string;
  guideHref: string;
  endpoint: string;
  /** Minimum api.lopu-vault version for saving this kind without a model. */
  vaultVersion: string;
};

export type AIVaultAccountGroup = {
  /** Scope name and block-id prefix; also the brand used for the group icon. */
  id: 'claude' | 'grok' | 'gemini';
  name: string;
  about: string;
  documentKey: string;
  kinds: readonly AIVaultAccountKind[];
};

export type AIVaultAccountEntry = { id: string; name: string; provider: AIVaultProviderKind };

const ANTHROPIC_ENDPOINT = 'https://api.anthropic.com';

export const AI_VAULT_ACCOUNT_GROUPS: readonly AIVaultAccountGroup[] = [
  {
    id: 'claude',
    name: 'Claude',
    about: 'Save as many Claude accounts as you need. Each one is encrypted in your Secure Vault and appears in Lopu’s model picker.',
    // Existing saved layouts keep this document key and their `claude.*` bindings.
    documentKey: 'connections-claude-accounts',
    kinds: [
      {
        id: 'anthropic',
        name: 'Claude Code (Claude plan)',
        about: 'Uses your Claude Pro or Max plan through the official Claude Code runtime.',
        credentialLabel: 'Claude Code OAuth token',
        help: 'Run claude setup-token in your own terminal while signed in to the Claude account you want to add, then paste the sk-ant-oat token here.',
        guide: 'Claude Code setup-token guide',
        guideHref: 'https://code.claude.com/docs/en/cli-reference',
        endpoint: ANTHROPIC_ENDPOINT,
        vaultVersion: '1.1.0'
      },
      {
        id: 'anthropic-api-key',
        name: 'Claude API (Console key)',
        about: 'Uses an Anthropic Console API key with separate pay-as-you-go API billing.',
        credentialLabel: 'Anthropic Console API key',
        help: 'Create a workspace-scoped key in the Anthropic Console and paste it here.',
        guide: 'Open Anthropic Console API keys',
        guideHref: 'https://console.anthropic.com/settings/keys',
        endpoint: ANTHROPIC_ENDPOINT,
        vaultVersion: '1.3.0'
      }
    ]
  },
  {
    id: 'grok',
    name: 'Grok',
    about: 'Save as many xAI API keys as you need, for example one per team. Each one is encrypted in your Secure Vault and appears in Lopu’s model picker. xAI has no public sign-in for other apps, so SuperGrok and X Premium plans cannot be connected here.',
    documentKey: 'connections-grok-accounts',
    kinds: [
      {
        id: 'xai',
        name: 'Grok API (xAI key)',
        about: 'Uses an xAI API key. API usage is billed to the key’s xAI team, separately from Grok subscriptions.',
        credentialLabel: 'xAI API key',
        help: 'In the xAI Console, open API Keys for the team you want to use, create a key and paste it here.',
        guide: 'Open the xAI Console',
        guideHref: 'https://console.x.ai/',
        endpoint: 'https://api.x.ai/v1',
        vaultVersion: '1.1.0'
      }
    ]
  },
  {
    id: 'gemini',
    name: 'Gemini',
    about: 'Save as many Gemini API keys as you need. Each one is encrypted in your Secure Vault and appears in Lopu’s model picker. To authorize the Gemini API with a Google account instead, add a Gemini API grant under Named auth connections.',
    documentKey: 'connections-gemini-accounts',
    kinds: [
      {
        id: 'google',
        name: 'Gemini API (AI Studio key)',
        about: 'Uses a Gemini API key from Google AI Studio. Usage and limits follow the key’s Google Cloud project.',
        credentialLabel: 'Gemini API key',
        help: 'Create a key in Google AI Studio and paste it here. The Gemini API rejects unrestricted standard keys, so restrict the key to the Gemini API; an IP restriction must allow this Thingtime server.',
        guide: 'Open Google AI Studio API keys',
        guideHref: 'https://aistudio.google.com/apikey',
        endpoint: 'https://generativelanguage.googleapis.com/v1beta',
        vaultVersion: '1.1.0'
      }
    ]
  }
];

export const AI_VAULT_ACCOUNT_KINDS: readonly AIVaultAccountKind[] = AI_VAULT_ACCOUNT_GROUPS.flatMap(group => group.kinds);

export const aiVaultAccountKind = (id: unknown): AIVaultAccountKind | null =>
  AI_VAULT_ACCOUNT_KINDS.find(kind => kind.id === id) || null;

export const aiVaultAccountGroup = (id: unknown): AIVaultAccountGroup | null =>
  AI_VAULT_ACCOUNT_GROUPS.find(group => group.id === id) || null;

// Recognizable credentials of another listed kind. Only refusals are inferred
// from a prefix; acceptance never is, because providers can add key formats.
const foreignCredential = (kind: AIVaultProviderKind, token: string): string | null => {
  if (token.startsWith('ya29.')) return 'That is a short-lived Google OAuth access token, not an API key. Add a Gemini API grant under Named auth connections instead.';
  if (kind !== 'anthropic' && kind !== 'anthropic-api-key' && token.startsWith('sk-ant-')) return 'That is an Anthropic credential. Add it under Claude instead.';
  if (kind !== 'xai' && token.startsWith('xai-')) return 'That is an xAI API key. Add it under Grok instead.';
  if (kind !== 'google' && token.startsWith('AIza')) return 'That is a Google API key. Add it under Gemini instead.';
  return null;
};

/** Pure client-side checks before a secret leaves the form. The server repeats
 * the authoritative validation where the vault defines one. */
export function aiVaultAccountDraftError(kind: AIVaultProviderKind, name: unknown, token: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'Enter an account name.';
  if (typeof token !== 'string' || !token.trim()) return 'Paste the credential for this account.';
  const value = token.trim();
  if (/\s/.test(value)) return 'Paste the credential as one line without spaces.';
  if (kind === 'anthropic' && !value.startsWith('sk-ant-oat')) return 'Paste a Claude Code OAuth token (sk-ant-oat…). Console API keys belong in Claude API.';
  if (kind === 'anthropic-api-key' && value.startsWith('sk-ant-oat')) return 'That is a Claude Code OAuth token. Add it under Claude Code instead.';
  return foreignCredential(kind, value);
}

/** Public metadata only: the vault list never returns secrets. */
export function aiVaultAccountEntries(payload: unknown, kinds: readonly AIVaultAccountKind[] = AI_VAULT_ACCOUNT_KINDS): AIVaultAccountEntry[] {
  const entries = (payload as { entries?: unknown })?.entries;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: any) => entry?.kind === 'provider' && typeof entry.id === 'string' && typeof entry.name === 'string' &&
    kinds.some(kind => kind.id === entry.provider) ? [{ id: entry.id, name: entry.name, provider: entry.provider }] : []);
}

export type AIVaultGroupState = {
  /** Last known list: cached or confirmed. Null on a cold start. */
  entries: readonly AIVaultAccountEntry[] | null;
  configured: boolean | null;
  /** A vault write is in flight. */
  busy: boolean;
  /** The list is being read (cold start or background refresh). */
  loading: boolean;
  problem: string;
  selected: AIVaultProviderKind | null;
  iconUrl: string;
};

/** The block scope for one group, under its own name (`claude`, `grok`,
 * `gemini`). Field names are a saved-layout contract: keep them stable.
 * `busy` drives the single inline status indicator (writes and reads); the
 * empty-state copy waits for a known list instead of flashing during a cold start. */
export function aiVaultGroupScope(group: AIVaultAccountGroup, state: AIVaultGroupState) {
  const known = state.entries || [];
  return { [group.id]: { busy: state.busy || state.loading, ok: !state.problem, problem: state.problem, name: group.name, iconUrl: state.iconUrl,
    kinds: group.kinds.map(kind => {
      const saved = known.filter(entry => entry.provider === kind.id);
      return { id: kind.id, name: kind.name, about: kind.about, credentialLabel: kind.credentialLabel, help: kind.help, guide: kind.guide, guideHref: kind.guideHref,
        entries: saved.map(entry => ({ id: entry.id, name: entry.name, busy: state.busy })), empty: !!state.entries && !saved.length,
        needsSetup: state.configured === false, cannotAdd: state.busy || state.configured === false, selected: state.selected === kind.id };
    }) } };
}

/** Collapsed-section summary: counts only, never names or credentials. */
export function aiVaultGroupSummary(group: AIVaultAccountGroup, entries: readonly AIVaultAccountEntry[] | null): string | undefined {
  if (!entries) return undefined;
  const count = entries.filter(entry => group.kinds.some(kind => kind.id === entry.provider)).length;
  return count === 0 ? 'No accounts saved' : count === 1 ? '1 account saved' : `${count} accounts saved`;
}
