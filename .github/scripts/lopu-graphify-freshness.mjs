#!/usr/bin/env node
// Lopu keeps the Graphify snapshot of every PR that is about to land current.
//
// Thingtime keys each tracked Graphify snapshot by the PR head's source tree
// (scripts/graphify-cas.mjs). A branch that changes source without refreshing
// graphify-out leaves the graph stale, and nothing rebuilt it unless the
// conflict resolver happened to merge the base in (PR #1588, 2026-12-03: its
// branch was never behind, so main's tree had no snapshot after the merge).
//
// This file is metadata-only: it lists PRs, reads and writes the
// "Lopu Graphify" commit status, and checks a derived commit's file list. It
// never checks out or executes a PR head. The refresh itself runs in a job
// without push credentials; publication re-verifies the result.

import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CONTEXT = 'Lopu Graphify';
// Branch-write pauses honored by every Lopu lane that pushes to a PR head.
export const PAUSE_LABELS = ['ai-merge-paused', 'no-ai-merge', 'ai-rebase-in-progress', 'ai-rebase-paused'];
const PROTECTED_HEADS = new Set(['main', 'develop', 'github-actions', 'all']);
// The controller branch carries no product tree or graphify-out.
const SKIPPED_BASES = new Set(['github-actions']);
// A sweep refreshes a bounded batch per run, most recently updated first; the
// next run continues. This is a processing batch, not a cap on PRs covered.
export const SWEEP_BATCH = 6;
const SHA = /^[0-9a-f]{40}$/u;

export function eligiblePr(pr, repository) {
  return pr?.state === 'open'
    && pr.head?.repo?.full_name === repository
    && pr.base?.repo?.full_name === repository
    && typeof pr.head.ref === 'string' && !PROTECTED_HEADS.has(pr.head.ref)
    && typeof pr.base.ref === 'string' && !SKIPPED_BASES.has(pr.base.ref)
    && SHA.test(pr.head.sha ?? '')
    && Array.isArray(pr.labels)
    && !pr.labels.some(({ name }) => PAUSE_LABELS.includes(name));
}

// A refresh replaces the tracked snapshot, and so does the next merge to the
// base. On a PR that is not landing, that is a rename/rename conflict after
// every merge. So only a PR with auto-merge on is refreshed, or one asked for by number.
export const landing = (pr) => pr?.auto_merge != null;

// GitHub lists a commit's statuses newest first.
export function latestState(statuses, context = CONTEXT) {
  const latest = (statuses ?? []).find((status) => status?.context === context);
  return latest?.state ?? null;
}

// success: verified current or refreshed. error: this exact head could not be
// refreshed; retrying the same bytes would only fail again, so the next push
// gets a fresh attempt. pending/none: (still) to do.
export const settled = (state) => state === 'success' || state === 'error';

export function chooseTargets(prs, statesBySha, { repository, headBranch = '', prNumber = '', batch = SWEEP_BATCH } = {}) {
  const wanted = String(prNumber || '').trim();
  const candidates = prs
    .filter((pr) => eligiblePr(pr, repository))
    .filter((pr) => (wanted ? String(pr.number) === wanted : landing(pr) && (!headBranch || pr.head.ref === headBranch)))
    .filter((pr) => !settled(statesBySha.get(pr.head.sha) ?? null))
    .sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')) || b.number - a.number);
  // Two PRs from one head branch share one refresh.
  const seen = new Set();
  const unique = candidates.filter((pr) => !seen.has(pr.head.ref) && seen.add(pr.head.ref));
  const limited = wanted || headBranch ? unique : unique.slice(0, batch);
  return limited.map((pr) => ({ number: pr.number, head_ref: pr.head.ref, head_sha: pr.head.sha, base_ref: pr.base.ref }));
}

// A derived commit may only add, change or delete Graphify's own output.
export function derivedPathsAllowed(paths) {
  return paths.length > 0 && paths.every((path) => typeof path === 'string' && path.startsWith('graphify-out/') && !path.includes('\0'));
}

export class BudgetExhausted extends Error {}

export function github({ token, repository, fetcher = fetch }) {
  if (!token) throw new Error('GH_TOKEN is required');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository ?? '')) throw new Error('GITHUB_REPOSITORY is invalid');
  return async (path, init = {}) => {
    const response = await fetcher(`https://api.github.com/repos/${repository}${path}`, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' }
    });
    if ((response.status === 403 || response.status === 429) && response.headers.get('x-ratelimit-remaining') === '0') throw new BudgetExhausted('GitHub API budget exhausted');
    // Provider failures name only the status, never a response body.
    if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`);
    return response.status === 204 ? null : response.json();
  };
}

export async function listOpenPrs(api, { headBranch = '', owner = '' } = {}) {
  const prs = [];
  const filter = headBranch && owner ? `&head=${encodeURIComponent(`${owner}:${headBranch}`)}` : '';
  for (let page = 1; ; page++) {
    const batch = await api(`/pulls?state=open&per_page=100&page=${page}${filter}`);
    if (!Array.isArray(batch)) throw new Error('Unexpected pull request listing');
    prs.push(...batch);
    if (batch.length < 100) return prs;
  }
}

export async function setStatus(api, sha, state, description, targetUrl) {
  if (!SHA.test(sha ?? '')) throw new Error('Invalid status SHA');
  if (!['pending', 'success', 'error', 'failure'].includes(state)) throw new Error('Invalid status state');
  await api(`/statuses/${sha}`, { method: 'POST', body: JSON.stringify({ state, context: CONTEXT, description: String(description).slice(0, 140), target_url: targetUrl }) });
}

export async function select({ api, repository, eventName, headBranch, headSha, prNumber, runUrl }) {
  const owner = repository.split('/')[0];
  // A workflow_run names the pushed branch; schedule and dispatch sweep.
  const branch = eventName === 'workflow_run' ? String(headBranch || '') : '';
  if (eventName === 'workflow_run' && !branch) return [];
  const prs = await listOpenPrs(api, { headBranch: branch, owner });
  const eligible = prs.filter((pr) => eligiblePr(pr, repository) && (String(prNumber || '').trim() || landing(pr)));
  const states = new Map();
  for (const pr of eligible) {
    if (branch && headSha && pr.head.sha !== headSha) continue; // a newer push owns the next event
    states.set(pr.head.sha, latestState(await api(`/commits/${pr.head.sha}/statuses?per_page=100`)));
  }
  const targets = chooseTargets(eligible.filter((pr) => states.has(pr.head.sha)), states, { repository, headBranch: branch, prNumber });
  for (const target of targets) await setStatus(api, target.head_sha, 'pending', 'Lopu is checking this head’s Graphify snapshot', runUrl);
  return targets;
}

async function main(argv = process.argv.slice(2), environment = process.env) {
  const command = argv[0];
  if (command === 'check-paths') {
    const paths = readFileSync(argv[1], 'utf8').split('\0').filter(Boolean);
    if (!derivedPathsAllowed(paths)) {
      console.error('::error::The derived Graphify commit changes a path outside graphify-out/.');
      process.exitCode = 1;
    }
    return;
  }
  const repository = environment.GITHUB_REPOSITORY;
  const api = github({ token: environment.GH_TOKEN, repository });
  const runUrl = `${environment.GITHUB_SERVER_URL || 'https://github.com'}/${repository}/actions/runs/${environment.GITHUB_RUN_ID}`;
  if (command === 'select') {
    let targets = [];
    try {
      targets = await select({ api, repository, eventName: environment.EVENT_NAME, headBranch: environment.EVENT_HEAD_BRANCH, headSha: environment.EVENT_HEAD_SHA, prNumber: environment.PR_NUMBER, runUrl });
    } catch (error) {
      if (!(error instanceof BudgetExhausted)) throw error;
      console.log('::notice::GitHub API budget exhausted; the next Lopu Graphify sweep continues.');
    }
    appendFileSync(environment.GITHUB_OUTPUT, `targets=${JSON.stringify(targets)}\nany=${targets.length > 0}\n`);
    console.log(`Lopu Graphify targets: ${targets.map((target) => `#${target.number}`).join(', ') || 'none'}`);
    return;
  }
  if (command === 'status') {
    const [, sha, state, ...description] = argv;
    await setStatus(api, sha, state, description.join(' '), runUrl);
    return;
  }
  throw new Error('usage: lopu-graphify-freshness.mjs select | status <sha> <state> <description> | check-paths <nul-separated-file>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  });
}
