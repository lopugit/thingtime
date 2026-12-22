import test from 'node:test';
import assert from 'node:assert/strict';
import { showsSharedCopyPrompt, sourceFailure } from './sourceFailure';

test('revoked, private, missing and expired source access discard prior rendered data', () => {
	for (const status of [401, 403, 404]) {
		assert.equal(sourceFailure({ status, error: 'Access changed' }).clear, true);
		assert.equal(sourceFailure({ status: 'error', errorStatus: status, error: 'Access changed' }).clear, true);
	}
	assert.equal(sourceFailure(new Error('The active account changed. Run the action again.')).clear, true);
});
test('transient failures keep the last known authorized result', () => {
	for (const status of [0, 429, 500, 502, 503]) assert.equal(sourceFailure({ status, error: 'Try again' }).clear, false);
	assert.equal(sourceFailure(new Error('Network unavailable')).clear, false);
});
test('a shared browser Action shows the copy state without granting execution', () => {
	assert.deepEqual(sourceFailure(new Error('Browser flows require your own Action and a first-party session'), true), { status: 'not-installed', error: null, clear: true });
	assert.equal(sourceFailure(new Error('No action you own matches')).status, 'not-installed');
	assert.equal(sourceFailure({ status: 403, error: 'Another permission failure' }, true).status, 'error');
});
test('a shared page offers its copy once a live Component cannot load with the owner account', () => {
	// Another user's shared page: the runtime reports source 'system' here too,
	// and the prompt must still show.
	const base = { state: 'not-installed', sharedPage: true, canCopy: true, pageId: 'a1b2c3d4', editing: false, templateHandlesState: false };
	assert.equal(showsSharedCopyPrompt(base), true);
	for (const state of ['inert', 'signed-out', 'loading', 'ok', 'error']) assert.equal(showsSharedCopyPrompt({ ...base, state }), false);
	assert.equal(showsSharedCopyPrompt({ ...base, sharedPage: false }), false, 'the owner never sees it');
	assert.equal(showsSharedCopyPrompt({ ...base, canCopy: false }), false, 'no copy path, no prompt');
	assert.equal(showsSharedCopyPrompt({ ...base, pageId: 'webpage-pokeworld' }), false, 'system-owned seeded suites keep their Install card');
	assert.equal(showsSharedCopyPrompt({ ...base, editing: true }), false, 'Builder editing stays quiet');
	assert.equal(showsSharedCopyPrompt({ ...base, templateHandlesState: true }), false, 'the template draws its own state');
});
