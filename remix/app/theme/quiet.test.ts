import assert from 'node:assert/strict';
import test from 'node:test';

import { componentStyleRules } from '../components/Builder/componentStyleRules';
import { BUILTIN_THEMES, themeToCssVars } from './tokens';
import {
	QUIET,
	QUIET_BUDGET,
	QUIET_FIELD_HEIGHT,
	QUIET_MARKER_RULE,
	QUIET_REGION_INSET,
	QUIET_SELECT_PICKER_RULES,
	QUIET_SELECT_RULES,
	QUIET_SELECT_TOUCH_RULES,
	QUIET_STATES,
	QUIET_TICK_RULES,
	QUIET_CONTROL_HEIGHT,
	quietStateRules,
	quietStatusText,
	quietStatusTint,
	quietStyle,
	quietSx
} from './quiet';
import type { QuietCss, QuietRecipe } from './quiet';

const recipes = Object.entries(QUIET) as Array<[QuietRecipe, QuietCss]>;
// the recipes as loose declaration maps, so a test can ask for a key a recipe must NOT have
const css = (name: QuietRecipe): QuietCss => QUIET[name];
const px = (value: string | undefined) => (value === undefined ? 0 : Number.parseFloat(value));

// `padding: a b c d` → the left/right components, so a recipe cannot smuggle
// an inset in through the shorthand.
const horizontalPadding = (css: QuietCss) => {
	const parts = (css.padding || '0').trim().split(/\s+/);
	const right = parts[1] ?? parts[0];
	const left = parts[3] ?? right;
	return px(css['padding-inline']) || Math.max(px(left), px(right));
};

const PRESSABLE: QuietRecipe[] = [
	'rowAction',
	'disclosure',
	'buttonPrimary',
	'buttonQuiet',
	'buttonPlain',
	'buttonPlainDanger',
	'buttonAside',
	'buttonDanger',
	'field'
];

test('no recipe draws an outline: the only line is the row hairline', () => {
	assert.equal(QUIET_BUDGET.outlinedControls, 0);
	for (const [name, declarations] of recipes) {
		const lines = Object.keys(declarations).filter((key) => key === 'border' || key.startsWith('border-') || key === 'outline' || key === 'box-shadow');
		for (const key of lines) {
			if (key === 'border-radius') continue;
			if (name === 'rowDivider' && key === 'border-top') continue;
			assert.equal(declarations[key], '0', `${name}.${key} must stay 0`);
		}
	}
	assert.deepEqual(Object.keys(QUIET.rowDivider), ['border-top']);
	assert.match(QUIET.rowDivider['border-top'], /^1px solid var\(--tt-border-light,/);
});

test('every pressable recipe keeps a touch target without relying on a border', () => {
	assert.equal(QUIET_CONTROL_HEIGHT, '32px');
	for (const name of PRESSABLE) {
		assert.ok(px(css(name)['min-height']) >= 24, `${name} min-height (WCAG 2.2 target size)`);
		assert.equal(css(name).border, '0', `${name} border`);
		assert.ok(QUIET_STATES[name]?.['focus-visible']?.outline, `${name} needs a focus-visible outline`);
	}
});

test('the region is the only recipe that indents text', () => {
	assert.equal(QUIET.region['padding-inline'], QUIET_REGION_INSET);
	assert.equal(px(QUIET_REGION_INSET), QUIET_BUDGET.textInsetPx);
	for (const name of ['section', 'row', 'rowCopy', 'disclosureBody'] as QuietRecipe[]) {
		assert.equal(horizontalPadding(css(name)), 0, `${name} must not add horizontal padding`);
		assert.equal(css(name)['margin-inline'], undefined, `${name} must not add a horizontal margin`);
	}
	// a pressable row's hover wash bleeds outwards by exactly its own padding,
	// so its text stays on the region edge
	for (const name of ['rowAction', 'disclosure'] as QuietRecipe[]) {
		assert.equal(px(css(name)['margin-inline']) + px(css(name)['padding-inline']), 0, name);
		assert.equal(css(name).width, `calc(100% + ${2 * px(css(name)['padding-inline'])}px)`, name);
	}
});

test('exactly one button weight is filled with the ink', () => {
	const inked = recipes.filter(([name, declarations]) => name.startsWith('button') && declarations.background?.includes('--tt-ink'));
	assert.deepEqual(
		inked.map(([name]) => name),
		['buttonPrimary']
	);
	assert.equal(QUIET_BUDGET.primaryButtonsPerRegion, 1);
	assert.equal(QUIET.buttonPlain.background, 'transparent');
	assert.equal(QUIET.buttonPlainDanger.background, 'transparent');
	assert.match(QUIET.buttonPlainDanger.color, /--tt-danger/);
	assert.deepEqual([QUIET.buttonAside.background, QUIET.buttonAside['font-size'], QUIET.buttonAside['font-weight'], QUIET.buttonAside['min-height']], ['transparent', '12px', '400', QUIET_CONTROL_HEIGHT]);
	assert.match(QUIET.buttonAside.color, /--tt-muted/);
	assert.match(QUIET.buttonDanger.background, /--tt-danger/);
});

test('the disclosure drops the native marker and keeps one chevron', () => {
	assert.equal(QUIET.disclosure['list-style'], 'none');
	assert.equal(QUIET.disclosure.display, 'flex');
	assert.equal(QUIET.chevron.width, '16px');
	assert.equal(QUIET.chevronOpen.transform, 'rotate(90deg)');
	assert.equal(horizontalPadding(QUIET.disclosureBody), 0);
	assert.equal(QUIET_MARKER_RULE.selector, 'summary::-webkit-details-marker');
});

test('every colour and radius reads a --tt-* token with a fallback', () => {
	for (const [name, declarations] of recipes) {
		for (const key of ['background', 'color', 'border-radius', 'border-top'] as const) {
			const value = declarations[key];
			if (!value || value === 'transparent' || value === 'inherit' || value === '0') continue;
			// white on the danger fill is the one literal: no token names "text on danger"
			if (name === 'buttonDanger' && key === 'color') continue;
			assert.match(value, /var\(--tt-[a-z-]+, [^)]+\)/, `${name}.${key}`);
		}
	}
});

test('quietStyle merges in order and camelCases for React', () => {
	const style = quietStyle('row', 'rowDivider', false, { 'min-height': '0', '--tt-x': '1' });
	assert.equal(style.minHeight, '0');
	assert.equal(style.alignItems, 'center');
	assert.equal(style.borderTop, QUIET.rowDivider['border-top']);
	assert.equal(style['--tt-x'], '1');
	assert.equal('min-height' in style, false);
});

test('quietSx carries the interaction states inline css cannot express', () => {
	const sx = quietSx('buttonQuiet', { padding: '0 24px' }) as Record<string, Record<string, string> | string>;
	assert.equal(sx.padding, '0 24px');
	assert.deepEqual(Object.keys(sx).filter((key) => key.startsWith('&')), ['&:hover:not(:disabled)', '&:focus-visible', '&:disabled']);
	assert.equal((sx['&:focus-visible'] as Record<string, string>).outlineOffset, '2px');
	assert.deepEqual(quietSx('row'), quietStyle('row'));
});

test('state and marker rules survive the Builder tt-style sanitizer', () => {
	const rules = [...quietStateRules('buttonQuiet', '.pwv-new'), ...quietStateRules('disclosure', '.pwv-section'), QUIET_MARKER_RULE];
	assert.equal(quietStateRules('row', '.x').length, 0);
	const sheet = componentStyleRules(rules, 'quiet');
	for (const selector of ['.pwv-new:hover:not(:disabled)', '.pwv-new:focus-visible', '.pwv-new:disabled', '.pwv-section:hover:not(:disabled)', 'summary::-webkit-details-marker'])
		assert.ok(sheet.includes(`:where([data-tt-style="quiet"]) ${selector}{`), selector);
	assert.ok(sheet.includes('display:none'));
	assert.ok(sheet.includes('outline:2px solid var(--tt-accent, hotpink)'));
});

test('every frame shadow carries a 1px edge, so shadow-only frames keep a boundary on dark themes', () => {
	for (const theme of BUILTIN_THEMES) {
		const vars = themeToCssVars(theme);
		const edge = theme.general.shadow === 'hard' ? theme.colors.border : theme.colors.borderLight;
		for (const token of ['--tt-shadow-card', '--tt-shadow-panel', '--tt-shadow-popover', '--tt-shadow-toast'])
			assert.ok(vars[token].startsWith(`0 0 0 1px ${edge}, `), `${theme.name} ${token}`);
	}
});

test('a field group glows only in its states, and the selected state wins', () => {
	assert.equal(css('fieldGroup')['box-shadow'], undefined, 'no boundary at rest');
	assert.equal(px(css('fieldGroup')['margin-inline']) + px(css('fieldGroup')['padding-inline']), 0, 'the glow bleeds; the text stays on the region edge');
	const rules = quietStateRules('fieldGroup', '.field');
	assert.deepEqual(rules.map((rule) => rule.selector), ['.field:hover:not(:disabled)', '.field:focus-within', '.field[data-tt-selected="true"]']);
	for (const rule of rules) assert.match(rule.declarations['box-shadow'], /^0 0 0 1px color-mix\(in srgb, var\(--tt-accent, hotpink\) \d+%, transparent\), 0 0 \d+px /);
	assert.equal(rules[2].declarations.outline, '1px solid transparent', 'forced-colours mode still shows the selection');
	const sx = quietSx('fieldGroup');
	assert.deepEqual(Object.keys(sx).filter((key) => key.startsWith('&')), ['&:hover:not(:disabled)', '&:focus-within', '&[data-tt-selected="true"]']);
	const sheet = componentStyleRules(rules, 'quiet');
	assert.ok(sheet.includes(':where([data-tt-style="quiet"]) .field[data-tt-selected="true"]{'), sheet);
});

const luminance = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

test('muted and faint text stay readable on a card and on the wash in every built-in theme', () => {
	for (const theme of BUILTIN_THEMES) {
		const { muted, faint, card, surfaceAlt } = theme.colors;
		assert.ok(contrast(muted, card) >= 4.5, `${theme.name} muted on card`);
		assert.ok(contrast(muted, surfaceAlt) >= 4, `${theme.name} muted on wash`);
		assert.ok(contrast(faint, surfaceAlt) >= 3.5, `${theme.name} faint on wash`);
	}
});

test('the Contrast theme keeps white on its accent and its accent on a wash at 4.5:1', () => {
	const theme = BUILTIN_THEMES.find((t) => t.name === 'Contrast');
	assert.ok(theme);
	const { accent, accentContrast, accentTint, surfaceAlt } = theme.colors;
	assert.ok(contrast(accent, accentContrast) >= 4.5, 'white on accent');
	assert.ok(contrast(accent, accentTint) >= 4.5, 'accent on tint');
	assert.ok(contrast(accent, surfaceAlt) >= 4.5, 'accent on wash');
});

test('status text (half status colour, half ink) reads at 4.5:1 on a card and on its status tint in every built-in theme', () => {
	assert.equal(quietStatusText('--tt-warning'), 'color-mix(in srgb, var(--tt-warning) 50%, var(--tt-ink, #16161a))');
	assert.equal(quietStatusTint('--tt-warning'), 'color-mix(in srgb, var(--tt-warning) 14%, var(--tt-card, #ffffff))');
	const mix = (a: string, b: string, p: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('');
	for (const theme of BUILTIN_THEMES) {
		const { positive, warning, danger, link, ink, card } = theme.colors;
		for (const [name, colour] of [['positive', positive], ['warning', warning], ['danger', danger], ['info', link]]) {
			const tint = mix(colour, card, 0.14);
			assert.ok(contrast(mix(colour, ink, 0.5), card) >= 4.5, `${theme.name} ${name} on card`);
			assert.ok(contrast(mix(colour, ink, 0.5), tint) >= 4.5, `${theme.name} ${name} on its tint`);
			assert.ok(contrast(ink, tint) >= 4.5, `${theme.name} ink on ${name} tint`);
		}
	}
});

test('the document-wide select and tick-box rules have zero specificity and skip list boxes', () => {
	const selects = [...QUIET_SELECT_RULES, ...QUIET_SELECT_PICKER_RULES, ...QUIET_SELECT_TOUCH_RULES];
	for (const { selector } of [...selects, ...QUIET_TICK_RULES]) assert.ok(selector.startsWith(':where('), selector);
	for (const { selector } of selects) {
		assert.ok(selector.includes(':not([multiple])'), selector);
		assert.ok(selector.includes(':not([size])'), selector);
	}
	assert.equal(QUIET_TICK_RULES[0].declarations.width, '16px');
	assert.equal(QUIET_TICK_RULES[0].declarations.height, '16px');
});

test('a dropdown is a borderless field whose open list is customisable', () => {
	const [trigger] = QUIET_SELECT_RULES;
	assert.equal(trigger.declarations.border, '0');
	assert.equal(trigger.declarations['min-height'], QUIET_FIELD_HEIGHT);
	const select = trigger.selector;
	const base = QUIET_SELECT_PICKER_RULES.find((rule) => rule.declarations.appearance === 'base-select');
	assert.deepEqual(base?.selector.split(', '), [select, `${select}::picker(select)`]);
});
