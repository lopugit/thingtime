import assert from 'node:assert/strict';
import test from 'node:test';

import { canConfirmDeletion, deletedCountsLabel, deletionSummary } from './archivedAccountsCore';

const contents = { things: 1234, byKind: { post: 1000, comment: 200, folder: 30, theme: 4 }, attachments: 3, attachmentBytes: 2048, sessions: 4 };

test('the delete summary names real counts and the largest kinds first', () => {
	assert.equal(
		deletionSummary('ada', contents, '2.0 KiB'),
		"This permanently removes @ada's account and everything it owns: 1,234 Things (post: 1,000, comment: 200, folder: 30, theme: 4), " +
			'3 files (2.0 KiB), 4 sessions and tokens. Things other people made are not removed. This cannot be undone.'
	);
});

test('the delete summary lists five kinds and counts the rest', () => {
	const six = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 };
	assert.match(deletionSummary('ada', { ...contents, byKind: six }, '0 B'), /\(f: 6, e: 5, d: 4, c: 3, b: 2 and 1 more kind\)/);
	assert.match(deletionSummary('ada', { ...contents, byKind: { ...six, g: 7 } }, '0 B'), /\(g: 7, .* and 2 more kinds\)/);
});

test('an empty account reads cleanly', () => {
	const empty = { things: 0, byKind: {}, attachments: 1, attachmentBytes: 0, sessions: 1 };
	assert.match(deletionSummary('ada', empty, '0 B'), /owns: 0 Things, 1 file \(0 B\), 1 session or token\./);
	assert.equal(deletedCountsLabel({ things: 1, attachments: 0, sessions: 2 }), '1 Thing, 0 files, 2 sessions and tokens');
});

test('delete unlocks only for the exact username with the contents shown', () => {
	assert.equal(canConfirmDeletion('ada', 'ada', contents), true);
	assert.equal(canConfirmDeletion('ada', 'ada', null), false);
	for (const typed of ['', 'Ada', '@ada', 'ada ']) assert.equal(canConfirmDeletion('ada', typed, contents), false);
});
