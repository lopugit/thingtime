import React from 'react';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { TransientBlockHost, type TransientBlockActions } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { useLopu } from '../Lopu/useLopu';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { claudeAccountBlocks } from './claudeAccountBlocks';
import { CLAUDE_ACCOUNT_KINDS, CLAUDE_ACCOUNT_ENDPOINT, claudeAccountDraftError, claudeAccountEntries, type ClaudeAccountEntry, type ClaudeAccountKind } from '~/connections/claudeAccounts';

// Claude accounts live in the existing Secure Vault, the same store Lopu reads,
// so a saved account is selectable immediately without a second credential store.
export function ClaudeAccounts({ scopeKey, isCurrent }: { scopeKey: string; isCurrent: () => boolean }) {
  const cacheKey = `tt-connections-claude:${scopeKey}`;
  const lopu = useLopu();
  const [entries, setEntries] = React.useState<ClaudeAccountEntry[]>(() => readLocalCache<ClaudeAccountEntry[]>(cacheKey) || []);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [selected, setSelected] = React.useState<ClaudeAccountKind['id'] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const generation = React.useRef(0);
  const live = React.useRef(true);
  const active = React.useCallback((current: number) => live.current && isCurrent() && current === generation.current, [isCurrent]);

  const refresh = React.useCallback(async () => {
    const current = ++generation.current;
    const response = await fetch('/api/v1/lopu/vault', { credentials: 'include', cache: 'no-store' });
    const result = await response.json().catch(() => ({}));
    if (!active(current)) return;
    if (!response.ok || !result?.ok) throw new Error(result?.error || 'Your Claude accounts could not be loaded.');
    const next = claudeAccountEntries(result);
    setEntries(next);
    setConfigured(result.vaultConfigured === true);
    setProblem('');
    writeLocalCache(cacheKey, next);
  }, [active, cacheKey]);

  React.useEffect(() => {
    live.current = true;
    void refresh().catch(error => { if (live.current && isCurrent()) setProblem(error instanceof Error ? error.message : 'Your Claude accounts could not be loaded.'); });
    return () => { live.current = false; };
  }, [isCurrent, refresh]);

  const post = async (body: Record<string, unknown>, version: string, signal: AbortSignal) => {
    await requireThingtimeCapability('api.lopu-vault', version);
    signal.throwIfAborted();
    const response = await fetch('/api/v1/lopu/vault', {
      method: 'POST', signal, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok) throw new Error(result?.error || 'Secure Vault action failed.');
    return result;
  };

  // The mutation is fenced by the form's transient lifetime; the follow-up list
  // read is fenced only by identity, because closing the form ends that lifetime.
  const run = async (signal: AbortSignal, work: () => Promise<void>, failure: string, done?: () => void) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (error) {
      if (!signal.aborted && live.current && isCurrent()) {
        const message = error instanceof Error ? error.message : 'Try again.';
        setProblem(message);
        lopu({ title: failure, description: message, status: 'error' });
      }
      if (live.current) setBusy(false);
      return;
    }
    if (!live.current || !isCurrent()) return;
    done?.();
    await refresh().catch(error => { if (live.current && isCurrent()) setProblem(error instanceof Error ? error.message : 'Your Claude accounts could not be loaded.'); });
    if (live.current) setBusy(false);
  };

  const actions: TransientBlockActions = {
    add: ({ inputs, signal }) => {
      signal.throwIfAborted();
      const kind = CLAUDE_ACCOUNT_KINDS.find(item => item.id === inputs.id);
      if (!busy && configured !== false && kind) { setProblem(''); setSelected(kind.id); }
    },
    cancel: ({ signal }) => { signal.throwIfAborted(); if (!busy) { setSelected(null); setProblem(''); } },
    save: ({ inputs, readField, signal }) => {
      const kind = CLAUDE_ACCOUNT_KINDS.find(item => item.id === inputs.id);
      if (busy || !kind || selected !== kind.id) return;
      const name = readField('accountName'), token = readField('accountToken');
      const invalid = claudeAccountDraftError(kind.id, name, token);
      if (invalid) { setProblem(invalid); return; }
      return run(signal, async () => {
        await post({ action: 'save-provider', provider: kind.id, endpoint: CLAUDE_ACCOUNT_ENDPOINT, name: String(name).trim(), token: String(token).trim() }, kind.vaultVersion, signal);
      }, 'Claude account could not be saved', () => {
        setSelected(null);
        lopu({ title: `${kind.name} account saved 🎉`, description: 'Choose it in Lopu’s model picker.', status: 'success' });
      });
    },
    remove: ({ inputs, signal }) => {
      const entry = entries.find(item => item.id === inputs.id);
      if (busy || !entry) return;
      return run(signal, () => post({ action: 'delete', id: entry.id }, '1.1.0', signal).then(() => undefined),
        'Claude account could not be removed', () => lopu({ title: `Removed ${entry.name}`, status: 'success' }));
    }
  };

  const scope = { claude: { busy, ok: !problem, problem, kinds: CLAUDE_ACCOUNT_KINDS.map(kind => {
    const saved = entries.filter(entry => entry.provider === kind.id);
    return { id: kind.id, name: kind.name, about: kind.about, credentialLabel: kind.credentialLabel, help: kind.help, guide: kind.guide, guideHref: kind.guideHref,
      entries: saved.map(entry => ({ id: entry.id, name: entry.name, busy })), empty: !saved.length,
      needsSetup: configured === false, cannotAdd: busy || configured === false, selected: selected === kind.id };
  }) } };
  return <SettingsDocumentHost documentKey="connections-claude-accounts" defaultDocument={claudeAccountBlocks} scopeKey={scopeKey} title="Claude accounts layout" editLayoutLabel="Edit Claude account cards">
    {({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={`${scopeKey}:${selected || ''}`} scope={scope} actions={actions} enabled={!editing}
      onError={() => setProblem('That Claude account action could not run. Try again.')}>
      <WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
    </TransientBlockHost>}
  </SettingsDocumentHost>;
}
