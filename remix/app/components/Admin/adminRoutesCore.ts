// Admin is the settings page of the platform account. A fork names its own here.
export const PLATFORM_ACCOUNT = 'thingtime';

// One tab per job an admin comes to do. Every section lives on one tab only.
export const ADMIN_TABS = [
  { slug: 'users', label: 'Users' },
  { slug: 'moderation', label: 'Moderation' },
  { slug: 'apps', label: 'Apps' },
  { slug: 'plans', label: 'Plans' },
  { slug: 'access', label: 'Access' },
  { slug: 'marketing', label: 'Marketing' },
  { slug: 'ai', label: 'AI' },
  { slug: 'environments', label: 'Environments' },
  { slug: 'integrations', label: 'Integrations' },
  { slug: 'deploys', label: 'Deploys' },
  { slug: 'databases', label: 'Databases' },
  { slug: 'automation', label: 'Automation' }
] as const;

export type AdminTabSlug = (typeof ADMIN_TABS)[number]['slug'];

// Addresses from before the tabs were regrouped keep working. Where a whole
// old tab became one section, the hash opens that section.
const ADMIN_TAB_ALIASES: ReadonlyMap<string, { tab: AdminTabSlug; hash?: string }> = new Map([
  ['system', { tab: 'ai' }],
  ['ai-providers', { tab: 'ai' }],
  ['lopu', { tab: 'ai', hash: '#lopu-accounts' }],
  ['platform', { tab: 'environments' }],
  ['external-integrations', { tab: 'integrations' }],
  ['tiers', { tab: 'plans' }],
  ['ci-control', { tab: 'deploys' }],
  ['preview-retention', { tab: 'deploys', hash: '#preview-retention' }],
  ['deployment-profiles', { tab: 'deploys', hash: '#deployment-profiles' }],
  ['mongodb-connections', { tab: 'databases' }]
]);

export const adminTabIndex = (slug: string | null | undefined): number | null => {
  if (!slug) return 0;
  const current = ADMIN_TAB_ALIASES.get(slug)?.tab ?? slug;
  const index = ADMIN_TABS.findIndex((tab) => tab.slug === current);
  return index === -1 ? null : index;
};

export const adminTabPath = (index: number): string => {
  const tab = ADMIN_TABS[index] ?? ADMIN_TABS[0];
  return `/admin/${tab.slug}`;
};

/** Where an old address moved to, or null when the address is current. An explicit hash wins. */
export const adminMovedPath = (slug: string | null | undefined, hash = ''): string | null => {
  const moved = slug ? ADMIN_TAB_ALIASES.get(slug) : undefined;
  return moved ? `/admin/${moved.tab}${hash || moved.hash || ''}` : null;
};

// Sections with item pages under /admin/<section>/<item>. Moderation opens one
// flagged Thing for review; every other section ignores an item segment.
const ADMIN_ITEM_SECTIONS: ReadonlySet<string> = new Set<AdminTabSlug>(['moderation']);

export const adminTabHasItems = (slug: string | null | undefined): boolean => !!slug && ADMIN_ITEM_SECTIONS.has(slug);

export const adminModerationReviewPath = (thingId: string): string => `/admin/moderation/${encodeURIComponent(thingId)}`;
