import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AGENT_REQUEST_DEFAULT_EXPIRY_MS,
  AGENT_TOKEN_PRESETS,
  agentRequestHref,
  agentRequestNotificationPreview,
  agentRequestNotificationTitle,
  agentPresetScopes,
  agentTokenPreset,
  normalizeAgentTokenAsk,
  parseAgentRequestCreate,
  parseAgentRequestDecision
} from './tokenRequestCore';
import { isKnownPatScope } from '../auth/patScopes';

test('the four owner rules compose existing token axes only', () => {
  assert.deepEqual(AGENT_TOKEN_PRESETS.map(preset => preset.id), ['create', 'read-write-all', 'read-write-new', 'specific-things']);
  for (const preset of AGENT_TOKEN_PRESETS) for (const scope of preset.scopes) assert.ok(isKnownPatScope(scope), `${preset.id}:${scope}`);
  const create = agentTokenPreset('create')!;
  assert.deepEqual(create.scopes, ['things.create']);
  const all = agentTokenPreset('read-write-all')!;
  assert.deepEqual([all.scopes, all.onlyCreatedThings, all.sandboxReads], [['things'], false, false]);
  const fresh = agentTokenPreset('read-write-new')!;
  assert.deepEqual([fresh.scopes, fresh.onlyCreatedThings, fresh.sandboxReads], [['things'], true, true], 'only new data: fenced for writes AND reads');
  const specific = agentTokenPreset('specific-things')!;
  assert.deepEqual([specific.onlyCreatedThings, specific.sandboxReads, specific.needsThings], [true, true, true]);
  assert.equal(specific.scopes.includes('things.create'), false);
  assert.equal(agentTokenPreset('nope'), null);
});

test('an agent ask needs only a username; everything else is optional', () => {
  const minimal = parseAgentRequestCreate({ user: '@Ada' });
  assert.ok(minimal.ok);
  if (!minimal.ok) return;
  assert.equal(minimal.input.username, 'ada');
  assert.equal(minimal.input.secret, null);
  assert.deepEqual(minimal.input.ask, { preset: null, presets: [], scopes: [], things: [], expiresInMs: null, maxUses: null });

  const full = parseAgentRequestCreate({ username: 'ada', agent: '  Research   agent ', message: 'notes', rules: 'specific-things', things: 'a, b ,a', expiresInMs: '3600000', maxUses: 3, secret: 'x'.repeat(32) });
  assert.ok(full.ok);
  if (!full.ok) return;
  assert.equal(full.input.name, 'Research agent');
  assert.equal(full.input.reason, 'notes');
  assert.deepEqual(full.input.ask, { preset: 'specific-things', presets: ['specific-things'], scopes: [], things: ['a', 'b'], expiresInMs: 3600000, maxUses: 3 });

  // 1.1.0: several rules plus exact catalog permissions (array or comma/space string)
  const multi = parseAgentRequestCreate({ user: 'ada', presets: ['read-write-new', 'create'], scopes: 'lopu.chat, actions.run' });
  assert.ok(multi.ok);
  if (multi.ok) {
    assert.deepEqual(multi.input.ask.presets, ['create', 'read-write-new'], 'catalog order, deduped');
    assert.equal(multi.input.ask.preset, 'create');
    assert.deepEqual(multi.input.ask.scopes, ['actions.run', 'lopu.chat']);
  }
  const both = parseAgentRequestCreate({ user: 'ada', preset: 'create', presets: 'create,read-write-all' });
  assert.ok(both.ok && both.input.ask.presets.join() === 'create,read-write-all');

  const implied = parseAgentRequestCreate({ user: 'ada', things: ['t1'] });
  assert.ok(implied.ok && implied.input.ask.preset === 'specific-things');

  for (const bad of [{}, { user: '' }, { user: 'ada', preset: 'root' }, { user: 'ada', presets: ['create', 'root'] }, { user: 'ada', scopes: ['root'] }, { user: 'ada', scopes: [7] }, { user: 'ada', secret: 'short' }, { user: 'ada', secret: `${'x'.repeat(30)} spaces` }, { user: 'ada', things: [{}] }, { user: 'ada', maxUses: 0 }, { user: 'ada', expiresInMs: 'soon' }]) {
    assert.equal(parseAgentRequestCreate(bad as any).ok, false, JSON.stringify(bad));
  }
});

test('owner decisions: deny, existing token, preset, custom', () => {
  assert.deepEqual(parseAgentRequestDecision({ requestId: 'r-1', decision: 'deny' }), { ok: true, decision: { requestId: 'r-1', decision: 'deny' } });
  const existing = parseAgentRequestDecision({ requestId: 'r-1', decision: 'approve', tokenId: 'jti', things: ['a'] });
  assert.ok(existing.ok && existing.decision.decision === 'approve' && existing.decision.approval.mode === 'existing');

  const preset = parseAgentRequestDecision({ requestId: 'r-1', decision: 'approve', token: { preset: 'read-write-new' } });
  assert.ok(preset.ok);
  if (!preset.ok || preset.decision.decision !== 'approve' || preset.decision.approval.mode !== 'mint') return;
  assert.deepEqual(preset.decision.approval.scopes, ['things']);
  assert.equal(preset.decision.approval.onlyCreatedThings, true);
  assert.equal(preset.decision.approval.sandboxReads, true);
  assert.equal(preset.decision.approval.expiresInMs, AGENT_REQUEST_DEFAULT_EXPIRY_MS);
  assert.equal(preset.decision.approval.visibility, 'all');

  const custom = parseAgentRequestDecision({ requestId: 'r-1', decision: 'approve', token: { preset: 'read-write-all', sandboxReads: true, expiresInMs: null, maxUses: 5, visibility: 'private', name: 'Mine' } });
  assert.ok(custom.ok && custom.decision.decision === 'approve' && custom.decision.approval.mode === 'mint');
  if (!custom.ok || custom.decision.decision !== 'approve' || custom.decision.approval.mode !== 'mint') return;
  assert.equal(custom.decision.approval.sandboxReads, true, 'owner customisation wins over the preset');
  assert.equal(custom.decision.approval.expiresInMs, null, 'null = never expires');
  assert.equal(custom.decision.approval.maxUses, 5);

  // 1.1.0: any combination of rules; explicit scopes and fences are authoritative.
  const combined = parseAgentRequestDecision({ requestId: 'r-1', decision: 'approve', token: { presets: ['read-write-new', 'create'], scopes: ['things', 'lopu.chat'] } });
  assert.ok(combined.ok);
  if (combined.ok && combined.decision.decision === 'approve' && combined.decision.approval.mode === 'mint') {
    assert.deepEqual(combined.decision.approval.scopes, ['things', 'lopu.chat']);
    assert.deepEqual(combined.decision.approval.presets, ['create', 'read-write-new']);
    assert.equal(combined.decision.approval.onlyCreatedThings, true, 'a fenced rule without explicit fences keeps the fence');
    assert.equal(combined.decision.approval.sandboxReads, true);
  }
  const union = parseAgentRequestDecision({ requestId: 'r-1', decision: 'approve', token: { presets: 'create,specific-things' }, things: ['t1'] });
  assert.ok(union.ok && union.decision.decision === 'approve' && union.decision.approval.mode === 'mint');
  if (union.ok && union.decision.decision === 'approve' && union.decision.approval.mode === 'mint') {
    assert.deepEqual(union.decision.approval.scopes, ['things.read', 'things.create', 'things.update'], 'union of the ticked rules');
  }
  const capabilityOnly = parseAgentRequestDecision({ requestId: 'r-1', decision: 'approve', token: { scopes: 'lopu.chat things.read' } });
  assert.ok(capabilityOnly.ok && capabilityOnly.decision.decision === 'approve' && capabilityOnly.decision.approval.mode === 'mint' &&
    capabilityOnly.decision.approval.scopes.join() === 'things.read,lopu.chat');

  for (const bad of [
    { requestId: 'r-1', decision: 'approve', token: { presets: ['create', 'root'] } },
    { requestId: 'r-1', decision: 'approve', token: { presets: ['create'], scopes: [] } },
    { requestId: 'r-1', decision: 'approve', token: { presets: ['create', 'specific-things'] } },
    { requestId: 'r-1', decision: 'approve', token: { scopes: ['lopu'] } },
    { decision: 'deny' },
    { requestId: 'r 1', decision: 'deny' },
    { requestId: 'r-1', decision: 'maybe' },
    { requestId: 'r-1', decision: 'approve' },
    { requestId: 'r-1', decision: 'approve', token: { preset: 'specific-things' } },
    { requestId: 'r-1', decision: 'approve', token: { scopes: ['root'] } },
    { requestId: 'r-1', decision: 'approve', token: { preset: 'create', visibility: 'everyone' } },
    { requestId: 'r-1', decision: 'approve', tokenId: '' }
  ]) assert.equal(parseAgentRequestDecision(bad as any).ok, false, JSON.stringify(bad));
});

test('stored asks from before multi-select still read correctly', () => {
  assert.deepEqual(normalizeAgentTokenAsk({ preset: 'read-write-new', things: [], expiresInMs: null, maxUses: null } as any),
    { preset: 'read-write-new', presets: ['read-write-new'], scopes: [], things: [], expiresInMs: null, maxUses: null });
  assert.deepEqual(normalizeAgentTokenAsk(null).presets, []);
  assert.deepEqual(normalizeAgentTokenAsk({ presets: ['bogus'], scopes: ['root', 'lopu.chat'] } as any), { preset: null, presets: [], scopes: ['lopu.chat'], things: [], expiresInMs: null, maxUses: null });
  assert.deepEqual(agentPresetScopes(['create', 'read-write-all']), ['things']);
});

test('notification copy and link', () => {
  assert.match(agentRequestNotificationTitle, /please click here to approve or deny request/i);
  assert.equal(agentRequestHref('a b'), '/agent-requests?request=a%20b');
  assert.equal(agentRequestNotificationPreview(null, null), 'An agent asks for an access token');
  assert.equal(agentRequestNotificationPreview('Bot', 'sync'), '“Bot” asks for an access token · sync');
});
