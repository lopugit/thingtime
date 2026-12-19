import { activityInterval, clearActivityInterval, activityEvents } from '~/activity/activityManager';
import React from 'react';
import { Box, Center, Flex, Popover, PopoverTrigger, PopoverContent, Portal, Spinner, Text } from '@chakra-ui/react';
import { Bell } from 'lucide-react';
import { Link, useNavigate } from 'react-router';

import { NotificationRow } from '~/components/Notifications/NotificationRow';
import { notificationHref, type NotificationItem } from '~/components/Notifications/notificationCore';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { notificationsBadge, notificationsLabel } from '../Shell/shellScope';
import { DRAWER_POPUP_Z } from './Drawer/useDrawer';

// The nav bell 🔔: unread badge + a popover of recent notifications. The
// badge count seeds from the per-user localCache (no flash), reconciles on
// mount / window focus / notification events / a visible-tab poll, and zeroes optimistically when the
// popover opens (which also marks everything read server-side — X-style).
// The full, searchable history lives at /notifications ("See all").
//
// One NotificationsProvider (mounted by the app shell) owns the count, the
// list and the open state, so the classic bell and an app-shell navbar
// (`$ui` command `notifications.toggle`, scope shell.notifications.*) share a
// single poller and a single badge. A shell navbar opens the same list next
// to whichever control it used.

const MUTED = 'var(--tt-muted, #9a9aa6)';
const POLL_MS = 15_000;

type NotificationsState = {
  unread: number;
  items: NotificationItem[] | null;
  open: boolean;
  // The control an app-shell navbar opened the list from; null for the classic bell.
  anchor: Element | null;
  openList: (anchor?: Element | null) => void;
  toggleList: (anchor?: Element | null) => void;
  close: () => void;
  select: (item: NotificationItem) => void;
};

const NotificationsContext = React.createContext<NotificationsState | null>(null);

/** Unread count, list and open state for the signed-in viewer; zero and closed
 * outside the provider. */
export const useNotifications = () => React.useContext(NotificationsContext);

export const NotificationsProvider = ({ children }: { children: React.ReactNode }) => {
  // A temporary (unclaimed) visitor has no bell, as before.
  const currentUser = useCurrentUser();
  const user = currentUser?.temporary ? null : currentUser;
  const api = useApi();
  const navigate = useNavigate();

  const cacheKey = user ? `tt-notif-unread-${user.id}` : null;
  const [unread, setUnread] = React.useState<number>(() =>
    cacheKey ? readLocalCache<number>(cacheKey) || 0 : 0
  );
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLElement | null>(null);
  const badgeGeneration = React.useRef(0);
  const markingRead = React.useRef(false);
  const ownerRef = React.useRef(user?.id);
  ownerRef.current = user?.id;
  const [items, setItems] = React.useState<NotificationItem[] | null>(null);

  const listRef = React.useRef(api.v1.notifications.list);
  listRef.current = api.v1.notifications.list;
  const markReadRef = React.useRef(api.v1.notifications.markRead);
  markReadRef.current = api.v1.notifications.markRead;

  const setUnreadPersisted = React.useCallback(
    (count: number) => {
      setUnread(count);
      if (cacheKey) writeLocalCache(cacheKey, count);
    },
    [cacheKey]
  );

  // badge reconcile: mount + focus + events + visible-tab poll (cheap indexed count read)
  React.useEffect(() => {
    setOpen(false); setAnchor(null); setItems(null);
    if (!user) { setUnread(0); return; }
    let inFlight = false, again = false;
    let cancelled = false;
    const refresh = () => {
      if (inFlight) { again = true; return; }
      inFlight = true;
      const generation = badgeGeneration.current;
      return listRef.current({ limit: 1 })
        .then((resp: any) => {
          if (!cancelled && !markingRead.current && generation === badgeGeneration.current && typeof resp?.unreadCount === 'number') setUnreadPersisted(resp.unreadCount);
        })
        .catch(() => {})
        .finally(() => { inFlight = false; if (again && !cancelled) { again = false; refresh(); } });
    };
    setUnread(cacheKey ? readLocalCache<number>(cacheKey) || 0 : 0);
    refresh();
    // Poll only while the tab is actually being looked at — every other poller
    // in the app (MessengerPage, MessengerNotifications, ChatView) gates on
    // visibilityState, and without it a backgrounded tab keeps counting
    // notifications forever. visibilitychange re-reconciles on return, so
    // hiding the tab costs freshness for exactly as long as it stays hidden.
    const interval = activityInterval('timer:components/Nav/NotificationsBell:1', 'Notification badge', () => {
      if (document.visibilityState === 'visible') return refresh();
    }, POLL_MS);
    const onFocus = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const onRecorded = (event: Event) => {
      if ((event as CustomEvent).detail?.userId === user.id) refresh();
    };
    const onNative = (event: Event) => {
      if ((event as CustomEvent).detail?.type === 'notifications-changed') refresh();
    };
    activityEvents(window, 'events:components/Nav/NotificationsBell', 'NotificationsBell').addEventListener('thingtime:notification-recorded', onRecorded);
    activityEvents(window, 'events:components/Nav/NotificationsBell', 'NotificationsBell').addEventListener('thingtime:native-message', onNative);
    activityEvents(window, 'events:components/Nav/NotificationsBell', 'NotificationsBell').addEventListener('focus', onFocus);
    activityEvents(document, 'events:components/Nav/NotificationsBell', 'NotificationsBell').addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearActivityInterval(interval);
      activityEvents(window, 'events:components/Nav/NotificationsBell', 'NotificationsBell').removeEventListener('thingtime:notification-recorded', onRecorded);
      activityEvents(window, 'events:components/Nav/NotificationsBell', 'NotificationsBell').removeEventListener('thingtime:native-message', onNative);
      activityEvents(window, 'events:components/Nav/NotificationsBell', 'NotificationsBell').removeEventListener('focus', onFocus);
      activityEvents(document, 'events:components/Nav/NotificationsBell', 'NotificationsBell').removeEventListener('visibilitychange', onVisible);
    };
    // per-user: switcher swaps identity under the same mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const openList = React.useCallback((nextAnchor: Element | null = null) => {
    if (!ownerRef.current) return;
    setAnchor(nextAnchor);
    setOpen(true);
    badgeGeneration.current += 1;
    const ownerId = ownerRef.current;
    listRef.current({ limit: 20 })
      .then((resp: any) => {
        if (ownerRef.current !== ownerId) return;
        setItems(Array.isArray(resp?.notifications) ? resp.notifications : []);
        // opening the bell reads everything (X-style) — badge zeroes now,
        // server flips readAt in the background
        if ((resp?.unreadCount || 0) > 0) {
          markingRead.current = true;
          void markReadRef.current({ all: true }).catch(() => {}).finally(() => {
            markingRead.current = false; badgeGeneration.current += 1;
            if (ownerRef.current === ownerId) window.dispatchEvent(new CustomEvent('thingtime:notification-recorded', { detail: { userId: ownerId } }));
          });
        }
        setUnreadPersisted(0);
      })
      .catch(() => { if (ownerRef.current === ownerId) setItems((previous) => previous ?? []); });
  }, [setUnreadPersisted]);

  const close = React.useCallback(() => {
    setOpen(false);
    setAnchor(null);
  }, []);

  const openRef = React.useRef({ open, anchor });
  openRef.current = { open, anchor };
  const toggleList = React.useCallback((nextAnchor: Element | null = null) => {
    const current = openRef.current;
    if (current.open && current.anchor === nextAnchor) close();
    else openList(nextAnchor);
  }, [close, openList]);

  const select = React.useCallback((item: NotificationItem) => {
    close();
    const href = notificationHref(item);
    if (href) navigate(href);
  }, [close, navigate]);

  if (!user || user.temporary) return <Link to="/notifications" aria-label="Notification history"><Center padding={2}><Bell size={20} /></Center></Link>;

  return (
    <NotificationsContext.Provider value={value}>
      {children}
      {open && anchor ? <AnchoredNotifications state={value} anchor={anchor} /> : null}
    </NotificationsContext.Provider>
  );
};

const PANEL_SURFACE = {
  border: 'none',
  borderRadius: 'var(--tt-radius-lg, 16px)',
  boxShadow: 'var(--tt-shadow-popover, 0 12px 40px rgba(22, 22, 26, 0.14))',
  background: 'var(--tt-card, #ffffff)'
} as const;

const NotificationsList = ({ state }: { state: NotificationsState }) => (
  <Flex flexDirection="column" padding={2}>
    <Flex alignItems="center" paddingX={2} paddingY={1.5}>
      <Text
        fontFamily="mono"
        fontSize="10px"
        fontWeight={600}
        letterSpacing="0.08em"
        textTransform="uppercase"
        color={MUTED}
      >
        Notifications 🔔
      </Text>
      <Box flex={1} />
      <Link to="/notifications" onClick={state.close}>
        <Text as="span" fontSize="xs" fontWeight={600} color="var(--tt-accent, #7c5cff)" _hover={{ textDecoration: 'underline' }}>
          See all →
        </Text>
      </Link>
    </Flex>

    {state.items === null && (
      <Center paddingY={8}>
        <Spinner size="sm" color={MUTED} />
      </Center>
    )}

    {state.items !== null && state.items.length === 0 && (
      <Flex flexDirection="column" alignItems="center" rowGap={1} paddingY={8}>
        <Text fontSize="2xl">🕊️</Text>
        <Text fontSize="xs" color={MUTED}>
          All quiet — nothing new yet
        </Text>
      </Flex>
    )}

    {state.items?.map((item) => (
      <NotificationRow key={item.id} item={item} dense onClick={state.select} />
    ))}
  </Flex>
);

// The list opened from an app-shell navbar control: fixed beside that control,
// below it when it sits in the top half of the screen and above it otherwise,
// with its right edge on the control's right edge. Escape and a click outside
// close it.
const AnchoredNotifications = ({ state, anchor }: { state: NotificationsState; anchor: Element }) => {
  const panel = React.useRef<HTMLDivElement>(null);
  const [rect, setRect] = React.useState(() => anchor.getBoundingClientRect());
  const { close } = state;
  React.useEffect(() => {
    const measure = () => setRect(anchor.getBoundingClientRect());
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !panel.current?.contains(target) && !anchor.contains(target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      if (anchor instanceof HTMLElement) anchor.focus({ preventScroll: true });
    };
    window.addEventListener('resize', measure);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', measure);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape);
    };
  }, [anchor, close]);
  const below = rect.top + rect.height / 2 < window.innerHeight / 2;
  const right = Math.max(12, Math.min(window.innerWidth - rect.right, window.innerWidth - 12 - 360));
  return (
    <Portal>
      <Box
        ref={panel}
        role="dialog"
        aria-label="Notifications"
        position="fixed"
        zIndex={DRAWER_POPUP_Z}
        right={`${right}px`}
        {...(below ? { top: `${rect.bottom + 6}px` } : { bottom: `${window.innerHeight - rect.top + 6}px` })}
        width={['calc(100vw - 24px)', '360px']}
        maxWidth="calc(100vw - 24px)"
        maxHeight="70vh"
        overflowY="auto"
        {...PANEL_SURFACE}
      >
        <NotificationsList state={state} />
      </Box>
    </Portal>
  );
};

/** The classic navbar bell. It reads the shared provider, so its badge and an
 * app-shell navbar's badge are the same count. */
export const NotificationsBell = () => {
  const state = useNotifications();
  if (!state) return null;
  const { unread } = state;
  const open = state.open && !state.anchor;

  return (
    <Popover isOpen={open} onOpen={() => state.openList(null)} onClose={state.close} placement="bottom-end" isLazy>
      <PopoverTrigger>
        <Center
          ref={element => { triggerRef.current = element; }}
          as="button"
          type="button"
          position="relative"
          width="36px"
          height="36px"
          flexShrink={0}
          borderRadius="var(--tt-radius-sm, 8px)"
          cursor="pointer"
          aria-label={notificationsLabel(unread)}
          title="Notifications 🔔"
          sx={{ WebkitTapHighlightColor: 'transparent', touchAction: 'manipulation', WebkitAppRegion: 'no-drag' }}
        >
          <Bell size={16} strokeWidth={1.9} style={{ pointerEvents: 'none' }} />
          {unread > 0 && (
            <Center
              position="absolute"
              top="2px"
              right="0px"
              minWidth="15px"
              height="15px"
              paddingX="4px"
              borderRadius="999px"
              background="var(--tt-rainbow-1, #e85555)"
              color="white"
              fontSize="9px"
              fontWeight={700}
              lineHeight="1"
              pointerEvents="none"
            >
              {notificationsBadge(unread)}
            </Center>
          )}
        </Center>
      </PopoverTrigger>
      {/* Chakra's lazy mode removes children but retains a hidden dialog shell.
          A closed notification panel must not remain an active dialog. */}
      {open && <PopoverContent
        onKeyDown={event => {
          // Return Escape focus before unmount. Outside clicks retain their own
          // target; an IME Escape remains available to the composing control.
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.currentTarget.contains(document.activeElement)) triggerRef.current?.focus();
        }}
        width={['calc(100vw - 24px)', '360px']}
        maxWidth="calc(100vw - 24px)"
        maxHeight="70vh"
        overflowY="auto"
        {...PANEL_SURFACE}
        _focusVisible={{ outline: 'none' }}
      >
        <Flex flexDirection="column" padding={2}>
          <Flex alignItems="center" paddingX={2} paddingY={1.5}>
            <Text
              fontFamily="mono"
              fontSize="10px"
              fontWeight={600}
              letterSpacing="0.08em"
              textTransform="uppercase"
              color={MUTED}
            >
              Notifications 🔔
            </Text>
            <Box flex={1} />
            <Link to="/notifications?source=account" onClick={() => setOpen(false)}>
              <Text as="span" fontSize="xs" fontWeight={600} color="var(--tt-accent, #7c5cff)" _hover={{ textDecoration: 'underline' }}>
                See all →
              </Text>
            </Link>
          </Flex>

          {items === null && (
            <Center paddingY={8}>
              <Spinner size="sm" color={MUTED} />
            </Center>
          )}

          {items !== null && items.length === 0 && (
            <Flex flexDirection="column" alignItems="center" rowGap={1} paddingY={8}>
              <Text fontSize="2xl">🕊️</Text>
              <Text fontSize="xs" color={MUTED}>
                All quiet — nothing new yet
              </Text>
            </Flex>
          )}

          {items?.map((item) => (
            <NotificationRow key={item.id} item={item} dense onClick={handleItemClick} />
          ))}
        </Flex>
      </PopoverContent>}
    </Popover>
  );
};
