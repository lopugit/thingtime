import assert from 'node:assert/strict';
import test from 'node:test';

import { BACKUP_DESTINATIONS_VAULT_LABEL } from '~/api/utils/backups/backupDestinations';
import { DNS_TOKEN_LABEL } from '~/api/utils/domains/domains';
import { IOS_RELEASE_CREDENTIAL_LABEL, IOS_RELEASE_POLICY_LABEL } from '~/api/utils/releases/iosReleaseCore';
import { GOOGLE_OAUTH_CREDENTIAL_LABEL } from '~/credentials/importContract';

import { adminSecretIsBundle, adminSecretUse } from './adminSecretUses';

test('every name the server reads says what uses it', () => {
	for (const name of [DNS_TOKEN_LABEL, BACKUP_DESTINATIONS_VAULT_LABEL, IOS_RELEASE_CREDENTIAL_LABEL, IOS_RELEASE_POLICY_LABEL, GOOGLE_OAUTH_CREDENTIAL_LABEL, 'google-mail-oauth']) {
		assert.ok(adminSecretUse(name), name);
	}
	assert.equal(adminSecretUse('connections-facebook-oauth'), 'Connections: Facebook sign-in');
	assert.equal(adminSecretUse('something-else'), null);
	assert.equal(adminSecretUse('constructor'), null);
});

test('only per-environment sign-in bundles refuse a typed replacement', () => {
	assert.equal(adminSecretIsBundle(GOOGLE_OAUTH_CREDENTIAL_LABEL), true);
	assert.equal(adminSecretIsBundle('google-mail-oauth'), true);
	assert.equal(adminSecretIsBundle(DNS_TOKEN_LABEL), false);
});
