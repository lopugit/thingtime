import assert from 'node:assert/strict';
import test from 'node:test';
import type { PublicAgentRequest } from '~/api/utils/agents/tokenRequestCore';
import { agentRequestBlocks } from './agentRequestBlocks';
import { agentRequestExampleUrl, agentRequestRow, approvalPayload, draftSandboxReads, draftShowsThings, initialApprovalDraft, relativeTime } from './agentRequestView';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const request = (patch: Partial<PublicAgentRequest> = {}): PublicAgentRequest => ({
  id: 'r-1', kind: 'token', status: 'pending', agent: { name: 'Research agent', reason: 'notes', userAgent: 'curl/8' },
  ask: { preset: null, things: [], expiresInMs: null, maxUses: null }, createdAt: '2026-12-05T11:58:00Z', expiresAt: '2026-12-06T11:58:00Z',
  decidedAt: null, grant: null, delivered: false, ...patch
});

test('relative times', () => {
  assert.equal(relativeTime('2026-12-05T11:58:00Z', NOW), '2 min ago');
  assert.equal(relativeTime('2026-12-06T11:00:00Z', NOW), 'in 23 h');
  assert.equal(relativeTime(null, NOW), '');
});

test('rows describe pending and decided asks', () => {
  const pending = agentRequestRow(request(), NOW);
  assert.equal(pending.pending, true);
  assert.equal(pending.statusLabel, 'Waiting for you');
  assert.match(pending.meta, /Asked 2 min ago · expires in 24 h · curl\/8/);
  const approved = agentRequestRow(request({ status: 'approved', decidedAt: '2026-12-05T11:59:00Z', grant: { tokenId: 't', mode: 'minted', things: ['a'] }, delivered: true }), NOW);
  assert.equal(approved.pending, false);
  assert.equal(approved.grantLabel, 'Issued a new token · 1 thing granted · collected by the agent');
  assert.equal(agentRequestRow(request({ agent: { name: null, reason: null, userAgent: null } }), NOW).title, 'An unnamed agent');
});

test('the popup pre-fills from the ask but the owner decides', () => {
  const draft = initialApprovalDraft(request({ ask: { preset: null, things: ['t1'], expiresInMs: 86400000, maxUses: 2 } }));
  assert.equal(draft.presetId, 'specific-things');
  assert.deepEqual(draft.things, ['t1']);
  assert.equal(draft.expiry, '86400000');
  assert.equal(draft.maxUses, '2');
  assert.equal(draftShowsThings(draft), true);
  assert.equal(draftSandboxReads(draft), true);
  assert.equal(initialApprovalDraft(request()).presetId, 'read-write-new', 'the cautious rule is the default');
});

test('approval payloads', () => {
  const draft = initialApprovalDraft(request());
  const minted = approvalPayload('r-1', draft);
  assert.ok(minted.ok);
  if (minted.ok) assert.deepEqual(minted.body, { requestId: 'r-1', decision: 'approve', token: { preset: 'read-write-new', expiresInMs: 30 * 86400000, maxUses: null, visibility: 'all', sandboxReads: true }, things: [] });
  assert.equal(approvalPayload('r-1', { ...draft, presetId: 'specific-things' }).ok, false);
  assert.equal(approvalPayload('r-1', { ...draft, maxUses: '1.5' }).ok, false);
  const never = approvalPayload('r-1', { ...draft, expiry: 'never', sandboxReads: false, presetId: 'read-write-all' });
  assert.ok(never.ok && (never.body.token as any).expiresInMs === null && (never.body.token as any).sandboxReads === false);
  assert.equal(approvalPayload('r-1', { ...draft, mode: 'existing' }).ok, false);
  const existing = approvalPayload('r-1', { ...draft, mode: 'existing', tokenId: 'jti' });
  assert.ok(existing.ok);
  if (existing.ok) assert.deepEqual(existing.body, { requestId: 'r-1', decision: 'approve', tokenId: 'jti', things: [] });
});

test('example link is a -get URL agents can open as-is', () => {
  const url = new URL(agentRequestExampleUrl('https://thingtime.test', 'ada'));
  assert.equal(url.pathname, '/api/v1/user-request-token-get');
  assert.equal(JSON.parse(url.searchParams.get('payload')!).user, 'ada');
});

test('the default layout is individually editable blocks with unique ids', () => {
  const ids: string[] = [];
  const walk = (blocks: any[]) => blocks.forEach(block => { ids.push(block.id); if (block.children) walk(block.children); });
  walk(agentRequestBlocks);
  assert.equal(new Set(ids).size, ids.length, 'unique block ids');
  for (const required of ['agent-request-card', 'agent-request-dialog', 'agent-request-preset', 'agent-request-approve', 'agent-request-deny', 'agent-requests-how', 'agent-request-customise']) assert.ok(ids.includes(required), required);
});
