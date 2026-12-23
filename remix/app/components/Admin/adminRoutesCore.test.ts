import assert from 'node:assert/strict';
import test from 'node:test';

import { ADMIN_TABS, adminModerationReviewPath, adminTabHasItems, adminTabIndex, adminTabPath } from './adminRoutesCore';
// Runs with this file, which test:admin-integrations names directly.
import './archivedAccountsCore.test';

test('every Admin tab has a stable unique subroute', () => {
  assert.deepEqual(
    ADMIN_TABS.map((tab) => tab.slug),
    ['users', 'apps', 'moderation', 'tiers', 'ci-control', 'mongodb-connections', 'preview-retention', 'deployment-profiles', 'external-integrations', 'marketing', 'ai-providers', 'lopu', 'platform', 'access', 'automation']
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

test('legacy System links select the new category without losing Lopu anchors', () => {
  assert.equal(adminTabIndex('system'), adminTabIndex('ai-providers'));
  assert.equal(adminTabIndex('system', '#secure-vault'), adminTabIndex('ai-providers'));
  assert.equal(adminTabIndex('system', '#lopu-accounts'), adminTabIndex('lopu'));
  assert.equal(adminTabIndex('system', '#lopu-base-prompt'), adminTabIndex('lopu'));
});

test('only Moderation has item pages, and review paths encode the Thing id', () => {
  assert.equal(adminTabHasItems('moderation'), true);
  assert.equal(adminTabHasItems('users'), false);
  assert.equal(adminTabHasItems(undefined), false);
  assert.equal(adminModerationReviewPath('64f0abc'), '/admin/moderation/64f0abc');
  assert.equal(adminModerationReviewPath('a/b?c'), '/admin/moderation/a%2Fb%3Fc');
});
