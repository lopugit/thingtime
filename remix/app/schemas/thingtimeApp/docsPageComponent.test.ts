import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { resolveTemplate } from '../../components/ComponentsLibrary/componentTemplate';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_DOCS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeDocsPageComponent } from './docsPageComponent';
import { thingtimeComponentKey } from './navComponents';

const root = thingtimeDocsPageComponent.render as Record<string, any>;
const COUNTS = ['endpoints', 'schemas', 'mockups', 'designSystem', 'concepts'];
const CARD_IDS = ['limitless-mcp-lab', 'api-reference', 'thingtime-schemas', 'design-browser', 'design-system', 'data-viewer-concepts'];

const walk = (node: unknown, visit: (node: Record<string, any>) => void): void => {
	if (Array.isArray(node)) return node.forEach((entry) => walk(entry, visit));
	if (!node || typeof node !== 'object') return;
	visit(node as Record<string, any>);
	for (const value of Object.values(node)) walk(value, visit);
};
const nodes = (className: string, from: unknown = root): Record<string, any>[] => {
	const found: Record<string, any>[] = [];
	walk(from, (node) => {
		if (node.props?.className === className) found.push(node);
	});
	return found;
};
const textsIn = (from: unknown): string[] => {
	const texts: string[] = [];
	walk(from, (node) => {
		for (const child of Array.isArray(node.children) ? node.children : []) if (typeof child === 'string') texts.push(child);
	});
	return texts;
};
// What a reader sees with these counts.
const drawn = (docs: Record<string, number>): string => textsIn(resolveTemplate(root, { shell: { docs } })).join('\n');

test('docs page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeDocsPageComponent.key), 'app-thingtime-docs');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope');
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

test('docs page: six cards keep their anchors, and every other control is a link inside the app', () => {
	assert.deepEqual(nodes('ttdo-card').map((card) => card.props.id), CARD_IDS);
	// A card an "On this page" link scrolls to stops below the navbar, in both layouts.
	const clearance = 'calc(var(--tt-nav-clearance, 54px) + 16px)';
	const cardRule = root.props.rules.find((rule: Record<string, any>) => rule.selector === '.ttdo-card');
	assert.equal(cardRule?.declarations['scroll-margin-top'], clearance);
	const native = readFileSync(new URL('../../routes/docs/index.tsx', import.meta.url), 'utf8');
	assert.ok(native.includes(`scrollMarginTop: '${clearance}'`), 'the native cards have no scroll margin');
	assert.deepEqual(nodes('ttdo-card').map((card) => nodes('ttdo-button', card)[0].props.href), ['/docs/mcp', '/docs/api', '/docs/schemas', '/docs/design', '/docs/design-system', '/docs/concepts']);
	assert.deepEqual(nodes('ttdo-row').map((row) => row.props.href), ['/docs/mcp', '/docs/api', '/docs/embed', '/docs/schemas', '/docs/design', '/docs/design-system', '/docs/concepts']);
	// Written with the path, so Back returns to where the reader was.
	assert.deepEqual(nodes('ttdo-contents-link').map((link) => link.props.href), CARD_IDS.slice(1).map((id) => `/docs#${id}`));
	walk(root, (node) => {
		assert.equal(node.ttAction, undefined, 'the page sends no commands');
		assert.equal(node.props?.['data-user-shell-slot'], undefined, 'the page has no native part');
		assert.ok(!['button', 'input', 'form'].includes(node.tag), `<${node.tag}> is not a link`);
	});
});

test('docs page: the card, row, contents and heading text is the native page\'s', () => {
	const native = readFileSync(new URL('../../routes/docs/index.tsx', import.meta.url), 'utf8').replace(/\s+/g, ' ');
	// A row's count comes from the scope, so only the words around it are compared.
	// The Design system row picks "entry" or "entries" in code there; the next test covers it.
	for (const text of textsIn(root).filter((entry) => !entry.includes('designSystem'))) for (const part of text.split(/\{[^}]+\}/)) assert.ok(native.includes(part.trim()), `not on the native page: ${part}`);
	for (const card of nodes('ttdo-card')) assert.ok(native.includes(`id="${card.props.id}"`), `${card.props.id} is not on the native page`);
	for (const row of nodes('ttdo-row')) assert.ok(native.includes(`{ label: '${textsIn(row)[0]}', to: '${row.props.href}'`), `${row.props.href} is not a native row`);
	assert.equal(native.split('<ChakraLink href="#').length - 1, nodes('ttdo-contents-link').length);
});

test('docs page: it reads the five counts only, each with a default and an example, and "entry" follows its count', () => {
	const paths = new Set([...JSON.stringify(root).matchAll(/shell\.[a-zA-Z.]+/g)].map((match) => match[0]));
	assert.deepEqual([...paths].sort(), COUNTS.map((key) => `shell.docs.${key}`).sort());
	assert.deepEqual(Object.keys(DEFAULT_SHELL_SCOPE.docs), COUNTS);
	for (const key of COUNTS) assert.ok(EXAMPLE_SHELL_DOCS[key as keyof typeof EXAMPLE_SHELL_DOCS] > 0, `${key} is empty on the editor canvas`);
	const counts = { endpoints: 301, schemas: 82, mockups: 13, designSystem: 2, concepts: 11 };
	const many = drawn(counts);
	for (const text of ['301 endpoints with', '82 schemas across', '13 standalone', '2 component entries', '11 live concepts']) assert.ok(many.includes(text), text);
	const one = drawn({ ...counts, designSystem: 1 });
	assert.ok(one.includes('1 component entry'));
	assert.ok(!one.includes('entries'));
});

test('docs page: expands into blocks where each heading, text, button and row is edited on its own', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const own: string[] = [];
	walk(checked, (node) => {
		assert.notEqual(node.type, 'collection', 'a card or row is authored, not repeated');
		if (node.type === 'element') own.push(node.text ?? node.value);
	});
	for (const text of textsIn(root)) assert.ok(own.includes(text), `not its own block: ${text}`);
	const saved = JSON.stringify(checked);
	for (const id of CARD_IDS) assert.ok(saved.includes(`"id":"${id}"`), `${id} anchor lost`);
	for (const link of [...nodes('ttdo-button'), ...nodes('ttdo-row'), ...nodes('ttdo-contents-link')]) assert.ok(saved.includes(`"href":"${link.props.href}"`), `${link.props.href} lost`);
});

test('docs page: every attribute it writes survives the render policy', () => {
	walk(root.children, (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) if (name !== 'className') assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
	});
});
