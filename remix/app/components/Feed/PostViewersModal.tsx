import React from 'react';
import {
  Avatar,
  Box,
  Button,
  Flex,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Spinner,
  Text,
  Tooltip
} from '@chakra-ui/react';
import { Link } from 'react-router';
import { EyeOff } from 'lucide-react';

import { NameWithBadges } from '~/components/Badges/UserBadges';
import { badgeUserId } from '~/components/Badges/userBadgesCore';
import { useApi } from '~/hooks/useApi';
import { DRAWER_MODAL_OVERLAY_Z, DRAWER_MODAL_Z } from '~/components/Nav/Drawer/useDrawer';
import { getUserDisplayName, getUserIdentityDetail } from '~/utils/userIdentity';
import { timeAgo } from './feedTypes';

// Who viewed my post 👀 — the author-only breakdown behind a post's eye count
// (GET /api/v1/things/views). One row per signed-in viewer who reports views
// normally, with how many times they viewed it; everyone anonymous (logged
// out, or who chose anonymous / don't-report in Settings → Profile →
// Privacy) only appears as a total.
//
// Loading follows the house rules: a reopened list paints instantly from a
// per-session, per-account memory cache and refreshes in the background
// behind ONE inline indicator; a failed load shows one inline error with
// Retry and never discards rows already on screen. Nothing is persisted to
// disk — the list names real people.

export type ViewerSort = 'recent' | 'views';

type ViewerRow = {
  user: { id: string; username: string; displayName: string | null; avatarUrl: string | null; temporary?: boolean };
  impressions: number;
  dwellMs: number;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
};

type ViewersSummary = {
  viewCount: number;
  impressions: number;
  totalDwellMs: number;
  identified: { viewers: number; impressions: number };
  anonymous: { viewers: number; impressions: number };
};

type ViewersState = { summary: ViewersSummary | null; viewers: ViewerRow[]; nextCursor: string | null };

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const BORDER = '1px solid var(--tt-border-light, #f0f0f2)';
const ACCENT = 'var(--tt-accent, #7c5cff)';

const SORTS: Array<{ id: ViewerSort; label: string }> = [
  { id: 'recent', label: 'Recent' },
  { id: 'views', label: 'Most views' }
];

/** A viewer's name, linked to their profile unless their account is temporary, with their badges. */
export const ViewerName = ({ user, onNavigate }: { user: ViewerRow['user']; onNavigate: () => void }) => {
  const text = { fontSize: 'sm', fontWeight: 600, color: INK, noOfLines: 1, wordBreak: 'break-all' } as const;
  const name = getUserDisplayName(user);
  return (
    <NameWithBadges userId={badgeUserId(user)} size="xs">
      {user.temporary ? (
        <Text {...text}>{name}</Text>
      ) : (
        <Text as={Link} to={`/profile/${user.username}`} onClick={onNavigate} {...text} _hover={{ textDecoration: 'underline' }}>
          {name}
        </Text>
      )}
    </NameWithBadges>
  );
};

// per-session memory cache: account | post | sort → last loaded list
const CACHE_MAX = 40;
const viewersCache = new Map<string, ViewersState>();
const cacheKey = (accountId: string, postId: string, sort: ViewerSort) => `${accountId}|${postId}|${sort}`;
const rememberViewers = (key: string, state: ViewersState) => {
  viewersCache.delete(key);
  viewersCache.set(key, state);
  while (viewersCache.size > CACHE_MAX) {
    const oldest = viewersCache.keys().next().value;
    if (oldest === undefined) break;
    viewersCache.delete(oldest);
  }
};
// drop everything cached for other accounts the moment the account changes
const forgetOtherAccounts = (accountId: string) => {
  for (const key of Array.from(viewersCache.keys())) if (!key.startsWith(`${accountId}|`)) viewersCache.delete(key);
};

const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

export const formatViewDwell = (ms: number): string => {
  if (ms < 1000) return `${Math.round(ms / 100) / 10}s`;
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m ${Math.round((ms % 60_000) / 1000)}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

const fullDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'unknown');

export const PostViewersModal = ({
  isOpen,
  onClose,
  postId,
  accountId
}: {
  isOpen: boolean;
  onClose: () => void;
  postId: string;
  accountId: string;
}) => {
  const api = useApi();
  // useApi() is a fresh object each render; the fetcher itself is stable, but
  // a ref keeps the load effect from depending on either identity
  const fetchViewersRef = React.useRef(api.v1.things.viewers);
  fetchViewersRef.current = api.v1.things.viewers;
  const [sort, setSort] = React.useState<ViewerSort>('recent');
  const key = cacheKey(accountId, postId, sort);
  const [state, setState] = React.useState<ViewersState | null>(() => viewersCache.get(key) || null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<{ message: string; op: 'load' | 'more' } | null>(null);
  // every request is fenced by this generation: a reply for an older post,
  // sort, account or reopen can never overwrite what is on screen now
  const generationRef = React.useRef(0);
  const invalidateRequests = React.useCallback(() => {
    generationRef.current += 1;
  }, []);

  const load = React.useCallback(async () => {
    const generation = ++generationRef.current;
    setLoading(true);
    setError(null);
    try {
      const resp: any = await fetchViewersRef.current({ postId, sort });
      if (generation !== generationRef.current) return;
      if (!resp?.ok) throw new Error(resp?.error || 'Could not load viewers');
      const next: ViewersState = { summary: resp.summary || null, viewers: resp.viewers || [], nextCursor: resp.nextCursor || null };
      rememberViewers(key, next);
      setState(next);
    } catch (err: any) {
      if (generation !== generationRef.current) return;
      setError({ message: err?.error || err?.message || 'Could not load viewers', op: 'load' });
    } finally {
      if (generation === generationRef.current) setLoading(false);
    }
  }, [key, postId, sort]);

  // open / switch post, sort or account: paint the cached list, then refresh
  React.useEffect(() => {
    if (!isOpen) return;
    forgetOtherAccounts(accountId);
    setState(viewersCache.get(key) || null);
    setLoadingMore(false);
    void load();
    return invalidateRequests;
  }, [isOpen, key, accountId, load, invalidateRequests]);

  const loadMore = async () => {
    if (!state?.nextCursor || loadingMore) return;
    const generation = generationRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const resp: any = await fetchViewersRef.current({ postId, sort, cursor: state.nextCursor });
      if (generation !== generationRef.current) return;
      if (!resp?.ok) throw new Error(resp?.error || 'Could not load more viewers');
      setState((prev) => {
        if (!prev) return prev;
        // rows can move between pages while views arrive: keep one per person
        const seen = new Set(prev.viewers.map((row) => row.user.id));
        const merged: ViewersState = {
          summary: prev.summary,
          viewers: [...prev.viewers, ...((resp.viewers || []) as ViewerRow[]).filter((row) => !seen.has(row.user.id))],
          nextCursor: resp.nextCursor || null
        };
        rememberViewers(key, merged);
        return merged;
      });
    } catch (err: any) {
      if (generation !== generationRef.current) return;
      setError({ message: err?.error || err?.message || 'Could not load more viewers', op: 'more' });
    } finally {
      if (generation === generationRef.current) setLoadingMore(false);
    }
  };

  const summary = state?.summary || null;
  const avgDwell = summary && summary.viewCount ? summary.totalDwellMs / summary.viewCount : 0;
  const loaded = state !== null;
  const empty = loaded && !state.viewers.length && !(summary?.anonymous.viewers || 0);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md" scrollBehavior="inside">
      <ModalOverlay zIndex={DRAWER_MODAL_OVERLAY_Z} />
      <ModalContent containerProps={{ zIndex: DRAWER_MODAL_Z }} borderRadius="var(--tt-radius-md, 12px)" marginX={3}>
        <ModalHeader fontSize="md" paddingRight={12}>
          <Flex alignItems="center" columnGap={2}>
            <Text as="span">Who viewed this 👀</Text>
            {/* the ONE inline indicator for this panel's loads */}
            {(loading || loadingMore) && <Spinner size="xs" color={MUTED} speed="0.8s" aria-label="Loading viewers" role="status" />}
          </Flex>
          <Text fontSize="xs" fontWeight={400} color={MUTED} marginTop={1}>
            Only you can see this list.
          </Text>
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody paddingBottom={5}>
          <Flex flexDirection="column" rowGap={3} aria-busy={loading || loadingMore}>
            {/* totals: reserved even on a cold start so nothing jumps */}
            <Flex
              flexWrap="wrap"
              columnGap={4}
              rowGap={1}
              minHeight="20px"
              fontSize="sm"
              color={TEXT}
              data-testid="post-viewers-summary"
            >
              {summary && (
                <>
                  <Text as="span">
                    <Text as="b" color={INK}>
                      {plural(summary.viewCount, 'viewer', 'viewers')}
                    </Text>
                  </Text>
                  <Text as="span">{plural(summary.impressions, 'view', 'views')}</Text>
                  <Text as="span">avg {formatViewDwell(avgDwell)} on screen</Text>
                </>
              )}
            </Flex>

            {/* sort */}
            <Flex columnGap={2} role="group" aria-label="Sort viewers">
              {SORTS.map((option) => (
                <Button
                  key={option.id}
                  size="xs"
                  borderRadius="999px"
                  variant={sort === option.id ? 'solid' : 'outline'}
                  aria-pressed={sort === option.id}
                  onClick={() => setSort(option.id)}
                >
                  {option.label}
                </Button>
              ))}
            </Flex>

            {error && (
              <Flex
                alignItems="center"
                justifyContent="space-between"
                columnGap={3}
                padding={2}
                borderRadius="8px"
                background="var(--tt-surface-alt, #f5f5f7)"
                fontSize="sm"
                role="alert"
              >
                <Text color={TEXT} minWidth={0}>
                  {error.message}
                </Text>
                <Button size="xs" variant="outline" onClick={() => void (error.op === 'more' ? loadMore() : load())}>
                  Retry
                </Button>
              </Flex>
            )}

            {/* named viewers */}
            <Flex as="ul" flexDirection="column" listStyleType="none" margin={0} padding={0} data-testid="post-viewers-list">
              {(state?.viewers || []).map((row) => {
                const name = getUserDisplayName(row.user);
                return (
                  <Flex
                    as="li"
                    key={row.user.id}
                    alignItems="center"
                    columnGap={3}
                    paddingY={2}
                    borderBottom={BORDER}
                    minWidth={0}
                    data-testid="post-viewer-row"
                  >
                    <Avatar size="sm" name={name} src={row.user.avatarUrl || undefined} flexShrink={0} />
                    <Flex flexDirection="column" minWidth={0} flex={1}>
                      <ViewerName user={row.user} onNavigate={onClose} />
                      <Text fontSize="xs" color={MUTED} noOfLines={1}>
                        {getUserIdentityDetail(row.user)}
                        {row.lastViewedAt ? ` · last viewed ${timeAgo(row.lastViewedAt)}` : ''}
                      </Text>
                    </Flex>
                    <Tooltip
                      hasArrow
                      fontSize="xs"
                      borderRadius="8px"
                      label={`First viewed ${fullDate(row.firstViewedAt)} · last viewed ${fullDate(row.lastViewedAt)} · ${formatViewDwell(row.dwellMs)} on screen`}
                    >
                      <Text
                        as="span"
                        tabIndex={0}
                        flexShrink={0}
                        fontSize="sm"
                        fontWeight={600}
                        color={row.impressions > 1 ? ACCENT : TEXT}
                        aria-label={`${name} viewed ${plural(row.impressions, 'time', 'times')}`}
                      >
                        {plural(row.impressions, 'view', 'views')}
                      </Text>
                    </Tooltip>
                  </Flex>
                );
              })}
            </Flex>

            {state?.nextCursor && (
              <Button size="sm" variant="ghost" alignSelf="center" isDisabled={loadingMore} onClick={() => void loadMore()}>
                Show more
              </Button>
            )}

            {/* everyone anonymous, as one total */}
            {summary && summary.anonymous.viewers > 0 && (
              <Flex alignItems="center" columnGap={3} paddingY={2} color={TEXT} data-testid="post-viewers-anonymous">
                <Flex
                  width="32px"
                  height="32px"
                  borderRadius="999px"
                  alignItems="center"
                  justifyContent="center"
                  background="var(--tt-surface-hover, #ececee)"
                  flexShrink={0}
                >
                  <EyeOff size={16} />
                </Flex>
                <Flex flexDirection="column" minWidth={0} flex={1}>
                  <Text fontSize="sm" fontWeight={600} color={INK}>
                    {plural(summary.anonymous.viewers, 'anonymous viewer', 'anonymous viewers')}
                  </Text>
                  <Text fontSize="xs" color={MUTED}>
                    Logged-out visitors and people who view anonymously
                  </Text>
                </Flex>
                <Text as="span" flexShrink={0} fontSize="sm" fontWeight={600}>
                  {plural(summary.anonymous.impressions, 'view', 'views')}
                </Text>
              </Flex>
            )}

            {empty && !loading && !error && (
              <Box paddingY={4} textAlign="center" fontSize="sm" color={MUTED}>
                Nobody has viewed this post yet.
              </Box>
            )}
          </Flex>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};
