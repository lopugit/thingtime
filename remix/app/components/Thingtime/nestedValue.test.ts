import assert from 'node:assert/strict';
import test from 'node:test';

import {
	addNestedValue, convertNestedValue, duplicateNestedValue, missingNestedFields, moveNestedValue, nestedHintAt, nestedNodeCount, nestedRenameProblem,
	nestedSchemaDefault, nestedTypeOf, removeNestedValue, renameNestedKey, setNestedValue, type NestedValue
} from './nestedValue';
import type { ThingtimeSchemaField } from '../../schemas/registry';

const field = (name: string, type: ThingtimeSchemaField['type'], extra: Partial<ThingtimeSchemaField> = {}): ThingtimeSchemaField =>
	({ name, type, required: false, description: '', ...extra });

test('every JSON value has exactly one value type', () => {
	assert.deepEqual([null, 'a', 1, true, {}, []].map(nestedTypeOf), ['empty', 'text', 'number', 'boolean', 'thing', 'list']);
});

test('changing a value type keeps what the new type can hold', () => {
	assert.equal(convertNestedValue('42.5', 'number'), 42.5);
	assert.equal(convertNestedValue('not a number', 'number'), 0);
	assert.equal(convertNestedValue('Yes', 'boolean'), true);
	assert.equal(convertNestedValue(0, 'boolean'), false);
	assert.equal(convertNestedValue(12, 'text'), '12');
	assert.equal(convertNestedValue({ a: 1 }, 'text'), '{\n  "a": 1\n}');
	assert.deepEqual(convertNestedValue('{"a":1}', 'thing'), { a: 1 });
	assert.deepEqual(convertNestedValue('[1,2]', 'list'), [1, 2]);
	assert.deepEqual(convertNestedValue('hello', 'list'), ['hello']);
	assert.equal(convertNestedValue(['hello'], 'text'), 'hello');
	assert.equal(convertNestedValue(['7'], 'number'), 7);
	assert.equal(convertNestedValue(['a', 'b'], 'text'), '[\n  "a",\n  "b"\n]');
	assert.deepEqual(convertNestedValue('hello', 'thing'), { value: 'hello' });
	assert.deepEqual(convertNestedValue({ a: 1, b: 2 }, 'list'), [1, 2]);
	assert.deepEqual(convertNestedValue(['x', 'y'], 'thing'), { 1: 'x', 2: 'y' });
	assert.equal(convertNestedValue({ a: 1 }, 'empty'), null);
	assert.deepEqual(convertNestedValue(null, 'thing'), {});
});

test('text that parses to a Thing never brings a prototype key with it', () => {
	const converted = convertNestedValue('{"__proto__":{"admin":true},"safe":1}', 'thing') as Record<string, NestedValue>;
	assert.deepEqual(Object.keys(converted), ['safe']);
	assert.equal(({} as any).admin, undefined);
});

test('an edit copies only the path it touches', () => {
	const root = { render: { props: { text: 'Hi' }, children: [{ tag: 'p' }] }, name: 'Card' };
	const next = setNestedValue(root, ['render', 'props', 'text'], 'Hello') as typeof root;
	assert.equal(next.render.props.text, 'Hello');
	assert.equal(root.render.props.text, 'Hi');
	assert.equal(next.render.children, root.render.children, 'Untouched siblings keep their identity');
	assert.equal(setNestedValue(root, ['missing', 'x'], 1), root, 'A path that is not there changes nothing');
});

test('fields are added, renamed, moved, copied and removed without losing their order', () => {
	const root = { a: 1, b: { c: 2 }, list: ['x', 'y'] };
	const added = addNestedValue(root, [], '', 'a');
	assert.deepEqual(added.path, ['a 2'], 'A taken name gets the next free one');
	assert.deepEqual(Object.keys(added.root as object), ['a', 'b', 'list', 'a 2']);
	assert.deepEqual(addNestedValue(root, ['list'], 'z').path, ['list', 2]);
	assert.deepEqual((addNestedValue(root, ['list'], 'z', undefined, 0).root as any).list, ['z', 'x', 'y']);

	assert.deepEqual(Object.keys(renameNestedKey(root, ['b'], 'body') as object), ['a', 'body', 'list']);
	assert.equal(renameNestedKey(root, ['b'], 'a'), root, 'Renaming onto another field is refused');
	assert.equal(renameNestedKey(root, ['b'], '__proto__'), root);
	assert.equal(nestedRenameProblem(root, 'b', 'a'), 'Another field already has this name.');
	assert.equal(nestedRenameProblem(root, 'b', ''), 'A field needs a name.');
	assert.equal(nestedRenameProblem(root, 'b', 'constructor'), 'This name is reserved.');
	assert.equal(nestedRenameProblem(root, 'b', 'b'), '');

	assert.deepEqual(Object.keys(moveNestedValue(root, ['list'], -1) as object), ['a', 'list', 'b']);
	assert.deepEqual((moveNestedValue(root, ['list', 0], 1) as any).list, ['y', 'x']);
	assert.equal(moveNestedValue(root, ['a'], -1), root, 'The first field cannot move up');

	const copied = duplicateNestedValue(root, ['b']) as any;
	assert.deepEqual(Object.keys(copied), ['a', 'b', 'b copy', 'list']);
	assert.notEqual(copied['b copy'], copied.b, 'A copied Thing is a separate Thing');
	assert.deepEqual((duplicateNestedValue(root, ['list', 0]) as any).list, ['x', 'x', 'y']);

	assert.deepEqual(removeNestedValue(root, ['b', 'c']), { a: 1, b: {}, list: ['x', 'y'] });
	assert.deepEqual((removeNestedValue(root, ['list', 0]) as any).list, ['y']);
});

test('a schema describes nested fields, list items and closed choices', () => {
	const fields = [
		field('name', 'string', { required: true }),
		field('runtime', 'enum', { values: ['server', 'browser'] }),
		field('tags', 'string[]'),
		field('inputs', 'array', { children: [field('name', 'string', { required: true }), field('type', 'enum', { values: ['string', 'number'] })] }),
		field('limits', 'object', { children: [field('timeoutMs', 'number')] }),
		field('scope', 'record'),
		field('createdAt', 'date', { system: true })
	];
	assert.deepEqual(nestedHintAt(fields, ['name']), { schemaType: 'string', type: 'text', required: true, description: '' });
	assert.deepEqual(nestedHintAt(fields, ['runtime'])?.values, ['server', 'browser']);
	assert.equal(nestedHintAt(fields, ['tags', 0])?.type, 'text');
	assert.equal(nestedHintAt(fields, ['inputs', 3])?.type, 'thing');
	assert.deepEqual(nestedHintAt(fields, ['inputs', 3, 'type'])?.values, ['string', 'number']);
	assert.equal(nestedHintAt(fields, ['limits', 'timeoutMs'])?.type, 'number');
	assert.equal(nestedHintAt(fields, ['scope', 'anything']), null, 'An open record says nothing about its fields');
	assert.equal(nestedHintAt(fields, ['unknown']), null);
	assert.equal(nestedHintAt(undefined, ['name']), null);

	assert.deepEqual(missingNestedFields(fields, { name: 'x', tags: [] }).map(entry => entry.name), ['runtime', 'inputs', 'limits', 'scope'], 'System fields are never offered');
	assert.equal(nestedSchemaDefault(fields[1]), 'server');
	assert.deepEqual(nestedSchemaDefault(fields[3]), []);
});

test('counting a large Thing stops at the cap', () => {
	const big = Array.from({ length: 5000 }, (_, index) => ({ index }));
	assert.equal(nestedNodeCount(big, 200), 200);
	assert.equal(nestedNodeCount({ a: [1, 2] }, 200), 4);
});
