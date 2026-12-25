import assert from 'node:assert/strict';
import test from 'node:test';

import { QUIET } from '~/theme/quiet';
import { appTokens } from './ReviewLayer';

test('the review sets every token that the recipes use, as the app chose it', () => {
	const tokens = appTokens({ getPropertyValue: (name) => (name === '--tt-ink' ? ' #abcdef ' : '') });
	assert.equal(tokens['--tt-ink'], '#abcdef');
	assert.match(tokens['--tt-card'], /^#/);
	const used = [...JSON.stringify(QUIET).matchAll(/var\((--tt-[\w-]+)/g)].map(([, name]) => name).filter((name) => name !== '--tt-nav-clearance');
	for (const name of ['--tt-shadow-popover', '--tt-radius-lg', ...used]) assert.ok(tokens[name], name);
	assert.doesNotMatch(tokens['--tt-font-body'] + tokens['--tt-font-mono'], /["']/, 'only the system fonts');
});
