import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ShellPageScope } from './shellContext';
import { rememberShellPage, setShowMyShellData, useCanvasShellScope, useShellPageMemory } from './shellPageMemory';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_PASSWORDS, PASSWORDS_PAGE_PARTS, passwordsPageScope, type ShellScope } from './shellScope';

// Any Component on a page can read its `shell` scope, so nothing a person keeps
// in the password manager may reach it. This is the manager's state with a
// marked value in every place one can sit.
const SECRETS = {
	title: 'SECRET-entry-title',
	username: 'SECRET-username',
	password: 'SECRET-password-value',
	totp: 'otpauth://totp/SECRET-totp?secret=SECRETTOTPSEED',
	draft: 'SECRET-unsaved-draft',
	draftId: 'SECRET-draft-id',
	vault: 'SECRET-vault-name',
	vaultId: 'SECRET-vault-id',
	invite: 'SECRET-invite-name',
	imported: 'SECRET-imported-entry',
	search: 'SECRET-search-text'
};

const state = {
	configured: true,
	error: '',
	vaultSupport: true,
	rail: false,
	setup: true,
	draft: {
		id: SECRETS.draftId,
		revision: 3,
		placement: { vaultId: SECRETS.vaultId, role: 'owner' },
		entry: {
			title: SECRETS.draft,
			passwordType: 'login',
			fields: [
				{ id: 'username', label: 'Username', type: 'text', value: SECRETS.username },
				{ id: 'password', label: 'Password', type: 'password', value: SECRETS.password },
				{ id: 'code', label: 'Code', type: 'totp', value: SECRETS.totp }
			]
		}
	},
	records: [{ id: 'record', title: SECRETS.title, username: SECRETS.username }],
	vaults: [{ id: SECRETS.vaultId, name: SECRETS.vault }],
	invites: [{ id: 'invite', name: SECRETS.invite }],
	imported: { count: 1, entries: [{ title: SECRETS.imported }] },
	search: SECRETS.search,
	scope: SECRETS.vaultId
};

const leaks = (value: unknown): string[] => {
	const json = JSON.stringify(value);
	return Object.values(SECRETS).filter((secret) => json.includes(secret));
};

test('the passwords scope carries none of the manager\'s entries, draft, vaults, search or import', () => {
	assert.equal(leaks(state).length, Object.keys(SECRETS).length, 'the fixture holds every marked value');
	assert.deepEqual(leaks(passwordsPageScope(state)), []);
	assert.deepEqual(leaks(passwordsPageScope({ ...state, rail: true, draft: null })), []);
});

test('the passwords scope is layout state only: flags, the column layout and the error text', () => {
	const scope = passwordsPageScope({ ...state, error: 'Please try again.' });
	assert.deepEqual(Object.keys(scope).sort(), ['error', 'has', 'unconfigured', 'view']);
	assert.equal(typeof scope.unconfigured, 'boolean');
	assert.ok(['rail', 'entry', 'list'].includes(scope.view));
	assert.deepEqual(Object.keys(scope.has).sort(), [...PASSWORDS_PAGE_PARTS].sort());
	for (const [part, shown] of Object.entries(scope.has)) assert.equal(typeof shown, 'boolean', part);
	assert.equal(scope.error, 'Please try again.');
});

test('the passwords scope follows the native layout\'s rules', () => {
	const view = (rail: boolean, draft: object | null) => passwordsPageScope({ ...state, rail, draft }).view;
	assert.equal(view(true, null), 'rail');
	assert.equal(view(false, {}), 'entry');
	assert.equal(view(false, null), 'list');
	// Unknown is not "not configured": the notice waits for the server's answer.
	assert.equal(passwordsPageScope({ ...state, configured: null }).unconfigured, false);
	assert.equal(passwordsPageScope({ ...state, configured: false }).unconfigured, true);
	const old = passwordsPageScope({ ...state, vaultSupport: false, setup: false, draft: null }).has;
	assert.deepEqual(PASSWORDS_PAGE_PARTS.filter((part) => !old[part]), ['setup', 'vaults', 'vaultHeader', 'editor']);
});

test('the page memory never holds the passwords page, and its canvas always shows the example', () => {
	const errorText = 'SECRET-server-message';
	const seen: { pages?: ShellPageScope; canvas?: ShellScope } = {};
	const Read = () => {
		seen.pages = useShellPageMemory('viewer').pages;
		seen.canvas = useCanvasShellScope(DEFAULT_SHELL_SCOPE, true, 'viewer');
		return null;
	};
	rememberShellPage('viewer', { passwords: passwordsPageScope({ ...state, error: errorText }) });
	// With "Show my data" on, the canvas prefers whatever is remembered.
	setShowMyShellData(true);
	renderToStaticMarkup(React.createElement(Read));
	setShowMyShellData(false);
	assert.equal(seen.pages?.passwords, undefined);
	assert.ok(!JSON.stringify(seen.pages).includes(errorText));
	assert.equal(seen.canvas?.passwords, EXAMPLE_SHELL_PASSWORDS);
});
