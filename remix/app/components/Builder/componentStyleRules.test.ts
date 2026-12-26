import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from './componentStyleRules';

test('each comma-separated selector remains inside its own instance without increasing specificity', () => {
	const css = componentStyleRules([{ selector: '.card, button:hover', declarations: { color: 'var(--app-ink, #18392d)', padding: '12px' } }], 'one');
	assert.equal(css, ':where([data-tt-style="one"]) .card,:where([data-tt-style="one"]) button:hover{color:var(--app-ink, #18392d);padding:12px}');
	assert.ok(!componentStyleRules([{ selector: '.card', declarations: { color: 'red' } }], 'two').includes('"one"'));
});

test('authored declaration order and bounded responsive overrides survive serialization', () => {
	const css = componentStyleRules(
		[
			{ selector: '.card', declarations: { color: 'inherit', '--accent': '#176340' } },
			{ selector: '.card', declarations: { padding: '8px' }, maxWidth: 650 },
			{ selector: '.card.special', declarations: { padding: '16px' } }
		],
		'scope'
	);
	assert.match(css, /@media\(max-width:650px\)/);
	assert.ok(css.indexOf('padding:8px') < css.indexOf('padding:16px'));
	assert.match(css, /color:inherit;--accent:#176340/);
});

test('style rules reject scope escape, resource loads, injection and viewport positioning', () => {
	const rule = (selector: string, declarations: Record<string, string>) => [{ selector, declarations }];
	for (const selector of ['.x} body{', ':has(body)', '@import', '.x/* comment */'])
		assert.equal(componentStyleRules(rule(selector, { color: 'red' }), 'safe'), '');
	// A leading sibling combinator would reach the app element rendered next to
	// this instance instead of staying inside its own subtree.
	for (const selector of ['+ *', '+ .chrome', '.a, + .chrome', '~ .chrome'])
		assert.equal(componentStyleRules(rule(selector, { display: 'none' }), 'safe'), '');
	// A child combinator still selects inside the instance, and a sibling
	// combinator between two authored nodes stays contained.
	assert.equal(componentStyleRules(rule('> *', { color: 'red' }), 'safe'), ':where([data-tt-style="safe"]) > *{color:red}');
	assert.equal(componentStyleRules(rule('.a + .b', { color: 'red' }), 'safe'), ':where([data-tt-style="safe"]) .a + .b{color:red}');
	// An unbalanced delimiter must not reach the stylesheet: the CSS parser
	// consumes `(` and `[` as blocks, so it would swallow this rule's body and
	// every later rule in the same instance the way `/*` would.
	for (const selector of ['.a(', '.a[', '.a)', '.a]', ':is(.a', '.a:not(', '.a(]', '.a) , (.b'])
		assert.equal(componentStyleRules(rule(selector, { color: 'red' }), 'safe'), '');
	assert.equal(
		componentStyleRules([{ selector: '.a(', declarations: { color: 'red' } }, { selector: '.b', declarations: { color: 'green' } }], 'safe'),
		'\n:where([data-tt-style="safe"]) .b{color:green}'
	);
	// An unterminated string swallows the stylesheet exactly like an unbalanced
	// bracket: the CSS parser runs the string to the end of the line, taking this
	// rule's body with it, so the prelude then consumes the next rule's block.
	for (const selector of ['.a"', ".a'", '[a="]', "[a=']", '[a="b]', '.a" , .b'])
		assert.equal(componentStyleRules(rule(selector, { color: 'red' }), 'safe'), '');
	assert.equal(
		componentStyleRules([{ selector: '.a"', declarations: { color: 'red' } }, { selector: '.b', declarations: { color: 'green' } }], 'safe'),
		'\n:where([data-tt-style="safe"]) .b{color:green}'
	);
	// A newline ends a CSS string even when its closing quote arrives, so a
	// balanced-looking `[title="a\nb"]` breaks the stylesheet exactly like the
	// unterminated `[title="a`: Chrome drops this rule and the next one with it.
	for (const selector of ['[title="a\nb"]', "[title='a\nb']", '[title="a\rb"]', '[title="a\fb"]', '.a"\n"'])
		assert.equal(componentStyleRules(rule(selector, { color: 'red' }), 'safe'), '');
	assert.equal(
		componentStyleRules(
			[{ selector: '[title="a\nb"]', declarations: { color: 'red' } }, { selector: '.b', declarations: { color: 'green' } }],
			'safe'
		),
		'\n:where([data-tt-style="safe"]) .b{color:green}'
	);
	// A delimiter inside a terminated string is data rather than structure, so it
	// neither opens a block nor unbalances the selector around it.
	assert.equal(componentStyleRules(rule('[title="]"]', { color: 'red' }), 'safe'), ':where([data-tt-style="safe"]) [title="]"]{color:red}');
	assert.equal(componentStyleRules(rule('[title="("]', { color: 'red' }), 'safe'), ':where([data-tt-style="safe"]) [title="("]{color:red}');
	// Only a top-level comma separates the selector list, so a nested argument
	// list keeps one namespace prefix on its own compound.
	assert.equal(componentStyleRules(rule(':is(.a, .b) .c', { color: 'red' }), 'safe'), ':where([data-tt-style="safe"]) :is(.a, .b) .c{color:red}');
	assert.equal(componentStyleRules(rule('[title="a,b"]', { color: 'red' }), 'safe'), ':where([data-tt-style="safe"]) [title="a,b"]{color:red}');
	// A combinator nested in an argument list needs no guard: the prefix still
	// constrains the subject element to this instance's subtree.
	assert.equal(componentStyleRules(rule(':is(.a, + .chrome)', { color: 'red' }), 'safe'), ':where([data-tt-style="safe"]) :is(.a, + .chrome){color:red}');
	for (const value of [
		'url(https://example.test/pixel)',
		'URL (x)',
		'image-set("https://example.test/pixel")',
		'red;}body{color:red',
		'red\\3b color:red',
		'red/*',
		'*/red'
	])
		assert.equal(componentStyleRules(rule('.x', { color: value }), 'safe'), '');
	// A comment delimiter must not hide the rules authored after it.
	assert.equal(
		componentStyleRules([{ selector: '.a', declarations: { color: 'red/*' } }, { selector: '.b', declarations: { color: 'green' } }], 'safe'),
		'\n:where([data-tt-style="safe"]) .b{color:green}'
	);
	// A declaration value left holding an open string consumes the closing `}` and
	// hides the rules authored after it just like a comment delimiter.
	for (const value of ['"', "'", 'a"b', '"a\nb"', "'a\rb'"]) assert.equal(componentStyleRules(rule('.x', { content: value }), 'safe'), '');
	assert.equal(
		componentStyleRules([{ selector: '.a', declarations: { content: '"' } }, { selector: '.b', declarations: { color: 'green' } }], 'safe'),
		'\n:where([data-tt-style="safe"]) .b{color:green}'
	);
	// Balanced quotes stay legal: `content` and `font-family` need them.
	assert.match(
		componentStyleRules(rule('.x', { content: '"→"', 'font-family': '"Helvetica Neue", serif' }), 'safe'),
		/content:"→";font-family:"Helvetica Neue", serif/
	);
	// An unbalanced delimiter in a value consumes the closing `}` exactly like an
	// open string, because the CSS parser ends a `(` or `[` block at its matching
	// closer or the end of the stylesheet and never at `}`.
	for (const value of ['rgb(0,0,0', 'a[b', 'calc(1px + (2px', 'rgb(0,0,0)]', 'var(--a))'])
		assert.equal(componentStyleRules(rule('.x', { color: value }), 'safe'), '');
	assert.equal(
		componentStyleRules([{ selector: '.a', declarations: { color: 'rgb(0,0,0' } }, { selector: '.b', declarations: { color: 'green' } }], 'safe'),
		'\n:where([data-tt-style="safe"]) .b{color:green}'
	);
	// Balanced functions stay legal, and a delimiter inside a terminated string is
	// data: real values need `var()`, `calc()` and a quoted `(`.
	assert.match(
		componentStyleRules(rule('.x', { color: 'var(--app-ink, #18392d)', width: 'calc(100% - 24px)', content: '"("' }), 'safe'),
		/color:var\(--app-ink, #18392d\);width:calc\(100% - 24px\);content:"\("/
	);
	assert.match(componentStyleRules(rule('.x', { font: '12px/1.5 serif', 'aspect-ratio': '16 / 9' }), 'safe'), /font:12px\/1\.5 serif;aspect-ratio:16 \/ 9/);
	assert.equal(componentStyleRules(rule('.x', { position: 'fixed', 'z-index': '99999' }), 'safe'), '');
	assert.equal(componentStyleRules(rule('.x', { color: 'red' }), 'bad"scope'), '');
	const many = Array(400).fill(rule('.x', { color: 'red' })[0]);
	assert.equal(componentStyleRules(many, 'safe').split('\n').length, 400);
	assert.equal(componentStyleRules(many, 'safe', { styleRules: 220, styleDeclarations: null, styleTextChars: null }), '');
});

test('viewport and container breakpoints, colour scheme and reduced motion compile to bounded at-rules', () => {
	const css = (rule: Record<string, unknown>) => componentStyleRules([{ selector: '.card', declarations: { padding: '8px' }, ...rule }], 's');
	assert.equal(css({ minWidth: 600, maxWidth: 900 }), '@media(min-width:600px) and (max-width:900px){:where([data-tt-style="s"]) .card{padding:8px}}');
	assert.equal(css({ containerMaxWidth: 420 }), '@container (max-width:420px){:where([data-tt-style="s"]) .card{padding:8px}}');
	assert.equal(css({ colorScheme: 'dark' }), '@media(prefers-color-scheme:dark){:where([data-tt-style="s"]) .card{padding:8px}}');
	assert.equal(css({ reducedMotion: true }), '@media(prefers-reduced-motion:reduce){:where([data-tt-style="s"]) .card{padding:8px}}');
	assert.equal(css({ reducedMotion: false, containerMinWidth: 300 }), '@media(prefers-reduced-motion:no-preference){@container (min-width:300px){:where([data-tt-style="s"]) .card{padding:8px}}}');
	// An invalid condition drops the rule instead of applying it everywhere.
	for (const rule of [{ minWidth: 50 }, { containerMaxWidth: '420px' }, { colorScheme: 'sepia' }, { reducedMotion: 'yes' }, { maxWidth: 650.5 }]) assert.equal(css(rule), '', JSON.stringify(rule));
});

test('keyframes are scoped to their instance and only its own animations are renamed', () => {
	const css = componentStyleRules(
		[{ selector: '.card', declarations: { animation: 'fadeIn 300ms ease-in-out, spin 1s linear infinite', 'animation-delay': 'fadeIn' } }],
		's1',
		undefined,
		{
			fadeIn: { from: { opacity: '0', transform: 'translateY(8px)' }, '62.5%': { opacity: '0.8' }, to: { opacity: '1' } },
			'bad name': { from: { opacity: '0' } },
			sneaky: { 'from{} body': { color: 'red' }, to: { color: 'url(x)', animation: 'sneaky 1s' } }
		}
	);
	assert.equal(
		css,
		'@keyframes tt-s1-fadeIn{from{opacity:0;transform:translateY(8px)}62.5%{opacity:0.8}to{opacity:1}}\n' +
			':where([data-tt-style="s1"]) .card{animation:tt-s1-fadeIn 300ms ease-in-out, spin 1s linear infinite;animation-delay:fadeIn}'
	);
	assert.equal(componentStyleRules([{ selector: '.x', declarations: { color: 'red' } }], 's', undefined, { a: { '101%': { opacity: '1' } } }), ':where([data-tt-style="s"]) .x{color:red}');
});

test('gradient text keeps its two -webkit- properties and other vendor properties stay out', () => {
	const css = componentStyleRules([{ selector: '.t', declarations: { '-webkit-background-clip': 'text', '-webkit-text-fill-color': 'transparent', '-webkit-user-modify': 'read-write', '-moz-binding': 'none' } }], 'safe');
	assert.equal(css, ':where([data-tt-style="safe"]) .t{-webkit-background-clip:text;-webkit-text-fill-color:transparent}');
});

test('a one-line clamp and the tap flash keep their -webkit- properties', () => {
	const css = componentStyleRules([{ selector: '.t', declarations: { display: '-webkit-box', '-webkit-box-orient': 'vertical', '-webkit-line-clamp': '1', '-webkit-tap-highlight-color': 'transparent' } }], 'safe');
	assert.equal(css, ':where([data-tt-style="safe"]) .t{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;-webkit-tap-highlight-color:transparent}');
});

test('rules for the compact form of a map label survive, on a marker and on a fixed marker', () => {
	// What markerOverlapLabels "place" sets while a label is drawn in its compact form.
	const css = componentStyleRules([
		{ selector: '[data-label-form="compact"] .stop-name', declarations: { width: '96px', height: '24px' } },
		{ selector: '.tt-map-overlap[data-label-form="compact"] .stop-name > :not(:first-child), [data-tt-map-point][data-label-form="compact"] .stop-name > * + *', declarations: { height: '1px', margin: '-1px 0 0', overflow: 'hidden', 'clip-path': 'inset(50%)' } }
	], 'map');
	assert.equal(css, ':where([data-tt-style="map"]) [data-label-form="compact"] .stop-name{width:96px;height:24px}\n'
		+ ':where([data-tt-style="map"]) .tt-map-overlap[data-label-form="compact"] .stop-name > :not(:first-child),:where([data-tt-style="map"]) [data-tt-map-point][data-label-form="compact"] .stop-name > * + *{height:1px;margin:-1px 0 0;overflow:hidden;clip-path:inset(50%)}');
	// What the guide tells a page to write instead of these: each is dropped.
	assert.equal(componentStyleRules([{ selector: '[data-label-form="compact"] .line ~ .line', declarations: { height: '1px' } }], 'map'), '');
	assert.equal(componentStyleRules([{ selector: '[data-label-form="compact"] .line', declarations: { position: 'absolute' } }], 'map'), '');
});
