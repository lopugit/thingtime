import { appendFileSync, readFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// A PR that is only behind its target (no conflict) needs no model, checkout
// or Graphify run: GitHub's update-branch merges the live target into the head
// in seconds. Sending it through the serialized resolver lane instead let a
// busy target move during the ~20-minute queue wait, so every queued snapshot
// was superseded ("base-moved") and the branch never updated (PR #1576,
// 2 December 2026). The push must come from CONFLICT_RESOLVER_PAT: a
// GITHUB_TOKEN push does not start the PR's required checks.
//
// Anything not proven safe here stays in the list for the normal resolver.

const PAUSE_LABELS = ['ai-merge-paused', 'no-ai-merge', 'ai-rebase-in-progress', 'ai-rebase-paused'];
// The main-to-develop synchronizer merges itself after its own worker updates it.
const PRIORITY_SYNC_HEAD = 'sync/main-into-develop';
const SHA = /^[0-9a-f]{40}$/;

// A behind-only PR on a root branch with no open stack around it.
export function fastPathCandidate(item) {
  const relationships = item?.relationships ?? {};
  return item?.mode === 'outdated'
    && item.head !== PRIORITY_SYNC_HEAD
    && item.recover_rebase_pause !== true
    && relationships.targetRoot === true
    && (relationships.parents ?? []).length === 0
    && (relationships.children ?? []).length === 0
    && SHA.test(item.head_sha ?? '');
}

// The same live checks the resolver's push step makes beside its write.
export function stillOwned(pr, item, repository) {
  return pr?.state === 'open'
    && pr.number === item.number
    && pr.head?.repo?.full_name === repository
    && pr.base?.repo?.full_name === repository
    && pr.head.ref === item.head
    && pr.base.ref === item.base
    && pr.head.sha === item.head_sha
    && !(pr.labels ?? []).some(({ name }) => PAUSE_LABELS.includes(name));
}

const rateLimited = (status) => status === 403 || status === 429;

export async function updateOutdatedBranches(items, { repository, request, log = () => {} }) {
  const remaining = [];
  const updated = [];
  let stopped = false;
  for (const item of items) {
    if (stopped || !fastPathCandidate(item)) {
      remaining.push(item);
      continue;
    }
    try {
      const pr = await request('GET', `repos/${repository}/pulls/${item.number}`);
      if (rateLimited(pr.status)) stopped = true;
      if (pr.status !== 200 || !stillOwned(pr.body, item, repository)) {
        log(`#${item.number}: live PR no longer matches the snapshot (HTTP ${pr.status}); left for the resolver.`);
        remaining.push(item);
        continue;
      }
      // expected_head_sha makes GitHub refuse if anyone pushed meanwhile; a
      // conflict or an already-current head is refused with 422 too.
      const result = await request('PUT', `repos/${repository}/pulls/${item.number}/update-branch`, {
        expected_head_sha: item.head_sha,
      });
      if (result.status === 202) {
        updated.push(item.number);
        log(`#${item.number}: GitHub is merging the live ${item.base} into ${item.head}.`);
        continue;
      }
      if (rateLimited(result.status)) stopped = true;
      log(`#${item.number}: update-branch refused (HTTP ${result.status}: ${String(result.body?.message ?? '').slice(0, 200)}); left for the resolver.`);
      remaining.push(item);
    } catch (error) {
      log(`#${item.number}: update-branch failed (${error?.name ?? 'Error'}); left for the resolver.`);
      remaining.push(item);
    }
  }
  return {
    remaining: remaining.map((item) => ('queue_total' in item ? { ...item, queue_total: remaining.length } : item)),
    updated,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tokenFile = process.argv[2] ?? '';
  let token = '';
  try {
    token = readFileSync(tokenFile, 'utf8').trim();
  } catch {}
  try {
    if (tokenFile) rmSync(tokenFile, { force: true });
  } catch {}
  const input = readFileSync(0, 'utf8');
  const items = JSON.parse(input || '[]');
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  if (!token || !repository || !Array.isArray(items) || items.length === 0) {
    process.stdout.write(JSON.stringify(items));
    process.exit(0);
  }
  const api = process.env.GITHUB_API_URL || 'https://api.github.com';
  const request = async (method, path, body) => {
    const response = await fetch(`${api}/${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    let json = null;
    try {
      json = await response.json();
    } catch {}
    return { status: response.status, body: json };
  };
  const { remaining, updated } = await updateOutdatedBranches(items, {
    repository,
    request,
    log: (line) => console.error(line),
  });
  if (updated.length && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Behind-only PRs updated through GitHub\n\n${updated.map((number) => `- #${number}`).join('\n')}\n\nNo resolver worker was queued for these; their required checks start on the new head.\n\n`,
    );
  }
  process.stdout.write(JSON.stringify(remaining));
}
