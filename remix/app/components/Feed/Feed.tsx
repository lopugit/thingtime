import { LOCAL_WORKSPACE_CHANGED, workspaceIdentityKey } from '~/local-workspace/runtime.client';
import React from 'react';
import { Box, Button, Flex, Input, Text } from '@chakra-ui/react';
import { useNavigate, useSearchParams } from 'react-router';

import { useApi } from '~/hooks/useApi';
import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { FeedShortcutsContext, useFeedShortcuts } from '~/hooks/useFeedShortcuts';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { useLopu } from '~/components/Lopu/useLopu';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import type { ShellCommandHandlers } from '~/components/Shell/shellCommands';
import type { ShellFeedScope } from '~/components/Shell/shellScope';
import { isElectronDesktop } from '~/utils/electronBridge';
import { RAINBOW, RAINBOW_TEXT } from '~/theme/rainbow';
import { AdvancedFilters, advancedSearchBody, searchResponsePosts, useAdvancedFilters } from './AdvancedFilters';
import type { GeoLocation } from '~/schemas/geo';
import { defaultAlgorithm, isDefaultAlgorithm } from './defaultAlgorithms';
import { AlgorithmMenu } from './AlgorithmMenu';
import { FeedFilters } from './FeedFilters';
import { FeedShortcutsHelp } from './FeedShortcutsHelp';
import { MemoriesCard } from './MemoriesCard';
import { PostComposer } from './PostComposer';
import { PostList, PostRow, SkeletonCard, useLoadMoreSentinel } from './PostList';
import { useFeedEngagement } from './useFeedEngagement';
import { useViewTracking } from './useViewTracking';
import { mergeReactionOverlays } from './reactionOverlay';
import { appendPostsDeduped, FEED_SCOPE_CACHE_KEY, feedScopeOf } from './feedTypes';
import type { EngagementEvent, FeedFiltersState, FeedScope, PostChange, PublicPost } from './feedTypes';

// The /feed page: composer + algorithm picker + the "🪐 My subspaces" scope
// chip + filters over an infinite post column. Guest-visible (public posts
// only); engagement telemetry from useFeedEngagement trains whichever
// algorithm is active as you scroll. Filters ▸ Advanced swaps the pager onto
// the structured search API while keeping the same PostList rendering and
// simple-filter narrowing (the scope chip rests while it is applied — search
// has no subspace scope).
//
// In Builder Thingtime the same parts draw in the viewer's feed page
// (Shell/ShellPageHost.tsx, schemas/thingtimeApp/feedPageComponent.ts): the
// paging, refresh and optimistic posts below stay here, and each post is the
// native PostRow (PostCard) in its own slot.

const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

const EMPTY_FILTERS: FeedFiltersState = { types: [], circles: [], from: null, to: null };

const INK = 'var(--tt-ink, #16161a)';
const MUTED = 'var(--tt-muted, #9a9aa6)';

// the persisted scope choice (sync localCache tier — paints on first render)
const readCachedScope = (loggedIn: boolean): FeedScope => feedScopeOf(readLocalCache<string>(FEED_SCOPE_CACHE_KEY), loggedIn);

const PAGE_SIZE = 20;

export const FeedPage = () => {
  const navigate = useNavigate();
  const api = useApi();
  const user = useCurrentUser();
  const workspaceUser = useWorkspaceUser();
  const localIdentity = workspaceIdentityKey();
  const lopu = useLopu();
  const { mode: interfaceMode } = useNavVariant();
  const electron = useElectronDesktop();

  const [searchParams, setSearchParams] = useSearchParams();
  const deviceOnly = searchParams.get('device') === '1';
  const [near, setNear] = React.useState<GeoLocation | null>(null);
  const [locating, setLocating] = React.useState(false);
  const sortParam = searchParams.get('sort');
  React.useEffect(() => { if (isDefaultAlgorithm(sortParam)) setAlgorithmId(sortParam); }, [sortParam]);
  const [localTag, setLocalTag] = React.useState(() => readLocalCache<string>('tt-feed-local-tag') || '');
  const [filters, setFilters] = React.useState<FeedFiltersState>(EMPTY_FILTERS);
  const [algorithmId, setAlgorithmId] = React.useState<string | null>(isDefaultAlgorithm(searchParams.get('sort')) ? searchParams.get('sort') : user?.activeFeedAlgorithmId ?? null);
  // "🪐 My subspaces": only posts from the viewer's ACTIVE subspaces (server-
  // side scope=subspaces). Seeded from the sync cache so the chip and the
  // first fetch agree on the very first render; guests always read all.
  const [scope, setScope] = React.useState<FeedScope>(() => readCachedScope(!!user));

  // advanced search: the panel edits a draft; Apply snapshots it into
  // `applied` (null = normal feed), which the pager keys off
  const advancedFilters = useAdvancedFilters();
  const appliedAdvanced = advancedFilters.applied;

  const [posts, setPosts] = React.useState<PublicPost[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [ranked, setRanked] = React.useState(false);
  const [deviceCoverage, setDeviceCoverage] = React.useState(false);
  const [localTrainingError, setLocalTrainingError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!workspaceUser || isDefaultAlgorithm(searchParams.get('sort'))) return;
    let cancelled = false, sequence = 0;
    const identity = workspaceIdentityKey();
    const read = () => {
      const ticket = ++sequence;
      api.v1.algorithms.list().then((result: any) => { if (!cancelled && ticket === sequence && identity === workspaceIdentityKey()) setAlgorithmId(result.activeAlgorithmId); }).catch(() => {});
    };
    read(); window.addEventListener(LOCAL_WORKSPACE_CHANGED, read);
    return () => { cancelled = true; window.removeEventListener(LOCAL_WORKSPACE_CHANGED, read); };
    // The captured API is scoped to this workspace; cancel on identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceUser?.id, workspaceUser?.localOnly, localIdentity, sortParam]);


  // login/logout swaps the viewer — re-seed the algorithm from their profile
  // and the scope from the cache (a logout drops back to all: a guest has no
  // subspaces to scope to)
  const lastUserIdRef = React.useRef<string | null>(user?.id ?? null);
  React.useEffect(() => {
    const userId = user?.id ?? null;
    if (lastUserIdRef.current === userId) return;
    lastUserIdRef.current = userId;
    setAlgorithmId(isDefaultAlgorithm(sortParam) ? sortParam : user?.activeFeedAlgorithmId ?? null);
    setScope(readCachedScope(!!userId));
    setNear(null);
  }, [user?.id, user?.activeFeedAlgorithmId, sortParam]);

  const { observeCard, recordEvent, sessionEventCount, getSessionEvents } = useFeedEngagement({
    activeAlgorithmId: isDefaultAlgorithm(algorithmId) ? null : algorithmId
  });

  // both URL-param features below — ?algorithm= branch invitations and ?tag=
  // topic feeds — read and clear through this one hook instance
  // "try my feed brain 🧠" (claude-todo/10): /feed?algorithm=<shareId> shows a
  // branch invitation. The preview endpoint only resolves explicitly shared
  // algorithms and never returns weights — branching copies them into the
  // visitor's OWN private algorithm.
  const sharedAlgorithmParam = searchParams.get('algorithm');
  const getSharedAlgorithm = api.v1.algorithms.getShared;
  const [sharedPreview, setSharedPreview] = React.useState<{
    id: string;
    name: string;
    emoji: string;
    eventCount: number;
    ownerUsername: string | null;
  } | null>(null);
  const [branchingShared, setBranchingShared] = React.useState(false);

  React.useEffect(() => {
    if (!sharedAlgorithmParam) {
      setSharedPreview(null);
      return;
    }
    let cancelled = false;
    getSharedAlgorithm({ id: sharedAlgorithmParam })
      .then((resp: any) => {
        if (cancelled) return;
        setSharedPreview(resp?.ok && resp?.algorithm ? resp.algorithm : null);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setSharedPreview(null);
        // getJson REJECTS on a non-2xx, so the revoked/unknown/private link —
        // the one case worth explaining — arrives here as a 404, never as a
        // resolved { ok: false } body. Stay quiet on anything else: a transient
        // network blip must not accuse the owner of unsharing.
        if (err?.status === 404) {
          lopuRef.current({
            title: 'That feed brain is no longer shared 🌫️',
            description: 'The link may have been turned off by its owner.',
            status: 'info'
          });
          return;
        }
        // 429 is the other knowable state, and it is the one this feature
        // invites: the preview limiter keys off the hashed IP, so a link that
        // actually travels can throttle visitors who merely share an egress
        // (office NAT, carrier CGNAT) without any of them doing anything wrong.
        // Silence would read as "this link is broken" — say it's temporary, and
        // don't imply the owner unshared. Retry-After is already on the 429, so
        // ThingtimeApiError.retryAfterSeconds carries the real wait.
        if (err?.status === 429) {
          const retryAfterSeconds = err?.retryAfterSeconds;
          lopuRef.current({
            title: 'Too many feed-brain lookups from your network 🌸',
            description:
              typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0
                ? `The link still works — reload in about ${retryAfterSeconds} seconds.`
                : 'The link still works — reload in a moment.',
            status: 'info'
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sharedAlgorithmParam, getSharedAlgorithm]);

  const clearSharedParam = React.useCallback(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('algorithm');
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  const handleBranchShared = React.useCallback(async () => {
    if (!sharedPreview) return;
    if (!user) {
      lopuRef.current({
        title: 'Log in to branch this feed brain 🗝️',
        description: 'Your copy starts with the same taste and trains privately as you scroll.',
        status: 'info',
        link: { label: 'Log in 🗝️', href: '/login' }
      });
      return;
    }
    setBranchingShared(true);
    try {
      const created: any = await api.v1.algorithms.create({
        name: sharedPreview.name,
        emoji: sharedPreview.emoji,
        branchFrom: sharedPreview.id
      });
      if (!created?.algorithm) throw created;
      // The copy exists from here on. Activation is a second call that can fail
      // on its own, so retire the invitation either way — reporting "Branch
      // failed" for a branch that landed would invite a retry that silently
      // creates a duplicate algorithm.
      setSharedPreview(null);
      clearSharedParam();
      let activated = true;
      try {
        await api.v1.algorithms.setActive({ algorithmId: created.algorithm.id });
        setAlgorithmId(created.algorithm.id);
      } catch {
        activated = false;
      }
      lopuRef.current({
        title: `Branched "${created.algorithm.name}" ${created.algorithm.emoji} 🌿`,
        description: activated
          ? 'It is now your active algorithm — it trains as you scroll and is yours alone.'
          : 'Your copy is saved and yours alone — activate it from Settings ▸ Algorithms.',
        status: activated ? 'success' : 'info',
        duration: 8000
      });
    } catch (err: any) {
      lopuRef.current({
        title: 'Branch failed 😔',
        description: err?.error || 'Please try again in a moment.',
        status: 'error'
      });
    } finally {
      setBranchingShared(false);
    }
  }, [sharedPreview, user, api.v1.algorithms, clearSharedParam]);

  // pager machinery — a sequence guard drops stale responses when the
  // filters/algorithm change mid-flight
  const requestSeqRef = React.useRef(0);
  const loadingRef = React.useRef(false);
  const apiRef = React.useRef(api);
  apiRef.current = api;
  const lopuRef = React.useRef(lopu);
  lopuRef.current = lopu;
  // always-current viewer id so load() can flag logged-out fetches as
  // edge-cacheable (`anon=1`) without joining the callback's dep list
  const viewerIdRef = React.useRef(user?.id ?? null);
  viewerIdRef.current = user?.id ?? null;

  // public tag feeds (claude-todo/10 ✨): /feed?tag=<tag> narrows the feed to
  // one tag — shareable, guest-visible topic hubs. Tag chips on PostCards link
  // here; the banner clears back to the full feed.
  const tagParam = (searchParams.get('tag') || '').trim().toLowerCase() || null;

  // Advanced mode runs the other query grammar, and /things/search ORs its tag
  // list (`{ tags: { $in: [...] } }`) — folding the URL tag into a non-empty
  // advanced tags input would WIDEN the page instead of narrowing it. So the
  // tag is honoured there only when the panel names no tags of its own;
  // otherwise the panel's explicit input wins and the banner says so rather
  // than captioning a page that was never tag-filtered.
  const advancedTags = appliedAdvanced?.tags.trim() || '';
  const tagApplied = !!tagParam && !advancedTags;

  const clearTagParam = React.useCallback(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('tag');
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  const load = React.useCallback(
    async (options: { reset?: boolean; cursor?: string | null } = {}) => {
      const { reset, cursor } = options;
      if (loadingRef.current && !reset) return;

      const seq = ++requestSeqRef.current;
      // stamp the START — responses snapshotted before a reaction tap that
      // lands after it merge through the viewer's overlay, never clobber it
      const startedAt = Date.now();
      loadingRef.current = true;
      setLoading(true);

      try {
        if (appliedAdvanced) {
          // advanced mode: the structured search API, posts projected the same
          // way the feed projects them — simple filters keep narrowing
          const resp = await apiRef.current.v1.things.search({
            ...advancedSearchBody(appliedAdvanced),
            // spread after the body so the URL tag fills search's `tags` slot.
            // tagApplied is false whenever the panel set its own tags, so this
            // only ever fills an unset field — it never overwrites the input.
            ...(tagApplied ? { tags: tagParam } : {}),
            types: filters.types.length ? filters.types : undefined,
            circles: filters.circles.length ? filters.circles : undefined,
            from: filters.from || undefined,
            to: filters.to || undefined,
            cursor: reset ? undefined : cursor || undefined,
            limit: PAGE_SIZE
          });
          if (seq !== requestSeqRef.current) return;

          const pagePosts: PublicPost[] = mergeReactionOverlays(startedAt, searchResponsePosts(resp));
          setPosts((prev) => appendPostsDeduped(reset ? [] : prev, pagePosts));
          setNextCursor(resp.nextCursor ?? null);
          setDeviceCoverage(false);
          setRanked(!!resp.ranked); setLocalTrainingError(resp.localTrainingError || null);
          return;
        }

        const resp = await apiRef.current.v1.things.feed({
          device: deviceOnly || undefined,
          types: filters.types,
          circles: filters.circles,
          tag: tagParam || undefined,
          from: filters.from,
          to: filters.to,
          algorithm: algorithmId ?? 'latest',
          localTag: algorithmId === 'local' ? localTag : undefined,
          ...(algorithmId === 'local' && near ? { lat: near.lat, lng: near.lng, radiusKm: 50 } : {}),
          // only a logged-in viewer can be scoped (the server answers a guest
          // an empty page, and the anon URL must stay the shared cacheable one)
          scope: !deviceOnly && scope === 'subspaces' && viewerIdRef.current ? 'subspaces' : undefined,
          cursor: reset ? undefined : cursor || undefined,
          limit: PAGE_SIZE,
          anon: viewerIdRef.current ? undefined : 1
        });
        if (seq !== requestSeqRef.current) return;

        const pagePosts: PublicPost[] = resp.posts || [];
        setPosts((prev) => {
          if (reset) return pagePosts;
          // ranked pagination re-scores a moving candidate window (and training
          // flushes mutate weights mid-scroll), so a later page can resurface an
          // already-rendered post.id — dedupe or PostList gets duplicate keys
          const seen = new Set(prev.map((post) => post.id));
          return [...prev, ...pagePosts.filter((post) => !seen.has(post.id))];
        });
        setNextCursor(resp.nextCursor ?? null);
        setDeviceCoverage(resp.source === 'device');
        setRanked(!!resp.ranked); setLocalTrainingError(resp.localTrainingError || null);
      } catch (err: any) {
        if (seq !== requestSeqRef.current) return;
        // a failed RESET must not leave the previous query's posts posing as
        // this one's results (the optimistic keep only covers the happy path);
        // a failed load-more keeps the list it was extending
        if (reset) { setPosts([]); setDeviceCoverage(deviceOnly); }
        setNextCursor(null);
        lopuRef.current({ title: err?.error || err?.message || 'Could not load the feed 😞', status: 'error' });
      } finally {
        if (seq === requestSeqRef.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      }
    },
    [filters, algorithmId, scope, appliedAdvanced, tagParam, tagApplied, localTag, near, deviceOnly]
  );

  // the scope chip: flips instantly (the pager reloads through `load`'s deps)
  // and persists per browser; a guest is nudged to log in instead
  const scopeOn = scope === 'subspaces' && !!user && !appliedAdvanced && !deviceOnly;
  const toggleScope = React.useCallback(() => {
    if (!user) {
      lopuRef.current({
        title: 'Log in to see your subspaces 🗝️',
        description: 'Join a few on /s and this chip narrows the feed to just them.',
        status: 'info',
        link: { label: 'Log in 🗝️', href: '/login' }
      });
      return;
    }
    setScope((prev) => {
      const next: FeedScope = prev === 'subspaces' ? 'all' : 'subspaces';
      writeLocalCache(FEED_SCOPE_CACHE_KEY, next);
      return next;
    });
  }, [user]);

  // initial fetch + reset whenever the filters, algorithm, or advanced search
  // change — or the viewer does (an account switch can keep the same algorithm
  // id, e.g. null, so `load`'s identity alone wouldn't refetch the new
  // account's feed). Optimistic rendering: the last-known posts stay on screen
  // while the new query loads (reset replaces them when it lands) — only a
  // viewer change clears immediately, so one account's circle posts never
  // linger into another's session.
  const lastViewerRef = React.useRef(localIdentity);
  React.useEffect(() => {
    if (lastViewerRef.current !== localIdentity) {
      lastViewerRef.current = localIdentity;
      setPosts([]);
      setDeviceCoverage(false);
    }
    setNextCursor(null);
    load({ reset: true });
  }, [load, user?.id, localIdentity]);

  React.useEffect(() => {
    const connectionChanged = () => { load({ reset: true }); };
    const deviceChanged = () => { if (deviceOnly || deviceCoverage) load({ reset: true }); };
    window.addEventListener('online', connectionChanged); window.addEventListener('offline', connectionChanged);
    window.addEventListener(LOCAL_WORKSPACE_CHANGED, deviceChanged);
    return () => {
      window.removeEventListener('online', connectionChanged); window.removeEventListener('offline', connectionChanged);
      window.removeEventListener(LOCAL_WORKSPACE_CHANGED, deviceChanged);
    };
  }, [load, deviceOnly, deviceCoverage]);

  const handleLoadMore = React.useCallback(() => {
    if (!nextCursor) return;
    load({ cursor: nextCursor });
  }, [nextCursor, load]);

  const handlePostChanged = React.useCallback((id: string, next: PostChange) => {
    setPosts((prev) =>
      prev.flatMap((post) => {
        if (post.id !== id) return [post];
        const resolved = typeof next === 'function' ? next(post) : next;
        return resolved ? [resolved] : [];
      })
    );
  }, []);

  // deliberately optimistic even while an advanced search is applied: seeing
  // your own fresh post beats strict filter fidelity, and the next Apply or
  // page reload reconciles the list
  const handlePosted = React.useCallback((post: PublicPost) => {
    if (post.id.startsWith('local-')) { navigate(`/post/${encodeURIComponent(post.id)}`); return; }
    setPosts((prev) => [post, ...prev]);
  }, [navigate]);

  // hook the engagement observer onto every rendered card wrapper
  const listRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    root.querySelectorAll('[data-thing-id]').forEach((element) => {
      const thingId = element.getAttribute('data-thing-id');
      if (thingId) observeCard(element, thingId);
    });
  }, [posts, observeCard]);

  // keyboard shortcuts (j/k/l/c/n/?) — `n` walks into the composer: expand the
  // collapsed pill if needed, then focus the Editor.js editable once it mounts
  // (the editor loads async, so poll briefly instead of racing it)
  const composerBoxRef = React.useRef<HTMLDivElement | null>(null);
  const focusComposer = React.useCallback(() => {
    const root = composerBoxRef.current;
    if (!root) return;
    const tryFocus = (attempt: number) => {
      const editable = root.querySelector<HTMLElement>('.long-text-editor [contenteditable="true"]');
      if (editable) {
        editable.scrollIntoView({ block: 'center' });
        editable.focus({ preventScroll: true });
        return;
      }
      // no editor holder yet → the composer is collapsed; tap its pill once
      if (attempt === 0 && !root.querySelector('.long-text-editor')) {
        root.querySelector<HTMLButtonElement>('button')?.click();
      }
      if (attempt < 40) window.setTimeout(() => tryFocus(attempt + 1), 50);
    };
    tryFocus(0);
  }, []);

  const postIds = React.useMemo(() => posts.map((post) => post.id), [posts]);
  const feedPosts = React.useMemo(() => postIds.map((id) => ({ id })), [postIds]);
  const shortcuts = useFeedShortcuts({ postIds, onFocusComposer: user ? focusComposer : undefined });

  // The pieces both layouts draw.
  const eyebrow = `Thingtime · ${scopeOn ? 'Your subspaces 🪐 · ' : ''}${
    appliedAdvanced
      ? ranked
        ? 'Advanced search · best match first 🔬'
        : 'Advanced search 🔬'
      : defaultAlgorithm(algorithmId)
        ? defaultAlgorithm(algorithmId)!.description
        : ranked
          ? 'Ranked by your algorithm 🧠'
          : 'Fresh things first ⏱️'
  }`;
  const sharedIntro = sharedPreview ? `${sharedPreview.ownerUsername ? `@${sharedPreview.ownerUsername} shared their` : 'Someone shared their'} feed brain` : '';
  const sharedName = sharedPreview ? `\u201c${sharedPreview.name}\u201d ${sharedPreview.emoji}` : '';
  const sharedTrained = sharedPreview ? (sharedPreview.eventCount > 0 ? ` — trained on ${sharedPreview.eventCount.toLocaleString()} scrolls` : ' — still an egg 🥚') : '';
  const tagIntro = tagApplied ? 'Posts tagged' : 'Advanced search tags override';
  const scopeTitle = appliedAdvanced ? 'Advanced search covers every post' : scopeOn ? 'Showing only your subspaces — tap for everything' : 'Only posts from the subspaces you belong to';
  const emptyLabel =
    algorithmId === 'local' && !appliedAdvanced && !near && !localTag.trim()
      ? 'Choose a location tag or use your location to see nearby posts 📍'
      : appliedAdvanced
        ? 'Nothing matched — loosen a filter, or try plain words up top ✨'
        : scopeOn
          ? 'Nothing from your subspaces yet — join a few on /s, or post something there 🪐'
          : ranked
            ? 'Your algorithm has nothing to rank yet — try Latest ⏱️'
            : 'Nothing here yet — be the first to post ✨';

  const algorithmMenu = (
    <AlgorithmMenu
      value={algorithmId}
      onChange={(id) => {
        setAlgorithmId(id);
        setSearchParams((prev) => { const next = new URLSearchParams(prev); if (isDefaultAlgorithm(id)) next.set('sort', id); else next.delete('sort'); return next; }, { replace: true });
      }}
      sessionEventCount={sessionEventCount}
      getSessionEvents={getSessionEvents}
    />
  );
  const filtersMenu = <FeedFilters value={filters} onChange={setFilters} advancedOpen={advancedFilters.open} onAdvancedToggle={advancedFilters.toggle} />;
  const localPanel = algorithmId === 'local' && !appliedAdvanced && (
    <Box py={2}>
      <Flex gap={2} wrap="wrap" mb={3}>
        <Button size="sm" isLoading={locating} onClick={() => {
          if (!navigator.geolocation) { lopu({ title: 'Location is unavailable; choose a tag below', status: 'info' }); return; }
          setLocating(true);
          navigator.geolocation.getCurrentPosition((position) => {
            setNear({ lat: position.coords.latitude, lng: position.coords.longitude }); setLocating(false);
          }, () => { setLocating(false); lopu({ title: 'Could not access location; choose a tag below', status: 'info' }); }, { timeout: 10000, maximumAge: 300000 });
        }}>Use my location</Button>
        {near && <Button size="sm" variant="ghost" onClick={() => setNear(null)}>Use tag instead</Button>}
      </Flex>
      {near && <Text fontSize="sm" mb={2}>Posts within 50 km of your location. Your position is used only for this search.</Text>}
      <Text as="label" htmlFor="feed-local-tag" fontSize="sm">Location tag</Text>
      <Input id="feed-local-tag" isDisabled={!!near} placeholder="e.g. melbourne" maxLength={60} value={localTag}
        onChange={(event) => { setLocalTag(event.target.value); writeLocalCache('tt-feed-local-tag', event.target.value); }} />
      <Text fontSize="xs" mt={2}>Choose a tag, or use your location to find Things with geographic coordinates. Location is never added to your posts automatically.</Text>
    </Box>
  );
  const advancedPanel = advancedFilters.open && (
    <AdvancedFilters
      value={advancedFilters.draft}
      onChange={advancedFilters.setDraft}
      onApply={advancedFilters.apply}
      onClear={advancedFilters.clear}
      loading={loading}
    />
  );
  const composer = user && (
    <Box ref={composerBoxRef}>
      <PostComposer onPosted={handlePosted} />
    </Box>
  );
  // "On this day" memories — own-post anniversaries; renders nothing when
  // there are none, so the list below never shifts
  const memories = user && <MemoriesCard />;
  const help = <FeedShortcutsHelp isOpen={shortcuts.helpOpen} onClose={shortcuts.closeHelp} />;

  const renderNative = (withHelp: boolean) => (
    <Flex
      justifyContent="center"
      width="100%"
      minHeight="100vh"
      background="var(--tt-surface, #fafafb)"
      paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))"
      paddingBottom={16}
    >
      <Flex
        flexDirection="column"
        rowGap={4}
        width={['100%', '680px']}
        maxWidth="100%"
        paddingX={4}
        paddingTop={[4, 6]}
      >
        {/* header */}
        <Flex flexDirection="column" rowGap={1}>
          <Box
            fontFamily="mono"
            fontSize="10px"
            fontWeight={600}
            letterSpacing="0.08em"
            textTransform="uppercase"
            color="var(--tt-muted, #9a9aa6)"
          >
            Thingtime ·{' '}
            {scopeOn ? 'Your subspaces 🪐 · ' : ''}
            {deviceCoverage
              ? 'Posts saved on this device'
              : appliedAdvanced
              ? ranked
                ? 'Advanced search · best match first 🔬'
                : 'Advanced search 🔬'
              : defaultAlgorithm(algorithmId)
                ? defaultAlgorithm(algorithmId)!.description
                : ranked
                ? 'Ranked by your algorithm 🧠'
                : 'Fresh things first ⏱️'}
          </Box>
          <Box
            as="h1"
            fontFamily="heading"
            fontSize="2xl"
            fontWeight={700}
            letterSpacing="-0.02em"
            background={RAINBOW_TEXT}
            backgroundSize="calc(100px + 200%)"
            sx={{
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              animation: 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)'
            }}
          >
            Feed 📰
          </Box>
        </Flex>

        {sharedPreview && (
          <Box p="1.5px" borderRadius="var(--tt-radius-md, 12px)" background={RAINBOW} backgroundSize="calc(100px + 200%)" sx={{ animation: 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)' }}>
            <Flex
              alignItems="center"
              columnGap={3}
              rowGap={2}
              flexWrap="wrap"
              padding={3}
              borderRadius="calc(var(--tt-radius-md, 12px) - 1.5px)"
              background="var(--tt-card, #fff)"
            >
              <Text fontSize="sm" color="var(--tt-text, #5a5a66)">
                {sharedIntro} <strong>{sharedName}</strong>
                {sharedTrained}
              </Text>
              <Flex marginLeft="auto" columnGap={2}>
                <Button size="sm" isLoading={branchingShared} onClick={handleBranchShared}>
                  Branch a copy 🌿
                </Button>
                <Button size="sm" variant="ghost" color="var(--tt-muted, #9a9aa6)" onClick={clearSharedParam}>
                  Dismiss
                </Button>
              </Flex>
            </Flex>
          </Box>
        )}

        {tagParam && (
          <Flex
            alignItems="center"
            columnGap={2}
            padding="8px 12px"
            borderRadius="var(--tt-radius-pill, 999px)"
            background="var(--tt-surface-alt, #f5f5f7)"
          >
            <Text fontSize="sm" color="var(--tt-text, #5a5a66)">
              {tagIntro}{' '}
              <Text as="span" fontFamily="mono" fontWeight={700} color="var(--tt-ink, #16161a)">
                #{tagParam}
              </Text>
            </Text>
            <Box
              as="button"
              type="button"
              marginLeft="auto"
              onClick={clearTagParam}
              fontSize="13px"
              fontWeight={600}
              color="var(--tt-muted, #9a9aa6)"
              cursor="pointer"
              _hover={{ color: 'var(--tt-ink, #16161a)' }}
              title="Back to the full feed"
            >
              Clear ✕
            </Box>
          </Flex>
        )}

        {/* controls */}
        <Flex alignItems="center" columnGap={2} rowGap={2} flexWrap="wrap">
          {algorithmMenu}
          <Button
            size="sm"
            variant="outline"
            borderRadius={RADIUS_MD}
            aria-pressed={deviceOnly && !appliedAdvanced}
            isDisabled={!!appliedAdvanced}
            data-testid="feed-device"
            onClick={() => {
              if (!deviceOnly) { setAlgorithmId('new'); setScope('all'); }
              setSearchParams(prev => {
                const next = new URLSearchParams(prev);
                if (deviceOnly) next.delete('device');
                else { next.set('device', '1'); next.set('sort', 'new'); }
                return next;
              }, { replace: true });
            }}
          >
            On this device
          </Button>
          <Button
            size="sm"
            variant="outline"
            fontWeight={600}
            borderRadius="var(--tt-radius-sm, 8px)"
            background={scopeOn ? 'var(--tt-surface-hover, #ececee)' : 'var(--tt-surface-alt, #f5f5f7)'}
            color={scopeOn ? INK : MUTED}
            _hover={{ background: 'var(--tt-surface-alt, #f5f5f7)', color: INK }}
            _active={{ background: 'var(--tt-surface-hover, #ececee)' }}
            isDisabled={!!appliedAdvanced || deviceOnly}
            onClick={toggleScope}
            aria-pressed={scopeOn}
            title={scopeTitle}
            data-testid="feed-scope-subspaces"
            data-scope={scopeOn ? 'subspaces' : 'all'}
          >
            🪐 My subspaces
          </Button>
          <Box marginLeft="auto">{filtersMenu}</Box>
        </Flex>

        {algorithmId === 'local' && !appliedAdvanced && (
          <Box border="1px solid var(--tt-border, #ececef)" borderRadius="12px" p={3}>
            <Flex gap={2} wrap="wrap" mb={3}>
              <Button size="sm" isLoading={locating} onClick={() => {
                if (!navigator.geolocation) { lopu({ title: 'Location is unavailable; choose a tag below', status: 'info' }); return; }
                setLocating(true);
                navigator.geolocation.getCurrentPosition((position) => {
                  setNear({ lat: position.coords.latitude, lng: position.coords.longitude }); setLocating(false);
                }, () => { setLocating(false); lopu({ title: 'Could not access location; choose a tag below', status: 'info' }); }, { timeout: 10000, maximumAge: 300000 });
              }}>Use my location</Button>
              {near && <Button size="sm" variant="ghost" onClick={() => setNear(null)}>Use tag instead</Button>}
            </Flex>
            {near && <Text fontSize="sm" mb={2}>Posts within 50 km of your location. Your position is used only for this search.</Text>}
            <Text as="label" htmlFor="feed-local-tag" fontSize="sm">Location tag</Text>
            <Input id="feed-local-tag" isDisabled={!!near} placeholder="e.g. melbourne" maxLength={60} value={localTag}
              onChange={(event) => { setLocalTag(event.target.value); writeLocalCache('tt-feed-local-tag', event.target.value); }} />
            <Text fontSize="xs" mt={2}>Choose a tag, or use your location to find Things with geographic coordinates. Location is never added to your posts automatically.</Text>
          </Box>
        )}
        {advancedFilters.open && (
          <AdvancedFilters
            value={advancedFilters.draft}
            onChange={advancedFilters.setDraft}
            onApply={advancedFilters.apply}
            onClear={advancedFilters.clear}
            loading={loading}
          />
        )}

        {workspaceUser && (
          <Box ref={composerBoxRef}>
            <PostComposer onPosted={handlePosted} />
          </Box>
        )}

        {/* "On this day" memories — own-post anniversaries; renders nothing
            when there are none, so the list below never shifts */}
        {user && <MemoriesCard />}

        {localTrainingError && <Text fontSize="sm" role="alert">Local training storage: {localTrainingError}</Text>}
        {deviceCoverage && <Text fontSize="sm" role="status" data-testid="feed-device-coverage">Showing posts created or retained in this device workspace. This is a partial view; community updates and current access changes need a connection.</Text>}
        {algorithmId?.startsWith('local-') && <Text fontSize="sm" role="status">This device ranks each available {deviceCoverage ? 'device' : 'public'} page using your local interests. Your profile stays on this device.</Text>}
        <Box ref={listRef}>
          <FeedShortcutsContext.Provider value={shortcuts.registry}>
            <PostList
              posts={posts}
              loading={loading}
              hasMore={!!nextCursor}
              onLoadMore={handleLoadMore}
              onPostChanged={handlePostChanged}
              onEngagement={recordEvent}
              focusedPostId={shortcuts.focusedPostId}
              emptyLabel={
                deviceCoverage
                  ? 'No posts saved in this device workspace match these filters.'
                  : algorithmId === 'local' && !appliedAdvanced && !near && !localTag.trim()
                  ? 'Choose a location tag or use your location to see nearby posts 📍'
                  : appliedAdvanced
                  ? 'Nothing matched — loosen a filter, or try plain words up top ✨'
                  : scopeOn
                    ? 'Nothing from your subspaces yet — join a few on /s, or post something there 🪐'
                    : ranked
                      ? 'Your algorithm has nothing to rank yet — try Latest ⏱️'
                      : 'Nothing here yet — be the first to post ✨'
              }
            />
          </FeedShortcutsContext.Provider>
        </Box>

        {withHelp && help}
      </Flex>
    </Flex>
  );

  if (interfaceMode !== 'builder' || electron) return renderNative(true);

  // Builder Thingtime: the same parts in the viewer's feed page. Until its
  // module arrives the native layout shows, so the page is never empty.
  const feedScope: ShellFeedScope = {
    eyebrow,
    shared: { visible: !!sharedPreview, intro: sharedIntro, name: sharedName, trained: sharedTrained, busy: branchingShared },
    tag: { visible: !!tagParam, intro: tagIntro, tag: tagParam ? `#${tagParam}` : '' },
    scope: { on: scopeOn, disabled: !!appliedAdvanced, title: scopeTitle },
    posts: feedPosts,
    empty: { visible: !loading && posts.length === 0, text: emptyLabel },
    more: !!nextCursor && !loading && posts.length > 0,
    has: { algorithm: true, filters: true, local: !!localPanel, advanced: !!advancedPanel, composer: !!composer, memories: !!memories, loading }
  };
  return (
    <>
      <React.Suspense fallback={renderNative(false)}>
        <FeedBuilderLayout
          scope={feedScope}
          parts={{
            'feed-algorithm': algorithmMenu,
            'feed-filters': filtersMenu,
            'feed-local': localPanel || null,
            'feed-advanced': advancedPanel || null,
            'feed-composer': composer || null,
            'feed-memories': memories || null,
            'feed-loading': loading ? (
              <>
                <SkeletonCard />
                <SkeletonCard />
                {posts.length === 0 && <SkeletonCard />}
              </>
            ) : null
          }}
          posts={posts}
          focusedPostId={shortcuts.focusedPostId}
          shortcutsRegistry={shortcuts.registry}
          loading={loading}
          hasMore={!!nextCursor}
          onLoadMore={handleLoadMore}
          onPostChanged={handlePostChanged}
          onEngagement={recordEvent}
          observeCard={observeCard}
          handlers={{
            'feed.shared.branch': () => { if (sharedPreview && !branchingShared) void handleBranchShared(); },
            'feed.shared.dismiss': () => clearSharedParam(),
            'feed.tag.clear': () => clearTagParam(),
            'feed.scope.toggle': () => { if (!appliedAdvanced) toggleScope(); },
            'feed.more': () => handleLoadMore()
          }}
        />
      </React.Suspense>
      {help}
    </>
  );
};

type FeedBuilderLayoutProps = {
  scope: ShellFeedScope;
  parts: Partial<Record<string, React.ReactNode>>;
  posts: PublicPost[];
  focusedPostId: string | null;
  shortcutsRegistry: React.ContextType<typeof FeedShortcutsContext>;
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  onPostChanged: (id: string, next: PostChange) => void;
  onEngagement: (event: EngagementEvent) => void;
  observeCard: (element: Element | null, thingId: string) => void;
  handlers: ShellCommandHandlers;
};

// The feed in Builder Thingtime. It owns what PostList owns in the native
// layout, the view tracking and the infinite-scroll sentinel, so each post can
// draw in its own slot; mounted only in Builder mode.
const FeedBuilderLayout = ({ scope, parts, posts, focusedPostId, shortcutsRegistry, loading, hasMore, onLoadMore, onPostChanged, onEngagement, observeCard, handlers }: FeedBuilderLayoutProps) => {
  const { observeView } = useViewTracking();
  // Each row reports views and trains the algorithm, as the native list does.
  const observe = React.useCallback(
    (element: Element | null, thingId: string) => {
      observeView(element, thingId);
      observeCard(element, thingId);
    },
    [observeView, observeCard]
  );
  const sentinelRef = useLoadMoreSentinel({ loading, hasMore, onLoadMore });
  const postsById = React.useMemo(() => new Map(posts.map((post) => [post.id, post])), [posts]);
  const renderPost = (id: string) => {
    const post = postsById.get(id);
    return post ? (
      <FeedShortcutsContext.Provider value={shortcutsRegistry}>
        <PostRow post={post} focused={post.id === focusedPostId} onPostChanged={onPostChanged} onEngagement={onEngagement} observeView={observe} />
      </FeedShortcutsContext.Provider>
    ) : null;
  };
  return (
    <ShellPageHost
      page="feed"
      scope={{ feed: scope }}
      parts={{ ...parts, 'feed-sentinel': <Box ref={sentinelRef} height="1px" /> }}
      keyedParts={{ 'feed-post': renderPost }}
      handlers={handlers}
    />
  );
};
