import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fastPathCandidate, stillOwned, updateOutdatedBranches } from './lopu-update-outdated.mjs';

const repository = 'owner/repo';
const headSha = 'a'.repeat(40);
const item = (overrides = {}) => ({
  number: 1576,
  head: 'claude/cloudflare-deploy',
  base: 'main',
  mode: 'outdated',
  manual_retry: false,
  recover_rebase_pause: false,
  head_sha: headSha,
  base_sha: 'b'.repeat(40),
  queue_total: 2,
  relationships: { parents: [], children: [], targetRoot: true, targetMissing: false },
  ...overrides,
});
const livePr = (overrides = {}) => ({
  state: 'open',
  number: 1576,
  head: { repo: { full_name: repository }, ref: 'claude/cloudflare-deploy', sha: headSha },
  base: { repo: { full_name: repository }, ref: 'main' },
  labels: [],
  ...overrides,
});
const fakeApi = (responses) => {
  const calls = [];
  const request = async (method, path, body) => {
    calls.push({ method, path, body });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, request };
};

test('only behind-only root-branch PRs outside a stack take the fast path', () => {
  assert.equal(fastPathCandidate(item()), true);
  for (const overrides of [
    { mode: 'conflict' },
    { head: 'sync/main-into-develop', base: 'develop' },
    { recover_rebase_pause: true },
    { head_sha: 'not-a-sha' },
    { relationships: { parents: [12], children: [], targetRoot: false } },
    { relationships: { parents: [], children: [13], targetRoot: true } },
    { relationships: { parents: [], children: [], targetRoot: false, targetMissing: true } },
    { relationships: undefined },
  ]) {
    assert.equal(fastPathCandidate(item(overrides)), false, JSON.stringify(overrides));
  }
});

test('the live PR must still match the snapshot and carry no pause label', () => {
  assert.equal(stillOwned(livePr(), item(), repository), true);
  for (const mutate of [
    (pr) => (pr.state = 'closed'),
    (pr) => (pr.number = 1),
    (pr) => (pr.head.sha = 'c'.repeat(40)),
    (pr) => (pr.head.ref = 'other'),
    (pr) => (pr.base.ref = 'develop'),
    (pr) => (pr.head.repo.full_name = 'fork/repo'),
    ...['ai-merge-paused', 'no-ai-merge', 'ai-rebase-in-progress', 'ai-rebase-paused'].map(
      (name) => (pr) => (pr.labels = [{ name }]),
    ),
  ]) {
    const pr = livePr();
    mutate(pr);
    assert.equal(stillOwned(pr, item(), repository), false);
  }
});

test('an accepted update leaves the resolver queue and pins the exact head', async () => {
  const conflict = item({ number: 7, mode: 'conflict' });
  const { calls, request } = fakeApi([
    { status: 200, body: livePr() },
    { status: 202, body: { message: 'Updating pull request branch.' } },
  ]);
  const { remaining, updated } = await updateOutdatedBranches([item(), conflict], { repository, request });
  assert.deepEqual(updated, [1576]);
  assert.deepEqual(remaining, [{ ...conflict, queue_total: 1 }]);
  assert.deepEqual(calls, [
    { method: 'GET', path: 'repos/owner/repo/pulls/1576', body: undefined },
    { method: 'PUT', path: 'repos/owner/repo/pulls/1576/update-branch', body: { expected_head_sha: headSha } },
  ]);
});

test('refusals, moved heads and network errors stay with the normal resolver', async () => {
  for (const responses of [
    [{ status: 200, body: livePr() }, { status: 422, body: { message: 'expected head sha didn’t match current head ref' } }],
    [{ status: 200, body: livePr({ labels: [{ name: 'no-ai-merge' }] }) }],
    [{ status: 404, body: null }],
    [new Error('socket hang up')],
    [{ status: 200, body: livePr() }, new Error('timeout')],
  ]) {
    const { request } = fakeApi(responses);
    const { remaining, updated } = await updateOutdatedBranches([item()], { repository, request });
    assert.deepEqual(updated, []);
    assert.deepEqual(remaining, [item({ queue_total: 1 })]);
  }
});

test('a rate-limit refusal stops further fast-path calls in this scan', async () => {
  const second = item({ number: 1577, head: 'other', head_sha: 'd'.repeat(40) });
  const { calls, request } = fakeApi([{ status: 403, body: { message: 'API rate limit exceeded' } }]);
  const { remaining } = await updateOutdatedBranches([item(), second], { repository, request });
  assert.equal(calls.length, 1);
  assert.deepEqual(remaining.map(({ number }) => number), [1576, 1577]);
});

test('the CLI calls the GitHub API with the staged token and prints only what remains', async () => {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET') {
        res.end(JSON.stringify(livePr()));
      } else {
        res.statusCode = 202;
        res.end(JSON.stringify({ message: 'Updating pull request branch.' }));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const dir = mkdtempSync(join(tmpdir(), 'lopu-update-outdated-'));
    const tokenFile = join(dir, 'pat');
    writeFileSync(tokenFile, 'test-token\n');
    const summary = join(dir, 'summary.md');
    const script = fileURLToPath(new URL('./lopu-update-outdated.mjs', import.meta.url));
    const conflict = item({ number: 7, mode: 'conflict' });
    const child = spawn(process.execPath, [script, tokenFile], {
      env: {
        ...process.env,
        GITHUB_REPOSITORY: repository,
        GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
        GITHUB_STEP_SUMMARY: summary,
      },
    });
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stdin.end(JSON.stringify([item(), conflict]));
    const code = await new Promise((resolve) => child.on('close', resolve));
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(stdout), [{ ...conflict, queue_total: 1 }]);
    assert.deepEqual(
      seen.map(({ method, url, auth }) => [method, url, auth]),
      [
        ['GET', '/repos/owner/repo/pulls/1576', 'Bearer test-token'],
        ['PUT', '/repos/owner/repo/pulls/1576/update-branch', 'Bearer test-token'],
      ],
    );
    assert.deepEqual(JSON.parse(seen[1].body), { expected_head_sha: headSha });
    assert.equal(existsSync(tokenFile), false);
    assert.match(readFileSync(summary, 'utf8'), /- #1576/);
  } finally {
    server.close();
  }
});

test('without a token the CLI passes the list through unchanged and deletes the token file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lopu-update-outdated-'));
  const tokenFile = join(dir, 'pat');
  writeFileSync(tokenFile, '');
  const script = fileURLToPath(new URL('./lopu-update-outdated.mjs', import.meta.url));
  const input = JSON.stringify([item()]);
  const output = execFileSync(process.execPath, [script, tokenFile], {
    input,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_REPOSITORY: repository },
  });
  assert.equal(output, input);
  assert.equal(existsSync(tokenFile), false);
});
