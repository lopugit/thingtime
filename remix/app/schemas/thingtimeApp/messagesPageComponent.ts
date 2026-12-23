// The Thingtime app's Messages page (/messages), as a plain Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// Messenger draws this in place of its native layout. The page keeps loading,
// polling, deep links (?chat=, ?view=requests) and its modals; a viewer's own
// saved page (pageKey `thingtime-messages`) replaces the definition here.
//
// Like the feed, every part is an ordinary editable block and nothing here
// reaches app state directly:
//   • it reads `shell.messages.*` (Spaces or Chats, which columns show, the
//     empty message, and which parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the Show Lopu chats
//     switch, the people search box and its results, a person's photo, the
//     Spaces menus (＋, ⚙️ and each section's ⋯), and the open conversation or
//     message requests;
//   • the Chats list is blocks: its title, New group, Message requests, and a
//     row template (`ttEach` over `shell.messages.chats.rows`) drawing each
//     conversation's avatar, name, time, preview and unread dot;
//   • the Spaces list is blocks too: the community switcher, the community's
//     name, each section (a row template whose channels are a row template
//     inside it), Add channel, the no-communities message and the direct
//     messages. A channel row opens its native Rename menu on right-click
//     (`data-user-shell-menu`).
//
// The sizes and colours match the native page (Messenger/MessengerPage.tsx and
// Chakra's Button) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: Messages loads it in Builder mode.

import { el, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_MESSAGES_PAGE_KEY = 'messages';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/**
 * A native part, shown only when it has something to show. Its label shows in
 * the Builder, where the part itself does not draw, so it stays selectable.
 */
const slot = (part: string, name: string, label: string): Node => when(`shell.messages.has.${part}`, el('div', { className: 'ttm-part', 'data-user-shell-slot': name }, [el('p', { className: 'ttm-placeholder' }, [label])]));

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const LINE = '1px solid var(--tt-border-light, #f3f3f5)';
const PILL = 'var(--tt-radius-pill, 999px)';
const SURFACE_ALT = 'var(--tt-surface-alt, #f2f2f5)';
const SURFACE_HOVER = 'var(--tt-surface-hover, #f7f7f9)';
const ACCENT = 'var(--tt-accent, #a855f7)';
const FAINT = 'var(--tt-faint, #b9b9c3)';
const RAINBOW = 'var(--tt-gradient-rainbow, linear-gradient(135deg, #f59e0b, #ec4899, #8b5cf6))';
// Chakra's md breakpoint (48em): the two-pane split.
const MD = 768;

const RULES: Rule[] = [
	// The page: below the navbar, full height, centred up to 1400px.
	{ selector: '.ttm-page', declarations: { display: 'flex', 'flex-direction': 'column', height: '100dvh', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))', 'max-width': '1400px', 'margin-inline': 'auto', width: '100%' } },
	// The card holding the list and the conversation; a floating card from md.
	{ selector: '.ttm-card', declarations: { display: 'flex', flex: '1 1 0%', 'min-height': '0', 'margin-top': '0', overflow: 'hidden', background: CARD } },
	{ selector: '.ttm-card', minWidth: MD, declarations: { 'box-shadow': 'var(--tt-shadow-card)', 'border-radius': 'var(--tt-radius-lg, 16px)', margin: '12px' } },
	{ selector: '.ttm-part', declarations: { display: 'contents' } },
	{ selector: '.ttm-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },

	// The list column: full width on a phone; 340px for Chats, 300px for Spaces from md.
	{ selector: '.ttm-list', declarations: { display: 'flex', 'flex-direction': 'column', width: '100%', 'flex-shrink': '0', 'min-height': '0' } },
	{ selector: '.ttm-list', minWidth: MD, declarations: { width: '340px', 'border-right': LINE } },
	{ selector: '.ttm-list[data-user-mode="slack"]', minWidth: MD, declarations: { width: '300px' } },
	// The switch centred, ✦ AI at the right edge (authored CSS cannot use position: absolute).
	{ selector: '.ttm-header', declarations: { display: 'grid', 'grid-template-columns': '1fr auto 1fr', 'align-items': 'center', padding: '8px', 'border-bottom': LINE } },
	{ selector: '.ttm-lopu', declarations: { 'padding-inline': '12px', 'padding-block': '8px', 'border-bottom': LINE } },
	// Chats or Spaces fills it (the editor shows both, sharing the height).
	{ selector: '.ttm-list-body', declarations: { flex: '1 1 0%', 'min-height': '0', display: 'flex', 'flex-direction': 'column' } },

	// Chakra Button, size xs, ghost.
	{ selector: '.ttm-button', declarations: { display: 'inline-flex', appearance: 'none', 'align-items': 'center', 'justify-content': 'center', 'user-select': 'none', position: 'relative', 'white-space': 'nowrap', 'vertical-align': 'middle', outline: '2px solid transparent', 'outline-offset': '2px', 'line-height': '1.2', 'border-radius': PILL, 'font-weight': '600', 'transition-property': 'background-color, border-color, color, fill, stroke, opacity, box-shadow, transform', 'transition-duration': '200ms', height: '24px', 'min-width': '24px', 'font-size': '12px', 'padding-inline': '8px', 'padding-block': '0', margin: '0', border: '0', 'font-family': 'inherit', background: 'transparent', color: TEXT, cursor: 'pointer' } },
	{ selector: '.ttm-button:hover', declarations: { background: WASH } },
	{ selector: '.ttm-button:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttm-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// Spaces / Chats: a pill with the current one raised.
	{ selector: '.ttm-modes', declarations: { display: 'flex', 'grid-column': '2', background: 'var(--tt-surface-alt, #f2f2f5)', 'border-radius': PILL, padding: '3px', gap: '0', 'flex-shrink': '0' } },
	{ selector: '.ttm-mode', declarations: { 'font-weight': '700', color: MUTED, background: 'transparent', 'box-shadow': 'none' } },
	{ selector: '.ttm-mode[aria-pressed="true"]', declarations: { color: INK, background: CARD, 'box-shadow': 'var(--tt-shadow-card, 0 1px 4px rgba(0,0,0,0.08))' } },
	{ selector: '.ttm-mode:hover', declarations: { background: WASH } },
	{ selector: '.ttm-mode:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttm-ai', declarations: { 'grid-column': '3', 'justify-self': 'end' } },

	// The Chats list (Messenger/InboxSidebar.tsx): the title and search, then the rows.
	{ selector: '.ttm-chats', declarations: { display: 'flex', 'flex-direction': 'column', flex: '1 1 0%', 'min-height': '0' } },
	{ selector: '.ttm-chats-head', declarations: { display: 'flex', 'flex-direction': 'column', gap: '8px', padding: '12px 12px 8px' } },
	{ selector: '.ttm-chats-title-row', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between' } },
	{ selector: '.ttm-chats-title', declarations: { margin: '0', 'font-weight': '800', 'font-size': '16px' } },
	// Chakra Button, size sm, ghost.
	{ selector: '.ttm-button-sm', declarations: { height: '32px', 'min-width': '32px', 'font-size': '14px', 'padding-inline': '12px', 'border-radius': 'var(--tt-radius-sm, 8px)' } },
	{ selector: '.ttm-chats-scroll', declarations: { flex: '1 1 0%', 'overflow-y': 'auto', padding: '0 8px 8px' } },
	{ selector: '.ttm-chats-empty', declarations: { margin: '0', padding: '16px', color: MUTED, 'font-size': '13px', 'text-align': 'center', 'white-space': 'normal' } },
	// One row: Message requests or a conversation.
	{ selector: '.ttm-chat', declarations: { display: 'flex', 'align-items': 'center', gap: '8px', width: '100%', 'min-width': '0', margin: '0', padding: '8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-md, 10px)', background: 'transparent', color: 'inherit', font: 'inherit', 'text-align': 'left', cursor: 'pointer' } },
	{ selector: '.ttm-chat[aria-current="true"]', declarations: { background: SURFACE_ALT } },
	{ selector: '.ttm-chat:hover', declarations: { background: SURFACE_HOVER } },
	// The avatar: a brand or empty disc, one person, or two people overlapping.
	{ selector: '.ttm-face', declarations: { display: 'grid', width: '42px', height: '42px', 'flex-shrink': '0' } },
	{ selector: '.ttm-disc', declarations: { 'grid-area': '1 / 1', display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '42px', height: '42px', 'border-radius': '9999px', background: SURFACE_ALT, 'font-size': '18px' } },
	{ selector: '.ttm-disc-source', declarations: { color: 'white', 'font-size': '20px', 'font-weight': '700' } },
	{ selector: '.ttm-disc-lopu', declarations: { background: RAINBOW } },
	{ selector: '.ttm-disc-chatgpt', declarations: { background: '#17171c' } },
	{ selector: '.ttm-disc-claude', declarations: { background: '#d97757' } },
	{ selector: '.ttm-person', declarations: { 'grid-area': '1 / 1', display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '42px', height: '42px', 'border-radius': '9999px', overflow: 'hidden', background: RAINBOW, color: 'white', 'font-weight': '700', 'font-size': '18px' } },
	{ selector: '.ttm-person-photo', declarations: { background: 'transparent' } },
	{ selector: '.ttm-person-small', declarations: { width: '30px', height: '30px', 'font-size': '13px' } },
	{ selector: '.ttm-person-second', declarations: { 'align-self': 'end', 'justify-self': 'end', border: '2px solid var(--tt-card, #ffffff)' } },
	// The name and time, then the preview and the unread dot.
	{ selector: '.ttm-chat-text', declarations: { flex: '1 1 0%', 'min-width': '0' } },
	{ selector: '.ttm-chat-top', declarations: { display: 'flex', 'align-items': 'baseline', gap: '8px' } },
	// A name, then its badges: the name gives way first (Badges/UserBadges.tsx NameWithSlot).
	{ selector: '.ttm-who', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '6px', flex: '1 1 0%', 'min-width': '0' } },
	{ selector: '.ttm-chat-name', declarations: { flex: '0 1000000 auto', 'min-width': '3ch', margin: '0', 'font-size': '13.5px', 'font-weight': '600', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' } },
	{ selector: '.ttm-chat-time', declarations: { margin: '0', color: FAINT, 'font-size': '10px', 'flex-shrink': '0' } },
	{ selector: '.ttm-chat-bottom', declarations: { display: 'flex', 'align-items': 'center', gap: '4px' } },
	{ selector: '.ttm-chat-preview', declarations: { flex: '1 1 0%', margin: '0', color: MUTED, 'font-size': '12px', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' } },
	{ selector: '.ttm-chat-unread .ttm-chat-name', declarations: { 'font-weight': '800' } },
	{ selector: '.ttm-chat-unread .ttm-chat-preview', declarations: { color: 'var(--tt-ink, #17171c)', 'font-weight': '600' } },
	{ selector: '.ttm-chat-dot', declarations: { width: '8px', height: '8px', 'border-radius': '9999px', background: ACCENT, 'flex-shrink': '0' } },
	{ selector: '.ttm-requests', declarations: { flex: '1 1 0%', margin: '0', 'font-size': '13.5px', 'font-weight': '600' } },
	{ selector: '.ttm-count', declarations: { margin: '0', padding: '1px 6px', 'border-radius': PILL, background: ACCENT, color: 'white', 'font-size': '10px', 'font-weight': '700' } },

	// The Spaces list (Messenger/SlackSidebar.tsx): the community switcher, then the community and its direct messages.
	{ selector: '.ttm-spaces', declarations: { display: 'flex', 'flex-direction': 'column', flex: '1 1 0%', 'min-height': '0' } },
	{ selector: '.ttm-rail', declarations: { display: 'flex', 'align-items': 'center', gap: '4px', padding: '8px', 'border-bottom': LINE, 'overflow-x': 'auto' } },
	{ selector: '.ttm-community', declarations: { 'border-radius': 'var(--tt-radius-md, 10px)', 'font-weight': '700', 'font-size': '12px', 'flex-shrink': '0', background: SURFACE_ALT } },
	{ selector: '.ttm-community[aria-pressed="true"]', declarations: { background: 'var(--tt-accent-tint, #f3e8ff)', 'box-shadow': 'inset 0 0 0 1.5px var(--tt-accent, #a855f7)' } },
	{ selector: '.ttm-community:hover', declarations: { background: WASH } },
	{ selector: '.ttm-community:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttm-spaces-scroll', declarations: { flex: '1 1 0%', 'overflow-y': 'auto', padding: '8px' } },
	{ selector: '.ttm-space-head', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'padding-inline': '4px', 'margin-bottom': '4px' } },
	{ selector: '.ttm-space-title', declarations: { margin: '0', 'font-weight': '800', 'font-size': '14px', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' } },
	// A section: its folding title (with ⋯ for an admin), then its channels.
	{ selector: '.ttm-section', declarations: { 'margin-bottom': '8px' } },
	{ selector: '.ttm-section-head', declarations: { display: 'flex', 'align-items': 'center', 'padding-inline': '4px' } },
	{ selector: '.ttm-section-toggle', declarations: { color: MUTED, 'font-size': '11px', 'font-weight': '700', 'text-transform': 'uppercase', 'letter-spacing': '0.04em', 'padding-inline': '4px' } },
	{ selector: '.ttm-chevron-box', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0', 'margin-inline-start': '0.5rem' } },
	{ selector: '.ttm-chevron-open', declarations: { transform: 'rotate(90deg)' } },
	// One channel or direct message.
	{ selector: '.ttm-space-row', declarations: { display: 'flex', 'align-items': 'center', gap: '8px', width: '100%', 'min-width': '0', margin: '0', padding: '5px 8px', 'border-width': '0', 'border-radius': 'var(--tt-radius-md, 10px)', background: 'transparent', font: 'inherit', 'font-size': '13.5px', 'font-weight': '500', color: 'var(--tt-text, #3f3f46)', 'text-align': 'left', cursor: 'pointer' } },
	{ selector: '.ttm-space-row[aria-current="true"]', declarations: { background: SURFACE_ALT } },
	{ selector: '.ttm-space-row:hover', declarations: { background: SURFACE_HOVER } },
	{ selector: '.ttm-space-row-unread', declarations: { 'font-weight': '700', color: 'var(--tt-ink, #17171c)' } },
	{ selector: '.ttm-space-name', declarations: { flex: '0 1000000 auto', 'min-width': '3ch', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' } },
	{ selector: '.ttm-space-hash', declarations: { color: MUTED, 'margin-right': '4px' } },
	{ selector: '.ttm-space-badge', declarations: { background: ACCENT, color: 'white', 'font-size': '10px', 'font-weight': '700', 'border-radius': PILL, 'padding-inline': '6px', 'padding-block': '1px', 'flex-shrink': '0' } },
	{ selector: '.ttm-quiet', declarations: { color: MUTED } },
	// No communities yet.
	{ selector: '.ttm-spaces-empty', declarations: { padding: '12px', 'font-size': '13px', color: MUTED, 'white-space': 'normal' } },
	{ selector: '.ttm-spaces-empty-text', declarations: { margin: '0' } },
	{ selector: '.ttm-spaces-empty-actions', declarations: { display: 'flex', 'flex-direction': 'column', gap: '8px', 'margin-top': '12px' } },
	// Chakra Button, size sm: Create (accent, dimmed on hover and press) and Join (the theme's outline is a wash).
	{ selector: '.ttm-button-solid', declarations: { background: ACCENT, color: 'white' } },
	{ selector: '.ttm-button-solid:hover', declarations: { background: ACCENT, opacity: '0.9' } },
	{ selector: '.ttm-button-solid:active', declarations: { background: ACCENT, opacity: '0.75' } },
	{ selector: '.ttm-button-outline', declarations: { background: WASH, color: INK } },
	{ selector: '.ttm-button-outline:hover', declarations: { background: WASH_HOVER } },
	{ selector: '.ttm-button-outline:active', declarations: { background: WASH_HOVER } },
	// Direct messages.
	{ selector: '.ttm-dms', declarations: { 'margin-top': '12px' } },
	{ selector: '.ttm-dms-head', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'padding-inline': '4px' } },
	{ selector: '.ttm-dms-title', declarations: { margin: '0', 'font-size': '11px', 'font-weight': '700', 'text-transform': 'uppercase', 'letter-spacing': '0.04em', color: MUTED } },

	// The conversation column, and its message when nothing is open.
	{ selector: '.ttm-main', declarations: { flex: '1 1 0%', 'min-width': '0', position: 'relative' } },
	{ selector: '.ttm-empty', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', height: '100%', color: MUTED, 'font-size': '14px', 'padding-inline': '32px' } },
	{ selector: '.ttm-empty-text', declarations: { 'text-align': 'center', 'white-space': 'normal' } },
	{ selector: '.ttm-empty-icon', declarations: { 'font-size': '40px', 'margin-bottom': '8px' } },
	{ selector: '.ttm-button', reducedMotion: true, declarations: { transition: 'none' } }
];

const mode = (id: 'slack' | 'messenger', label: string): Node =>
	act(
		el('button', { type: 'button', className: 'ttm-button ttm-mode', 'aria-pressed': { ttIf: { arg: 'shell.messages.mode', equals: id, then: 'true', else: 'false' } } }, [label]),
		'messages.mode',
		{ mode: id }
	);

/** A keyed native part inside a row (a person's photo); its label shows in the Builder. */
const rowSlot = (name: string, key: string, label: string): Node =>
	el('div', { className: 'ttm-part', 'data-user-shell-slot': name, 'data-user-shell-key': key }, [el('p', { className: 'ttm-placeholder' }, [label])]);

/** A name with the other person's badges after it, in a direct message. */
const who = (name: Node): Node => el('span', { className: 'ttm-who' }, [name, when('item.personId', rowSlot('messages-chat-badges', '{item.id}', '✨ Badges'))]);

/** One person in a conversation's avatar: their photo (native, with its crop) or their letter. */
const person = (which: 'first' | 'second', className: string): Node =>
	when(
		`item.${which}Photo`,
		el('div', { className: `${className} ttm-person-photo` }, [rowSlot('messages-chat-photo', which === 'first' ? '{item.id}~1' : '{item.id}~2', '📷')]),
		when(`item.${which}Letter`, el('div', { className }, [`{item.${which}Letter}`]))
	);

const chatRow = (): Node =>
	act(
		el(
			'button',
			{
				type: 'button',
				className: { ttIf: { arg: 'item.unread', then: 'ttm-chat ttm-chat-unread', else: 'ttm-chat' } },
				'aria-current': pressed('item.active')
			},
			[
				el('div', { className: 'ttm-face' }, [
					{ ttIf: { arg: 'item.avatar', equals: 'source', then: el('div', { className: 'ttm-disc ttm-disc-source ttm-disc-{item.source}', title: '{item.sourceLabel}' }, ['{item.glyph}']) } },
					{ ttIf: { arg: 'item.avatar', equals: 'none', then: el('div', { className: 'ttm-disc' }, ['{item.glyph}']) } },
					{ ttIf: { arg: 'item.avatar', equals: 'one', then: person('first', 'ttm-person') } },
					{ ttIf: { arg: 'item.avatar', equals: 'two', then: [person('first', 'ttm-person ttm-person-small'), person('second', 'ttm-person ttm-person-small ttm-person-second')] } }
				]),
				el('div', { className: 'ttm-chat-text' }, [
					el('div', { className: 'ttm-chat-top' }, [who(el('p', { className: 'ttm-chat-name' }, ['{item.name}'])), when('item.time', el('p', { className: 'ttm-chat-time' }, ['{item.time}']))]),
					el('div', { className: 'ttm-chat-bottom' }, [
						el('p', { className: 'ttm-chat-preview' }, [when('item.muted', el('span', { className: 'ttm-chat-muted' }, ['🔕 '])), '{item.preview}']),
						when('item.unread', el('span', { className: 'ttm-chat-dot', 'aria-hidden': 'true' }))
					])
				])
			]
		),
		'messages.open',
		{ id: '{item.id}' }
	);

const chatsList: Node = el('div', { className: 'ttm-chats' }, [
	el('div', { className: 'ttm-chats-head' }, [
		el('div', { className: 'ttm-chats-title-row' }, [
			el('p', { className: 'ttm-chats-title' }, ['Chats']),
			act(el('button', { type: 'button', className: 'ttm-button ttm-button-sm', title: 'New group' }, ['👥➕']), 'messages.new-group')
		]),
		slot('search', 'messages-search', 'Search people to message')
	]),
	slot('results', 'messages-search-results', 'People found'),
	el('div', { className: 'ttm-chats-scroll' }, [
		act(
			el('button', { type: 'button', className: 'ttm-chat' }, [
				el('div', { className: 'ttm-disc' }, ['💌']),
				el('p', { className: 'ttm-requests' }, ['Message requests']),
				when('shell.messages.chats.requests', el('p', { className: 'ttm-count' }, ['{shell.messages.chats.requests}']))
			]),
			'messages.requests'
		),
		{ ttEach: { arg: 'shell.messages.chats.rows', keyField: 'id', node: chatRow() } },
		when('shell.messages.chats.empty', el('p', { className: 'ttm-chats-empty' }, ['No conversations yet — search for someone above to start one 💬']))
	])
]);

/** A channel or direct message; `menu` names its right-click menu. */
const spaceRow = (menu?: string): Node =>
	act(
		el(
			'button',
			{
				type: 'button',
				className: { ttIf: { arg: 'item.unread', then: 'ttm-space-row ttm-space-row-unread', else: 'ttm-space-row' } },
				'aria-current': pressed('item.active'),
				...(menu ? { 'data-user-shell-menu': menu, 'data-user-shell-key': '{item.id}' } : {})
			},
			[
				who(el('span', { className: 'ttm-space-name' }, [when('item.prefix', el('span', { className: 'ttm-space-hash' }, ['{item.prefix}'])), '{item.name}'])),
				when('item.unread', el('span', { className: 'ttm-space-badge' }, ['{item.unread}']))
			]
		),
		'messages.open',
		{ id: '{item.id}' }
	);

const chevron: Node = el(
	'svg',
	{ width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className: { ttIf: { arg: 'item.open', then: 'ttm-chevron ttm-chevron-open', else: 'ttm-chevron' } } },
	[el('path', { d: 'm9 18 6-6-6-6' })]
);

const section: Node = el('div', { className: 'ttm-section' }, [
	el('div', { className: 'ttm-section-head' }, [
		act(el('button', { type: 'button', className: 'ttm-button ttm-section-toggle', 'aria-expanded': pressed('item.open') }, ['{item.name}', el('span', { className: 'ttm-chevron-box' }, [chevron])]), 'messages.section', { id: '{item.id}' }),
		when('item.menu', rowSlot('messages-section-menu', '{item.id}', '⋯'))
	]),
	when('item.open', { ttEach: { arg: 'item.channels', keyField: 'id', node: spaceRow('messages-channel') } })
]);

const spacesList: Node = el('div', { className: 'ttm-spaces' }, [
	el('div', { className: 'ttm-rail' }, [
		{
			ttEach: {
				arg: 'shell.messages.spaces.communities',
				keyField: 'id',
				node: act(el('button', { type: 'button', className: 'ttm-button ttm-button-sm ttm-community', title: '{item.name}', 'aria-pressed': pressed('item.active') }, ['{item.initials}']), 'messages.community', { id: '{item.id}' })
			}
		},
		slot('spacesAdd', 'messages-spaces-add', '＋')
	]),
	el('div', { className: 'ttm-spaces-scroll' }, [
		when('shell.messages.spaces.community.visible', [
			el('div', { className: 'ttm-space-head' }, [el('p', { className: 'ttm-space-title' }, ['{shell.messages.spaces.community.name}']), slot('spaceSettings', 'messages-space-settings', '⚙️')]),
			{ ttEach: { arg: 'shell.messages.spaces.sections', keyField: 'id', node: section } },
			when('shell.messages.spaces.community.addChannel', act(el('button', { type: 'button', className: 'ttm-button ttm-quiet' }, ['➕ Add channel']), 'messages.add-channel'))
		]),
		when(
			'shell.messages.spaces.empty',
			el('div', { className: 'ttm-spaces-empty' }, [
				el('p', { className: 'ttm-spaces-empty-text' }, ['No communities yet. Create one to unlock channels, sections, invites and custom emojis ✨']),
				el('div', { className: 'ttm-spaces-empty-actions' }, [
					act(el('button', { type: 'button', className: 'ttm-button ttm-button-sm ttm-button-solid' }, ['Create a community']), 'messages.create-community'),
					act(el('button', { type: 'button', className: 'ttm-button ttm-button-sm ttm-button-outline' }, ['Join with invite code']), 'messages.join-community')
				])
			])
		),
		el('div', { className: 'ttm-dms' }, [
			el('div', { className: 'ttm-dms-head' }, [el('p', { className: 'ttm-dms-title' }, ['Direct messages']), act(el('button', { type: 'button', className: 'ttm-button ttm-quiet', title: 'New message' }, ['➕']), 'messages.new-dm')]),
			{ ttEach: { arg: 'shell.messages.spaces.dms', keyField: 'id', node: spaceRow() } }
		])
	])
]);

const listColumn: Node = when(
	'shell.messages.show.list',
	el('div', { className: 'ttm-list', 'data-user-mode': '{shell.messages.mode}' }, [
		el('div', { className: 'ttm-header' }, [
			el('div', { className: 'ttm-modes', role: 'group', 'aria-label': 'Spaces or Chats' }, [mode('slack', '🏛️ Spaces'), mode('messenger', '💬 Chats')]),
			act(el('button', { type: 'button', className: 'ttm-button ttm-ai', 'aria-label': 'Connect AI apps', title: 'Connect ChatGPT and Claude' }, ['✦ AI']), 'messages.ai')
		]),
		el('div', { className: 'ttm-lopu' }, [slot('lopuToggle', 'messages-lopu-toggle', 'Show Lopu chats')]),
		el('div', { className: 'ttm-list-body' }, [
			when('shell.messages.show.chats', chatsList),
			when('shell.messages.show.spaces', spacesList)
		])
	])
);

const mainColumn: Node = when(
	'shell.messages.show.conversation',
	el('div', { className: 'ttm-main' }, [
		slot('conversation', 'messages-conversation', 'Conversation'),
		when(
			'shell.messages.empty.visible',
			el('div', { className: 'ttm-empty' }, [el('div', { className: 'ttm-empty-text' }, [el('div', { className: 'ttm-empty-icon' }, ['{shell.messages.empty.icon}']), el('div', { className: 'ttm-empty-message' }, ['{shell.messages.empty.text}'])])])
		)
	])
);

export const thingtimeMessagesPageComponent: ShellComponentDef = {
	key: THINGTIME_MESSAGES_PAGE_KEY,
	name: 'Messages page',
	description: 'Messages: Spaces and Chats, the list and the open conversation. Each column, the Spaces / Chats switch, the Chats list with each conversation row, the Spaces list with each community, section, channel and direct message, and the empty message are editable blocks; the search box, the Spaces menus and conversations stay native.',
	args: [],
	render: el('tt-style', { rules: RULES }, [el('div', { className: 'ttm-page' }, [el('div', { className: 'ttm-card' }, [listColumn, mainColumn])])])
};
