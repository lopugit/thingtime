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
//     switch, the Spaces or Chats list, and the open conversation or message
//     requests.
//
// The sizes and colours match the native page (Messenger/MessengerPage.tsx and
// Chakra's Button) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: Messages loads it in Builder mode.

import { el, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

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
	{ selector: '.ttm-list-body', declarations: { flex: '1 1 0%', 'min-height': '0' } },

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

const listColumn: Node = when(
	'shell.messages.show.list',
	el('div', { className: 'ttm-list', 'data-user-mode': '{shell.messages.mode}' }, [
		el('div', { className: 'ttm-header' }, [
			el('div', { className: 'ttm-modes', role: 'group', 'aria-label': 'Spaces or Chats' }, [mode('slack', '🏛️ Spaces'), mode('messenger', '💬 Chats')]),
			act(el('button', { type: 'button', className: 'ttm-button ttm-ai', 'aria-label': 'Connect AI apps', title: 'Connect ChatGPT and Claude' }, ['✦ AI']), 'messages.ai')
		]),
		el('div', { className: 'ttm-lopu' }, [slot('lopuToggle', 'messages-lopu-toggle', 'Show Lopu chats')]),
		el('div', { className: 'ttm-list-body' }, [slot('list', 'messages-list', 'Spaces or Chats list')])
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
	description: 'Messages: Spaces and Chats, the list and the open conversation. Each column, the Spaces / Chats switch and the empty message are editable blocks; the lists and conversations stay native.',
	args: [],
	render: el('tt-style', { rules: RULES }, [el('div', { className: 'ttm-page' }, [el('div', { className: 'ttm-card' }, [listColumn, mainColumn])])])
};
