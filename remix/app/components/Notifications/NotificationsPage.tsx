import React from 'react';
import { Box, Button, Center, Flex, Input, Select, Spinner, Text } from '@chakra-ui/react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { PageHeader, PageShell } from '~/components/Layout/PageShell';
import { LopuMarkdown } from '~/components/Lopu/LopuMarkdown';
import { useLopu } from '~/components/Lopu/useLopu';
import { clearLocalCache, readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { useApi } from '~/hooks/useApi';
import { useDebouncedSearchDraft } from '~/hooks/useDebouncedSearchDraft';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { workspaceStorageBinding, workspaceStorageIdentity, subscribeWorkspaceStorage } from '~/local-workspace/storageStatus.client';
import { deviceNotificationHistory, retryNotificationHistory, subscribeNotificationHistory } from '~/local-workspace/notifications.client';
import { NotificationPages } from '~/local-workspace/notificationPages';
import { notificationHistoryAccess, subscribeNotificationHistoryAccess } from '~/local-workspace/notificationHistoryAccess';
import { workspaceDatabase } from '~/local-workspace/runtime.client';
import { workspaceScopeKey } from '~/local-workspace/storage';
import { NOTIFICATION_CATEGORIES, NOTIFICATION_CATEGORY_META, isNotificationCategory, isNotificationType } from '~/schemas/registry';
import { NotificationRow } from './NotificationRow';
import { notificationRowFields } from './notificationRowFields';
import {
  NOTIFICATION_TYPES_BY_CATEGORY,
  NOTIFICATION_TYPE_META,
  deviceSyncStatus,
  hasActiveNotificationFilters,
  notificationFiltersToParams,
  notificationFiltersToQuery,
  notificationHistoryCacheKey,
  notificationHref,
  parseNotificationFilters,
  withNotificationCategory,
  withNotificationType,
  type NotificationFilters,
  type NotificationItem
} from './notificationCore';

// The /notifications page: every notification the viewer has received (the
// server retains history independently of delivery preferences), newest first,
// with the filter grammar in the URL so
// a view is bookmarkable and shareable between tabs: category chips
// (social / engagement / feed / system), a type dropdown, unread-only, free
// text search, and a from/to day window. Optimistic first paint: the
// unfiltered first page seeds synchronously from localStorage
// (workspace-scoped tt-notif-history cache, swept on logout) and reconciles in the
// background; a filter change keeps the current rows dimmed until the fresh
// page lands, so nothing ever flashes empty. Clicking a row marks it read
// optimistically and follows its click-through; "Mark all read" clears the
// bell badge too.

const PAGE_SIZE = 30;
const MUTED = 'var(--tt-muted, #9a9aa6)';
const CARD = 'var(--tt-card, #ffffff)';
const RADIUS = 'var(--tt-radius-lg, 16px)';

const inputStyles = {
  background: 'var(--tt-surface-alt, #f5f5f7)',
  borderRadius: 'var(--tt-radius-sm, 8px)'
} as const;

type HistoryPage = {
  at: number;
  items: NotificationItem[];
  total: number | null;
  unreadCount: number;
  bellUnreadCount: number;
  nextCursor: string | null;
  pendingCount: number;
  failedCount: number;
  cachedHistory?: boolean;
  retainedHistory?: boolean;
  savedAt?: number;
  queryKey?: string;
};

const EMPTY_PAGE: HistoryPage = { at: 0, items: [], total: null, unreadCount: 0, bellUnreadCount: 0, nextCursor: null, pendingCount: 0, failedCount: 0 };

const readCachedPage = (key: string, queryKey: string): HistoryPage | null => {
  const entry = readLocalCache<HistoryPage>(key);
  if (!entry || typeof entry.at !== 'number' || !Array.isArray(entry.items)) return null;
  return { ...EMPTY_PAGE, ...entry, cachedHistory: true, savedAt: entry.savedAt || entry.at, queryKey };
};

const toPage = (resp: any): HistoryPage => ({
  at: Date.now(),
  items: Array.isArray(resp?.notifications) ? resp.notifications : [],
  total: typeof resp?.total === 'number' ? resp.total : null,
  unreadCount: typeof resp?.historyUnreadCount === 'number' ? resp.historyUnreadCount : 0,
  bellUnreadCount: typeof resp?.unreadCount === 'number' ? resp.unreadCount : 0,
  nextCursor: typeof resp?.nextCursor === 'string' ? resp.nextCursor : null,
  pendingCount: resp?.pendingCount || 0, failedCount: resp?.failedCount || 0,
  cachedHistory: resp?.cachedHistory === true, retainedHistory: resp?.retainedHistory !== false, savedAt: resp?.savedAt
});

const dedupeById = (items: NotificationItem[]): NotificationItem[] => {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
};

// Builder Thingtime draws the viewer's notifications page (Shell/ShellPageHost.tsx,
// page `thingtime-notifications`) with the same parts; the desktop app keeps
// this native page. Load its module early when the cached style is Builder.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

const FieldLabel = (props: { children: React.ReactNode }) => (
  <Text fontSize="xs" fontWeight={600} color={MUTED} flexShrink={0}>
    {props.children}
  </Text>
);

const Chip = (props: { active: boolean; onClick: () => void; children: React.ReactNode; label?: string }) => (
  <Button size="xs" variant={props.active ? 'solid' : 'ghost'} aria-pressed={props.active} aria-label={props.label} onClick={props.onClick}>
    {props.children}
  </Button>
);

export const NotificationsPage = () => {
  const identity = React.useSyncExternalStore(subscribeWorkspaceStorage, workspaceStorageIdentity, () => '');
  const currentUser = useCurrentUser();
  const [params] = useSearchParams();
  const hasAccountWorkspace = workspaceStorageBinding()?.scope.kind === 'account';
  const account = hasAccountWorkspace && params.get('source') !== 'device';
  return <NotificationsHistory key={`${identity}:${account}`} account={account} hasAccountWorkspace={hasAccountWorkspace} canReadAccount={!!currentUser && !currentUser.temporary} />;
};

const NotificationsHistory = ({ account, hasAccountWorkspace, canReadAccount }: { account: boolean; hasAccountWorkspace: boolean; canReadAccount: boolean }) => {
  const user = useWorkspaceUser();
  const binding = workspaceStorageBinding();
  const api = useApi();
  const lopu = useLopu();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { mode: interfaceMode } = useNavVariant();
  const electron = useElectronDesktop();

  const filters = React.useMemo(() => parseNotificationFilters(searchParams), [searchParams]);
  const filtersKey = notificationFiltersToParams(filters).toString();
  const active = hasActiveNotificationFilters(filters);
  const cacheKey = binding ? notificationHistoryCacheKey(JSON.stringify([workspaceScopeKey(binding.scope), account ? 'account' : 'device'])) : null;
  const bellCacheKey = account && user ? `tt-notif-unread-${user.id}` : null;

  const mayReadCached = !account || (!!binding && notificationHistoryAccess(binding.scope).canReadCached());
  const [page, setPage] = React.useState<HistoryPage>(() => (mayReadCached && cacheKey && !active ? readCachedPage(cacheKey, filtersKey) : null) || EMPTY_PAGE);
  // a spinner only on a true cold start — nothing cached, nothing loaded yet
  const [loading, setLoading] = React.useState(!!user && page.items.length === 0);
  const [refreshing, setRefreshing] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [marking, setMarking] = React.useState(false);
  const [revision, setRevision] = React.useState(0);
  const [retrying, setRetrying] = React.useState(false);

  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watchedBinding = workspaceStorageBinding();
    const unsubscribe = watchedBinding ? subscribeNotificationHistory(watchedBinding.scope, () => {
      clearTimeout(timer);
      timer = setTimeout(() => setRevision(value => value + 1), 300);
    }) : () => {};
    const unwatchAccess = account && watchedBinding ? subscribeNotificationHistoryAccess(watchedBinding.scope, () => {
      if (notificationHistoryAccess(watchedBinding.scope).canReadCached()) return;
      seqRef.current++;
      setPage(EMPTY_PAGE);
      if (cacheKey) clearLocalCache(cacheKey);
      setLoading(false); setRefreshing(false); setLoadingMore(false);
      setError('Account history access changed. Retry a fresh account read.');
    }) : () => {};
    const failed = (event: Event) => {
      if ((event as CustomEvent).detail?.userId === user?.id) setError('A recent message could not be saved on this device. Check site storage permissions and available space.');
    };
    const reconnect = () => setRevision(value => value + 1);
    window.addEventListener('online', reconnect);
    window.addEventListener('thingtime:notification-save-failed', failed);
    return () => {
      clearTimeout(timer);
      unsubscribe(); unwatchAccess();
      window.removeEventListener('online', reconnect);
      window.removeEventListener('thingtime:notification-save-failed', failed);
    };
  }, [user?.id, binding?.identity, account, cacheKey]);

  const seqRef = React.useRef(0);
  const apiRef = React.useRef(api);
  apiRef.current = api;
  const listRef = React.useRef<(args: any) => Promise<any>>(() => Promise.reject(new Error('Workspace unavailable')));
  listRef.current = account ? async args => {
    if (!binding || binding.scope.kind !== 'account') throw new Error('Account workspace unavailable');
    const { savedOnly, ...query } = args;
    return new NotificationPages(workspaceDatabase(), binding.scope, binding.lease).read(query, () => api.v1.notifications.list(query), savedOnly === true || !canReadAccount);
  } : async args => {
    if (!binding) return Promise.reject(new Error('Workspace unavailable'));
    binding.lease.assertCurrent();
    return deviceNotificationHistory(binding.scope).list(args);
  };
  React.useEffect(() => () => { seqRef.current++; }, []);
  const pageRef = React.useRef(page);
  pageRef.current = page;

  const updateFilters = React.useCallback(
    (next: NotificationFilters) => {
      const params = notificationFiltersToParams(next);
      params.set('source', account ? 'account' : 'device');
      setSearchParams(params, { replace: true });
    },
    [setSearchParams, account]
  );

  // Preserve edits while an older local search commit is reaching the URL.
  const [qDraft, setQDraft] = useDebouncedSearchDraft('q', filters.q);

  // first page — per viewer + filter set; the unfiltered view seeds from cache
  React.useEffect(() => {
    const seq = ++seqRef.current;
    setLoadingMore(false);
    if (!user) {
      setPage(EMPTY_PAGE);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    const seeded = mayReadCached && cacheKey && !active ? readCachedPage(cacheKey, filtersKey) : null;
    if (pageRef.current.items.length === 0 && seeded) setPage(seeded);
    setLoading(!seeded && pageRef.current.items.length === 0);
    setRefreshing(true);
    setError(null);
    listRef.current({ history: 1, limit: PAGE_SIZE, withTotal: 1, ...notificationFiltersToQuery(filters) })
      .then((resp: any) => {
        if (seq !== seqRef.current) return;
        const next = { ...toPage(resp), queryKey: filtersKey };
        setPage(next);
        if (cacheKey && !active && (!account || (binding && notificationHistoryAccess(binding.scope).canReadCached()))) writeLocalCache(cacheKey, next);
        if (bellCacheKey) writeLocalCache(bellCacheKey, next.bellUnreadCount);
      })
      .catch((err: any) => {
        if (seq !== seqRef.current) return;
        if ([401, 403, 409].includes(err?.status) || (account && binding && !notificationHistoryAccess(binding.scope).canReadCached())) { setPage(EMPTY_PAGE); if (cacheKey) clearLocalCache(cacheKey); }
        setError(err?.error || err?.message || 'Could not load your notifications — try again in a moment.');
      })
      .finally(() => {
        if (seq !== seqRef.current) return;
        setLoading(false);
        setRefreshing(false);
      });
    // filtersKey is the URL-derived identity of `filters`; cache keys follow user.id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, filtersKey, revision, canReadAccount]);

  const previousQuery = page.items.length > 0 && page.queryKey !== filtersKey;

  const loadMore = async () => {
    if (!page.nextCursor || loadingMore || previousQuery) return;
    const seq = seqRef.current;
    setLoadingMore(true);
    try {
      const resp: any = await listRef.current({
        limit: PAGE_SIZE,
        history: 1,
        cursor: page.nextCursor,
        withTotal: 1,
        ...(account && page.cachedHistory ? { savedOnly: true } : {}),
        ...notificationFiltersToQuery(filters)
      });
      if (seq !== seqRef.current) return;
      const more = toPage(resp);
      setPage((prev) => {
        const next = { ...prev, items: dedupeById([...prev.items, ...more.items]), nextCursor: more.nextCursor, cachedHistory: prev.cachedHistory || more.cachedHistory };
        if (cacheKey && !active && (!account || (binding && notificationHistoryAccess(binding.scope).canReadCached()))) writeLocalCache(cacheKey, next);
        return next;
      });
    } catch (err: any) {
      if (seq !== seqRef.current) return;
      if ([401, 403, 409].includes(err?.status) || (account && binding && !notificationHistoryAccess(binding.scope).canReadCached())) { setPage(EMPTY_PAGE); if (cacheKey) clearLocalCache(cacheKey); }
      setError(err?.error || err?.message || 'Could not load older notifications. Retry to refresh this history.');
    } finally {
      if (seq === seqRef.current) setLoadingMore(false);
    }
  };

  const handleRowClick = (item: NotificationItem) => {
    if (account && !page.cachedHistory && !item.readAt) {
      const now = new Date().toISOString();
      setPage((prev) => ({
        ...prev,
        unreadCount: Math.max(0, prev.unreadCount - 1),
        items: prev.items.map((row) => (row.id === item.id ? { ...row, readAt: now } : row))
      }));
      apiRef.current.v1.notifications.markRead({ ids: [item.id] }).catch(() => {});
    }
    const href = notificationHref(item);
    if (href) navigate(href);
  };

  const handleMarkAllRead = async () => {
    if (marking) return;
    const previous = page;
    const now = new Date().toISOString();
    setMarking(true);
    setPage((prev) => ({ ...prev, unreadCount: 0, items: prev.items.map((row) => (row.readAt ? row : { ...row, readAt: now })) }));
    if (bellCacheKey) writeLocalCache(bellCacheKey, 0);
    try {
      await apiRef.current.v1.notifications.markRead({ all: true });
      lopu({ title: 'All caught up ✨', status: 'success', duration: 4000 });
    } catch (err: any) {
      setPage(previous);
      if (bellCacheKey) writeLocalCache(bellCacheKey, previous.bellUnreadCount);
      lopu({ title: 'Could not mark everything read 😔', description: err?.error, status: 'error', duration: 6000 });
    } finally {
      setMarking(false);
    }
  };

  const retrySavedMessages = async () => {
    if (!binding || retrying) return;
    setRetrying(true);
    try { await retryNotificationHistory(binding.scope); setRevision(value => value + 1); }
    catch { setError('Could not retry saved messages. Check your account and device storage, then retry.'); }
    finally { setRetrying(false); }
  };

  const resetFilters = () => {
    setQDraft('');
    setSearchParams(new URLSearchParams({ source: account ? 'account' : 'device' }), { replace: true });
  };

  // Reload the current view. The filters are unchanged, so the load keys on revision.
  const retry = () => setRevision((value) => value + 1);

  const today = new Date().toISOString().slice(0, 10);
  const hasUnread = account && !previousQuery && !page.cachedHistory && (page.unreadCount > 0 || page.items.some((row) => !row.readAt));

  // The native controls both layouts draw.
  const searchInput = (
    <Input
      size="sm"
      aria-label="Search notifications"
      placeholder="Search names, previews, action titles 🔍"
      value={qDraft}
      maxLength={100}
      onChange={(event) => setQDraft(event.target.value)}
      flex="1 1 220px"
      minWidth={0}
      {...inputStyles}
    />
  );
  const typeSelect = (
    <Select
      size="sm"
      aria-label="Type"
      value={filters.type}
      onChange={(event) => {
        const value = event.target.value;
        updateFilters(withNotificationType(filters, isNotificationType(value) ? value : 'all'));
      }}
      width="auto"
      maxWidth="100%"
      {...inputStyles}
    >
      <option value="all">All types</option>
      {NOTIFICATION_CATEGORIES.map((category) => (
        <optgroup key={category} label={NOTIFICATION_CATEGORY_META[category].label}>
          {NOTIFICATION_TYPES_BY_CATEGORY[category].map((type) => (
            <option key={type} value={type}>
              {NOTIFICATION_TYPE_META[type].emoji} {NOTIFICATION_TYPE_META[type].label}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
  const sinceInput = (
    <Input
      size="sm"
      type="date"
      aria-label="From day"
      value={filters.since}
      max={filters.until || today}
      onChange={(event) => updateFilters({ ...filters, since: event.target.value })}
      width="auto"
      {...inputStyles}
    />
  );
  const untilInput = (
    <Input
      size="sm"
      type="date"
      aria-label="To day"
      value={filters.until}
      min={filters.since || undefined}
      max={today}
      onChange={(event) => updateFilters({ ...filters, until: event.target.value })}
      width="auto"
      {...inputStyles}
    />
  );
  // A whole native row: only Builder pages saved before the row template use it.
  const renderRow = (id: string) => {
    const item = page.items.find((row) => row.id === id);
    return item ? <NotificationRow item={item} onClick={handleRowClick} /> : null;
  };
  // The Builder row template's rich-text body.
  const renderRowBody = (id: string) => {
    const text = page.items.find((row) => row.id === id)?.richText;
    return text ? <LopuMarkdown text={text} /> : null;
  };

  const renderNative = () => (
    <PageShell width={760}>
      <PageHeader
        eyebrow="Thingtime · everything that reached you 🔔"
        title="Notifications 🔔"
        subtitle={account ? "Your account's notifications, including social activity and system notes." : "Lopu messages saved in this workspace on this device. Search them even when you are offline."}
        after={
          <Button size="xs" variant="outline" onClick={() => navigate('/settings')}>
            Settings ⚙️
          </Button>
        }
      />

      {user ? (
        <>
          <Flex role="group" aria-label="History source" gap={2} flexWrap="wrap">
            <Button size="sm" aria-pressed={!account} variant={!account ? 'solid' : 'outline'} onClick={() => setSearchParams({ source: 'device' })}>On this device</Button>
            {hasAccountWorkspace && <Button size="sm" aria-pressed={account} variant={account ? 'solid' : 'outline'} onClick={() => setSearchParams({ source: 'account' })}>Account history</Button>}
          </Flex>
          {!account && <Text fontSize="xs" color={MUTED} role="status">
            {user?.localOnly ? 'Anonymous messages stay on this device and never sync to an account.' : deviceSyncStatus(page.pendingCount, page.failedCount)}
          </Text>}
          {!account && !user.localOnly && (page.pendingCount > 0 || page.failedCount > 0) && <Button size="sm" alignSelf="flex-start" onClick={retrySavedMessages} isLoading={retrying}>Retry account sync</Button>}
          {account && page.cachedHistory && <Text role="status" fontSize="sm" color={MUTED}>Showing previously downloaded account history{page.savedAt ? ` from ${new Date(page.savedAt).toLocaleString()}` : ''}. New activity requires a connection. <Button size="sm" variant="link" onClick={() => setRevision(value => value + 1)} isDisabled={refreshing}>Retry</Button></Text>}
          {account && page.retainedHistory === false && <Text role="status" fontSize="sm" color={MUTED}>Account history loaded, but could not be saved for offline use. Check device storage.</Text>}
          {/* filters — the URL is the source of truth */}
          <Flex data-lopu-launcher-clearance flexDirection="column" rowGap={3} background={CARD} border={BORDER} borderRadius={RADIUS} padding={[3, 4]}>
            <Flex role="group" aria-label="Category" columnGap={1} rowGap={1} flexWrap="wrap">
              <Chip active={filters.category === 'all'} onClick={() => updateFilters(withNotificationCategory(filters, 'all'))}>
                All
              </Chip>
              {NOTIFICATION_CATEGORIES.map((category) => (
                <Chip
                  key={category}
                  active={filters.category === category}
                  onClick={() => updateFilters(withNotificationCategory(filters, category))}
                  label={`${NOTIFICATION_CATEGORY_META[category].label} — ${NOTIFICATION_CATEGORY_META[category].hint}`}
                >
                  {NOTIFICATION_CATEGORY_META[category].emoji} {NOTIFICATION_CATEGORY_META[category].label}
                </Chip>
              ))}
            </Flex>

            <Flex columnGap={2} rowGap={2} flexWrap="wrap" alignItems="center">
              {searchInput}
              {typeSelect}
              <Button
                size="sm"
                variant={filters.unread ? 'solid' : 'outline'}
                aria-pressed={filters.unread}
                onClick={() => updateFilters({ ...filters, unread: !filters.unread })}
              >
                Unread only
              </Button>
            </Flex>

            <Flex columnGap={2} rowGap={2} flexWrap="wrap" alignItems="center">
              <FieldLabel>From</FieldLabel>
              {sinceInput}
              <FieldLabel>To</FieldLabel>
              {untilInput}
              {active && (
                <Button size="xs" variant="ghost" onClick={resetFilters}>
                  Reset filters ✕
                </Button>
              )}
            </Flex>
          </Flex>

          {previousQuery && <Text role="status" fontSize="sm" color={MUTED}>Showing results from your previous filters while this query loads. If it fails, retry or change the filters.</Text>}

          {/* summary + bulk action */}
          <Flex alignItems="center" columnGap={2} rowGap={1} flexWrap="wrap" paddingX={1}>
            <Text fontSize="xs" color={MUTED} aria-live="polite">
              {page.total === null
                ? loading
                  ? 'Loading…'
                  : `${page.items.length} shown`
                : `${page.total.toLocaleString()} ${page.total === 1 ? 'notification' : 'notifications'}${previousQuery ? ' from previous filters' : active ? ' match' : ''}`}
              {' · '}
              {page.unreadCount.toLocaleString()} unread
            </Text>
            <Box flex={1} />
            <Button size="xs" variant="outline" isLoading={marking} isDisabled={!hasUnread} onClick={handleMarkAllRead}>
              Mark all read ✓
            </Button>
          </Flex>

          {/* the list */}
          <Flex
            flexDirection="column"
            background={CARD}
            borderRadius={RADIUS}
            padding={2}
            opacity={refreshing && !loading ? 0.6 : 1}
            transition="opacity 160ms ease"
            aria-busy={refreshing || loading}
          >
            {error && (
              <Flex alignItems="center" columnGap={2} paddingX={2} paddingY={2} flexWrap="wrap">
                <Text fontSize="xs" color="var(--tt-danger, #d6455a)">
                  {error}
                </Text>
                <Button size="xs" variant="outline" onClick={() => setRevision(value => value + 1)}>
                  Retry
                </Button>
              </Flex>
            )}

            {loading && (
              <Center paddingY={10}>
                <Spinner size="sm" color={MUTED} />
              </Center>
            )}

            {!loading && !error && page.items.length === 0 && (
              <Flex flexDirection="column" alignItems="center" rowGap={1} paddingY={12}>
                <Text fontSize="2xl" lineHeight="1">
                  {active ? '🔍' : '🕊️'}
                </Text>
                <Text fontSize="sm" fontWeight={600} color="var(--tt-ink, #16161a)">
                  {active ? 'Nothing matches these filters' : 'All quiet — nothing here yet'}
                </Text>
                <Text fontSize="xs" color={MUTED} textAlign="center" paddingX={6}>
                  {active ? 'Loosen a filter or clear them all.' : account ? 'Follows, comments, reactions, mentions, and your action runs will collect here.' : 'Messages shown by Lopu will collect here.'}
                </Text>
                {active && (
                  <Button size="xs" variant="outline" marginTop={2} onClick={resetFilters}>
                    Clear filters
                  </Button>
                )}
              </Flex>
            )}

            {page.items.map((item) => (
              <NotificationRow key={item.id} item={item} onClick={handleRowClick} />
            ))}

            {page.nextCursor && !loading && !previousQuery && (
              <Center paddingTop={2} paddingBottom={1}>
                <Button size="sm" variant="outline" isLoading={loadingMore} isDisabled={refreshing} onClick={loadMore}>
                  {account && page.cachedHistory ? 'Load saved older notifications' : 'Load older'}
                </Button>
              </Center>
            )}
          </Flex>

          <Text fontSize="10px" color={MUTED} paddingX={1}>
            {account ? 'Your history is saved even when push or email is off. Delivery settings never hide or delete these records.' : 'Device history uses browser storage. Clearing site data removes these local copies.'}
          </Text>
        </>
      ) : (
        // signed-out quiet state — notifications are personal by construction
        <Flex
          flexDirection="column"
          alignItems="center"
          rowGap={2}
          paddingY={14}
          borderRadius={RADIUS}
          background={CARD}
        >
          <Text fontSize="2xl" lineHeight="1">
            🔔
          </Text>
          <Text fontSize="sm" fontWeight={600} color="var(--tt-ink, #16161a)">
            Your notification history lives here
          </Text>
          <Text fontSize="sm" color={MUTED} textAlign="center" paddingX={6}>
            <Link to="/login">
              <Text as="span" color="var(--tt-accent, #7c5cff)" fontWeight={600} _hover={{ textDecoration: 'underline' }}>
                Log in
              </Text>
            </Link>{' '}
            to see everything that has reached you.
          </Text>
        </Flex>
      )}
    </PageShell>
  );

  if (interfaceMode !== 'builder' || electron) return renderNative();

  // Builder Thingtime: the same parts in the viewer's notifications page. Until
  // its module arrives the native layout shows, so the page is never empty.
  const summaryCount =
    page.total === null
      ? loading
        ? 'Loading…'
        : `${page.items.length} shown`
      : `${page.total.toLocaleString()} ${page.total === 1 ? 'notification' : 'notifications'}${active ? ' match' : ''}`;
  const notificationsPage: ShellNotificationsPageScope = {
    signedIn: !!user,
    categories: NOTIFICATION_CATEGORIES.map((category) => {
      const meta = NOTIFICATION_CATEGORY_META[category];
      return { id: category, label: `${meta.emoji} ${meta.label}`, title: `${meta.label} — ${meta.hint}`, active: filters.category === category };
    }),
    allCategories: filters.category === 'all',
    unreadOnly: filters.unread,
    filtered: active,
    summary: `${summaryCount} · ${page.unreadCount.toLocaleString()} unread`,
    marking,
    allRead: !hasUnread,
    busy: refreshing || loading,
    dimmed: refreshing && !loading,
    loading,
    error: { visible: !!error, text: error || '' },
    empty: {
      visible: !loading && !error && page.items.length === 0,
      icon: active ? '🔍' : '🕊️',
      title: active ? 'Nothing matches these filters' : 'All quiet — nothing here yet',
      text: active ? 'Loosen a filter or clear them all.' : 'Follows, comments, reactions, mentions, and your action runs will collect here.'
    },
    rows: page.items.map(notificationRowFields),
    more: { visible: !!page.nextCursor && !loading, busy: loadingMore },
    has: { search: true, type: true, since: true, until: true }
  };
  return (
    <React.Suspense fallback={renderNative()}>
      <ShellPageHost
        page="notifications"
        scope={{ notificationsPage }}
        parts={{ 'notifications-search': searchInput, 'notifications-type': typeSelect, 'notifications-since': sinceInput, 'notifications-until': untilInput }}
        keyedParts={{ 'notifications-row': renderRow, 'notifications-row-body': renderRowBody }}
        handlers={{
          'notifications.category': ({ input }) => {
            const category = input.category;
            if (category === 'all' || isNotificationCategory(category)) updateFilters(withNotificationCategory(filters, category));
          },
          'notifications.unread': () => updateFilters({ ...filters, unread: !filters.unread }),
          'notifications.reset': resetFilters,
          'notifications.read-all': () => {
            if (hasUnread) void handleMarkAllRead();
          },
          'notifications.retry': retry,
          'notifications.more': () => void loadMore(),
          'notifications.open': ({ input }) => {
            const item = page.items.find((row) => row.id === input.id);
            if (item) handleRowClick(item);
          },
          'notifications.settings': () => navigate('/settings'),
          'notifications.login': () => navigate('/login')
        }}
      />
    </React.Suspense>
  );
};

// exported for the bell's "See all" deep link so the two agree on the grammar
export const notificationsHistoryPath = (filters?: Partial<NotificationFilters>): string => {
  if (!filters) return '/notifications';
  const params = notificationFiltersToParams({
    category: isNotificationCategory(filters.category) ? filters.category : 'all',
    type: isNotificationType(filters.type) ? filters.type : 'all',
    unread: !!filters.unread,
    q: filters.q || '',
    since: filters.since || '',
    until: filters.until || ''
  });
  const qs = params.toString();
  return qs ? `/notifications?${qs}` : '/notifications';
};
