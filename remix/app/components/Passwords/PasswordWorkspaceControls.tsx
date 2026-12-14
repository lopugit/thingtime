import React from 'react';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { TransientBlockHost, type TransientBlockActions } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { PASSWORD_BRAND_ICON, PASSWORD_PREVIEW_ICON_CSS } from './passwordBrandingBlocks';
import { QUIET } from '~/theme/quiet';
const row = { display: 'flex', gap: '8px', 'flex-wrap': 'wrap', 'align-items': 'center', 'min-width': '0' };
const control = QUIET.buttonQuiet;
const field = QUIET.field;
const el = (id: string, tag: string, text = '', props: Record<string, unknown> = {}, children?: WebpageBlock[], css?: Record<string, string>): WebpageBlock => ({ id: `pw-${id}`, type: 'element', tag, text, props, ...(children ? { children } : {}), ...(css ? { css } : {}) });
const text = (id: string, value: string, tag = 'p') => el(id, tag, value, {}, undefined, { margin: '0', 'overflow-wrap': 'anywhere' });
const action = (operation: string) => ({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation } });
const button = (id: string, value: string, operation: string, disabled: string | boolean = '{workspace.busy}') => el(id, 'button', '', { type: 'button', disabled, ...action(operation) }, [text(`${id}-label`, value, 'span')], { ...control, cursor: 'pointer' });
const weighted = (block: WebpageBlock, css: Record<string, string>): WebpageBlock => ({ ...block, css: { ...css, cursor: 'pointer' } });
const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', margin: '-1px', padding: '0', overflow: 'hidden', 'white-space': 'nowrap', 'clip-path': 'inset(50%)', border: '0' };
const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock => ({ id: `pw-${id}`, type: 'condition', condition: { arg }, children });
export const passwordWorkspaceBlocks: Record<'toolbar' | 'filters' | 'status' | 'entry-heading' | 'entry-mode' | 'entry-actions' | 'authenticator' | 'setup', WebpageBlock[]> = {
  toolbar: [el('toolbar', 'header', '', {}, [el('identity', 'div', '', {}, [el('brand', 'img', '', { src: PASSWORD_BRAND_ICON, alt: '', 'aria-hidden': true, width: 40, height: 40 }, undefined, { ...PASSWORD_PREVIEW_ICON_CSS, width: '40px', height: '40px' }), el('heading-copy', 'div', '', {}, [el('heading', 'h1', 'Password manager', {}, undefined, { 'font-size': '30px', margin: '0', 'line-height': '1.25' }), text('session', 'Unlocked with your Thingtime session')])], row), el('actions', 'div', '', {}, [weighted(button('add', 'Add password', 'password.add', '{workspace.cannotAdd}'), QUIET.buttonPrimary), button('import', 'Import', 'password.import'), button('export', 'Export', 'password.export'), weighted(button('hide', 'Hide values', 'password.close', false), QUIET.buttonPlain)], row)], { ...row, 'justify-content': 'space-between' })],
  filters: [el('filters', 'div', '', {}, [el('search-label', 'label', '', {}, [el('search-caption', 'span', 'Search passwords', {}, undefined, visuallyHidden), el('search', 'input', '', { name: 'search', type: 'search', value: '{workspace.search}', placeholder: 'Search all password titles', 'aria-label': 'Search passwords', ...action('password.search') }, undefined, field)], { flex: '1 1 200px', 'min-width': '0' }), el('sort-label', 'label', '', {}, [el('sort-caption', 'span', 'Sort passwords', {}, undefined, visuallyHidden), el('sort', 'select', '', { value: '{workspace.sort}', 'aria-label': 'Sort passwords', ...action('password.sort') }, [el('sort-title', 'option', 'Title', { value: 'title' }), el('sort-updated', 'option', 'Recently edited', { value: 'updated' })], { ...field, width: 'auto' })])], { ...row, margin: '0 0 12px' })],
  status: [when('loading', 'workspace.loading', [el('loading-indicator', 'progress', '', { 'aria-label': '{workspace.loadingLabel}' }, undefined, { width: '60px', height: '4px' })]), when('empty', 'workspace.empty', [text('empty-caption', '{workspace.emptyLabel}')]), when('more', 'workspace.hasMore', [button('more-button', 'Load more', 'password.more', '{workspace.cannotLoadMore}')]), when('retry', 'workspace.canRetry', [button('retry-button', 'Retry search', 'password.retry')])],
  'entry-heading': [el('entry-heading-row', 'div', '', {}, [el('entry-heading', 'h2', '{workspace.entryTitle}', { tabIndex: -1 }, undefined, { margin: '0', 'font-size': '22px', 'scroll-margin-top': 'calc(var(--tt-nav-clearance, 54px) + 12px)' }), weighted(button('close', 'Close', 'password.close', false), QUIET.buttonPlain)], { ...row, 'justify-content': 'space-between', margin: '0 0 16px' })],
  // Opened entries are read first. A separate document, so a saved heading layout still gains Edit and Cancel.
  'entry-mode': [el('entry-mode', 'div', '', {}, [
    when('mode-view', 'workspace.canEdit', [button('edit', 'Edit', 'entry.edit')]),
    when('mode-editing', 'workspace.editing', [el('editing', 'strong', 'Editing', {}, undefined, { 'font-size': '15px' }), weighted(button('cancel', 'Cancel', 'entry.cancel'), QUIET.buttonPlain)])
  ], { ...row, 'justify-content': 'space-between', margin: '0 0 12px' })],
  'entry-actions': [el('entry-actions', 'div', '', {}, [weighted(button('save', 'Save entry', 'entry.save'), QUIET.buttonPrimary), when('delete', 'workspace.saved', [weighted(button('delete-button', 'Delete entry', 'entry.delete'), QUIET.buttonPlainDanger)])], { ...row, 'justify-content': 'space-between', margin: '24px 0 0' }), when('delete-confirm', 'workspace.deleteConfirm', [text('delete-question', 'Delete this entry and its saved secrets?'), el('delete-actions', 'div', '', {}, [weighted(button('confirm-delete', 'Confirm delete', 'entry.confirm-delete'), QUIET.buttonDanger), button('keep', 'Keep entry', 'entry.keep')], row)])],
  setup: [el('setup', 'section', '', { 'aria-label': 'Authenticator setup' }, [
    when('setup-pending', 'workspace.setupPending', [text('setup-heading', 'Authenticator setup received', 'h2'), text('setup-help', 'Choose an entry below or create a new one. Your existing draft stays unchanged until you choose Add to current draft. Review the account before saving.'), el('setup-actions', 'div', '', {}, [button('setup-create', 'Create new entry', 'setup.create', '{workspace.setupCannotCreate}'), button('setup-attach', 'Add to current draft', 'setup.attach', '{workspace.setupCannotAttach}'), button('setup-cancel', 'Cancel setup', 'setup.cancel', false)], row)]),
    when('setup-message-visible', 'workspace.setupMessage', [el('setup-message', 'p', '{workspace.setupMessage}', { role: 'status' }, undefined, { margin: '0', 'overflow-wrap': 'anywhere' }), button('setup-retry', 'Retry setup', 'setup.retry')]),
  ], { display: 'grid', gap: '12px', margin: '20px 0', 'min-width': '0' })],
  authenticator: [el('authenticator', 'section', '', {}, [text('authenticator-heading', 'Authenticator setup', 'h3'), text('authenticator-help', 'Import a TOTP setup QR code. Screen scanning asks you to choose the screen or tab to capture; images are processed on this device.'), el('authenticator-actions', 'div', '', {}, [button('scan', 'Scan QR code on screen', 'qr.screen'), el('qr-file-label', 'label', '', {}, [text('qr-file-caption', 'Upload QR code', 'span'), el('qr-file', 'input', '', { name: 'qr-file', type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'Upload QR code', disabled: '{workspace.busy}', ...action('qr.file') }, undefined, { ...field, padding: '10px 12px' })], { 'min-width': '0', flex: '1 1 200px' })], row),
    when('qr-feedback', 'workspace.qrMessage', [el('qr-feedback-row', 'div', '', {}, [
      when('qr-success', 'workspace.qrOk', [el('qr-success-text', 'p', '{workspace.qrMessage}', { role: 'status' }, undefined, { margin: '0', flex: '1 1 200px', 'min-width': '0', 'overflow-wrap': 'anywhere', 'font-weight': '600', color: 'var(--tt-positive, #2f8f4f)' })]),
      when('qr-error', 'workspace.qrFailed', [el('qr-error-text', 'p', '{workspace.qrMessage}', { role: 'alert' }, undefined, { margin: '0', flex: '1 1 200px', 'min-width': '0', 'overflow-wrap': 'anywhere', 'font-weight': '600', color: 'var(--tt-danger, #d6455a)' })]),
      weighted({ ...button('qr-dismiss', 'Dismiss', 'qr.dismiss', false), props: { type: 'button', 'aria-label': 'Dismiss QR code message', ...action('qr.dismiss') } }, QUIET.buttonPlain)
    ], row)])], { display: 'grid', gap: '8px', margin: '20px 0 0', 'min-width': '0' })],
};
/** Saved authenticator layouts predate the QR result message: add it once,
 * after the scan and upload controls, keeping every authored change. */
export function migrateAuthenticatorBlocks(blocks: WebpageBlock[]): WebpageBlock[] {
  const has = (items: WebpageBlock[]): boolean => items.some(block => block.id === 'pw-qr-feedback' || (!!block.children && has(block.children)));
  if (has(blocks)) return blocks;
  const feedback = passwordWorkspaceBlocks.authenticator[0].children!.find(block => block.id === 'pw-qr-feedback')!;
  let placed = false;
  const visit = (items: WebpageBlock[]): WebpageBlock[] => {
    const at = items.findIndex(block => block.id === 'pw-authenticator-actions');
    if (at >= 0) { placed = true; return [...items.slice(0, at + 1), feedback, ...items.slice(at + 1)]; }
    return items.map(block => !placed && block.children ? { ...block, children: visit(block.children) } : block);
  };
  const result = visit(blocks);
  return placed ? result : blocks;
}
export function PasswordWorkspaceControls({ kind, scopeKey, scope, actions, headingRef }: { kind: keyof typeof passwordWorkspaceBlocks; scopeKey: string; scope: Record<string, unknown>; actions: TransientBlockActions; headingRef?: React.RefObject<HTMLDivElement | null> }) {
  return <div ref={headingRef}><SettingsDocumentHost documentKey={`password-workspace-${kind}`} title={`Password ${kind} layout`} defaultDocument={passwordWorkspaceBlocks[kind]} migrateBlocks={kind === 'authenticator' ? migrateAuthenticatorBlocks : undefined} scopeKey={scopeKey} layoutEditingDisabled={scope.busy === true}>
    {({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={scopeKey} scope={{ workspace: scope }} actions={actions} enabled={!editing}><WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare /></TransientBlockHost>}
  </SettingsDocumentHost></div>;
}
