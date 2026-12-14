import assert from 'node:assert/strict';
import test from 'node:test';
import { migratePasswordEntryBlocks, passwordEntryBlocks, passwordTransferBlocks } from './passwordEntryBlocks';
import { passwordAttachmentBlocks, passwordSourceBlocks } from './passwordPanelBlocks';
import { migrateAuthenticatorBlocks, passwordWorkspaceBlocks } from './PasswordWorkspaceControls';
import { settingsDocumentBlocks } from '../Settings/settingsDocument';
import { passwordEntryDisplay } from './passwordEntryDisplay';
import type { WebpageBlock } from '../Builder/webpageBlocks';
const flatten = (blocks: WebpageBlock[]): WebpageBlock[] => blocks.flatMap(block => [block, ...flatten(block.children || [])]);
test('password surfaces contain independently editable intrinsic blocks and survive canonical persistence', () => {
  for (const blocks of [passwordEntryBlocks, passwordTransferBlocks, passwordAttachmentBlocks, passwordSourceBlocks, ...Object.values(passwordWorkspaceBlocks)]) {
    const saved = settingsDocumentBlocks(blocks);
    assert.deepEqual(settingsDocumentBlocks(saved), saved);
    const nodes = flatten(saved);
    assert.ok(nodes.length > 1);
    assert.ok(nodes.every(block => !block.html && !block.source));
    assert.ok(nodes.every(block => ['element', 'condition', 'collection'].includes(block.type)));
    for (const block of nodes) if (block.props?.['data-tt-private-control'] !== undefined) {
      for (const key of ['value', 'defaultValue', 'default-value']) assert.equal(block.props?.[key], undefined);
    }
  }
});
test('display projection contains control identities and property types without decrypted values, names, or source archives', () => {
  const entry = { title: 'private title', passwordType: 'identity' as const, onePassword: '{"source":"private archive"}', fields: [{ id: 'address', label: 'Address', type: 'address' as const, structured: true, value: '{"city":"private city","privateMemberName":"private value"}', sourcePath: ['private', 'source'] }] };
  const display = JSON.stringify(passwordEntryDisplay(entry));
  for (const secret of ['private title', 'private archive', 'private city', 'privateMemberName', 'private value', 'sourcePath']) assert.ok(!display.includes(secret));
  assert.ok(display.includes('property-address-0'));
});

const find = (blocks: WebpageBlock[], id: string): WebpageBlock | undefined => {
  for (const block of blocks) { if (block.id === id) return block; const child = block.children && find(block.children, id); if (child) return child; }
};
const named = (blocks: WebpageBlock[], name: string): WebpageBlock | undefined => {
  for (const block of blocks) { if (block.id.endsWith(name)) return block; const child = block.children && named(block.children, name); if (child) return child; }
};
test('field groups carry the glow hooks and the date a verification code was added', () => {
  const field = find(passwordEntryBlocks, 'password-field')!;
  assert.equal(field.props?.['data-tt-reveal'], '{item.highlighted}');
  assert.equal(field.props?.['data-tt-selected'], '{item.highlighted}');
  assert.equal(field.css?.['margin-inline'], '-8px');
  assert.deepEqual(field.children!.map(child => child.id).slice(0, 3), ['password-field-section-visible', 'password-field-heading', 'password-field-added-visible']);
  const seed = 'seed-marker-never-displayed';
  const entry = { title: 'Example', passwordType: 'login' as const, fields: [
    { id: 'old', label: 'Verification code', type: 'totp' as const, value: seed },
    { id: 'new', label: 'Verification code', type: 'totp' as const, value: seed, addedAt: '2026-12-14T04:16:30.000Z' }] };
  const [old, added] = passwordEntryDisplay(entry, {}, {}, {}, 'new').fields;
  assert.deepEqual([old.highlighted, old.addedLabel], [false, '']);
  assert.equal(added.highlighted, true);
  assert.match(added.addedLabel, /^Added .*2026/);
  assert.equal(JSON.stringify(added).includes(seed), false);
});
test('saved password layouts gain the field glow, date line and QR message once', () => {
  const strip = (blocks: WebpageBlock[]): WebpageBlock[] => blocks.filter(block => block.id !== 'password-field-added-visible' && !block.id.endsWith('qr-feedback')).map(block => {
    const props = { ...block.props }; for (const key of ['data-tt-selected', 'data-tt-reveal', 'data-tt-reveal-block', 'data-tt-reveal-behavior']) delete props[key];
    return { ...block, props, ...(block.id === 'password-field' ? { css: { display: 'grid', gap: '12px', color: 'teal' } } : {}), ...(block.children ? { children: strip(block.children) } : {}) };
  });
  const saved = strip(passwordEntryBlocks), migrated = migratePasswordEntryBlocks(saved), field = find(migrated, 'password-field')!;
  assert.equal(field.props?.['data-tt-selected'], '{item.highlighted}');
  assert.equal(field.props?.['data-tt-reveal-block'], 'center');
  assert.equal(field.css?.color, 'teal', 'authored css is kept');
  assert.equal(field.css?.['margin-inline'], '-8px');
  assert.equal(field.children!.filter(child => child.id === 'password-field-added-visible').length, 1);
  assert.equal(migratePasswordEntryBlocks(migrated), migrated);
  assert.equal(migratePasswordEntryBlocks(passwordEntryBlocks), passwordEntryBlocks);
  const authenticator = strip(passwordWorkspaceBlocks.authenticator), withMessage = migrateAuthenticatorBlocks(authenticator);
  const [actions, message] = named(withMessage, 'authenticator')!.children!.slice(-2);
  assert.equal(actions, named(withMessage, 'authenticator-actions'));
  assert.equal(message, named(withMessage, 'qr-feedback'));
  assert.equal(migrateAuthenticatorBlocks(withMessage), withMessage);
  assert.equal(migrateAuthenticatorBlocks(passwordWorkspaceBlocks.authenticator), passwordWorkspaceBlocks.authenticator);
  assert.equal(named(passwordWorkspaceBlocks.authenticator, 'qr-dismiss')?.props?.['aria-label'], 'Dismiss QR code message');
});
