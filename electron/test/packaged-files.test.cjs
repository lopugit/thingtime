'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const electronDir = path.resolve(__dirname, '..');
const patterns = require('../package.json').build.files;
const matchers = patterns.map((pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replace(/\*\*\//gu, '\0').replace(/\*/gu, '[^/]*').replace(/\0/gu, '(?:.*/)?')}$`, 'u'));
const packaged = (relative) => matchers.some((matcher) => matcher.test(relative));

function packagedFiles(directory = electronDir, prefix = '') {
	return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const relative = `${prefix}${entry.name}`;
		if (entry.isDirectory()) return ['node_modules', 'dist', 'release', 'test'].includes(entry.name) ? [] : packagedFiles(path.join(directory, entry.name), `${relative}/`);
		return /\.(?:c|m)?js$/u.test(entry.name) && packaged(relative) ? [relative] : [];
	});
}

// Regression: verify-signed-app.mjs imported verify-password-provider.mjs, which
// was not packaged, so every in-app release verification failed with
// ERR_MODULE_NOT_FOUND and no cached release could be installed.
test('every relative import of a packaged script is packaged too', () => {
	const files = packagedFiles();
	assert.ok(files.includes('scripts/verify-signed-app.mjs'));
	const missing = [];
	for (const file of files) {
		const source = fs.readFileSync(path.join(electronDir, file), 'utf8');
		for (const [, specifier] of source.matchAll(/(?:from\s+|import\(\s*|require\(\s*)['"](\.{1,2}\/[^'"]+)['"]/gu)) {
			const target = path.relative(electronDir, path.resolve(electronDir, path.dirname(file), specifier));
			if (!packaged(target)) missing.push(`${file} → ${target}`);
		}
	}
	assert.deepEqual(missing, []);
});
