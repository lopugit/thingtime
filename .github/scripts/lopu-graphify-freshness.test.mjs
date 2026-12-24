import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BudgetExhausted, CONTEXT, chooseTargets, derivedPathsAllowed, eligiblePr, github, landing, latestState, select, settled } from './lopu-graphify-freshness.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const repository = 'owner/repo';
const sha = (char) => char.repeat(40);
const pr = (overrides = {}) => ({
  number: 7,
  state: 'open',
  updated_at: '2026-12-04T00:00:00Z',
  labels: [],
  auto_merge: { merge_method: 'merge' },
  head: { repo: { full_name: repository }, ref: 'claude/feature', sha: sha('a') },
  base: { repo: { full_name: repository }, ref: 'main' },
  ...overrides
});

test('only open same-repository PR heads Lopu may write are eligible', () => {
  assert.equal(eligiblePr(pr(), repository), true);
  assert.equal(eligiblePr(pr({ base: { repo: { full_name: repository }, ref: 'develop' } }), repository), true);
  for (const patch of [
    { state: 'closed' },
    { head: { repo: { full_name: 'fork/repo' }, ref: 'x', sha: sha('a') } },
    { head: { repo: { full_name: repository }, ref: 'main', sha: sha('a') } },
    { head: { repo: { full_name: repository }, ref: 'develop', sha: sha('a') } },
    { head: { repo: { full_name: repository }, ref: 'all', sha: sha('a') } },
    { head: { repo: { full_name: repository }, ref: 'x', sha: 'not-a-sha' } },
    { base: { repo: { full_name: repository }, ref: 'github-actions' } },
    { labels: [{ name: 'no-ai-merge' }] },
    { labels: [{ name: 'ai-rebase-in-progress' }] },
    { labels: null }
  ]) assert.equal(eligiblePr(pr(patch), repository), false, JSON.stringify(patch));
});

test('a head is settled by success or error, never by pending or absence', () => {
  assert.equal(latestState([{ context: 'other', state: 'success' }, { context: CONTEXT, state: 'pending' }, { context: CONTEXT, state: 'success' }]), 'pending');
  assert.equal(latestState([]), null);
  assert.deepEqual([null, 'pending', 'failure', 'success', 'error'].map(settled), [false, false, false, true, true]);
});

test('targets: unsettled heads, newest first, one per head branch, bounded per sweep only', () => {
  const prs = Array.from({ length: 9 }, (_, index) => pr({ number: index + 1, updated_at: `2026-12-0${index + 1}T00:00:00Z`, head: { repo: { full_name: repository }, ref: `b${index + 1}`, sha: sha(String(index + 1)) } }));
  prs.push(pr({ number: 20, head: { repo: { full_name: repository }, ref: 'b9', sha: sha('9') }, base: { repo: { full_name: repository }, ref: 'develop' } }));
  const states = new Map([[sha('9'), 'success'], [sha('8'), 'error'], [sha('7'), 'pending']]);
  const sweep = chooseTargets(prs, states, { repository });
  assert.deepEqual(sweep.map((target) => target.number), [7, 6, 5, 4, 3, 2]);
  assert.deepEqual(Object.keys(sweep[0]), ['number', 'head_ref', 'head_sha', 'base_ref']);
  assert.deepEqual(chooseTargets(prs, states, { repository, headBranch: 'b1' }).map((target) => target.number), [1]);
  assert.deepEqual(chooseTargets(prs, states, { repository, prNumber: '3' }).map((target) => target.number), [3]);
  assert.deepEqual(chooseTargets(prs, new Map(), { repository, batch: 50 }).map((target) => target.head_ref).filter((ref) => ref === 'b9').length, 1, 'two PRs from one branch share a refresh');
});

test('only a PR that is about to land is refreshed, or one asked for by number', async () => {
  assert.deepEqual([pr(), pr({ auto_merge: null }), pr({ auto_merge: undefined })].map(landing), [true, false, false]);
  const waiting = pr({ auto_merge: null });
  for (const options of [{}, { headBranch: 'claude/feature' }]) assert.deepEqual(chooseTargets([waiting], new Map(), { repository, ...options }), []);
  assert.deepEqual(chooseTargets([waiting], new Map(), { repository, prNumber: '7' }).map((target) => target.number), [7]);
  const routes = [[/^GET .*\/pulls\?state=open/, [waiting]], [/^GET .*\/statuses/, []], [/^POST .*\/statuses\//, {}]];
  const quiet = fakeApi(routes);
  assert.deepEqual(await select({ api: quiet.api, repository, eventName: 'workflow_run', headBranch: 'claude/feature', headSha: sha('a'), runUrl: 'u' }), []);
  assert.deepEqual(quiet.calls.map((call) => call.method), ['GET'], 'no status is read or written for a PR that is not landing');
  assert.deepEqual((await select({ api: fakeApi(routes).api, repository, eventName: 'workflow_dispatch', prNumber: '7', runUrl: 'u' })).map((target) => target.number), [7]);
});

test('a derived commit may only touch graphify-out/', () => {
  assert.equal(derivedPathsAllowed(['graphify-out/snapshots/v1/a/b/graph.json.gz', 'graphify-out/snapshots/v1/a/b/snapshot.json']), true);
  for (const paths of [[], ['graphify-out/x', 'remix/app/x.ts'], ['graphify-outside/x'], ['.github/workflows/x.yml']]) assert.equal(derivedPathsAllowed(paths), false, JSON.stringify(paths));
});

const fakeApi = (routes) => {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ method: init.method ?? 'GET', path: `${url.pathname}${url.search}`, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers?.Authorization });
    for (const [pattern, reply] of routes) if (pattern.test(`${init.method ?? 'GET'} ${url.pathname}${url.search}`)) return typeof reply === 'function' ? reply(url, init) : Response.json(reply);
    throw new Error(`unexpected ${url.pathname}`);
  };
  return { calls, api: github({ token: 'synthetic', repository, fetcher }) };
};

test('select marks chosen heads pending and skips stale workflow_run heads', async () => {
  const listing = [pr(), pr({ number: 8, head: { repo: { full_name: repository }, ref: 'claude/done', sha: sha('b') } })];
  const { calls, api } = fakeApi([
    [/^GET \/repos\/owner\/repo\/pulls\?state=open/, listing],
    [/^GET \/repos\/owner\/repo\/commits\/a{40}\/statuses/, []],
    [/^GET \/repos\/owner\/repo\/commits\/b{40}\/statuses/, [{ context: CONTEXT, state: 'success' }]],
    [/^POST \/repos\/owner\/repo\/statuses\//, {}]
  ]);
  const targets = await select({ api, repository, eventName: 'schedule', runUrl: 'https://github.com/owner/repo/actions/runs/1' });
  assert.deepEqual(targets.map((target) => target.number), [7]);
  const posts = calls.filter((call) => call.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, `/repos/owner/repo/statuses/${sha('a')}`);
  assert.equal(posts[0].body.context, CONTEXT);
  assert.equal(posts[0].body.state, 'pending');
  assert.equal(calls[0].auth, 'Bearer synthetic');

  const branchApi = fakeApi([[/^GET \/repos\/owner\/repo\/pulls\?state=open.*head=owner%3Aclaude%2Ffeature/, [pr()]], [/statuses/, []]]);
  assert.deepEqual(await select({ api: branchApi.api, repository, eventName: 'workflow_run', headBranch: 'claude/feature', headSha: sha('f'), runUrl: 'u' }), [], 'a newer push owns its own event');
  assert.deepEqual(await select({ api: branchApi.api, repository, eventName: 'workflow_run', headBranch: '', runUrl: 'u' }), [], 'a fork or unnamed run selects nothing');
});

test('an exhausted API budget is recognized; other provider failures name only the status', async () => {
  const { api } = fakeApi([[/pulls/, () => new Response('private body', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })]]);
  await assert.rejects(select({ api, repository, eventName: 'schedule', runUrl: 'u' }), BudgetExhausted);
  const failing = fakeApi([[/pulls/, () => new Response('private body', { status: 500 })]]);
  await assert.rejects(select({ api: failing.api, repository, eventName: 'schedule', runUrl: 'u' }), { message: 'GitHub API HTTP 500' });
});

// ——— the refresh and publish helpers against real Git repositories ———————————

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim();

// A stand-in for scripts/graphify-cas.mjs: `snapshot` succeeds once
// graphify-out/snapshots/v1/fresh exists; `update` builds it (or fails, or
// sneaks a source edit in, on request).
const fakeRouter = `
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(process.argv.indexOf('--') + 1);
const mode = process.env.FAKE_ROUTER_MODE || 'ok';
if (args[0] === 'snapshot') process.exit(existsSync('graphify-out/snapshots/v1/fresh/snapshot.json') ? 0 : 1);
if (args[0] === 'update') {
  if (mode === 'fail') { console.error('extraction exploded'); process.exit(1); }
  rmSync('graphify-out/snapshots/v1/old', { recursive: true, force: true });
  mkdirSync('graphify-out/snapshots/v1/fresh', { recursive: true });
  writeFileSync('graphify-out/snapshots/v1/fresh/snapshot.json', '{"fresh":true}\\n');
  process.exit(0);
}
process.exit(2);
`;

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'lopu-graphify-'));
  const bare = join(root, 'remote.git');
  const seed = join(root, 'seed');
  execFileSync('git', ['init', '-q', '--bare', bare]);
  git(bare, 'config', 'uploadpack.allowFilter', 'true');
  git(bare, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  execFileSync('git', ['init', '-q', '-b', 'claude/feature', seed]);
  git(seed, 'config', 'user.name', 'fixture');
  git(seed, 'config', 'user.email', 'fixture@example.invalid');
  mkdirSync(join(seed, 'src'));
  mkdirSync(join(seed, 'graphify-out/snapshots/v1/old'), { recursive: true });
  writeFileSync(join(seed, 'src/a.js'), 'export const a = 1;\n');
  writeFileSync(join(seed, 'graphify-out/snapshots/v1/old/snapshot.json'), '{"old":true}\n');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'source change without a snapshot');
  git(seed, 'push', '-q', bare, 'claude/feature');
  const head = git(seed, 'rev-parse', 'HEAD');
  const router = join(root, 'router.mjs');
  writeFileSync(router, fakeRouter);
  const statusLog = join(root, 'statuses.log');
  const statusCmd = join(root, 'status.sh');
  writeFileSync(statusCmd, `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >>${JSON.stringify(statusLog)}\n`, { mode: 0o755 });
  return { root, bare, seed, head, router, statusLog, statusCmd };
}

function refresh(f, { number = 7, mode = 'ok', sourceDir } = {}) {
  const source = sourceDir ?? join(f.root, `source-${number}`);
  if (!existsSync(source)) execFileSync('git', ['clone', '-q', '--branch', 'claude/feature', f.bare, source]);
  const out = join(f.root, 'results', `lopu-graphify-${number}`);
  const run = spawnSync('bash', [join(here, 'lopu-graphify-refresh.sh'), f.router, source, out], {
    encoding: 'utf8',
    env: { ...process.env, NUMBER: String(number), HEAD_SHA: git(source, 'rev-parse', 'HEAD'), GRAPHIFY_SOURCE: '', FAKE_ROUTER_MODE: mode }
  });
  assert.equal(run.status, 0, run.stderr);
  return { out, source, result: JSON.parse(readFileSync(join(out, 'result.json'), 'utf8')) };
}

function publish(f, targets, extraEnv = {}) {
  return spawnSync('bash', [join(here, 'lopu-graphify-publish.sh'), join(f.root, 'results')], {
    encoding: 'utf8',
    env: { ...process.env, TARGETS: JSON.stringify(targets), REPO: repository, GH_TOKEN: 'read', PUSH_TOKEN: 'push', LOPU_GRAPHIFY_REMOTE: f.bare, LOPU_GRAPHIFY_STATUS: f.statusCmd, GIT_CONFIG_GLOBAL: '/dev/null', ...extraEnv }
  });
}

const statuses = (f) => (existsSync(f.statusLog) ? readFileSync(f.statusLog, 'utf8').trim().split('\n') : []);
const target = (f, number = 7) => ({ number, head_ref: 'claude/feature', head_sha: f.head, base_ref: 'main' });

test('a stale head is rebuilt and pushed as one graphify-out-only child with a lease', () => {
  const f = fixture();
  try {
    const { result } = refresh(f);
    assert.equal(result.result, 'refreshed');
    assert.match(result.detail, /^[0-9a-f]{40}$/);
    const run = publish(f, [target(f)]);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(git(f.bare, 'rev-parse', 'refs/heads/claude/feature'), result.detail, `${run.stdout}\n${run.stderr}\n${statuses(f).join('\n')}`);
    assert.equal(git(f.bare, 'rev-parse', `${result.detail}^`), f.head);
    assert.deepEqual(git(f.bare, 'diff', '--name-only', f.head, result.detail).split('\n').sort(), ['graphify-out/snapshots/v1/fresh/snapshot.json', 'graphify-out/snapshots/v1/old/snapshot.json']);
    assert.match(git(f.bare, 'log', '-1', '--format=%B', result.detail), /Lopu-Graphify-Refresh: run=\S+ pr=7 head=/);
    assert.deepEqual(statuses(f), [`${result.detail} success Lopu refreshed the Graphify snapshot for this head`, `${f.head} success Refreshed in ${result.detail.slice(0, 7)}`]);
    // the refreshed head is current: nothing more to push
    const again = refresh(f, { number: 8, sourceDir: join(f.root, 'source-again') });
    assert.equal(again.result.result, 'current');
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a moved branch, a missing credential and an out-of-scope commit are never pushed', () => {
  const f = fixture();
  try {
    const { result, source } = refresh(f);
    // the author pushed again while Lopu was rebuilding
    writeFileSync(join(f.seed, 'src/a.js'), 'export const a = 2;\n');
    git(f.seed, 'commit', '-qam', 'newer work');
    git(f.seed, 'push', '-q', f.bare, 'claude/feature');
    const newer = git(f.seed, 'rev-parse', 'HEAD');
    let run = publish(f, [target(f)]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /moved during the refresh/);
    assert.equal(git(f.bare, 'rev-parse', 'refs/heads/claude/feature'), newer);
    assert.deepEqual(statuses(f), []);

    git(f.seed, 'push', '-q', '--force', f.bare, `${f.head}:refs/heads/claude/feature`);
    run = publish(f, [target(f)], { PUSH_TOKEN: '' });
    assert.equal(git(f.bare, 'rev-parse', 'refs/heads/claude/feature'), f.head);
    assert.deepEqual(statuses(f), [`${f.head} error Lopu has no push credential for Graphify refreshes`]);

    // forge a refresh whose commit also edits source, with an honest path list
    rmSync(f.statusLog);
    writeFileSync(join(source, 'src/a.js'), 'export const a = "tampered";\n');
    git(source, '-c', 'user.name=x', '-c', 'user.email=x@example.invalid', 'commit', '-qam', 'tamper');
    const forged = git(source, 'rev-parse', 'HEAD');
    const dir = join(f.root, 'results', 'lopu-graphify-7');
    execFileSync('git', ['-C', source, 'bundle', 'create', join(dir, 'derived.bundle'), 'HEAD', `^${f.head}`], { stdio: 'ignore' });
    writeFileSync(join(dir, 'result.json'), JSON.stringify({ number: 7, head_sha: f.head, result: 'refreshed', detail: forged }));
    run = publish(f, [target(f)]);
    assert.equal(git(f.bare, 'rev-parse', 'refs/heads/claude/feature'), f.head);
    assert.deepEqual(statuses(f), [`${f.head} error Derived commit is not a single child of this head`]);

    // single child, but the path list lies: the publisher re-derives it
    rmSync(f.statusLog);
    git(source, 'reset', '-q', '--hard', result.detail);
    writeFileSync(join(source, 'src/a.js'), 'export const a = "tampered";\n');
    git(source, 'add', '-A');
    git(source, '-c', 'user.name=x', '-c', 'user.email=x@example.invalid', 'commit', '-q', '--amend', '--no-edit');
    const amended = git(source, 'rev-parse', 'HEAD');
    execFileSync('git', ['-C', source, 'bundle', 'create', join(dir, 'derived.bundle'), 'HEAD', `^${f.head}`], { stdio: 'ignore' });
    writeFileSync(join(dir, 'result.json'), JSON.stringify({ number: 7, head_sha: f.head, result: 'refreshed', detail: amended }));
    writeFileSync(join(dir, 'paths'), 'graphify-out/snapshots/v1/fresh/snapshot.json\0');
    run = publish(f, [target(f)]);
    assert.equal(git(f.bare, 'rev-parse', 'refs/heads/claude/feature'), f.head);
    assert.deepEqual(statuses(f), [`${f.head} error Derived commit touched a path outside graphify-out/`]);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('current, absent, failed and missing results each record one status and push nothing', () => {
  const f = fixture();
  try {
    const failed = refresh(f, { mode: 'fail' });
    assert.deepEqual([failed.result.result, failed.result.detail], ['error', 'graphify-update']);
    const run = publish(f, [target(f), { ...target(f, 9) }]);
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(statuses(f), [`${f.head} error Graphify refresh failed: graphify-update`, `${f.head} error Lopu could not finish the Graphify check for this head`]);
    assert.equal(git(f.bare, 'rev-parse', 'refs/heads/claude/feature'), f.head);

    // a branch without a snapshot store is left alone
    const plain = join(f.root, 'plain');
    execFileSync('git', ['clone', '-q', '--branch', 'claude/feature', f.bare, plain]);
    git(plain, 'rm', '-rq', 'graphify-out');
    git(plain, '-c', 'user.name=x', '-c', 'user.email=x@example.invalid', 'commit', '-qm', 'drop graph');
    const absent = refresh(f, { number: 10, sourceDir: plain });
    assert.equal(absent.result.result, 'absent');
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('the workflow keeps push credentials out of the job that reads the PR head', () => {
  const workflow = readFileSync(new URL('../workflows/lopu-graphify-freshness.yml', import.meta.url), 'utf8');
  const refreshJob = workflow.slice(workflow.indexOf('\n  refresh:'), workflow.indexOf('\n  publish:'));
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));
  assert.doesNotMatch(refreshJob, /secrets\.|PUSH_TOKEN|statuses: write|contents: write/);
  assert.match(refreshJob, /ref: \$\{\{ matrix\.pr\.head_sha \}\}/);
  assert.match(refreshJob, /persist-credentials: false[\s\S]*persist-credentials: false[\s\S]*persist-credentials: false/);
  assert.match(refreshJob, /e8eb76e797bed4f324bf0e1c262984a525aaab3e/, 'Graphify is pinned to the v0.9.89 commit');
  assert.doesNotMatch(publishJob, /matrix\.pr\.head_sha|path: source/, 'the publisher never checks out a PR head');
  assert.match(publishJob, /CONFLICT_RESOLVER_PAT/);
  assert.doesNotMatch(workflow, /--model\b|GRAPHIFY_(?:CLAUDE_CLI|OPENAI)_MODEL|backend/u, 'structural refresh only: no model spend');
  for (const uses of workflow.match(/^\s*(?:- )?uses: \S+/gm)) assert.match(uses, /@[0-9a-f]{40}$/, `${uses.trim()} is pinned`);
});
