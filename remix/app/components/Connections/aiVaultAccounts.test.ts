import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingsDocumentBlocks } from '../Settings/settingsDocument';
import { aiVaultAccountBlocks } from './aiVaultAccountBlocks';
import { providerTemplateFor, normalizeLopuProviderKind } from '../../api/utils/lopu/userVaultCore';
import { connectionBrand } from '../../connections/providerIcons';
import {
  AI_VAULT_ACCOUNT_GROUPS, AI_VAULT_ACCOUNT_KINDS, aiVaultAccountDraftError, aiVaultAccountEntries, aiVaultAccountGroup, aiVaultGroupScope, aiVaultGroupSummary
} from '../../connections/aiVaultAccounts';

const find = (blocks: any[], id: string): any => {
  for (const block of blocks) {
    if (block.id === id) return block;
    const nested = find(block.children || [], id);
    if (nested) return nested;
  }
  return null;
};
const walk = (blocks: any[], visit: (block: any) => void) => {
  for (const block of blocks) { visit(block); walk(block.children || [], visit); }
};
const group = (id: string) => aiVaultAccountGroup(id)!;

test('one catalog covers Claude, Grok and Gemini vault accounts on the existing vault kinds and official endpoints', () => {
  assert.deepEqual(AI_VAULT_ACCOUNT_GROUPS.map(item => item.id), ['claude', 'grok', 'gemini']);
  assert.deepEqual(AI_VAULT_ACCOUNT_KINDS.map(kind => kind.id), ['anthropic', 'anthropic-api-key', 'xai', 'google']);
  // Existing Claude layouts keep their document key; new groups get their own.
  assert.deepEqual(AI_VAULT_ACCOUNT_GROUPS.map(item => item.documentKey), ['connections-claude-accounts', 'connections-grok-accounts', 'connections-gemini-accounts']);
  for (const kind of AI_VAULT_ACCOUNT_KINDS) {
    // The client sends the same endpoint the vault's provider template declares.
    assert.equal(normalizeLopuProviderKind(kind.id), kind.id);
    assert.equal(providerTemplateFor(kind.id)?.endpoint, kind.endpoint, kind.id);
    assert.match(kind.guideHref, /^https:\/\//);
    assert.match(kind.vaultVersion, /^1\.\d+\.\d+$/);
  }
  assert.equal(group('grok').kinds[0].endpoint, 'https://api.x.ai/v1');
  assert.equal(group('gemini').kinds[0].endpoint, 'https://generativelanguage.googleapis.com/v1beta');
  // Brand marks for every group come from the fixed public brand list.
  for (const item of AI_VAULT_ACCOUNT_GROUPS) assert.ok(connectionBrand(item.id), item.id);
});

test('every group renders valid editable settings blocks with an unbound secret field and its own scope', () => {
  for (const item of AI_VAULT_ACCOUNT_GROUPS) {
    const blocks = aiVaultAccountBlocks(item);
    assert.ok(settingsDocumentBlocks(blocks));
    const token = find(blocks, `${item.id}-token-input`);
    assert.equal(token.props.type, 'password');
    assert.equal(token.props['data-tt-private-control'], '');
    for (const key of ['value', 'defaultValue', 'default-value']) assert.equal(key in token.props, false);
    // A saved layout can never carry a credential value.
    assert.throws(() => settingsDocumentBlocks([{ ...token, props: { ...token.props, value: 'synthetic-secret' } }]));
    // Each repeated field stays its own block.
    for (const suffix of ['logo', 'heading', 'kind-name', 'account-name', 'account-remove', 'kind-add', 'save', 'cancel', 'guide'])
      assert.ok(find(blocks, `${item.id}-${suffix}`), `${item.id}-${suffix}`);
    // Bindings stay inside the group's own scope and the repeated item.
    walk(blocks, block => {
      const text = JSON.stringify([block.text, block.props, block.condition]);
      for (const [, path] of text.matchAll(/\{([a-z]+)\.[A-Za-z.]+\}/g)) assert.ok(path === item.id || path === 'item', `${block.id}: ${path}`);
      if (block.props?.itemsPath) assert.ok([`${item.id}.kinds`, 'item.entries'].includes(block.props.itemsPath));
      if (block.condition) assert.ok(block.condition.arg === `${item.id}.busy` || block.condition.arg.startsWith('item.'));
    });
  }
});

test('saved Claude layouts keep their ids, bindings, actions and field names', () => {
  const blocks = aiVaultAccountBlocks(group('claude'));
  for (const id of ['claude-heading', 'claude-about', 'claude-kind-list', 'claude-kind-card', 'claude-account-list', 'claude-account-row', 'claude-kind-add',
    'claude-form', 'claude-name-input', 'claude-token-input', 'claude-save', 'claude-cancel', 'claude-busy', 'claude-problem'])
    assert.ok(find(blocks, id), id);
  assert.equal(find(blocks, 'claude-kind-list').props.itemsPath, 'claude.kinds');
  assert.equal(find(blocks, 'claude-name-input').props.name, 'accountName');
  assert.equal(find(blocks, 'claude-token-input').props.name, 'accountToken');
  assert.equal(find(blocks, 'claude-problem').text, '{claude.problem}');
  assert.equal(find(blocks, 'claude-problem').props.hidden, '{claude.ok}');
  // Every binding the legacy Claude document used resolves in the shared scope.
  const scope: any = aiVaultGroupScope(group('claude'), { entries: [{ id: 'a', name: 'Personal', provider: 'anthropic' }], configured: true,
    busy: false, loading: false, problem: '', selected: 'anthropic', iconUrl: '/connection-provider-fallback.svg' });
  const [kind] = scope.claude.kinds;
  for (const key of ['id', 'name', 'about', 'credentialLabel', 'help', 'guide', 'guideHref', 'entries', 'empty', 'needsSetup', 'cannotAdd', 'selected'])
    assert.ok(key in kind, key);
  assert.deepEqual(kind.entries, [{ id: 'a', name: 'Personal', busy: false }]);
  assert.equal(kind.selected, true);
  for (const key of ['busy', 'ok', 'problem', 'iconUrl']) assert.ok(key in scope.claude, key);
  const actions = new Set<string>();
  walk(blocks, block => { const operation = block.props?.['data-tt-action-inputs']?.operation; if (operation) actions.add(operation); });
  assert.deepEqual([...actions].sort(), ['add', 'cancel', 'remove', 'save']);
});

test('group scope waits for a known list before showing the empty state, and separates writes from reads', () => {
  const gemini = group('gemini');
  const base = { configured: null, problem: '', selected: null, iconUrl: '' } as const;
  const cold: any = aiVaultGroupScope(gemini, { ...base, entries: null, busy: false, loading: true });
  assert.equal(cold.gemini.busy, true, 'cold start shows the single inline indicator');
  assert.equal(cold.gemini.kinds[0].empty, false, 'no empty-state flash before the list is known');
  assert.equal(cold.gemini.kinds[0].cannotAdd, false);
  const empty: any = aiVaultGroupScope(gemini, { ...base, entries: [], busy: false, loading: false });
  assert.equal(empty.gemini.kinds[0].empty, true);
  const writing: any = aiVaultGroupScope(gemini, { ...base, entries: [{ id: 'g', name: 'Studio', provider: 'google' }], busy: true, loading: false });
  assert.equal(writing.gemini.kinds[0].cannotAdd, true);
  assert.equal(writing.gemini.kinds[0].entries[0].busy, true);
  const unconfigured: any = aiVaultGroupScope(gemini, { ...base, entries: [], configured: false, busy: false, loading: false });
  assert.equal(unconfigured.gemini.kinds[0].needsSetup, true);
  assert.equal(unconfigured.gemini.kinds[0].cannotAdd, true);
  const failed: any = aiVaultGroupScope(gemini, { ...base, entries: [], busy: false, loading: false, problem: 'Vault offline' });
  assert.equal(failed.gemini.ok, false);
  assert.equal(failed.gemini.problem, 'Vault offline');
});

test('drafts require a name and a credential that belongs to the selected kind', () => {
  assert.equal(aiVaultAccountDraftError('anthropic', 'Work', 'sk-ant-oat01-example'), null);
  assert.equal(aiVaultAccountDraftError('anthropic-api-key', 'Billing', 'sk-ant-api03-example'), null);
  assert.equal(aiVaultAccountDraftError('xai', 'Team', 'xai-synthetic-example'), null);
  assert.equal(aiVaultAccountDraftError('google', 'Studio', 'AIzaSyntheticExample'), null);
  // Prefixes only refuse recognizable foreign credentials; unknown formats are accepted.
  assert.equal(aiVaultAccountDraftError('xai', 'Team', 'future-format-synthetic'), null);
  assert.equal(aiVaultAccountDraftError('google', 'Auth key', 'future-auth-key-synthetic'), null);
  assert.match(aiVaultAccountDraftError('anthropic', '', 'sk-ant-oat01-example')!, /name/);
  assert.match(aiVaultAccountDraftError('xai', 'Work', '  ')!, /credential/);
  assert.match(aiVaultAccountDraftError('google', 'Work', 'two words')!, /one line/);
  assert.match(aiVaultAccountDraftError('anthropic', 'Work', 'sk-ant-api03-example')!, /Claude Code OAuth token/);
  assert.match(aiVaultAccountDraftError('anthropic-api-key', 'Work', 'sk-ant-oat01-example')!, /Claude Code/);
  assert.match(aiVaultAccountDraftError('anthropic-api-key', 'Work', 'xai-synthetic')!, /under Grok/);
  assert.match(aiVaultAccountDraftError('xai', 'Work', 'sk-ant-api03-example')!, /under Claude/);
  assert.match(aiVaultAccountDraftError('xai', 'Work', 'AIzaSynthetic')!, /under Gemini/);
  assert.match(aiVaultAccountDraftError('google', 'Work', 'xai-synthetic')!, /under Grok/);
  assert.match(aiVaultAccountDraftError('google', 'Work', 'ya29.synthetic-access-token')!, /Named auth connections/);
});

test('only public AI provider metadata from the vault list reaches the library, and summaries count only', () => {
  const entries = aiVaultAccountEntries({ entries: [
    { id: 'a', kind: 'provider', provider: 'anthropic', name: 'Personal', endpoint: 'https://api.anthropic.com', token: 'never-here' },
    { id: 'b', kind: 'provider', provider: 'anthropic-api-key', name: 'Console' },
    { id: 'x', kind: 'provider', provider: 'xai', name: 'Team A' },
    { id: 'y', kind: 'provider', provider: 'xai', name: 'Team B' },
    { id: 'g', kind: 'provider', provider: 'google', name: 'Studio' },
    { id: 'c', kind: 'provider', provider: 'openai', name: 'OpenAI' },
    { id: 'd', kind: 'secret', provider: 'xai', name: 'Secret' },
    { id: 7, kind: 'provider', provider: 'google', name: 'Bad id' }
  ] });
  assert.deepEqual(entries, [
    { id: 'a', name: 'Personal', provider: 'anthropic' }, { id: 'b', name: 'Console', provider: 'anthropic-api-key' },
    { id: 'x', name: 'Team A', provider: 'xai' }, { id: 'y', name: 'Team B', provider: 'xai' }, { id: 'g', name: 'Studio', provider: 'google' }]);
  assert.equal(JSON.stringify(entries).includes('never-here'), false);
  assert.deepEqual(aiVaultAccountEntries(null), []);
  assert.deepEqual(aiVaultAccountEntries({ entries: 'nope' }), []);
  assert.equal(aiVaultGroupSummary(group('claude'), entries), '2 accounts saved');
  assert.equal(aiVaultGroupSummary(group('grok'), entries), '2 accounts saved');
  assert.equal(aiVaultGroupSummary(group('gemini'), entries), '1 account saved');
  assert.equal(aiVaultGroupSummary(group('gemini'), []), 'No accounts saved');
  assert.equal(aiVaultGroupSummary(group('gemini'), null), undefined);
});
