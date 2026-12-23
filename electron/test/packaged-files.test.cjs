'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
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

// Regression (Dec 2026): in-app updates ran `xcrun stapler validate` and
// `otool` on users' Macs. Both are Command Line Tools shims, so on a Mac
// without developer tools every update failed and macOS asked to install them.
// Shims link libxcselect: `otool -L /usr/bin/git` lists /usr/lib/libxcselect.dylib.
const DEVELOPER_TOOL_SHIMS = 'xcrun|xcodebuild|xcode-select|stapler|notarytool|altool|otool|lipo|nm|strings|strip|size|vtool|dyld_info|install_name_tool|codesign_allocate|ld|clang|cc|gcc|swift|swiftc|make|git|python3|pip3|lldb|dwarfdump|dsymutil|objdump';
const developerToolCall = new RegExp(`(?:/usr/bin/(?:${DEVELOPER_TOOL_SHIMS})\\b|/Applications/Xcode|/Library/Developer/CommandLineTools|['"\`](?:xcrun|xcodebuild|xcode-select|stapler|notarytool|otool|lipo|git|python3)['"\`])`, 'u');
// python3 here only unlocks the GNOME keyring and refuses to run off Linux.
const linuxOnly = new Set(['lib/native-passwords/consumers.cjs /usr/bin/python3']);
// git here only runs in a source checkout; the test below proves a packaged app never starts it.
const checkoutOnly = new Set(["scripts/install-local-app.mjs 'git'"]);

test('code that runs on users\' Macs never starts a developer-tool shim', () => {
	const extraResources = require('../package.json').build.extraResources
		.map((entry) => entry.from)
		.filter((from) => /\.(?:c|m)?js$/u.test(from) && fs.existsSync(path.join(electronDir, from)));
	const files = [...packagedFiles(), ...extraResources];
	assert.ok(files.includes('scripts/verify-signed-app.mjs'));
	assert.ok(files.includes('scripts/verify-share-extension.mjs'));
	const calls = [];
	for (const file of files) {
		fs.readFileSync(path.join(electronDir, file), 'utf8').split('\n').forEach((line, index) => {
			const match = developerToolCall.exec(line);
			if (match && !linuxOnly.has(`${file} ${match[0]}`) && !checkoutOnly.has(`${file} ${match[0]}`)) calls.push(`${file}:${index + 1} ${match[0]}`);
		});
	}
	assert.deepEqual(calls, []);
});

test('the installer does not start git without a source checkout', async () => {
	const { fetchOriginMain } = await import('../scripts/install-local-app.mjs');
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thingtime-no-checkout-'));
	const started = path.join(root, 'git-started');
	fs.writeFileSync(path.join(root, 'git'), `#!/bin/sh\ntouch "${started}"\nexit 1\n`, { mode: 0o755 });
	const originalPath = process.env.PATH;
	process.env.PATH = `${root}${path.delimiter}${originalPath}`;
	try {
		assert.equal(fetchOriginMain(root), null);
		assert.equal(fs.existsSync(started), false);
		// The same stand-in does start once the folder is a checkout.
		fs.mkdirSync(path.join(root, '.git'));
		assert.equal(fetchOriginMain(root), null);
		assert.equal(fs.existsSync(started), true);
	} finally {
		process.env.PATH = originalPath;
		fs.rmSync(root, { recursive: true, force: true });
	}
});
