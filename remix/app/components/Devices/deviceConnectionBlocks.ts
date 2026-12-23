import type { WebpageBlock } from '../Builder/webpageBlocks';
import { QUIET } from '~/theme/quiet';

const el = (id: string, tag: string, text?: string, props?: Record<string, unknown>, css: Record<string, string> = {}, children?: WebpageBlock[]): WebpageBlock => ({
	id: `device-connection-${id}`,
	type: 'element',
	tag,
	css,
	...(text ? { text } : {}),
	...(props ? { props } : {}),
	...(children ? { children } : {})
});
const when = (id: string, arg: string, ...children: WebpageBlock[]): WebpageBlock => ({
	id: `device-connection-${id}`,
	type: 'condition',
	condition: { arg: `connection.${arg}`, equals: true },
	children
});
const button = (id: string, text: string, operation: string, css: Record<string, string>): WebpageBlock =>
	el(id, 'button', text, { type: 'button', disabled: '{connection.disabled}', 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation } }, css);
const row = (id: string, label: string, first = false, value = id): WebpageBlock =>
	el(`${id}-row`, 'div', undefined, undefined, { ...QUIET.row, ...(first ? {} : QUIET.rowDivider), 'justify-content': 'space-between', 'flex-wrap': 'wrap' }, [
		el(`${id}-label`, 'span', label, undefined, { ...QUIET.rowHint, flex: '0 0 auto' }),
		el(`${id}-value`, 'span', `{connection.${value}}`, undefined, { ...QUIET.rowTitle, 'text-align': 'right' })
	]);
const actions = { display: 'flex', 'flex-wrap': 'wrap', gap: '8px', 'align-items': 'center' };

export const deviceConnectionBlocks: WebpageBlock[] = [
	el('section', 'section', undefined, { 'aria-label': 'Connection settings', 'aria-busy': '{connection.disabled}' }, { display: 'grid', gap: '12px', 'min-width': '0' }, [
		el('facts', 'div', undefined, undefined, QUIET.section, [
			row('pairing', 'Pairing', true),
			row('last-check-in', 'Last check-in', false, 'lastCheckIn'),
			row('reporting', 'Automatic status reports'),
			row('type', 'Type')
		]),
		el('hint', 'p', '{connection.hint}', undefined, QUIET.rowHint),
		when('admin', 'showAdminLink', el('admin-link', 'a', 'Turn on automatic status reports', { href: '/admin/automation' }, { ...QUIET.buttonPlain, 'justify-self': 'start' })),
		when(
			'idle',
			'idle',
			el('actions', 'div', undefined, { role: 'group', 'aria-label': 'Connection actions' }, actions, [
				button('check', 'Check now', 'check', QUIET.buttonPrimary),
				el('sync', 'a', 'Folder sync status', { href: '{connection.syncHref}' }, QUIET.buttonQuiet),
				when('can-repair', 'canRepair', button('repair', 'Repair', 'repair', QUIET.buttonQuiet)),
				when('can-take-over', 'canTakeOver', button('take-over', 'Take over', 'ask-take-over', QUIET.buttonQuiet)),
				when('can-unpair', 'canUnpair', button('unpair', 'Unpair', 'ask-unpair', QUIET.buttonPlainDanger))
			])
		),
		when(
			'confirm-take-over',
			'confirmTakeOver',
			el('take-over-text', 'p', '{connection.takeOverText}', undefined, QUIET.rowHint),
			el('take-over-actions', 'div', undefined, { role: 'group', 'aria-label': 'Confirm take over' }, actions, [
				button('take-over-confirm', 'Take over this device', 'take-over', QUIET.buttonPrimary),
				button('take-over-cancel', 'Cancel', 'cancel', QUIET.buttonPlain)
			])
		),
		when(
			'confirm-unpair',
			'confirmUnpair',
			el('unpair-text', 'p', '{connection.unpairText}', undefined, QUIET.rowHint),
			el('unpair-actions', 'div', undefined, { role: 'group', 'aria-label': 'Confirm unpair' }, actions, [
				button('unpair-confirm', 'Unpair device', 'unpair', QUIET.buttonDanger),
				button('unpair-cancel', 'Cancel', 'cancel', QUIET.buttonPlain)
			])
		),
		el('busy', 'p', '{connection.busy}', { role: 'status' }, QUIET.rowHint),
		el('error', 'p', '{connection.error}', { role: 'alert' }, { ...QUIET.rowHint, color: 'var(--tt-danger, #d6455a)' })
	])
];
