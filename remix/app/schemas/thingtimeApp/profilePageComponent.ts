// The Thingtime app's profile page (/profile, /profile/:username), as plain
// Component definitions: one per section.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// profile page draws these in place of its native layout. The page keeps
// loading, caching and permissions; a viewer's own saved page (pageKey
// `thingtime-profile`) replaces the built-in page.
//
// The page is a flat list of sections (`THINGTIME_PROFILE_SECTIONS`), each its
// own Component block: the page states, the header (banner, picture, name,
// details and actions), the activity graph, the composer and the posts. A
// block added between two of them in the Builder spans the page's full width;
// each section centres itself in the 680px column.
//
// Every part is an ordinary editable block and nothing here reaches app state
// directly:
//   • it reads `shell.profile.*` (labels, which state the page is in and which
//     parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the banner, the
//     picture, the badges, the bio, the relationship counts, the activity heatmap, the
//     search filters, the composer and the posts. A slot's own children show
//     only on the Builder canvas, where nothing fills it.
//
// The sizes and colours match the native page (Profile/ProfilePage.tsx and
// Chakra's Button) so switching the interface moves nothing. The page frame
// (background, navigation clearance, full height) is the native page's.
//
// Keep this module free of heavy imports: the profile loads it in Builder mode.

import { el, icon, path, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

/** The page's suite key: its saved pageKey is `thingtime-profile`. */
export const THINGTIME_PROFILE_PAGE_KEY = 'profile';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/** A native part, shown only when it has something to show. `example` is what the Builder canvas draws in its place. */
const slot = (part: string, name: string, className: string, example: Node[], tag = 'div'): Node => when(`shell.profile.has.${part}`, el(tag, { className, 'data-user-shell-slot': name }, example));
const placeholder = (label: string): Node => el('p', { className: 'ttp-placeholder' }, [label]);

/** A link that runs `profile.go` on a plain click and keeps its href for a new tab. */
const go = (to: string, href: string, className: string, label: string): Node => act(el('a', { href, className }, [label]), 'profile.go', { to });

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const SURFACE = 'var(--tt-surface, #fafafb)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const HAIRLINE = 'var(--tt-border-light, #ececef)';
const MONO = 'var(--chakra-fonts-mono, ui-monospace, monospace)';
const HEADING = 'var(--chakra-fonts-heading, system-ui, sans-serif)';
// theme/rainbow.ts: the looping gradients and their animation.
const RAINBOW = 'var(--tt-gradient-rainbow, linear-gradient(90deg, #47b5e6, #a555e8, #f34a4a, #ffbc48, #58ca70, #47b5e6))';
const RAINBOW_TEXT = 'var(--tt-gradient-rainbow-x, linear-gradient(90deg, #f34a4a, #ffbc48, #58ca70, #47b5e6, #a555e8, #f34a4a))';
const RAINBOW_ANIM = 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)';
// Chakra's sm breakpoint (30em): the page's responsive values switch here.
const SM = 480;

// A section: the 680px column, edge to edge on a phone and with a 16px gutter from sm.
const SECTION_RULES: Rule[] = [
	{ selector: '.ttp-section', declarations: { width: '100%', 'max-width': '712px', 'margin-inline': 'auto', 'box-sizing': 'border-box' } },
	{ selector: '.ttp-section', minWidth: SM, declarations: { 'padding-inline': '16px' } },
	// The one text inset: 16px, 24px from sm (the activity graph's own).
	{ selector: '.ttp-inset', declarations: { 'padding-inline': '16px' } },
	{ selector: '.ttp-inset', minWidth: SM, declarations: { 'padding-inline': '24px' } },
	// A native card keeps a 16px gutter on a phone.
	{ selector: '.ttp-gutter', declarations: { 'padding-inline': '16px' } },
	{ selector: '.ttp-gutter', minWidth: SM, declarations: { 'padding-inline': '0' } },
	// Shown on the Builder canvas only, where no page fills the slot.
	{ selector: '.ttp-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: `1px dashed ${HAIRLINE}`, color: MUTED, 'font-size': '12px' } }
];

// Chakra Button, size sm (the app's default), in its quiet variants
// (Providers/Chakra/Components/Button.tsx).
const BUTTON_RULES: Rule[] = [
	{ selector: '.ttp-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '32px', 'min-width': '32px', padding: '0 12px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttp-button:focus-visible, .ttp-chip:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	// Chakra's outline variant: `border: 0px solid`, so its colour follows the text.
	{ selector: '.ttp-quiet', declarations: { 'border-color': 'currentColor', 'border-style': 'solid', background: WASH, color: INK } },
	{ selector: '.ttp-quiet:hover, .ttp-quiet:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttp-rainbow', declarations: { color: 'white', 'font-family': HEADING, background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIM } },
	{ selector: '.ttp-rainbow:hover', declarations: { opacity: '0.9' } },
	{ selector: '.ttp-rainbow:active', declarations: { opacity: '0.75' } },
	{ selector: '.ttp-icon-start', declarations: { display: 'inline-flex', 'align-self': 'center', 'flex-shrink': '0', 'margin-right': '6px' } },
	{ selector: '.ttp-icon-start .ttn-icon', declarations: { display: 'block' } },
	{ selector: '.ttp-button, .ttp-chip, .ttp-chip-label, .ttp-rainbow, .ttp-rainbow-title, .ttp-tab-bar, .ttp-banner-example, .ttp-avatar-example', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const EYEBROW_RULE: Rule = { selector: '.ttp-eyebrow', declarations: { margin: '0', color: MUTED, 'font-family': MONO, 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } };
const RAINBOW_TITLE_RULE: Rule = { selector: '.ttp-rainbow-title', declarations: { margin: '0', 'font-family': HEADING, 'font-size': '24px', 'font-weight': '700', 'letter-spacing': '-0.02em', background: RAINBOW_TEXT, 'background-size': 'calc(100px + 200%)', '-webkit-background-clip': 'text', 'background-clip': 'text', color: 'transparent', '-webkit-text-fill-color': 'transparent', animation: RAINBOW_ANIM } };

const STATUS_RULES: Rule[] = [
	...SECTION_RULES,
	...BUTTON_RULES,
	EYEBROW_RULE,
	RAINBOW_TITLE_RULE,
	{ selector: '.ttp-lead', declarations: { margin: '0', color: TEXT } },
	// Signed out with no username.
	{ selector: '.ttp-hero', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'justify-content': 'center', 'text-align': 'center', gap: '16px', width: '100%', 'min-height': 'calc(100vh - 200px)', padding: '0 16px' } },
	{ selector: '.ttp-hero-eyebrow', declarations: { 'font-family': HEADING, 'font-size': '12px', 'font-weight': '600', 'letter-spacing': '0.14em', 'text-transform': 'uppercase', color: MUTED } },
	{ selector: '.ttp-login', declarations: { 'margin-top': '8px' } },
	// No such profile.
	{ selector: '.ttp-missing', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'text-align': 'center', gap: '16px', padding: '64px 16px 0' } },
	{ selector: '.ttp-missing', minWidth: SM, declarations: { 'padding-top': '104px' } },
	// Still loading.
	{ selector: '.ttp-banner-placeholder', declarations: { width: '100%', height: '140px', background: WASH } },
	{ selector: '.ttp-banner-placeholder', minWidth: SM, declarations: { height: '220px', 'margin-top': '16px', 'border-radius': 'var(--tt-radius-lg, 16px)' } },
	{ selector: '.ttp-loading', declarations: { margin: '16px 0 0', 'font-size': '14px', color: MUTED } }
];

const HEADER_RULES: Rule[] = [
	...SECTION_RULES,
	...BUTTON_RULES,
	// The banner runs edge to edge on a phone and sits 16px under the navigation from sm.
	{ selector: '.ttp-banner', minWidth: SM, declarations: { 'padding-top': '16px' } },
	{ selector: '.ttp-banner-example', declarations: { height: '140px', background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIM } },
	{ selector: '.ttp-banner-example', minWidth: SM, declarations: { height: '220px', 'border-radius': 'var(--tt-radius-lg, 16px)' } },
	// The picture overlaps the banner by half; the actions sit beside it, under the banner.
	{ selector: '.ttp-avatar-row', declarations: { display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', 'column-gap': '12px', 'min-height': '44px', position: 'relative' } },
	{ selector: '.ttp-avatar', declarations: { display: 'flex', 'flex-shrink': '0', 'margin-top': '-44px' } },
	{ selector: '.ttp-avatar', minWidth: SM, declarations: { 'margin-top': '-60px' } },
	{ selector: '.ttp-avatar-example', declarations: { width: '88px', height: '88px', 'border-radius': '999px', border: `4px solid ${SURFACE}`, background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIM, 'box-sizing': 'border-box' } },
	{ selector: '.ttp-avatar-example', minWidth: SM, declarations: { width: '120px', height: '120px' } },
	{ selector: '.ttp-top-actions', declarations: { display: 'flex', 'flex-wrap': 'wrap', 'justify-content': 'flex-end', gap: '8px', 'padding-top': '12px', 'margin-left': 'auto' } },

	{ selector: '.ttp-info', declarations: { 'padding-top': '12px', 'white-space': 'normal' } },
	// The name gives way to the badges beside it first (Badges/UserBadges.tsx NameWithSlot).
	{ selector: '.ttp-name-row', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '6px', 'min-width': '0' } },
	{ selector: '.ttp-badges', declarations: { 'min-width': '0' } },
	{ selector: '.ttp-name', declarations: { margin: '0', 'min-width': '3ch', flex: '0 1000000 auto', 'font-family': HEADING, 'font-size': '24px', 'font-weight': '800', 'line-height': '1.2', 'letter-spacing': '-0.02em', color: INK, 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttp-small', declarations: { margin: '0', 'font-size': '14px' } },
	{ selector: '.ttp-handle', declarations: { margin: '2px 0 0', 'font-size': '15px', color: MUTED, 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttp-muted', declarations: { color: MUTED } },
	{ selector: '.ttp-text', declarations: { color: TEXT } },
	{ selector: '.ttp-email', declarations: { 'margin-top': '4px' } },
	{ selector: '.ttp-bio', declarations: { margin: '12px 0 0', 'font-size': '15px', 'line-height': '1.45', 'white-space': 'pre-wrap', 'overflow-wrap': 'anywhere' } },
	{ selector: '.ttp-bio-text', declarations: { color: INK } },
	{ selector: '.ttp-meta', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '6px', margin: '10px 0 0', 'font-size': '13px', color: MUTED } },
	{ selector: '.ttp-meta .ttn-icon', declarations: { display: 'block', 'flex-shrink': '0' } },
	{ selector: '.ttp-actions', declarations: { display: 'flex', 'flex-wrap': 'wrap', gap: '8px', 'margin-top': '16px' } },
	{ selector: '.ttp-resend', declarations: { color: 'var(--tt-rainbow-5, #a555e8)' } },

	// The owner's theme: a rainbow ring around a page-coloured pill.
	{ selector: '.ttp-chip', declarations: { display: 'inline-flex', 'margin-top': '12px', padding: '1.5px', 'border-width': '0', 'border-radius': '999px', background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIM, cursor: 'pointer', font: 'inherit' } },
	{ selector: '.ttp-chip-label', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '6px', padding: '5px 12px', 'border-radius': '999px', background: 'var(--tt-card, #ffffff)', 'font-size': '13px', 'font-weight': '600', color: TEXT, transition: 'background 140ms ease' } },
	{ selector: '.ttp-chip-label:hover', declarations: { background: WASH } }
];

const COMPOSER_RULES: Rule[] = [...SECTION_RULES, { selector: '.ttp-composer', declarations: { 'padding-top': '24px' } }];

const POSTS_RULES: Rule[] = [
	...SECTION_RULES,
	...BUTTON_RULES,
	// One tab, with the filters beside it, over a hairline.
	{ selector: '.ttp-tabs', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '8px', 'margin-top': '24px', 'border-bottom': `1px solid ${HAIRLINE}` } },
	{ selector: '.ttp-tab', declarations: { display: 'flex', 'flex-direction': 'column', height: '48px', margin: '0' } },
	{ selector: '.ttp-tab-label', declarations: { display: 'flex', 'align-items': 'center', flex: '1', 'padding-top': '3px', 'font-family': HEADING, 'font-size': '15px', 'font-weight': '700', color: INK } },
	{ selector: '.ttp-tab-bar', declarations: { display: 'block', height: '3px', 'border-radius': '3px 3px 0 0', background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIM } },
	{ selector: '.ttp-filters', declarations: { 'margin-left': 'auto', color: TEXT } },
	{ selector: '.ttp-filters[data-user-active="true"]', declarations: { color: INK } },
	{ selector: '.ttp-filters[aria-expanded="true"]', declarations: { background: WASH_HOVER } },
	{ selector: '.ttp-panel', declarations: { 'padding-top': '16px' } },
	{ selector: '.ttp-list', declarations: { 'padding-top': '16px' } }
];

const sliders = (): Node => icon([path('M21 4h-7'), path('M10 4H3'), path('M21 12h-9'), path('M8 12H3'), path('M21 20h-5'), path('M12 20H3'), path('M14 2v4'), path('M8 10v4'), path('M16 18v4')], 14);
const calendar = (): Node => icon([path('M8 2v4'), path('M16 2v4'), el('rect', { x: 3, y: 4, width: 18, height: 18, rx: 2 }), path('M3 10h18')], 14);
const share = (): Node => icon([path('M12 2v13'), path('m16 6-4-4-4 4'), path('M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8')], 14);

const iconStart = (shape: Node): Node => el('span', { className: 'ttp-icon-start', 'aria-hidden': 'true' }, [shape]);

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

// Beside the picture: share for everyone, edit for the owner.
const topActions = (): Node =>
	el('div', { className: 'ttp-top-actions' }, [
		when('shell.profile.share', act(el('button', { type: 'button', className: 'ttp-button ttp-quiet', title: 'Share link & customise preview' }, [iconStart(share()), 'Share']), 'profile.share')),
		when('shell.profile.self', act(el('button', { type: 'button', className: 'ttp-button ttp-rainbow' }, ['Edit profile ✏️']), 'profile.edit'))
	]);

const ownActions = (): Node =>
	when(
		'shell.profile.claim.visible',
		el('div', { className: 'ttp-actions' }, [go('login', '/login', 'ttp-button ttp-rainbow', '{shell.profile.claim.label}'), go('register', '/register', 'ttp-button ttp-quiet', 'Create account')]),
		when(
			'shell.profile.self',
			el('div', { className: 'ttp-actions' }, [
				act(el('button', { type: 'button', className: 'ttp-button ttp-quiet' }, ['All settings ⚙️']), 'profile.go', { to: 'settings' }),
				act(el('button', { type: 'button', className: 'ttp-button ttp-quiet' }, ['Log out 🗝️']), 'profile.logout'),
				when('shell.profile.resend', act(el('button', { type: 'button', className: 'ttp-button ttp-quiet ttp-resend' }, ['Resend verification email 📬']), 'profile.resend'))
			])
		)
	);

const info = (): Node =>
	el('div', { className: 'ttp-info ttp-inset' }, [
		el('div', { className: 'ttp-name-row' }, [el('h1', { className: 'ttp-name' }, ['{shell.profile.name}']), slot('badges', 'profile-badges', 'ttp-badges', [])]),
		el('p', { className: 'ttp-handle' }, ['{shell.profile.identity}']),
		when('shell.profile.email.visible', el('p', { className: 'ttp-small ttp-text ttp-email' }, ['{shell.profile.email.text}'])),
		slot('bio', 'profile-bio', 'ttp-bio ttp-bio-text', ['A few words about this person.'], 'p'),
		when('shell.profile.bioPlaceholder', el('p', { className: 'ttp-bio ttp-muted' }, ['No bio yet ✍️'])),
		when('shell.profile.meta.visible', el('p', { className: 'ttp-meta' }, [calendar(), '{shell.profile.meta.text}'])),
		slot('relationships', 'profile-relationships', 'ttp-counts', [placeholder('Followers, following, friends and the follow buttons')]),
		when(
			'shell.profile.worn.visible',
			act(el('button', { type: 'button', className: 'ttp-chip', title: '{shell.profile.worn.title}' }, [el('span', { className: 'ttp-chip-label' }, ['{shell.profile.worn.label}'])]), 'profile.theme')
		),
		ownActions()
	]);

/** One section: its own Component, drawn only for a profile that is ready. */
const section = (key: string, name: string, description: string, rules: Rule[], className: string, children: Node[]): ShellComponentDef => ({
	key,
	name,
	description,
	args: [],
	render: el('tt-style', { rules }, [el('div', { className: `ttp-section ${className}` }, [when('shell.profile.ready', children)])])
});

/** Signed out, not found or still loading: what shows in place of the profile. */
export const thingtimeProfileStatusComponent: ShellComponentDef = {
	key: 'profile-status',
	name: 'Profile: page states',
	description: 'What the profile page shows when there is no profile to draw: the signed-out invitation, the not-found message and the loading placeholder. It draws nothing once a profile is ready.',
	args: [],
	render: el('tt-style', { rules: STATUS_RULES }, [el('div', { className: 'ttp-section ttp-status' }, [anonymous(), missing(), loading()])])
};

export const thingtimeProfileHeaderComponent = section(
	'profile-header',
	'Profile: header',
	'The top of a profile: the banner, the picture, the name, the badges, the bio, the counts and the actions.',
	HEADER_RULES,
	'ttp-header',
	[
		slot('banner', 'profile-banner', 'ttp-banner', [el('div', { className: 'ttp-banner-example' })]),
		el('div', { className: 'ttp-avatar-row ttp-inset' }, [slot('avatar', 'profile-avatar', 'ttp-avatar', [el('span', { className: 'ttp-avatar-example' })]), topActions()]),
		info()
	]
);

export const thingtimeProfileActivityComponent = section('profile-activity', 'Profile: activity', "The profile's activity graph: a year of their visible things, day by day.", SECTION_RULES, 'ttp-activity', [
	slot('heatmap', 'profile-heatmap', 'ttp-heatmap', [el('div', { className: 'ttp-inset' }, [placeholder('Activity graph')])])
]);

export const thingtimeProfileComposerComponent = section('profile-composer', 'Profile: composer', 'The post composer, on your own profile.', COMPOSER_RULES, 'ttp-compose', [
	slot('composer', 'profile-composer', 'ttp-composer ttp-gutter', [placeholder('Post composer')])
]);

export const thingtimeProfilePostsComponent = section('profile-posts', 'Profile: posts', "The profile's posts, with the advanced search over them.", POSTS_RULES, 'ttp-posts', [
	el('div', { className: 'ttp-tabs ttp-inset' }, [
		el('h2', { className: 'ttp-tab' }, [el('span', { className: 'ttp-tab-label' }, ['Posts']), el('span', { className: 'ttp-tab-bar', 'aria-hidden': 'true' })]),
		when(
			'shell.profile.filters.visible',
			act(
				el('button', { type: 'button', className: 'ttp-button ttp-quiet ttp-filters', 'aria-expanded': { ttIf: { arg: 'shell.profile.filters.open', then: 'true', else: 'false' } }, 'data-user-active': { ttIf: { arg: 'shell.profile.filters.active', then: 'true', else: 'false' } } }, [
					iconStart(sliders()),
					'{shell.profile.filters.label}'
				]),
				'profile.filters.toggle'
			)
		)
	]),
	slot('filters', 'profile-filters', 'ttp-panel ttp-gutter', [placeholder('Advanced search')]),
	slot('posts', 'profile-posts', 'ttp-list ttp-gutter', [placeholder('Posts')])
]);

/** The built-in page, top to bottom: one Component block per section. */
export const THINGTIME_PROFILE_SECTIONS: readonly ShellComponentDef[] = [thingtimeProfileStatusComponent, thingtimeProfileHeaderComponent, thingtimeProfileActivityComponent, thingtimeProfileComposerComponent, thingtimeProfilePostsComponent];

/** The built-in page's blocks. `id` names each block from its section's short name; `ref` gives a section's saved componentKey. */
export const profilePageBlocks = (id: (name: string) => string, ref: (key: string) => string): { id: string; type: 'component'; component: string }[] =>
	THINGTIME_PROFILE_SECTIONS.map((definition) => ({ id: id(definition.key.replace(/^profile-/, '')), type: 'component', component: ref(definition.key) }));
