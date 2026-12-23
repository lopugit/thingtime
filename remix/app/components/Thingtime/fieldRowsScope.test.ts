import assert from 'node:assert/strict';
import test from 'node:test';
import { PASSWORD_ENTRY_KIND } from '~/passwords/model';
import { getThingtimeSchema } from '~/schemas/registry';
import { EXAMPLE_SHELL_FIELDS, EXAMPLE_SHELL_NESTED } from '../Shell/shellFieldRowsScope';
import { fieldsScope, nestedMismatch, nestedScope } from './fieldRowsScope';
import type { NestedValue } from './nestedValue';
import { thingFieldSections, thingFieldsShape, type ThingField } from './thingMods';

const SECRET = 'S3CRET-VALUE';
const field = (id: string, type: ThingField['type'], value: string, extra: Partial<ThingField> = {}): ThingField => ({ id, label: id, type, value, ...extra }) as ThingField;
const fields = [
	field('user', 'text', `${SECRET}-user`), field('pass', 'password', `${SECRET}-pass`), field('site', 'url', `https://${SECRET}.example.com/`),
	field('code', 'totp', `${SECRET}-totp`), field('home', 'address', JSON.stringify({ street: `${SECRET} street`, city: 'x' }), { structured: true, section: 'Where' })
];
const shape = thingFieldsShape(getThingtimeSchema(PASSWORD_ENTRY_KIND)!);
const state = (edit: boolean, extra = {}) => fieldsScope({
	groups: thingFieldSections(fields), shape, schema: PASSWORD_ENTRY_KIND, edit, disabled: false, copyable: true, leading: false, chips: true, label: (name) => name,
	revealed: { pass: true }, raw: {}, copied: { id: 'user', message: 'Copied' }, selectedId: 'site', ...extra
});

test('no saved value is in the fields scope, reading, editing or revealed', () => {
	for (const edit of [false, true]) for (const raw of [{}, { home: true }]) assert.ok(!JSON.stringify(state(edit, { raw })).includes(SECRET));
});

test('the fields scope says which controls each row gets', () => {
	const read = state(false), rows = Object.fromEntries(read.sections.flatMap((section) => section.rows).map((row) => [row.id, row]));
	assert.deepEqual([rows.pass.secret, rows.pass.revealed, rows.pass.revealLabel], [true, true, 'Hide pass']);
	assert.equal(rows.code.secret, false, 'a verification code is read as its code');
	assert.deepEqual([rows.site.link, rows.site.selected, rows.user.copied, rows.user.divided, rows.pass.divided], [true, true, 'Copied', false, true]);
	assert.deepEqual(read.sections.map((section) => [section.id, section.title, section.titled]), [['0', '', false], ['1', 'Where', false]]);
	const edit = state(true), editing = Object.fromEntries(edit.sections.flatMap((section) => section.rows).map((row) => [row.id, row]));
	assert.deepEqual([editing.code.secret, editing.site.link, editing.home.json, editing.user.copied], [true, false, 'Edit JSON', '']);
	assert.equal(state(true, { raw: { home: true } }).sections[1].rows[0].json, 'Edit individual properties');
	assert.deepEqual([edit.has.types, edit.has.details, edit.sections[1].titled], [true, true, true]);
	assert.equal(state(true, { groups: [] }).sections.length, 1, 'an empty entry still has somewhere to add a field');
	assert.equal(state(false, { groups: [] }).empty, true);
});

const thing: NestedValue = { name: SECRET, count: `${SECRET}2`, render: { tag: SECRET, props: { role: SECRET } }, list: [], last: null };
const schema = [{ name: 'name', type: 'string', required: true, description: 'What it is called' }, { name: 'count', type: 'number' }, { name: 'render', type: 'object' }] as any;
const nested = (extra = {}) => nestedScope({ value: thing, fields: schema, schema: 'component', label: 'Thing data', edit: false, disabled: false, indent: true, isOpen: () => true, ...extra });

test('no saved value is in the nested scope', () => {
	for (const edit of [false, true]) for (const indent of [false, true]) assert.ok(!JSON.stringify(nested({ edit, indent })).includes(SECRET));
	assert.ok(!JSON.stringify(nested({ value: SECRET, edit: true })).includes(SECRET));
});

test('the nested scope is the open tree, flattened in drawing order', () => {
	const read = nested();
	assert.deepEqual(read.rows.map((row) => row.id), ['["name"]', '["count"]', '["render"]', '["render","tag"]', '["render","props"]', '["render","props","role"]', '["list"]', '["list"]-', '["last"]']);
	const by = (scope: typeof read) => Object.fromEntries(scope.rows.map((row) => [row.id, row]));
	assert.deepEqual([by(read)['["render","props","role"]'].guides.length, by(read)['["render","props","role"]'].path, by(read)['["list"]'].after, by(read)['["last"]'].after], [2, 'render › props › role', true, true]);
	assert.deepEqual([by(read)['["name"]'].required, by(read)['["name"]'].description, by(read)['["count"]'].mismatch], [true, 'What it is called', 'The schema expects number here.']);
	const edit = nested({ edit: true });
	assert.deepEqual(edit.rows.slice(5).map((row) => row.id), ['["render","props","role"]', '["render","props"]+', '["render"]+', '["list"]', '["list"]+', '["last"]', '[]+']);
	const closed = nested({ isOpen: () => false });
	assert.deepEqual([closed.rows.length, closed.rows[2].toggleLabel, closed.rows[2].summary], [5, 'Expand render', '2 fields']);
	assert.equal(nested({ value: { a: { b: 1 } } }).closing, true);
});

test('flush rows carry a trail and one shade per open parent', () => {
	const rows = nested({ indent: false }).rows;
	const trail = rows.find((row) => row.id === '["render","props"]>')!, role = rows.find((row) => row.id === '["render","props","role"]')!;
	assert.deepEqual([trail.kind, trail.path, trail.guides.length], ['trail', 'render › props', 0]);
	assert.deepEqual(trail.shades.map((shade) => shade.first), [false, true]);
	assert.deepEqual(role.shades.map((shade) => shade.last), [true, true]);
});

test('a single value is one row without a menu, and an open record matches any container', () => {
	const scope = nested({ value: 'x', edit: true, label: 'Reply' });
	assert.deepEqual([scope.rows.length, scope.rows[0].name, scope.rows[0].child, scope.has.rootType], [1, 'Reply', false, true]);
	assert.equal(nestedMismatch({ schemaType: 'record', type: 'thing', required: false, description: '' }, []), '');
	assert.equal(nestedMismatch(null, 1), '');
});

test('the Builder example has every field the real scopes have', () => {
	const real = state(true), row = nested({ edit: true }).rows[0];
	assert.deepEqual(Object.keys(EXAMPLE_SHELL_FIELDS).sort(), Object.keys(real).sort());
	assert.deepEqual(Object.keys(EXAMPLE_SHELL_FIELDS.sections[0]).sort(), Object.keys(real.sections[0]).sort());
	assert.deepEqual(Object.keys(EXAMPLE_SHELL_FIELDS.sections[0].rows[0]).sort(), Object.keys(real.sections[0].rows[0]).sort());
	assert.deepEqual(Object.keys(EXAMPLE_SHELL_NESTED).sort(), Object.keys(nested()).sort());
	assert.deepEqual(Object.keys(EXAMPLE_SHELL_NESTED.rows[0]).sort(), Object.keys(row).sort());
});
