import assert from 'node:assert/strict';
import test from 'node:test';

import { SIGN_IN_ALIAS_BLOCKS } from './signInAliasBlocks';
import { parseSignInAliasesView, signInAliasesScope } from './signInAliasesScope';

const view = {
	username: 'lopu',
	environment: 'dev.thingtime.com (development accounts)',
	aliases: [
		{ id: 'a', alias: 'dev', signInName: 'lopu-dev', passkeyName: true, createdAt: '2026-12-01T00:00:00.000Z', lastUsedAt: '2026-12-11T00:00:00.000Z' },
		{ id: 'b', alias: 'ios', signInName: 'lopu-ios', passkeyName: false, createdAt: '2026-12-02T00:00:00.000Z', lastUsedAt: null }
	],
	passkeys: { rpId: 'thingtime.com', userHandle: 'dXNlcg', name: 'lopu-dev', displayName: 'Lopu (dev)' }
};

const base = { username: 'lopu', view, draft: '', busy: false, loading: false, error: null, confirmingId: null, relabelSupported: true, relabelStatus: '' };

test('a cached or server view is accepted only for the same account', () => {
	assert.deepEqual(parseSignInAliasesView(view, 'lopu'), view);
	assert.equal(parseSignInAliasesView(view, 'ada'), null, 'another account’s cache never paints');
	assert.equal(parseSignInAliasesView({ ...view, aliases: 'x' }, 'lopu'), null);
	assert.equal(parseSignInAliasesView(null, 'lopu'), null);
	assert.deepEqual(parseSignInAliasesView({ ...view, aliases: [...view.aliases, { id: 1 }] }, 'lopu')?.aliases, view.aliases);
});

test('the draft previews the complete sign-in name and blocks invalid or duplicate aliases', () => {
	const empty = signInAliasesScope(base);
	assert.equal(empty.addDisabled, true);
	assert.equal(empty.namePrefix, 'lopu-');
	assert.equal(empty.example, 'lopu-dev');

	const fresh = signInAliasesScope({ ...base, draft: ' Laptop ' });
	assert.equal(fresh.addDisabled, false);
	assert.match(fresh.draftHint, /lopu-laptop/);

	const duplicate = signInAliasesScope({ ...base, draft: 'DEV' });
	assert.equal(duplicate.addDisabled, true);
	assert.match(duplicate.draftHint, /already one of your aliases/);

	const invalid = signInAliasesScope({ ...base, draft: '-oops' });
	assert.equal(invalid.addDisabled, true);
	assert.match(invalid.draftHint, /starting and ending with a letter or number/);

	assert.equal(signInAliasesScope({ ...base, draft: 'laptop', busy: true }).addDisabled, true);
});

test('rows, passkey naming and loading states', () => {
	const scope = signInAliasesScope({ ...base, confirmingId: 'b' });
	assert.deepEqual(scope.rows.map((row) => [row.signInName, row.passkeyName, row.confirming]), [['lopu-dev', true, false], ['lopu-ios', false, true]]);
	assert.match(scope.rows[0].usage, /^Last used /);
	assert.match(scope.rows[1].usage, /^Not used to sign in yet/);
	assert.equal(scope.passkeyName, 'lopu-dev');
	assert.equal(scope.passkeyUsesAlias, true);
	assert.equal(scope.environment, view.environment);

	const cold = signInAliasesScope({ ...base, view: null, loading: true });
	assert.equal(cold.coldLoading, true);
	assert.equal(cold.ready, false);
	assert.equal(cold.empty, false);

	// A background refresh keeps the cached rows usable (no cold spinner).
	const refreshing = signInAliasesScope({ ...base, loading: true });
	assert.equal(refreshing.coldLoading, false);
	assert.equal(refreshing.rows.length, 2);

	const none = signInAliasesScope({ ...base, view: { ...view, aliases: [], passkeys: { ...view.passkeys, name: 'lopu', displayName: 'Lopu' } } });
	assert.equal(none.empty, true);
	assert.equal(none.passkeyUsesAlias, false);
	assert.equal(none.passkeyName, 'lopu');
});

test('every binding in the default layout names a scope field', () => {
	const scope = { aliases: signInAliasesScope(base) } as Record<string, any>;
	const item = scope.aliases.rows[0];
	const bindings = new Set<string>();
	const visit = (value: unknown) => {
		if (typeof value === 'string') for (const match of value.matchAll(/\{([a-zA-Z.]+)\}/g)) bindings.add(match[1]);
		else if (Array.isArray(value)) value.forEach(visit);
		else if (value && typeof value === 'object') Object.values(value).forEach(visit);
	};
	visit(SIGN_IN_ALIAS_BLOCKS);
	assert.ok(bindings.size > 10);
	const has = (path: string) => {
		const [root, ...keys] = path.split('.');
		let current: any = root === 'item' ? item : scope[root];
		for (const key of keys) {
			if (!current || typeof current !== 'object' || !(key in current)) return false;
			current = current[key];
		}
		return current !== undefined;
	};
	for (const path of bindings) assert.ok(has(path), path);
	// No account data is baked into the stored layout.
	assert.doesNotMatch(JSON.stringify(SIGN_IN_ALIAS_BLOCKS), /lopu|thingtime\.com/);
});

test('renaming one row: one editor at a time, preview, warnings and blocked saves', () => {
	const idle = signInAliasesScope(base);
	assert.deepEqual(idle.rows.map((row) => [row.idle, row.renaming]), [[true, false], [true, false]]);

	const editing = signInAliasesScope({ ...base, renamingId: 'a', renameDraft: 'Staging' });
	const [dev, ios] = editing.rows;
	assert.equal(dev.renaming, true);
	assert.equal(dev.idle, false, 'the row buttons give way to the editor');
	assert.equal(ios.renaming, false);
	assert.equal(ios.idle, true);
	assert.equal(dev.renameDraft, 'Staging');
	assert.equal(dev.renameDisabled, false);
	assert.match(dev.renameHint, /sign in as lopu-staging/);
	assert.match(dev.renameHint, /lopu-dev stops working right away/);
	assert.match(dev.renameHint, /New passkeys will use the new name too/, 'the passkey-naming alias says so');
	assert.doesNotMatch(signInAliasesScope({ ...base, renamingId: 'b', renameDraft: 'tablet' }).rows[1].renameHint, /passkeys/);

	const blocked = (renameDraft: string, pattern: RegExp) => {
		const row = signInAliasesScope({ ...base, renamingId: 'a', renameDraft }).rows[0];
		assert.equal(row.renameDisabled, true, renameDraft);
		assert.match(row.renameHint, pattern, renameDraft);
	};
	blocked('', /Type the new alias/);
	blocked('-bad', /Use letters/);
	blocked('DEV', /current name/);
	blocked('ios', /lopu-ios is already one of your aliases/);
	assert.equal(signInAliasesScope({ ...base, busy: true, renamingId: 'a', renameDraft: 'staging' }).rows[0].renameDisabled, true, 'busy blocks saving');

	// A delete confirmation for the same row wins over a stale rename editor.
	const both = signInAliasesScope({ ...base, confirmingId: 'a', renamingId: 'a', renameDraft: 'x' }).rows[0];
	assert.deepEqual([both.confirming, both.renaming, both.idle], [true, false, false]);
});
