import assert from 'node:assert/strict';
import test from 'node:test';
import { assertHobbyProject, assertHobbyDeployment, assertHobbyGateway, publishHobbyGateway } from './publish-hobby-gateway.mjs';

const projectId = 'prj_fOKSXDdc1jeLAcwIc2i4k59C0QUt';
const project = { id: projectId, accountId: 'team_CpuHPJ3SLDz0QY567ba0eYMy' };
const alias = 'thingtime-three.vercel.app';
const origin = 'https://' + alias;
const domains = { domains: [{ name: alias }] };
const deployment = { id: 'dpl_HobbyFixture', projectId, target: 'production', readyState: 'READY',
  meta: { thingtimeHobbyGateway: '1', githubCommitSha: 'fixture' } };

test('only the isolated Hobby project and its sole alias are admitted', () => {
  assert.doesNotThrow(() => assertHobbyProject(project, domains));
  assert.throws(() => assertHobbyProject({ ...project, accountId: 'team_Pro' }, domains));
  assert.throws(() => assertHobbyProject({ ...project, link: {} }, domains));
  assert.throws(() => assertHobbyProject(project, { domains: [...domains.domains, { name: 'thingtime.com' }] }));
  assert.throws(() => assertHobbyProject(project, { domains: [{ name: alias, redirect: 'thingtime.com' }] }));
  assert.throws(() => assertHobbyProject(project, { ...domains, pagination: { next: 1 } }));
});

test('candidate must be ready, pinned to the source and free of cron jobs', () => {
  assert.doesNotThrow(() => assertHobbyDeployment(deployment, 'fixture'));
  assert.throws(() => assertHobbyDeployment(deployment, 'stale'));
  assert.throws(() => assertHobbyDeployment({ ...deployment, projectId: 'prj_Pro' }, 'fixture'));
  assert.throws(() => assertHobbyDeployment({ ...deployment, crons: [{}] }, 'fixture'));
});

test('verification requires a Hobby-owned gateway and the same production database', () => {
  const gateway = { origin, deploymentId: deployment.id, environment: 'production' };
  const manifest = { origin, gateway, schemaVersion: 1, features: { 'api.environment-gateway': { version: '1.4.0' } } };
  const db = { connected: true, custom: false, host: 'fixture.invalid', dbName: 'thingtime', replicaSet: 'fixture' };
  assert.doesNotThrow(() => assertHobbyGateway(manifest, deployment.id, db, db));
  assert.throws(() => assertHobbyGateway({ ...manifest, gateway: null }, deployment.id, db, db));
  assert.throws(() => assertHobbyGateway({ ...manifest, gateway: { ...gateway, origin: 'https://thingtime.com' } }, deployment.id, db, db));
  assert.throws(() => assertHobbyGateway(manifest, deployment.id, { ...db, host: 'preview.invalid' }, db));
  assert.throws(() => assertHobbyGateway(manifest, deployment.id, { ...db, replicaSet: 'preview' }, db));
  assert.throws(() => assertHobbyGateway(manifest, deployment.id, { ...db, custom: true }, db));
});

test('publishing fails closed without the protected main dispatch context', async () => {
  await assert.rejects(publishHobbyGateway({ GITHUB_EVENT_NAME: 'pull_request' }), /protected main dispatch/);
});
