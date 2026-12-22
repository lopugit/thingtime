import test from 'node:test';
import assert from 'node:assert/strict';
import { macFileHistoryRow, macFileHistoryUnavailable } from './macFileHistoryText';

const entry = { id: 7, path: '/Users/me/Documents/report.pdf', kind: 'file' as const, event: 'changed' as const, modifiedAtMs: 1, size: 1_250_000, indexedAtMs: Date.UTC(2026, 11, 20, 3, 4) };

test('names the event, file, folder, size and time Commander saw it', () => {
	const row = macFileHistoryRow(entry, 'en-AU');
	assert.equal(row.title, 'Changed · report.pdf');
	assert.match(row.hint, /^\/Users\/me\/Documents · 1\.3 MB · /);
	assert.ok(row.hint.endsWith(new Date(entry.indexedAtMs).toLocaleString('en-AU')));
});

test('leaves out sizes that do not apply', () => {
	assert.doesNotMatch(macFileHistoryRow({ ...entry, event: 'removed' }).hint, /MB/);
	assert.doesNotMatch(macFileHistoryRow({ ...entry, kind: 'directory', path: '/Users/me/Projects', size: 96 }).hint, / B /);
	assert.equal(macFileHistoryRow({ ...entry, path: '/Applications' }).hint.split(' · ')[0], '/');
	assert.match(macFileHistoryRow({ ...entry, size: 512 }).hint, / 512 B /);
});

test('explains each reason the history is unavailable', () => {
	for (const reason of ['commander-missing', 'not-indexed', 'commander-outdated'] as const) assert.ok(macFileHistoryUnavailable(reason).length > 20);
});
