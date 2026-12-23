'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { spawn } = require('node:child_process');
const { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const { brokenToolNames, directDependencyNames, ensureDependencies, parseToolNames, patchMarkers, unpatchedDependencies, withInstallLock } = require('./ensure-dependencies.js');

const silentLogger = {
	log() {},
	warn() {}
};

test('the install lock serialises installers and refuses unowned legacy lock removal', async () => {
	const directory = mkdtempSync(path.join(tmpdir(), 'tt-install-lock-'));
	const lockPath = path.join(directory, 'node_modules', '.thingtime-install.lock');
	try {
		// A legacy lock has no ownership proof: elapsed time alone cannot authorize deleting it.
		mkdirSync(lockPath, { recursive: true });
		const old = new Date(Date.now() - 16 * 60 * 1000);
		utimesSync(lockPath, old, old);
		const warnings = [];
		assert.throws(() => withInstallLock(() => 'ran', { lockPath, logger: silentLogger }), /Ownerless install lock/);
		assert.equal(existsSync(lockPath), true);
		rmSync(lockPath, { recursive: true });
		assert.equal(withInstallLock(() => 'ran', { lockPath, logger: { log() {}, warn: (message) => warnings.push(message) } }), 'ran');
		assert.equal(existsSync(lockPath), false, 'released after the run');

		// a live lock held by another process blocks until that process releases it
		mkdirSync(lockPath);
		// The path travels as an argv value, not as interpolated source: under
		// `node -e` the first user argument is process.argv[1], so the holder needs
		// no quoting or escaping of its own (JSON.stringify is not a JS escaper).
		const holder = spawn(
			process.execPath,
			['-e', "setTimeout(() => require('node:fs').rmSync(process.argv[1], { recursive: true, force: true }), 700)", lockPath],
			{ stdio: 'ignore' }
		);
		const logs = [];
		const started = Date.now();
		const result = withInstallLock(() => Date.now() - started, { lockPath, logger: { log: (message) => logs.push(message), warn() {} } });
		assert.ok(result >= 600, `waited for the holder (${result} ms)`);
		assert.match(logs[0], /Another dependency install is running/);
		assert.equal(existsSync(lockPath), false);
		await new Promise((resolve) => holder.on('exit', resolve));
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('forces a relink when a tool is broken despite complete direct links', () => {
	let repaired = false;
	const installs = [];

	ensureDependencies({
		tools: ['eslint'],
		findMissing: () => [],
		findBrokenTools: () => (repaired ? [] : ['eslint']),
		findUnpatched: () => [],
		install: (options) => {
			installs.push(options);
			repaired = true;
		},
		logger: silentLogger
	});

	assert.deepEqual(installs, [{ force: true }]);
});

test('check-only mode reports broken tools without mutating dependencies', () => {
	let installed = false;

	assert.throws(
		() =>
			ensureDependencies({
				checkOnly: true,
				tools: ['eslint'],
				findMissing: () => [],
				findBrokenTools: () => ['eslint'],
				findUnpatched: () => [],
				install: () => {
					installed = true;
				},
				logger: silentLogger
			}),
		/unusable tools: eslint/
	);
	assert.equal(installed, false);
});

// Reproduced 22 Dec 2026: install before a patch existed, then
// `pnpm install --frozen-lockfile --offline` (or --prefer-offline) once it
// does. pnpm links `@workflow+builders@4.1.6_patch_hash=…` with the original
// files, so local workflow steps failed again; only --force rewrote them.
const fakeInstall = (directory, { patched, installed = true }) => {
	writeFileSync(
		path.join(directory, 'pnpm-workspace.yaml'),
		"onlyBuiltDependencies:\n  - bcrypt\n\npatchedDependencies:\n  '@scope/pkg@1.2.3': patches/@scope__pkg@1.2.3.patch\n"
	);
	mkdirSync(path.join(directory, 'patches'), { recursive: true });
	writeFileSync(
		path.join(directory, 'patches', '@scope__pkg@1.2.3.patch'),
		'--- a/dist/index.js\n+++ b/dist/index.js\n@@ -1,2 +1,3 @@\n const a = 1;\n+// Thingtime patch: the fix\n+fix();\n'
	);
	const folder = path.join(directory, 'node_modules', '.pnpm', installed ? '@scope+pkg@1.2.3_patch_hash=abc' : '@scope+pkg@1.2.3', 'node_modules', '@scope', 'pkg', 'dist');
	mkdirSync(folder, { recursive: true });
	writeFileSync(path.join(folder, 'index.js'), patched ? 'const a = 1;\n// Thingtime patch: the fix\nfix();\n' : 'const a = 1;\n');
};

test('a patched dependency linked with its original files is reported unpatched', () => {
	const directory = mkdtempSync(path.join(tmpdir(), 'tt-unpatched-'));
	try {
		fakeInstall(directory, { patched: false });
		assert.deepEqual(unpatchedDependencies({ baseDir: directory }), ['@scope/pkg@1.2.3']);
		fakeInstall(directory, { patched: true });
		assert.deepEqual(unpatchedDependencies({ baseDir: directory }), []);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
	const missing = mkdtempSync(path.join(tmpdir(), 'tt-unpatched-'));
	try {
		// only the original folder is installed: the patch was never applied
		fakeInstall(missing, { patched: false, installed: false });
		assert.deepEqual(unpatchedDependencies({ baseDir: missing }), ['@scope/pkg@1.2.3']);
	} finally {
		rmSync(missing, { recursive: true, force: true });
	}
	assert.deepEqual(unpatchedDependencies({ baseDir: path.join(tmpdir(), 'tt-no-such-checkout') }), []);
});

// Reproduced 22 Dec 2026 on the Windows runner: pnpm keeps 60 characters there,
// so the folder is `@scope+pkg@1.2.3_pa_<hash>` and a patched install read as unpatched.
test('a patched folder that pnpm shortened is still found', () => {
	const directory = mkdtempSync(path.join(tmpdir(), 'tt-shortened-'));
	try {
		fakeInstall(directory, { patched: true });
		const store = path.join(directory, 'node_modules', '.pnpm');
		const short = `@scope+pkg@1.2.3_pa_${'a1'.repeat(16)}`;
		renameSync(path.join(store, '@scope+pkg@1.2.3_patch_hash=abc'), path.join(store, short));
		assert.deepEqual(unpatchedDependencies({ baseDir: directory }), []);
		writeFileSync(path.join(store, short, 'node_modules', '@scope', 'pkg', 'dist', 'index.js'), 'const a = 1;\n');
		assert.deepEqual(unpatchedDependencies({ baseDir: directory }), ['@scope/pkg@1.2.3']);
		// another package that only shares the kept start is not this one
		mkdirSync(path.join(store, `@scope+pkg@1.2.3_pa_${'b2'.repeat(16)}`, 'node_modules', 'other'), { recursive: true });
		writeFileSync(path.join(store, short, 'node_modules', '@scope', 'pkg', 'dist', 'index.js'), '// Thingtime patch: the fix\n');
		assert.deepEqual(unpatchedDependencies({ baseDir: directory }), []);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('an unpatched dependency forces one relink, since a plain install keeps the files', () => {
	let repaired = false;
	const installs = [];
	ensureDependencies({
		findMissing: () => [],
		findBrokenTools: () => [],
		findUnpatched: () => (repaired ? [] : ['@workflow/builders@4.1.6']),
		install: (options) => {
			installs.push(options);
			repaired = true;
		},
		logger: silentLogger
	});
	assert.deepEqual(installs, [{ force: true }]);

	assert.throws(
		() => ensureDependencies({ checkOnly: true, findMissing: () => [], findBrokenTools: () => [], findUnpatched: () => ['@workflow/builders@4.1.6'], install: () => assert.fail('check-only installed'), logger: silentLogger }),
		/unpatched: @workflow\/builders@4\.1\.6/
	);
});

test('this checkout has every pnpm patch applied', () => {
	const markers = patchMarkers(require('node:fs').readFileSync(path.join(__dirname, '..', 'patches', '@workflow__builders@4.1.6.patch'), 'utf8'));
	assert.match(markers.get('dist/swc-esbuild-plugin.js'), /Thingtime patch/);
	assert.deepEqual(unpatchedDependencies(), [], 'run `node scripts/ensure-dependencies.js` to relink');
});

test('validation tools are direct and start successfully', () => {
	assert.ok(directDependencyNames().includes('prettier'));
	assert.deepEqual(brokenToolNames(['eslint', 'prettier']), []);
});

test('parses repeated and comma-separated tool probes', () => {
	assert.deepEqual(parseToolNames(['--tool=eslint', '--quiet', '--tool=prettier,eslint']), ['eslint', 'prettier', 'eslint']);
});


test('a killed installer is diagnosed immediately without stealing a possible child lock', async () => {
 const directory = mkdtempSync(path.join(tmpdir(), 'tt-exited-install-'));
 const lockPath = path.join(directory, '.thingtime-install.lock');
 const helper = path.join(__dirname, 'ensure-dependencies.js');
 const holder = spawn(process.execPath, ['-e', "require(process.argv[1]).withInstallLock(() => { process.stdout.write('locked\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000); }, {lockPath: process.argv[2]})", helper, lockPath], { stdio: ['ignore', 'pipe', 'pipe'] });
 try {
  await new Promise((resolve, reject) => { holder.stdout.once('data', resolve); holder.once('error', reject); holder.once('exit', code => reject(new Error(`holder exited before ready: ${code}`))); });
  const exited = new Promise(resolve => holder.once('exit', resolve));
  holder.kill('SIGKILL');
  await exited;
  const started = Date.now();
  assert.throws(() => withInstallLock(() => 'must not run', { lockPath, logger: silentLogger }), /Interrupted installer lock/);
  assert.ok(Date.now() - started < 1000, 'does not wait ten minutes on a dead holder');
  assert.equal(existsSync(lockPath), true, 'preserves possible child installer ownership');
 } finally { holder.kill(); rmSync(directory, {recursive: true, force: true}); }
});


test('an old lock held by a live installer is never stolen', async () => {
 const directory = mkdtempSync(path.join(tmpdir(), 'tt-live-install-'));
 const lockPath = path.join(directory, '.thingtime-install.lock');
 const helper = path.join(__dirname, 'ensure-dependencies.js');
 const holder = spawn(process.execPath, ['-e', "require(process.argv[1]).withInstallLock(() => { const old = new Date(Date.now() - 20*60*1000); require('node:fs').utimesSync(process.argv[2], old, old); process.stdout.write('locked\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700); }, {lockPath: process.argv[2]})", helper, lockPath], {stdio: ['ignore', 'pipe', 'pipe']});
 const exited = new Promise(resolve => holder.once('exit', resolve));
 try {
  await new Promise((resolve, reject) => { holder.stdout.once('data', resolve); holder.once('error', reject); });
  const start = Date.now();
  const elapsed = withInstallLock(() => Date.now() - start, {lockPath, logger: silentLogger});
  assert.ok(elapsed >= 600, `waited for live owner (${elapsed}ms)`);
  assert.equal(existsSync(lockPath), false);
  await exited;
 } finally { holder.kill(); rmSync(directory, {recursive: true, force: true}); }
});
