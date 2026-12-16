// The Thingtime app's Settings Component: appearance choices drawn from plain,
// editable template blocks. Each choice sends the shell command
// `preference.set` and reads its current value from `shell.preferences`, so
// the Component holds no state of its own and stays in step with the native
// Settings page. The remaining settings tabs are linked, not rebuilt: account,
// security and password controls keep their native verification flows.

import { BUILTIN_THEMES } from '../../theme/tokens';
import { SETTINGS_TABS, settingsTabHref } from '../../components/Settings/settingsTabs';
import { THINGTIME_NAV_LABELS, THINGTIME_NAV_VARIANTS, type ShellComponentDef } from './navComponents';

type Node = Record<string, unknown> | string;
type Rule = { selector: string; declarations: Record<string, string>; containerMinWidth?: number; reducedMotion?: boolean };

const el = (tag: string, props: Record<string, unknown> = {}, children: Node[] = []): Record<string, unknown> => ({ tag, props, children });
const span = (className: string, children: Node[] = [], props: Record<string, unknown> = {}): Node => el('span', { className, ...props }, children);

/** A choice button: pressed when the preference already holds its value. */
const choice = (className: string, key: string, scopePath: string, value: string, label: string, children: Node[]): Node => ({
	tag: 'button',
	props: { type: 'button', className, 'aria-label': label, 'aria-pressed': { ttIf: { arg: scopePath, equals: value, then: 'true', else: 'false' } } },
	children,
	ttAction: '$ui',
	ttActionInputs: { op: 'command', name: 'preference.set', key, value }
});

const section = (eyebrow: string, title: string, help: string, children: Node[]): Node =>
	el('section', { className: 'tts-card' }, [el('p', { className: 'tts-eyebrow' }, [eyebrow]), el('h2', { className: 'tts-title' }, [title]), el('p', { className: 'tts-help' }, [help]), ...children]);

// A small drawing of each navigation style, made of plain spans.
const MINI: Record<string, Node[]> = {
	classic: [span('tts-mini-bar tts-mini-plain', [span('tts-mini-dot'), span('tts-mini-fill'), span('tts-mini-dot'), span('tts-mini-dot')])],
	halo: [span('tts-mini-rim', [span('tts-mini-bar tts-mini-island', [span('tts-mini-dot'), span('tts-mini-fill'), span('tts-mini-dot')])])],
	command: [span('tts-mini-bar tts-mini-dark', [span('tts-mini-dot'), span('tts-mini-fill'), span('tts-mini-dot')]), span('tts-mini-line')],
	orbit: [span('tts-mini-bar tts-mini-plain', [span('tts-mini-dot'), span('tts-mini-fill')]), span('tts-mini-dock', [span('tts-mini-dot'), span('tts-mini-orb'), span('tts-mini-dot')])]
};

const NAV_CHOICES: Array<{ value: string; label: string; blurb: string }> = [
	{ value: 'classic', label: 'Classic', blurb: 'The original bar' },
	...THINGTIME_NAV_VARIANTS.map((value) => ({ value, ...THINGTIME_NAV_LABELS[value] }))
];

const RAINBOW = 'var(--tt-rainbow-1, #47b5e6), var(--tt-rainbow-2, #a555e8), var(--tt-rainbow-3, #f34a4a), var(--tt-rainbow-4, #ffbc48), var(--tt-rainbow-5, #58ca70), var(--tt-rainbow-1, #47b5e6)';

const RULES: Rule[] = [
	{ selector: '.tts-root', declarations: { display: 'flex', 'flex-direction': 'column', gap: '16px', 'font-family': 'var(--tt-font-body, system-ui, sans-serif)', color: 'var(--tt-text, #4a4a55)', 'font-size': '15px', 'line-height': '1.45' } },
	{ selector: ':where(.tts-root), :where(.tts-root *)', declarations: { 'box-sizing': 'border-box' } },
	{ selector: ':where(.tts-root) button, :where(.tts-root) a', declarations: { font: 'inherit', color: 'inherit', background: 'none', margin: '0', cursor: 'pointer', 'text-decoration': 'none' } },
	{ selector: '.tts-root button:focus-visible, .tts-root a:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px' } },
	{ selector: '.tts-card', declarations: { background: 'var(--tt-card, #fff)', border: '1px solid var(--tt-border, #e4e4eb)', 'border-radius': 'var(--tt-radius-xl, 18px)', padding: '20px', display: 'flex', 'flex-direction': 'column', gap: '8px' } },
	{ selector: '.tts-eyebrow', declarations: { margin: '0', 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)', 'font-size': '11px', 'letter-spacing': '0.12em', 'text-transform': 'uppercase', color: 'var(--tt-muted, #5e6070)' } },
	{ selector: '.tts-title', declarations: { margin: '0', 'font-family': 'var(--tt-font-heading, system-ui, sans-serif)', 'font-size': '22px', 'line-height': '1.15', 'letter-spacing': '-0.01em', color: 'var(--tt-ink, #15151c)' } },
	{ selector: '.tts-help', declarations: { margin: '0 0 6px', color: 'var(--tt-muted, #5e6070)', 'max-width': '60ch' } },
	{ selector: '.tts-options', declarations: { display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', gap: '10px' } },
	{ selector: '.tts-options', containerMinWidth: 620, declarations: { 'grid-template-columns': 'repeat(4, minmax(0, 1fr))' } },
	{ selector: '.tts-option', declarations: { 'min-height': '44px', padding: '10px', 'border-radius': 'var(--tt-radius-lg, 14px)', border: '1px solid var(--tt-border, #e4e4eb)', background: 'var(--tt-surface, #fafafb)', display: 'flex', 'flex-direction': 'column', 'align-items': 'stretch', gap: '8px', 'text-align': 'left', transition: 'border-color .15s, box-shadow .15s' } },
	{ selector: '.tts-option:hover', declarations: { 'border-color': 'var(--tt-muted, #8a8a96)' } },
	{ selector: '.tts-option[aria-pressed="true"]', declarations: { 'border-color': 'var(--tt-accent, hotpink)', 'box-shadow': '0 0 0 2px var(--tt-accent-tint, rgba(255,105,180,.25))' } },
	{ selector: '.tts-label', declarations: { 'font-weight': '700', color: 'var(--tt-ink, #15151c)' } },
	{ selector: '.tts-blurb', declarations: { 'font-size': '13px', color: 'var(--tt-muted, #5e6070)' } },
	{ selector: '.tts-row', declarations: { 'flex-direction': 'row', 'align-items': 'center' } },
	{ selector: '.tts-swatch', declarations: { width: '100%', height: '34px', 'border-radius': '9px', border: '1px solid var(--tt-border, #e4e4eb)', display: 'flex', 'align-items': 'center', gap: '5px', padding: '0 8px' } },
	{ selector: '.tts-chip', declarations: { width: '14px', height: '14px', 'border-radius': '50%', 'flex-shrink': '0' } },
	// the miniature navigation drawings
	{ selector: '.tts-mini', declarations: { height: '64px', 'border-radius': '9px', background: 'var(--tt-page-bg, #f4f4f7)', border: '1px solid var(--tt-border, #e4e4eb)', padding: '5px', display: 'flex', 'flex-direction': 'column', 'justify-content': 'space-between', overflow: 'hidden' } },
	{ selector: '.tts-mini-bar', declarations: { height: '14px', display: 'flex', 'align-items': 'center', gap: '3px', padding: '0 4px' } },
	{ selector: '.tts-mini-plain', declarations: { background: 'var(--tt-card, #fff)', 'border-radius': '3px', border: '1px solid var(--tt-border, #e4e4eb)' } },
	{ selector: '.tts-mini-rim', declarations: { padding: '1.5px', 'border-radius': '9px', background: `linear-gradient(90deg, ${RAINBOW})` } },
	{ selector: '.tts-mini-island', declarations: { background: 'var(--tt-card, #fff)', 'border-radius': '8px' } },
	{ selector: '.tts-mini-dark', declarations: { background: 'var(--tt-dark-bg, #15151c)', 'border-radius': '3px 3px 0 0' } },
	{ selector: '.tts-mini-line', declarations: { height: '2px', background: `linear-gradient(90deg, ${RAINBOW})`, 'margin-bottom': 'auto' } },
	{ selector: '.tts-mini-dock', declarations: { height: '14px', margin: '0 12px', 'border-radius': '7px', background: 'var(--tt-dark-bg, #15151c)', display: 'flex', 'align-items': 'center', 'justify-content': 'space-around' } },
	{ selector: '.tts-mini-dot', declarations: { width: '6px', height: '6px', 'border-radius': '50%', background: 'var(--tt-muted, #8a8a96)', 'flex-shrink': '0' } },
	{ selector: '.tts-mini-fill', declarations: { flex: '1 1 0', height: '6px', 'border-radius': '3px', background: 'var(--tt-surface-alt, #e7e7ee)' } },
	{ selector: '.tts-mini-orb', declarations: { width: '10px', height: '10px', 'border-radius': '50%', background: `conic-gradient(${RAINBOW})`, 'flex-shrink': '0' } },
	{ selector: '.tts-links', declarations: { display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', gap: '8px' } },
	{ selector: '.tts-links', containerMinWidth: 620, declarations: { 'grid-template-columns': 'repeat(3, minmax(0, 1fr))' } },
	{ selector: '.tts-link', declarations: { 'min-height': '44px', padding: '0 14px', 'border-radius': 'var(--tt-radius-lg, 14px)', border: '1px solid var(--tt-border, #e4e4eb)', background: 'var(--tt-surface, #fafafb)', display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '8px', 'font-weight': '600', color: 'var(--tt-ink, #15151c)' } },
	{ selector: '.tts-link:hover', declarations: { 'border-color': 'var(--tt-muted, #8a8a96)', 'text-decoration': 'none' } },
	{ selector: '.tts-action', declarations: { 'align-self': 'flex-start', 'min-height': '44px', padding: '0 16px', 'border-radius': 'var(--tt-radius-pill, 999px)', border: '0', background: 'var(--tt-ink, #15151c)', color: 'var(--tt-card, #fff)', display: 'flex', 'align-items': 'center', 'font-weight': '600', 'margin-top': '6px' } },
	{ selector: '.tts-root *', reducedMotion: true, declarations: { transition: 'none' } }
];

export const thingtimeSettingsComponent: ShellComponentDef = {
	key: 'settings',
	name: 'Thingtime settings',
	description: 'Appearance settings built from editable blocks: theme, navigation style and drawer side, with links to every other settings tab.',
	args: [],
	render: el('tt-style', { container: true, rules: RULES }, [
		el('div', { className: 'tts-root' }, [
			section('Appearance', 'Theme', 'Pick a built-in theme. Fine-tune colours and fonts in the full appearance settings.', [
				el(
					'div',
					{ className: 'tts-options', role: 'group', 'aria-label': 'Theme' },
					BUILTIN_THEMES.map((theme) =>
						choice('tts-option', 'theme.preset', 'shell.preferences.themePreset', theme.name, `${theme.name} theme`, [
							span('tts-swatch', [theme.colors.accent, theme.colors.ink, theme.colors.card].map((color) => span('tts-chip', [], { style: { background: color, border: '1px solid rgba(128,128,128,.35)' } })), { style: { background: theme.colors.pageBg }, 'aria-hidden': 'true' }),
							span('tts-label', [theme.name])
						])
					)
				),
				el('a', { className: 'tts-action', href: settingsTabHref('appearance') }, ['Open full appearance settings'])
			]),
			section('Navigation', 'Navigation style', 'Swap the bar at the top of Thingtime. Halo, Command and Orbit are Builder Components: open one in the Builder to change any part of it.', [
				el(
					'div',
					{ className: 'tts-options', role: 'group', 'aria-label': 'Navigation style' },
					NAV_CHOICES.map((option) =>
						choice('tts-option', 'nav.variant', 'shell.preferences.navVariant', option.value, `${option.label} navigation`, [
							span('tts-mini', MINI[option.value], { 'aria-hidden': 'true' }),
							span('tts-label', [option.label]),
							span('tts-blurb', [option.blurb])
						])
					)
				)
			]),
			section('Drawer', 'Drawer side', 'Choose which edge the drawer slides out from.', [
				el('div', { className: 'tts-options', role: 'group', 'aria-label': 'Drawer side' }, [
					choice('tts-option tts-row', 'drawer.direction', 'shell.preferences.drawerDirection', 'left', 'Drawer on the left', [span('tts-label', ['Left'])]),
					choice('tts-option tts-row', 'drawer.direction', 'shell.preferences.drawerDirection', 'right', 'Drawer on the right', [span('tts-label', ['Right'])])
				])
			]),
			section('More', 'All settings', 'Every other settings tab, in the standard Settings page.', [
				el(
					'div',
					{ className: 'tts-links' },
					SETTINGS_TABS.filter((tab) => tab.id !== 'admin').map((tab) => el('a', { className: 'tts-link', href: settingsTabHref(tab.id) }, [tab.label, span('tts-blurb', ['›'], { 'aria-hidden': 'true' })]))
				)
			])
		])
	])
};
