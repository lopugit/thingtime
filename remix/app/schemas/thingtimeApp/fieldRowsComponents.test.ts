import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { resolveTemplate } from '../../components/ComponentsLibrary/componentTemplate';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { FIELDS_SLOT_NAMES, NESTED_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_FIELDS, DEFAULT_SHELL_NESTED, EXAMPLE_SHELL_FIELDS, EXAMPLE_SHELL_NESTED } from '../../components/Shell/shellFieldRowsScope';
import { thingtimeFieldsComponent, thingtimeNestedComponent } from './fieldRowsComponents';

type Json = Record<string, any>;
const COMPONENTS = [
	{ definition: thingtimeFieldsComponent, page: 'fields', slots: FIELDS_SLOT_NAMES as readonly string[], example: EXAMPLE_SHELL_FIELDS as Json, defaults: DEFAULT_SHELL_FIELDS as Json },
	{ definition: thingtimeNestedComponent, page: 'nested', slots: NESTED_SLOT_NAMES as readonly string[], example: EXAMPLE_SHELL_NESTED as Json, defaults: DEFAULT_SHELL_NESTED as Json }
];

const walk = (node: unknown, visit: (node: Json) => void): void => {
	if (Array.isArray(node)) return node.forEach((entry) => walk(entry, visit));
	if (!node || typeof node !== 'object') return;
	visit(node as Json);
	for (const value of Object.values(node)) walk(value, visit);
};
const textOf = (node: unknown): string => typeof node === 'string' ? node : Array.isArray(node) ? node.map(textOf).join('') : node && typeof node === 'object' ? textOf((node as Json).children) || textOf((node as Json).ttIf?.then) : '';

for (const { definition, page, slots, example, defaults } of COMPONENTS) {
	const root = definition.render as Json;
	const json = JSON.stringify(root);

	test(`${page}: the root is one tt-style, every rule compiles in full and none reaches native slot content`, () => {
		assert.equal(root.tag, 'tt-style');
		for (const rule of root.props.rules) {
			const css = componentStyleRules([rule], 'scope');
			assert.ok(css, `rule dropped: ${rule.selector}`);
			const body = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
			assert.equal(body.slice(body.indexOf('{') + 1, body.indexOf('}')).split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
			for (const part of rule.selector.split(',')) assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttfr-[a-z-]+/, `${rule.selector} can match native content`);
		}
	});

	test(`${page}: every command and slot is registered, named and drawn as an ordinary block`, () => {
		const commands = new Set<string>(), used: string[] = [];
		walk(root, (node) => {
			for (const name of Object.keys(node.tag && node.props && node.tag !== 'tt-style' ? node.props : {})) assert.ok(allowsAuthoredHtmlAttribute(name, node.tag) || node.tag === 'svg' || ['d', 'cx', 'cy', 'r'].includes(name), `${node.tag} ${name} is dropped`);
			if (node.ttReorder) commands.add(node.ttReorder.inputs.name);
			if (node.ttAction) {
				assert.equal(node.ttAction, '$ui');
				assert.equal(node.tag, 'button');
				assert.ok(node.props['aria-label'] || textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
				commands.add(node.ttActionInputs.name);
			}
			const slot = node.props?.['data-user-shell-slot'];
			if (slot) { used.push(slot); assert.ok(textOf(node).trim(), `${slot} has no label in the editor`); }
		});
		assert.deepEqual([...commands].sort(), SHELL_COMMANDS.filter((name) => name.startsWith(`${page}.`)).sort());
		assert.deepEqual([...new Set(used)].sort(), [...slots].sort());
	});

	test(`${page}: every path it reads exists in the scope, and nothing it reads is a saved value`, () => {
		const paths = new Set([...json.matchAll(/shell\.[a-z]+\.([A-Za-z.]+)/g)].map((match) => match[1]).filter((path) => !SHELL_COMMANDS.includes(path as never)));
		const read = (scope: Json, path: string) => path.split('.').reduce<any>((value, key) => value?.[key], scope);
		for (const path of paths) { assert.notEqual(read(defaults, path), undefined, `default ${path}`); assert.notEqual(read(example, path), undefined, `example ${path}`); }
		// `value`, `values`, `title` of the Thing, URLs and tags draw only in slots.
		assert.doesNotMatch(json, /item\.(value|href|url|text)\b|\.(value|values|url|href)[}"]/);
		assert.doesNotMatch(json, /ttTemplates|ttUse|ttSlot/);
	});

	test(`${page}: the editor example draws every slot`, () => {
		const drawn = JSON.stringify(resolveTemplate(root, { shell: { [page]: example } }));
		for (const slot of slots) assert.ok(drawn.includes(`"${slot}"`), `${slot} is missing from the example`);
	});
}

test('one condition can draw a type, a schema or a single field its own way', () => {
	const custom = { ttEach: { arg: 'shell.nested.rows', keyField: 'id', node: { ttIf: { arg: 'item.schemaType', op: 'eq', value: 'number', then: { tag: 'b', children: ['# {item.name}'] }, else: { ttIf: { arg: 'item.path', op: 'eq', value: 'name', then: { tag: 'h2', children: ['{item.name}'] }, else: { tag: 'p', children: ['{item.name}'] } } } } } } };
	const drawn = JSON.stringify(resolveTemplate({ tag: 'div', children: [custom] }, { shell: { nested: EXAMPLE_SHELL_NESTED } }));
	assert.equal(drawn.split('"tag":"h2"').length, 2);
	assert.match(drawn, /# columns/);
});
