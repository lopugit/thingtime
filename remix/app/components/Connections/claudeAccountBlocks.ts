import type { WebpageBlock } from '../Builder/webpageBlocks';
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

/** Individually editable Claude account cards. The secret field deliberately has
 * no value binding: only the transient adapter reads it when Save is pressed. */
export const claudeAccountBlocks: WebpageBlock[] = [
  element('claude-heading', 'h3', 'Claude', {}, { 'font-weight': '650', 'font-size': '18px' }),
  element('claude-about', 'p', 'Save as many Claude accounts as you need. Each one is encrypted in your Secure Vault and appears in Lopu’s model picker.', {}, muted),
  collection('claude-kind-list', 'claude.kinds', [element('claude-kind-card', 'article', '', { 'aria-label': '{item.name}' }, {
    ...stack, padding: '16px', 'margin-bottom': '12px', background: cardStyle.background, border: cardStyle.border, 'border-radius': cardStyle.borderRadius
  }, [
    element('claude-kind-name', 'h4', '{item.name}', {}, { 'font-weight': '600', 'overflow-wrap': 'anywhere' }),
    element('claude-kind-about', 'p', '{item.about}', {}, muted),
    collection('claude-account-list', 'item.entries', [element('claude-account-row', 'div', '', {}, { ...row, 'border-top': '1px solid var(--tt-border, #e2e8f0)', 'padding-top': '8px' }, [
      element('claude-account-name', 'strong', '{item.name}', {}, { flex: '1 1 160px', 'min-width': '0', 'overflow-wrap': 'anywhere' }),
      element('claude-account-private', 'span', 'Saved privately', {}, muted),
      button('claude-account-remove', 'Remove', 'remove', { id: '{item.id}' }, '{item.busy}')
    ])]),
    when('claude-kind-empty', 'item.empty', [element('claude-kind-empty-copy', 'p', 'No accounts saved yet.', {}, muted)]),
    when('claude-kind-setup', 'item.needsSetup', [element('claude-kind-setup-copy', 'p', 'Secure storage is not configured on this deployment yet.', {}, muted)]),
    button('claude-kind-add', '+ Add account', 'add', { id: '{item.id}' }, '{item.cannotAdd}'),
    when('claude-form-visible', 'item.selected', [element('claude-form', 'fieldset', '', {}, { ...stack, padding: '12px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '12px' }, [
      element('claude-form-title', 'legend', 'New {item.name} account'),
      element('claude-name-label', 'label', 'Account name', { htmlFor: 'claude-account-name-{item.id}' }),
      element('claude-name-input', 'input', '', { id: 'claude-account-name-{item.id}', name: 'accountName', type: 'text', placeholder: 'Personal, Work…', autoComplete: 'off', required: true }, field),
      element('claude-token-label', 'label', '{item.credentialLabel}', { htmlFor: 'claude-account-token-{item.id}' }),
      element('claude-token-input', 'input', '', { id: 'claude-account-token-{item.id}', name: 'accountToken', type: 'password', autoComplete: 'new-password', spellCheck: false, required: true, 'data-tt-private-control': '' }, field),
      element('claude-token-help', 'p', '{item.help}', {}, muted),
      element('claude-guide', 'a', '{item.guide}', { href: '{item.guideHref}', target: '_blank', rel: 'noopener noreferrer' }, { 'overflow-wrap': 'anywhere' }),
      element('claude-form-actions', 'div', '', {}, row, [
        button('claude-save', 'Save account', 'save', { id: '{item.id}' }),
        button('claude-cancel', 'Cancel', 'cancel')
      ])
    ])])
  ])]),
  when('claude-busy', 'claude.busy', [element('claude-busy-status', 'span', '◌', { role: 'status', 'aria-label': 'Updating Claude accounts' })]),
  element('claude-problem', 'p', '{claude.problem}', { role: 'alert', hidden: '{claude.ok}' }, { color: 'var(--tt-danger, #b42318)', 'overflow-wrap': 'anywhere' })
];
