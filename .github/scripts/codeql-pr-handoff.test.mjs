import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const workflow = readFileSync(new URL('../workflows/codeql-pr-handoff.yml', import.meta.url), 'utf8');
const script = workflow.split('        run: |\n')[1].split('\n').map(line => line.replace(/^ {10}/u, '')).join('\n');
const sha = 'a'.repeat(40);
const analyzer = 'lopugit/thingtime/.github/workflows/codeql-analysis.yml@github-actions';
const run = (overrides = {}) => ({
  id: 7, event: 'pull_request', head_sha: sha, status: 'queued',
  pull_requests: [{ number: 12 }], referenced_workflows: [{ path: analyzer }], ...overrides
});

function handoff(runs, { lookupExit = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-pr-handoff-'));
  try {
    const dispatches = join(dir, 'dispatches');
    const gh = join(dir, 'gh');
    writeFileSync(gh, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === 'api') {
  if (!args[1].includes('/codeql-analysis.yml/runs?event=pull_request&head_sha=${sha}&')) process.exit(99);
  process.stdout.write(process.env.RUNS);
  process.exit(${lookupExit});
}
require('node:fs').appendFileSync(${JSON.stringify(dispatches)}, args.join(' ') + '\\n');
`);
    chmodSync(gh, 0o755);
    const result = spawnSync('bash', ['-c', script], {
      encoding: 'utf8', timeout: 10000,
      env: {
        ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: 'synthetic', REPO: 'lopugit/thingtime',
        DEFAULT_BRANCH: 'main', PR_NUMBER: '12', EXPECTED_HEAD_SHA: sha,
        RUNS: typeof runs === 'string' ? runs : JSON.stringify({ workflow_runs: runs })
      }
    });
    assert.equal(result.status, 0, result.stderr);
    return existsSync(dispatches) ? readFileSync(dispatches, 'utf8').trim().split('\n') : [];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('an active pull_request run for this PR and head is the only scan owner', () => {
  for (const status of ['queued', 'in_progress']) assert.deepEqual(handoff([run({ status })]), []);
});

test('every head without a proven active owner is still dispatched', () => {
  const uncovered = {
    'no run (conflicted PR or no listener)': [],
    'another PR on the same head': [run({ pull_requests: [{ number: 13 }] })],
    'fork run without PR metadata': [run({ pull_requests: [] })],
    'finished run': [run({ status: 'completed', conclusion: 'success' })],
    'other head': [run({ head_sha: 'b'.repeat(40) })],
    'other event': [run({ event: 'push' })],
    'run that does not call the protected analyzer': [run({ referenced_workflows: [] })],
    'malformed response': '<html>'
  };
  const expected = [`workflow run codeql-analysis.yml --repo lopugit/thingtime --ref main -f pr_number=12 -f expected_head_sha=${sha}`];
  for (const [name, runs] of Object.entries(uncovered)) assert.deepEqual(handoff(runs), expected, name);
  assert.deepEqual(handoff([run()], { lookupExit: 1 }), expected, 'failed lookup');
});

test('only edits that keep the base skip the handoff', () => {
  assert.match(workflow, /&& \(github\.event\.action != 'edited' \|\| github\.event\.changes\.base\.ref\.from != ''\)/u);
});
