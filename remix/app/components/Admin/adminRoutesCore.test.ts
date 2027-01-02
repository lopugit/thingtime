import assert from 'node:assert/strict';
import test from 'node:test';

import { ADMIN_TABS, adminModerationReviewPath, adminMovedPath, adminTabHasItems, adminTabIndex, adminTabPath } from './adminRoutesCore';

test('every Admin tab has a stable unique subroute', () => {
  assert.deepEqual(
    ADMIN_TABS.map((tab) => tab.slug),
    ['users', 'moderation', 'apps', 'plans', 'access', 'marketing', 'ai', 'environments', 'integrations', 'deploys', 'databases', 'automation']
  );
  assert.equal(new Set(ADMIN_TABS.map((tab) => tab.slug)).size, ADMIN_TABS.length);
  ADMIN_TABS.forEach((tab, index) => {
    assert.equal(adminTabIndex(tab.slug), index);
    assert.equal(adminTabPath(index), `/admin/${tab.slug}`);
  });
});

test('/admin remains the Users default and unknown tabs fail closed', () => {
  assert.equal(adminTabIndex(undefined), 0);
  assert.equal(adminTabIndex(''), 0);
  assert.equal(adminTabIndex('not-a-real-admin-tab'), null);
  assert.equal(adminTabPath(999), '/admin/users');
});

test('every older address opens the tab, and the section, its content moved to', () => {
  const moved = {
    system: '/admin/ai',
    'ai-providers': '/admin/ai',
    lopu: '/admin/ai#lopu-accounts',
    platform: '/admin/environments',
    'external-integrations': '/admin/integrations',
    tiers: '/admin/plans',
    'ci-control': '/admin/deploys',
    'preview-retention': '/admin/deploys#preview-retention',
    'deployment-profiles': '/admin/deploys#deployment-profiles',
    'mongodb-connections': '/admin/databases'
  };
  for (const [slug, path] of Object.entries(moved)) {
    assert.equal(adminMovedPath(slug), path);
    assert.equal(adminTabPath(adminTabIndex(slug)!), path.split('#')[0]);
  }
  assert.equal(adminMovedPath('system', '#lopu-accounts'), '/admin/ai#lopu-accounts');
  assert.equal(adminMovedPath('ai-providers', '#secure-vault'), '/admin/ai#secure-vault');
  for (const current of [undefined, '', 'users', 'ai', 'constructor']) assert.equal(adminMovedPath(current), null);
});

test('only Moderation has item pages, and review paths encode the Thing id', () => {
  assert.equal(adminTabHasItems('moderation'), true);
  assert.equal(adminTabHasItems('users'), false);
  assert.equal(adminTabHasItems(undefined), false);
  assert.equal(adminModerationReviewPath('64f0abc'), '/admin/moderation/64f0abc');
  assert.equal(adminModerationReviewPath('a/b?c'), '/admin/moderation/a%2Fb%3Fc');
});
