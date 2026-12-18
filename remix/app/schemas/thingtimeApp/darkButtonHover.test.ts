import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

// Native dark buttons are Chakra's neutral solid Button. Chakra merges its own
// solid hover (bg ttInk.600, the theme's text colour) with the theme's dimming,
// so while hovered and pressed they show the text colour. A Builder block drawn
// with the ink fill must hover and press the same way.
const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';

type Rule = { selector: string; declarations: Record<string, string> };

const componentsIn = (value: unknown, found: { key: string; rules: Rule[] }[] = []) => {
	if (Array.isArray(value)) value.forEach((entry) => componentsIn(entry, found));
	else if (value && typeof value === 'object') {
		const render = (value as { key?: string; render?: { tag?: string; props?: { rules?: Rule[] } } }).render;
		if (render?.tag === 'tt-style' && Array.isArray(render.props?.rules)) found.push({ key: String((value as { key?: string }).key), rules: render.props.rules });
	}
	return found;
};

test('every ink-filled Builder button hovers and presses with the text colour, like native', async () => {
	const files = readdirSync(new URL('.', import.meta.url)).filter((name) => /Component(s)?\.ts$/.test(name));
	const components = [];
	for (const file of files) for (const value of Object.values(await import(`./${file}`))) components.push(...componentsIn(value));
	assert.ok(components.length >= 8, `only ${components.length} components found`);
	let checked = 0;
	for (const { key, rules } of components) {
		for (const base of rules.filter((rule) => rule.declarations.background === INK && /var\(--tt-card/.test(rule.declarations.color || ''))) {
			for (const state of ['hover', 'active']) {
				const rule = rules.find((candidate) => candidate.selector === `${base.selector}:${state}`);
				if (!rule) continue;
				checked += 1;
				assert.equal(rule.declarations.background, TEXT, `${key}: ${rule.selector}`);
			}
		}
	}
	assert.ok(checked >= 10, `only ${checked} hover rules checked`);
});
