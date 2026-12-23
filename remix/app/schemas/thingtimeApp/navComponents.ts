// The Thingtime app's navigation Components, as plain Component definitions.
//
// The Thingtime app suite (schemas/appSuites/thingtime.ts) seeds and installs
// these as saved Component Things, and its `nav-<variant>` pages place them. The
// app shell also reads them straight from this module, so a navigation style
// paints on first load without a database read and before the suite has been
// seeded. A viewer's own saved page (pageKey `thingtime-nav-<variant>`) replaces
// the definition here.
//
// Every template stays expandable into editable Builder blocks
// (Builder/templateBlocks.ts): plain elements, `{token}` text, ttIf children,
// ttMap/ttIf attribute values, ttAction/ttActionInputs and one tt-style root.
// The navigation never draws its own overlays: each control sends a shell
// command (`$ui` op `command`) and reads the `shell` scope, so the drawer,
// Commander, notifications, page menu and Lopu stay the app's own.
//
// Conventions the shell relies on:
//   • the root node is a tt-style with `container: true` (rules follow the
//     width left beside an open drawer, not the viewport);
//   • the authored root inside it fills the shell layer and lets clicks
//     through; each bar turns pointer events back on;
//   • `data-user-shell-inset="top" | "bottom"` marks the regions that page
//     content must stay clear of. The top region is 52px tall in every style.
//
// Keep this module free of heavy imports: the shell loads it on first paint.

export type ShellComponentArg = { name: string; type: 'string' | 'text' | 'number' | 'boolean' | 'enum' | 'color'; default?: unknown; values?: string[]; label?: string };

export type ShellComponentDef = {
	/** Suite-local key; the saved componentKey is `app-thingtime-<key>`. */
	key: string;
	name: string;
	description: string;
	args: ShellComponentArg[];
	render: Record<string, unknown>;
};

export const THINGTIME_NAV_VARIANTS = ['halo', 'command', 'orbit'] as const;
export type ThingtimeNavVariant = (typeof THINGTIME_NAV_VARIANTS)[number];

export const THINGTIME_APP_KEY = 'thingtime';
/** The saved componentKey (and system slug) of a Thingtime app Component. */
export const thingtimeComponentKey = (key: string) => `app-${THINGTIME_APP_KEY}-${key}`;

// ── authoring helpers ──────────────────────────────────────────────────────
export type Node = Record<string, unknown> | string;
export type Declarations = Record<string, string>;
export type Rule = { selector: string; declarations: Declarations; minWidth?: number; maxWidth?: number; containerMinWidth?: number; containerMaxWidth?: number; reducedMotion?: boolean };

export const el = (tag: string, props: Record<string, unknown> = {}, children: Node[] = []): Record<string, unknown> => ({ tag, props, children });
export const when = (arg: string, then: Node | Node[], otherwise?: Node | Node[]): Node => ({ ttIf: { arg, then, ...(otherwise === undefined ? {} : { else: otherwise }) } });
export const pressed = (arg: string) => ({ ttIf: { arg, then: 'true', else: 'false' } });

/** A button that sends one shell command. */
const control = (className: string, label: string, command: string, children: Node[], props: Record<string, unknown> = {}): Record<string, unknown> => ({
	tag: 'button',
	props: { type: 'button', className, 'aria-label': label, title: label, ...props },
	children,
	ttAction: '$ui',
	ttActionInputs: { op: 'command', name: command }
});

export const icon = (shapes: Node[], size = 18): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className: 'ttn-icon' }, shapes);
export const path = (d: string): Node => el('path', { d });

const ICONS = {
	menu: () => icon([path('M4 6h16'), path('M4 12h16'), path('M4 18h16')]),
	back: () => icon([path('m12 19-7-7 7-7'), path('M19 12H5')]),
	forward: () => icon([path('M5 12h14'), path('m12 5 7 7-7 7')]),
	refresh: () => icon([path('M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8'), path('M21 3v5h-5')]),
	search: (size = 16) => icon([el('circle', { cx: 11, cy: 11, r: 7 }), path('m20 20-3.5-3.5')], size),
	bell: (size = 19) => icon([path('M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9'), path('M10.3 21a1.94 1.94 0 0 0 3.4 0')], size),
	home: (size = 18) => icon([path('M3 10.5 12 3l9 7.5'), path('M5 9.5V21h14V9.5')], size),
	chevron: () => icon([path('m6 9 6 6 6-6')], 14)
};

/**
 * The viewer's navigation logo (Settings → Appearance → Navigation logo). The
 * app shell draws their saved logo inside the slot; the four-square mark in the
 * accent colour is what shows where no shell provides one.
 */
const logo = (size = 20): Node => {
	const square = (x: number, y: number, opacity?: number): Node => el('rect', { x, y, width: 1, height: 1, ...(opacity ? { opacity } : {}), className: 'ttn-logo-square' });
	return el('span', { className: 'ttn-logo-slot', 'data-user-shell-slot': 'logo' }, [
		el('svg', { width: size, height: size, viewBox: '0 0 3 3', 'aria-hidden': 'true', className: 'ttn-logo' }, [square(1, 0), square(0, 1), square(2, 1), square(1, 2, 0.55)])
	]);
};

export const RAINBOW = 'var(--tt-rainbow-1, #47b5e6), var(--tt-rainbow-2, #a555e8), var(--tt-rainbow-3, #f34a4a), var(--tt-rainbow-4, #ffbc48), var(--tt-rainbow-5, #58ca70), var(--tt-rainbow-1, #47b5e6)';
// `slide` moves the strip itself: animating its background-position would repaint the page every frame.
const KEYFRAMES = { slide: { to: { transform: 'translateX(-50%)' } }, spin: { to: { transform: 'rotate(1turn)' } }, pulse: { '50%': { opacity: '0.35' } } };

// Shared pieces. Class names are prefixed `ttn-` so they cannot collide with
// the app's own styles when a block is moved onto another page.
const navigationButtons = (className: string, tier: 'ttn-wide' | 'ttn-xl' = 'ttn-wide'): Node[] => [
	control(`${className} ${tier}`, 'Back', 'history.back', [ICONS.back()]),
	control(`${className} ${tier}`, 'Forward', 'history.forward', [ICONS.forward()]),
	control(`${className} ${tier}`, 'Refresh', 'page.reload', [ICONS.refresh()])
];

const editToggles = (className: string): Node[] => [
	when('shell.edit.editorAvailable', control(className, 'Switch between the editor and the raw view', 'editor.toggle', ['👀'], { 'aria-pressed': pressed('shell.edit.editorActive') })),
	when('shell.edit.toggleable', control(className, 'Edit this Thing', 'edit.toggle', ['🎨'], { 'aria-pressed': pressed('shell.edit.active') }))
];

// The unread count, as the classic bell shows it ("9+" past nine). The count is
// spoken through the control's label, so the badge itself stays out of the tree.
const unreadBadge = (): Node => when('shell.notifications.hasUnread', el('span', { className: 'ttn-badge', 'aria-hidden': 'true' }, ['{shell.notifications.badge}']));
const notificationsControl = (className: string, children: Node[]): Node =>
	when('shell.account.signedIn', control(className, 'Notifications', 'notifications.toggle', children, { 'aria-label': '{shell.notifications.label}' }));
const notifications = (className: string): Node => notificationsControl(`${className} ttn-stack`, [ICONS.bell(), unreadBadge()]);

/** The logo opens the page menu: a menu button, so it says whether the menu is open. */
const pageMenu = (className: string, children: Node[]): Node =>
	control(className, 'Page menu', 'page-menu.toggle', children, { 'aria-haspopup': 'menu', 'aria-expanded': pressed('shell.pageMenu.open') });

const lopuOrb = (size: 'sm' | 'lg' = 'sm'): Node =>
	el('span', { className: `ttn-orb ttn-orb-${size}`, 'aria-hidden': 'true' }, [
		el('span', { className: 'ttn-orb-ring' }),
		el('span', { className: 'ttn-orb-core' }, ['🦄']),
		// Lopu is working on a reply (the classic button's activity badge).
		when('shell.lopu.busy', el('span', { className: 'ttn-orb-busy' }))
	]);

const avatar = (): Node => el('span', { className: 'ttn-avatar', 'aria-hidden': 'true' }, [el('span', { className: 'ttn-avatar-core' }, ['{shell.account.initial}'])]);
/** The profile link, or Login for a visitor. The name shows from `nameTier` up. */
const account = (nameTier: 'ttn-wide' | 'ttn-xl' = 'ttn-wide'): Node =>
	when(
		'shell.account.signedIn',
		el('a', { href: '{shell.account.href}', className: 'ttn-account', 'aria-label': 'Your profile, {shell.account.name}', title: 'Your profile' }, [avatar(), el('span', { className: `${nameTier} ttn-name` }, ['{shell.account.name}'])]),
		el('a', { href: '{shell.account.href}', className: 'ttn-login' }, ['Login'])
	);

// The reset keeps element-level specificity (the root sits inside :where()), so
// it ties with the app's own `button`/`a` resets and wins by coming later, yet
// every single-class rule below (padding, background, colour) still beats it.
const BASE_RULES: Rule[] = [
	{ selector: '.ttn-root', declarations: { height: '100%', display: 'flex', 'flex-direction': 'column', 'justify-content': 'space-between', 'pointer-events': 'none', 'font-family': 'var(--tt-font-body, system-ui, sans-serif)', 'font-size': '14px', 'line-height': '1.2' } },
	{ selector: ':where(.ttn-root), :where(.ttn-root *)', declarations: { 'box-sizing': 'border-box' } },
	{ selector: ':where(.ttn-root) button, :where(.ttn-root) a', declarations: { font: 'inherit', color: 'inherit', border: '0', background: 'none', padding: '0', margin: '0', cursor: 'pointer', 'text-decoration': 'none' } },
	{ selector: '.ttn-root a:hover', declarations: { 'text-decoration': 'none' } },
	{ selector: '.ttn-root button:focus-visible, .ttn-root a:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px' } },
	{ selector: '.ttn-icon, .ttn-logo', declarations: { display: 'block', 'flex-shrink': '0' } },
	{ selector: '.ttn-logo-square', declarations: { fill: 'var(--tt-accent, hotpink)' } },
	{ selector: '.ttn-logo-slot', declarations: { display: 'inline-flex', 'align-items': 'center', 'flex-shrink': '0' } },
	// One grid cell shared by an icon and its badge: no absolute positioning.
	{ selector: '.ttn-stack', declarations: { display: 'grid', 'place-items': 'center' } },
	{ selector: '.ttn-stack > *', declarations: { 'grid-area': '1 / 1' } },
	{ selector: '.ttn-badge', declarations: { 'min-width': '16px', height: '16px', padding: '0 4px', 'border-radius': '8px', background: 'var(--tt-accent, hotpink)', color: 'var(--tt-on-accent, #fff)', 'font-size': '10px', 'font-weight': '700', 'line-height': '1', display: 'grid', 'place-items': 'center', 'align-self': 'start', 'justify-self': 'end', margin: '3px 2px 0 0' } },
	{ selector: '.ttn-orb', declarations: { display: 'grid', 'place-items': 'center', 'flex-shrink': '0' } },
	{ selector: '.ttn-orb > *', declarations: { 'grid-area': '1 / 1', 'border-radius': '50%' } },
	// A moving rainbow, for a parent that clips. Two gradients, each twice the parent's width.
	{ selector: '.ttn-rainbow', declarations: { display: 'block', width: '400%', height: '100%', background: `linear-gradient(90deg, ${RAINBOW})`, 'background-size': '50% 100%', animation: 'slide 6s linear infinite' } },
	{ selector: '.ttn-orb-ring', declarations: { width: '100%', height: '100%', background: `conic-gradient(${RAINBOW})`, animation: 'spin 6s linear infinite' } },
	{ selector: '.ttn-orb-core', declarations: { display: 'grid', 'place-items': 'center', 'line-height': '1' } },
	{ selector: '.ttn-orb-busy', declarations: { width: '10px', height: '10px', background: 'var(--tt-accent, hotpink)', 'align-self': 'start', 'justify-self': 'end', animation: 'pulse 1.2s ease-in-out infinite' } },
	{ selector: '.ttn-orb-sm', declarations: { width: '30px', height: '30px' } },
	{ selector: '.ttn-orb-sm .ttn-orb-core', declarations: { width: '24px', height: '24px', 'font-size': '14px' } },
	{ selector: '.ttn-orb-lg', declarations: { width: '58px', height: '58px' } },
	{ selector: '.ttn-orb-lg .ttn-orb-ring', declarations: { 'box-shadow': '0 0 22px 2px color-mix(in srgb, var(--tt-rainbow-2, #a555e8) 60%, transparent)' } },
	{ selector: '.ttn-orb-lg .ttn-orb-core', declarations: { width: '48px', height: '48px', 'font-size': '24px' } },
	{ selector: '.ttn-avatar', declarations: { width: '30px', height: '30px', padding: '2px', 'border-radius': '50%', background: `conic-gradient(${RAINBOW})`, display: 'grid', 'flex-shrink': '0' } },
	{ selector: '.ttn-avatar-core', declarations: { 'border-radius': '50%', display: 'grid', 'place-items': 'center', 'font-size': '12px', 'font-weight': '700' } },
	{ selector: '.ttn-account', declarations: { display: 'flex', 'align-items': 'center', gap: '8px', 'font-weight': '600', 'white-space': 'nowrap', 'flex-shrink': '0', padding: '0 5px' } },
	{ selector: '.ttn-name', declarations: { 'max-width': '110px', overflow: 'hidden', 'text-overflow': 'ellipsis' } },
	{ selector: '.ttn-login', declarations: { display: 'flex', 'align-items': 'center', 'font-weight': '600', 'white-space': 'nowrap', 'flex-shrink': '0', padding: '0 14px' } },
	{ selector: '.ttn-kbd', declarations: { height: '22px', padding: '0 7px', 'border-radius': '6px', 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)', 'font-size': '11px', display: 'flex', 'align-items': 'center', 'flex-shrink': '0' } },
	{ selector: '.ttn-emoji', declarations: { 'font-size': '16px', 'line-height': '1' } },
	// Three tiers, by the width the bar really has: `ttn-narrow` only on a phone,
	// `ttn-wide` from 760px (the bar has room for its structure) and `ttn-xl`
	// from 1040px (room for names, labels and shortcuts as well).
	{ selector: '.ttn-root .ttn-wide, .ttn-root .ttn-xl', declarations: { display: 'none' } },
	{ selector: '.ttn-root *', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const WIDE = 760;
const XL = 1040;
const wide = (selector: string, declarations: Declarations): Rule => ({ selector, declarations, containerMinWidth: WIDE });
const xl = (selector: string, declarations: Declarations): Rule => ({ selector, declarations, containerMinWidth: XL });
// Small phones: the classic bar tightens at the same two widths.
const upTo = (max: number, selector: string, declarations: Declarations): Rule => ({ selector, declarations, containerMaxWidth: max });
// Display values per tier, by element kind (the selectors out-rank the hide
// rule above; a later rule of equal weight wins).
const tierRules = (tier: 'wide' | 'xl', at: (selector: string, declarations: Declarations) => Rule): Rule[] => [
	at(`.ttn-root button.ttn-${tier}`, { display: 'grid' }),
	at(`.ttn-root span.ttn-${tier}, .ttn-root div.ttn-${tier}`, { display: 'flex' }),
	at(`.ttn-root span.ttn-name.ttn-${tier}`, { display: 'block' })
];
const WIDE_RULES: Rule[] = [
	...tierRules('wide', wide),
	wide('.ttn-root button.ttn-command-prompt', { display: 'flex' }),
	wide('.ttn-root .ttn-narrow', { display: 'none' }),
	...tierRules('xl', xl),
	xl('.ttn-name', { 'max-width': '190px' })
];
const styled = (rules: Rule[], children: Node[]): Record<string, unknown> => el('tt-style', { container: true, keyframes: KEYFRAMES, rules: [...BASE_RULES, ...WIDE_RULES, ...rules] }, children);

// ── Halo: a floating glass island with a moving rainbow rim ────────────────
const HALO_RULES: Rule[] = [
	{ selector: '.ttn-halo-top', declarations: { height: '52px', padding: '6px 10px 0', display: 'flex', 'justify-content': 'center' } },
	{ selector: '.ttn-halo-rim', declarations: { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)', 'grid-template-rows': '100%', width: '100%', 'max-width': '1040px', height: '46px', 'border-radius': '23px', 'box-shadow': '0 14px 30px -16px color-mix(in srgb, var(--tt-rainbow-2, #a555e8) 70%, transparent)', 'pointer-events': 'auto' } },
	{ selector: '.ttn-halo-sheen', declarations: { 'grid-area': '1 / 1', overflow: 'hidden', 'border-radius': '23px' } },
	{ selector: '.ttn-halo-sheen .ttn-rainbow', declarations: { 'animation-duration': '9s' } },
	{ selector: '.ttn-halo-bar', declarations: { 'grid-area': '1 / 1', margin: '1.5px', display: 'flex', 'align-items': 'center', gap: '2px', padding: '0 3px', 'border-radius': '22px', background: 'color-mix(in srgb, var(--tt-card, #fff) 92%, transparent)', 'backdrop-filter': 'blur(14px) saturate(1.4)', color: 'var(--tt-ink, #15151c)' } },
	{ selector: '.ttn-halo-hit', declarations: { width: '40px', height: '40px', 'border-radius': '50%', display: 'grid', 'place-items': 'center', 'flex-shrink': '0', transition: 'background .15s' } },
	{ selector: '.ttn-halo-hit:hover, .ttn-halo .ttn-account:hover, .ttn-halo .ttn-login:hover', declarations: { background: 'var(--tt-surface-hover, rgba(21,21,28,.07))' } },
	{ selector: '.ttn-halo-hit[aria-pressed="true"]', declarations: { background: 'var(--tt-accent-tint, rgba(255,105,180,.18))' } },
	{ selector: '.ttn-halo-rule', declarations: { width: '1px', height: '20px', background: 'var(--tt-border, #dcdce4)', margin: '0 4px', 'flex-shrink': '0' } },
	{ selector: '.ttn-halo-search', declarations: { flex: '1 1 0', 'min-width': '0', height: '36px', margin: '0 3px', padding: '0 6px 0 12px', 'border-radius': '18px', background: 'var(--tt-surface-alt, #eeeef3)', color: 'var(--tt-muted, #55576a)', display: 'flex', 'align-items': 'center', gap: '8px', 'text-align': 'left' } },
	{ selector: '.ttn-halo-search:hover', declarations: { color: 'var(--tt-ink, #15151c)' } },
	{ selector: '.ttn-halo-place', declarations: { height: '24px', padding: '0 9px', 'border-radius': '12px', background: 'var(--tt-card, #fff)', color: 'var(--tt-ink, #15151c)', 'font-weight': '600', 'font-size': '13px', 'align-items': 'center', 'flex-shrink': '0', 'white-space': 'nowrap' } },
	{ selector: '.ttn-halo-hint', declarations: { flex: '1 1 0', 'min-width': '0', 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis' } },
	{ selector: '.ttn-halo .ttn-kbd', declarations: { background: 'var(--tt-card, #fff)', border: '1px solid var(--tt-border, #dcdce4)' } },
	{ selector: '.ttn-halo-lopu', declarations: { height: '38px', padding: '0 4px', 'border-radius': '19px', display: 'flex', 'align-items': 'center', gap: '8px', 'flex-shrink': '0', 'white-space': 'nowrap', 'font-weight': '600' } },
	{ selector: '.ttn-halo .ttn-orb-core', declarations: { background: 'var(--tt-card, #fff)' } },
	{ selector: '.ttn-halo .ttn-avatar-core', declarations: { background: 'var(--tt-ink, #15151c)', color: 'var(--tt-card, #fff)' } },
	{ selector: '.ttn-halo .ttn-badge', declarations: { border: '2px solid var(--tt-card, #fff)' } },
	{ selector: '.ttn-halo .ttn-orb-busy', declarations: { border: '2px solid var(--tt-card, #fff)' } },
	{ selector: '.ttn-halo .ttn-account, .ttn-halo .ttn-login', declarations: { height: '38px', 'border-radius': '19px' } },
	xl('.ttn-halo-lopu', { padding: '0 14px 0 4px', background: 'var(--tt-ink, #15151c)', color: 'var(--tt-card, #fff)' }),
	// Under 400px the search pill becomes its icon, so every control keeps a
	// tappable size even with both edit toggles showing.
	upTo(400, '.ttn-halo-top', { padding: '6px 4px 0' }),
	upTo(400, '.ttn-halo-bar', { gap: '0' }),
	upTo(400, '.ttn-halo-hit', { width: '36px', height: '36px' }),
	upTo(400, '.ttn-halo-search', { flex: '0 0 36px', margin: '0 auto 0 0', padding: '0', 'justify-content': 'center' }),
	upTo(400, '.ttn-halo-hint', { display: 'none' }),
	upTo(340, '.ttn-halo .ttn-account', { padding: '0' }),
	xl('.ttn-halo .ttn-account', { padding: '0 12px 0 5px' })
];

const halo: ShellComponentDef = {
	key: 'nav-halo',
	name: 'Halo navigation',
	description: 'A floating glass bar with a moving rainbow rim: drawer, page menu, history, search, Lopu, notifications and your profile.',
	args: [],
	render: styled(HALO_RULES, [
		el('div', { className: 'ttn-root ttn-halo' }, [
			el('div', { className: 'ttn-halo-top', 'data-user-shell-inset': 'top' }, [
				el('div', { className: 'ttn-halo-rim' }, [
					el('span', { className: 'ttn-halo-sheen', 'aria-hidden': 'true' }, [el('span', { className: 'ttn-rainbow' })]),
					el('nav', { className: 'ttn-halo-bar', 'aria-label': 'Main navigation' }, [
						control('ttn-halo-hit', 'Open the drawer', 'drawer.toggle', [ICONS.menu()]),
						pageMenu('ttn-halo-hit', [logo(20)]),
						el('span', { className: 'ttn-halo-rule ttn-wide', 'aria-hidden': 'true' }),
						control('ttn-halo-hit ttn-wide', 'Home', 'home.open', [ICONS.home()]),
						...navigationButtons('ttn-halo-hit'),
						control('ttn-halo-search', 'Search or run a command', 'search.open', [
							ICONS.search(),
							el('span', { className: 'ttn-halo-place ttn-xl' }, ['{shell.place}']),
							el('span', { className: 'ttn-halo-hint' }, ['Search or ask Lopu']),
							el('span', { className: 'ttn-kbd ttn-xl', 'aria-hidden': 'true' }, ['⌘K'])
						]),
						...editToggles('ttn-halo-hit ttn-emoji'),
						when('shell.lopu.available', control('ttn-halo-lopu', 'Ask Lopu', 'lopu.toggle', [lopuOrb(), el('span', { className: 'ttn-xl' }, ['Ask Lopu'])], { 'aria-pressed': pressed('shell.lopu.open') })),
						notifications('ttn-halo-hit'),
						account()
					])
				])
			])
		])
	])
};

// ── Command: a dark command bar with a live rainbow hairline ───────────────
const COMMAND_RULES: Rule[] = [
	{ selector: '.ttn-command-top', declarations: { height: '52px', display: 'flex', 'flex-direction': 'column', background: 'var(--tt-dark-bg, #0a0a0f)', color: 'var(--tt-dark-text, #f2f2f7)', 'pointer-events': 'auto' } },
	// The prompt takes the space the two groups leave, so nothing can overlap.
	{ selector: '.ttn-command-bar', declarations: { height: '50px', display: 'grid', 'grid-template-columns': 'minmax(0, 1fr) auto', 'align-items': 'center', gap: '8px', padding: '0 6px' } },
	{ selector: '.ttn-command-line', declarations: { overflow: 'hidden', height: '2px', 'box-shadow': '0 0 16px 1px color-mix(in srgb, var(--tt-rainbow-2, #a555e8) 80%, transparent)' } },
	{ selector: '.ttn-command-group', declarations: { display: 'flex', 'align-items': 'center', gap: '2px', 'min-width': '0' } },
	{ selector: '.ttn-command-end', declarations: { 'justify-content': 'flex-end' } },
	{ selector: '.ttn-command-hit', declarations: { width: '40px', height: '40px', 'border-radius': '10px', display: 'grid', 'place-items': 'center', 'flex-shrink': '0', transition: 'background .15s' } },
	{ selector: '.ttn-command-hit:hover, .ttn-command-crumb:hover, .ttn-command .ttn-account:hover, .ttn-command .ttn-login:hover', declarations: { background: 'color-mix(in srgb, var(--tt-dark-text, #fff) 10%, transparent)' } },
	{ selector: '.ttn-command-hit[aria-pressed="true"]', declarations: { background: 'color-mix(in srgb, var(--tt-dark-text, #fff) 16%, transparent)' } },
	{ selector: '.ttn-command-crumb', declarations: { height: '40px', padding: '0 8px', 'border-radius': '10px', display: 'flex', 'align-items': 'center', gap: '6px', 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)', 'white-space': 'nowrap', 'min-width': '0', 'max-width': '260px' } },
	{ selector: '.ttn-command-root', declarations: { color: 'var(--tt-dark-muted, #8e90a3)' } },
	{ selector: '.ttn-command-place', declarations: { overflow: 'hidden', 'text-overflow': 'ellipsis', 'text-transform': 'lowercase', 'font-weight': '500' } },
	{ selector: '.ttn-command-rule', declarations: { width: '1px', height: '20px', background: 'var(--tt-dark-border, #262633)', margin: '0 6px', 'flex-shrink': '0' } },
	{ selector: '.ttn-command-prompt', declarations: { width: '100%', 'max-width': '520px', 'justify-self': 'center', height: '36px', padding: '0 8px 0 12px', 'border-radius': '10px', 'align-items': 'center', gap: '10px', 'text-align': 'left', 'min-width': '0', background: 'var(--tt-dark-chrome, #14141c)', border: '1px solid var(--tt-dark-border, #3a3a4c)', color: 'var(--tt-dark-muted, #a0a2b4)' } },
	{ selector: '.ttn-command-prompt:hover', declarations: { 'border-color': 'var(--tt-dark-muted, #8e90a3)', color: 'var(--tt-dark-text, #f2f2f7)' } },
	{ selector: '.ttn-command-caret', declarations: { 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)', 'font-size': '16px', color: 'var(--tt-accent, hotpink)' } },
	{ selector: '.ttn-command-hint', declarations: { flex: '1 1 0', 'min-width': '0', 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis' } },
	{ selector: '.ttn-command .ttn-kbd', declarations: { background: 'color-mix(in srgb, var(--tt-dark-text, #fff) 8%, transparent)', border: '1px solid var(--tt-dark-border, #33334a)', color: 'var(--tt-dark-text, #c8c9d6)' } },
	{ selector: '.ttn-command .ttn-orb-core, .ttn-command .ttn-avatar-core', declarations: { background: 'var(--tt-dark-bg, #0a0a0f)', color: 'var(--tt-dark-text, #fff)' } },
	{ selector: '.ttn-command .ttn-badge, .ttn-command .ttn-orb-busy', declarations: { border: '2px solid var(--tt-dark-bg, #0a0a0f)' } },
	{ selector: '.ttn-command .ttn-account, .ttn-command .ttn-login', declarations: { height: '40px', 'border-radius': '10px' } },
	wide('.ttn-command-bar', { 'grid-template-columns': 'auto minmax(0, 1fr) auto', padding: '0 10px' }),
	upTo(400, '.ttn-command-bar', { gap: '4px', padding: '0 4px' }),
	upTo(400, '.ttn-command-group', { gap: '0' }),
	upTo(400, '.ttn-command-hit', { width: '36px', height: '36px' }),
	upTo(400, '.ttn-command-crumb', { padding: '0 4px' }),
	upTo(400, '.ttn-command .ttn-account', { padding: '0 2px' }),
	// At 340px the place name gives way; Home stays in the page menu.
	upTo(340, '.ttn-command-crumb', { display: 'none' }),
	xl('.ttn-command .ttn-account', { padding: '0 10px 0 5px' })
];

const command: ShellComponentDef = {
	key: 'nav-command',
	name: 'Command navigation',
	description: 'A dark command bar with a breadcrumb, a centred prompt for search and Lopu, and a moving rainbow hairline.',
	args: [],
	render: styled(COMMAND_RULES, [
		el('div', { className: 'ttn-root ttn-command' }, [
			el('div', { className: 'ttn-command-top', 'data-user-shell-inset': 'top' }, [
				el('nav', { className: 'ttn-command-bar', 'aria-label': 'Main navigation' }, [
					el('div', { className: 'ttn-command-group' }, [
						control('ttn-command-hit', 'Open the drawer', 'drawer.toggle', [ICONS.menu()]),
						pageMenu('ttn-command-hit', [logo(20)]),
						control('ttn-command-crumb', 'Home', 'home.open', [el('span', { className: 'ttn-command-root ttn-xl' }, ['thingtime /']), el('span', { className: 'ttn-command-place' }, ['{shell.place}'])]),
						el('span', { className: 'ttn-command-rule ttn-wide', 'aria-hidden': 'true' }),
						...navigationButtons('ttn-command-hit')
					]),
					control('ttn-command-prompt ttn-wide', 'Ask Lopu or search', 'search.open', [
						el('span', { className: 'ttn-command-caret', 'aria-hidden': 'true' }, ['›']),
						el('span', { className: 'ttn-command-hint' }, ['Ask Lopu or search']),
						el('span', { className: 'ttn-kbd', 'aria-hidden': 'true' }, ['⌘K'])
					]),
					el('div', { className: 'ttn-command-group ttn-command-end' }, [
						control('ttn-command-hit ttn-narrow', 'Search', 'search.open', [ICONS.search(18)]),
						...editToggles('ttn-command-hit ttn-emoji'),
						when('shell.lopu.available', control('ttn-command-hit', 'Ask Lopu', 'lopu.toggle', [lopuOrb()], { 'aria-pressed': pressed('shell.lopu.open') })),
						notifications('ttn-command-hit'),
						account()
					])
				]),
				el('div', { className: 'ttn-command-line', 'aria-hidden': 'true' }, [el('span', { className: 'ttn-rainbow' })])
			])
		])
	])
};

// ── Orbit: a quiet page bar on top, a thumb dock below ─────────────────────
const dockItem = (label: string, commandName: string, children: Node[]): Node => control('ttn-orbit-dock-item', label, commandName, children);
const tab = (label: string, href: string, section: string): Node =>
	el(
		'a',
		{
			href,
			className: { ttMap: { arg: 'shell.section', values: { [section]: 'ttn-orbit-tab ttn-orbit-on' }, default: 'ttn-orbit-tab' } },
			'aria-current': { ttMap: { arg: 'shell.section', values: { [section]: 'page' }, default: 'false' } }
		},
		[label]
	);

const ORBIT_RULES: Rule[] = [
	{ selector: '.ttn-orbit-top', declarations: { height: '52px', display: 'grid', 'grid-template-columns': 'minmax(0, 1fr) auto', 'align-items': 'center', gap: '8px', padding: '0 6px', background: 'color-mix(in srgb, var(--tt-card, #fff) 88%, transparent)', 'backdrop-filter': 'blur(14px)', 'border-bottom': '1px solid var(--tt-border, #e4e4eb)', color: 'var(--tt-ink, #15151c)', 'pointer-events': 'auto' } },
	{ selector: '.ttn-orbit-group', declarations: { display: 'flex', 'align-items': 'center', gap: '2px', 'min-width': '0' } },
	{ selector: '.ttn-orbit-end', declarations: { 'justify-content': 'flex-end' } },
	{ selector: '.ttn-orbit-hit', declarations: { width: '40px', height: '40px', 'border-radius': '50%', display: 'grid', 'place-items': 'center', 'flex-shrink': '0', transition: 'background .15s' } },
	{ selector: '.ttn-orbit-hit:hover, .ttn-orbit-title:hover, .ttn-orbit-search:hover, .ttn-orbit .ttn-account:hover, .ttn-orbit .ttn-login:hover', declarations: { background: 'var(--tt-surface-hover, rgba(21,21,28,.07))' } },
	{ selector: '.ttn-orbit-hit[aria-pressed="true"]', declarations: { background: 'var(--tt-accent-tint, rgba(255,105,180,.18))' } },
	{ selector: '.ttn-orbit-title', declarations: { height: '40px', padding: '0 12px 0 10px', 'border-radius': '20px', display: 'flex', 'align-items': 'center', gap: '9px', 'min-width': '0', 'font-family': 'var(--tt-font-heading, system-ui, sans-serif)', 'font-size': '17px', 'font-weight': '700', 'letter-spacing': '-0.01em', 'white-space': 'nowrap' } },
	{ selector: '.ttn-orbit-place', declarations: { overflow: 'hidden', 'text-overflow': 'ellipsis' } },
	{ selector: '.ttn-orbit-tabs', declarations: { height: '42px', padding: '3px', 'border-radius': '21px', background: 'var(--tt-dark-bg, #15151c)', border: '1px solid var(--tt-dark-border, #2a2a33)', 'align-items': 'center', gap: '2px', 'box-shadow': '0 14px 28px -16px color-mix(in srgb, var(--tt-rainbow-2, #a555e8) 80%, transparent)' } },
	{ selector: '.ttn-orbit-tab', declarations: { height: '34px', padding: '0 16px', 'border-radius': '17px', display: 'flex', 'align-items': 'center', 'font-weight': '600', 'white-space': 'nowrap', color: 'var(--tt-dark-muted, #b9bacb)', transition: 'background .15s' } },
	{ selector: '.ttn-orbit-tab:hover', declarations: { background: 'color-mix(in srgb, var(--tt-dark-text, #fff) 10%, transparent)' } },
	{ selector: '.ttn-orbit-on', declarations: { background: 'color-mix(in srgb, var(--tt-dark-text, #fff) 16%, transparent)', color: 'var(--tt-dark-text, #fff)' } },
	{ selector: '.ttn-orbit-search', declarations: { height: '40px', 'min-width': '40px', 'border-radius': '20px', 'place-items': 'center', 'align-items': 'center', gap: '8px', 'white-space': 'nowrap', color: 'var(--tt-muted, #55576a)' } },
	{ selector: '.ttn-orbit .ttn-kbd', declarations: { background: 'var(--tt-card, #fff)', border: '1px solid var(--tt-border, #dcdce4)' } },
	{ selector: '.ttn-orbit-top .ttn-orb-core', declarations: { background: 'var(--tt-card, #fff)' } },
	{ selector: '.ttn-orbit .ttn-avatar-core', declarations: { background: 'var(--tt-ink, #15151c)', color: 'var(--tt-card, #fff)' } },
	{ selector: '.ttn-orbit-top .ttn-badge, .ttn-orbit-top .ttn-orb-busy', declarations: { border: '2px solid var(--tt-card, #fff)' } },
	{ selector: '.ttn-orbit-dock .ttn-orb-busy', declarations: { width: '14px', height: '14px', border: '3px solid var(--tt-dark-bg, #15151c)' } },
	{ selector: '.ttn-orbit .ttn-account, .ttn-orbit .ttn-login', declarations: { height: '40px', 'border-radius': '20px' } },
	// The dock: thumb reach on a phone, hidden once the bar has room for tabs.
	{ selector: '.ttn-orbit-bottom', declarations: { padding: '26px 14px calc(12px + env(safe-area-inset-bottom, 0px))', display: 'flex', 'justify-content': 'center' } },
	{ selector: '.ttn-orbit-dock', declarations: { width: '100%', 'max-width': '460px', height: '62px', padding: '0 5px', 'border-radius': '31px', background: 'var(--tt-dark-bg, #15151c)', border: '1px solid var(--tt-dark-border, #2a2a33)', color: 'var(--tt-dark-muted, #b9bacb)', display: 'flex', 'align-items': 'center', gap: '2px', 'box-shadow': '0 20px 40px -18px color-mix(in srgb, var(--tt-rainbow-2, #a555e8) 90%, transparent)', 'pointer-events': 'auto' } },
	{ selector: '.ttn-orbit-dock-item', declarations: { flex: '1 1 0', 'min-width': '0', height: '52px', 'border-radius': '16px', display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'justify-content': 'center', gap: '3px', 'font-size': '11px', 'font-weight': '600', transition: 'background .15s' } },
	{ selector: '.ttn-orbit-dock-item:hover', declarations: { background: 'color-mix(in srgb, var(--tt-dark-text, #fff) 10%, transparent)', color: 'var(--tt-dark-text, #fff)' } },
	{ selector: '.ttn-orbit-dock .ttn-badge', declarations: { border: '2px solid var(--tt-dark-bg, #15151c)', margin: '-4px -9px 0 0' } },
	{ selector: '.ttn-orbit-lift', declarations: { 'margin-top': '-24px', 'border-radius': '50%', 'flex-shrink': '0', display: 'grid', 'place-items': 'center', width: '66px', height: '66px', background: 'var(--tt-page-bg, #f4f4f7)' } },
	{ selector: '.ttn-orbit-dock .ttn-orb-core', declarations: { background: 'var(--tt-dark-bg, #15151c)' } },
	wide('.ttn-orbit-top', { 'grid-template-columns': 'auto minmax(0, 1fr) auto', padding: '0 12px' }),
	wide('.ttn-orbit-tabs', { 'justify-self': 'center' }),
	wide('.ttn-orbit-bottom', { display: 'none' }),
	xl('.ttn-root button.ttn-orbit-search', { display: 'flex', padding: '0 12px' }),
	xl('.ttn-orbit .ttn-account', { padding: '0 12px 0 5px' })
];

const orbit: ShellComponentDef = {
	key: 'nav-orbit',
	name: 'Orbit navigation',
	description: 'A quiet page bar with section tabs on a wide screen, and a thumb dock with Lopu at its centre on a phone.',
	args: [],
	render: styled(ORBIT_RULES, [
		el('div', { className: 'ttn-root ttn-orbit' }, [
			el('nav', { className: 'ttn-orbit-top', 'aria-label': 'Page bar', 'data-user-shell-inset': 'top' }, [
				el('div', { className: 'ttn-orbit-group' }, [
					control('ttn-orbit-hit ttn-wide', 'Open the drawer', 'drawer.toggle', [ICONS.menu()]),
					pageMenu('ttn-orbit-title', [logo(20), el('span', { className: 'ttn-orbit-place' }, ['{shell.place}']), ICONS.chevron()]),
					...navigationButtons('ttn-orbit-hit', 'ttn-xl')
				]),
				el('div', { className: 'ttn-orbit-tabs ttn-wide', role: 'group', 'aria-label': 'Sections' }, [tab('Feed', '/', ''), tab('Things', '/things', 'things'), tab('Builder', '/builder', 'builder'), tab('Messages', '/messages', 'messages')]),
				el('div', { className: 'ttn-orbit-group ttn-orbit-end' }, [
					control('ttn-orbit-search ttn-wide', 'Search', 'search.open', [ICONS.search(), el('span', { className: 'ttn-xl' }, ['Search']), el('span', { className: 'ttn-kbd ttn-xl', 'aria-hidden': 'true' }, ['⌘K'])]),
					...editToggles('ttn-orbit-hit ttn-emoji'),
					when('shell.lopu.available', control('ttn-orbit-hit ttn-wide', 'Ask Lopu', 'lopu.toggle', [lopuOrb()], { 'aria-pressed': pressed('shell.lopu.open') })),
					notificationsControl('ttn-orbit-hit ttn-stack ttn-wide', [ICONS.bell(), unreadBadge()]),
					account('ttn-xl')
				])
			]),
			el('div', { className: 'ttn-orbit-bottom', 'data-user-shell-inset': 'bottom' }, [
				el('nav', { className: 'ttn-orbit-dock', 'aria-label': 'Main navigation' }, [
					dockItem('Home', 'home.open', [ICONS.home(20), el('span', {}, ['Home'])]),
					dockItem('Search', 'search.open', [ICONS.search(20), el('span', {}, ['Search'])]),
					when('shell.lopu.available', control('ttn-orbit-lift', 'Ask Lopu', 'lopu.toggle', [lopuOrb('lg')], { 'aria-pressed': pressed('shell.lopu.open') })),
					notificationsControl('ttn-orbit-dock-item', [el('span', { className: 'ttn-stack' }, [ICONS.bell(20), unreadBadge()]), el('span', {}, ['Alerts'])]),
					dockItem('Open the drawer', 'drawer.toggle', [ICONS.menu(), el('span', {}, ['Menu'])])
				])
			])
		])
	])
};

export const thingtimeNavComponents: Record<ThingtimeNavVariant, ShellComponentDef> = { halo, command, orbit };

export const THINGTIME_NAV_LABELS: Record<ThingtimeNavVariant, { label: string; blurb: string }> = {
	halo: { label: 'Halo', blurb: 'Floating glass bar with a rainbow rim' },
	command: { label: 'Command', blurb: 'Dark command bar with a centred prompt' },
	orbit: { label: 'Orbit', blurb: 'Page bar on top, thumb dock on a phone' }
};
