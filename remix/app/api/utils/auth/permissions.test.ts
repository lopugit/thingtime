import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUDIENCE_SHARE_OPTIONS, PERMISSION_ROWS, RUN_SHARE_OPTION } from './permissions.ts';
import { PAT_SCOPE_CATALOG } from './patScopes.ts';
import { APP_SCOPE_CATALOG } from '../apps/scopes.ts';
import { draftScopeRows, initialApprovalDraft } from '../../../components/AgentRequests/agentRequestView.ts';
import { renderConnectionPage } from '../chatgpt/pluginCore.ts';

// The permissions table is the only list. These checks fail when a screen
// keeps its own list, when a guard checks a permission nobody can grant, or
// when a capability row is enforced by nothing.

const appRoot = fileURLToPath(new URL('../../../', import.meta.url));
const tokenIds = PERMISSION_ROWS.flatMap((row) => (row.token ? [row.token.id] : []));
const capabilityIds = PERMISSION_ROWS.flatMap((row) => (row.token?.capability ? [row.token.id] : []));
const appIds = PERMISSION_ROWS.flatMap((row) => (row.app ? [row.app.id] : []));

test('rows have unique keys and unique ids per screen', () => {
  const unique = (values: string[]) => new Set(values).size === values.length;
  assert.ok(unique(PERMISSION_ROWS.map((row) => row.key)), 'row keys');
  assert.ok(unique(tokenIds), 'token ids');
  assert.ok(unique(appIds), 'app ids');
  for (const row of PERMISSION_ROWS) {
    assert.ok(row.token || row.app, `${row.key} is offered somewhere`);
    assert.ok(row.title.trim() && row.description.trim(), `${row.key} has wording`);
  }
});

test('capabilities offered on both screens are exact under the same id', () => {
  assert.deepEqual(PERMISSION_ROWS.filter((row) => row.token?.capability && !row.app).map((row) => row.key), ['notifications.send'], 'token screens only');
  for (const row of PERMISSION_ROWS.filter((entry) => entry.token?.capability && entry.app)) {
    assert.equal(row.app?.id, row.token?.id, row.key);
    assert.equal(row.app?.exact, true, row.key);
  }
});

test('every token screen offers exactly the token column, in table order', () => {
  assert.deepEqual(PAT_SCOPE_CATALOG.map((scope) => scope.id), tokenIds, 'Settings → Token minter and token validation');
  assert.deepEqual(draftScopeRows(initialApprovalDraft(null)).map((row) => row.id), tokenIds, 'agent-request popup');
  const html = String(renderConnectionPage('synthetic', ['https://thingtime.test'], 'https://thingtime.test', PAT_SCOPE_CATALOG, undefined as never));
  const offered = [...html.matchAll(/type="checkbox"[^>]*value="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(offered, tokenIds, 'MCP connection page');
  assert.equal(/type="radio"/.test(html), false, 'MCP connection page uses tick boxes');
});

test('app consent offers exactly the app column, in table order', () => {
  assert.deepEqual(APP_SCOPE_CATALOG.map((scope) => scope.id), appIds);
});

test('share screens offer exactly the share column', () => {
  const shareIds = PERMISSION_ROWS.flatMap((row) => (row.share ? [row.share.id] : []));
  assert.deepEqual([...AUDIENCE_SHARE_OPTIONS.map((option) => option.id), RUN_SHARE_OPTION.id].sort(), [...shareIds].sort());
  assert.equal(new Set(shareIds).size, shareIds.length);
  const audience = readFileSync(join(appRoot, 'components/Feed/CustomAudienceModal.tsx'), 'utf8');
  assert.match(audience, /CAP_OPTIONS[^=]*= AUDIENCE_SHARE_OPTIONS;/, 'the audience picker derives its list');
  assert.match(readFileSync(join(appRoot, 'components/Actions/RunAccess.tsx'), 'utf8'), /RUN_SHARE_OPTION/);
  const included = readFileSync(join(appRoot, 'components/Sharing/ShareItems.tsx'), 'utf8');
  assert.match(included, /AUDIENCE_SHARE_OPTIONS\.map\(/, 'the included list offers every audience row');
  assert.match(included, /RUN_SHARE_OPTION\.label/);
  // Running with someone else's authority is never a token or app grant.
  assert.equal(tokenIds.includes('run' as never) || appIds.includes('run' as never), false);
});

// ── Guards ─────────────────────────────────────────────────────────────────
const sources = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return sources(path);
  return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
});
const files = [...sources(join(appRoot, 'routes')), ...sources(join(appRoot, 'api'))];
const GUARD = /(?:getScopedActor|getScopedUser|resolveThingsActor|inspectThingsActor|revalidateThingsActor|resolvePatCapabilityActor)\(\s*request\s*,\s*('[^']+'|\[[^\]]*\])|thingsScope:\s*('[^']+'|\[[^\]]*\])|TokenPermissionId\)?(?:\[\])?\)?(?:\[\])? = (?:method === 'POST' \? )?('[^']+'|\[[^\]]*\])/g;
const checked = new Map<string, string[]>();
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(GUARD)) {
    for (const id of (match[1] ?? match[2] ?? match[3]).match(/'([^']+)'/g) ?? []) {
      const scope = id.slice(1, -1);
      checked.set(scope, [...(checked.get(scope) ?? []), relative(appRoot, file)]);
    }
  }
}

test('every guard checks a permission from the table', () => {
  assert.ok(checked.size > 0, 'guard scan found the route guards');
  for (const [scope, where] of checked) assert.ok(tokenIds.includes(scope), `${scope} (${where.join(', ')}) is not in permissions.ts`);
});

test('every capability row is enforced by a route guard', () => {
  for (const id of capabilityIds) assert.ok(checked.has(id), `${id} gates no route`);
});
