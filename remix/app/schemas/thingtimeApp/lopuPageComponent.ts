// The Thingtime app's Lopu page in chat mode (/lopu, /lopu/:chatId), as a
// plain Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// page draws this in place of its native layout. The page keeps the chat, the
// conversation in the URL, the sidebar memory and the mobile conversations
// sheet; voice mode (/lopu/voice) keeps its native layout. A viewer's own saved
// page (pageKey `thingtime-lopu`) replaces the definition here.
//
// Like the other app pages, every part is an ordinary editable block and
// nothing here reaches app state directly:
//   • it reads `shell.lopuPage.*` (signed in, the status line, where Chat and
//     Voice go, whether the conversations column shows) and `shell.mobile`;
//   • each control sends a shell command (`$ui` op `command`);
//   • the live parts are slots (`data-user-shell-slot`): the conversations list
//     and the chat itself (thread, composer, model and attachment pickers,
//     streaming state).
// The 🦄 avatar is blocks too (a rainbow ring around a card disc), so it can be
// restyled or swapped for another emoji.
//
// On a phone the page fills the visual viewport, which shrinks while the
// keyboard is open: the native page sets --tt-lopu-page-height and
// --tt-lopu-page-bottom for it, and the rules below fall back to 100dvh.
//
// The sizes and colours match the native page (Lopu/LopuPage.tsx,
// Lopu/lopuTheme.ts, Layout/PageShell.tsx and Chakra's Button) so switching the
// interface moves nothing.
//
// Keep this module free of heavy imports: the page loads it in Builder mode.

import { el, path, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_LOPU_PAGE_KEY = 'lopu';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/**
 * A native part, shown only when it has something to show. Its label shows in
 * the Builder, where the part itself does not draw, so it stays selectable.
 */
const slot = (part: string, name: string, label: string): Node => when(`shell.lopuPage.has.${part}`, el('div', { className: 'ttlp-part', 'data-user-shell-slot': name }, [el('p', { className: 'ttlp-placeholder' }, [label])]));

// Lopu/lopuTheme.ts LOPU_UI.
const INK = 'var(--tt-ink, #18181b)';
const MUTED = 'var(--tt-muted, #71717a)';
const FAINT = 'var(--tt-faint, #a1a1aa)';
const CARD = 'var(--tt-card, #ffffff)';
const SURFACE_ALT = 'var(--tt-surface-alt, #f4f4f5)';
const SURFACE_HOVER = 'var(--tt-surface-hover, #ededf0)';
const SHADOW_CARD = 'var(--tt-shadow-card, 0 1px 2px rgba(24, 24, 27, 0.04), 0 8px 24px rgba(24, 24, 27, 0.06))';
const RADIUS_XL = 'var(--tt-radius-xl, 20px)';
const RAINBOW = 'var(--tt-gradient-rainbow, linear-gradient(90deg, #47b5e6, #a555e8, #f34a4a, #ffbc48, #58ca70, #47b5e6))';
const FAST = '120ms ease-out';
const FOCUS = { outline: `2px solid ${INK}`, 'outline-offset': '2px' };
// Layout/PageShell.tsx and Chakra's Button colours.
const TEXT = 'var(--tt-text, #5a5a66)';
const PAGE_MUTED = 'var(--tt-muted, #9a9aa6)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const MONO = 'var(--tt-font-mono, ui-monospace, Menlo, monospace)';
const CLEARANCE = 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))';
const SAFE_BOTTOM = 'var(--thingtime-safe-area-bottom, env(safe-area-inset-bottom, 0px))';
// Chakra's sm (30em) and md (48em) breakpoints; md is also Lopu's phone cut-off.
const SM = 480;
const MD = 768;

const RULES: Rule[] = [
	// Layout/PageShell.tsx at width 1100.
	{ selector: '.ttlp-shell', declarations: { display: 'flex', 'justify-content': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)', 'padding-top': CLEARANCE } },
	{ selector: '.ttlp-column', declarations: { display: 'flex', 'flex-direction': 'column', 'row-gap': '16px', width: '100%', 'max-width': '1100px', 'padding-inline': '16px', 'padding-bottom': '48px', 'white-space': 'normal' } },
	// Signed in the page is exactly one screen tall; the list and the chat scroll inside it.
	{ selector: '.ttlp-desk', declarations: { 'padding-bottom': '16px', height: `calc(100dvh - ${CLEARANCE})`, 'min-height': '0' } },
	{ selector: '.ttlp-phone', declarations: { 'padding-inline': '12px', 'padding-bottom': `var(--tt-lopu-page-bottom, calc(${SAFE_BOTTOM} + 8px))`, height: `calc(var(--tt-lopu-page-height, 100dvh) - ${CLEARANCE})`, 'min-height': '0', 'row-gap': '0' } },
	{ selector: '.ttlp-part', declarations: { display: 'contents' } },
	{ selector: '.ttlp-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: PAGE_MUTED, 'font-size': '12px' } },

	// Layout/PageShell.tsx PageHeader, ink variant.
	{ selector: '.ttlp-head', declarations: { 'flex-shrink': '0' } },
	{ selector: '.ttlp-header', declarations: { 'padding-top': '16px' } },
	{ selector: '.ttlp-header', minWidth: SM, declarations: { 'padding-top': '32px' } },
	{ selector: '.ttlp-eyebrow', declarations: { margin: '0', color: PAGE_MUTED, 'font-family': MONO, 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } },
	{ selector: '.ttlp-title-row', declarations: { display: 'flex', 'align-items': 'baseline', 'justify-content': 'space-between', 'flex-wrap': 'wrap', 'column-gap': '12px' } },
	{ selector: '.ttlp-title', declarations: { margin: '0', 'font-family': 'var(--chakra-fonts-heading, inherit)', 'font-size': '24px', 'font-weight': '700', 'letter-spacing': '-0.02em', color: 'var(--tt-ink, #16161a)' } },
	{ selector: '.ttlp-title-inner', declarations: { display: 'flex', 'align-items': 'center', gap: '12px' } },
	{ selector: '.ttlp-subtitle', declarations: { margin: '4px 0 0', 'max-width': '720px', color: TEXT, 'font-size': '14px', 'line-height': '1.6' } },
	{ selector: '.ttlp-actions', declarations: { display: 'flex', 'align-items': 'center', gap: '8px', 'padding-bottom': '4px' } },

	// Lopu/LopuActivityBadge.tsx LopuRingAvatar: the 🦄 on a 2px rainbow ring.
	{ selector: '.ttlp-avatar', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', 'flex-shrink': '0', width: '36px', height: '36px', padding: '2px', 'border-radius': '999px', background: RAINBOW } },
	{ selector: '.ttlp-avatar-disc', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '32px', height: '32px', 'border-radius': '999px', background: CARD, 'font-size': '19px', 'line-height': '1' } },
	{ selector: '.ttlp-avatar-44', declarations: { width: '44px', height: '44px' } },
	{ selector: '.ttlp-avatar-44 .ttlp-avatar-disc', declarations: { width: '40px', height: '40px', 'font-size': '23px' } },
	{ selector: '.ttlp-avatar-30', declarations: { width: '30px', height: '30px' } },
	{ selector: '.ttlp-avatar-30 .ttlp-avatar-disc', declarations: { width: '26px', height: '26px', 'font-size': '15px' } },

	// Chat | Voice: a pill with the current mode raised.
	{ selector: '.ttlp-modes', declarations: { display: 'flex', padding: '2px', 'border-radius': '999px', background: SURFACE_ALT, 'flex-shrink': '0' } },
	{ selector: '.ttlp-mode', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', 'padding-inline': '14px', height: '28px', 'min-width': '64px', 'border-radius': '999px', 'font-size': '13px', 'font-weight': '600', background: 'transparent', color: MUTED, 'box-shadow': 'none', 'text-decoration': 'none', transition: `background ${FAST}, color ${FAST}` } },
	{ selector: '.ttlp-mode-compact', declarations: { 'padding-inline': '12px', height: '32px', 'min-width': '60px' } },
	{ selector: '.ttlp-mode:hover', declarations: { color: INK } },
	{ selector: '.ttlp-mode[aria-current="page"]', declarations: { background: CARD, color: INK, 'box-shadow': SHADOW_CARD } },
	{ selector: '.ttlp-mode:focus-visible', declarations: FOCUS },

	// Lopu/LopuPage.tsx HeaderIconButton: a round wash button.
	{ selector: '.ttlp-round', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center', width: '32px', height: '32px', 'flex-shrink': '0', padding: '0', 'border-width': '0', 'border-radius': '999px', background: SURFACE_ALT, color: TEXT, cursor: 'pointer', 'touch-action': 'manipulation', '-webkit-tap-highlight-color': 'transparent', transition: `background ${FAST}, color ${FAST}` } },
	{ selector: '.ttlp-round-36', declarations: { width: '36px', height: '36px' } },
	{ selector: '.ttlp-round:hover', declarations: { background: SURFACE_HOVER, color: INK } },
	{ selector: '.ttlp-round:focus-visible', declarations: FOCUS },

	// The conversations column and the chat column.
	{ selector: '.ttlp-body', declarations: { display: 'flex', flex: '1 1 0%', 'min-height': '0', gap: '24px' } },
	{ selector: '.ttlp-sidebar', declarations: { display: 'flex', 'flex-direction': 'column', width: '272px', 'flex-shrink': '0', 'min-height': '0' } },
	{ selector: '.ttlp-sidebar-label', declarations: { margin: '0 0 8px', 'padding-inline': '12px', 'font-family': 'var(--chakra-fonts-mono)', 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase', color: MUTED } },
	{ selector: '.ttlp-main', declarations: { display: 'flex', flex: '1 1 0%', 'min-width': '0', 'min-height': '0', 'justify-content': 'center' } },
	{ selector: '.ttlp-chat', declarations: { display: 'flex', 'flex-direction': 'column', flex: '1 1 0%', 'min-height': '0', 'min-width': '0', width: '100%', 'max-width': '760px', 'margin-inline': 'auto', background: CARD, 'box-shadow': SHADOW_CARD, 'border-radius': RADIUS_XL, padding: '12px 16px' } },
	{ selector: '.ttlp-chat-phone', declarations: { 'max-width': '100%', background: 'transparent', 'box-shadow': 'none', 'border-radius': '0', padding: '0' } },

	// The phone's header row.
	{ selector: '.ttlp-bar', declarations: { display: 'flex', 'align-items': 'center', gap: '10px', 'padding-block': '8px', 'min-height': '52px', 'flex-shrink': '0' } },
	{ selector: '.ttlp-bar-text', declarations: { flex: '1 1 0%', 'min-width': '0' } },
	{ selector: '.ttlp-bar-title', declarations: { margin: '0', 'font-size': '15px', 'font-weight': '700', color: INK, 'line-height': '1.2' } },
	// Chakra's noOfLines={1}.
	{ selector: '.ttlp-bar-status', declarations: { margin: '0', 'font-size': '11px', color: MUTED, 'line-height': '1.3', overflow: 'hidden', 'text-overflow': 'ellipsis', display: '-webkit-box', '-webkit-box-orient': 'vertical', '-webkit-line-clamp': '1' } },

	// Signed out: what Lopu does, and the way in.
	{ selector: '.ttlp-quiet', declarations: { 'max-width': '640px', background: CARD, 'box-shadow': SHADOW_CARD, 'border-radius': RADIUS_XL, padding: '20px' } },
	{ selector: '.ttlp-quiet', minWidth: MD, declarations: { padding: '28px' } },
	{ selector: '.ttlp-quiet-head', declarations: { display: 'flex', 'align-items': 'center', gap: '12px', 'margin-bottom': '16px' } },
	{ selector: '.ttlp-quiet-title', declarations: { margin: '0', 'font-size': '17px', 'font-weight': '700', color: INK, 'line-height': '1.3' } },
	{ selector: '.ttlp-quiet-tagline', declarations: { margin: '0', 'font-size': '14px', color: MUTED } },
	{ selector: '.ttlp-points', declarations: { display: 'flex', 'flex-direction': 'column', gap: '8px', 'font-size': '14px', color: 'var(--tt-text, #33333c)', 'line-height': '1.6' } },
	{ selector: '.ttlp-point', declarations: { display: 'flex', gap: '12px', 'align-items': 'flex-start' } },
	{ selector: '.ttlp-dot', declarations: { width: '5px', height: '5px', 'border-radius': '999px', background: FAINT, 'margin-top': '9px', 'flex-shrink': '0' } },
	{ selector: '.ttlp-point-text', declarations: { 'white-space': 'normal' } },
	{ selector: '.ttlp-ways', declarations: { display: 'flex', gap: '8px', 'flex-wrap': 'wrap', 'margin-top': '20px' } },

	// Chakra Button (Providers/Chakra/Components/Button.tsx), size sm, 36px tall.
	{ selector: '.ttlp-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '36px', 'min-width': '32px', padding: '0 16px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttlp-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// solid: the ink fill. Chakra merges its own solid hover (the theme's text colour) with the page's dimming.
	{ selector: '.ttlp-solid', declarations: { background: INK, color: CARD } },
	{ selector: '.ttlp-solid:hover', declarations: { background: TEXT, opacity: '0.9' } },
	{ selector: '.ttlp-solid:active', declarations: { background: TEXT, opacity: '0.75' } },
	// outline: the quiet wash, `border: 0px solid` so its colour follows the text.
	{ selector: '.ttlp-quiet-button', declarations: { 'border-style': 'solid', 'border-color': 'currentColor', background: WASH, color: INK } },
	{ selector: '.ttlp-quiet-button:hover', declarations: { background: SURFACE_ALT } },
	{ selector: '.ttlp-quiet-button:active', declarations: { background: WASH_HOVER } },

	{ selector: '.ttlp-mode, .ttlp-round, .ttlp-button', reducedMotion: true, declarations: { transition: 'none' } }
];

// lucide-react's shapes, as the native page draws them.
const svg = (shapes: Node[], size: number): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className: 'ttlp-icon' }, shapes);
const panel = (arrow: string): Node => svg([el('rect', { width: 18, height: 18, x: 3, y: 3, rx: 2 }), path('M9 3v18'), path(arrow)], 15);
const ICONS = {
	hide: () => panel('m16 15-3-3 3-3'),
	show: () => panel('m14 9 3 3-3 3'),
	conversations: () =>
		svg(
			[
				path('M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z'),
				path('M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1')
			],
			16
		)
};

/** The 🦄 on its rainbow ring; `size` is 36 (the title), 44 (signed out) or 30 (the phone's header). */
const avatar = (size: 30 | 36 | 44): Node => el('span', { className: size === 36 ? 'ttlp-avatar' : `ttlp-avatar ttlp-avatar-${size}`, 'aria-hidden': 'true' }, [el('span', { className: 'ttlp-avatar-disc' }, ['🦄'])]);

const button = (className: string, label: Node[], command: string, attrs: Record<string, unknown> = {}): Record<string, unknown> =>
	act(el('button', { type: 'button', className, ...attrs }, label), command);

/** Chat | Voice. This page is chat mode, so Chat is the current one. */
const modes = (compact: boolean): Node => {
	const className = compact ? 'ttlp-mode ttlp-mode-compact' : 'ttlp-mode';
	return el('div', { className: 'ttlp-modes', role: 'group', 'aria-label': 'Lopu mode' }, [
		act(el('a', { href: '{shell.lopuPage.chatHref}', className, 'aria-current': 'page' }, ['Chat']), 'lopu.mode', { mode: 'chat' }),
		act(el('a', { href: '{shell.lopuPage.voiceHref}', className }, ['Voice']), 'lopu.mode', { mode: 'voice' })
	]);
};

const header = (subtitle: string, actions?: Node): Node =>
	el('div', { className: 'ttlp-header' }, [
		el('p', { className: 'ttlp-eyebrow' }, ['Thingtime · your AI']),
		el('div', { className: 'ttlp-title-row' }, [el('h1', { className: 'ttlp-title' }, [el('span', { className: 'ttlp-title-inner' }, [avatar(36), el('span', {}, ['Lopu'])])]), ...(actions ? [actions] : [])]),
		el('p', { className: 'ttlp-subtitle' }, [subtitle])
	]);

const sidebarToggle = (): Node =>
	button('ttlp-round', [when('shell.lopuPage.sidebarOpen', ICONS.hide(), ICONS.show())], 'lopu.sidebar', {
		'aria-label': { ttIf: { arg: 'shell.lopuPage.sidebarOpen', then: 'Hide conversations', else: 'Show conversations' } },
		title: { ttIf: { arg: 'shell.lopuPage.sidebarOpen', then: 'Hide conversations', else: 'Show conversations' } },
		'aria-pressed': pressed('shell.lopuPage.sidebarOpen')
	});

const chat = (className: string): Node => el('div', { className }, [slot('chat', 'lopu-chat', 'The chat with Lopu')]);

const desktop = (): Node =>
	el('div', { className: 'ttlp-column ttlp-desk' }, [
		el('div', { className: 'ttlp-head' }, [header('{shell.lopuPage.status}', el('div', { className: 'ttlp-actions' }, [modes(false), sidebarToggle()]))]),
		el('div', { className: 'ttlp-body' }, [
			when(
				'shell.lopuPage.sidebarOpen',
				el('div', { className: 'ttlp-sidebar' }, [el('p', { className: 'ttlp-sidebar-label' }, ['Conversations']), slot('conversations', 'lopu-conversations', 'Your conversations')])
			),
			el('div', { className: 'ttlp-main' }, [chat('ttlp-chat')])
		])
	]);

const phone = (): Node =>
	el('div', { className: 'ttlp-column ttlp-phone' }, [
		el('div', { className: 'ttlp-bar' }, [
			avatar(30),
			el('div', { className: 'ttlp-bar-text' }, [el('p', { className: 'ttlp-bar-title' }, ['Lopu']), el('p', { className: 'ttlp-bar-status' }, ['{shell.lopuPage.status}'])]),
			modes(true),
			button('ttlp-round ttlp-round-36', [ICONS.conversations()], 'lopu.conversations', { 'aria-label': 'Conversations', title: 'Conversations' })
		]),
		chat('ttlp-chat ttlp-chat-phone')
	]);

const point = (text: string): Node => el('div', { className: 'ttlp-point' }, [el('span', { className: 'ttlp-dot', 'aria-hidden': 'true' }), el('span', { className: 'ttlp-point-text' }, [text])]);

const signedOut = (): Node =>
	el('div', { className: 'ttlp-column' }, [
		header('Your assistant for building with Thingtime.'),
		el('div', { className: 'ttlp-quiet' }, [
			el('div', { className: 'ttlp-quiet-head' }, [
				avatar(44),
				el('div', {}, [el('p', { className: 'ttlp-quiet-title' }, ['Meet Lopu']), el('p', { className: 'ttlp-quiet-tagline' }, ["Thingtime's assistant — it builds things for you, as you."])])
			]),
			el('div', { className: 'ttlp-points' }, [
				point('Builds webpages and sections in the builder — live, block by block, while it is still typing.'),
				point('Makes reusable components and declarative actions, then runs them for you.'),
				point('Searches and explains your things, schemas and data.'),
				point('Talks: a voice mode with spoken replies, and a transcribe mode that keeps private notes.'),
				point('Remembers every conversation in Messenger.')
			]),
			el('div', { className: 'ttlp-ways' }, [
				act(el('a', { href: '/login', className: 'ttlp-button ttlp-solid' }, ['Sign in to chat with Lopu']), 'lopu.login'),
				act(el('a', { href: '/register', className: 'ttlp-button ttlp-quiet-button' }, ['Create an account']), 'lopu.register')
			])
		])
	]);

export const thingtimeLopuPageComponent: ShellComponentDef = {
	key: THINGTIME_LOPU_PAGE_KEY,
	name: 'Lopu page',
	description: 'The Lopu chat page: the header, Chat and Voice, the conversations column and the signed-out welcome, with the conversations list and the chat in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [el('div', { className: 'ttlp-shell' }, [when('shell.lopuPage.signedIn', when('shell.mobile', phone(), desktop()), signedOut())])])
};
