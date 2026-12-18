import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The history load keys on the URL's filters and a revision counter. Retry used
// to set the same filters again, which left the key unchanged, so a failed load
// never refetched and the error stayed. Both layouts must retry by revision.
const source = readFileSync(new URL('./NotificationsPage.tsx', import.meta.url), 'utf8');

test('Notifications Retry reloads the same view by bumping the revision', () => {
	assert.match(source, /const retry = \(\) => setRevision\(\(value\) => value \+ 1\);/);
	assert.match(source, /\}, \[user\?\.id, filtersKey, revision\]\);/, 'the load no longer keys on revision');
	assert.match(source, /<Button size="xs" variant="outline" onClick=\{retry\}>/, 'the native Retry button does not call retry');
	assert.match(source, /'notifications\.retry': retry,/, 'the Builder Retry command does not call retry');
	assert.doesNotMatch(source, /updateFilters\(\{ \.\.\.filters \}\)/, 'setting the same filters again does not refetch');
});
