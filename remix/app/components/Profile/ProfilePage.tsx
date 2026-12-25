import { PresentedImage } from '~/components/Media/PresentedImage';
import type { ImagePresentation } from '~/components/Media/imagePresentation';
import { openSharePreview } from '~/components/Sharing/sharePreviewLink';
import React from 'react';
import { Box, Button, Center, Flex, Text } from '@chakra-ui/react';
import { Link, useNavigate } from 'react-router';
import { CalendarDays, Share, SlidersHorizontal } from 'lucide-react';

import { AdminUserBadges } from '~/components/Badges/AdminUserBadges';
import { NameWithSlot, UserBadges } from '~/components/Badges/UserBadges';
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
import { useNavVariant, useProfileLayout } from '~/components/Nav/useNavVariant';
import { visitorProfileHandlers, type ShellCommandHandlers } from '~/components/Shell/shellCommands';
import { useOwnerProfileDocument } from '~/components/Shell/useOwnerProfileDocument';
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
export const ProfileBanner = (props: { bannerUrl: string | null; presentation?: ImagePresentation | null; height: string | string[]; radius?: string | string[] }) => {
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
export const ProfileAvatarCircle = (props: { avatarUrl: string | null; presentation?: ImagePresentation | null; name: string; size: string | string[]; fontSize?: string; borderWidth?: string; ringColor?: string }) => {
  const src = (props.avatarUrl || '').trim();
  const initial = (props.name || '?').trim().charAt(0).toUpperCase() || '?';

  return (
    <Center
      flexShrink={0}
      width={props.size}
      height={props.size}
      borderRadius="999px"
      overflow="hidden"
      border={props.borderWidth ? `${props.borderWidth} solid ${props.ringColor || 'var(--tt-card, #ffffff)'}` : undefined}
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

// A section: the 680px column, edge to edge on a phone and with a 16px gutter
// from sm. INSET is the one text inset; GUTTER keeps native cards off a phone's edge.
const SECTION = { width: '100%', maxWidth: '712px', marginX: 'auto', paddingX: [0, 4] };
const INSET = [4, 6];
const GUTTER = [4, 0];
const BANNER_RADIUS = ['0', 'var(--tt-radius-lg, 16px)'];
const QUIET_HOVER = { bg: 'var(--tt-surface-hover, #ececee)' };
const RAINBOW_BUTTON = {
  color: 'white',
  fontFamily: 'heading',
  fontWeight: '600',
  background: RAINBOW,
  backgroundSize: 'calc(100px + 200%)',
  sx: { animation: RAINBOW_ANIM },
  _hover: { opacity: 0.9 },
  _active: { opacity: 0.75 },
  borderRadius: 'var(--tt-radius-sm, 8px)'
};

const RainbowTitle = (props: { children: React.ReactNode }) => (
  <Box as="h1" fontFamily="heading" fontSize="2xl" fontWeight={700} letterSpacing="-0.02em" background={RAINBOW_TEXT} backgroundSize="calc(100px + 200%)" sx={{ WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent', animation: RAINBOW_ANIM }}>
    {props.children}
  </Box>
);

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

        const page: PublicPost[] = mergeReactionOverlays(startedAt, Array.isArray(resp?.posts) ? resp.posts : []);
        setPosts((prev) => appendPostsDeduped(cursor ? prev : [], page));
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
      lopu({ type: 'toast:account-switched', title: `Logged out — switched to ${getUserMention(resp.user)} ✨`, status: 'success', duration: 6000 });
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

  // Another person's profile draws the layout they share, unless the viewer
  // turned that off. The server decides who may read it (customPageId).
  const profileLayout = useProfileLayout();
  const showsOwnerLayout = !isSelf && !!username && !electron && profileLayout.layout !== 'mine';
  const remoteProfile = remote.status === 'loaded' ? remote.profile : null;
  const customPageId = (showsOwnerLayout && remoteProfile?.customPageId) || null;
  const layoutKnown = showsOwnerLayout && profileLayout.ready;
  const ownerPage = useOwnerProfileDocument(layoutKnown ? customPageId : null, layoutKnown ? remoteProfile?.id || null : null);
  const ownerPagePending = !!customPageId && (!profileLayout.ready || ownerPage.pending);
  const foreign = ownerPage.document ? { document: ownerPage.document, limits: ownerPage.limits } : undefined;
  React.useEffect(() => {
    if (customPageId) void loadShellPageHost();
  }, [customPageId]);

  // What the page shows: signed out with no username, no such profile, still
  // loading someone else's profile, or the profile.
  const pageState = !user && !username ? 'anonymous' : !isSelf && remote.status === 'missing' ? 'missing' : !isSelf && (remote.status !== 'loaded' || ownerPagePending) ? 'loading' : 'ready';

  const profile =
    pageState !== 'ready'
      ? null
      : isSelf && user
        ? {
            id: user.id,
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
  const bannerPart = profile ? <ProfileBanner bannerUrl={profile.bannerUrl} presentation={profile.bannerPresentation} height={['140px', '220px']} radius={BANNER_RADIUS} /> : null;
  const avatarPart = profile ? <ProfileAvatarCircle avatarUrl={profile.avatarUrl} presentation={profile.avatarPresentation} name={getUserDisplayName(profile)} size={['88px', '120px']} fontSize="4xl" borderWidth="4px" ringColor="var(--tt-surface, #fafafb)" /> : null;
  const bioPart = profile?.bio ? <MentionText text={profile.bio} /> : null;
  const badgesPart = profile && !temporaryProfile ? <UserBadges userId={profile.id} /> : null;
  // The admin's badge control rides with the counts, so saved profile pages show it too.
  const relationshipsPart =
    profile && !temporaryProfile ? (
      <>
        <RelationshipControls username={profile.username} isSelf={isSelf} />
        {user?.isAdmin && <AdminUserBadges key={profile.id} userId={profile.id} label={getUserDisplayName(profile)} />}
      </>
    ) : null;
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

  const loadingView = (
    <Box {...SECTION}>
      <Box width="100%" height={['140px', '220px']} mt={[0, 4]} borderRadius={BANNER_RADIUS} background="var(--tt-surface-alt, #f5f5f7)" />
      <Text mt={4} px={INSET} fontSize="sm" color="var(--tt-muted, #9a9aa6)">
        Loading profile ⏳
      </Text>
    </Box>
  );

  // The native layout: the same sections, top to bottom, as the Builder page
  // (schemas/thingtimeApp/profilePageComponent.ts). Keep the two in step.
  const renderNative = (): React.ReactNode => {
    // logged-out visitor with no username param
    if (!user && !username) {
      return (
        <Box {...SECTION}>
          <Flex minHeight="calc(100vh - 200px)" width="100%" align="center" justify="center" direction="column" textAlign="center" gap={4} px={4}>
            <Box fontFamily="heading" fontSize="xs" fontWeight="600" letterSpacing="0.14em" textTransform="uppercase" color="var(--tt-muted, #9a9aa6)">
              Thingtime · Profile
            </Box>
            <RainbowTitle>You're not logged in ✨</RainbowTitle>
            <Text color="var(--tt-text, #5a5a66)">Log in to see your things.</Text>
            <Link to="/login">
              <Button mt={2} {...RAINBOW_BUTTON}>
                Log in 🗝️ →
              </Button>
            </Link>
          </Flex>
        </Box>
      );
    }

    // public mode — profile not found
    if (!isSelf && remote.status === 'missing') {
      return (
        <Box {...SECTION}>
          <Flex direction="column" align="center" textAlign="center" gap={4} px={4} pt={[16, '104px']}>
            <Eyebrow>Thingtime · Profile</Eyebrow>
            <RainbowTitle>Profile not found 🌫️</RainbowTitle>
            <Text color="var(--tt-text, #5a5a66)">No one goes by @{username} here (yet).</Text>
            <Link to="/feed">
              <Button variant="outline" _hover={QUIET_HOVER}>
                Back to the feed 🌈
              </Button>
            </Link>
          </Flex>
        </Box>
      );
    }

    // public mode — still loading
    if (pageState === 'loading') return loadingView;

    if (!profile) return null;

    return (
      <>
        {/* Header: banner, picture, name, details and actions. */}
        <Box {...SECTION}>
          <Box pt={[0, 4]}>{bannerPart}</Box>

          <Flex px={INSET} alignItems="flex-start" justifyContent="space-between" columnGap={3} minHeight="44px" position="relative">
            <Flex flexShrink={0} marginTop={['-44px', '-60px']}>
              {avatarPart}
            </Flex>
            <Flex flexWrap="wrap" justifyContent="flex-end" gap={2} pt={3} marginLeft="auto">
              {!temporaryProfile && (
                <Button variant="outline" _hover={QUIET_HOVER} leftIcon={<Share size={14} />} iconSpacing="6px" title="Share link & customise preview" onClick={shareProfile}>
                  Share
                </Button>
              )}
              {isSelf && user && !user.temporary && (
                <Button onClick={() => setEditOpen(true)} {...RAINBOW_BUTTON}>
                  Edit profile ✏️
                </Button>
              )}
            </Flex>
          </Flex>

          <Box px={INSET} pt={3} whiteSpace="normal">
            <NameWithSlot slot={badgesPart}>
              <Text as="h1" fontFamily="heading" fontSize="2xl" fontWeight={800} lineHeight={1.2} letterSpacing="-0.02em" color="var(--tt-ink, #16161a)" overflowWrap="anywhere">
                {getUserDisplayName(profile)}
              </Text>
            </NameWithSlot>
            <Text mt="2px" fontSize="15px" color="var(--tt-muted, #9a9aa6)" overflowWrap="anywhere">
              {getUserIdentityDetail(profile)}
            </Text>
            {isSelf && user && !temporaryProfile && user.hideEmailOnProfile === false && (
              <Text mt={1} fontSize="sm" color="var(--tt-text, #5a5a66)">
                {user.email} {user.emailVerified ? '✅' : '· ✉️ unverified'}
              </Text>
            )}

            {profile.bio ? (
              <Text mt={3} fontSize="15px" lineHeight={1.45} color="var(--tt-ink, #16161a)" whiteSpace="pre-wrap" overflowWrap="anywhere">
                {bioPart}
              </Text>
            ) : isSelf && !temporaryProfile ? (
              <Text mt={3} fontSize="15px" lineHeight={1.45} color="var(--tt-muted, #9a9aa6)">
                No bio yet ✍️
              </Text>
            ) : null}

            {metaParts.length > 0 && (
              <Flex as="p" mt="10px" alignItems="center" columnGap="6px" fontSize="13px" color="var(--tt-muted, #9a9aa6)">
                <CalendarDays size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                {metaParts.join(' · ')}
              </Flex>
            )}

            {/* follower/following/friend counts + follow/friend actions (and the
            pending friend-request inbox on your own profile) */}
            {relationshipsPart}

            {wornTheme && (
              <Box as="button" type="button" onClick={handleWornChipClick} mt={3} p="1.5px" borderRadius="999px" background={RAINBOW} backgroundSize="calc(100px + 200%)" sx={{ animation: RAINBOW_ANIM }} cursor="pointer" display="inline-flex" title={wornTitle}>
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
                  {wornLabel}
                </Flex>
              </Box>
            )}

            {isSelf && user?.temporary ? (
              <Flex mt={4} gap={2} flexWrap="wrap">
                <Link to="/login">
                  <Button {...RAINBOW_BUTTON}>{LOGIN_TO_CLAIM_LABEL}</Button>
                </Link>
                <Link to="/register">
                  <Button variant="outline" _hover={QUIET_HOVER}>
                    Create account
                  </Button>
                </Link>
              </Flex>
            ) : isSelf && user ? (
              <Flex mt={4} gap={2} flexWrap="wrap">
                <Button variant="outline" onClick={() => navigate('/settings')} _hover={QUIET_HOVER}>
                  All settings ⚙️
                </Button>
                <Button variant="outline" onClick={handleLogout} _hover={QUIET_HOVER}>
                  Log out 🗝️
                </Button>
                {!user.emailVerified && !user.temporary && (
                  <Button variant="outline" onClick={handleResend} color="var(--tt-rainbow-5, #a555e8)" _hover={QUIET_HOVER}>
                    Resend verification email 📬
                  </Button>
                )}
              </Flex>
            ) : null}
          </Box>
        </Box>

        {/* Activity: the contribution heatmap of this profile's viewer-visible
        things — renders nothing until counts exist. */}
        {heatmapPart && <Box {...SECTION}>{heatmapPart}</Box>}

        {/* Composer, on your own profile. */}
        {composerPart && (
          <Box {...SECTION}>
            <Box pt={6} px={GUTTER}>
              {composerPart}
            </Box>
          </Box>
        )}

        {/* Posts: one tab over a hairline, the advanced search, the list. */}
        <Box {...SECTION}>
          <Flex mt={6} px={INSET} alignItems="center" columnGap={2} borderBottom="1px solid var(--tt-border-light, #ececef)">
            <Flex as="h2" direction="column" height="48px">
              <Flex flex="1" alignItems="center" pt="3px" fontFamily="heading" fontSize="15px" fontWeight={700} color="var(--tt-ink, #16161a)">
                Posts
              </Flex>
              <Box height="3px" borderRadius="3px 3px 0 0" background={RAINBOW} backgroundSize="calc(100px + 200%)" sx={{ animation: RAINBOW_ANIM }} aria-hidden="true" />
            </Flex>
            {!temporaryProfile && (
              <Button
                variant="outline"
                marginLeft="auto"
                color={advancedFilters.open || appliedAdvanced ? 'var(--tt-ink, #16161a)' : 'var(--tt-text, #5a5a66)'}
                background={advancedFilters.open ? 'var(--tt-surface-hover, #ececee)' : undefined}
                _hover={QUIET_HOVER}
                leftIcon={<SlidersHorizontal size={14} />}
                iconSpacing="6px"
                aria-expanded={advancedFilters.open}
                onClick={() => advancedFilters.toggle()}
              >
                {advancedLabel}
              </Button>
            )}
          </Flex>

          {filtersPart && (
            <Box pt={4} px={GUTTER}>
              {filtersPart}
            </Box>
          )}

          <Box pt={4} px={GUTTER}>
            {postsPart}
          </Box>
        </Box>
      </>
    );
  };

  // The page frame, shared by both layouts: full height, the page colour and
  // room for the navigation. Sections (and any Builder block between them)
  // span its full width.
  const frame = (children: React.ReactNode) => (
    <Flex minHeight="100vh" width="100%" direction="column" background="var(--tt-surface, #fafafb)" paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))" paddingBottom={16}>
      {children}
    </Flex>
  );

  const handlers: ShellCommandHandlers = {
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
  };

  // Until it is known whether the owner shares a layout, the plain loading
  // view stands in, so the viewer's own Builder page never flashes first.
  if (!foreign && (interfaceMode !== 'builder' || electron || (showsOwnerLayout && pageState === 'loading')))
    return (
      <>
        {frame(renderNative())}
        {editModal}
      </>
    );

  // Builder Thingtime: the same parts in the viewer's profile page, or in the
  // layout the profile's owner shares (in every interface mode). Until its
  // module arrives the native layout shows, so the page is never empty.
  return (
    <>
      {frame(
      <React.Suspense fallback={foreign ? loadingView : renderNative()}>
        <ShellPageHost
          key={foreign ? 'owner' : 'mine'}
          page="profile"
          foreign={foreign}
          scope={{
            profile: {
              anonymous: pageState === 'anonymous',
              missing: pageState === 'missing',
              loading: pageState === 'loading',
              ready: pageState === 'ready' && !!profile,
              username: username || '',
              name: profile ? getUserDisplayName(profile) : '',
              identity: profile ? getUserIdentityDetail(profile) : '',
              email: { visible: !!(profile && isSelf && user && !temporaryProfile && user.hideEmailOnProfile === false), text: isSelf && user ? `${user.email} ${user.emailVerified ? '✅' : '· ✉️ unverified'}` : '' },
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
                badges: !!badgesPart,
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
            'profile-badges': badgesPart,
            'profile-bio': bioPart,
            'profile-relationships': relationshipsPart,
            'profile-heatmap': heatmapPart,
            'profile-filters': filtersPart,
            'profile-composer': composerPart,
            'profile-posts': postsPart
          }}
          handlers={foreign ? visitorProfileHandlers(handlers) : handlers}
        />
      </React.Suspense>
      )}
      {editModal}
    </>
  );
};
