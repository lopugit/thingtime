// The Thingtime app's notification history (/notifications), as a plain
// Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// page draws this in place of its native layout. The page keeps loading,
// caching, filters in the URL, paging and marking read; a viewer's own saved
// page (pageKey `thingtime-notifications`) replaces the definition here.
//
// Like the other app pages, every part is an ordinary editable block and
// nothing here reaches app state directly:
//   • it reads `shell.notificationsPage.*` (the chosen filters, the summary,
//     the messages and which parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the search box, the
//     type menu and the two day fields;
//   • each notification is a row template: `ttEach` over
//     `shell.notificationsPage.rows` (Notifications/notificationRowFields.ts)
//     draws the avatar, type emoji, headline, detail, picture, time, category
//     and Unread as their own blocks. Clicking a row sends `notifications.open`
//     with its id. Only a rich-text body stays native, in the
//     `notifications-row-body` slot keyed by `data-user-shell-key`. Pages saved
//     before the template keep their whole-row `notifications-row` slot.
//
// The sizes and colours match the native page (Notifications/NotificationsPage.tsx,
// Layout/PageShell.tsx and Chakra's Button) so switching the interface moves
// nothing.
//
// Keep this module free of heavy imports: the page loads it in Builder mode.

import { QUIET, quietStateRules } from '~/theme/quiet';
import { el, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_NOTIFICATIONS_PAGE_KEY = 'notifications';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/**
 * A native part, shown only when it has something to show. Its label shows in
 * the Builder, where the part itself does not draw, so it stays selectable.
 */
const slot = (part: string, name: string, label: string): Node => when(`shell.notificationsPage.has.${part}`, el('div', { className: 'ttnt-part', 'data-user-shell-slot': name }, [el('p', { className: 'ttnt-placeholder' }, [label])]));

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const RADIUS = 'var(--tt-radius-lg, 16px)';
const MONO = 'var(--tt-font-mono, ui-monospace, Menlo, monospace)';
const RAINBOW = 'var(--tt-gradient-rainbow, linear-gradient(90deg, #47b5e6, #a555e8, #f34a4a, #ffbc48, #58ca70, #47b5e6))';
// theme/rainbow.ts RAINBOW_TEXT, on PageHeader's loop.
const RAINBOW_TEXT = 'var(--tt-gradient-rainbow-x, linear-gradient(90deg, #f34a4a, #ffbc48, #58ca70, #47b5e6, #a555e8, #f34a4a))';
// Chakra's sm breakpoint (30em).
const SM = 480;

// "Don't show again" under each notification (25 December 2026). The built-in
// row and a copy saved before it (withNotificationsTurnOff) share these.
const TURN_OFF_RULES: Rule[] = [
	// The row holds its own button and "Don't show again", under the text.
	{ selector: '.ttnt-entry', declarations: { width: '100%', 'border-radius': 'var(--tt-radius-md, 12px)' } },
	{ selector: '.ttnt-entry-unread', declarations: { background: WASH } },
	{ selector: '.ttnt-entry:hover', declarations: { background: WASH_HOVER } },
	{ selector: '.ttnt-turn-off', declarations: { ...QUIET.buttonAside, display: 'flex', margin: '-12px 0 0 42px' } },
	...quietStateRules('buttonAside', '.ttnt-turn-off'),
	// The aside's grey is for a card; an unread or hovered row is a wash.
	{ selector: '.ttnt-entry-unread .ttnt-turn-off', declarations: { color: TEXT } },
	{ selector: '.ttnt-entry:hover .ttnt-turn-off', declarations: { color: TEXT } },
	{ selector: '.ttnt-turned-off', declarations: { margin: '-4px 0 0', padding: '0 8px 8px 50px', color: TEXT, 'font-size': '12px' } },
];

const RULES: Rule[] = [
	// Layout/PageShell.tsx at width 760.
	{ selector: '.ttnt-shell', declarations: { display: 'flex', 'justify-content': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))' } },
	{ selector: '.ttnt-column', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '16px', width: '100%', 'max-width': '760px', 'padding-inline': '16px', 'padding-bottom': '48px', 'white-space': 'normal' } },
	{ selector: '.ttnt-part', declarations: { display: 'contents' } },
	{ selector: '.ttnt-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },

	// Layout/PageShell.tsx PageHeader.
	{ selector: '.ttnt-header', declarations: { 'padding-top': '16px' } },
	{ selector: '.ttnt-header', minWidth: SM, declarations: { 'padding-top': '32px' } },
	{ selector: '.ttnt-eyebrow', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } },
	{ selector: '.ttnt-title-row', declarations: { display: 'flex', 'align-items': 'baseline', 'justify-content': 'space-between', 'flex-wrap': 'wrap', 'column-gap': '12px' } },
	{ selector: '.ttnt-title', declarations: { margin: '0', 'font-family': 'var(--chakra-fonts-heading, inherit)', 'font-size': '24px', 'font-weight': '700', 'letter-spacing': '-0.02em', background: RAINBOW_TEXT, 'background-size': 'calc(100px + 200%)', '-webkit-background-clip': 'text', 'background-clip': 'text', '-webkit-text-fill-color': 'transparent', animation: 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)' } },
	{ selector: '.ttnt-subtitle', declarations: { margin: '4px 0 0', 'max-width': '720px', color: TEXT, 'font-size': '14px', 'line-height': '1.6' } },

	// Chakra Button (Providers/Chakra/Components/Button.tsx), sizes xs and sm.
	{ selector: '.ttnt-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '24px', 'min-width': '24px', padding: '0 8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '12px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttnt-sm', declarations: { height: '32px', 'min-width': '32px', padding: '0 12px', 'font-size': '14px' } },
	{ selector: '.ttnt-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	{ selector: '.ttnt-button[aria-disabled="true"]', declarations: { opacity: '0.4', cursor: 'not-allowed', 'box-shadow': 'none' } },
	// outline: the quiet wash, `border: 0px solid` so its colour follows the text.
	{ selector: '.ttnt-quiet', declarations: { 'border-style': 'solid', 'border-color': 'currentColor', background: WASH, color: INK } },
	{ selector: '.ttnt-quiet:hover, .ttnt-quiet:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttnt-quiet[aria-disabled="true"]:hover', declarations: { background: WASH } },
	// ghost: text only.
	{ selector: '.ttnt-ghost', declarations: { background: 'transparent', color: TEXT } },
	{ selector: '.ttnt-ghost:hover', declarations: { background: WASH } },
	{ selector: '.ttnt-ghost:active', declarations: { background: WASH_HOVER } },
	// A chip: solid when chosen, ghost otherwise. Chakra merges its own solid
	// hover (bg ttInk.600, the theme's text colour) with the theme's dimming,
	// so a pressed chip or toggle shows TEXT while hovered and pressed.
	{ selector: '.ttnt-chip', declarations: { background: 'transparent', color: TEXT, opacity: '1' } },
	{ selector: '.ttnt-chip:hover', declarations: { background: WASH } },
	{ selector: '.ttnt-chip:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttnt-chip[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	{ selector: '.ttnt-chip[aria-pressed="true"]:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttnt-chip[aria-pressed="true"]:active', declarations: { background: TEXT, opacity: '0.75' } },
	// A pressed toggle: solid when on, outline otherwise.
	{ selector: '.ttnt-toggle[aria-pressed="true"]', declarations: { background: INK, color: CARD } },
	{ selector: '.ttnt-toggle[aria-pressed="true"]:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttnt-toggle[aria-pressed="true"]:active', declarations: { background: TEXT, opacity: '0.75' } },
	// Chakra's isLoading: the label keeps its width, hidden under a spinner.
	{ selector: '.ttnt-busy', declarations: { display: 'inline-grid', 'place-items': 'center' } },
	{ selector: '.ttnt-busy-label, .ttnt-busy-spinner', declarations: { 'grid-area': '1 / 1' } },
	{ selector: '.ttnt-busy-label', declarations: { opacity: '0' } },
	// Chakra Spinner (ButtonSpinner is 1em; Spinner size sm is 16px).
	{ selector: '.ttnt-spinner', declarations: { display: 'inline-block', width: '1em', height: '1em', 'border-width': '2px', 'border-style': 'solid', 'border-color': 'currentColor', 'border-bottom-color': 'transparent', 'border-left-color': 'transparent', 'border-radius': '99999px', animation: 'spin 0.45s linear infinite' } },

	// The filters card.
	{ selector: '.ttnt-card', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '12px', padding: '12px', 'border-radius': RADIUS, background: CARD } },
	{ selector: '.ttnt-card', minWidth: SM, declarations: { padding: '16px' } },
	{ selector: '.ttnt-chips', declarations: { display: 'flex', 'flex-wrap': 'wrap', 'column-gap': '4px', 'row-gap': '4px' } },
	{ selector: '.ttnt-row', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttnt-label', declarations: { margin: '0', 'flex-shrink': '0', color: MUTED, 'font-size': '12px', 'font-weight': '600' } },

	// The summary line and Mark all read.
	{ selector: '.ttnt-summary', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '4px', 'padding-inline': '4px' } },
	{ selector: '.ttnt-summary-text', declarations: { margin: '0', color: MUTED, 'font-size': '12px' } },
	{ selector: '.ttnt-spacer', declarations: { flex: '1' } },

	// The list.
	{ selector: '.ttnt-list', declarations: { display: 'flex', 'flex-direction': 'column', padding: '8px', 'border-radius': RADIUS, background: CARD, opacity: '1', transition: 'opacity 160ms ease' } },
	{ selector: '.ttnt-dim', declarations: { opacity: '0.6' } },
	{ selector: '.ttnt-error', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', padding: '8px' } },
	{ selector: '.ttnt-error-text', declarations: { margin: '0', color: 'var(--tt-danger, #d6455a)', 'font-size': '12px' } },
	{ selector: '.ttnt-loading', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', padding: '40px 0', color: MUTED, 'font-size': '16px' } },
	{ selector: '.ttnt-empty', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'row-gap': '4px', padding: '48px 0' } },
	{ selector: '.ttnt-empty-icon', declarations: { margin: '0', 'font-size': '24px', 'line-height': '1' } },
	{ selector: '.ttnt-empty-title', declarations: { margin: '0', color: INK, 'font-size': '14px', 'font-weight': '600' } },
	{ selector: '.ttnt-empty-text', declarations: { margin: '0', 'padding-inline': '24px', color: MUTED, 'font-size': '12px', 'text-align': 'center' } },
	{ selector: '.ttnt-empty-clear', declarations: { 'margin-top': '8px' } },
	{ selector: '.ttnt-row-example', declarations: { margin: '0', padding: '8px', color: MUTED, 'font-size': '12px' } },

	// One notification (Notifications/NotificationRow.tsx): unread rows sit on
	// the wash; a read row with nothing to open keeps the default cursor.
	{ selector: '.ttnt-item', declarations: { display: 'flex', 'align-items': 'flex-start', 'column-gap': '10px', width: '100%', margin: '0', padding: '8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-md, 12px)', background: 'transparent', color: 'inherit', font: 'inherit', 'text-align': 'left', 'white-space': 'normal', cursor: 'pointer' } },
	...TURN_OFF_RULES,
	{ selector: '.ttnt-item-quiet', declarations: { cursor: 'default' } },
	// The avatar with the type emoji on its corner (the two share one grid cell).
	{ selector: '.ttnt-face', declarations: { display: 'grid', 'flex-shrink': '0' } },
	{ selector: '.ttnt-avatar', declarations: { 'grid-area': '1 / 1', display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '32px', height: '32px', 'border-radius': '999px', overflow: 'hidden', background: RAINBOW, color: 'white', 'font-family': 'var(--chakra-fonts-heading, inherit)', 'font-weight': '700', 'font-size': '14px' } },
	{ selector: '.ttnt-photo', declarations: { background: WASH } },
	{ selector: '.ttnt-avatar-image', declarations: { display: 'block', width: '100%', height: '100%', 'object-fit': 'cover' } },
	{ selector: '.ttnt-lopu', declarations: { 'grid-area': '1 / 1', display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '32px', height: '32px', padding: '2px', 'border-radius': '9999px', background: RAINBOW } },
	{ selector: '.ttnt-lopu-face', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '100%', height: '100%', 'border-radius': '9999px', background: CARD, 'font-size': '14px', 'line-height': '1' } },
	{ selector: '.ttnt-badge', declarations: { 'grid-area': '1 / 1', 'align-self': 'end', 'justify-self': 'end', margin: '0 -4px -4px 0', 'font-size': '11px', 'line-height': '1' } },
	{ selector: '.ttnt-text', declarations: { flex: '1', 'min-width': '0', 'white-space': 'normal' } },
	{ selector: '.ttnt-headline', declarations: { margin: '0', color: INK, 'font-size': '12px', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttnt-actor', declarations: { 'font-weight': '700' } },
	{ selector: '.ttnt-plain', declarations: { 'font-weight': '600' } },
	{ selector: '.ttnt-rich', declarations: { 'font-size': '12px', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttnt-detail', declarations: { margin: '0', color: MUTED, 'font-size': '12px', 'white-space': 'pre-wrap', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttnt-detail-error', declarations: { color: 'var(--tt-danger, #d6455a)' } },
	{ selector: '.ttnt-picture', declarations: { display: 'block', width: '100%', 'max-width': '300px', height: 'auto', 'margin-top': '8px', 'border-radius': '8px' } },
	{ selector: '.ttnt-meta', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '6px', 'row-gap': '2px', 'margin-top': '2px' } },
	{ selector: '.ttnt-time', declarations: { margin: '0', color: MUTED, 'font-size': '10px' } },
	{ selector: '.ttnt-category', declarations: { margin: '0', padding: '1px 6px', 'border-radius': '999px', background: WASH, color: TEXT, 'font-family': MONO, 'font-size': '9px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } },
	{ selector: '.ttnt-unread', declarations: { margin: '0', color: 'var(--tt-accent, #7c5cff)', 'font-size': '9px', 'font-weight': '700', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } },
	{ selector: '.ttnt-more', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', 'padding-top': '8px', 'padding-bottom': '4px' } },
	{ selector: '.ttnt-footnote', declarations: { margin: '0', 'padding-inline': '4px', color: MUTED, 'font-size': '10px' } },

	// Signed out.
	{ selector: '.ttnt-signed-out', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'row-gap': '8px', padding: '56px 0', 'border-radius': RADIUS, background: CARD } },
	{ selector: '.ttnt-signed-out-text', declarations: { margin: '0', 'padding-inline': '24px', color: MUTED, 'font-size': '14px', 'text-align': 'center' } },
	{ selector: '.ttnt-login', declarations: { color: 'var(--tt-accent, #7c5cff)', 'font-weight': '600', 'text-decoration': 'none' } },
	{ selector: '.ttnt-login:hover', declarations: { 'text-decoration': 'underline' } },

	{ selector: '.ttnt-button, .ttnt-title, .ttnt-spinner, .ttnt-list', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const button = (className: string, label: Node[], command: string, inputs: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}): Record<string, unknown> =>
	act(el('button', { type: 'button', className: `ttnt-button ${className}`, ...attrs }, label), command, inputs);

/** A button that shows a spinner over its label while `busy` is on, like Chakra's isLoading. */
const busyButton = (className: string, label: string, command: string, busy: string, disabled?: string): Node =>
	when(
		busy,
		el('button', { type: 'button', className: `ttnt-button ${className} ttnt-busy`, 'aria-disabled': 'true', 'aria-busy': 'true' }, [el('span', { className: 'ttnt-busy-label' }, [label]), el('span', { className: 'ttnt-spinner ttnt-busy-spinner', 'aria-hidden': 'true' })]),
		button(className, [label], command, {}, disabled ? { 'aria-disabled': pressed(disabled) } : {})
	);

const header = (): Node =>
	el('div', { className: 'ttnt-header' }, [
		el('p', { className: 'ttnt-eyebrow' }, ['Thingtime · everything that reached you 🔔']),
		el('div', { className: 'ttnt-title-row' }, [el('h1', { className: 'ttnt-title' }, ['Notifications 🔔']), button('ttnt-quiet', ['Settings ⚙️'], 'notifications.settings')]),
		el('p', { className: 'ttnt-subtitle' }, [
			"Every notification you've received — social, engagement, feed, and system notes from Lopu. Filter by category or type, search, pick a window, and jump back to what happened."
		])
	]);

const filters = (): Node =>
	el('div', { className: 'ttnt-card' }, [
		el('div', { className: 'ttnt-chips', role: 'group', 'aria-label': 'Category' }, [
			button('ttnt-chip', ['All'], 'notifications.category', { category: 'all' }, { 'aria-pressed': pressed('shell.notificationsPage.allCategories') }),
			{
				ttEach: {
					arg: 'shell.notificationsPage.categories',
					keyField: 'id',
					node: button('ttnt-chip', ['{item.label}'], 'notifications.category', { category: '{item.id}' }, { 'aria-pressed': pressed('item.active'), 'aria-label': '{item.title}' })
				}
			}
		]),
		el('div', { className: 'ttnt-row' }, [
			slot('search', 'notifications-search', 'Search'),
			slot('type', 'notifications-type', 'Type'),
			button('ttnt-sm ttnt-quiet ttnt-toggle', ['Unread only'], 'notifications.unread', {}, { 'aria-pressed': pressed('shell.notificationsPage.unreadOnly') })
		]),
		el('div', { className: 'ttnt-row' }, [
			el('p', { className: 'ttnt-label' }, ['From']),
			slot('since', 'notifications-since', 'From day'),
			el('p', { className: 'ttnt-label' }, ['To']),
			slot('until', 'notifications-until', 'To day'),
			when('shell.notificationsPage.filtered', button('ttnt-ghost', ['Reset filters ✕'], 'notifications.reset'))
		])
	]);

const summary = (): Node =>
	el('div', { className: 'ttnt-summary' }, [
		el('p', { className: 'ttnt-summary-text', 'aria-live': 'polite' }, ['{shell.notificationsPage.summary}']),
		el('div', { className: 'ttnt-spacer' }),
		busyButton('ttnt-quiet', 'Mark all read ✓', 'notifications.read-all', 'shell.notificationsPage.marking', 'shell.notificationsPage.allRead')
	]);

const list = (): Node =>
	el('div', { className: { ttIf: { arg: 'shell.notificationsPage.dimmed', then: 'ttnt-list ttnt-dim', else: 'ttnt-list' } }, 'aria-busy': pressed('shell.notificationsPage.busy') }, [
		when(
			'shell.notificationsPage.error.visible',
			el('div', { className: 'ttnt-error' }, [el('p', { className: 'ttnt-error-text' }, ['{shell.notificationsPage.error.text}']), button('ttnt-quiet', ['Retry'], 'notifications.retry')])
		),
		when('shell.notificationsPage.loading', el('div', { className: 'ttnt-loading' }, [el('span', { className: 'ttnt-spinner', role: 'status', 'aria-label': 'Loading notifications' })])),
		when(
			'shell.notificationsPage.empty.visible',
			el('div', { className: 'ttnt-empty' }, [
				el('p', { className: 'ttnt-empty-icon' }, ['{shell.notificationsPage.empty.icon}']),
				el('p', { className: 'ttnt-empty-title' }, ['{shell.notificationsPage.empty.title}']),
				el('p', { className: 'ttnt-empty-text' }, ['{shell.notificationsPage.empty.text}']),
				when('shell.notificationsPage.filtered', button('ttnt-quiet ttnt-empty-clear', ['Clear filters'], 'notifications.reset'))
			])
		),
		{ ttEach: { arg: 'shell.notificationsPage.rows', keyField: 'id', node: row() } },
		when('shell.notificationsPage.more.visible', el('div', { className: 'ttnt-more' }, [busyButton('ttnt-sm ttnt-quiet', 'Load older', 'notifications.more', 'shell.notificationsPage.more.busy')]))
	]);

// One notification, each field its own block (see notificationRowFields).
const row = (): Node => entry(openRow());

// The row's own button with "Don't show again" under it.
const entry = (open: Node): Node =>
	el('div', { className: 'ttnt-entry ttnt-entry-{item.state}' }, [
		open,
		when('item.canTurnOff', act(el('button', { type: 'button', className: 'ttnt-turn-off', 'aria-label': "Don't show again: {item.label}" }, ["Don't show again"]), 'notifications.turn-off', { id: '{item.id}' })),
		when('item.turnedOff', el('p', { className: 'ttnt-turned-off' }, ['Turned off']))
	]);

const openRow = (): Node =>
	act(
		el('button', { type: 'button', className: 'ttnt-item ttnt-item-{item.state}', 'aria-label': '{item.label}' }, [
			el('div', { className: 'ttnt-face' }, [
				when('item.system', el('div', { className: 'ttnt-lopu', 'aria-label': 'Lopu' }, [el('div', { className: 'ttnt-lopu-face' }, ['🦄'])])),
				when('item.photo', el('div', { className: 'ttnt-avatar ttnt-photo' }, [el('img', { className: 'ttnt-avatar-image', src: '{item.photo}', alt: '' })])),
				when('item.initial', el('div', { className: 'ttnt-avatar' }, ['{item.initial}'])),
				el('div', { className: 'ttnt-badge', 'aria-hidden': 'true' }, ['{item.emoji}'])
			]),
			el('div', { className: 'ttnt-text' }, [
				el('p', { className: 'ttnt-headline' }, [
					when('item.actor', [el('span', { className: 'ttnt-actor' }, ['{item.actor}']), when('item.actorId', el('span', { className: 'ttnt-actor-badges', 'data-user-shell-slot': 'notifications-row-badges', 'data-user-shell-key': '{item.id}' }, [' ✨ Badges'])), ' {item.text}'], el('span', { className: 'ttnt-plain' }, ['{item.text}']))
				]),
				when(
					'item.rich',
					el('div', { className: 'ttnt-rich', 'data-user-shell-slot': 'notifications-row-body', 'data-user-shell-key': '{item.id}' }, [el('p', { className: 'ttnt-row-example' }, ['📝 Rich text'])])
				),
				when('item.detail', el('p', { className: { ttIf: { arg: 'item.error', then: 'ttnt-detail ttnt-detail-error', else: 'ttnt-detail' } } }, ['{item.detail}'])),
				when('item.image', el('img', { className: 'ttnt-picture', src: '{item.image}', alt: 'Thingtime notification illustration' })),
				el('div', { className: 'ttnt-meta' }, [
					el('p', { className: 'ttnt-time', title: '{item.timeTitle}' }, ['{item.time}']),
					el('p', { className: 'ttnt-category' }, ['{item.category}']),
					when('item.unread', el('p', { className: 'ttnt-unread' }, ['Unread']))
				])
			])
		]),
		'notifications.open',
		{ id: '{item.id}' }
	);

const signedOut = (): Node =>
	el('div', { className: 'ttnt-signed-out' }, [
		el('p', { className: 'ttnt-empty-icon' }, ['🔔']),
		el('p', { className: 'ttnt-empty-title' }, ['Your notification history lives here']),
		el('p', { className: 'ttnt-signed-out-text' }, [act(el('a', { href: '/login', className: 'ttnt-login' }, ['Log in']), 'notifications.login'), ' to see everything that has reached you.'])
	]);

export const thingtimeNotificationsPageComponent: ShellComponentDef = {
	key: THINGTIME_NOTIFICATIONS_PAGE_KEY,
	name: 'Notifications page',
	description: 'The Thingtime notification history: the header, filters, summary and messages, with the search box, type menu, day fields and each notification in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttnt-shell' }, [
			el('div', { className: 'ttnt-column' }, [
				header(),
				when(
					'shell.notificationsPage.signedIn',
					[filters(), summary(), list(), el('p', { className: 'ttnt-footnote' }, ['Your history is saved even when push or email is off. Delivery settings never hide or delete these records.'])],
					signedOut()
				)
			])
		])
	])
};

/** What the Builder calls the part that withNotificationsTurnOff adds. */
export const NOTIFICATIONS_TURN_OFF_LABEL = '“Don’t show again” under each notification';

// Any of these in a copy means it has the link, or its owner took the link out
// of a copy that had it: the wrapper and the style rules stay behind.
const TURN_OFF_MARKS = ['notifications.turn-off', 'ttnt-turn-off', 'ttnt-turned-off', 'ttnt-entry', 'item.canTurnOff', 'item.turnedOff'];
const ROWS = 'shell.notificationsPage.rows';

/**
 * A notifications page saved before 25 December 2026 draws each row as the
 * open button alone. This gives its Component's `render` with "Don't show
 * again" added under that button, as the ordinary elements the built-in row
 * has, plus their style rules. Null when there is nothing to add: the copy
 * has the link, its owner removed it, or its rows are not the template's (an
 * older copy draws each row in the native `notifications-row` slot, which has
 * the link already).
 *
 * The saved Thing is not written here. The app draws the result, the Builder
 * opens it, and it is saved only when the owner saves.
 */
export const withNotificationsTurnOff = (render: unknown): Record<string, unknown> | null => {
	if (!render || typeof render !== 'object' || Array.isArray(render)) return null;
	const saved = JSON.stringify(render);
	if (!saved.includes(ROWS) || TURN_OFF_MARKS.some((mark) => saved.includes(mark))) return null;
	const next = JSON.parse(saved) as Record<string, unknown>;
	let added = false;
	const visit = (node: unknown): void => {
		if (Array.isArray(node)) return node.forEach(visit);
		if (!node || typeof node !== 'object') return;
		const each = (node as { ttEach?: { arg?: unknown; node?: unknown } }).ttEach;
		const one = each?.node;
		if (each && each.arg === ROWS && one && typeof one === 'object' && !Array.isArray(one) && JSON.stringify(one).includes('"notifications.open"')) {
			each.node = entry(one as Record<string, unknown>);
			added = true;
			return;
		}
		Object.values(node).forEach(visit);
	};
	visit(next);
	if (!added) return null;
	const props = next.tag === 'tt-style' ? (next.props as { rules?: unknown } | undefined) : undefined;
	if (Array.isArray(props?.rules)) props.rules.push(...(JSON.parse(JSON.stringify(TURN_OFF_RULES)) as Rule[]));
	return next;
};
