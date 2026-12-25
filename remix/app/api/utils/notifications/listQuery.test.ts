import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeNotificationPrefs } from '~/schemas/registry';
import {
  DEFAULT_LIST_LIMIT,
  MAX_ID_CHARS,
  MAX_LIST_LIMIT,
  MAX_SEARCH_CHARS,
  NOTIFICATION_SEARCH_FIELDS,
  buildNotificationListFilters,
  escapeRegex,
  resolveNotificationListQuery
} from './listQuery';

const prefsOn = normalizeNotificationPrefs({ push: { 'action-run': true } });

test('limit clamps to the documented window and defaults when absent or junk', () => {
  assert.equal(resolveNotificationListQuery({}).limit, DEFAULT_LIST_LIMIT);
  assert.equal(resolveNotificationListQuery({ limit: 'abc' }).limit, DEFAULT_LIST_LIMIT);
  assert.equal(resolveNotificationListQuery({ limit: '0' }).limit, 1);
  assert.equal(resolveNotificationListQuery({ limit: '30.9' }).limit, 30);
  assert.equal(resolveNotificationListQuery({ limit: '9999' }).limit, MAX_LIST_LIMIT);
});

test('cursor and date bounds parse ISO strings and reject everything else', () => {
  const query = resolveNotificationListQuery({
    before: '2026-09-01T10:00:00.000Z',
    since: '2026-08-01',
    until: 'not a date'
  });
  assert.equal(query.before?.toISOString(), '2026-09-01T10:00:00.000Z');
  assert.equal(query.since?.toISOString(), '2026-08-01T00:00:00.000Z');
  assert.equal(query.until, null);
  assert.equal(resolveNotificationListQuery({ before: 42 }).before, null);
});

test('types accept csv or arrays, dedupe, and drop unknown names', () => {
  assert.deepEqual(resolveNotificationListQuery({}).types, null);
  assert.deepEqual(resolveNotificationListQuery({ types: 'comment, reply,comment,bogus' }).types, ['comment', 'reply']);
  assert.deepEqual(resolveNotificationListQuery({ types: ['mention', 7, 'action-run'] }).types, ['mention', 'action-run']);
  // only unknown names → an explicit empty set, not "no restriction"
  assert.deepEqual(resolveNotificationListQuery({ types: 'bogus' }).types, []);
});

test('category expands to its types and intersects with an explicit type list', () => {
  assert.deepEqual(resolveNotificationListQuery({ category: 'system' }).types, ['device-alert', 'action-run', 'recording-reminder', 'lopu-reminder', 'lopu-message', 'login-success', 'agent-request', 'system-message']);
  assert.deepEqual(resolveNotificationListQuery({ category: 'feed' }).types, ['post-from-followed', 'post-from-friend']);
  assert.deepEqual(resolveNotificationListQuery({ category: 'engagement', types: 'comment,new-follower' }).types, ['comment']);
  assert.deepEqual(resolveNotificationListQuery({ category: 'nope' }).types, []);
});

test('unread and search are normalised', () => {
  assert.equal(resolveNotificationListQuery({}).unread, false);
  assert.equal(resolveNotificationListQuery({ unread: '1' }).unread, true);
  assert.equal(resolveNotificationListQuery({ unread: 'true' }).unread, true);
  assert.equal(resolveNotificationListQuery({ unread: 'yes' }).unread, false);
  assert.equal(resolveNotificationListQuery({ q: '   ' }).q, null);
  assert.equal(resolveNotificationListQuery({ q: '  rick   deckard ' }).q, 'rick deckard');
  assert.equal(resolveNotificationListQuery({ q: 'x'.repeat(500) }).q?.length, MAX_SEARCH_CHARS);
});

test('search text is matched literally — regex metacharacters are escaped', () => {
  assert.equal(escapeRegex('a.b*c(d)[e]{f}|g?h^$\\'), 'a\\.b\\*c\\(d\\)\\[e\\]\\{f\\}\\|g\\?h\\^\\$\\\\');
  const filters = buildNotificationListFilters('u1', prefsOn, resolveNotificationListQuery({ q: '(.*)' }));
  assert.ok(filters);
  assert.deepEqual(
    filters.base.$or,
    NOTIFICATION_SEARCH_FIELDS.map((field) => ({ [field]: { $regex: '\\(\\.\\*\\)', $options: 'i' } }))
  );
});

test('the push master off means nothing can match', () => {
  const prefs = normalizeNotificationPrefs({ masters: { push: false } });
  assert.equal(buildNotificationListFilters('u1', prefs, resolveNotificationListQuery({})), null);
});

test('disabled types are excluded, explicit types are intersected with the enabled set', () => {
  const prefs = normalizeNotificationPrefs({ reaction: false, 'action-run': false });
  const plain = buildNotificationListFilters('u1', prefs, resolveNotificationListQuery({}));
  assert.deepEqual(plain?.base, { thingtime: 'notification', ownerId: 'u1', historyOnly: { $ne: true }, 'crystal.type': { $nin: ['reaction', 'action-run'] } });

  const explicit = buildNotificationListFilters('u1', prefs, resolveNotificationListQuery({ types: 'reaction,comment' }));
  assert.deepEqual(explicit?.base['crystal.type'], { $in: ['comment'] });

  // everything asked for is switched off → empty page, never a leak
  assert.deepEqual(buildNotificationListFilters('u1', prefs, resolveNotificationListQuery({ category: 'system' }))?.base['crystal.type'], { $in: ['device-alert', 'recording-reminder', 'lopu-reminder', 'lopu-message', 'login-success', 'agent-request', 'system-message'] });
  const allSystemOff = normalizeNotificationPrefs({ 'device-alert':false, 'action-run': false, 'recording-reminder': false, 'lopu-reminder': false, 'lopu-message': false, 'login-success': false, 'agent-request': false, 'system-message': false });
  assert.equal(buildNotificationListFilters('u1', allSystemOff, resolveNotificationListQuery({ category: 'system' })), null);
  assert.equal(buildNotificationListFilters('u1', prefs, resolveNotificationListQuery({ types: 'action-run' })), null);
  assert.equal(buildNotificationListFilters('u1', prefsOn, resolveNotificationListQuery({ types: 'bogus' })), null);
});

test('history includes muted types and ignores channel masters without widening ownership', () => {
  const prefs = normalizeNotificationPrefs({ masters: { push: false, email: false }, push: { 'action-run': false } });
  const query = resolveNotificationListQuery({ history: '1', category: 'system', unread: '1' });
  assert.deepEqual(buildNotificationListFilters('owner', prefs, query)?.base, {
    thingtime: 'notification', ownerId: 'owner', readAt: null,
    'crystal.type': { $in: ['device-alert', 'action-run', 'recording-reminder', 'lopu-reminder', 'lopu-message', 'login-success', 'agent-request', 'system-message'] }
  });
  assert.equal(buildNotificationListFilters('owner', prefs, resolveNotificationListQuery({})), null);
  assert.equal(buildNotificationListFilters('owner', prefs, resolveNotificationListQuery({ history: '1', types: 'unknown' })), null);
});

test('unread, date bounds and the cursor compose into base + page filters', () => {
  const query = resolveNotificationListQuery({
    unread: '1',
    since: '2026-08-01T00:00:00.000Z',
    until: '2026-08-31T23:59:59.999Z',
    before: '2026-08-15T12:00:00.000Z'
  });
  const filters = buildNotificationListFilters('u1', prefsOn, query);
  assert.ok(filters);
  assert.equal(filters.base.readAt, null);
  assert.deepEqual(filters.base.createdAt, { $gte: query.since, $lte: query.until });
  // the cursor only narrows the page — the total still counts the whole range
  assert.deepEqual(filters.page.createdAt, { $gte: query.since, $lte: query.until, $lt: query.before });
  assert.equal('crystal.type' in filters.base, false);
});

test('default delivery omits action runs while history retains them', () => {
  const defaults = normalizeNotificationPrefs(null);
  const bell = buildNotificationListFilters('u1', defaults, resolveNotificationListQuery({}));
  assert.ok(bell);
  assert.deepEqual(bell.base['crystal.type'], { $nin: ['action-run'] });
  const history = buildNotificationListFilters('u1', defaults, resolveNotificationListQuery({ history: '1' }));
  assert.ok(history);
  assert.equal('crystal.type' in history.base, false);
});

test('id names one notification of the caller only', () => {
  assert.equal(resolveNotificationListQuery({}).id, null);
  assert.equal(resolveNotificationListQuery({ id: '' }).id, null);
  const one = buildNotificationListFilters('owner', prefsOn, resolveNotificationListQuery({ history: '1', id: 'lopu-reminder-1' }));
  assert.equal(one?.base.shareId, 'lopu-reminder-1');
  // Still fenced to the caller: another account's id matches no row.
  assert.equal(one?.base.ownerId, 'owner');
  assert.equal(one?.page.shareId, 'lopu-reminder-1');
  // An id that cannot be one matches nothing, never the whole list.
  for (const id of [7, ['a'], 'x'.repeat(MAX_ID_CHARS + 1)]) {
    assert.equal(buildNotificationListFilters('owner', prefsOn, resolveNotificationListQuery({ history: '1', id }))?.base.shareId, '');
  }
  assert.equal('shareId' in (buildNotificationListFilters('owner', prefsOn, resolveNotificationListQuery({ history: '1' }))?.base || {}), false);
});
