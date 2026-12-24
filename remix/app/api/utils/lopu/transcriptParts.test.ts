import assert from 'node:assert/strict';
import test from 'node:test';
import { PART_NOT_AVAILABLE, withoutParts } from './transcriptCheck';

const words = 'Please move the appointment with the dentist to Thursday afternoon and bring the form along.';
const parts = [{ id: 'moved', text: `🦄 Lopu transcription (2/3)\n\n${words}` }, { id: 'gone', text: null }];
const note = { id: 'moved', notAvailable: PART_NOT_AVAILABLE };

test('a part is known by its id, wherever it stands', () => {
	const other = { id: 'other', crystal: { text: 'Thanks' } };
	assert.deepEqual(withoutParts({ comments: [{ id: 'moved', crystal: { text: 'x' } }, other, { shareId: 'gone', text: 'y' }] }, parts), { comments: [note, other, { ...note, id: 'gone' }] });
	assert.deepEqual(withoutParts({ thing: { id: 'moved', kind: 'comment' }, crystalRead: { json: '{"te' } }, parts), { thing: note });
	assert.deepEqual(withoutParts({ byId: { moved: { text: 'x' } } }, parts), { byId: { moved: PART_NOT_AVAILABLE } });
	assert.deepEqual(withoutParts({ ok: true, data: { id: 'moved' } }, parts), { ok: true, data: { id: 'moved' } });
});
test('a part is known by its words, also cut short or in JSON', () => {
	for (const text of [words, `It says: ${words}`, `${words.slice(0, 60)}…`, words.replace(' and ', '\n and '), JSON.stringify({ text: `a\n${words}` }), '{"id":"moved","te'])
		assert.equal(withoutParts(text, parts), PART_NOT_AVAILABLE, text);
	for (const text of ['Please move the table.', '🦄 Lopu transcription (1/3)\n\nHello', '/thing/moved']) assert.equal(withoutParts(text, parts), text);
	assert.deepEqual(withoutParts(['ok', 'okay'], [{ id: 'short', text: 'ok' }]), [PART_NOT_AVAILABLE, 'okay']);
});
test('a value stays as it is when every part matches', () => {
	const value = { id: 'moved', at: new Date(0) };
	assert.equal(withoutParts(value, []), value);
});
test('a value with none of the parts is the same value', () => {
	const value = { list: [{ id: 'other', at: new Date(0), none: null, text: '' }], text: 'Thanks' };
	assert.equal(withoutParts(value, parts), value);
});
test('a part that is only its heading takes nothing out', () => {
	const value = { id: 'other', title: '', text: ' ' };
	for (const text of ['🦄 Lopu transcription', '🦄 Lopu transcription (1/3)\n\n', '🦄 Lopu transcription\n\n  \n']) assert.deepEqual(withoutParts(value, [{ id: 'empty', text }]), value);
});
