// The Thingtime app's profile page (/profile, /profile/:username), as a plain
// Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// profile page draws this in place of its native layout. The page keeps
// loading, caching and permissions; a viewer's own saved page (pageKey
// `thingtime-profile`) replaces the definition here.
//
// Like the Thing page, every part is an ordinary editable block and nothing
// here reaches app state directly:
//   • it reads `shell.profile.*` (labels, which state the page is in and which
//     parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the banner, the
//     picture, the badges, the bio, the relationship counts, the activity heatmap, the
//     search filters, the composer and the posts.
//
// The sizes and colours match the native page (Profile/ProfilePage.tsx and
// Chakra's Button) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: the profile loads it in Builder mode.

import { el, icon, path, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_PROFILE_PAGE_KEY = 'profile';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/** A native part, shown only when it has something to show. */
const slot = (part: string, name: string, className?: string, tag = 'div'): Node => when(`shell.profile.has.${part}`, el(tag, { ...(className ? { className } : {}), 'data-user-shell-slot': name }));

/** A link that runs `profile.go` on a plain click and keeps its href for a new tab. */
const go = (to: string, href: string, className: string, label: string): Node => act(el('a', { href, className }, [label]), 'profile.go', { to });

const INK = 'var(--tt-ink, #16161a)';
const CARD = 'var(--tt-card, #ffffff)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const MONO = 'var(--chakra-fonts-mono, ui-monospace, monospace)';
const HEADING = 'var(--chakra-fonts-heading, system-ui, sans-serif)';
// theme/rainbow.ts: the looping gradients and their animation.
const RAINBOW = 'var(--tt-gradient-rainbow, linear-gradient(90deg, #47b5e6, #a555e8, #f34a4a, #ffbc48, #58ca70, #47b5e6))';
const RAINBOW_TEXT = 'var(--tt-gradient-rainbow-x, linear-gradient(90deg, #f34a4a, #ffbc48, #58ca70, #47b5e6, #a555e8, #f34a4a))';
const RAINBOW_ANIM = 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)';
// Chakra's sm breakpoint (30em): the page's responsive values switch here.
const SM = 480;

const RULES: Rule[] = [
	// The page shell: full height, centred column, up to 680px from sm.
	{ selector: '.ttp-shell', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))', 'padding-bottom': '64px' } },
	{ selector: '.ttp-column', declarations: { display: 'flex', 'flex-direction': 'column', width: '100%', padding: '16px 16px 0' } },
	{ selector: '.ttp-column', minWidth: SM, declarations: { width: '680px', 'padding-top': '24px' } },
	// 16px side padding, 24px from sm: the info block, the avatar row and the posts header.
	{ selector: '.ttp-inset', declarations: { 'padding-inline': '16px' } },
	{ selector: '.ttp-inset', minWidth: SM, declarations: { 'padding-inline': '24px' } },

	{ selector: '.ttp-eyebrow', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } },
	{ selector: '.ttp-rainbow-title', declarations: { margin: '0', 'font-family': HEADING, 'font-size': '24px', 'font-weight': '700', 'letter-spacing': '-0.02em', background: RAINBOW_TEXT, 'background-size': 'calc(100px + 200%)', '-webkit-background-clip': 'text', 'background-clip': 'text', color: 'transparent', '-webkit-text-fill-color': 'transparent', animation: RAINBOW_ANIM } },
	{ selector: '.ttp-lead', declarations: { margin: '0', color: TEXT } },

	// Signed out with no username.
	{ selector: '.ttp-hero', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'justify-content': 'center', gap: '16px', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)' } },
	{ selector: '.ttp-hero-eyebrow', declarations: { 'font-family': HEADING, 'font-size': '12px', 'font-weight': '600', 'letter-spacing': '0.14em', 'text-transform': 'uppercase', color: MUTED } },
	// No such profile.
	{ selector: '.ttp-missing', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'text-align': 'center', gap: '16px', 'padding-top': '48px' } },
	{ selector: '.ttp-missing', minWidth: SM, declarations: { 'padding-top': '80px' } },
	// Still loading.
	{ selector: '.ttp-banner-placeholder', declarations: { width: '100%', height: '140px', 'border-radius': 'var(--tt-radius-lg, 16px)', background: WASH } },
	{ selector: '.ttp-banner-placeholder', minWidth: SM, declarations: { height: '220px' } },
	{ selector: '.ttp-loading', declarations: { margin: '16px 0 0', 'font-size': '14px', color: MUTED } },

	// The profile.
	{ selector: '.ttp-avatar-row', declarations: { display: 'flex', 'margin-top': '-48px', position: 'relative' } },
	{ selector: '.ttp-info', declarations: { 'padding-top': '12px', 'white-space': 'normal' } },
	// The name gives way to the badges beside it first (Badges/UserBadges.tsx NameWithSlot).
	{ selector: '.ttp-name-row', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '6px', 'min-width': '0' } },
	{ selector: '.ttp-badges', declarations: { 'min-width': '0' } },
	{ selector: '.ttp-name', declarations: { margin: '0', 'min-width': '3ch', flex: '0 1000000 auto', 'overflow-wrap': 'anywhere', 'font-family': HEADING, 'font-size': '24px', 'font-weight': '700', 'letter-spacing': '-0.02em', color: INK } },
	{ selector: '.ttp-small', declarations: { margin: '0', 'font-size': '14px' } },
	{ selector: '.ttp-muted', declarations: { color: MUTED } },
	{ selector: '.ttp-text', declarations: { color: TEXT } },
	{ selector: '.ttp-email', declarations: { 'margin-top': '4px' } },
	{ selector: '.ttp-bio', declarations: { 'margin-top': '12px', 'white-space': 'pre-wrap' } },
	{ selector: '.ttp-meta', declarations: { margin: '8px 0 0', 'font-size': '12px', color: MUTED } },
	{ selector: '.ttp-share', declarations: { 'margin-top': '12px' } },
	{ selector: '.ttp-actions', declarations: { display: 'flex', 'flex-wrap': 'wrap', gap: '8px', 'margin-top': '16px' } },

	// Chakra Button, size sm (the app's default), in its quiet variants
	// (Providers/Chakra/Components/Button.tsx).
	{ selector: '.ttp-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '32px', 'min-width': '32px', padding: '0 12px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttp-button:focus-visible, .ttp-chip:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// Chakra's outline variant: `border: 0px solid`, so its colour follows the text.
	{ selector: '.ttp-quiet, .ttp-filters', declarations: { 'border-color': 'currentColor', 'border-style': 'solid' } },
	{ selector: '.ttp-quiet', declarations: { background: WASH, color: INK } },
	// The page's quiet buttons keep the wash on hover; Share keeps the theme's hover.
	{ selector: '.ttp-quiet:hover', declarations: { background: WASH } },
	{ selector: '.ttp-quiet:active, .ttp-share:hover', declarations: { background: WASH_HOVER } },
	{ selector: '.ttp-resend', declarations: { color: 'var(--tt-rainbow-5, #a555e8)' } },
	{ selector: '.ttp-rainbow', declarations: { color: 'white', 'font-family': HEADING, background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIM } },
	{ selector: '.ttp-rainbow:hover', declarations: { opacity: '0.9' } },
	{ selector: '.ttp-rainbow:active', declarations: { opacity: '0.75' } },
	{ selector: '.ttp-login', declarations: { 'margin-top': '8px' } },

	// The owner's theme: a rainbow ring around a card pill.
	{ selector: '.ttp-chip', declarations: { display: 'inline-flex', 'margin-top': '12px', padding: '1.5px', 'border-width': '0', 'border-radius': '999px', background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIM, cursor: 'pointer', font: 'inherit' } },
	{ selector: '.ttp-chip-label', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '6px', padding: '5px 12px', 'border-radius': '999px', background: CARD, 'font-size': '13px', 'font-weight': '600', color: TEXT, transition: 'background 140ms ease' } },
	{ selector: '.ttp-chip-label:hover', declarations: { background: WASH } },

	// Posts.
	{ selector: '.ttp-posts', declarations: { 'margin-top': '32px' } },
	{ selector: '.ttp-posts-head', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '8px', 'margin-bottom': '12px' } },
	// Chakra Button, size xs, outline, with its leading icon.
	{ selector: '.ttp-filters', declarations: { height: '24px', 'min-width': '24px', padding: '0 8px', 'font-size': '12px', 'margin-left': 'auto', color: TEXT, background: CARD } },
	{ selector: '.ttp-filters:hover', declarations: { background: WASH } },
	{ selector: '.ttp-filters:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttp-filters[data-user-active="true"]', declarations: { color: INK } },
	{ selector: '.ttp-filters[aria-expanded="true"]', declarations: { background: WASH } },
	{ selector: '.ttp-icon-start', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0', 'margin-right': '8px' } },
	{ selector: '.ttp-icon-start .ttn-icon', declarations: { display: 'block' } },
	{ selector: '.ttp-gap', declarations: { 'margin-bottom': '16px' } },

	{ selector: '.ttp-button, .ttp-chip, .ttp-chip-label, .ttp-rainbow, .ttp-rainbow-title', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const sliders = (): Node => icon([path('M21 4h-7'), path('M10 4H3'), path('M21 12h-9'), path('M8 12H3'), path('M21 20h-5'), path('M12 20H3'), path('M14 2v4'), path('M8 10v4'), path('M16 18v4')], 12);

const anonymous = (): Node =>
	when(
		'shell.profile.anonymous',
		el('div', { className: 'ttp-hero' }, [
			el('div', { className: 'ttp-hero-eyebrow' }, ['Thingtime · Profile']),
			el('h1', { className: 'ttp-rainbow-title' }, ["You're not logged in ✨"]),
			el('p', { className: 'ttp-lead' }, ['Log in to see your things.']),
			go('login', '/login', 'ttp-button ttp-rainbow ttp-login', 'Log in 🗝️ →')
		])
	);

const missing = (): Node =>
	when(
		'shell.profile.missing',
		el('div', { className: 'ttp-missing' }, [
			el('p', { className: 'ttp-eyebrow' }, ['Thingtime · Profile']),
			el('h1', { className: 'ttp-rainbow-title' }, ['Profile not found 🌫️']),
			el('p', { className: 'ttp-lead' }, ['No one goes by @{shell.profile.username} here (yet).']),
			go('feed', '/feed', 'ttp-button ttp-quiet', 'Back to the feed 🌈')
		])
	);

const loading = (): Node => when('shell.profile.loading', [el('div', { className: 'ttp-banner-placeholder' }), el('p', { className: 'ttp-loading ttp-inset' }, ['Loading profile ⏳'])]);

const ownActions = (): Node =>
	when(
		'shell.profile.claim.visible',
		el('div', { className: 'ttp-actions' }, [go('login', '/login', 'ttp-button ttp-rainbow', '{shell.profile.claim.label}'), go('register', '/register', 'ttp-button ttp-quiet', 'Create account')]),
		when(
			'shell.profile.self',
			el('div', { className: 'ttp-actions' }, [
				act(el('button', { type: 'button', className: 'ttp-button ttp-rainbow' }, ['Edit profile ✏️']), 'profile.edit'),
				act(el('button', { type: 'button', className: 'ttp-button ttp-quiet' }, ['All settings ⚙️']), 'profile.go', { to: 'settings' }),
				act(el('button', { type: 'button', className: 'ttp-button ttp-quiet' }, ['Log out 🗝️']), 'profile.logout'),
				when('shell.profile.resend', act(el('button', { type: 'button', className: 'ttp-button ttp-quiet ttp-resend' }, ['Resend verification email 📬']), 'profile.resend'))
			])
		)
	);

const info = (): Node =>
	el('div', { className: 'ttp-info ttp-inset' }, [
		el('div', { className: 'ttp-name-row' }, [el('p', { className: 'ttp-name' }, ['{shell.profile.name}']), slot('badges', 'profile-badges', 'ttp-badges')]),
		el('p', { className: 'ttp-small ttp-muted' }, ['{shell.profile.identity}']),
		when('shell.profile.email.visible', el('p', { className: 'ttp-small ttp-text ttp-email' }, ['{shell.profile.email.text}'])),
		slot('bio', 'profile-bio', 'ttp-small ttp-text ttp-bio', 'p'),
		when('shell.profile.bioPlaceholder', el('p', { className: 'ttp-small ttp-muted ttp-bio' }, ['No bio yet ✍️'])),
		when('shell.profile.meta.visible', el('p', { className: 'ttp-meta' }, ['{shell.profile.meta.text}'])),
		slot('relationships', 'profile-relationships'),
		when('shell.profile.share', act(el('button', { type: 'button', className: 'ttp-button ttp-quiet ttp-share' }, ['Share link & customise preview']), 'profile.share')),
		when(
			'shell.profile.worn.visible',
			act(el('button', { type: 'button', className: 'ttp-chip', title: '{shell.profile.worn.title}' }, [el('span', { className: 'ttp-chip-label' }, ['{shell.profile.worn.label}'])]), 'profile.theme')
		),
		ownActions()
	]);

const posts = (): Node =>
	el('div', { className: 'ttp-posts' }, [
		el('div', { className: 'ttp-posts-head ttp-inset' }, [
			el('p', { className: 'ttp-eyebrow' }, ['Posts']),
			when(
				'shell.profile.filters.visible',
				act(
					el('button', { type: 'button', className: 'ttp-button ttp-filters', 'aria-expanded': { ttIf: { arg: 'shell.profile.filters.open', then: 'true', else: 'false' } }, 'data-user-active': { ttIf: { arg: 'shell.profile.filters.active', then: 'true', else: 'false' } } }, [
						el('span', { className: 'ttp-icon-start', 'aria-hidden': 'true' }, [sliders()]),
						'{shell.profile.filters.label}'
					]),
					'profile.filters.toggle'
				)
			)
		]),
		slot('filters', 'profile-filters', 'ttp-gap'),
		slot('composer', 'profile-composer', 'ttp-gap'),
		slot('posts', 'profile-posts')
	]);

const ready = (): Node =>
	when('shell.profile.ready', [
		slot('banner', 'profile-banner'),
		el('div', { className: 'ttp-avatar-row ttp-inset' }, [slot('avatar', 'profile-avatar')]),
		info(),
		slot('heatmap', 'profile-heatmap'),
		posts()
	]);

export const thingtimeProfilePageComponent: ShellComponentDef = {
	key: THINGTIME_PROFILE_PAGE_KEY,
	name: 'Profile page',
	description: 'The Thingtime profile page: the name, details, actions and posts heading, with the banner, picture, badges, bio, counts, activity, filters, composer and posts in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttp-page' }, [anonymous(), when('shell.profile.anonymous', [], el('div', { className: 'ttp-shell' }, [el('div', { className: 'ttp-column' }, [missing(), loading(), ready()])]))])
	])
};
