// Quiet surfaces: the one definition of Thingtime's low-chrome recipes.
//
// Sheets, settings and lists used to be assembled from a local `surface`
// (bordered card), `control` (bordered button/field) and a native `<details>`
// in every block file, so a screen stacked a border on a border on a border,
// each one adding its own inset. These recipes replace those locals: rows on
// the region itself, one hairline between rows, a trailing chevron instead of
// a native marker, and three button weights with no outline tier. There is no
// container recipe on purpose: a sheet, popover or modal is the only frame.
//
// Recipes are plain CSS declarations (kebab-case keys), which is the shape a
// WebpageBlock `css` field takes, so a Builder block file spreads them
// directly: `el(id, 'button', '', props, children, QUIET.buttonQuiet)`.
// React callers use `quietStyle()` / `quietSx()` to get the same values.
// Docs: /docs/design-system?component=quiet-surfaces · docs/design/QUIET_SURFACES.md

export type QuietCss = Readonly<Record<string, string>>;

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
// Only on a card: on a wash it falls below 4.5:1, so use TEXT there.
const MUTED = 'var(--tt-muted, #6f6f7b)';
const CARD = 'var(--tt-card, #ffffff)';
const HAIRLINE = 'var(--tt-border-light, #f0f0f2)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const DANGER = 'var(--tt-danger, #d6455a)';
const ACCENT = 'var(--tt-accent, hotpink)';
// The link colour deepened with ink: tinted like a link, and 4.5:1 or better at 12px on a card.
const FIELD_LABEL = 'color-mix(in srgb, var(--tt-link, #2f8fd6) 70%, var(--tt-ink, #16161a))';

/** The one height for buttons and other page controls. Rows stay 48px; WCAG 2.2 asks for 24px. */
export const QUIET_CONTROL_HEIGHT = '32px';

/**
 * Status text and icons (positive, warning, danger, info) on a card or a status tint: half the
 * theme's status colour, half ink, so it reads at 4.5:1 or better in light and dark themes.
 * The raw warning yellow is 1.7:1 on white; `quiet.test.ts` checks every built-in theme.
 */
export const quietStatusText = (token: '--tt-positive' | '--tt-warning' | '--tt-danger' | '--tt-link') =>
	`color-mix(in srgb, var(${token}) 50%, var(--tt-ink, #16161a))`;
/** A status tint behind a callout: 14% of the status colour over the card. */
export const quietStatusTint = (token: '--tt-positive' | '--tt-warning' | '--tt-danger' | '--tt-link') =>
	`color-mix(in srgb, var(${token}) 14%, var(--tt-card, #ffffff))`;
/** Fields are a step taller so typed text has room. */
export const QUIET_FIELD_HEIGHT = '36px';
/** The single horizontal inset a region applies. Nothing inside adds another. */
export const QUIET_REGION_INSET = '16px';

const row = {
	display: 'flex',
	'align-items': 'center',
	gap: '12px',
	width: '100%',
	'min-width': '0',
	'min-height': '48px',
	margin: '0',
	padding: '8px 0',
	border: '0',
	background: 'transparent',
	color: 'inherit',
	font: 'inherit',
	'text-align': 'left',
	'box-sizing': 'border-box'
} as const;

// A pressable row keeps its text on the region's edge: the hover wash bleeds
// 8px past the text on both sides instead of pushing the text inwards.
const rowAction = {
	...row,
	width: 'calc(100% + 16px)',
	'margin-inline': '-8px',
	'padding-inline': '8px',
	'border-radius': 'var(--tt-radius-xs, 6px)',
	cursor: 'pointer'
} as const;

const button = {
	display: 'inline-flex',
	'align-items': 'center',
	'justify-content': 'center',
	gap: '8px',
	'min-width': '0',
	'max-width': '100%',
	'min-height': QUIET_CONTROL_HEIGHT,
	margin: '0',
	padding: '0 12px',
	border: '0',
	'border-radius': 'var(--tt-radius-sm, 8px)',
	font: 'inherit',
	'font-size': '14px',
	'font-weight': '600',
	'line-height': '20px',
	'text-decoration': 'none',
	cursor: 'pointer',
	'box-sizing': 'border-box'
} as const;

export const QUIET = {
	/** A screen, sheet or panel body. The only place horizontal padding is applied. */
	region: { display: 'grid', gap: '24px', 'min-width': '0', 'padding-inline': QUIET_REGION_INSET, 'box-sizing': 'border-box' },
	/** A labelled run of rows. No border, no fill, no padding: the label and the hairlines do the grouping. */
	section: { display: 'grid', gap: '2px', 'min-width': '0', margin: '0', padding: '0', border: '0' },
	sectionLabel: { margin: '0', 'font-size': '13px', 'font-weight': '600', 'line-height': '20px', color: TEXT },
	/** A static row: text left, value or control right. */
	row,
	/** A row the whole of which is pressable (drill-in, disclosure, list item). */
	rowAction,
	/** Added to every row after the first. The only line inside a region. */
	rowDivider: { 'border-top': `1px solid ${HAIRLINE}` },
	rowCopy: { display: 'grid', gap: '2px', flex: '1 1 0', 'min-width': '0' },
	rowTitle: { margin: '0', 'font-size': '15px', 'font-weight': '500', 'line-height': '22px', color: INK, 'overflow-wrap': 'anywhere' },
	rowHint: { margin: '0', 'font-size': '13px', 'font-weight': '400', 'line-height': '18px', color: TEXT, 'overflow-wrap': 'anywhere' },
	/** A disclosure trigger. `list-style: none` drops the native marker; Safari also needs QUIET_MARKER_RULE. */
	disclosure: { ...rowAction, 'list-style': 'none' },
	/** The one disclosure affordance: a 16px trailing chevron in the hint colour (3:1 or better on a card; --tt-faint is not). */
	chevron: { 'flex-shrink': '0', width: '16px', height: '16px', color: TEXT, transition: 'transform 120ms ease' },
	chevronOpen: { transform: 'rotate(90deg)' },
	/** Body of an open disclosure. Aligned to the row text: zero extra inset. */
	disclosureBody: { display: 'grid', gap: '12px', 'min-width': '0', padding: '4px 0 16px' },
	/** One per region: the action the screen exists for. */
	buttonPrimary: { ...button, background: INK, color: CARD },
	/** Everything else that still needs to look like a button. */
	buttonQuiet: { ...button, background: WASH, color: INK },
	/** Dismissals, secondary navigation and the resting state of a destructive action. */
	buttonPlain: { ...button, padding: '0 8px', background: 'transparent', color: INK },
	buttonPlainDanger: { ...button, padding: '0 8px', background: 'transparent', color: DANGER },
	/** A small grey aside on a card, below everything else in its region ("Don't show again"). On a wash, colour it --tt-text. */
	buttonAside: { ...button, padding: '0 8px', background: 'transparent', color: MUTED, 'font-size': '12px', 'font-weight': '400' },
	/** Only on the confirmation step of a destructive action. */
	buttonDanger: { ...button, background: DANGER, color: '#ffffff' },
	/** Text input, search and select: a wash, not an outline. */
	field: {
		width: '100%',
		'min-width': '0',
		'min-height': QUIET_FIELD_HEIGHT,
		margin: '0',
		padding: '0 12px',
		border: '0',
		'border-radius': 'var(--tt-radius-sm, 8px)',
		background: WASH,
		color: INK,
		font: 'inherit',
		'font-size': '15px',
		'line-height': '22px',
		'box-sizing': 'border-box'
	},
	/** A labelled value (the Thing fields layout): a small tinted label stacked over its value. */
	fieldLabel: { margin: '0', 'font-size': '12px', 'font-weight': '500', 'line-height': '16px', color: FIELD_LABEL, 'overflow-wrap': 'anywhere' },
	fieldValue: { margin: '0', 'font-size': '15px', 'font-weight': '400', 'line-height': '22px', color: INK, 'overflow-wrap': 'anywhere' },
	/** Edit mode: a run of labelled value rows shares one wash, so no row needs a box of its own. */
	fieldRows: { display: 'grid', 'min-width': '0', margin: '0', padding: '0', border: '0', 'border-radius': 'var(--tt-radius-sm, 8px)', background: WASH },
	/** A one-of-many switch (sort, filter): a wash track, text-colour options, and the chosen one lifted onto the card colour in ink. */
	segmented: { display: 'inline-flex', gap: '2px', 'max-width': '100%', padding: '2px', border: '0', 'border-radius': 'var(--tt-radius-sm, 8px)', background: WASH, 'box-sizing': 'border-box' },
	segment: { ...button, 'min-height': '28px', padding: '0 10px', 'border-radius': 'var(--tt-radius-xs, 6px)', background: 'transparent', color: TEXT, 'font-weight': '500' },
	segmentOn: { ...button, 'min-height': '28px', padding: '0 10px', 'border-radius': 'var(--tt-radius-xs, 6px)', background: CARD, color: INK },
	/**
	 * A group of related controls (one field of a form, with its label and actions).
	 * At rest it has no boundary; QUIET_STATES gives it a thin accent glow while
	 * hovered, focused or selected. The glow bleeds 8px past the text, like a
	 * row's hover wash, so the text stays on the region edge.
	 */
	fieldGroup: {
		display: 'grid',
		gap: '12px',
		'min-width': '0',
		margin: '0',
		'margin-inline': '-8px',
		padding: '8px',
		'padding-inline': '8px',
		'border-radius': 'var(--tt-radius-sm, 8px)',
		'scroll-margin-block': 'calc(var(--tt-nav-clearance, 54px) + 12px)',
		transition: 'box-shadow 160ms ease, background-color 160ms ease'
	},
	/** Status and role labels: a tint, not a ring. Set the tint with `background`/`color` when the meaning is not neutral. */
	chip: {
		display: 'inline-flex',
		'align-items': 'center',
		gap: '4px',
		'flex-shrink': '0',
		padding: '2px 8px',
		border: '0',
		'border-radius': 'var(--tt-radius-pill, 999px)',
		background: WASH,
		color: TEXT,
		'font-size': '12px',
		'font-weight': '600',
		'line-height': '18px',
		'white-space': 'nowrap'
	}
} as const satisfies Record<string, QuietCss>;

export type QuietRecipe = keyof typeof QUIET;

const FOCUS: QuietCss = { outline: `2px solid ${ACCENT}`, 'outline-offset': '2px' };
/** A thin accent edge plus a soft halo: `strength` is the edge's accent mix in percent. */
const glow = (strength: number, blur: number) =>
	`0 0 0 1px color-mix(in srgb, ${ACCENT} ${strength}%, transparent), 0 0 ${blur}px color-mix(in srgb, ${ACCENT} ${Math.round(strength / 2.5)}%, transparent)`;

type QuietState = 'hover' | 'focus-visible' | 'focus-within' | 'selected' | 'disabled';
/** The selector suffix for each state. `selected` is set by the owner with `data-tt-selected="true"`. */
const STATE_SELECTORS: Record<QuietState, string> = {
	hover: ':hover:not(:disabled)',
	'focus-visible': ':focus-visible',
	'focus-within': ':focus-within',
	selected: '[data-tt-selected="true"]',
	disabled: ':disabled'
};

/** Interaction states. Inline `css` cannot express these, so they ship as rules. */
export const QUIET_STATES: Partial<Record<QuietRecipe, Readonly<Partial<Record<QuietState, QuietCss>>>>> = {
	rowAction: { hover: { background: WASH }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	disclosure: { hover: { background: WASH }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	buttonPrimary: { hover: { background: TEXT }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	buttonQuiet: { hover: { background: WASH_HOVER }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	buttonPlain: { hover: { background: WASH }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	buttonPlainDanger: { hover: { background: WASH }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	buttonAside: { hover: { 'text-decoration': 'underline' }, 'focus-visible': { ...FOCUS, 'text-decoration': 'underline' }, disabled: { opacity: '0.5', cursor: 'default' } },
	buttonDanger: { hover: { opacity: '0.9' }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	field: { hover: { background: WASH_HOVER }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	segment: { hover: { color: INK }, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	segmentOn: { hover: undefined, 'focus-visible': FOCUS, disabled: { opacity: '0.5', cursor: 'default' } },
	// Later states win: a selected group keeps its full glow while hovered or focused.
	// The transparent outline shows the selection in forced-colours mode, which drops shadows.
	fieldGroup: {
		hover: { 'box-shadow': glow(45, 12) },
		'focus-within': { 'box-shadow': glow(75, 16) },
		selected: { 'box-shadow': glow(100, 22), background: `color-mix(in srgb, ${ACCENT} 6%, transparent)`, outline: '1px solid transparent' }
	}
};

/** Hides the native disclosure triangle where `list-style: none` alone does not (older WebKit). */
export const QUIET_MARKER_RULE = { selector: 'summary::-webkit-details-marker', declarations: { display: 'none' } } as const;

export type QuietStyleRule = { selector: string; declarations: Record<string, string> };

/** The 16px line chevron as a CSS mask, for places that cannot render the icon component. */
export const QUIET_CHEVRON_MASK =
	"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m9 18 6-6-6-6'/%3E%3C/svg%3E\")";

// `data-native-disclosure` keeps the browser's own marker; only the design-system
// "before" replicas use it. A summary that draws its own chevron icon opts out
// of the generated one.
const QUIET_DETAILS = 'details:not([data-native-disclosure])';
const BARE_SUMMARY = 'summary:not(:has(svg))';

/**
 * Document-level rules that quiet every native <details>: no browser triangle,
 * and one trailing line chevron that turns when open. `float` places it on a
 * block summary and `order` + the auto margin place it on a flex summary, so a
 * disclosure that was never restyled still follows rule 4.
 */
export const QUIET_DETAILS_RULES: QuietStyleRule[] = [
	{ selector: `${QUIET_DETAILS} > summary`, declarations: { 'list-style': 'none', cursor: 'pointer' } },
	{ selector: `${QUIET_DETAILS} > summary::-webkit-details-marker`, declarations: { display: 'none' } },
	{
		selector: `${QUIET_DETAILS} > ${BARE_SUMMARY}::before`,
		declarations: {
			content: '""',
			display: 'block',
			float: 'right',
			order: '99',
			flex: '0 0 16px',
			width: '16px',
			height: '16px',
			'margin-block-start': '0.2em',
			'margin-inline-start': 'auto',
			background: 'currentColor',
			'-webkit-mask': `${QUIET_CHEVRON_MASK} center / 16px 16px no-repeat`,
			mask: `${QUIET_CHEVRON_MASK} center / 16px 16px no-repeat`,
			transition: 'transform 120ms ease'
		}
	},
	{ selector: `${QUIET_DETAILS}[open] > ${BARE_SUMMARY}::before`, declarations: { transform: 'rotate(90deg)' } }
];

// A single-choice dropdown. `multiple` and `size` selects are list boxes and keep the browser's own look.
const QUIET_SELECT = ':where(select:not([multiple]):not([size]))';
const QUIET_CHECK_MASK =
	"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E\")";

/**
 * Document-level rules that give every dropdown <select> the quiet field look.
 * `:where()` keeps them at zero specificity, so a component that styles its own
 * select (the Chakra Select theme, a Builder block) wins property by property.
 */
export const QUIET_SELECT_RULES: QuietStyleRule[] = [
	{
		selector: QUIET_SELECT,
		declarations: { 'min-height': QUIET_FIELD_HEIGHT, padding: '0 12px', border: '0', 'border-radius': 'var(--tt-radius-sm, 8px)', background: WASH, color: INK, 'font-size': '14px', cursor: 'pointer' }
	},
	{ selector: `${QUIET_SELECT}:hover`, declarations: { background: WASH_HOVER } },
	{ selector: `${QUIET_SELECT}:focus-visible`, declarations: FOCUS as Record<string, string> },
	{ selector: `${QUIET_SELECT}:disabled`, declarations: { opacity: '0.5', cursor: 'default' } }
];

/**
 * Every raw tick box and radio, document-wide at zero specificity: the one 16px
 * size of the Chakra Checkbox and Radio, ticked in the same ink. A control with
 * its own size or colour rule wins.
 */
export const QUIET_TICK_RULES: QuietStyleRule[] = [
	{
		selector: ':where(input[type="checkbox"], input[type="radio"])',
		declarations: { width: '16px', height: '16px', margin: '0', 'flex-shrink': '0', 'accent-color': INK, cursor: 'pointer' }
	}
];

/** Browsers with customisable selects draw the open list too; the rest keep the system list. */
export const QUIET_SELECT_PICKER_SUPPORTS = '@supports (appearance: base-select)';

/**
 * The open list of every dropdown <select>, inside QUIET_SELECT_PICKER_SUPPORTS:
 * a card with the popover shadow, wash rows, a trailing check on the chosen
 * option and one line chevron on the control that turns when open. The select
 * stays a native control, so keyboard, forms and assistive technology are unchanged.
 * A select with its own `appearance` rule opts out and keeps the system list.
 */
export const QUIET_SELECT_PICKER_RULES: QuietStyleRule[] = [
	{ selector: `${QUIET_SELECT}, ${QUIET_SELECT}::picker(select)`, declarations: { appearance: 'base-select' } },
	{ selector: QUIET_SELECT, declarations: { 'align-items': 'center', gap: '8px' } },
	{
		selector: `${QUIET_SELECT}::picker-icon`,
		declarations: {
			content: '""',
			flex: '0 0 14px',
			width: '14px',
			height: '14px',
			'margin-inline-start': 'auto',
			'background-color': TEXT,
			mask: `${QUIET_CHEVRON_MASK} center / contain no-repeat`,
			// `transform`, not `rotate`: Chakra's global styles read `rotate` as its own style prop.
			transform: 'rotate(90deg)',
			transition: 'transform 120ms ease'
		}
	},
	{ selector: `${QUIET_SELECT}:open::picker-icon`, declarations: { transform: 'rotate(-90deg)' } },
	{
		selector: `${QUIET_SELECT}::picker(select)`,
		declarations: {
			'margin-block': '4px',
			padding: '4px',
			border: '0',
			'border-radius': 'var(--tt-radius-md, 12px)',
			background: CARD,
			color: INK,
			'box-shadow': 'var(--tt-shadow-popover, 0 12px 32px rgba(0, 0, 0, 0.16))',
			'font-size': '14px',
			'line-height': '20px'
		}
	},
	{
		selector: `${QUIET_SELECT} option`,
		declarations: {
			display: 'flex',
			'align-items': 'center',
			gap: '8px',
			'min-height': QUIET_FIELD_HEIGHT,
			padding: '0 10px',
			'border-radius': 'var(--tt-radius-xs, 6px)',
			background: 'transparent',
			color: INK,
			'font-size': '14px',
			'font-weight': '400',
			cursor: 'pointer'
		}
	},
	{ selector: `${QUIET_SELECT} option:hover, ${QUIET_SELECT} option:focus-visible`, declarations: { background: WASH_HOVER } },
	{ selector: `${QUIET_SELECT} option:focus-visible`, declarations: { outline: `2px solid ${ACCENT}`, 'outline-offset': '-2px' } },
	{ selector: `${QUIET_SELECT} option:checked`, declarations: { 'font-weight': '600' } },
	{ selector: `${QUIET_SELECT} option:disabled`, declarations: { opacity: '0.5', cursor: 'default' } },
	{
		selector: `${QUIET_SELECT} option::checkmark`,
		declarations: { content: '""', order: '1', flex: '0 0 14px', width: '14px', height: '14px', 'margin-inline-start': 'auto', 'background-color': 'currentColor', mask: `${QUIET_CHECK_MASK} center / contain no-repeat` }
	},
	{ selector: `${QUIET_SELECT} optgroup`, declarations: { color: TEXT, 'font-size': '12px', 'font-weight': '600' } }
];

/** Inside `@media (pointer: coarse)` as well: a finger needs the full 44px row. */
export const QUIET_SELECT_TOUCH_RULES: QuietStyleRule[] = [{ selector: `${QUIET_SELECT} option`, declarations: { 'min-height': '44px' } }];

/** The same rules as one stylesheet string, for a document that has no theme provider (embeds, static shells). */
export const quietDetailsCss = () =>
	QUIET_DETAILS_RULES.map(
		(rule) => `${rule.selector} { ${Object.entries(rule.declarations).map(([key, value]) => `${key}: ${value};`).join(' ')} }`
	).join('\n');

/**
 * The state rules for one recipe as `tt-style` rules, scoped to the selector
 * the author gave the element: `quietStateRules('buttonQuiet', '.pwv-new')`.
 */
export const quietStateRules = (recipe: QuietRecipe, selector: string): QuietStyleRule[] => {
	const states = QUIET_STATES[recipe];
	if (!states) return [];
	return (Object.keys(STATE_SELECTORS) as QuietState[]).flatMap((state) =>
		states[state] ? [{ selector: `${selector}${STATE_SELECTORS[state]}`, declarations: { ...states[state] } }] : []
	);
};

const camel = (key: string) => (key.startsWith('--') ? key : key.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase()));
const camelise = (css: QuietCss) => Object.fromEntries(Object.entries(css).map(([key, value]) => [camel(key), value]));

/** A recipe name, raw declarations, or a falsy value so `condition && 'rowDivider'` can be passed straight in. */
export type QuietPart = QuietRecipe | QuietCss | false | '' | 0 | null | undefined;

/** Merge recipes (and overrides) into a React `style` object. Later arguments win. */
export const quietStyle = (...parts: QuietPart[]): Record<string, string> =>
	Object.assign({}, ...parts.filter(Boolean).map((part) => camelise(typeof part === 'string' ? QUIET[part as QuietRecipe] : (part as QuietCss))));

/** A recipe with its interaction states, for Chakra's `sx`. Overrides merge over the resting declarations. */
export const quietSx = (recipe: QuietRecipe, ...overrides: QuietPart[]): Record<string, unknown> => {
	const states = QUIET_STATES[recipe];
	return {
		...quietStyle(recipe, ...overrides),
		...Object.fromEntries(
			(Object.keys(STATE_SELECTORS) as QuietState[]).flatMap((state) => (states?.[state] ? [[`&${STATE_SELECTORS[state]}`, camelise(states[state]!)]] : []))
		)
	};
};

// The rules the recipes exist to hold. `quiet.test.ts` asserts them against
// QUIET, and the design-system stories measure rendered examples against the
// same numbers, so the documentation cannot drift from the recipes.
export const QUIET_BUDGET = {
	/** Visible boundaries (border, fill or shadow) between the region edge and any piece of content. */
	framesPerRegion: 1,
	/** Distance from the region edge to the start of any text, in px. */
	textInsetPx: 16,
	/** Filled (primary) buttons per region. */
	primaryButtonsPerRegion: 1,
	/** Outlined buttons, native disclosure markers and bordered chips. */
	outlinedControls: 0
} as const;
