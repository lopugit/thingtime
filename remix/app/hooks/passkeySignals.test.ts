import assert from 'node:assert/strict';
import test from 'node:test';

import { passkeyRelabelSupported, relabelSavedPasskeys } from './passkeySignals';

const label = { rpId: 'thingtime.com', userHandle: 'dXNlcg', name: 'lopu-dev', displayName: 'Lopu (dev)' };

const withBrowser = async (api: Record<string, unknown> | undefined, run: () => Promise<void>, secure = true) => {
	const globals = globalThis as any;
	const saved = { window: globals.window, PublicKeyCredential: globals.PublicKeyCredential };
	globals.window = { isSecureContext: secure };
	globals.PublicKeyCredential = api;
	try { await run(); }
	finally { globals.window = saved.window; globals.PublicKeyCredential = saved.PublicKeyCredential; }
};

test('relabelling sends only signalCurrentUserDetails for this account', async () => {
	const sent: unknown[] = [];
	const forbidden = () => { throw new Error('must never be called: it would hide other environments’ passkeys'); };
	await withBrowser({
		signalCurrentUserDetails: async (details: unknown) => { sent.push(details); },
		signalUnknownCredential: forbidden,
		signalAllAcceptedCredentials: forbidden
	}, async () => {
		assert.equal(passkeyRelabelSupported(), true);
		assert.equal(await relabelSavedPasskeys(label), 'sent');
	});
	assert.deepEqual(sent, [{ rpId: 'thingtime.com', userId: 'dXNlcg', name: 'lopu-dev', displayName: 'Lopu (dev)' }]);
});

test('unsupported browsers, insecure pages and partial labels do nothing', async () => {
	const sent: unknown[] = [];
	const api = { signalCurrentUserDetails: async (details: unknown) => { sent.push(details); } };
	await withBrowser({}, async () => {
		assert.equal(passkeyRelabelSupported(), false);
		assert.equal(await relabelSavedPasskeys(label), 'unsupported');
	});
	await withBrowser(api, async () => {
		assert.equal(passkeyRelabelSupported(), false);
		assert.equal(await relabelSavedPasskeys(label), 'unsupported');
	}, false);
	await withBrowser(api, async () => {
		assert.equal(await relabelSavedPasskeys({ ...label, userHandle: '' }), 'unsupported');
		assert.equal(await relabelSavedPasskeys(null), 'unsupported');
	});
	assert.deepEqual(sent, []);
});

test('a password manager refusal is reported to the caller', async () => {
	await withBrowser({ signalCurrentUserDetails: async () => { throw new DOMException('nope', 'NotAllowedError'); } }, async () => {
		await assert.rejects(relabelSavedPasskeys(label), /nope/);
	});
});
