import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingsDocumentBlocks } from '../Settings/settingsDocument';
import { claudeAccountBlocks } from './claudeAccountBlocks';
import { CLAUDE_ACCOUNT_KINDS, claudeAccountDraftError, claudeAccountEntries } from '../../connections/claudeAccounts';

const find = (blocks: any[], id: string): any => {
  for (const block of blocks) {
    if (block.id === id) return block;
    const nested = find(block.children || [], id);
    if (nested) return nested;
  }
  return null;
};

test('Claude account cards are valid editable settings blocks with an unbound secret field', () => {
  assert.ok(settingsDocumentBlocks(claudeAccountBlocks));
  const token = find(claudeAccountBlocks, 'claude-token-input');
  assert.equal(token.props.type, 'password');
  assert.equal(token.props['data-tt-private-control'], '');
  for (const key of ['value', 'defaultValue', 'default-value']) assert.equal(key in token.props, false);
  // A saved layout can never carry a credential value.
  assert.throws(() => settingsDocumentBlocks([{ ...token, props: { ...token.props, value: 'sk-ant-oat-secret' } }]));
  // Each repeated field stays its own block.
  for (const id of ['claude-kind-name', 'claude-account-name', 'claude-account-remove', 'claude-kind-add', 'claude-save'])
    assert.ok(find(claudeAccountBlocks, id), id);
});

test('Claude drafts require a name and the credential type that matches the selected account kind', () => {
  assert.deepEqual(CLAUDE_ACCOUNT_KINDS.map(kind => kind.id), ['anthropic', 'anthropic-api-key']);
  assert.equal(claudeAccountDraftError('anthropic', 'Work', 'sk-ant-oat01-example'), null);
  assert.equal(claudeAccountDraftError('anthropic-api-key', 'Billing', 'sk-ant-api03-example'), null);
  assert.match(claudeAccountDraftError('anthropic', '', 'sk-ant-oat01-example')!, /name/);
  assert.match(claudeAccountDraftError('anthropic', 'Work', '  ')!, /credential/);
  assert.match(claudeAccountDraftError('anthropic', 'Work', 'sk-ant-api03-example')!, /Claude Code OAuth token/);
  assert.match(claudeAccountDraftError('anthropic-api-key', 'Work', 'sk-ant-oat01-example')!, /Claude Code/);
});

test('only public Claude provider metadata from the vault list reaches the library', () => {
  const entries = claudeAccountEntries({ entries: [
    { id: 'a', kind: 'provider', provider: 'anthropic', name: 'Personal', endpoint: 'https://api.anthropic.com', token: 'never-here' },
    { id: 'b', kind: 'provider', provider: 'anthropic-api-key', name: 'Console' },
    { id: 'c', kind: 'provider', provider: 'openai', name: 'OpenAI' },
    { id: 'd', kind: 'secret', provider: 'anthropic', name: 'Secret' },
    { id: 7, kind: 'provider', provider: 'anthropic', name: 'Bad id' }
  ] });
  assert.deepEqual(entries, [{ id: 'a', name: 'Personal', provider: 'anthropic' }, { id: 'b', name: 'Console', provider: 'anthropic-api-key' }]);
  assert.deepEqual(claudeAccountEntries(null), []);
  assert.deepEqual(claudeAccountEntries({ entries: 'nope' }), []);
});
