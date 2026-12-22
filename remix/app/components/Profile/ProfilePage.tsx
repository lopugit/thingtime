import { PresentedImage } from '~/components/Media/PresentedImage';
import type { ImagePresentation } from '~/components/Media/imagePresentation';
import { openSharePreview } from '~/components/Sharing/sharePreviewLink';
import React from 'react';
import { Box, Button, Center, Flex, Text } from '@chakra-ui/react';
import { Link, useNavigate } from 'react-router';
import { SlidersHorizontal } from 'lucide-react';

import { ActivityHeatmap } from './ActivityHeatmap';
import { EditProfileModal } from './EditProfileModal';
import { RelationshipControls } from './RelationshipControls';
import {
  AdvancedFilters,
  advancedSearchBody,
  searchResponsePosts,
  useAdvancedFilters,
  type AdvancedFiltersState
} from '~/components/Feed/AdvancedFilters';
import { PostComposer } from '~/components/Feed/PostComposer';
import { PostList } from '~/components/Feed/PostList';
import { mergeReactionOverlays } from '~/components/Feed/reactionOverlay';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '~/components/Lopu/useLopu';
import { useThingtime } from '~/components/Thingtime/useThingtime';
import { useTtTheme } from '~/hooks/useTtTheme';
import { RAINBOW, RAINBOW_TEXT } from '~/theme/rainbow';
import { isWearingTryOn, nextTryOnRun, restoredThemeSettings } from './themeTryOnCore';
import type { WornTheme } from './themeTryOnCore';
import { appendPostsDeduped } from '~/components/Feed/feedTypes';
import type { PostChange, PublicPost, PublicProfile } from '~/components/Feed/feedTypes';
import { LOGIN_TO_CLAIM_LABEL, getUserDisplayName, getUserIdentityDetail, getUserMention } from '~/utils/userIdentity';
import { MentionText } from '~/components/Mentions/MentionText';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import { isElectronDesktop } from '~/utils/electronBridge';

// Builder Thingtime draws the profile from the viewer's profile page; the
// module is requested at boot when the cached interface is Builder.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

// Full profile page. SELF mode (no username param, or the param is the logged-in
// user) shows email/verification + edit/logout controls; PUBLIC mode fetches the
// stripped PublicProfile projection for any other username. Self profiles get
// the feed composer above their posts; every profile gets an Advanced search
// panel locked to that user's posts (the same structured search as /feed).

export type ProfilePageProps = {
  username?: string;
};

type RemoteProfileState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'loaded'; profile: PublicProfile; postCount: number; wornTheme: WornTheme | null }
  | { status: 'missing' };

const POSTS_PAGE_SIZE = 20;

const RAINBOW_ANIM = 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)';

const formatJoined = (iso: string): string | null => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date);
};

// Banner strip: image when a URL is set, animated rainbow fallback otherwise.
// Shared with EditProfileModal's live preview.
export const ProfileBanner = (props: { bannerUrl: string | null; presentation?: ImagePresentation | null; height: string | string[]; radius?: string }) => {
  const src = (props.bannerUrl || '').trim();

  return (
    <Box
      width="100%"
      height={props.height}
      borderRadius={props.radius ?? 'var(--tt-radius-lg, 16px)'}
      overflow="hidden"
      background="var(--tt-surface-alt, #f5f5f7)"
      flexShrink={0}
    >
      {src ? (
				<PresentedImage src={src} presentation={props.presentation} />
      ) : (
				<Box width="100%" height="100%" background={RAINBOW} backgroundSize="calc(100px + 200%)" sx={{ animation: RAINBOW_ANIM }} />
      )}
    </Box>
  );
};

// Avatar circle: image when a URL is set, rainbow initial otherwise (the
// UserAvatarCircle idiom, sized). Shared with EditProfileModal's live preview.
export const ProfileAvatarCircle = (props: { avatarUrl: string | null; presentation?: ImagePresentation | null; name: string; size: string; fontSize?: string; borderWidth?: string }) => {
  const src = (props.avatarUrl || '').trim();
  const initial = (props.name || '?').trim().charAt(0).toUpperCase() || '?';

  return (
    <Center
      flexShrink={0}
      width={props.size}
      height={props.size}
      borderRadius="999px"
      overflow="hidden"
      border={props.borderWidth ? `${props.borderWidth} solid var(--tt-card, #ffffff)` : undefined}
      background={src ? 'var(--tt-surface-alt, #f5f5f7)' : RAINBOW}
      color="white"
      fontFamily="heading"
      fontWeight={700}
      fontSize={props.fontSize || '2xl'}
    >
			{src ? <PresentedImage src={src} presentation={props.presentation} /> : initial}
    </Center>
  );
};

const Eyebrow = (props: { children: React.ReactNode }) => (
	<Text fontFamily="mono" fontSize="10px" fontWeight={600} letterSpacing="0.08em" textTransform="uppercase" color="var(--tt-muted, #9a9aa6)">
    {props.children}
  </Text>
);

export const ProfilePage = (props: ProfilePageProps) => {
  const { username } = props;

  const user = useCurrentUser();
  const api = useApi();
  const navigate = useNavigate();
  const lopu = useLopu();

  // latest-ref so async loaders never retrigger effects via lopu identity
  const lopuRef = React.useRef(lopu);
  lopuRef.current = lopu;

  const isSelf = Boolean(user && (!username || username.toLowerCase() === user.username.toLowerCase()));
  const { mode: interfaceMode } = useNavVariant();
  const electron = useElectronDesktop();

  // public profile fetch (other usernames only)
  const getProfile = api.v1.profile.get;
  const [remote, setRemote] = React.useState<RemoteProfileState>({ status: 'idle' });

  React.useEffect(() => {
    if (!username || isSelf) {
      setRemote({ status: 'idle' });
      return;
    }

    let cancelled = false;
    setRemote({ status: 'loading' });

    getProfile({ username })
      .then((resp: any) => {
        if (cancelled) return;
        if (resp?.profile) {
          setRemote({
            status: 'loaded',
            profile: resp.profile,
            postCount: typeof resp?.postCount === 'number' ? resp.postCount : 0,
            wornTheme:
              resp?.wornTheme && typeof resp.wornTheme.id === 'string' && typeof resp.wornTheme.name === 'string'
                ? { id: resp.wornTheme.id, name: resp.wornTheme.name }
                : null
          });
        } else {
          setRemote({ status: 'missing' });
        }
      })
      .catch(() => {
        if (!cancelled) setRemote({ status: 'missing' });
      });

    return () => {
      cancelled = true;
    };
  }, [username, isSelf, getProfile]);

  // "Wear my theme" (claude-todo/10 ✨): the profile owner's active PUBLIC
  // theme, worn as a chip. Public profiles get it from the profile payload
  // (server resolves it through the share-link gate); self profiles resolve
  // their own activeThemeId — getShared with the session cookie also resolves
  // the owner's private theme, which is correct for their own eyes.
  const getSharedTheme = api.v1.themes.getShared;
  const [selfWorn, setSelfWorn] = React.useState<WornTheme | null>(null);

  React.useEffect(() => {
    const activeId = isSelf && user?.activeThemeId ? user.activeThemeId : null;
    if (!activeId) {
      setSelfWorn(null);
      return;
    }
    let cancelled = false;
    getSharedTheme({ id: activeId })
      .then((resp: any) => {
        if (!cancelled) setSelfWorn(resp?.ok && resp?.theme ? { id: resp.theme.id, name: resp.theme.name } : null);
      })
      .catch(() => {
        if (!cancelled) setSelfWorn(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isSelf, user?.activeThemeId, getSharedTheme]);

  const wornTheme: WornTheme | null = isSelf ? selfWorn : remote.status === 'loaded' ? remote.wornTheme : null;

  // Try-on with an always-available revert: clicking the chip applies the
  // owner's theme (snapshotting the visitor's settings.theme first); clicking
  // it again restores the snapshot. A toast-button flow would expire in
  // seconds — the chip itself is the keep/revert control.
  const { applyThemeDoc } = useTtTheme();
  const { thingtime, setThingtime, getThingtime } = useThingtime();

  // Both halves of the try-on live in persisted `settings.*`, not component
  // state: `settings.theme` is written through to localforage, so a try-on
  // survives navigating away, but a React ref does not. With the snapshot in a
  // ref, leaving the profile and coming back showed the chip in its "try on"
  // state again, and a second click snapshotted the ALREADY-WORN foreign theme
  // as the revert target — the visitor's own look became unrecoverable from the
  // one control that advertises it. Deriving both from persisted state keeps
  // "click again to take it off" true across navigation and reloads.
  //
  // An open RUN (the held look plus the share id it borrowed), not the applied
  // share id alone, is what the chip reads — see themeTryOnCore for why the
  // share id alone mislabels a visitor who simply wears the same theme as the
  // owner, and why a run has to end once they adopt a look of their own.
  const currentThemeSettings = thingtime?.settings?.theme;
  const tryOnRun = thingtime?.settings?.themeBeforeTryOn;
  const tryingOn = isWearingTryOn({ wornTheme, currentTheme: currentThemeSettings, run: tryOnRun });

  const handleWornChipClick = React.useCallback(async () => {
    if (!wornTheme) return;
    if (isSelf) {
      navigate('/themes');
      return;
    }
    if (tryingOn) {
      const openRun = getThingtime('settings.themeBeforeTryOn');
      setThingtime('settings.theme', restoredThemeSettings(openRun, getThingtime('settings.theme')), {
        ignoreUndoRedo: true,
        namespace: 'theme'
      });
      setThingtime('settings.themeBeforeTryOn', null, { ignoreUndoRedo: true, namespace: 'theme' });
      lopuRef.current({ title: 'Back to your own look ✨', status: 'success' });
      return;
    }
    try {
      const resp: any = await getSharedTheme({ id: wornTheme.id });
      if (!resp?.ok || !resp?.theme?.theme) {
        lopuRef.current({ title: 'That theme is no longer shared 🌫️', status: 'error' });
        return;
      }
      // Open or continue the run, then borrow. Hopping to a second profile
      // while a run is open advances only the borrowed id, so the original
      // look stays the revert target — while a visitor who arrived already
      // wearing a shared theme (share link, gallery, cross-device pickup), or
      // who has since adopted a look of their own, gets THAT captured, so
      // take-off returns them to what they were actually wearing.
      const run = nextTryOnRun(getThingtime('settings.themeBeforeTryOn'), getThingtime('settings.theme'), resp.theme.id);
      setThingtime('settings.themeBeforeTryOn', run, { ignoreUndoRedo: true, namespace: 'theme' });
      applyThemeDoc(resp.theme.theme, { shareId: resp.theme.id });
      lopuRef.current({
        title: `Trying on "${resp.theme.name}" 🌈`,
        description: 'Click the chip again to take it off, or keep it and tweak in /themes.',
        status: 'success'
      });
    } catch {
      lopuRef.current({ title: 'That theme could not be loaded 🌧️', status: 'error' });
    }
  }, [wornTheme, isSelf, tryingOn, navigate, getSharedTheme, getThingtime, setThingtime, applyThemeDoc]);

  // posts pager — self posts load immediately; public posts wait for the
  // profile to resolve so a missing user never fires a second failing fetch
  const postsUsername = isSelf && user ? user.username : remote.status === 'loaded' ? remote.profile.username : null;

  const fetchUserPosts = api.v1.things.userPosts;
  // latest-ref (the Feed page's apiRef idiom): search is memoized on the
  // fetcher, whose identity can change per render — a plain dep would retrigger
  // the pager effect forever
  const searchThingsRef = React.useRef(api.v1.things.search);
  searchThingsRef.current = api.v1.things.search;
  const [posts, setPosts] = React.useState<PublicPost[]>([]);
  const [postsLoading, setPostsLoading] = React.useState(false);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [postCount, setPostCount] = React.useState<number | null>(null);
  const nextCursorRef = React.useRef<string | null>(null);
  const loadingRef = React.useRef(false);
  const generationRef = React.useRef(0);

  // advanced search over this profile's posts — the panel edits a draft;
  // Apply snapshots it into `applied` (null = plain chrono pager)
  const advancedFilters = useAdvancedFilters();
  const appliedAdvanced = advancedFilters.applied;

  const loadPage = React.useCallback(
		async (targetUsername: string, cursor: string | null, generation: number, advancedState: AdvancedFiltersState | null) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      // stamp the START — responses snapshotted before a reaction tap that
      // lands after it merge through the viewer's overlay, never clobber it
      const startedAt = Date.now();
      setPostsLoading(true);

      try {
        if (advancedState) {
          // structured search locked to this profile's user — same PostList,
          // same optimistic idioms, different pager underneath
          const resp: any = await searchThingsRef.current({
            ...advancedSearchBody(advancedState),
            author: targetUsername,
            cursor: cursor || undefined,
            limit: POSTS_PAGE_SIZE
          });
          if (generationRef.current !== generation) return;

          const page: PublicPost[] = mergeReactionOverlays(startedAt, searchResponsePosts(resp));
          setPosts((prev) => appendPostsDeduped(cursor ? prev : [], page));
          nextCursorRef.current = resp?.nextCursor ?? null;
          setNextCursor(resp?.nextCursor ?? null);
          return;
        }

        const resp: any = await fetchUserPosts({
          username: targetUsername,
          cursor: cursor || undefined,
          limit: POSTS_PAGE_SIZE
        });
        if (generationRef.current !== generation) return;

        const page: PublicPost[] = Array.isArray(resp?.posts) ? resp.posts : [];
        setPosts((prev) => {
          if (!cursor) return page;
          // a post composed (and prepended) between page loads shifts offsets,
          // so a later page can re-serve an id already on screen — dedupe or
          // PostList gets duplicate keys
          const seen = new Set(prev.map((post) => post.id));
          return [...prev, ...page.filter((post) => !seen.has(post.id))];
        });
        nextCursorRef.current = resp?.nextCursor ?? null;
        setNextCursor(resp?.nextCursor ?? null);
        if (typeof resp?.postCount === 'number') setPostCount(resp.postCount);
      } catch (err: any) {
        if (generationRef.current !== generation) return;
        // a failed first page must not leave the previous query's posts posing
        // as this one's results; a failed load-more keeps the list
        if (!cursor) setPosts([]);
        nextCursorRef.current = null;
        setNextCursor(null);
        lopuRef.current({
          title: 'Could not load posts 😔',
          description: err?.error || 'Please try again in a moment.',
          status: 'error'
        });
      } finally {
        loadingRef.current = false;
        if (generationRef.current === generation) setPostsLoading(false);
      }
    },
    [fetchUserPosts]
  );

  // Optimistic rendering: applying/clearing an advanced search over the SAME
  // profile keeps the last-known posts on screen while the new query loads
  // (the reset load replaces them when it lands); only a different profile
  // clears immediately — one user's posts must never linger under another's
  // header.
  const lastPostsUsernameRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    loadingRef.current = false;
    nextCursorRef.current = null;
    if (lastPostsUsernameRef.current !== postsUsername) {
      lastPostsUsernameRef.current = postsUsername;
      setPosts([]);
    }
    setNextCursor(null);
    setPostsLoading(false);

    if (!postsUsername) return;
    loadPage(postsUsername, null, generation, appliedAdvanced);
  }, [postsUsername, loadPage, appliedAdvanced]);

  const handleLoadMore = React.useCallback(() => {
    if (!postsUsername || !nextCursorRef.current) return;
    loadPage(postsUsername, nextCursorRef.current, generationRef.current, appliedAdvanced);
  }, [postsUsername, loadPage, appliedAdvanced]);

  // the header count belongs to the profile, not the current filter — reset it
  // only when the profile under the pager changes
  React.useEffect(() => {
    setPostCount(null);
  }, [postsUsername]);

  // the profile composer prepends the fresh post optimistically (same idiom as
  // the feed) and keeps the header's post count honest. Deliberately optimistic
  // even while an advanced search is applied — seeing your own fresh post beats
  // strict filter fidelity, and the next Apply reconciles the list.
  const handlePosted = React.useCallback((post: PublicPost) => {
    setPosts((prev) => [post, ...prev]);
    setPostCount((prev) => (typeof prev === 'number' ? prev + 1 : prev));
  }, []);

  const handlePostChanged = React.useCallback((id: string, next: PostChange) => {
    setPosts((prev) =>
      prev.flatMap((post) => {
        if (post.id !== id) return [post];
        const resolved = typeof next === 'function' ? next(post) : next;
        return resolved ? [resolved] : [];
      })
    );
    // deletes arrive as an explicit null (handleDelete); reaction updaters
    // never remove, so keying the count on null is correct.
    if (next === null) setPostCount((prev) => (typeof prev === 'number' ? Math.max(0, prev - 1) : prev));
  }, []);

  // self-mode actions
  const [editOpen, setEditOpen] = React.useState(false);

  const handleLogout = async () => {
    const resp = await api.v1.auth.logout();
    // Switcher semantics: with other accounts signed in the next one takes
    // over — stay put and let the page re-render on it.
    if (resp?.user) {
      lopu({ title: `Logged out — switched to ${getUserMention(resp.user)} ✨`, status: 'success', duration: 6000 });
      return;
    }
    navigate('/login');
  };

  const handleResend = async () => {
    if (!user) return;
    const resp = await api.v1.auth.resendVerification({ email: user.email });
    lopu({
      title: 'Verification email sent 📬',
      description: 'Check your inbox to verify your account.',
      status: 'success',
      link: resp?.verificationLink ? { label: '🔗 Verify now (dev)', href: resp.verificationLink } : undefined
    });
  };

  // What the page shows: signed out with no username, no such profile, still
  // loading someone else's profile, or the profile.
  const pageState = !user && !username ? 'anonymous' : !isSelf && remote.status === 'missing' ? 'missing' : !isSelf && remote.status !== 'loaded' ? 'loading' : 'ready';

  const profile =
    pageState !== 'ready'
      ? null
      : isSelf && user
        ? {
            username: user.username,
            displayName: user.displayName,
            temporary: user.temporary,
            bio: user.bio,
            avatarUrl: user.avatarUrl,
            bannerUrl: user.bannerUrl,
            bannerPresentation: user.bannerPresentation,
            avatarPresentation: user.avatarPresentation,
            createdAt: user.createdAt
          }
        : remote.status === 'loaded'
          ? remote.profile
          : null;

  const temporaryProfile = profile?.temporary === true;
  const joinedLabel = profile ? formatJoined(profile.createdAt) : null;
  const shownPostCount = postCount ?? (remote.status === 'loaded' ? remote.postCount : null);
  const metaParts = [
    joinedLabel ? `Joined ${joinedLabel}` : null,
    shownPostCount !== null ? `${shownPostCount} post${shownPostCount === 1 ? '' : 's'}` : null
  ].filter(Boolean);
  const wornLabel = wornTheme ? (isSelf ? `Wearing "${wornTheme.name}" 🌈` : tryingOn ? `Wearing "${wornTheme.name}" ✓ — take it off` : `Wearing "${wornTheme.name}" 🌈 — try it on`) : '';
  const wornTitle = isSelf ? 'Your active theme — open the Theme Studio' : tryingOn ? 'Take their theme off' : 'Preview Thingtime through their eyes';
  const advancedLabel = appliedAdvanced ? 'Advanced · on 🔬' : 'Advanced 🔬';

  // The native parts, shared by both layouts.
  const bannerPart = profile ? <ProfileBanner bannerUrl={profile.bannerUrl} presentation={profile.bannerPresentation} height={['140px', '220px']} /> : null;
  const avatarPart = profile ? <ProfileAvatarCircle avatarUrl={profile.avatarUrl} presentation={profile.avatarPresentation} name={getUserDisplayName(profile)} size="96px" borderWidth="4px" /> : null;
  const bioPart = profile?.bio ? <MentionText text={profile.bio} /> : null;
  const relationshipsPart = profile && !temporaryProfile ? <RelationshipControls username={profile.username} isSelf={isSelf} /> : null;
  const heatmapPart = profile && !temporaryProfile ? <ActivityHeatmap username={profile.username} /> : null;
  const filtersPart =
    profile && !temporaryProfile && advancedFilters.open ? (
      <AdvancedFilters value={advancedFilters.draft} onChange={advancedFilters.setDraft} onApply={advancedFilters.apply} onClear={advancedFilters.clear} loading={postsLoading} lockedAuthor={profile.username} />
    ) : null;
  const composerPart = profile && isSelf && user ? <PostComposer onPosted={handlePosted} /> : null;
  const postsPart = profile ? (
    <PostList
      posts={posts}
      loading={postsLoading}
      hasMore={Boolean(nextCursor)}
      onLoadMore={handleLoadMore}
      onPostChanged={handlePostChanged}
      emptyLabel={appliedAdvanced ? 'Nothing matched — loosen a filter, or try plain words ✨' : 'No posts yet 📭'}
    />
  ) : null;
  const editModal = profile && isSelf && user && !temporaryProfile ? <EditProfileModal open={editOpen} onClose={() => setEditOpen(false)} /> : null;
  const shareProfile = () => {
    if (profile) openSharePreview(`/profile/${encodeURIComponent(profile.username)}`);
  };

      <Flex px={[4, 6]} marginTop="-48px" position="relative" zIndex={1}>
        <ProfileAvatarCircle
          avatarUrl={profile.avatarUrl}
          name={profile.displayName || profile.username}
          size="96px"
          borderWidth="4px"
        />
      </Flex>

      <Box px={[4, 6]} pt={3} whiteSpace="normal">
        <Text fontFamily="heading" fontSize="2xl" fontWeight={700} letterSpacing="-0.02em" color="var(--tt-ink, #16161a)">
          {profile.displayName || profile.username}
        </Text>
        <Text fontSize="sm" color="var(--tt-muted, #9a9aa6)">
          @{profile.username}
        </Text>
        {isSelf && user && (
          <Text mt={1} fontSize="sm" color="var(--tt-text, #5a5a66)">
            {user.email} {user.emailVerified ? '✅' : '· ✉️ unverified'}
          </Text>
        )}

        {profile.bio ? (
          <Text mt={3} fontSize="sm" color="var(--tt-text, #5a5a66)" whiteSpace="pre-wrap">
            {profile.bio}
          </Text>
        ) : isSelf ? (
          <Text mt={3} fontSize="sm" color="var(--tt-muted, #9a9aa6)">
            No bio yet ✍️
          </Text>
        ) : null}

        {metaParts.length > 0 && (
          <Text mt={2} fontSize="xs" color="var(--tt-muted, #9a9aa6)">
            {metaParts.join(' · ')}
          </Text>
        )}

        {/* follower/following/friend counts + follow/friend actions (and the
        pending friend-request inbox on your own profile) */}
        <RelationshipControls username={profile.username} isSelf={isSelf} />

        {isSelf && user ? (
          <Flex mt={4} columnGap={2} rowGap={2} flexWrap="wrap">
            <Button
              mt={2}
              color="white"
              fontFamily="heading"
              fontWeight="600"
              background={RAINBOW}
              backgroundSize="calc(100px + 200%)"
              sx={{ animation: 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)' }}
              _hover={{ opacity: 0.9 }}
              borderRadius="var(--tt-radius-sm, 8px)"
            >
              Log in 🗝️ →
            </Button>
          </Link>
        </Flex>
      );
    }

    const pageShell = (children: React.ReactNode) => (
      <Flex
        minHeight="100vh"
        width="100%"
        direction="column"
        align="center"
        background="var(--tt-surface, #fafafb)"
        paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))"
        paddingBottom={16}
      >
        <Flex direction="column" width={['100%', '680px']} px={4} pt={[4, 6]}>
          {children}
        </Flex>
      </Flex>
    );

    // public mode — profile not found
    if (!isSelf && remote.status === 'missing') {
      return pageShell(
        <Flex direction="column" align="center" textAlign="center" gap={4} pt={[12, 20]}>
          <Eyebrow>Thingtime · Profile</Eyebrow>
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
              animation: RAINBOW_ANIM
            }}
          >
            Profile not found 🌫️
          </Box>
          <Text color="var(--tt-text, #5a5a66)">No one goes by @{username} here (yet).</Text>
          <Link to="/feed">
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate('/settings')}
              borderColor="var(--tt-border, #ececef)"
              _hover={{ bg: 'var(--tt-surface-alt, #f5f5f7)' }}
              borderRadius="var(--tt-radius-md, 12px)"
            >
              All settings ⚙️
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleLogout}
              borderColor="var(--tt-border, #ececef)"
              _hover={{ bg: 'var(--tt-surface-alt, #f5f5f7)' }}
              borderRadius="var(--tt-radius-sm, 8px)"
            >
              Back to the feed 🌈
            </Button>
          </Link>
        </Flex>
      );
    }

    // public mode — still loading
    if (!isSelf && remote.status !== 'loaded') {
      return pageShell(
        <>
				<Box width="100%" height={['140px', '220px']} borderRadius="var(--tt-radius-lg, 16px)" background="var(--tt-surface-alt, #f5f5f7)" />
          <Text mt={4} px={[4, 6]} fontSize="sm" color="var(--tt-muted, #9a9aa6)">
            Loading profile ⏳
          </Text>
        </>
      );
    }

    if (!profile) return null;

    return pageShell(
      <>
        {bannerPart}

        <Flex px={[4, 6]} marginTop="-48px" position="relative" zIndex={1}>
          {avatarPart}
        </Flex>

        <Box px={[4, 6]} pt={3} whiteSpace="normal">
          <Text fontFamily="heading" fontSize="2xl" fontWeight={700} letterSpacing="-0.02em" color="var(--tt-ink, #16161a)">
            {getUserDisplayName(profile)}
          </Text>
          <Text fontSize="sm" color="var(--tt-muted, #9a9aa6)">
            {getUserIdentityDetail(profile)}
          </Text>
          {isSelf && user && !temporaryProfile && user.hideEmailOnProfile === false && (
            <Text mt={1} fontSize="sm" color="var(--tt-text, #5a5a66)">
              {user.email} {user.emailVerified ? '✅' : '· ✉️ unverified'}
            </Text>
          )}

          {profile.bio ? (
            <Text mt={3} fontSize="sm" color="var(--tt-text, #5a5a66)" whiteSpace="pre-wrap">
              {bioPart}
            </Text>
          ) : isSelf && !temporaryProfile ? (
            <Text mt={3} fontSize="sm" color="var(--tt-muted, #9a9aa6)">
              No bio yet ✍️
            </Text>
          ) : null}

          {metaParts.length > 0 && (
            <Text mt={2} fontSize="xs" color="var(--tt-muted, #9a9aa6)">
              {metaParts.join(' · ')}
            </Text>
          )}

          {/* follower/following/friend counts + follow/friend actions (and the
          pending friend-request inbox on your own profile) */}
          {relationshipsPart}
          {!temporaryProfile && <Button mt={3} variant="outline" size="sm" onClick={shareProfile}>Share link & customise preview</Button>}

          {wornTheme && (
            <Box
              as="button"
              type="button"
              onClick={handleWornChipClick}
              mt={3}
              p="1.5px"
              borderRadius="999px"
              background={RAINBOW}
              backgroundSize="calc(100px + 200%)"
              sx={{ animation: RAINBOW_ANIM }}
              cursor="pointer"
              display="inline-flex"
              title={
                isSelf
                  ? 'Your active theme — open the Theme Studio'
                  : tryingOn
                    ? 'Take their theme off'
                    : 'Preview Thingtime through their eyes'
              }
            >
              <Flex
                alignItems="center"
                columnGap="6px"
                px={3}
                py="5px"
                borderRadius="999px"
                background="var(--tt-card, #fff)"
                fontSize="13px"
                fontWeight={600}
                color="var(--tt-text, #5a5a66)"
                transition="background 140ms ease"
                _hover={{ background: 'var(--tt-surface-alt, #f5f5f7)' }}
              >
                {isSelf
                  ? `Wearing "${wornTheme.name}" 🌈`
                  : tryingOn
                    ? `Wearing "${wornTheme.name}" ✓ — take it off`
                    : `Wearing "${wornTheme.name}" 🌈 — try it on`}
              </Flex>
            </Box>
          )}

          {isSelf && user?.temporary ? (
            <Flex mt={4} columnGap={2} rowGap={2} flexWrap="wrap">
              <Link to="/login">
                <Button
                  size="sm"
                  color="white"
                  fontFamily="heading"
                  fontWeight="600"
                  background={RAINBOW}
                  backgroundSize="calc(100px + 200%)"
                  sx={{ animation: RAINBOW_ANIM }}
                  _hover={{ opacity: 0.9 }}
                  borderRadius="var(--tt-radius-sm, 8px)"
                >
                  {LOGIN_TO_CLAIM_LABEL}
                </Button>
              </Link>
              <Link to="/register">
                <Button
                  size="sm"
                  variant="outline"
                  _hover={{ bg: 'var(--tt-surface-alt, #f5f5f7)' }}
                  borderRadius="var(--tt-radius-sm, 8px)"
                >
                  Create account
                </Button>
              </Link>
            </Flex>
          ) : isSelf && user ? (
            <Flex mt={4} columnGap={2} rowGap={2} flexWrap="wrap">
              <Button
                size="sm"
                onClick={() => setEditOpen(true)}
                color="white"
                fontFamily="heading"
                fontWeight="600"
                background={RAINBOW}
                backgroundSize="calc(100px + 200%)"
                sx={{ animation: RAINBOW_ANIM }}
                _hover={{ opacity: 0.9 }}
                borderRadius="var(--tt-radius-sm, 8px)"
              >
                Edit profile ✏️
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate('/settings')}
                _hover={{ bg: 'var(--tt-surface-alt, #f5f5f7)' }}
                borderRadius="var(--tt-radius-sm, 8px)"
              >
                All settings ⚙️
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleLogout}
                _hover={{ bg: 'var(--tt-surface-alt, #f5f5f7)' }}
                borderRadius="var(--tt-radius-sm, 8px)"
              >
                Log out 🗝️
              </Button>
              {!user.emailVerified && !user.temporary && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleResend}
                  color="var(--tt-rainbow-5, #a555e8)"
                  _hover={{ bg: 'var(--tt-surface-alt, #f5f5f7)' }}
                  borderRadius="var(--tt-radius-sm, 8px)"
                >
                  Resend verification email 📬
                </Button>
              )}
            </Flex>
          ) : null}
        </Box>

        {/* contribution heatmap of this profile's viewer-visible things — renders
        nothing until counts exist, so profiles with no visible activity keep
        their current layout */}
        {heatmapPart}

        <Box mt={8}>
          <Flex mb={3} px={[4, 6]} alignItems="center" columnGap={2}>
            <Eyebrow>Posts</Eyebrow>
            {!temporaryProfile && (
              <Button
                size="xs"
                variant="outline"
                marginLeft="auto"
                fontWeight={600}
                color={advancedFilters.open || appliedAdvanced ? 'var(--tt-ink, #16161a)' : 'var(--tt-text, #5a5a66)'}
                borderRadius="var(--tt-radius-sm, 8px)"
                background={advancedFilters.open ? 'var(--tt-surface-alt, #f5f5f7)' : 'var(--tt-card, #ffffff)'}
                _hover={{ background: 'var(--tt-surface-alt, #f5f5f7)' }}
                leftIcon={<SlidersHorizontal size={12} />}
                onClick={() => advancedFilters.toggle()}
              >
                {appliedAdvanced ? 'Advanced · on 🔬' : 'Advanced 🔬'}
              </Button>
            )}
          </Flex>
        ) : null}
      </Box>

          {filtersPart && <Box mb={4}>{filtersPart}</Box>}

          {composerPart && <Box mb={4}>{composerPart}</Box>}

          {postsPart}
        </Box>

        {editModal}
      </>
    );
  };

  if (interfaceMode !== 'builder' || electron) return renderNative();

  // Builder Thingtime: the same parts in the viewer's profile page. Until its
  // module arrives the native layout shows, so the page is never empty.
  return (
    <>
      <React.Suspense fallback={renderNative()}>
        <ShellPageHost
          page="profile"
          scope={{
            profile: {
              anonymous: pageState === 'anonymous',
              missing: pageState === 'missing',
              loading: pageState === 'loading',
              ready: pageState === 'ready' && !!profile,
              username: username || '',
              name: profile ? getUserDisplayName(profile) : '',
              identity: profile ? getUserIdentityDetail(profile) : '',
              email: { visible: !!(profile && isSelf && user && !temporaryProfile && user.hideEmailOnProfile === false), text: user ? `${user.email} ${user.emailVerified ? '✅' : '· ✉️ unverified'}` : '' },
              bioPlaceholder: !!(profile && !profile.bio && isSelf && !temporaryProfile),
              meta: { visible: !!profile && metaParts.length > 0, text: metaParts.join(' · ') },
              share: !!profile && !temporaryProfile,
              worn: { visible: !!profile && !!wornTheme, label: wornLabel, title: wornTitle },
              claim: { visible: !!(profile && isSelf && user?.temporary), label: LOGIN_TO_CLAIM_LABEL },
              self: !!(profile && isSelf && user && !user.temporary),
              resend: !!(profile && isSelf && user && !user.emailVerified && !user.temporary),
              filters: { visible: !!profile && !temporaryProfile, open: advancedFilters.open, active: advancedFilters.open || !!appliedAdvanced, label: advancedLabel },
              has: {
                banner: !!bannerPart,
                avatar: !!avatarPart,
                bio: !!bioPart,
                relationships: !!relationshipsPart,
                heatmap: !!heatmapPart,
                filters: !!filtersPart,
                composer: !!composerPart,
                posts: !!postsPart
              }
            }
          }}
          parts={{
            'profile-banner': bannerPart,
            'profile-avatar': avatarPart,
            'profile-bio': bioPart,
            'profile-relationships': relationshipsPart,
            'profile-heatmap': heatmapPart,
            'profile-filters': filtersPart,
            'profile-composer': composerPart,
            'profile-posts': postsPart
          }}
          handlers={{
            'profile.edit': () => setEditOpen(true),
            'profile.logout': () => void handleLogout(),
            'profile.resend': () => void handleResend(),
            'profile.share': shareProfile,
            'profile.theme': () => void handleWornChipClick(),
            'profile.filters.toggle': () => advancedFilters.toggle(),
            'profile.go': ({ input }) => {
              const target = input.to === 'login' ? '/login' : input.to === 'register' ? '/register' : input.to === 'feed' ? '/feed' : input.to === 'settings' ? '/settings' : null;
              if (target) navigate(target);
            }
          }}
        />
      </React.Suspense>
      {editModal}
    </>
  );
};
