import { DEFAULT_FEATURE_LIMITS, exceedsLimit, type FeatureLimits } from '../../api/utils/subscriptions/featureLimits';

export type ComponentStyleRule = {
	selector: string;
	declarations: Record<string, string>;
	/** Viewport breakpoints (px, 200–4000): `@media (min-width) and (max-width)`. */
	maxWidth?: number;
	minWidth?: number;
	/** Breakpoints of the nearest tt-style with `container: true`: `@container`. */
	containerMaxWidth?: number;
	containerMinWidth?: number;
	/** The device's colour preference. Theme colours follow `var(--tt-*)` tokens. */
	colorScheme?: 'dark' | 'light';
	/** true: only with reduced motion; false: only without it. */
	reducedMotion?: boolean;
};

/** Named animations for one tt-style: `{ fadeIn: { from: { opacity: '0' }, to: { opacity: '1' } } }`. */
export type ComponentKeyframes = Record<string, Record<string, Record<string, string>>>;

// A CSS string ends at a newline whether or not its closing quote ever arrives,
// so `[title="a` and `[title="a<newline>b"]` are both broken the same way even
// though only the first looks unterminated. Either one leaves the enclosing
// block open, which swallows this rule's body and every later rule in the same
// instance stylesheet the way `/*` would, so both are rejected rather than
// emitted. No escape handling is needed because `\` is rejected for selectors by
// the character class below and for declaration values by their own check.
function closesEveryString(text: string): boolean {
	let quote = '';
	for (const char of text) {
		if (!quote) {
			if (char === '"' || char === "'") quote = char;
		} else if (char === '\n' || char === '\r' || char === '\f') return false;
		else if (char === quote) quote = '';
	}
	return !quote;
}

// The CSS parser consumes `(` and `[` as blocks that end at their matching
// closer or the end of the stylesheet, never at `}`, so an unbalanced delimiter
// swallows the rest of the rule and every later rule in the same instance
// stylesheet the way `/*` would — `.a(` as a selector and `rgb(0,0,0` as a
// declaration value both do it. A delimiter inside a terminated string is only
// data, so the scan tracks quotes to keep `[title="]"]` and `content:"("` legal;
// that is only sound once every string is known to close, so callers check
// `closesEveryString` first.
function balancesEveryBlock(text: string): boolean {
	const closers: string[] = [];
	let quote = '';
	for (const char of text) {
		if (quote) {
			if (char === quote) quote = '';
		} else if (char === '"' || char === "'") quote = char;
		else if (char === '(' || char === '[') closers.push(char === '(' ? ')' : ']');
		else if ((char === ')' || char === ']') && closers.pop() !== char) return false;
	}
	return !closers.length;
}

// Only a comma outside `()`, `[]` and a quoted string separates the selector
// list, so the comma in `:is(.a, .b)` or `[title="a,b"]` stays with its own
// compound instead of being prefixed twice. Balance and string termination are
// verified up front, so the split only has to track nesting depth.
function topLevelSelectors(selector: string): string[] | null {
	if (!closesEveryString(selector) || !balancesEveryBlock(selector)) return null;
	const parts: string[] = [];
	let depth = 0;
	let quote = '';
	let start = 0;
	for (let index = 0; index < selector.length; index++) {
		const char = selector[index];
		if (quote) {
			if (char === quote) quote = '';
		} else if (char === '"' || char === "'") quote = char;
		else if (char === '(' || char === '[') depth++;
		else if (char === ')' || char === ']') depth--;
		else if (char === ',' && !depth) {
			parts.push(selector.slice(start, index).trim());
			start = index + 1;
		}
	}
	return [...parts, selector.slice(start).trim()];
}

// What is left of CSS text outside its strings and blocks. Both have to close.
function bareText(text: string): string {
	let bare = text.replace(/"[^"]*"|'[^']*'/g, '');
	for (let before = ''; before !== bare; ) {
		before = bare;
		bare = bare.replace(/\([^()[\]]*\)|\[[^()[\]]*\]/g, '');
	}
	return bare;
}

// Emotion's own words: it adds what follows `label:` to a class name as it is, and
// takes an object with one of the other keys for its keyframes.
const EMOTION_KEY = /label$|^(anim|styles|__emotion_styles)$/i;

/** Chakra's names for screen widths: the value of one stands for the value of its parent. */
export const isBreakpointName = (key: string): boolean => /^(base|sm|md|lg|xl|2xl)$/.test(key);

/** A property or a breakpoint, which may hold text. Every other key opens a block. */
export const isStyleName = (key: string): boolean => /^(--)?[a-z_][a-z0-9_-]*$/i.test(key) || VENDOR_PROPERTIES.has(key) || isBreakpointName(key);

/** Whether a key of a Chakra style object stays in its own element: a property,
 * a breakpoint, a condition, or a selector for this element or what is in it. */
export const isOwnStyleKey = (key: string): boolean => {
	// Chakra looks a name up in plain objects, where `toString` finds a function.
	if (isStyleName(key)) return !EMOTION_KEY.test(key) && !(key in Object.prototype);
	if (/[{};\\]|\/\*/.test(key)) return false;
	const parts = topLevelSelectors(key);
	if (!parts) return false;
	if (/^@(media|container|supports)\b/.test(key)) return true;
	// `:has()` could read what a neighbour holds.
	return !/@|:has\s*\(/i.test(key) && parts.every((part) => {
		// `&` is the element, and so is a leading `:`. Anything else is inside it.
		const own = part.startsWith('&') ? part.slice(1) : part.startsWith(':') ? part : ` ${part}`;
		// The element itself may not be the left side of a sibling combinator.
		return !!own.trim() && !own.includes('&') && !/^[^\s>+~]*\s*[+~]/.test(bareText(own));
	});
};

/** Whether a CSS value ends where its declaration ends. A `;` inside quotes or
 * `url(...)` is data, as in an inline picture. */
export const isOwnStyleValue = (value: string): boolean =>
	!/\/\*|\\(?![0-9a-f])|label\s*:/i.test(value) && closesEveryString(value) && balancesEveryBlock(value) && !/[{};]/.test(bareText(value));

type StyleLimits = Pick<FeatureLimits, 'styleRules' | 'styleDeclarations' | 'styleTextChars'>;

const KEYFRAME_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,40}$/;
const KEYFRAME_OFFSET = /^(from|to|(?:100|\d{1,2})(?:\.\d{1,3})?%)$/;

// The vendor-prefixed properties a template may set: gradient text needs the
// first two in Safari, a one-line clamp (Chakra's noOfLines) the next two, and
// touch buttons turn off the tap flash. Other prefixed properties stay out.
const VENDOR_PROPERTIES = new Set(['-webkit-background-clip', '-webkit-text-fill-color', '-webkit-box-orient', '-webkit-line-clamp', '-webkit-tap-highlight-color']);

/** The only positions untrusted CSS may use where it must stay in its own box. */
export const isInFlowPosition = (value: unknown): boolean => /^(static|relative)(\s*!important)?$/i.test(String(value).trim());

// One declaration, or null when it could escape its block, load a resource or
// leave the instance's containment.
function declaration(key: string, value: unknown, limits: StyleLimits, animations: ReadonlyMap<string, string>): string | null {
	if (!(/^(--)?[a-z][a-z0-9-]{0,60}$/.test(key) || VENDOR_PROPERTIES.has(key)) || typeof value !== 'string' || exceedsLimit(limits.styleTextChars, value.length)) return null;
	if (/[{};@\\<>]/.test(value) || /url\s*\(|expression\s*\(|javascript:|image-set\s*\(/i.test(value)) return null;
	// `/` stays legal for `font`, `grid-area` and `aspect-ratio`, but a
	// comment delimiter would run past this declaration and silently
	// swallow every later rule in the same instance stylesheet.
	if (/\/\*|\*\//.test(value)) return null;
	// A quoted value stays legal for `content` and `font-family`, but a
	// string left open by a missing quote or an embedded newline runs past
	// this declaration and consumes the closing `}`, which swallows every
	// later rule in the same instance stylesheet exactly like `/*`. An
	// unbalanced `(` or `[` consumes that `}` the same way, so `rgb(0,0,0`
	// is rejected while the balanced `rgb(0,0,0)` a value needs stays legal.
	if (!closesEveryString(value) || !balancesEveryBlock(value)) return null;
	// Match the renderer's containment boundary. Untrusted CSS cannot
	// place a viewport overlay over the surrounding Thingtime controls.
	if (key === 'position' && !isInFlowPosition(value)) return null;
	if (['z-index', 'behavior', '-moz-binding'].includes(key)) return null;
	// An animation names this instance's own keyframes by their authored name.
	const named = animations.size && (key === 'animation' || key === 'animation-name') ? value.replace(/(^|[\s,])([A-Za-z_][A-Za-z0-9_-]*)(?=$|[\s,])/g, (whole, before: string, word: string) => before + (animations.get(word) ?? word)) : value;
	return `${key}:${named}`;
}

const breakpoint = (value: unknown): number | null | undefined =>
	value === undefined ? undefined : Number.isInteger(value) && (value as number) >= 200 && (value as number) <= 4000 ? (value as number) : null;

// The @media / @container conditions a rule asks for, or null when one of
// them is invalid (the rule is then dropped rather than applied everywhere).
function conditions(rule: Record<string, unknown>): { media: string[]; container: string[] } | null {
	const media: string[] = [];
	const container: string[] = [];
	for (const [field, feature, list] of [
		['minWidth', 'min-width', media],
		['maxWidth', 'max-width', media],
		['containerMinWidth', 'min-width', container],
		['containerMaxWidth', 'max-width', container]
	] as const) {
		const value = breakpoint(rule[field]);
		if (value === null) return null;
		if (value !== undefined) list.push(`(${feature}:${value}px)`);
	}
	if (rule.colorScheme !== undefined) {
		if (rule.colorScheme !== 'dark' && rule.colorScheme !== 'light') return null;
		media.push(`(prefers-color-scheme:${rule.colorScheme})`);
	}
	if (rule.reducedMotion !== undefined) {
		if (typeof rule.reducedMotion !== 'boolean') return null;
		media.push(`(prefers-reduced-motion:${rule.reducedMotion ? 'reduce' : 'no-preference'})`);
	}
	return { media, container };
}

/** Scoped names for an instance's keyframes: authored name → emitted name. */
export function keyframeNames(keyframes: unknown, scope: string): Map<string, string> {
	const names = new Map<string, string>();
	if (!keyframes || typeof keyframes !== 'object' || Array.isArray(keyframes)) return names;
	for (const name of Object.keys(keyframes)) if (KEYFRAME_NAME.test(name)) names.set(name, `tt-${scope}-${name}`);
	return names;
}

function keyframesCss(keyframes: unknown, names: ReadonlyMap<string, string>, limits: StyleLimits): string {
	const blocks: string[] = [];
	for (const [name, scoped] of names) {
		const frames = (keyframes as Record<string, unknown>)[name];
		if (!frames || typeof frames !== 'object' || Array.isArray(frames)) continue;
		const steps: string[] = [];
		for (const [offset, declarations] of Object.entries(frames)) {
			if (!KEYFRAME_OFFSET.test(offset) || !declarations || typeof declarations !== 'object' || Array.isArray(declarations)) continue;
			if (exceedsLimit(limits.styleDeclarations, Object.keys(declarations).length)) continue;
			const body = Object.entries(declarations as Record<string, unknown>)
				.map(([key, value]) => (key === 'animation' || key === 'animation-name' ? null : declaration(key, value, limits, new Map())))
				.filter((part): part is string => !!part)
				.join(';');
			if (body) steps.push(`${offset}{${body}}`);
		}
		if (steps.length) blocks.push(`@keyframes ${scoped}{${steps.join('')}}`);
	}
	return blocks.join('\n');
}

// Each selector is prefixed independently. Authored styles cannot select the
// surrounding app, insert an at-rule of their own, load resources, or escape a
// declaration. The only at-rules are the ones generated here from validated
// breakpoints, preferences and keyframe names.
export function componentStyleRules(value: unknown, scope: string, limits: StyleLimits = DEFAULT_FEATURE_LIMITS, keyframes?: unknown): string {
	if (!Array.isArray(value) || exceedsLimit(limits.styleRules, value.length) || !/^[a-zA-Z0-9_-]+$/.test(scope)) return '';
	const animations = keyframeNames(keyframes, scope);
	const rules = value
		.map((rule) => {
			if (!rule || typeof rule !== 'object' || typeof rule.selector !== 'string' || exceedsLimit(limits.styleTextChars, rule.selector.length)) return '';
			const selectors = topLevelSelectors(rule.selector);
			// A leading sibling combinator would bind to the instance wrapper itself
			// rather than its subtree, so `+ .chrome` would style the app element
			// next to this instance. `>` stays legal because it still selects a
			// child of the wrapper. `~` is already outside the character class. A
			// surviving `,` can only sit inside `()` or `[]`, where it cannot begin
			// an unprefixed selector.
			if (
				!selectors ||
				selectors.some(
					(selector: string) =>
						!selector || /^\+/.test(selector) || /[^a-zA-Z0-9_.#\s>*:+,\-[\]="'()]/.test(selector) || /:has\s*\(/i.test(selector)
				)
			)
				return '';
			const declarations = rule.declarations;
			if (!declarations || typeof declarations !== 'object' || Array.isArray(declarations) || exceedsLimit(limits.styleDeclarations, Object.keys(declarations).length)) return '';
			const body = Object.entries(declarations)
				.map(([key, value]) => declaration(key, value, limits, animations))
				.filter((part): part is string => !!part)
				.join(';');
			if (!body) return '';
			const when = conditions(rule);
			if (!when) return '';
			// A namespace establishes containment, not extra specificity. Nested
			// authored rules follow ordinary CSS specificity and source order.
			let css = `${selectors.map((selector: string) => `:where([data-tt-style="${scope}"]) ${selector}`).join(',')}{${body}}`;
			if (when.container.length) css = `@container ${when.container.join(' and ')}{${css}}`;
			if (when.media.length) css = `@media${when.media.join(' and ')}{${css}}`;
			return css;
		})
		.join('\n');
	const frames = animations.size ? keyframesCss(keyframes, animations, limits) : '';
	return frames ? `${frames}\n${rules}` : rules;
}
