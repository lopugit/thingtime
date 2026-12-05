import type { WebpageBlock } from '../Builder/webpageBlocks';
import type { AIVaultAccountGroup } from '~/connections/aiVaultAccounts';
import { CONNECTION_ICON_FALLBACK } from '~/connections/providerIcons';
import { cardStyle } from './shared';

const element = (id: string, tag: string, text = '', props: Record<string, unknown> = {}, css: Record<string, string> = {}, children?: WebpageBlock[]): WebpageBlock =>
  ({ id, type: 'element', tag, text, props, css, ...(children ? { children } : {}) });
const control = { 'min-height': '44px', 'max-width': '100%', 'white-space': 'normal', 'overflow-wrap': 'anywhere', padding: '6px 12px', 'border-radius': '8px', border: '1px solid var(--tt-border, #ddd)' };
const button = (id: string, text: string, operation: string, input: Record<string, unknown> = {}, disabled?: string) =>
  element(id, 'button', text, { type: 'button', ...(disabled ? { disabled } : {}), 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, ...input } }, control);
const collection = (id: string, itemsPath: string, children: WebpageBlock[]): WebpageBlock =>
  ({ id, type: 'collection', props: { itemsPath, transparent: true, size: 'all', hideSearch: true, hideSize: true, hideCount: true }, children });
const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'condition', condition: { arg, equals: true }, children });
const stack = { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)', gap: '8px', 'min-width': '0' };
const row = { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px 12px', 'min-width': '0' };
const muted = { 'font-size': '14px', color: 'var(--tt-muted, #6b7280)', 'overflow-wrap': 'anywhere' };
const field = { 'min-height': '44px', width: '100%', 'min-width': '0', 'box-sizing': 'border-box', padding: '6px 8px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '8px' };

/** Individually editable AI account cards for one vault-backed provider group.
 * Block ids use the group id as their prefix and bind the group's own scope
 * (`claude.kinds`, `grok.kinds`, …), so each group keeps a separate editable
 * document. The secret field deliberately has no value binding: only the
 * transient adapter reads it when Save is pressed. */
export function aiVaultAccountBlocks(group: Pick<AIVaultAccountGroup, 'id' | 'name' | 'about'>): WebpageBlock[] {
  const p = group.id;
  return [
    element(`${p}-title`, 'div', '', {}, { display: 'flex', 'align-items': 'center', gap: '8px', 'min-width': '0' }, [
      element(`${p}-logo`, 'img', '', { src: `{${p}.iconUrl}`, alt: '', 'aria-hidden': true, 'data-tt-image-fallback': CONNECTION_ICON_FALLBACK, width: 24, height: 24 },
        { width: '24px', height: '24px', flex: '0 0 24px', 'object-fit': 'contain' }),
      element(`${p}-heading`, 'h3', group.name, {}, { 'font-weight': '650', 'font-size': '18px', 'overflow-wrap': 'anywhere' })
    ]),
    element(`${p}-about`, 'p', group.about, {}, muted),
    collection(`${p}-kind-list`, `${p}.kinds`, [element(`${p}-kind-card`, 'article', '', { 'aria-label': '{item.name}' }, {
      ...stack, padding: '16px', 'margin-bottom': '12px', background: cardStyle.background, border: cardStyle.border, 'border-radius': cardStyle.borderRadius
    }, [
      element(`${p}-kind-name`, 'h4', '{item.name}', {}, { 'font-weight': '600', 'overflow-wrap': 'anywhere' }),
      element(`${p}-kind-about`, 'p', '{item.about}', {}, muted),
      collection(`${p}-account-list`, 'item.entries', [element(`${p}-account-row`, 'div', '', {}, { ...row, 'border-top': '1px solid var(--tt-border, #e2e8f0)', 'padding-top': '8px' }, [
        element(`${p}-account-name`, 'strong', '{item.name}', {}, { flex: '1 1 160px', 'min-width': '0', 'overflow-wrap': 'anywhere' }),
        element(`${p}-account-private`, 'span', 'Saved privately', {}, muted),
        button(`${p}-account-remove`, 'Remove', 'remove', { id: '{item.id}' }, '{item.busy}')
      ])]),
      when(`${p}-kind-empty`, 'item.empty', [element(`${p}-kind-empty-copy`, 'p', 'No accounts saved yet.', {}, muted)]),
      when(`${p}-kind-setup`, 'item.needsSetup', [element(`${p}-kind-setup-copy`, 'p', 'Secure storage is not configured on this deployment yet.', {}, muted)]),
      button(`${p}-kind-add`, '+ Add account', 'add', { id: '{item.id}' }, '{item.cannotAdd}'),
      when(`${p}-form-visible`, 'item.selected', [element(`${p}-form`, 'fieldset', '', {}, { ...stack, padding: '12px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '12px' }, [
        element(`${p}-form-title`, 'legend', 'New {item.name} account'),
        element(`${p}-name-label`, 'label', 'Account name', { htmlFor: `${p}-account-name-{item.id}` }),
        element(`${p}-name-input`, 'input', '', { id: `${p}-account-name-{item.id}`, name: 'accountName', type: 'text', placeholder: 'Personal, Work…', autoComplete: 'off', required: true }, field),
        element(`${p}-token-label`, 'label', '{item.credentialLabel}', { htmlFor: `${p}-account-token-{item.id}` }),
        element(`${p}-token-input`, 'input', '', { id: `${p}-account-token-{item.id}`, name: 'accountToken', type: 'password', autoComplete: 'new-password', spellCheck: false, required: true, 'data-tt-private-control': '' }, field),
        element(`${p}-token-help`, 'p', '{item.help}', {}, muted),
        element(`${p}-guide`, 'a', '{item.guide}', { href: '{item.guideHref}', target: '_blank', rel: 'noopener noreferrer' }, { 'overflow-wrap': 'anywhere' }),
        element(`${p}-form-actions`, 'div', '', {}, row, [
          button(`${p}-save`, 'Save account', 'save', { id: '{item.id}' }),
          button(`${p}-cancel`, 'Cancel', 'cancel')
        ])
      ])])
    ])]),
    when(`${p}-busy`, `${p}.busy`, [element(`${p}-busy-status`, 'span', '◌', { role: 'status', 'aria-label': `Updating ${group.name} accounts` })]),
    element(`${p}-problem`, 'p', `{${p}.problem}`, { role: 'alert', hidden: `{${p}.ok}` }, { color: 'var(--tt-danger, #b42318)', 'overflow-wrap': 'anywhere' })
  ];
}
