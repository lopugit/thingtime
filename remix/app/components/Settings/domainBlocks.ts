import { DNS_RECORD_TYPES } from '~/api/utils/domains/dnsRecords';
import { QUIET, quietStatusText } from '~/theme/quiet';
import type { WebpageBlock } from '../Builder/webpageBlocks';

// Settings → Account → Your domain, as individually editable blocks. The stored
// layout holds only text, styling and binding paths: the domain, its records
// and every write stay in the DomainSettings adapter.

const prefix = 'domain-';

const el = (id: string, tag: string, options: {
	text?: string; props?: Record<string, unknown>; css?: Record<string, string>; children?: WebpageBlock[];
} = {}): WebpageBlock => ({ id: prefix + id, type: 'element', tag, ...options });

const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock =>
	({ id: prefix + id, type: 'condition', condition: { arg }, children });

const repeat = (id: string, itemsPath: string, children: WebpageBlock[]): WebpageBlock =>
	({ id: prefix + id, type: 'collection', props: { itemsPath, size: 'all', transparent: true }, children });

const action = (operation: string, inputs: Record<string, string> = {}) => ({
	'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, ...inputs }
});

const button = (id: string, text: string, operation: string, css: Record<string, string>, props: Record<string, unknown> = {}, inputs: Record<string, string> = {}) =>
	el(id, 'button', { text, props: { type: 'button', disabled: '{domain.saving}', ...action(operation, inputs), ...props }, css });

const stack = (gap: string) => ({ display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)', gap, 'min-width': '0' });
const actions = { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px', 'min-width': '0' };
const field = { ...QUIET.field, 'font-size': '14px' };

const input = (id: string, label: string, operation: string, props: Record<string, unknown>, hint: string): WebpageBlock =>
	el(id, 'div', {
		css: stack('4px'),
		children: [
			el(`${id}-label`, 'label', { text: label, props: { htmlFor: `domain-${id}-input` }, css: QUIET.fieldLabel }),
			el(`${id}-input`, 'input', {
				props: {
					id: `domain-${id}-input`, type: 'text', autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false,
					'aria-describedby': `domain-${id}-hint`, ...action(operation), ...props
				},
				css: field
			}),
			el(`${id}-hint`, 'p', { text: hint, props: { id: `domain-${id}-hint` }, css: QUIET.rowHint })
		]
	});

/** Reusable platform defaults. Saved per-account layouts are private Things. */
export const DOMAIN_BLOCKS: WebpageBlock[] = [
	el('root', 'div', {
		props: { 'aria-busy': '{domain.busy}' },
		css: stack('16px'),
		children: [
			when('loading', 'domain.coldLoading', [
				el('progress', 'progress', { props: { 'aria-label': 'Loading your domain' }, css: { width: '38px', height: '5px', 'accent-color': 'var(--tt-accent, #805ad5)' } })
			]),
			when('error-visible', 'domain.error', [
				el('error-row', 'div', {
					css: actions,
					children: [
						el('error', 'p', { text: '{domain.error}', props: { role: 'alert' }, css: { ...QUIET.rowHint, flex: '1 1 14rem' } }),
						button('retry', 'Try again', 'domain.reload', QUIET.buttonQuiet, { disabled: '{domain.busy}' })
					]
				})
			]),
			when('name-visible', 'domain.hasDomain', [
				el('name-block', 'div', {
					css: { ...actions, 'justify-content': 'space-between', gap: '8px 16px' },
					children: [
						el('name-copy', 'div', {
							css: { ...stack('2px'), flex: '1 1 14rem' },
							children: [
								el('name', 'p', { text: '{domain.domain}', css: { ...QUIET.rowTitle, 'font-size': '20px', 'font-weight': '600', 'line-height': '28px' } }),
								when('usage-visible', 'domain.usage', [el('usage', 'p', { text: '{domain.usage}', css: QUIET.rowHint })])
							]
						}),
						when('add-visible', 'domain.canAdd', [button('add', 'Add record', 'domain.add', QUIET.buttonPrimary)])
					]
				})
			]),
			when('notice-visible', 'domain.notice', [el('notice', 'p', { text: '{domain.notice}', props: { role: 'status' }, css: QUIET.rowHint })]),
			when('empty-visible', 'domain.empty', [
				el('empty', 'p', {
					text: 'No records yet. Add an A record with your server’s IP address to give it a name that never changes.',
					css: QUIET.rowHint
				})
			]),
			when('form-visible', 'domain.formOpen', [
				el('form', 'fieldset', {
					props: { 'aria-label': '{domain.formTitle}', disabled: '{domain.saving}' },
					css: { ...stack('16px'), margin: '0', padding: '16px 0 0', border: '0', ...QUIET.rowDivider },
					children: [
						el('form-title', 'h4', { text: '{domain.formTitle}', css: { ...QUIET.rowTitle, 'font-weight': '600' } }),
						el('fields', 'div', {
							css: { ...stack('16px'), 'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))', 'align-items': 'start' },
							children: [
								el('type', 'div', {
									css: stack('4px'),
									children: [
										el('type-label', 'label', { text: 'Type', props: { htmlFor: 'domain-type-input' }, css: QUIET.fieldLabel }),
										el('type-input', 'select', {
											props: { id: 'domain-type-input', value: '{domain.type}', ...action('domain.type') },
											css: field,
											children: DNS_RECORD_TYPES.map((type) => el(`type-${type.toLowerCase()}`, 'option', { text: type, props: { value: type } }))
										})
									]
								}),
								input('name-field', 'Name', 'domain.name', { value: '{domain.name}', placeholder: 'api' }, '{domain.address}'),
								input('value-field', 'Value', 'domain.value', { value: '{domain.value}', placeholder: '{domain.valuePlaceholder}' }, '{domain.valueHint}'),
								input('ttl-field', 'Cache time in seconds', 'domain.ttl', { value: '{domain.ttl}', placeholder: 'Automatic', inputMode: 'numeric' }, 'Leave it empty for automatic.')
							]
						}),
						when('form-error-visible', 'domain.draftError', [
							el('form-error', 'p', { text: '{domain.draftError}', props: { role: 'alert' }, css: { ...QUIET.rowHint, color: quietStatusText('--tt-danger') } })
						]),
						el('form-actions', 'div', {
							css: actions,
							children: [
								button('save', '{domain.saveLabel}', 'domain.save', QUIET.buttonPrimary),
								button('cancel', 'Cancel', 'domain.cancel', QUIET.buttonPlain)
							]
						})
					]
				})
			]),
			when('records-visible', 'domain.hasRows', [
				el('records', 'div', {
					css: stack('0'),
					children: [
						repeat('rows', 'domain.rows', [
							el('row', 'div', {
								css: { ...QUIET.row, ...QUIET.rowDivider, 'flex-wrap': 'wrap', padding: '12px 0' },
								children: [
									el('row-type', 'span', { text: '{item.type}', css: { ...QUIET.chip, 'min-width': '64px', 'justify-content': 'center', 'box-sizing': 'border-box' } }),
									el('row-copy', 'div', {
										css: { ...QUIET.rowCopy, flex: '1 1 11rem' },
										children: [
											el('row-host', 'p', { text: '{item.host}', css: QUIET.rowTitle }),
											el('row-value', 'p', { text: '{item.value}', css: QUIET.rowHint }),
											when('row-ttl-visible', 'item.ttl', [el('row-ttl', 'p', { text: '{item.ttl}', css: QUIET.rowHint })])
										]
									}),
									when('row-idle', 'item.idle', [
										el('row-actions', 'div', {
											css: { ...actions, 'margin-inline': 'auto -8px' },
											children: [
												when('row-edit-visible', 'item.editable', [
													button('row-edit', 'Edit', 'domain.edit', QUIET.buttonPlain, { 'aria-label': 'Edit {item.type} record for {item.host}' }, { id: '{item.id}' })
												]),
												button('row-delete', 'Delete', 'domain.delete-ask', QUIET.buttonPlainDanger, { 'aria-label': 'Delete {item.type} record for {item.host}' }, { id: '{item.id}' })
											]
										})
									]),
									when('row-confirming', 'item.confirming', [
										el('row-confirm', 'div', {
											props: { role: 'group', 'aria-label': 'Confirm deleting the {item.type} record for {item.host}' },
											css: { ...stack('8px'), flex: '1 1 100%' },
											children: [
												el('row-confirm-text', 'p', { text: 'Delete this record? Anything that uses {item.host} through it stops working.', css: QUIET.rowHint }),
												el('row-confirm-actions', 'div', {
													css: actions,
													children: [
														button('row-confirm-delete', 'Delete record', 'domain.delete', QUIET.buttonDanger, {}, { id: '{item.id}' }),
														button('row-confirm-cancel', 'Cancel', 'domain.delete-cancel', QUIET.buttonPlain)
													]
												})
											]
										})
									])
								]
							})
						])
					]
				})
			]),
			when('server-note-visible', 'domain.usage', [
				el('server-note', 'p', {
					text: 'Thingtime looks after the name only. Visitors connect straight to your server, so it needs its own HTTPS certificate. A new record can take a few minutes to work everywhere.',
					css: QUIET.rowHint
				})
			])
		]
	})
];
