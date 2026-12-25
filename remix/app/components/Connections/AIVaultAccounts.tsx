import React from 'react';
import { Box } from '@chakra-ui/react';
import { SettingsSection } from '../Settings/SettingsSection';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { TransientBlockHost, type TransientBlockActions } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { useLopu } from '../Lopu/useLopu';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { connectionIconUrl } from '~/connections/providerIcons';
import { aiVaultAccountBlocks } from './aiVaultAccountBlocks';
import {
  AI_VAULT_ACCOUNT_GROUPS, aiVaultAccountDraftError, aiVaultAccountEntries, aiVaultGroupScope, aiVaultGroupSummary,
  type AIVaultAccountEntry, type AIVaultAccountGroup, type AIVaultProviderKind
} from '~/connections/aiVaultAccounts';

const VAULT = '/api/v1/lopu/vault';
const LOAD_FAILED = 'Your AI accounts could not be loaded.';

type Run = (signal: AbortSignal, work: () => Promise<void>, options: { failure: string; report: (message: string) => void; done?: () => void }) => Promise<void>;
type VaultState = {
  entries: AIVaultAccountEntry[] | null;
  loading: boolean;
  configured: boolean | null;
  busy: boolean;
  loadProblem: string;
  post: (body: Record<string, unknown>, version: string, signal: AbortSignal) => Promise<unknown>;
  run: Run;
};

/** Every vault-backed AI account group (Claude, Grok, Gemini) from one
 * implementation and one Secure Vault read. Each group is a collapsed
 * sub-section whose editable card document mounts on first open. Nothing is
 * fetched until `active` (the enclosing section was opened). */
export function AIVaultAccounts({ scopeKey, isCurrent, active, iconsEnabled }: {
  scopeKey: string; isCurrent: () => boolean; active: boolean; iconsEnabled: boolean;
}) {
  const vault = useAIVault(scopeKey, isCurrent, active);
  return <>{AI_VAULT_ACCOUNT_GROUPS.map(group =>
    <AIVaultGroupSection key={group.id} group={group} scopeKey={scopeKey} isCurrent={isCurrent} vault={vault} iconsEnabled={iconsEnabled} />)}</>;
}

function useAIVault(scopeKey: string, isCurrent: () => boolean, active: boolean): VaultState {
  const cacheKey = `tt-connections-ai-vault:${scopeKey}`;
  const lopu = useLopu();
  // First paint: this account's last known list (or the earlier Claude-only cache).
  const [entries, setEntries] = React.useState<AIVaultAccountEntry[] | null>(() =>
    readLocalCache<AIVaultAccountEntry[]>(cacheKey) || readLocalCache<AIVaultAccountEntry[]>(`tt-connections-claude:${scopeKey}`));
  const [loading, setLoading] = React.useState(true);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [loadProblem, setLoadProblem] = React.useState('');
  const generation = React.useRef(0);
  const live = React.useRef(true);
  const current = React.useCallback((value: number) => live.current && isCurrent() && value === generation.current, [isCurrent]);

  const refresh = React.useCallback(async () => {
    const value = ++generation.current;
    const response = await fetch(VAULT, { credentials: 'include', cache: 'no-store' });
    const result = await response.json().catch(() => ({}));
    if (!current(value)) return;
    if (!response.ok || !result?.ok) throw new Error(result?.error || LOAD_FAILED);
    const next = aiVaultAccountEntries(result);
    setEntries(next);
    setConfigured(result.vaultConfigured === true);
    setLoadProblem('');
    setLoading(false);
    writeLocalCache(cacheKey, next);
  }, [cacheKey, current]);

  const failLoad = React.useCallback((error: unknown) => {
    if (!live.current || !isCurrent()) return;
    setLoadProblem(error instanceof Error ? error.message : LOAD_FAILED);
    setLoading(false);
  }, [isCurrent]);

  React.useEffect(() => {
    live.current = true;
    if (active) void refresh().catch(failLoad);
    return () => { live.current = false; };
  }, [active, failLoad, refresh]);

  const post = React.useCallback(async (body: Record<string, unknown>, version: string, signal: AbortSignal) => {
    await requireThingtimeCapability('api.lopu-vault', version);
    signal.throwIfAborted();
    const response = await fetch(VAULT, {
      method: 'POST', signal, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok) throw new Error(result?.error || 'Secure Vault action failed.');
    return result;
  }, []);

  // The mutation is fenced by the form's transient lifetime; the follow-up list
  // read is fenced only by identity, because closing the form ends that lifetime.
  const run: Run = React.useCallback(async (signal, work, { failure, report, done }) => {
    setBusy(true);
    report('');
    try {
      await work();
    } catch (error) {
      if (!signal.aborted && live.current && isCurrent()) {
        const message = error instanceof Error ? error.message : 'Try again.';
        report(message);
        lopu({ title: failure, description: message, status: 'error' });
      }
      if (live.current) setBusy(false);
      return;
    }
    if (!live.current || !isCurrent()) return;
    done?.();
    await refresh().catch(failLoad);
    if (live.current) setBusy(false);
  }, [failLoad, isCurrent, lopu, refresh]);

  return { entries, loading, configured, busy, loadProblem, post, run };
}

function AIVaultGroupSection({ group, scopeKey, isCurrent, vault, iconsEnabled }: {
  group: AIVaultAccountGroup; scopeKey: string; isCurrent: () => boolean; vault: VaultState; iconsEnabled: boolean;
}) {
  const [opened, setOpened] = React.useState(false);
  return <Box id={`ai-accounts-${group.id}`} minW={0}>
    <SettingsSection eyebrow={group.name} summary={aiVaultGroupSummary(group, vault.entries)}
      onToggle={open => { if (open) setOpened(true); }}>
      {opened ? <AIVaultGroupCards group={group} scopeKey={scopeKey} isCurrent={isCurrent} vault={vault} iconsEnabled={iconsEnabled} /> : null}
    </SettingsSection>
  </Box>;
}

function AIVaultGroupCards({ group, scopeKey, isCurrent, vault, iconsEnabled }: {
  group: AIVaultAccountGroup; scopeKey: string; isCurrent: () => boolean; vault: VaultState; iconsEnabled: boolean;
}) {
  const lopu = useLopu();
  const [selected, setSelected] = React.useState<AIVaultProviderKind | null>(null);
  const [problem, setProblem] = React.useState('');
  const live = React.useRef(true);
  React.useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const report = React.useCallback((message: string) => { if (live.current) setProblem(message); }, []);
  const defaultDocument = React.useMemo(() => aiVaultAccountBlocks(group), [group]);
  const kindOf = (id: unknown) => group.kinds.find(kind => kind.id === id);
  const entries = (vault.entries || []).filter(entry => kindOf(entry.provider));
  const { busy, configured } = vault;

  const actions: TransientBlockActions = {
    add: ({ inputs, signal }) => {
      signal.throwIfAborted();
      const kind = kindOf(inputs.id);
      if (!busy && configured !== false && kind) { setProblem(''); setSelected(kind.id); }
    },
    cancel: ({ signal }) => { signal.throwIfAborted(); if (!busy) { setSelected(null); setProblem(''); } },
    save: ({ inputs, readField, signal }) => {
      const kind = kindOf(inputs.id);
      if (busy || !kind || selected !== kind.id) return;
      const name = readField('accountName'), token = readField('accountToken');
      const invalid = aiVaultAccountDraftError(kind.id, name, token);
      if (invalid) { setProblem(invalid); return; }
      return vault.run(signal, async () => {
        await vault.post({ action: 'save-provider', provider: kind.id, endpoint: kind.endpoint, name: String(name).trim(), token: String(token).trim() }, kind.vaultVersion, signal);
      }, { failure: `${group.name} account could not be saved`, report, done: () => {
        if (live.current) setSelected(null);
        lopu({ type: 'toast:ai-account-saved', title: `${kind.name} account saved 🎉`, description: 'Choose it in Lopu’s model picker.', status: 'success' });
      } });
    },
    remove: ({ inputs, signal }) => {
      const entry = entries.find(item => item.id === inputs.id);
      if (busy || !entry) return;
      return vault.run(signal, () => vault.post({ action: 'delete', id: entry.id }, '1.1.0', signal).then(() => undefined),
        { failure: `${group.name} account could not be removed`, report, done: () => lopu({ type: 'toast:ai-account-removed', title: `Removed ${entry.name}`, status: 'success' }) });
    }
  };

  const scope = aiVaultGroupScope(group, { entries: vault.entries ? entries : null, configured, busy, loading: vault.loading,
    problem: problem || vault.loadProblem, selected, iconUrl: connectionIconUrl(group.id, iconsEnabled) });
  return <SettingsDocumentHost documentKey={group.documentKey} defaultDocument={defaultDocument} scopeKey={scopeKey}
    title={`${group.name} accounts layout`} editLayoutLabel={`Edit ${group.name} account cards`}>
    {({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={`${scopeKey}:${group.id}:${selected || ''}`} scope={scope} actions={actions} enabled={!editing}
      onError={() => setProblem(`That ${group.name} account action could not run. Try again.`)}>
      <WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
    </TransientBlockHost>}
  </SettingsDocumentHost>;
}
