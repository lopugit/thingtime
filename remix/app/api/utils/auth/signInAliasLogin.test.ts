import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveLoginAccount } from './loginUser';
import { describePasskeyEnvironment, passkeyLabel, passkeyUnavailableMessage } from './passkeys';
import { registerUser } from './registerUser';
import type { PublicSignInAlias } from './signInAliasNames';

const alias = (value: string, passkeyName = false): PublicSignInAlias => ({
	id: value, alias: value, signInName: `lopu-${value}`, passkeyName, createdAt: null, lastUsedAt: null
});

test('login tries the exact username before an alias', async () => {
	const calls: string[] = [];
	const deps = {
		findUserByUsername: async (name: string) => { calls.push(`user:${name}`); return name === 'thingtime-platform' ? { id: 'legacy' } : name === 'lopu' ? { id: 'lopu' } : null; },
		resolveSignInAlias: async (name: string) => { calls.push(`alias:${name}`); return name === 'lopu-dev' ? { user: { id: 'lopu' }, aliasId: 'a1' } : null; }
	} as any;

	assert.deepEqual(await resolveLoginAccount(' Lopu-Dev ', deps), { user: { id: 'lopu' }, aliasId: 'a1' });
	assert.deepEqual(calls, ['user:lopu-dev', 'alias:lopu-dev']);

	calls.length = 0;
	// An existing hyphenated username keeps signing in as itself.
	assert.deepEqual(await resolveLoginAccount('thingtime-platform', deps), { user: { id: 'legacy' }, aliasId: null });
	assert.deepEqual(calls, ['user:thingtime-platform']);

	assert.equal(await resolveLoginAccount('lopu-nothere', deps), null);
	assert.equal(await resolveLoginAccount('   ', deps), null);
	assert.deepEqual(await resolveLoginAccount('lopu', deps), { user: { id: 'lopu' }, aliasId: null });
});

test('passkeys are labelled with the chosen alias, else the username', () => {
	const user = { username: 'lopu', displayName: 'Lopu' };
	assert.deepEqual(passkeyLabel(user, []), { name: 'lopu', displayName: 'Lopu' });
	assert.deepEqual(passkeyLabel(user, [alias('dev'), alias('ios')]), { name: 'lopu', displayName: 'Lopu' });
	assert.deepEqual(passkeyLabel(user, [alias('dev', true), alias('ios')]), { name: 'lopu-dev', displayName: 'Lopu (dev)' });
	assert.deepEqual(passkeyLabel({ username: 'lopu', displayName: null } as any, [alias('ios', true)]), { name: 'lopu-ios', displayName: 'lopu (ios)' });
});

test('a passkey from another environment gets a message naming this one', () => {
	const request = new Request('https://dev.thingtime.com/api/v1/auth/passkeys/login', { method: 'POST' });
	const development = describePasskeyEnvironment(request, { kind: 'development', id: 'development' } as any);
	assert.match(development, /\(development accounts\)$/);
	assert.match(describePasskeyEnvironment(request, { kind: 'production', id: 'production' } as any), /\(production accounts\)$/);
	assert.match(describePasskeyEnvironment(request, { kind: 'custom', id: 'custom:demo' } as any), /\(custom:demo accounts\)$/);
	const message = passkeyUnavailableMessage(development);
	assert.ok(message.includes(development));
	assert.match(message, /every Thingtime environment/);
	assert.match(message, /Settings → Security/);
	// Same wording whatever the cause, so credential ids cannot be probed.
	assert.doesNotMatch(message, /unknown|revoked|not found/i);
});

test('new usernames cannot contain a hyphen; the refusal touches nothing', async () => {
	const result = await registerUser({ username: 'lopu-dev', password: 'a long enough password', email: 'x@example.invalid', inviteToken: 'never-read' } as any);
	assert.equal(result.ok, false);
	assert.equal((result as any).status, 400);
	assert.match((result as any).error, /can’t contain “-”/);
});
