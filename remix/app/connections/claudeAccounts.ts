// Claude accounts live in the existing Secure Vault, the same store Lopu reads,
// so a saved account is selectable immediately without a second credential store.
// Anthropic does not offer third-party OAuth for Claude plans: Claude Code
// OAuth tokens come from `claude setup-token` and run only in the official
// Claude Code runtime; Console API keys use the Messages API with API billing.
export const CLAUDE_ACCOUNT_KINDS = [
  {
    id: 'anthropic',
    name: 'Claude Code (Claude plan)',
    about: 'Uses your Claude Pro or Max plan through the official Claude Code runtime.',
    credentialLabel: 'Claude Code OAuth token',
    help: 'Run claude setup-token in your own terminal while signed in to the Claude account you want to add, then paste the sk-ant-oat token here.',
    guide: 'Claude Code setup-token guide',
    guideHref: 'https://code.claude.com/docs/en/cli-reference',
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
    vaultVersion: '1.3.0'
  }
] as const;
export type ClaudeAccountKind = (typeof CLAUDE_ACCOUNT_KINDS)[number];
export type ClaudeAccountEntry = { id: string; name: string; provider: ClaudeAccountKind['id'] };
export const CLAUDE_ACCOUNT_ENDPOINT = 'https://api.anthropic.com';

/** Pure client-side checks before a secret leaves the form. The server repeats
 * the authoritative validation for Console keys. */
export function claudeAccountDraftError(kind: ClaudeAccountKind['id'], name: unknown, token: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'Enter an account name.';
  if (typeof token !== 'string' || !token.trim()) return 'Paste the credential for this account.';
  if (kind === 'anthropic' && !token.trim().startsWith('sk-ant-oat')) return 'Paste a Claude Code OAuth token (sk-ant-oat…). Console API keys belong in Claude API.';
  if (kind === 'anthropic-api-key' && token.trim().startsWith('sk-ant-oat')) return 'That is a Claude Code OAuth token. Add it under Claude Code instead.';
  return null;
}

/** Public metadata only: the vault list never returns secrets. */
export function claudeAccountEntries(payload: unknown): ClaudeAccountEntry[] {
  const entries = (payload as { entries?: unknown })?.entries;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: any) => entry?.kind === 'provider' && typeof entry.id === 'string' && typeof entry.name === 'string' &&
    CLAUDE_ACCOUNT_KINDS.some(kind => kind.id === entry.provider) ? [{ id: entry.id, name: entry.name, provider: entry.provider }] : []);
}

