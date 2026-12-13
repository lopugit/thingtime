import assert from 'node:assert/strict';
import test from 'node:test';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import { parseTransientBinding } from '../Builder/transientBlockActions';
import { settingsDocumentBlocks } from '../Settings/settingsDocument';
import type { PasswordGrant, PasswordVault } from '~/passwords/vaults';
import { passwordEntryBlocks } from './passwordEntryBlocks';
import { PASSWORD_PREVIEW_BLOCKS, migratePasswordPreviewVaults, passwordPreviewBadges } from './PasswordPreviewList';
import {
  emptyPasswordAccessState, passwordAccessDisplay, passwordEntryReadOnly, passwordEntryVaultDisplay, passwordVaultBlocks, passwordVaultFormDisplay,
  passwordVaultHeaderDisplay, passwordVaultNavDisplay, passwordVaultSettingsDisplay
} from './passwordVaultBlocks';

const flatten = (blocks: WebpageBlock[]): WebpageBlock[] => blocks.flatMap(block => [block, ...flatten(block.children || [])]);
const operations = (blocks: WebpageBlock[]) => new Set(flatten(blocks).filter(block => block.props?.['data-tt-action'] === '$transient')
  .map(block => parseTransientBinding(JSON.stringify(block.props?.['data-tt-action-inputs']))?.operation));
const ME = 'user-me', OTHER = 'user-other';
const vault = (role: PasswordVault['role'], extra: Partial<PasswordVault> = {}): PasswordVault => ({
  id: '11111111-1111-4111-8111-111111111111', ownerId: role === 'owner' ? ME : OTHER, owner: { id: role === 'owner' ? ME : OTHER, name: 'Vault Owner', username: 'owner' }, role,
  name: 'Family', description: 'Shared household logins', icon: '🏠', color: 'teal', grantCount: 2, itemCount: 3, revision: 4, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', ...extra
});
const grant = (id: string, type: 'user' | 'group', principalId: string, role: PasswordGrant['role'], name: string): PasswordGrant =>
  ({ id, subject: { type: 'vault', id: vault('owner').id }, principal: { type, id: principalId, name, ...(type === 'group' ? { memberCount: 4 } : { username: name.toLowerCase() }) }, role, createdAt: '2026-12-01T00:00:00Z' });
const grants = [grant('g-me', 'user', ME, 'editor', 'Me'), grant('g-sam', 'user', 'user-sam', 'viewer', 'Sam'), grant('g-team', 'group', 'group-team', 'viewer', 'Team')];
const ACCESS = ['access.retry', 'access.role', 'access.revoke', 'access.new-role', 'access.search', 'access.add-user', 'access.group', 'access.add-group', 'access.leave', 'access.leave-confirm', 'access.leave-cancel'];

test('vault documents are unique, independently editable intrinsic blocks that survive canonical persistence', () => {
  for (const blocks of Object.values(passwordVaultBlocks)) {
    const saved = settingsDocumentBlocks(blocks);
    assert.deepEqual(settingsDocumentBlocks(saved), saved);
    const nodes = flatten(saved), ids = nodes.map(block => block.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(nodes.every(block => ['element', 'condition', 'collection'].includes(block.type) && !block.html && !block.source));
    for (const block of nodes) if (block.props?.['data-tt-action'] === '$transient') assert.ok(parseTransientBinding(JSON.stringify(block.props['data-tt-action-inputs'])), block.id);
    // Every heading, label, button and repeated row is its own block: no surface is one opaque node.
    assert.ok(nodes.filter(block => block.type === 'element').length >= 8);
  }
});

test('every authored control is wired to an operation its adapter implements', () => {
  assert.deepEqual([...operations(passwordVaultBlocks.nav)].sort(), ['invite.accept', 'invite.decline', 'vault.new', 'vault.reload', 'vault.select']);
  assert.deepEqual([...operations(passwordVaultBlocks.header)], ['vault.settings']);
  assert.deepEqual([...operations(passwordVaultBlocks.form)].sort(), ['vault.cancel', 'vault.field', 'vault.save']);
  assert.deepEqual([...operations(passwordVaultBlocks.settings)].sort(), [...ACCESS, 'section.toggle', 'vault.delete', 'vault.delete-text', 'vault.field', 'vault.save'].sort());
  assert.deepEqual([...operations(passwordVaultBlocks.entry)].sort(), [...ACCESS, 'section.toggle', 'entry.move', 'entry.move-target', 'entry.vault'].sort());
});

test('settings and sharing sections are collapsible and start from adapter-owned closed state', () => {
  for (const [kind, keys] of [['settings', ['details', 'people', 'leave', 'delete']], ['entry', ['move', 'sharing']]] as const) {
    const sections = flatten(passwordVaultBlocks[kind]).filter(block => block.tag === 'details');
    assert.deepEqual(sections.map(block => block.props?.open), keys.map(key => `{sections.${key}}`));
    for (const block of sections) {
      const summary = block.children?.[0];
      assert.equal(summary?.tag, 'summary');
      assert.equal(parseTransientBinding(JSON.stringify(summary?.props?.['data-tt-action-inputs']))?.operation, 'section.toggle');
    }
  }
});

test('navigation lists every place to browse and marks only the selection', () => {
  const nav = passwordVaultNavDisplay({ vaults: [vault('editor')], sharedCount: 2, scope: vault('editor').id, loading: false, error: '', rail: true, busy: false });
  assert.deepEqual(nav.rows.map(row => row.id), ['all', 'personal', vault('editor').id, 'shared']);
  assert.deepEqual(nav.rows.map(row => row.current), ['false', 'false', 'true', 'false']);
  assert.deepEqual(nav.rows.map(row => row.count), ['', '', '3', '2']);
  assert.equal(nav.rows[2].meta, 'Shared · Can edit');
  assert.equal(nav.rows[2].optionLabel, '🏠 Family (3)');
  assert.equal(nav.compact, false);
  assert.equal(passwordVaultNavDisplay({ vaults: [], sharedCount: 0, scope: 'all', loading: false, error: '', rail: false, busy: false }).compact, true);
  const header = passwordVaultHeaderDisplay({ vaults: [vault('manager')], scope: vault('manager').id, busy: false });
  assert.deepEqual([header.isVault, header.manageLabel, header.roleLabel], [true, 'Share & settings', 'Manager']);
  assert.equal(passwordVaultHeaderDisplay({ vaults: [vault('viewer')], scope: vault('viewer').id, busy: false }).manageLabel, 'Vault details');
  assert.equal(passwordVaultHeaderDisplay({ vaults: [], scope: 'shared', busy: false }).isVault, false);
});

test('vault form and settings gate saving, editing and deletion by validity and role', () => {
  const form = passwordVaultFormDisplay({ name: '  ', description: '', icon: '🏠', color: 'teal' }, { busy: false, error: '', saveLabel: 'Create vault' });
  assert.equal(form.cannotSave, true);
  assert.equal(form.colors.filter(color => color.selected).length, 1);
  assert.equal(passwordVaultFormDisplay({ name: 'Work', description: '', icon: '💼', color: 'blue' }, { busy: false, error: '', saveLabel: 'Save details', unchanged: true }).cannotSave, true);
  const owner = passwordVaultSettingsDisplay(vault('owner'), { deleteText: 'family', busy: false, deleting: false, error: '' });
  assert.deepEqual([owner.owner, owner.canEdit, owner.canLeaveSection, owner.cannotDelete], [true, true, false, true]);
  assert.match(owner.deleteWarning, /all 3 items/);
  assert.equal(owner.deleteLabel, 'Delete vault and 3 items');
  assert.equal(passwordVaultSettingsDisplay(vault('owner'), { deleteText: ' Family ', busy: false, deleting: false, error: '' }).cannotDelete, false);
  const manager = passwordVaultSettingsDisplay(vault('manager'), { deleteText: 'Family', busy: false, deleting: false, error: '' });
  assert.deepEqual([manager.owner, manager.canEdit, manager.canLeaveSection, manager.cannotDelete], [false, true, true, true]);
  assert.equal(passwordVaultSettingsDisplay(vault('editor'), { deleteText: '', busy: false, deleting: false, error: '' }).canEdit, false);
});

test('access controls mirror the API: only managers change roles, anyone may leave their own grant', () => {
  const input = { viewerId: ME, subject: 'vault' as const, subjectName: 'Family' };
  const owner = { id: OTHER, name: 'Vault Owner' };
  const closed = passwordAccessDisplay(emptyPasswordAccessState(), input);
  assert.deepEqual([closed.loaded, closed.canManage, closed.canLeave, closed.empty], [false, false, false, false]);
  const member = passwordAccessDisplay({ ...emptyPasswordAccessState(), grants, owner, canManage: false }, input);
  assert.equal(member.canManage, false);
  assert.ok(member.grants.every(row => !row.editable && !row.removable));
  assert.deepEqual([member.canLeave, member.leaveViaGroup, member.hasGroups, member.noResults], [true, false, false, false]);
  const manager = passwordAccessDisplay({ ...emptyPasswordAccessState(), grants, owner, canManage: true, query: 'sa', groupId: 'group-new',
    results: [{ id: ME, name: 'Me' }, { id: OTHER, name: 'Vault Owner' }, { id: 'user-sam', name: 'Sam' }, { id: 'user-new', name: 'New Person', username: 'newbie' }],
    groups: [{ id: 'group-team', name: 'Team' }, { id: 'group-new', name: 'Friends', memberCount: 2 }] }, input);
  assert.deepEqual(manager.grants.map(row => [row.id, row.editable, row.removable]), [['g-me', false, false], ['g-sam', true, true], ['g-team', true, true]]);
  // People who already have access, the owner and the caller are never offered again.
  assert.deepEqual(manager.results.map(row => [row.id, row.detail]), [['user-new', '@newbie']]);
  assert.deepEqual(manager.groups, [{ id: 'group-new', label: 'Friends (2 members)' }]);
  assert.deepEqual([manager.canManage, manager.cannotAddGroup, manager.canLeave], [true, false, true]);
  const viaGroup = passwordAccessDisplay({ ...emptyPasswordAccessState(), grants: grants.slice(1), owner, canManage: false }, input);
  assert.deepEqual([viaGroup.canLeave, viaGroup.leaveViaGroup], [false, true]);
  const own = passwordAccessDisplay({ ...emptyPasswordAccessState(), grants: [], owner: { id: ME, name: 'Me' }, canManage: true }, { ...input, subject: 'entry' });
  assert.deepEqual([own.canLeave, own.leaveViaGroup, own.empty, own.owner.detail], [false, false, true, 'You']);
});

test('the open entry is read-only for viewers and offers moving and sharing only where the API allows them', () => {
  const shared = vault('viewer'), work = vault('editor', { id: '22222222-2222-4222-8222-222222222222', name: 'Work', icon: '💼' });
  const base = { vaults: [shared, work], viewerId: ME, target: '', busy: false, moving: false, error: '' };
  assert.equal(passwordEntryReadOnly({ vaultId: shared.id }, [shared]), true);
  assert.equal(passwordEntryReadOnly({ vaultId: null }, []), false);
  const viewer = passwordEntryVaultDisplay({ ...base, placement: { vaultId: shared.id, role: 'viewer', ownerId: OTHER }, saved: true });
  assert.deepEqual([viewer.readOnly, viewer.canMove, viewer.canShare, viewer.name], [true, false, false, 'Family']);
  const editor = passwordEntryVaultDisplay({ ...base, placement: { vaultId: work.id, role: 'editor', ownerId: OTHER }, saved: true, target: 'personal' });
  // Editors move items between vaults they can edit; only the storage owner may take one back to Personal.
  assert.deepEqual([editor.readOnly, editor.canShare, editor.destinations.length, editor.canMove, editor.target, editor.cannotMove], [false, false, 0, false, '', true]);
  const personal = passwordEntryVaultDisplay({ ...base, placement: { vaultId: null, role: 'owner', ownerId: ME }, saved: true, target: work.id });
  assert.deepEqual([personal.canShare, personal.canMove, personal.cannotMove, personal.destinations.map(item => item.id)], [true, true, false, [work.id]]);
  const mine = passwordEntryVaultDisplay({ ...base, vaults: [vault('owner'), work], placement: { vaultId: vault('owner').id, role: 'owner', ownerId: ME }, saved: true });
  assert.deepEqual([mine.canShare, mine.destinations.map(item => item.id)], [true, ['personal', work.id]]);
  const fresh = passwordEntryVaultDisplay({ ...base, placement: { vaultId: work.id, role: 'editor', ownerId: OTHER }, saved: false });
  assert.deepEqual([fresh.canChoose, fresh.canMove, fresh.saved, fresh.target, fresh.destinations.map(item => item.id)], [true, false, false, work.id, ['personal', work.id]]);
  const received = passwordEntryVaultDisplay({ ...base, placement: { vaultId: null, role: 'viewer', ownerId: OTHER, shared: true }, saved: true });
  assert.deepEqual([received.readOnly, received.canMove, received.canShare, received.name, received.sharedLabel], [true, false, false, 'Shared with me', 'Shared with you']);
});

test('entry controls bind view-only state without changing what private controls may hold', () => {
  const nodes = flatten(settingsDocumentBlocks(passwordEntryBlocks));
  const title = nodes.find(block => block.id === 'password-title')!, type = nodes.find(block => block.id === 'password-type')!, favorite = nodes.find(block => block.id === 'password-favorite')!;
  assert.deepEqual([title.props?.readOnly, title.props?.disabled], ['{passwords.readOnly}', '{passwords.busy}']);
  assert.equal(type.props?.disabled, '{passwords.typeLocked}');
  assert.equal(favorite.props?.disabled, '{passwords.locked}');
  // Copy and reveal stay available to someone who can only view the item.
  assert.equal(nodes.find(block => block.id === 'password-field-copy')!.props?.disabled, '{passwords.busy}');
  assert.equal(nodes.find(block => block.id === 'password-field-reveal')!.props?.disabled, false);
  assert.equal(nodes.find(block => block.id === 'password-field-remove')!.props?.disabled, '{passwords.locked}');
});

test('saved cards show a vault badge and shared marker from metadata alone, added to saved layouts once', () => {
  const saved = settingsDocumentBlocks(PASSWORD_PREVIEW_BLOCKS);
  assert.ok(flatten(saved).some(block => block.id === 'pp-vault') && flatten(saved).some(block => block.id === 'pp-shared'));
  assert.equal(migratePasswordPreviewVaults(saved), saved);
  const strip = (blocks: WebpageBlock[]): WebpageBlock[] => blocks.filter(block => block.id !== 'pp-badges').map(block => block.children ? { ...block, children: strip(block.children) } : block);
  const migrated = migratePasswordPreviewVaults(strip(saved));
  assert.deepEqual(settingsDocumentBlocks(migrated), saved);
  const authored = [{ id: 'custom-card', type: 'element', tag: 'p', text: '{item.title}' }] as WebpageBlock[];
  assert.equal(migratePasswordPreviewVaults(authored), authored);
  const family = vault('editor');
  assert.deepEqual(passwordPreviewBadges({ vaultId: family.id, ownerId: OTHER }, ME, [family]).vaultLabel, '🏠 Family');
  assert.equal(passwordPreviewBadges({ vaultId: family.id, ownerId: OTHER }, ME).vaultLabel, '');
  assert.equal(passwordPreviewBadges({ vaultId: null, ownerId: ME, shared: true }, ME, [family]).sharedLabel, 'Shared');
  assert.equal(passwordPreviewBadges({ vaultId: null, ownerId: OTHER, shared: true }, ME, [family]).sharedLabel, 'Shared with you');
  assert.equal(passwordPreviewBadges({ vaultId: null }, ME, [family]).sharedLabel, '');
});
