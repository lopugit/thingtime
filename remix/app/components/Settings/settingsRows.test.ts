import assert from 'node:assert/strict';
import test from 'node:test';
import { settingRowByKey, settingRowFields, toggleSettingRow, type SettingRowModel } from './settingsRows';

const changes: boolean[] = [];
const rows: SettingRowModel[] = [
	{ id: 'on', label: 'Play inline', hint: 'Loads after you press play.', switch: { checked: true, onChange: (value) => changes.push(value) } },
	{ id: 'off', label: '…and on comments', switch: { checked: false, disabled: true, label: 'Show pills on comments', onChange: (value) => changes.push(value) } },
	{ id: 'count', label: 'People to show', control: 'select', anchor: 'people' },
	{ id: 'status', node: 'status' },
	{ id: 'child', label: '↳ Replies', switch: { checked: true, onChange: (value) => changes.push(value) }, level: 1 }
];

test('settingRowFields: each kind of row, keyed by section and row', () => {
	assert.deepEqual(settingRowFields('links', rows), [
		{ id: 'on', key: 'links~on', label: 'Play inline', hint: 'Loads after you press play.', switch: true, checked: true, disabled: false, switchLabel: 'Play inline', control: false, native: false, anchor: '', level: 0 },
		{ id: 'off', key: 'links~off', label: '…and on comments', hint: '', switch: true, checked: false, disabled: true, switchLabel: 'Show pills on comments', control: false, native: false, anchor: '', level: 0 },
		{ id: 'count', key: 'links~count', label: 'People to show', hint: '', switch: false, checked: false, disabled: false, switchLabel: 'People to show', control: true, native: false, anchor: 'people', level: 0 },
		{ id: 'status', key: 'links~status', label: '', hint: '', switch: false, checked: false, disabled: false, switchLabel: '', control: false, native: true, anchor: '', level: 0 },
		{ id: 'child', key: 'links~child', label: '↳ Replies', hint: '', switch: true, checked: true, disabled: false, switchLabel: '↳ Replies', control: false, native: false, anchor: '', level: 1 }
	]);
});

test('toggleSettingRow: flips an available switch only', () => {
	changes.length = 0;
	assert.equal(toggleSettingRow(rows, 'on'), true);
	assert.equal(toggleSettingRow(rows, 'off'), false, 'a disabled switch stays');
	assert.equal(toggleSettingRow(rows, 'count'), false, 'a select is not a switch');
	assert.equal(toggleSettingRow(rows, 'missing'), false);
	assert.equal(toggleSettingRow(undefined, 'on'), false);
	assert.deepEqual(changes, [false]);
});

test('settingRowByKey: finds a row by <section>~<row>', () => {
	const sections = { links: { rows } };
	assert.equal(settingRowByKey(sections, 'links~count')?.control, 'select');
	assert.equal(settingRowByKey(sections, 'links~status')?.node, 'status');
	assert.equal(settingRowByKey(sections, 'links'), undefined);
	assert.equal(settingRowByKey(sections, 'other~count'), undefined);
});
