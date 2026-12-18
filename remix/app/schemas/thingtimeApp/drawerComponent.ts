// The Thingtime app's drawer, as a plain Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// app shell draws this inside the drawer panel and the drawer hover popup in
// place of the native drawer body. The shell keeps the panel itself: position,
// width, resizing, the scrim, scroll locking and the popup. A viewer's own
// saved page (pageKey `thingtime-drawer`) replaces the definition here.
//
// Like the navigation templates, every part is an ordinary editable block and
// nothing here reaches app state directly:
//   • it reads `shell.drawer.*` (the viewer's menu, already filtered, ordered
//     and limited by their drawer settings, and the footer's account label);
//   • each control sends a shell command (`$ui` op `command`);
//   • lists the viewer can reorder carry `ttReorder`, which sends
//     `drawer.reorder` with the new order when a held row is dropped;
//   • pieces that stay native are slots (`data-user-shell-slot`): the viewer's
//     own drawer items, the Things editor section, the publication status, the
//     account picture, and each icon (`icon`, so a theme that draws line icons
//     instead of emoji applies here too). A slot's children are what shows
//     outside the app.
//
// The sizes and colours match the native drawer (Nav/Drawer/DrawerContent.tsx
// and drawerRow.ts) so switching the interface does not move anything.
//
// Keep this module free of heavy imports: the shell loads it with the drawer.

import { RAINBOW, el, icon, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_DRAWER_KEY = 'drawer';

/** Add one shell command to any element (a link keeps its href for new-tab clicks). */
const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/** A list whose held rows can be dragged; dropping sends the new order. */
const reorderable = (node: Record<string, unknown>, list: 'top' | 'sections' | 'items', options: { group?: string; handle?: string } = {}): Record<string, unknown> => ({
	...node,
	ttReorder: { action: '$ui', inputs: { op: 'command', name: 'drawer.reorder', list, ...(options.group ? { group: options.group } : {}) }, ...(options.handle ? { handle: options.handle } : {}) }
});

const slot = (name: string, className: string, fallback: Node[] = []): Node => el('div', { className, 'data-user-shell-slot': name }, fallback);

const chevron = (): Node => icon([path('m9 18 6-6-6-6')], 16);
/** An icon by name or emoji. `size` is the native drawer's size for that spot. */
const themedIcon = (className: string, name: string, size: number, fallback = name): Node =>
	el('span', { className, 'aria-hidden': 'true', 'data-user-shell-slot': 'icon', 'data-user-icon': name, 'data-user-icon-size': String(size) }, [fallback]);

const MONO_CAPS = { 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)', 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase', color: 'var(--tt-muted, #9a9aa6)' };
const HOVER = 'var(--tt-surface-hover, #ececee)';
const ALT = 'var(--tt-surface-alt, #f5f5f7)';

const RULES: Rule[] = [
	{ selector: '.ttd-root', declarations: { height: '100%', 'min-height': '0', display: 'flex', 'flex-direction': 'column', background: 'var(--tt-card, #fff)', color: 'var(--tt-ink, #222)', 'font-family': 'var(--tt-font-body, system-ui, sans-serif)', 'font-size': '14px', 'line-height': '1.5' } },
	{ selector: ':where(.ttd-root), :where(.ttd-root *)', declarations: { 'box-sizing': 'border-box' } },
	{ selector: ':where(.ttd-root) button, :where(.ttd-root) a', declarations: { font: 'inherit', color: 'inherit', border: '0', background: 'none', padding: '0', margin: '0', cursor: 'pointer', 'text-decoration': 'none', 'text-align': 'left' } },
	{ selector: '.ttd-root a:hover', declarations: { 'text-decoration': 'none' } },
	{ selector: '.ttd-root button:focus-visible, .ttd-root a:focus-visible', declarations: { outline: '2px solid var(--tt-ink, #222)', 'outline-offset': '-2px' } },
	{ selector: '.ttd-root svg', declarations: { display: 'block', 'flex-shrink': '0' } },

	// Header: the brand link and search. The shell sets --tt-drawer-head-inset
	// when one of its own buttons sits over the panel's top corner.
	{ selector: '.ttd-head', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '8px', padding: '12px 12px 8px calc(16px + var(--tt-drawer-head-inset, 0px))', 'flex-shrink': '0' } },
	{ selector: '.ttd-brand', declarations: { display: 'inline-flex', 'align-items': 'center', gap: '8px', 'margin-left': '-8px', padding: '4px 8px', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-weight': '600', 'white-space': 'nowrap', transition: 'background .15s' } },
	{ selector: '.ttd-brand:hover', declarations: { background: HOVER } },
	{ selector: '.ttd-brand-icon', declarations: { 'font-size': '13px', 'line-height': '1' } },
	{ selector: '.ttd-brand-icon, .ttd-row-icon, .ttd-sub-icon, .ttd-gear-icon', declarations: { display: 'inline-grid', 'place-items': 'center' } },
	{ selector: '.ttd-search', declarations: { width: '30px', height: '30px', display: 'grid', 'place-items': 'center', 'border-radius': 'var(--tt-radius-sm, 8px)', opacity: '0.6', 'flex-shrink': '0', transition: 'background .15s, opacity .15s' } },
	{ selector: '.ttd-search:hover', declarations: { opacity: '1', background: HOVER } },

	{ selector: '.ttd-scroll', declarations: { flex: '1 1 auto', 'min-height': '0', 'overflow-y': 'auto', 'overscroll-behavior-y': 'contain', 'padding-bottom': '8px' } },
	{ selector: '.ttd-list', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '1px', 'padding-top': '4px' } },

	// A top-level row (the native `.tt-drawer-row`).
	{ selector: '.ttd-row', declarations: { display: 'flex', 'align-items': 'center', gap: '8px', width: 'calc(100% - 16px)', margin: '0 8px', padding: '7px 12px', 'border-radius': 'var(--tt-radius-xs, 6px)', transition: 'background .15s' } },
	{ selector: '.ttd-row:hover', declarations: { background: HOVER } },
	{ selector: '.ttd-row[aria-current="true"]', declarations: { background: ALT } },
	{ selector: '.ttd-row[aria-current="true"] .ttd-row-label', declarations: { 'font-weight': '600' } },
	// 13px wide like the native `.tt-drawer-row-icon`; the 16px icon inside overflows it evenly.
	{ selector: '.ttd-row-icon', declarations: { display: 'inline-flex', 'justify-content': 'center', 'align-items': 'center', width: '13px', 'font-size': '13px', 'line-height': '1', 'flex-shrink': '0' } },
	{ selector: '.ttd-row-label', declarations: { 'min-width': '0', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' } },
	{ selector: '.ttd-badge', declarations: { 'margin-left': '6px', padding: '1px 6px', 'border-radius': '999px', background: 'var(--tt-accent, #a855f7)', color: '#fff', 'font-size': '10px', 'font-weight': '700', 'line-height': '14px', 'flex-shrink': '0' } },
	{ selector: '.ttd-ring', declarations: { width: '14px', height: '14px', 'margin-left': '6px', 'border-radius': '50%', border: '2px solid var(--tt-accent, #a855f7)', 'border-top-color': 'transparent', animation: 'spin 0.9s linear infinite', 'flex-shrink': '0' } },

	{ selector: '.ttd-more', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '4px', width: 'calc(100% - 16px)', margin: '1px 8px 0', padding: '5px 12px', 'border-radius': 'var(--tt-radius-xs, 6px)', 'font-size': '12px', opacity: '0.45', transition: 'background .15s, opacity .15s' } },
	{ selector: '.ttd-more:hover', declarations: { opacity: '0.85', background: HOVER } },
	{ selector: '.ttd-chevron', declarations: { display: 'grid', color: 'var(--tt-text, #5a5a66)', transition: 'transform .15s' } },
	{ selector: '[aria-expanded="true"] > .ttd-chevron', declarations: { transform: 'rotate(90deg)' } },

	// Second level: where you are, then the selected section's items by group.
	{ selector: '.ttd-crumbs', declarations: { padding: '20px 20px 4px', ...MONO_CAPS } },
	// As drawn natively: the crumbs are buttons, which do not take the block's
	// capitals, spacing or weight.
	{ selector: '.ttd-crumb, .ttd-back', declarations: { 'text-transform': 'none', 'letter-spacing': 'normal', 'font-weight': '400' } },
	{ selector: '.ttd-crumb:hover, .ttd-back:hover', declarations: { color: 'var(--tt-ink, #222)' } },
	{ selector: '.ttd-back', declarations: { display: 'block', 'margin-top': '6px' } },
	{ selector: '.ttd-sections, .ttd-section, .ttd-items', declarations: { display: 'flex', 'flex-direction': 'column' } },
	{ selector: '.ttd-sections', declarations: { 'row-gap': '1px' } },
	{ selector: '.ttd-group', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '8px', width: 'calc(100% - 16px)', margin: '0 8px', padding: '5px 12px', 'border-radius': 'var(--tt-radius-xs, 6px)', opacity: '0.7', transition: 'background .15s, opacity .15s', ...MONO_CAPS } },
	{ selector: '.ttd-group:hover', declarations: { opacity: '1', background: HOVER } },
	{ selector: '.ttd-sub', declarations: { display: 'flex', 'align-items': 'center' } },
	{ selector: '.ttd-sub-link', declarations: { flex: '1 1 0', 'min-width': '0', display: 'flex', 'align-items': 'center', gap: '8px', margin: '0 8px', padding: '6px 12px', 'border-radius': 'var(--tt-radius-xs, 6px)', 'font-size': '12px', transition: 'background .15s' } },
	{ selector: '.ttd-sub-link:hover', declarations: { background: HOVER } },
	{ selector: '.ttd-sub-link[aria-current="page"]', declarations: { background: ALT, 'font-weight': '600' } },
	{ selector: '.ttd-sub-icon', declarations: { 'font-size': '11px', 'line-height': '1', opacity: '0.85', 'flex-shrink': '0' } },
	{ selector: '.ttd-sub-open', declarations: { padding: '6px 10px', 'margin-right': '8px', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-size': '16px', 'line-height': '1.5', 'flex-shrink': '0', transition: 'background .15s' } },
	{ selector: '.ttd-sub-open:hover', declarations: { background: HOVER } },

	// A held row while it is being dragged (set by the reorder primitive).
	{ selector: '.ttd-root [data-tt-reorder-dragging="true"]', declarations: { background: 'var(--tt-card, #fff)', 'box-shadow': 'var(--tt-shadow-popover, 0 10px 30px rgba(0,0,0,.18))', 'border-radius': 'var(--tt-radius-xs, 6px)' } },

	// Footer: the account, the page-layout Builder toggle and settings.
	{ selector: '.ttd-foot', declarations: { display: 'flex', 'align-items': 'center', gap: '8px', padding: '10px 12px', 'border-top': '1px solid var(--tt-border-light, #f0f0f2)', background: 'var(--tt-card, #fff)', 'flex-shrink': '0', transition: 'background .15s' } },
	{ selector: '.ttd-foot:hover', declarations: { background: HOVER } },
	{ selector: '.ttd-account', declarations: { flex: '1 1 0', 'min-width': '0', display: 'flex', 'align-items': 'center', gap: '8px' } },
	{ selector: '.ttd-avatar', declarations: { width: '28px', height: '28px', 'border-radius': '50%', display: 'grid', 'place-items': 'center', 'flex-shrink': '0', overflow: 'hidden' } },
	{ selector: '.ttd-avatar-initial', declarations: { width: '100%', height: '100%', display: 'grid', 'place-items': 'center', background: `conic-gradient(${RAINBOW})`, color: '#fff', 'font-size': '12px', 'font-weight': '700', 'line-height': '1' } },
	{ selector: '.ttd-name', declarations: { 'min-width': '0', 'font-size': '12px', 'font-weight': '600', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' } },
	{ selector: '.ttd-root[data-user-mobile="true"] .ttd-name', declarations: { display: 'none' } },
	{ selector: '.ttd-builder', declarations: { width: '32px', height: '32px', display: 'grid', 'place-items': 'center', color: 'var(--tt-text, #5a5a66)', 'border-radius': 'var(--tt-radius-sm, 8px)', 'flex-shrink': '0', transition: 'background .15s' } },
	{ selector: '.ttd-builder:hover', declarations: { background: ALT } },
	{ selector: '.ttd-builder[aria-pressed="true"]', declarations: { background: 'var(--tt-ink, #16161a)', color: 'var(--tt-card, #fff)' } },
	{ selector: '.ttd-gear', declarations: { width: '26px', height: '26px', display: 'grid', 'place-items': 'center', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-size': '11px', 'line-height': '1', opacity: '0.4', 'flex-shrink': '0', transition: 'background .15s, opacity .15s' } },
	{ selector: '.ttd-gear:hover', declarations: { opacity: '1', background: ALT } },

	{ selector: '.ttd-root *', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

// One top-level row: the section's icon and name, its unread count (Messages)
// and a ring while Lopu is working.
const topRow = (): Node =>
	act(
		el('a', { href: '{item.href}', className: 'ttd-row', 'aria-current': pressed('item.selected') }, [
			themedIcon('ttd-row-icon', '{item.icon}', 13),
			el('span', { className: 'ttd-row-label' }, ['{item.label}']),
			when('item.hasBadge', el('span', { className: 'ttd-badge' }, ['{item.badge}'])),
			when('item.busy', el('span', { className: 'ttd-ring', role: 'img', 'aria-label': 'Lopu is working' }))
		]),
		'drawer.open-item',
		{ id: '{item.id}' }
	);

// One second-level row: the link, then a button that shows what is inside it.
const subRow = (): Node =>
	el('div', { className: 'ttd-sub' }, [
		act(
			el('a', { href: '{item.href}', className: 'ttd-sub-link', 'aria-current': { ttIf: { arg: 'item.active', then: 'page', else: 'false' } } }, [themedIcon('ttd-sub-icon', '{item.icon}', 11), el('span', { className: 'ttd-row-label' }, ['{item.label}'])]),
			'drawer.open-item',
			{ id: '{item.id}' }
		),
		act(el('button', { type: 'button', className: 'ttd-sub-open', 'aria-label': 'Show what is inside {item.label}', title: 'Show what is inside {item.label}' }, ['›']), 'drawer.select', { id: '{item.id}' })
	]);

// One group of second-level rows. A named group folds from its header, and the
// header is the handle that drags the whole group.
const section = (): Node =>
	el('div', { className: 'ttd-section' }, [
		when(
			'item.grouped',
			act(
				el('button', { type: 'button', className: 'ttd-group', 'aria-expanded': pressed('item.expanded'), title: 'Click to collapse · hold to drag' }, [
					el('span', {}, ['{item.label}']),
					el('span', { className: 'ttd-chevron', 'aria-hidden': 'true' }, [chevron()])
				]),
				'drawer.group.toggle',
				{ key: '{item.key}' }
			)
		),
		when('item.expanded', reorderable(el('div', { className: 'ttd-items' }, [{ ttEach: { arg: 'item.items', keyField: 'id', node: subRow() } }]), 'items', { group: '{item.key}' }))
	]);

export const thingtimeDrawerComponent: ShellComponentDef = {
	key: THINGTIME_DRAWER_KEY,
	name: 'Drawer',
	description: 'The Thingtime drawer: your sections, what is inside the selected one, your own items, and your account, the page-layout Builder and settings at the foot.',
	args: [],
	render: el('tt-style', { keyframes: { spin: { to: { transform: 'rotate(1turn)' } } }, rules: RULES }, [
		el('div', { className: 'ttd-root', 'data-user-variant': '{shell.drawer.variant}', 'data-user-mobile': pressed('shell.mobile') }, [
			el('div', { className: 'ttd-head' }, [
				act(el('a', { href: '/', className: 'ttd-brand' }, [themedIcon('ttd-brand-icon', 'unicorn', 13, '🦄'), el('span', {}, ['Thingtime'])]), 'home.open'),
				act(el('a', { href: '/search', className: 'ttd-search', 'aria-label': 'Search', title: 'Search' }, [icon([el('circle', { cx: 11, cy: 11, r: 7 }), path('m20 20-3.5-3.5')], 15)]), 'search.open')
			]),
			el('div', { className: 'ttd-scroll' }, [
				reorderable(el('nav', { className: 'ttd-list', 'aria-label': 'Sections' }, [{ ttEach: { arg: 'shell.drawer.top', keyField: 'id', node: topRow() } }]), 'top'),
				when(
					'shell.drawer.more.available',
					act(
						el('button', { type: 'button', className: 'ttd-more', 'aria-expanded': pressed('shell.drawer.more.expanded') }, [el('span', {}, ['{shell.drawer.more.label}']), el('span', { className: 'ttd-chevron', 'aria-hidden': 'true' }, [chevron()])]),
						'drawer.more.toggle'
					)
				),
				slot('drawer-status', 'ttd-status'),
				slot('drawer-custom-top', 'ttd-custom'),
				when('shell.drawer.level.visible', [
					el('nav', { className: 'ttd-crumbs', 'aria-label': 'Where you are in the drawer' }, [
						{
							ttEach: {
								arg: 'shell.drawer.level.crumbs',
								keyField: 'id',
								node: el('span', {}, [
									el('span', { 'aria-hidden': 'true' }, ['{item.separator}']),
									act(el('button', { type: 'button', className: 'ttd-crumb', 'aria-current': { ttIf: { arg: 'item.current', then: 'location', else: 'false' } } }, ['{item.label}']), 'drawer.select', { id: '{item.id}' })
								])
							}
						},
						when('shell.drawer.level.nested', act(el('button', { type: 'button', className: 'ttd-back' }, ['← Back']), 'drawer.select', { id: '{shell.drawer.level.backId}' }))
					]),
					reorderable(el('div', { className: 'ttd-sections' }, [{ ttEach: { arg: 'shell.drawer.sections', keyField: 'key', node: section() } }]), 'sections', { handle: '.ttd-group' }),
					slot('drawer-custom-level', 'ttd-custom'),
					slot('drawer-editor', 'ttd-editor')
				])
			]),
			el('div', { className: 'ttd-foot' }, [
				act(
					el('a', { href: '{shell.drawer.account.href}', className: 'ttd-account', 'aria-label': '{shell.drawer.account.label}' }, [
						el('span', { className: 'ttd-avatar', 'data-user-shell-slot': 'account-avatar' }, [el('span', { className: 'ttd-avatar-initial', 'aria-hidden': 'true' }, ['{shell.account.initial}'])]),
						el('span', { className: 'ttd-name' }, ['{shell.drawer.account.label}'])
					]),
					'account.open'
				),
				when(
					'shell.drawer.builder.available',
					act(
						el('button', { type: 'button', className: 'ttd-builder', 'aria-label': 'Builder on current page', title: 'Builder on current page', 'aria-pressed': pressed('shell.drawer.builder.active') }, [
							icon([el('rect', { x: 14, y: 3, width: 7, height: 7, rx: 1 }), path('M10 21V8a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1H3')], 16)
						]),
						'page-builder.toggle'
					)
				),
				act(el('a', { href: '/settings', className: 'ttd-gear', 'aria-label': 'Settings', title: 'Settings' }, [themedIcon('ttd-gear-icon', 'gear', 11, '⚙️')]), 'settings.open')
			])
		])
	])
};
