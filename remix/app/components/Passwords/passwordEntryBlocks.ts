import type { WebpageBlock } from '../Builder/webpageBlocks';
import { FIELD_TYPES } from '~/passwords/model';
import { QUIET } from '~/theme/quiet';
const stack = { display: 'grid', gap: '12px', 'min-width': '0' };
const row = { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px', 'min-width': '0' };

const control = QUIET.buttonQuiet;
const field = QUIET.field;
const el = (id: string, tag: string, text = '', props: Record<string, unknown> = {}, children?: WebpageBlock[], css?: Record<string, string>): WebpageBlock => ({ id, type: 'element', tag, text, props, ...(children ? { children } : {}), ...(css ? { css } : {}) });
const text = (id: string, value: string, tag = 'p', props = {}) => el(id, tag, value, props, undefined, { margin: '0', 'overflow-wrap': 'anywhere', ...(['h1', 'h2', 'h3'].includes(tag) ? { 'font-size': tag === 'h1' ? '30px' : tag === 'h2' ? '22px' : '17px', 'font-weight': '650', 'line-height': '1.25' } : {}) });
const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'condition', condition: { arg }, children });
const repeat = (id: string, itemsPath: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'collection', props: { itemsPath, size: 'all', transparent: true }, children });
const action = (operation: string, id = '{item.id}') => ({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, id } });
const button = (id: string, label: string, operation: string, disabled: string | boolean = '{passwords.busy}', props = {}) => el(id, 'button', '', { type: 'button', disabled, ...action(operation), ...props }, [text(`${id}-label`, label, 'span')], { ...control, cursor: 'pointer' });
/** Text controls stay focusable and copyable for view-only access (`readOnly`);
 * checkboxes and selects have no read-only state, so they follow `locked`. */
const input = (id: string, name: string, operation: string, props: Record<string, unknown> = {}, tag = 'input') => el(id, tag, '', { name, autoComplete: 'off', spellCheck: false, ...(props.type === 'checkbox' ? { disabled: '{passwords.locked}' } : { disabled: '{passwords.busy}', readOnly: '{passwords.readOnly}' }), ...action(operation), ...props }, undefined, props.type === 'checkbox' ? { margin: '0', width: '20px', height: '20px', 'min-height': '20px' } : { ...field, ...(tag === 'textarea' ? { padding: '10px 12px' } : {}) });
const privateInput = (id: string, name: string, operation: string, props = {}, tag = 'input') => input(id, name, operation, { 'data-tt-private-control': '', ...props }, tag);
const label = (id: string, caption: string, child: WebpageBlock) => el(id, 'label', '', {}, [text(`${id}-caption`, caption, 'span'), child], child.props?.type === 'checkbox' ? { ...row, 'min-height': '44px' } : stack);
const options = (prefix: string, values: readonly string[]) => values.map(value => el(`${prefix}-${value}`, 'option', value.replace(/-/g, ' '), { value }));
const select = (id: string, name: string, operation: string, value: string, children: WebpageBlock[], props = {}) => el(id, 'select', '', { name, value, disabled: '{passwords.locked}', ...action(operation), ...props }, children, field);
const propertyInput = (id: string, props = {}, tag = 'input') => privateInput(id, '{item.name}', 'field.property', { id: 'private-{item.name}', 'data-tt-action-inputs': { operation: 'field.property', id: '{item.id}', path: '{item.path}', epoch: '{item.epoch}' }, 'aria-labelledby': 'label-{item.name}', ...props }, tag);
const propertyBlocks: WebpageBlock[] = [when('password-field-structured', 'item.structured', [repeat('password-field-properties', 'item.properties', [
  el('password-property', 'div', '', {}, [
    el('password-property-caption', 'label', '', { htmlFor: 'private-{item.name}', id: 'label-{item.name}' }, [text('password-property-prefix', 'Property: ', 'span'), el('password-property-label', 'span', '', { 'data-tt-private-text': '{item.labelName}' })], { 'overflow-wrap': 'anywhere' }),
    when('password-property-single', 'item.single', [propertyInput('password-property-input', { type: '{item.inputType}', inputMode: '{item.inputMode}', readOnly: '{item.readOnly}', required: '{item.required}' })]),
    when('password-property-multiline', 'item.multiline', [propertyInput('password-property-textarea', { rows: 4 }, 'textarea')]),
    when('password-property-boolean', 'item.boolean', [propertyInput('password-property-checkbox', { type: 'checkbox' })]),
    text('password-property-type', '{item.typeLabel}', 'small')
  ], stack)
])])];

/** Hooks for the field-group glow: `data-tt-selected` marks the field just added. */
// The field a scan just added is selected (accent glow) and revealed (scrolled to the middle of the view).
const FIELD_GROUP_PROPS = { 'data-tt-selected': '{item.highlighted}', 'data-tt-reveal': '{item.highlighted}', 'data-tt-reveal-block': 'center', 'data-tt-reveal-behavior': 'smooth' };
const fieldAddedBlock = when('password-field-added-visible', 'item.addedLabel', [text('password-field-added', '{item.addedLabel}', 'strong')]);

const propertyModeBlock = when('password-field-mode-visible', 'item.canStructure', [button('password-field-mode', '{item.modeLabel}', 'field.mode', '{passwords.locked}')]);

export const passwordEntryBlocks: WebpageBlock[] = [el('password-entry-form', 'fieldset', '', { 'aria-label': 'Password entry fields' }, [
      label('password-title-label', 'Title', privateInput('password-title', 'entry-title', 'entry.title', { required: true })),
      label('password-type-label', 'Password type', select('password-type', 'entry-type', 'entry.type', '{passwords.type}', [repeat('password-types', 'passwords.types', [el('password-type-option', 'option', '{item.label}', { value: '{item.value}' })])], { disabled: '{passwords.typeLocked}' })),
      when('password-passkey-visible', 'passwords.passkey', [text('password-passkey-help', 'This passkey was created by the native Thingtime provider. Keep its signing fields intact to continue signing in.')]),
      when('password-reference-visible', 'passwords.passkeyReference', [text('password-reference-help', 'Record the site and where an existing passkey is stored. This reference does not contain a passkey. New passkeys use the native credential provider.')]),
      el('password-entry-flags', 'div', '', {}, [label('password-favorite-label', 'Favourite', input('password-favorite', 'favorite', 'entry.favorite', { type: 'checkbox', checked: '{passwords.favorite}' })), label('password-archived-label', 'Archived', input('password-archived', 'archived', 'entry.archived', { type: 'checkbox', checked: '{passwords.archived}' }))], row),
      label('password-tags-label', 'Tags (one per line)', privateInput('password-tags', 'entry-tags', 'entry.tags', { rows: 2 }, 'textarea')),
      repeat('password-fields', 'passwords.fields', [el('password-field', 'div', '', { 'data-tt-password-properties-version': 1, ...FIELD_GROUP_PROPS }, [
        when('password-field-section-visible', 'item.section', [text('password-field-section', '{item.section}', 'h3')]),
        el('password-field-heading', 'div', '', {}, [text('password-field-caption', '{item.label}', 'label', { htmlFor: 'private-{item.id}' }), el('password-field-actions', 'div', '', {}, [button('password-field-up', '↑', 'field.up', '{item.first}', { 'aria-label': 'Move {item.label} up' }), button('password-field-down', '↓', 'field.down', '{item.last}', { 'aria-label': 'Move {item.label} down' }), button('password-field-remove', '×', 'field.remove', '{passwords.locked}', { 'aria-label': 'Remove {item.label}' })], row)], { ...row, 'justify-content': 'space-between' }),
        fieldAddedBlock,
        el('password-field-definition', 'details', '', {}, [el('password-field-definition-caption', 'summary', 'Field settings', {}, undefined, QUIET.disclosure),
          label('password-field-label-edit', 'Field label', privateInput('password-field-label-input', 'label-{item.id}', 'field.rename', { 'aria-label': 'Label for {item.label}' })),
          label('password-field-section-edit', 'Section', privateInput('password-field-section-input', 'section-{item.id}', 'field.section', { 'aria-label': 'Section for {item.label}' })),
          label('password-field-type-edit', 'Field type', select('password-field-type-select', 'type-{item.id}', 'field.convert', '{item.type}', options('pw-type', FIELD_TYPES), { 'aria-label': 'Type for {item.label}' }))
        ], stack),
        el('password-field-control-row', 'div', '', {}, [when('password-field-single', 'item.single', [privateInput('password-field-input', 'field-{item.id}', 'field.change', { id: 'private-{item.id}', type: '{item.inputType}', 'aria-label': '{item.label}', inputMode: '{item.inputMode}' })]), when('password-field-multiline', 'item.multiline', [privateInput('password-field-textarea', 'field-{item.id}', 'field.change', { id: 'private-{item.id}', rows: 3, 'aria-label': '{item.label}' }, 'textarea')]), when('password-field-copy-visible', 'item.copyable', [button('password-field-copy', '{item.copyLabel}', 'field.copy', '{passwords.busy}', { 'aria-label': '{item.copyAccessibleLabel}' })]), when('password-field-secret', 'item.secret', [button('password-field-reveal', '{item.revealLabel}', 'field.reveal', false, { 'aria-label': '{item.revealLabel} {item.label}' })])], stack),
        ...propertyBlocks, propertyModeBlock,
        when('password-field-copy-feedback-visible', 'item.copyFeedback', [text('password-field-copy-feedback', '{item.copyFeedback}', 'p', { role: 'status', 'aria-live': 'polite', 'aria-atomic': true })]),
        when('password-field-totp', 'item.totp', [privateInput('password-totp-code', 'totp-{item.id}', 'field.noop', { readOnly: true, 'aria-label': 'Current verification code', 'aria-live': 'off' })])
      ], QUIET.fieldGroup)]),
      when('password-custom-visible', 'passwords.editable', [el('password-custom-field', 'div', '', {}, [label('password-custom-label', 'Custom field label', input('password-custom-name', 'custom-label', 'field.label', { value: '{passwords.customLabel}' })), label('password-custom-type-label', 'Custom field type', select('password-custom-type', 'custom-type', 'field.type', '{passwords.customType}', options('password-field-type', FIELD_TYPES))), button('password-custom-add', 'Add custom field', 'field.add', '{passwords.cannotAddField}')], row)]),
], { ...stack, border: '0', padding: '0', margin: '0' })];

export const passwordTransferBlocks: WebpageBlock[] = [el('password-transfer-form', 'fieldset', '', {}, [
    when('password-import-visible', 'passwords.importing', [el('password-import-panel', 'div', '', {}, [text('password-import-help', 'Choose a 1Password .1pux or CSV export, Chrome CSV, or Apple Passwords CSV. Preview before saving. Imported entries remain private.'), label('password-import-file-label', 'Import password file', input('password-import-file', 'import-file', 'transfer.file', { type: 'file', accept: '.csv,.1pux', 'aria-label': 'Import password file' })), when('password-import-preview-visible', 'passwords.importReady', [text('password-import-count', '{passwords.importSummary}', 'strong'), el('password-import-preview-list', 'div', '', {}, [repeat('password-import-entries', 'passwords.importEntries', [text('password-import-entry', '{item.title} · {item.type}')]), when('password-import-more-visible', 'passwords.importMore', [text('password-import-more', '{passwords.importMore}')])], { 'max-height': '180px', 'overflow-y': 'auto' }), repeat('password-import-warnings', 'passwords.importWarnings', [text('password-import-warning', '{item.message}')]), text('password-import-keep-source', 'Keep your source vault until you have checked the imported entries.')])], stack)]),
    when('password-export-visible', 'passwords.exporting', [el('password-export-panel', 'div', '', {}, [label('password-export-format-label', 'Export format', select('password-export-format', 'format', 'transfer.format', '{passwords.format}', [el('password-format-1pux', 'option', '1Password 1PUX (all data and attachments)', { value: '1pux' }), el('password-format-1password', 'option', '1Password CSV', { value: '1password' }), el('password-format-chrome', 'option', 'Chrome CSV', { value: 'chrome' }), el('password-format-apple', 'option', 'Apple Passwords CSV', { value: 'apple' })])), text('password-export-warning', '1PUX includes custom fields, attachments, and preserved original archive data. Large CSV exports download as numbered files in a ZIP. Exports contain unencrypted passwords. CSV omits custom fields; Chrome CSV also omits authenticator secrets. CSV does not transfer passkeys. Thingtime 1PUX backups preserve passkey fields for restoring to Thingtime; other password managers may import them only as custom data. Use 1PUX to keep custom fields, and delete the export after transferring it.'), label('password-export-ack-label', 'I understand the downloaded file contains unencrypted secrets.', input('password-export-acknowledgement', 'acknowledged', 'transfer.acknowledge', { type: 'checkbox', checked: '{passwords.acknowledged}' }))], stack)]),
    when('password-transfer-progress-visible', 'passwords.progress', [text('password-transfer-progress', '{passwords.progress}', 'p', { role: 'status' })]), when('password-transfer-error-visible', 'passwords.error', [text('password-transfer-error', '{passwords.error}', 'p', { role: 'alert' })]),
    el('password-transfer-actions', 'div', '', {}, [button('password-transfer-cancel', 'Cancel', 'password.close', false), button('password-transfer-confirm', '{passwords.transferAction}', 'transfer.confirm', '{passwords.cannotTransfer}')], row)
], { ...stack, border: '0', margin: '0', padding: '0' })];

/** Saved layouts predate the field-group glow and the date-added line: add
 * them once to the `password-field` block, keeping every authored change. */
export function migratePasswordEntryBlocks(blocks: WebpageBlock[]): WebpageBlock[] {
  const visit = (items: WebpageBlock[]): WebpageBlock[] => {
    const next = items.map(block => {
      const children = block.children && visit(block.children);
      let result = children !== block.children ? { ...block, children } : block;
      if (block.id === 'password-field' && block.props?.['data-tt-selected'] === undefined) {
        const list = result.children || [], heading = list.findIndex(child => child.id === 'password-field-heading');
        result = { ...result, props: { ...result.props, ...FIELD_GROUP_PROPS }, css: { ...QUIET.fieldGroup, ...result.css },
          children: list.some(child => child.id === fieldAddedBlock.id) ? list : [...list.slice(0, heading + 1), fieldAddedBlock, ...list.slice(heading + 1)] };
      }
      return result;
    });
    return next.every((block, index) => block === items[index]) ? items : next;
  };
  return visit(blocks);
}
