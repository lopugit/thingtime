import type { WebpageBlock } from '~/components/Builder/webpageBlocks';

// Editable template for Settings → Drawer layouts. Every heading, status line,
// button and repeated layout row is its own block, bound to the `layouts`
// scope that DrawerLayoutSettings supplies.
const fieldCss = { width: '100%', 'min-width': '0', 'box-sizing': 'border-box', padding: '9px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '8px', background: 'var(--tt-surface, white)', color: 'inherit', font: 'inherit' };
const rowCss = { display: 'flex', 'flex-wrap': 'wrap', gap: '8px', 'align-items': 'center', 'min-width': '0', 'max-width': '100%', 'box-sizing': 'border-box' };
const stackCss = { display: 'flex', 'flex-direction': 'column', gap: '12px', 'min-width': '0' };
const cardCss = { ...stackCss, gap: '8px', padding: '12px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '10px' };
const el = (id: string, tag: string, text = '', props: Record<string, unknown> = {}, children?: WebpageBlock[], css?: Record<string, string>): WebpageBlock => ({ id, type: 'element', tag, text, props, ...(children ? { children } : {}), ...(css ? { css } : {}) });
const action = (operation: string, inputs: Record<string, unknown> = {}) => ({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, ...inputs } });
const button = (id: string, title: string, operation: string, inputs = {}) =>
	el(id, 'button', '', { type: 'button', disabled: '{layouts.busy}', ...action(operation, inputs) }, [el(`${id}-label`, 'span', title)], { ...fieldCss, width: 'auto', 'max-width': '100%', 'overflow-wrap': 'anywhere', 'white-space': 'normal', cursor: 'pointer', 'min-height': '44px' });
const repeat = (id: string, path: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'collection', props: { itemsPath: path, size: 'all', transparent: true }, children });
const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'condition', condition: { arg }, children });
const row = (id: string, children: WebpageBlock[]) => el(id, 'div', '', {}, children, rowCss);
const field = (name: string, title: string, props = {}) =>
	el(`${name}-field`, 'label', '', {}, [el(`${name}-label`, 'span', title), el(name, 'input', '', { name, 'aria-label': title, disabled: '{layouts.busy}', autoComplete: 'off', ...props }, undefined, fieldCss)], stackCss);

export const drawerLayoutBlocks = (): WebpageBlock[] => [
	el('drawer-layouts-root', 'section', '', { 'aria-label': 'Drawer layouts', 'data-tt-drawer-layouts-template-version': '1' }, [
		el('drawer-layouts-description', 'p', 'Your drawer order, custom items and settings are saved as layouts. Every device using the same layout updates when you change it anywhere.'),
		when('drawer-layouts-guest', 'layouts.guest', [el('drawer-layouts-guest-text', 'p', 'Sign in to sync your drawer layout across devices. Until then it stays on this device.')]),
		when('drawer-layouts-signed-in', 'layouts.signedIn', [
			row('drawer-layouts-status-row', [
				el('drawer-layouts-status', 'p', '{layouts.status}', { role: 'status', 'aria-live': 'polite' }, undefined, { margin: '0', 'min-width': '0', 'overflow-wrap': 'anywhere' }),
				button('drawer-layouts-sync', 'Sync now', 'layouts.sync')
			]),
			when('drawer-layouts-error-present', 'layouts.error', [el('drawer-layouts-error', 'p', '{layouts.error}', { role: 'alert' })]),
			repeat('drawer-layouts-items', 'layouts.items', [
				el('drawer-layout-card', 'div', '', { 'data-active': '{item.active}' }, [
					row('drawer-layout-heading-row', [
						el('drawer-layout-name', 'strong', '{item.name}', {}, undefined, { 'min-width': '0', 'overflow-wrap': 'anywhere' }),
						when('drawer-layout-active-badge-present', 'item.active', [el('drawer-layout-active-badge', 'span', 'Used on this device', {}, undefined, { 'font-size': '0.85em', opacity: '0.7' })])
					]),
					el('drawer-layout-summary', 'p', '{item.summary}', {}, undefined, { margin: '0', 'font-size': '0.9em', opacity: '0.75', 'overflow-wrap': 'anywhere' }),
					when('drawer-layout-renaming', 'item.renaming', [
						field('drawer-layout-rename', 'Layout name', { value: '{item.name}' }),
						row('drawer-layout-rename-actions', [button('drawer-layout-rename-save', 'Save name', 'layouts.rename-save', { id: '{item.id}' }), button('drawer-layout-rename-cancel', 'Cancel', 'layouts.rename-cancel')])
					]),
					when('drawer-layout-confirming', 'item.confirming', [
						el('drawer-layout-confirm-text', 'p', 'Delete “{item.name}”? Any device still using it switches to another of your layouts.', { role: 'alert' }),
						row('drawer-layout-confirm-actions', [button('drawer-layout-delete-confirm', 'Delete layout', 'layouts.delete-confirm', { id: '{item.id}' }), button('drawer-layout-delete-cancel', 'Keep it', 'layouts.delete-cancel')])
					]),
					when('drawer-layout-idle', 'item.idle', [
						row('drawer-layout-actions', [
							when('drawer-layout-use-present', 'item.inactive', [button('drawer-layout-use', 'Use on this device', 'layouts.use', { id: '{item.id}' })]),
							button('drawer-layout-rename-button', 'Rename', 'layouts.rename', { id: '{item.id}' }),
							when('drawer-layout-delete-present', 'item.inactive', [button('drawer-layout-delete', 'Delete', 'layouts.delete', { id: '{item.id}' })])
						])
					])
				], cardCss)
			]),
			when('drawer-layouts-loading', 'layouts.loading', [el('drawer-layouts-loading-text', 'p', 'Loading your layouts…', { role: 'status' })]),
			el('drawer-layouts-new', 'fieldset', '', {}, [
				el('drawer-layouts-new-legend', 'legend', 'Save this drawer as a new layout'),
				field('drawer-layout-new-name', 'Layout name', { placeholder: 'e.g. Work, Phone, Minimal' }),
				button('drawer-layouts-save-new', 'Save as new layout', 'layouts.save-new')
			], { ...stackCss, border: '0', margin: '0', padding: '0' })
		])
	], stackCss)
];
