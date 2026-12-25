import assert from 'node:assert/strict';
import test from 'node:test';
import type { PublicAgentRequest } from '~/api/utils/agents/tokenRequestCore';
import { agentRequestBlocks, AGENT_REQUESTS_TEMPLATE_VERSION, migrateAgentRequestBlocks } from './agentRequestBlocks';
import {
  agentAskLabel, agentRequestExampleUrl, agentRequestRow, approvalPayload, draftAudienceRows, draftCapabilityNote, draftPresetRows, draftScopeRows,
  draftScopeSummary, draftShowsThings, initialApprovalDraft, presetSelected, relativeTime, selectedPresetIds, setDraftFence, toggleDraftAudience,
  toggleDraftScope, togglePreset
} from './agentRequestView';
import { agentTokenPreset } from '~/api/utils/agents/tokenRequestCore';
import { PAT_SCOPE_CATALOG } from '~/api/utils/auth/patScopes';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const request = (patch: Partial<PublicAgentRequest> = {}): PublicAgentRequest => ({
  id: 'r-1', kind: 'token', status: 'pending', agent: { name: 'Research agent', reason: 'notes', userAgent: 'curl/8' },
  ask: { preset: null, presets: [], scopes: [], things: [], expiresInMs: null, maxUses: null }, createdAt: '2026-12-05T11:58:00Z', expiresAt: '2026-12-06T11:58:00Z',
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
  const draft = initialApprovalDraft(request({ ask: { preset: null, presets: [], scopes: [], things: ['t1'], expiresInMs: 86400000, maxUses: 2 } }));
  assert.deepEqual(selectedPresetIds(draft), ['specific-things']);
  assert.deepEqual(draft.things, ['t1']);
  assert.equal(draft.expiry, '86400000');
  assert.equal(draft.maxUses, '2');
  assert.equal(draftShowsThings(draft), true);
  assert.equal(draft.sandboxReads, true);
  assert.deepEqual(selectedPresetIds(initialApprovalDraft(request())), ['create', 'read-write-new'], 'the cautious rule is the default (it includes creating)');
  // An agent that names exact permissions gets just those, pre-ticked.
  const lopu = initialApprovalDraft(request({ ask: { preset: null, presets: [], scopes: ['lopu.chat'], things: [], expiresInMs: null, maxUses: null } }));
  assert.deepEqual(lopu.scopes, ['lopu.chat']);
  assert.deepEqual(selectedPresetIds(lopu), []);
  // Several rules plus a capability.
  const asked = initialApprovalDraft(request({ ask: { preset: 'read-write-new', presets: ['read-write-new'], scopes: ['lopu.chat'], things: [], expiresInMs: null, maxUses: null } }));
  assert.deepEqual(asked.scopes, ['things', 'lopu.chat']);
  assert.equal(asked.onlyCreatedThings && asked.sandboxReads, true);
  assert.match(agentAskLabel(request({ ask: { preset: 'create', presets: ['create', 'specific-things'], scopes: ['lopu.chat'], things: ['a'], expiresInMs: null, maxUses: 1 } })),
    /can create new data · select specific things · 💬 chat with lopu · 1 specific thing · 1 use/);
});

test('every rule is a tick box: ticking adds, unticking removes only its own part', () => {
  const blank = { ...initialApprovalDraft(null) };
  assert.deepEqual(selectedPresetIds(blank), []);
  // only new data + Lopu chat — the combination the radio buttons could not express
  let draft = togglePreset(blank, 'read-write-new');
  draft = toggleDraftScope(draft, 'lopu.chat');
  assert.deepEqual(draft.scopes, ['things', 'lopu.chat']);
  assert.deepEqual(selectedPresetIds(draft), ['create', 'read-write-new']);
  assert.match(draftCapabilityNote(draft), /act as you/);
  // create is included by "only new data": ticked and locked, not a stuck control
  const rows = draftPresetRows(draft);
  assert.equal(rows.find(row => row.id === 'create')!.locked, true);
  assert.match(rows.find(row => row.id === 'create')!.includedBy, /Included by 🧸/);
  assert.equal(rows.find(row => row.id === 'read-write-new')!.locked, false);
  // add specific things; untick it again and "only new data" survives
  draft = togglePreset(draft, 'specific-things');
  assert.deepEqual(selectedPresetIds(draft), ['create', 'read-write-new', 'specific-things']);
  draft = togglePreset(draft, 'specific-things');
  assert.deepEqual(selectedPresetIds(draft), ['create', 'read-write-new']);
  assert.deepEqual(draft.scopes, ['things', 'lopu.chat']);
  // "all user data" and "only new data" contradict each other: ticking one unticks the other
  draft = togglePreset(draft, 'read-write-all');
  assert.deepEqual(selectedPresetIds(draft), ['create', 'read-write-all']);
  assert.equal(draft.onlyCreatedThings || draft.sandboxReads, false);
  // unticking a rule keeps unrelated permissions
  draft = togglePreset(draft, 'read-write-all');
  assert.deepEqual(draft.scopes, ['lopu.chat']);
  assert.deepEqual(selectedPresetIds(draft), []);
  // create on its own, then specific things: a plain union, both fenced
  draft = togglePreset(togglePreset(blank, 'create'), 'specific-things');
  assert.deepEqual(draft.scopes, ['things.read', 'things.create', 'things.update']);
  assert.deepEqual(selectedPresetIds(draft), ['create', 'specific-things']);
  // checkbox value wins over toggling
  assert.equal(togglePreset(draft, 'create', true), draft);
  // turning a fence off in Customise unticks the fenced rules truthfully
  const unfenced = setDraftFence(togglePreset(blank, 'read-write-new'), 'sandboxReads', false);
  assert.equal(presetSelected(unfenced, agentTokenPreset('read-write-new')!), false);
});

test('every catalog permission and audience is offered as a tick box', () => {
  const draft = initialApprovalDraft(null);
  const rows = draftScopeRows(draft);
  assert.deepEqual(rows.map(row => row.id), PAT_SCOPE_CATALOG.map(scope => scope.id));
  for (const id of ['agents.report', 'agents.publish', 'actions.run', 'lopu.chat', 'lopu.voice', 'lopu.recordings', 'notifications.send']) assert.ok(rows.some(row => row.id === id), id);
  assert.equal(draftScopeSummary(draft), 'none ticked yet');
  // parent ticks the family; unticking one leaf keeps the rest
  let next = toggleDraftScope(draft, 'things');
  assert.ok(draftScopeRows(next).filter(row => row.id.startsWith('things')).every(row => row.selected));
  next = toggleDraftScope(next, 'things.delete');
  assert.equal(next.scopes.includes('things'), false);
  assert.equal(draftScopeRows(next).find(row => row.id === 'things.delete')!.selected, false);
  assert.equal(draftScopeRows(next).find(row => row.id === 'things.read')!.selected, true);
  // audience boxes: public + private = all; hidden only is exclusive; never empty
  assert.deepEqual(draftAudienceRows(draft).filter(row => row.selected).map(row => row.id), ['public', 'private']);
  const publicOnly = toggleDraftAudience(draft, 'private');
  assert.equal(publicOnly.visibility, 'public');
  assert.equal(toggleDraftAudience(publicOnly, 'public'), publicOnly, 'the last audience cannot be unticked');
  assert.equal(toggleDraftAudience(draft, 'hidden').visibility, 'hidden');
  assert.equal(toggleDraftAudience(toggleDraftAudience(draft, 'hidden'), 'private').visibility, 'private');
});

test('approval payloads', () => {
  const draft = initialApprovalDraft(request());
  const minted = approvalPayload('r-1', draft);
  assert.ok(minted.ok);
  if (minted.ok) assert.deepEqual(minted.body, { requestId: 'r-1', decision: 'approve', token: { presets: ['create', 'read-write-new'], scopes: ['things'], onlyCreatedThings: true, sandboxReads: true, expiresInMs: 30 * 86400000, maxUses: null, visibility: 'all' }, things: [] });
  assert.equal(approvalPayload('r-1', togglePreset(draft, 'specific-things')).ok, false, 'specific things needs a picked thing');
  assert.equal(approvalPayload('r-1', { ...draft, scopes: [] }).ok, false, 'needs at least one permission');
  assert.equal(approvalPayload('r-1', { ...draft, maxUses: '1.5' }).ok, false);
  const never = approvalPayload('r-1', { ...togglePreset(draft, 'read-write-all'), expiry: 'never' });
  assert.ok(never.ok && (never.body.token as any).expiresInMs === null && (never.body.token as any).sandboxReads === false);
  assert.equal(approvalPayload('r-1', { ...draft, useExisting: true }).ok, false);
  const existing = approvalPayload('r-1', { ...draft, useExisting: true, tokenId: 'jti' });
  assert.ok(existing.ok);
  if (existing.ok) assert.deepEqual(existing.body, { requestId: 'r-1', decision: 'approve', tokenId: 'jti', things: [] });
  assert.ok(draftPresetRows({ ...draft, useExisting: true }).every(row => row.locked && !row.selected), 'an existing token keeps its own rules');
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
  for (const required of ['agent-request-card', 'agent-request-dialog', 'agent-request-preset', 'agent-request-approve', 'agent-request-deny', 'agent-requests-how', 'agent-request-customise', 'agent-request-permissions', 'agent-request-scope', 'agent-request-audience-option', 'agent-request-write-fence']) assert.ok(ids.includes(required), required);
  const radios: any[] = [];
  const inputs = (blocks: any[]) => blocks.forEach(block => { if (block.tag === 'input' && block.props?.type === 'radio') radios.push(block.id); if (block.children) inputs(block.children); });
  inputs(agentRequestBlocks);
  assert.deepEqual(radios, [], 'no radio buttons: every option is tickable');
});

test('saved template-1 layouts get the new dialog and keep their other edits', () => {
  const clone = (value: unknown) => JSON.parse(JSON.stringify(value));
  const legacy = clone(agentRequestBlocks);
  legacy[0].props['data-tt-agent-requests-version'] = '1';
  legacy[0].children[0].children[0].text = 'My agent inbox';
  const dialog = legacy[0].children.find((block: any) => block.id === 'agent-request-dialog');
  dialog.children = [{ id: 'old-radio', type: 'element', tag: 'input', text: '', props: { type: 'radio' } }];
  const migrated = migrateAgentRequestBlocks(legacy) as any[];
  assert.equal(migrated[0].props['data-tt-agent-requests-version'], AGENT_REQUESTS_TEMPLATE_VERSION);
  assert.equal(migrated[0].children[0].children[0].text, 'My agent inbox', 'heading edit kept');
  assert.equal(JSON.stringify(migrated).includes('old-radio'), false);
  assert.ok(JSON.stringify(migrated).includes('agent-request-permissions'));
  const current = clone(agentRequestBlocks);
  assert.equal(migrateAgentRequestBlocks(current), current, 'current layouts are untouched');
});
