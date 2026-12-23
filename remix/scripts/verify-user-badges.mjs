#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
// Live verification of user badges (/api/v1/users/badges): assignment, public
// reads, audience checks, recipient-only show/hide and the generic CRUD refusal.
// Real API only, no mocks, no direct DB access (FUNDAMENTALS §2). Creates
// disposable accounts and Things, so point it at a local or test server only.
//
//   TT_VERIFY_ADMIN_USER=<env-admin username> TT_VERIFY_ADMIN_PASS=<password> \
//     node scripts/verify-user-badges.mjs <baseUrl>
//
// The admin account must already exist on that server (register a throwaway
// user, then restart the dev stack with ADMIN_USERNAMES=<that username>).

const BASE = (process.argv[2] || process.env.TT_VERIFY_BASE || '').replace(/\/+$/, '');
const ADMIN_USER = process.env.TT_VERIFY_ADMIN_USER || '';
const ADMIN_PASS = process.env.TT_VERIFY_ADMIN_PASS || '';
if (!BASE || !ADMIN_USER || !ADMIN_PASS) {
  console.error('Usage: TT_VERIFY_ADMIN_USER=<user> TT_VERIFY_ADMIN_PASS=<pass> node scripts/verify-user-badges.mjs <baseUrl>');
  process.exit(1);
}
if (/(^|\.)thingtime\.com$/i.test(new URL(BASE).hostname)) {
  console.error('Refusing to create test accounts and Things on thingtime.com.');
  process.exit(1);
}

let passed = 0;
const failures = [];
const check = (name, condition, detail = '') => {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? `: ${detail}` : ''}`);
  }
};

const api = async (path, { cookie, method = 'GET', body } = {}) => {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, headers: response.headers, body: await response.json().catch(() => null) };
};
const cookieOf = (result) => result.headers.getSetCookie().join('\n').match(/tt_auth=[^;]+/g)?.at(-1) ?? null;

const suffix = `${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
const register = async (name) => {
  const username = `badge_${name}_${suffix}`;
  const result = await api('/api/v1/auth/register', {
    method: 'POST',
    body: { username, password: `Verify-${randomBytes(12).toString('hex')}-9!`, email: `${username}@example.com` }
  });
  const cookie = cookieOf(result);
  if (!cookie) throw new Error(`register failed: ${result.status}`);
  const me = await api('/api/v1/auth/me', { cookie });
  if (!me.body?.user?.id) throw new Error('me lookup failed after register');
  return { username, cookie, id: me.body.user.id };
};

console.log(`Verifying user badges against ${BASE}\n`);
const adminCookie = cookieOf(await api('/api/v1/login', { method: 'POST', body: { username: ADMIN_USER, password: ADMIN_PASS } }));
if (!adminCookie || !(await api('/api/v1/auth/me', { cookie: adminCookie })).body?.user?.isAdmin) {
  console.error(`${ADMIN_USER} could not sign in as an admin on ${BASE}.`);
  process.exit(1);
}
const recipient = await register('recipient');
const bystander = await register('bystander');

const created = [];
const createThing = async (thingtime, crystal, acl) => {
  const result = await api('/api/v1/things', { cookie: adminCookie, method: 'POST', body: { thingtime: [thingtime], crystal, acl } });
  const id = result.body?.thing?.id ?? result.body?.id;
  if (!id) throw new Error(`creating a ${thingtime} Thing failed: ${result.status} ${result.body?.error ?? ''}`);
  created.push(id);
  return id;
};
const badges = (body, cookie) => api('/api/v1/users/badges', { cookie, method: 'POST', body });
const list = (query = '', cookie) => api(`/api/v1/users/badges?userIds=${recipient.id},${bystander.id}${query}`, { cookie });
const shown = (result, badgeId) => result.body?.users?.[recipient.id]?.some((row) => row.badgeId === badgeId) === true;

try {
  const componentId = await createThing('component', {
    name: 'Verify drawing', args: [{ name: 'label', type: 'text', default: 'x' }], render: { tag: 'span', children: ['{label}'] }
  }, ['tt:all']);
  const badgeCrystal = { name: 'Verify badge', description: 'Synthetic', label: 'V', renderComponent: { id: componentId } };
  const badgeId = await createThing('data', badgeCrystal, ['tt:all']);
  const unlistedId = await createThing('data', badgeCrystal, ['tt:hidden', 'tt:user']);

  const target = { userId: recipient.id, badgeId };
  check('signed-out assign is 401', (await badges({ action: 'assign', ...target })).status === 401);
  check('non-admin assign is 403', (await badges({ action: 'assign', ...target }, recipient.cookie)).status === 403);

  const assigned = await badges({ action: 'assign', ...target }, adminCookie);
  const assignment = assigned.body?.assignment;
  check('admin assigns a public badge without warnings', assigned.body?.created === true && assigned.body?.warnings?.length === 0, JSON.stringify(assigned.body));
  const again = await badges({ action: 'assign', username: recipient.username, badgeId }, adminCookie);
  check('assigning again returns the same row', again.body?.created === false && again.body?.assignment?.id === assignment?.id);

  const anonymous = await list();
  const drawn = anonymous.body?.badges?.[badgeId];
  check('a logged-out read shows the badge', anonymous.status === 200 && shown(anonymous, badgeId));
  check('the badge carries its data and Component', drawn?.name === 'Verify badge' && drawn?.thing?.label === 'V' && !('renderComponent' in (drawn?.thing ?? {})) && drawn?.component?.render?.tag === 'span');
  check('a user without badges gets an empty list', Array.isArray(anonymous.body?.users?.[bystander.id]) && anonymous.body.users[bystander.id].length === 0);
  check('responses are private', /no-store/.test(anonymous.headers.get('cache-control') ?? ''));

  const unlisted = await badges({ action: 'assign', userId: recipient.id, badgeId: unlistedId }, adminCookie);
  check('assigning an unlisted badge warns', unlisted.body?.ok === true && unlisted.body?.warnings?.length === 1);
  const afterUnlisted = await list('', recipient.cookie);
  check('an unlisted badge is not disclosed', shown(afterUnlisted, badgeId) && !shown(afterUnlisted, unlistedId) && !afterUnlisted.body?.badges?.[unlistedId]);

  const candidates = (query, cookie) => api(`/api/v1/users/badges?candidates=1${query}`, { cookie });
  check('signed-out candidates is 401', (await candidates('')).status === 401);
  check('non-admin candidates is 403', (await candidates('', recipient.cookie)).status === 403);
  const offered = [];
  for (let cursor = ''; cursor !== null; ) {
    const page = await candidates(`&q=VERIFY%20badge&cursor=${encodeURIComponent(cursor)}`, adminCookie);
    if (page.status !== 200) break;
    offered.push(...page.body.badges);
    cursor = page.body.nextCursor;
  }
  check('an admin finds their badges, once each and ready to draw',
    [badgeId, unlistedId].every((id) => offered.filter((entry) => entry.id === id && entry.component?.render?.tag === 'span').length === 1));
  check('a search without matches is empty', (await candidates(`&q=none-${suffix}`, adminCookie)).body?.badges?.length === 0);

  const visibility = (hidden, cookie) => badges({ action: 'visibility', id: assignment?.id, hidden }, cookie);
  check('another user cannot hide it', (await visibility(true, bystander.cookie)).status === 403);
  check('an admin cannot hide it', (await visibility(true, adminCookie)).status === 403);
  check('the recipient hides it', (await visibility(true, recipient.cookie)).body?.assignment?.hidden === true);
  check('a logged-out read no longer shows it', !shown(await list('&includeHidden=1'), badgeId));
  const own = await list('&includeHidden=1', recipient.cookie);
  check('the recipient still lists it as hidden', own.body?.users?.[recipient.id]?.find((row) => row.badgeId === badgeId)?.hidden === true);
  check('the recipient shows it again', (await visibility(false, recipient.cookie)).body?.assignment?.hidden === false && shown(await list(), badgeId));

  const forged = await api('/api/v1/things', {
    cookie: bystander.cookie, method: 'POST',
    body: { thingtime: ['user-badge'], crystal: { userId: bystander.id, badgeId, hidden: false, userBadgeKey: `${bystander.id}:${badgeId}` } }
  });
  check('generic create of a user-badge is refused', forged.status === 400 || forged.status === 403, String(forged.status));
  check('generic exact read of the assignment is 404', (await api(`/api/v1/things?id=${assignment?.id}`, { cookie: adminCookie })).status === 404);

  check('non-admin unassign is 403', (await badges({ action: 'unassign', ...target }, recipient.cookie)).status === 403);
  check('admin unassigns by user and badge', (await badges({ action: 'unassign', ...target }, adminCookie)).body?.removed === true);
  check('unassigning again reports nothing removed', (await badges({ action: 'unassign', ...target }, adminCookie)).body?.removed === false);
  check('admin unassigns by assignment id', (await badges({ action: 'unassign', id: unlisted.body?.assignment?.id }, adminCookie)).body?.removed === true);
  check('the badge is gone', !shown(await list(), badgeId));
} finally {
  for (const id of created.reverse()) {
    const removed = await api(`/api/v1/things?id=${encodeURIComponent(id)}`, { cookie: adminCookie, method: 'DELETE' });
    if (removed.status !== 200) console.log(`  ! test Thing ${id} was not deleted (${removed.status})`);
  }
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
