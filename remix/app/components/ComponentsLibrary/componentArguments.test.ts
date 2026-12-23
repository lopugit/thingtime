import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	argValueKind,
	argumentError,
	asArgKind,
	blockArgumentNames,
	convertTemplatePart,
	templatePartPropNames,
	withArgDefault,
	withArgSpec,
	withArgValue,
	withoutArgSpec
} from './componentArguments';
import { coerceArgValue, defaultsFromArgs, resolveTemplate, sanitizeArgSpecs } from './componentTemplate';
import { apiEndpointDocs } from '../../docs/apiDocs';
import { builderGuideSections } from '../../docs/builderGuide';
import { THING_ARGUMENT_REQUIREMENTS } from '../../schemas/authoredControls';
import { MAX_STORABLE_NESTING } from '../../schemas/storableLimits';
import { sanitizeComponentArgValue, sanitizeWebpageBlocks, validateThingtimeCrystal } from '../../schemas/registry';

test('an argument value is any Thing value, and switching kind keeps what carries over', () => {
	assert.equal(argValueKind('hi'), 'text');
	assert.equal(argValueKind(3), 'number');
	assert.equal(argValueKind(false), 'yesno');
	assert.equal(argValueKind({ name: 'Ada' }), 'thing');
	assert.equal(argValueKind([1]), 'list');
	assert.equal(argValueKind(undefined), 'text');
	assert.equal(asArgKind('42', 'number'), 42);
	assert.equal(asArgKind('x', 'number'), 0);
	assert.equal(asArgKind(7, 'text'), '7');
	assert.equal(asArgKind('true', 'yesno'), true);
	assert.deepEqual(asArgKind('Ada', 'thing'), { value: 'Ada' });
	assert.deepEqual(asArgKind('', 'list'), []);
	assert.deepEqual(asArgKind({ a: 1 }, 'thing'), { a: 1 }, 'same kind is unchanged');
});

test('argument names are template-readable and do not clash', () => {
	assert.equal(argumentError('title'), null);
	assert.match(argumentError('2nd')!, /letters/);
	assert.match(argumentError('my-name')!, /letters/);
	assert.match(argumentError('query')!, /already a value/);
	assert.match(argumentError('ttLabel_0_x')!, /kept for text edits/);
	assert.match(argumentError('Title', ['title'])!, /already an argument called title/);
});

test('arguments are defined on a Component and set per block', () => {
	let specs = withArgSpec([], 'title');
	specs = withArgSpec(specs, 'person');
	assert.deepEqual(specs, [{ name: 'title' }, { name: 'person' }]);
	assert.throws(() => withArgSpec(specs, 'title'), /already an argument/);
	specs = withArgDefault(specs, 'person', { name: 'Ada' });
	assert.deepEqual(specs[1], { name: 'person', default: { name: 'Ada' } });
	assert.deepEqual(withArgDefault(specs, 'person', undefined)[1], { name: 'person' });
	assert.deepEqual(withoutArgSpec(specs, 'title'), [{ name: 'person', default: { name: 'Ada' } }]);
	// An untyped descriptor survives the client sanitizer and gives its default.
	assert.deepEqual(defaultsFromArgs(sanitizeArgSpecs(specs)), { title: undefined, person: { name: 'Ada' } });

	let args = withArgValue(undefined, 'title', 'Hello');
	args = withArgValue(args, 'person', { name: 'Grace', langs: ['COBOL'] });
	args = withArgValue(args, 'ttLabel_0_abc', 'edited text');
	assert.deepEqual(blockArgumentNames(args), ['title', 'person'], 'per-block text edits are not arguments');
	assert.equal(withArgValue({ title: 'x' }, 'title', undefined), undefined, 'removing the last value drops args');
	// The tester keeps a Thing value as it is; hinted arguments still coerce.
	assert.deepEqual(coerceArgValue({ name: 'person' }, { name: 'Ada' }), { name: 'Ada' });
	assert.equal(coerceArgValue({ name: 'count', type: 'number', max: 5 }, '9'), 5);
});

test('a template reads a primitive and a Thing argument', () => {
	const render = { tag: 'article', children: [
		{ tag: 'h3', children: ['{title}'] },
		{ tag: 'p', children: ['By {person.name}'] },
		{ tag: 'ul', children: [{ ttEach: { arg: 'person.langs', node: { tag: 'li', children: ['{item}'] } } }] }
	] };
	const drawn = resolveTemplate(render, { title: 'Hello', person: { name: 'Grace', langs: ['COBOL', 'FLOW-MATIC'] } }) as any;
	assert.deepEqual(drawn.children[0].children, ['Hello']);
	assert.deepEqual(drawn.children[1].children, ['By Grace']);
	assert.deepEqual(drawn.children[2].children.map((li: any) => li.children[0]), ['COBOL', 'FLOW-MATIC']);
	// A Thing value is data: a render-shaped value does not run as a template.
	const hostile = resolveTemplate({ tag: 'p', children: [{ ttArg: 'x' }] }, { x: { ttIf: { arg: 'y', then: 'boom' } } }) as any;
	assert.notEqual(hostile.children[0], 'boom');
});

const parent = {
	tag: 'section',
	ttTemplates: {
		card: { tag: 'article', props: { className: 'card' }, children: [
			{ tag: 'h3', children: ['{props.title}'] },
			{ ttIf: { arg: 'props.featured', then: { tag: 'em', children: ['Featured'] } } },
			{ tag: 'div', children: [{ ttSlot: 'actions', fallback: { tag: 'span', children: ['No actions'] } }] },
			{ tag: 'small', children: ['$5 · {props.price} each'] }
		] },
		other: { tag: 'p', children: ['other'] }
	},
	children: [
		{ ttEach: { arg: 'result.items', node: { ttUse: 'card', props: { title: '{item.name}', featured: { ttArg: 'item.top' }, price: '{item.price}' },
			slots: { actions: { tag: 'button', children: ['Buy {item.name}'] } } } } },
		{ ttUse: 'card', props: { title: 'Plain', price: 1 } },
		{ ttUse: 'other' }
	]
};
const scope = { result: { items: [{ name: 'Van', top: true, price: 10 }, { name: 'Ute', top: false, price: 5 }] } };

test('the props a template part reads become argument names', () => {
	assert.deepEqual(templatePartPropNames(parent.ttTemplates.card), ['title', 'featured', 'price']);
	assert.throws(() => templatePartPropNames({ tag: 'p', children: [{ ttArg: 'props' }] }), /all its props at once/);
});

test('a template part becomes its own Component with arguments, and the parent draws the same', () => {
	const converted = convertTemplatePart(parent, 'card');
	assert.equal(converted.uses, 2);
	assert.deepEqual(converted.component.args, [{ name: 'title' }, { name: 'featured' }, { name: 'price' }]);
	// The new Component reads its arguments directly.
	const json = JSON.stringify(converted.component.render);
	assert.ok(!json.includes('props.'), json);
	assert.ok(json.includes('{title}') && json.includes('"arg":"featured"'));
	// The parent keeps its other part and no longer names this one.
	assert.deepEqual(Object.keys((converted.render as any).ttTemplates), ['other']);
	assert.ok(!JSON.stringify(converted.render).includes('"ttUse":"card"'));
	// Pages that drew the template keep drawing exactly the same thing.
	assert.deepEqual(resolveTemplate(converted.render, scope), resolveTemplate(parent, scope));
	// The new Component with values for its arguments draws what one use drew.
	const standalone = resolveTemplate(converted.component.render, { title: 'Plain', price: 1 });
	const drawnUse = (resolveTemplate(parent, scope) as any).children[2];
	assert.deepEqual(standalone, drawnUse);
});

test('converting the last part removes ttTemplates; refused conversions name the fix', () => {
	const single = { tag: 'div', ttTemplates: { chip: { tag: 'span', children: ['{props.label}'] } }, children: [{ ttUse: 'chip', props: { label: '$$x' } }] };
	const converted = convertTemplatePart(single, 'chip');
	assert.ok(!('ttTemplates' in (converted.render as object)));
	assert.deepEqual(resolveTemplate(converted.render, {}), resolveTemplate(single, {}), 'a $-string prop stays literal');
	const wrapper = { ttTemplates: { chip: { tag: 'span', children: ['x'] } }, node: { tag: 'div', children: [{ ttUse: 'chip' }] } };
	assert.deepEqual(convertTemplatePart(wrapper, 'chip').render, { tag: 'div', children: [{ ttLet: { bind: { props: {} }, node: { tag: 'span', children: ['x'] } } }] });
	assert.throws(() => convertTemplatePart(parent, 'missing'), /no template part called missing/);
	assert.throws(() => convertTemplatePart({ tag: 'div' }, 'card'), /no template parts/);
	const nested = { tag: 'div', ttTemplates: { a: { ttUse: 'b' }, b: { tag: 'i' } }, children: [] };
	assert.throws(() => convertTemplatePart(nested, 'a'), /uses other parts/);
	const computed = { tag: 'div', ttTemplates: { a: { tag: 'i', children: ['{props.x}'] } }, children: [{ ttUse: 'a', props: { x: { ttIf: { arg: 'y', then: 1 } } } }] };
	assert.throws(() => convertTemplatePart(computed, 'a'), /computed prop/);
	const clash = { tag: 'div', ttTemplates: { a: { tag: 'i', children: ['{props.query}'] } }, children: [] };
	assert.throws(() => convertTemplatePart(clash, 'a'), /props\.query/);
});

test('the server stores any Thing value as an argument and refuses what is not a value', () => {
	assert.deepEqual(sanitizeComponentArgValue({ name: 'Ada', tags: ['x', 2, true, null] }), { ok: true, value: { name: 'Ada', tags: ['x', 2, true, null] } });
	assert.equal(sanitizeComponentArgValue(Infinity).ok, false);
	assert.equal(sanitizeComponentArgValue(JSON.parse('{"__proto__": 1}')).ok, false);
	assert.equal(sanitizeComponentArgValue(new Date()).ok, false);
	// The same storage rules as a render tree: no null byte in a name, and no
	// deeper than MongoDB stores.
	assert.match(sanitizeComponentArgValue({ person: { 'na\u0000me': 'Ada' } }).error!, /null bytes/);
	const nested = (levels: number): unknown => (levels ? { a: nested(levels - 1) } : 1);
	assert.equal(sanitizeComponentArgValue(nested(MAX_STORABLE_NESTING)).ok, true);
	assert.match(sanitizeComponentArgValue(nested(MAX_STORABLE_NESTING + 1)).error!, /nested levels/);

	const blocks = sanitizeWebpageBlocks([
		{ id: 'c', type: 'component', component: 'card', args: { title: 'Hi', person: { name: 'Ada', langs: ['x'] } }, argBindings: { id: '{item.id}' } },
		{ id: 'e', type: 'element', tag: 'div', args: { person: { name: 'Grace' } }, children: [] }
	]) as any;
	assert.ok(blocks.ok, blocks.error);
	assert.deepEqual(blocks.blocks[0].args, { title: 'Hi', person: { name: 'Ada', langs: ['x'] } });
	assert.deepEqual(blocks.blocks[1].args, { person: { name: 'Grace' } });
	const binding = sanitizeWebpageBlocks([{ id: 'c', type: 'component', component: 'card', argBindings: { id: { path: 'x' } } }]) as any;
	assert.match(binding.error, /arg binding id must be a string, number, or boolean/);

	const component = validateThingtimeCrystal(['component'], {
		name: 'Card',
		args: [{ name: 'title' }, { name: 'person', default: { name: 'Ada' } }, { name: 'tone', type: 'enum', values: ['a', 'b'], default: 'a' }],
		savedArgs: { person: { name: 'Grace' } },
		render: { tag: 'p', children: ['{person.name}'] }
	}) as any;
	assert.ok(component.ok, component.error);
	assert.deepEqual(component.crystal.args, [{ name: 'title' }, { name: 'person', default: { name: 'Ada' } }, { name: 'tone', type: 'enum', values: ['a', 'b'], default: 'a' }]);
	assert.deepEqual(component.crystal.savedArgs, { person: { name: 'Grace' } });
	const badType = validateThingtimeCrystal(['component'], { name: 'Card', args: [{ name: 'x', type: 'not a word' }], render: { tag: 'p' } }) as any;
	assert.equal(badType.ok, false);
});

test('the docs name the API versions the Builder requires for arguments', () => {
	const { 'api.things': create, 'api.things-update': update } = THING_ARGUMENT_REQUIREMENTS;
	const notes = JSON.stringify(apiEndpointDocs).match(/Clients that save such values should require [^)]*\)/g);
	assert.deepEqual(notes, [`Clients that save such values should require ${create} (api.things-update ${update})`]);
	assert.ok(JSON.stringify(builderGuideSections).includes(`needs api.things ${create} and api.things-update ${update}`));
});
