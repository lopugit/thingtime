import assert from 'node:assert/strict';
import { test } from 'node:test';

import { programDraftFor, programEditorsSnapshot, publishProgramEditor, rememberProgramDraft, retractProgramEditor, subscribeProgramEditors, type ProgramEditor } from './programEditors';

test('program editors are replaced in place and retracted on unmount', () => {
	let notified = 0;
	const unsubscribe = subscribeProgramEditors(() => notified++);
	const edits: string[] = [];
	const editor = (id: string, definition: string): ProgramEditor => ({ id, blockId: 'card', title: 'Program', definition, saves: true, edit: value => edits.push(value) });
	publishProgramEditor(editor('a', '{}'));
	publishProgramEditor(editor('b', '{}'));
	publishProgramEditor(editor('a', '{"version":1}'));
	assert.deepEqual(programEditorsSnapshot().map(entry => [entry.id, entry.definition]), [['a', '{"version":1}'], ['b', '{}']]);
	programEditorsSnapshot()[0].edit('next');
	assert.deepEqual(edits, ['next']);
	retractProgramEditor('a');
	retractProgramEditor('a');
	assert.deepEqual(programEditorsSnapshot().map(entry => entry.id), ['b']);
	assert.equal(notified, 4, 'a repeated retraction does not notify');
	unsubscribe();
	retractProgramEditor('b');
	assert.equal(notified, 4);
	assert.deepEqual(programEditorsSnapshot(), []);
});

test('a remembered draft is returned only for the same block, viewer and program', () => {
	rememberProgramDraft('card\n["viewer",{"title":"A"}]', { definition: '{"title":"edited"}', inputs: { amount: { type: 'number', value: 0 } } });
	assert.equal(programDraftFor('card\n["viewer",{"title":"A"}]')?.definition, '{"title":"edited"}');
	assert.equal(programDraftFor('card\n["other",{"title":"A"}]'), undefined);
	assert.equal(programDraftFor('other\n["viewer",{"title":"A"}]'), undefined);
});
