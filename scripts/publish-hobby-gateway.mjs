import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const repo = 'lopugit/thingtime';
const alias = 'thingtime-three.vercel.app';
const origin = 'https://' + alias;
const productionOrigin = 'https://thingtime.com';
const teamId = 'team_CpuHPJ3SLDz0QY567ba0eYMy';
const projectId = 'prj_fOKSXDdc1jeLAcwIc2i4k59C0QUt';
const idPattern = /^dpl_[A-Za-z0-9]+$/;

export function assertHobbyProject(project, domains) {
  if (project?.id !== projectId || project.accountId !== teamId || project.link ||
      !Array.isArray(domains?.domains) || domains.pagination?.next ||
      domains.domains.length !== 1 || domains.domains[0].name !== alias ||
      domains.domains[0].redirect || domains.domains[0].customEnvironmentId) {
    throw new Error('Expected the isolated Hobby project with exactly its own test domain');
  }
}

export function assertHobbyDeployment(deployment, sha) {
  if (!idPattern.test(deployment?.id || '') || deployment.projectId !== projectId ||
      deployment.readyState !== 'READY' || deployment.target !== 'production' ||
      deployment.meta?.thingtimeHobbyGateway !== '1' || deployment.meta?.githubCommitSha !== sha ||
      deployment.crons?.length) throw new Error('Hobby candidate deployment did not verify');
}

export function assertHobbyGateway(manifest, deploymentId, hobby, production) {
  if (manifest?.origin !== origin || manifest.schemaVersion !== 1 ||
      manifest.gateway?.environment !== 'production' || manifest.gateway.origin !== origin ||
      manifest.gateway.deploymentId !== deploymentId ||
      !/^1\.(?:[4-9]|[1-9]\d+)\.\d+$/.test(manifest.features?.['api.environment-gateway']?.version || '') ||
      ![hobby, production].every(value => value?.connected === true && value.custom === false) ||
      !['host', 'dbName', 'replicaSet'].every(key => typeof production[key] === 'string' && production[key] &&
        hobby[key] === production[key])) throw new Error('Hobby gateway ownership or production database identity did not verify');
}

export async function publishHobbyGateway(env = process.env, fetcher = fetch) {
  const sha = env.GITHUB_SHA;
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || !/^[a-f0-9]{40}$/.test(sha || '') ||
      !env.VERCEL_DEPLOY_TOKEN || !env.GH_TOKEN || !env.RUNNER_TEMP || !env.CONTROLLER_DIR || !env.VERCEL_CLI_PATH) {
    throw new Error('Hobby gateway publishing requires a protected main dispatch');
  }
  const { applyOutputPolicy, verifyAlias } = await import(pathToFileURL(join(env.CONTROLLER_DIR, 'deploy-vercel-prebuilt.mjs')));
  const { promotePreviewAlias } = await import(pathToFileURL(join(env.CONTROLLER_DIR, 'preview-alias-promotion.mjs')));
  const api = async (path, init = {}) => {
    const url = new URL(path, 'https://api.vercel.com');
    url.searchParams.set('teamId', teamId);
    const response = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { authorization: 'Bearer ' + env.VERCEL_DEPLOY_TOKEN, 'content-type': 'application/json' } });
    if (!response.ok) throw Object.assign(new Error('Hobby Vercel API HTTP ' + response.status), { status: response.status });
    return response.status === 204 ? null : response.json();
  };
  const assertCurrent = async () => {
    const [project, domains, head] = await Promise.all([
      api('/v9/projects/' + projectId), api('/v9/projects/' + projectId + '/domains'),
      fetcher('https://api.github.com/repos/' + repo + '/git/ref/heads/main', { redirect: 'error',
        signal: AbortSignal.timeout(20_000), headers: { authorization: 'Bearer ' + env.GH_TOKEN } })
    ]);
    assertHobbyProject(project, domains);
    if (!head.ok || (await head.json()).object?.sha !== sha) throw new Error('Hobby source is no longer main');
  };
  const read = async () => {
    let assignment;
    try { assignment = await api('/v4/aliases/' + alias); }
    catch (error) { if (error.status === 404) return null; throw error; }
    if (!idPattern.test(assignment.deploymentId || '')) throw new Error('Invalid Hobby alias deployment identity');
    const deployment = await api('/v13/deployments/' + assignment.deploymentId);
    if (deployment.projectId !== projectId) throw new Error('Hobby alias belongs to a different project');
    return assignment;
  };
  await assertCurrent();
  // Require a known pilot incumbent so a failed first gateway rollout can restore it.
  if (!await read()) throw new Error('Hobby alias has no verified incumbent for rollback');
  const directory = join(env.RUNNER_TEMP, 'prebuilt');
  await applyOutputPolicy(directory, { regions: ['syd1'] }, { kind: 'preview' });
  await mkdir(join(directory, '.vercel'), { recursive: true });
  await writeFile(join(directory, '.vercel/project.json'), JSON.stringify({ orgId: teamId, projectId }), { mode: 0o600 });
  let stdout;
  try {
    ({ stdout } = await promisify(execFile)(env.VERCEL_CLI_PATH, ['deploy', '--prebuilt', '--prod', '--skip-domain',
      '--archive=tgz', '--yes', '--cwd', directory, '--meta', 'thingtimeHobbyGateway=1', '--meta', 'githubCommitSha=' + sha],
    { timeout: 900_000, env: { PATH: env.PATH, HOME: env.HOME, VERCEL_PROJECT_ID: projectId,
      VERCEL_ORG_ID: teamId, VERCEL_TOKEN: env.VERCEL_DEPLOY_TOKEN } }));
  } catch { throw new Error('Hobby upload failed. Inspect the Hobby project deployment in Vercel.'); }
  const uploaded = new URL(stdout.trim());
  if (!/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(uploaded.origin) || uploaded.href !== uploaded.origin + '/') throw new Error('Invalid Hobby upload URL');
  const candidate = await api('/v13/deployments/' + uploaded.hostname);
  assertHobbyDeployment(candidate, sha);
  const publicJson = async (url, signal) => {
    const response = await fetcher(url, { redirect: 'error', signal, cache: 'no-store' });
    if (!response.ok) throw new Error('Hobby or Pro health endpoint failed, HTTP ' + response.status);
    return response.json();
  };
  await promotePreviewAlias({
    alias, deploymentId: candidate.id, read, assertCurrent,
    assign: (_name, id) => api('/v2/deployments/' + id + '/aliases', { method: 'POST', body: JSON.stringify({ alias }) }),
    remove: async () => { throw new Error('Preserve the Hobby alias for operator recovery'); },
    verifyCandidate: async () => assertHobbyDeployment(await api('/v13/deployments/' + candidate.id), sha),
    verifyAlias: () => verifyAlias(async ({ signal }) => {
      const [manifest, hobby, production, health] = await Promise.all([
        publicJson(origin + '/.well-known/thingtime-capabilities.json', signal),
        publicJson(origin + '/api/v1/health/mongodb', signal),
        publicJson(productionOrigin + '/api/v1/health/mongodb', signal),
        publicJson(origin + '/api/v1/health/nitro', signal)
      ]);
      assertHobbyGateway(manifest, candidate.id, hobby, production);
      if (!health.ok || health.storageAccounting?.state !== 'ready') throw new Error('Hobby storage is not ready');
    }, undefined, { onFailure: () => {} })
  });
  console.log('Verified independent production gateway at ' + origin);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await publishHobbyGateway();
