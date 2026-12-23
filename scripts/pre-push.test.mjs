import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const hook = fileURLToPath(new URL('../.githooks/pre-push', import.meta.url));

test('pre-push refuses a push that drops graphify-out and allows every other push', () => {
	const cwd = mkdtempSync(path.join(tmpdir(), 'pre-push-'));
	const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8' }).trim();
	const commit = () => (git('add', '-A'), git('commit', '-qm', 'x', '--allow-empty'), git('rev-parse', 'HEAD'));
	const push = (sha) => spawnSync(hook, ['origin', 'url'], { cwd, input: `refs/heads/b ${sha} refs/heads/b ${'0'.repeat(40)}\n`, encoding: 'utf8' });
	try {
		git('init', '-q');
		const empty = commit();
		mkdirSync(path.join(cwd, 'graphify-out'));
		for (let i = 0; i < 4; i += 1) writeFileSync(path.join(cwd, 'graphify-out', `${i}.json`), String(i));
		const full = commit();
		git('update-ref', 'refs/remotes/origin/main', full);
		assert.equal(push(full).status, 0, 'unchanged');
		assert.equal(push('0'.repeat(40)).status, 0, 'deleting a remote branch');
		assert.equal(push(empty).status, 0, 'a branch cut before the folder existed');
		git('rm', '-q', 'graphify-out/0.json');
		assert.equal(push(commit()).status, 0, 'a normal refresh drops a few files');
		git('rm', '-rq', 'graphify-out');
		const dropped = push(commit());
		assert.equal(dropped.status, 1);
		assert.match(dropped.stderr, /0 files in graphify-out, main had 4/);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});
