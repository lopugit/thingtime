import assert from 'node:assert/strict';
import test from 'node:test';

import { fromBin, toBin } from './binary';
import {
	createSignInAlias,
	deleteSignInAlias,
	listSignInAliases,
	normalizeSignInAlias,
	passkeyUserNameFor,
	recordSignInAliasUse,
	resolveSignInAlias,
	setPasskeySignInAlias,
	signInAliasesAvailable,
	signInAliasName,
	signInNameClaimedByAlias,
	toPublicSignInAliases,
	usernameHasHyphen
} from './signInAliases';

// In-memory stand-in for the HOME things collection: enough of Mongo's
// filter semantics for this module, plus the global root uniqueKeys index.
const value = (doc: any, path: string) => path.split('.').reduce((current, key) => current?.[key], doc);
const keyText = (key: unknown) => fromBin(key);
const matches = (doc: any, filter: Record<string, any>) =>
	Object.entries(filter).every(([path, expected]) => {
		const actual = value(doc, path);
		if (expected && typeof expected === 'object' && '$ne' in expected) return actual !== expected.$ne;
		if (path === 'uniqueKeys') return (actual || []).some((key: unknown) => keyText(key) === keyText(expected));
		if (Array.isArray(actual)) return actual.includes(expected);
		return actual === expected;
	});
const apply = (doc: any, update: any) => {
	for (const [path, next] of Object.entries(update.$set || {})) {
		const keys = path.split('.');
		const last = keys.pop()!;
		keys.reduce((current, key) => (current[key] ??= {}), doc)[last] = next;
	}
};

const fakeThings = () => {
	const docs: any[] = [];
	const collection = {
		docs,
		find: (filter: any) => ({ toArray: async () => docs.filter((doc) => matches(doc, filter)) }),
		findOne: async (filter: any) => docs.find((doc) => matches(doc, filter)) ?? null,
		insertOne: async (doc: any) => {
			const taken = new Set(docs.flatMap((existing) => (existing.uniqueKeys || []).map(keyText)));
			if ((doc.uniqueKeys || []).some((key: unknown) => taken.has(keyText(key)))) throw Object.assign(new Error('duplicate key'), { code: 11000 });
			docs.push(doc);
			return { acknowledged: true };
		},
		deleteOne: async (filter: any) => {
			const index = docs.findIndex((doc) => matches(doc, filter));
			if (index >= 0) docs.splice(index, 1);
			return { deletedCount: index >= 0 ? 1 : 0 };
		},
		updateOne: async (filter: any, update: any) => {
			const doc = docs.find((entry) => matches(entry, filter));
			if (doc) apply(doc, update);
			return { matchedCount: doc ? 1 : 0 };
		},
		updateMany: async (filter: any, update: any) => {
			const hits = docs.filter((doc) => matches(doc, filter));
			hits.forEach((doc) => apply(doc, update));
			return { matchedCount: hits.length };
		}
	};
	return collection;
};

const setup = () => {
	const things = fakeThings();
	const users = new Map<string, any>([
		['u1', { id: 'u1', username: 'lopu' }],
		['u2', { id: 'u2', username: 'ada' }],
		['u3', { id: 'u3', username: 'thingtime-platform' }],
		['u4', { id: 'u4', username: 'lopu-legacy' }]
	]);
	let clock = Date.parse('2026-12-12T00:00:00.000Z');
	const deps = {
		things: async () => things as any,
		findUserById: async (id: string) => users.get(id) ?? null,
		findUserByUsername: async (name: string) => [...users.values()].find((user) => user.username === name.trim().toLowerCase()) ?? null,
		now: () => new Date((clock += 1000))
	};
	return { things, users, deps: deps as any };
};

const lopu = { id: 'u1', username: 'lopu' };
const ada = { id: 'u2', username: 'ada' };

test('alias names: normalized, hyphen-led and never public', () => {
	assert.equal(normalizeSignInAlias(' Dev '), 'dev');
	assert.equal(normalizeSignInAlias('dev-ios'), 'dev-ios');
	assert.equal(normalizeSignInAlias('mac.mini_2'), 'mac.mini_2');
	for (const bad of ['', '-dev', 'dev-', 'de v', 'dév', '.dev', null, 7]) assert.equal(normalizeSignInAlias(bad), null, String(bad));
	assert.equal(signInAliasName('Lopu', 'dev'), 'lopu-dev');
	assert.equal(usernameHasHyphen('lopu-dev'), true);
	assert.equal(usernameHasHyphen('lopu_dev'), false);
	assert.equal(signInAliasesAvailable({ id: 'x', username: 'svc', accountKind: 'service' }), false);
	assert.equal(signInAliasesAvailable({ id: 'x', username: 'guest', temporary: true }), false);
	assert.equal(signInAliasesAvailable(lopu), true);
});

test('creating aliases: first names passkeys, duplicates and usernames refused, globally unique', async () => {
	const { things, deps } = setup();
	const first = await createSignInAlias(lopu, 'Dev', deps);
	assert.equal(first.ok, true);
	assert.ok(first.ok);
	assert.deepEqual(first.alias, { ...first.alias, alias: 'dev', signInName: 'lopu-dev', passkeyName: true, lastUsedAt: null });
	const doc = things.docs[0];
	assert.equal(doc.ownerId, 'u1');
	assert.deepEqual(doc.thingtime, ['sign-in-alias']);
	assert.deepEqual(doc.acl, ['tt:user']);
	assert.equal(doc.storageClass, 'control');
	assert.equal(keyText(doc.uniqueKeys[0]), 'signInName:lopu-dev');

	const second = await createSignInAlias(lopu, 'ios', deps);
	assert.ok(second.ok);
	assert.equal(second.alias.passkeyName, false, 'only the first alias names passkeys automatically');
	assert.deepEqual(second.aliases.map((alias) => alias.signInName), ['lopu-dev', 'lopu-ios']);

	assert.equal((await createSignInAlias(lopu, 'DEV', deps) as any).status, 409);
	assert.equal((await createSignInAlias(lopu, '-x', deps) as any).status, 400);
	// `lopu-legacy` is an existing (pre-rule) username: an exact username wins
	// at sign-in, so the alias could never work and is refused.
	assert.deepEqual(await createSignInAlias(lopu, 'legacy', deps), { ok: false, status: 409, error: 'lopu-legacy is already a username' });
	assert.equal((await createSignInAlias({ id: 's', username: 'svc', accountKind: 'service' }, 'dev', deps) as any).status, 403);

	// The complete sign-in name is globally unique: a row another account
	// already holds for ada-x blocks it through the unique index.
	things.docs.push({ ...doc, shareId: 'other', ownerId: 'u1', crystal: { alias: 'elsewhere' }, uniqueKeys: [toBin('signInName:ada-x')] });
	assert.deepEqual(await createSignInAlias(ada, 'x', deps), { ok: false, status: 409, error: 'ada-x is already taken' });
	assert.equal((await createSignInAlias(ada, 'y', deps)).ok, true);
	assert.equal(await signInNameClaimedByAlias('LOPU-DEV', deps), true);
	assert.equal(await signInNameClaimedByAlias('lopu', deps), false);
});

test('a racing duplicate insert surfaces as 409, not a crash', async () => {
	const { things, deps } = setup();
	await createSignInAlias(lopu, 'dev', deps);
	// Simulate the row arriving between the owner read and the insert.
	const stale = { ...deps, things: async () => ({ ...things, find: () => ({ toArray: async () => [] }) }) };
	assert.deepEqual(await createSignInAlias(lopu, 'dev', stale), { ok: false, status: 409, error: 'lopu-dev is already taken' });
});

test('resolving aliases signs into the owner only while the name still matches', async () => {
	const { things, users, deps } = setup();
	const created = await createSignInAlias(lopu, 'dev', deps);
	assert.ok(created.ok);
	const resolved = await resolveSignInAlias(' Lopu-Dev ', deps);
	assert.equal(resolved?.user.id, 'u1');
	assert.equal(resolved?.aliasId, created.alias.id);
	assert.equal(await resolveSignInAlias('lopu', deps), null);
	assert.equal(await resolveSignInAlias('lopu-ios', deps), null);

	// A renamed owner no longer spells the stored name: never sign in.
	users.set('u1', { id: 'u1', username: 'lopu2' });
	assert.equal(await resolveSignInAlias('lopu-dev', deps), null);
	users.set('u1', { id: 'u1', username: 'lopu' });
	// A deleted owner resolves to nothing.
	users.delete('u1');
	assert.equal(await resolveSignInAlias('lopu-dev', deps), null);
	users.set('u1', { id: 'u1', username: 'lopu' });

	await recordSignInAliasUse(created.alias.id, deps);
	const [listed] = await listSignInAliases(lopu, deps);
	assert.match(listed.lastUsedAt || '', /^2026-12-12T/);

	// Legacy hyphenated usernames keep their own aliases unambiguous.
	const platform = { id: 'u3', username: 'thingtime-platform' };
	const platformAlias = await createSignInAlias(platform, 'dev', deps);
	assert.ok(platformAlias.ok);
	assert.equal((await resolveSignInAlias('thingtime-platform-dev', deps))?.user.id, 'u3');
	assert.equal(things.docs.length, 2);
});

test('choosing the passkey name flags one alias, null returns to the username', async () => {
	const { deps } = setup();
	const dev = await createSignInAlias(lopu, 'dev', deps);
	const ios = await createSignInAlias(lopu, 'ios', deps);
	assert.ok(dev.ok && ios.ok);

	const chosen = await setPasskeySignInAlias(lopu, ios.alias.id, deps);
	assert.ok(chosen.ok);
	assert.deepEqual(chosen.aliases.map((alias) => [alias.alias, alias.passkeyName]), [['dev', false], ['ios', true]]);
	assert.equal(passkeyUserNameFor('lopu', chosen.aliases), 'lopu-ios');

	const cleared = await setPasskeySignInAlias(lopu, null, deps);
	assert.ok(cleared.ok);
	assert.equal(cleared.aliases.some((alias) => alias.passkeyName), false);
	assert.equal(passkeyUserNameFor('lopu', cleared.aliases), 'lopu');

	assert.equal((await setPasskeySignInAlias(lopu, 'missing', deps) as any).status, 404);
	assert.equal((await setPasskeySignInAlias(ada, dev.alias.id, deps) as any).status, 404, 'cannot flag another account’s alias');
	assert.equal((await setPasskeySignInAlias(lopu, 5, deps) as any).status, 400);
});

test('deleting removes only the owner’s alias and it stops resolving', async () => {
	const { deps } = setup();
	const dev = await createSignInAlias(lopu, 'dev', deps);
	assert.ok(dev.ok);
	assert.equal((await deleteSignInAlias(ada, dev.alias.id, deps) as any).status, 404);
	assert.equal((await deleteSignInAlias(lopu, '', deps) as any).status, 400);
	const removed = await deleteSignInAlias(lopu, dev.alias.id, deps);
	assert.deepEqual(removed, { ok: true, aliases: [] });
	assert.equal(await resolveSignInAlias('lopu-dev', deps), null);
});

test('the newest passkey-name choice wins when two flags race', () => {
	const docs = [
		{ shareId: 'a', createdAt: new Date('2026-01-01'), crystal: { alias: 'dev', passkeyName: true, passkeyNameAt: '2026-02-01T00:00:00.000Z' } },
		{ shareId: 'b', createdAt: new Date('2026-01-02'), crystal: { alias: 'ios', passkeyName: true, passkeyNameAt: '2026-03-01T00:00:00.000Z' } },
		{ shareId: 'c', createdAt: new Date('2026-01-03'), crystal: {} }
	];
	const aliases = toPublicSignInAliases('lopu', docs);
	assert.deepEqual(aliases.map((alias) => [alias.signInName, alias.passkeyName]), [['lopu-dev', false], ['lopu-ios', true]]);
});
