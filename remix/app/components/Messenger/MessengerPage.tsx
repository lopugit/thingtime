import { subscribeBackgroundRefresh } from '~/hooks/backgroundRefresh';
import React from 'react';
import { Box, Button, Checkbox, Flex } from '@chakra-ui/react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';

import { LopuChatView } from '../Lopu/LopuChatView';
import { useLopu } from '../Lopu/useLopu';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import type { ShellMessagesScope } from '~/components/Shell/shellScope';
import { isElectronDesktop } from '~/utils/electronBridge';
import { useIsMobileViewport } from '../Nav/Drawer/useDrawer';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { ChatDetailsDrawer } from './ChatDetailsDrawer';
import { AiConnectionsModal } from './AiConnectionsModal';
import { ChatView } from './ChatView';
import { InboxSearchInput, InboxSearchResults, InboxSidebar, useInboxSearch } from './InboxSidebar';
import { UserBadges } from '~/components/Badges/UserBadges';
import { chatAvatarMembers, chatRowFields, inboxConversations } from './chatRowFields';
import { PresentedImage } from '../Media/PresentedImage';
import {
  BrowseChannelsModal,
  CommunityCreateModal,
  CommunityJoinModal,
  InputModal,
  InvitePeopleModal,
  NewChannelModal,
  NewChatModal,
  type InputModalRequest
} from './MessengerModals';
import { RequestsView } from './RequestsView';
import { SectionMenu, SlackSidebar, SpaceSettingsMenu, SpacesAddMenu, type SlackSidebarProps } from './SlackSidebar';
import { channelMenu, spacesListFields } from './spaceRowFields';
import { MESSENGER_REFRESH_EVENT, modeKey, readChatList, readCommunities, writeChatList, writeCommunities, writeUnread } from './messengerCache';
import { chatDisplayName, directPersonId, isLopuAiSource, type ChatSummary, type Community, type MessengerMode } from './messengerTypes';
import { messengerVisibleChats, showLopuChatsKey } from './conversationVisibility';
import { useMessengerApi } from './useMessengerApi';

const LIST_POLL_MS = 15_000;

// Builder Thingtime draws the viewer's Messages page (Shell/ShellPageHost.tsx,
// schemas/thingtimeApp/messagesPageComponent.ts) around the same native parts.
// Its module loads early when Builder mode is cached, and only then.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

// The Messenger page: one data spine (chat list + communities, cache-seeded,
// visibility-aware polling) feeding two presentations — Spaces (Slack-style
// workspaces with channels/sections/threads) and Chats (FB-Messenger-style
// inbox with requests) — swapped by the header toggle. Desktop is a two-pane
// split; mobile pushes between list → conversation → details.
export const MessengerPage = () => {
  const user = useCurrentUser();
  const userId = user?.id || null;
  const api = useMessengerApi();
  const lopu = useLopu();
  const isMobile = useIsMobileViewport();
  const { mode: interfaceMode } = useNavVariant();
  const electron = useElectronDesktop();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const locationKey = useLocation().key;

	const [mode, setMode] = React.useState<MessengerMode>(() => (readLocalCache<MessengerMode>(modeKey(userId)) === 'slack' ? 'slack' : 'messenger'));
  const [lopuPreference, setLopuPreference] = React.useState(() => ({
    userId,
    show: readLocalCache<boolean>(showLopuChatsKey(userId)) === true
  }));
  // Resolve the current account before rendering, including account switches.
  const showLopuChats = lopuPreference.userId === userId
    ? lopuPreference.show
    : readLocalCache<boolean>(showLopuChatsKey(userId)) === true;
  const [chats, setChats] = React.useState<ChatSummary[]>(() => readChatList(userId));
  const [communities, setCommunities] = React.useState<Community[]>(() => readCommunities(userId));
  const [requestsCount, setRequestsCount] = React.useState(0);
  const [selectedChatId, setSelectedChatId] = React.useState<string | null>(searchParams.get('chat'));
  const [activeCommunityId, setActiveCommunityId] = React.useState<string | null>(null);
  const [showRequests, setShowRequests] = React.useState(searchParams.get('view') === 'requests');
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const [aiConnectionsOpen, setAiConnectionsOpen] = React.useState(false);
  const [inputRequest, setInputRequest] = React.useState<InputModalRequest | null>(null);
  const [modal, setModal] = React.useState<
    | { kind: 'new-dm' }
    | { kind: 'new-group' }
    | { kind: 'new-community' }
    | { kind: 'join-community' }
    | { kind: 'new-channel'; sectionId: string | null }
    | { kind: 'browse-channels' }
    | { kind: 'invite' }
    | null
  >(null);

  const visibleChats = messengerVisibleChats(chats, showLopuChats);

  const selectedChat = chats.find((c) => c.id === selectedChatId) || null;
  const activeCommunity = communities.find((c) => c.id === activeCommunityId) || communities[0] || null;

  const refresh = React.useCallback(async () => {
    try {
      const [chatsPayload, communitiesPayload] = await Promise.all([api.listChats(), api.communities()]);
      setChats(chatsPayload.chats || []);
      setRequestsCount(chatsPayload.requestsCount || 0);
      setCommunities(communitiesPayload.communities || []);
      writeChatList(userId, chatsPayload.chats || []);
      writeCommunities(userId, communitiesPayload.communities || []);
      writeUnread(userId, chatsPayload.totalUnread || 0);
      // the global notifier skips polling while this page is open — feed the
      // nav badge from here instead
      window.dispatchEvent(
        new CustomEvent('thingtime:messenger-unread', {
          detail: { total: chatsPayload.totalUnread || 0, requests: chatsPayload.requestsCount || 0 }
        })
      );
    } catch (err: any) {
      // guests get bounced by the route loader; transient errors keep cache
      if (err?.error === 'Unauthorized') navigate('/login');
    }
  }, [api, navigate, userId]);

  React.useEffect(() => {
    let pending = false;
    const poll = async () => {
      if (pending) return;
      pending = true;
      try { await refresh(); } finally { pending = false; }
    };
    const unsubscribe = subscribeBackgroundRefresh(`messenger-list:${userId}`, poll, LIST_POLL_MS);
    const onRefreshEvent = () => { void poll(); };
    window.addEventListener(MESSENGER_REFRESH_EVENT, onRefreshEvent);
    return () => {
      unsubscribe();
      window.removeEventListener(MESSENGER_REFRESH_EVENT, onRefreshEvent);
    };
  }, [refresh, userId]);

  // deep links stay shareable: ?chat= opens a conversation (&thread= its
  // thread), ?view=requests (the drawer's Requests entry) opens the requests
  // pane. A request notification sends both: the chat opens once it is accepted.
  const linkedChat = searchParams.get('chat');
  const linkedThread = searchParams.get('thread');
  const linksRequests = searchParams.get('view') === 'requests';
  const linkedChatListed = !!linkedChat && chats.some((c) => c.id === linkedChat);
  React.useEffect(() => {
    if (linksRequests && !linkedChatListed) {
      setShowRequests(true);
      setSelectedChatId(null);
    } else if (linkedChat) {
      setShowRequests(false);
      setSelectedChatId(linkedChat);
    }
    // a chat newer than this list: read the list now, not at the next poll
    if (linkedChat && !linkedChatListed) window.dispatchEvent(new Event(MESSENGER_REFRESH_EVENT));
  }, [linkedChat, linksRequests, linkedChatListed, locationKey]);
  // A new object per navigation, so the same link opens its thread again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const openThread = React.useMemo(() => ({ id: linkedThread }), [linkedThread, locationKey]);

  const selectChat = (chat: ChatSummary | string | null) => {
    const id = typeof chat === 'string' ? chat : chat?.id || null;
    setSelectedChatId(id);
    setShowRequests(false);
    setSearchParams(id ? { chat: id } : {}, { replace: true });
    if (id) void refresh();
  };

  const switchMode = (next: MessengerMode) => {
    setMode(next);
    if (next === 'slack' && selectedChat?.communityId !== activeCommunity?.id) selectChat(null);
    writeLocalCache(modeKey(userId), next);
  };

  const startDm = async (person: { id: string; username: string }) => {
    try {
      const payload = await api.createChat({ chatType: 'dm', memberIds: [person.id] });
      await refresh();
      selectChat(payload.chat.id);
    } catch (err: any) {
      lopu({ title: err?.error || 'Could not start the chat 😞', status: 'error' });
    }
  };

  // Lopu is messaged like a person: its fixed 1:1 chat is found or created
  const startLopu = async () => {
    try {
      const payload = await api.openLopuChat();
      await refresh();
      selectChat(payload.chat.id);
    } catch (err: any) {
      lopu({ title: err?.error || err?.message || 'Could not open your chat with Lopu 😞', status: 'error' });
    }
  };

  const modeToggle = (
		<Flex background="var(--tt-surface-alt, #f2f2f5)" borderRadius="var(--tt-radius-pill, 999px)" padding="3px" gap={0} flexShrink={0}>
      {(
        [
          ['slack', '🏛️ Spaces'],
          ['messenger', '💬 Chats']
        ] as [MessengerMode, string][]
      ).map(([id, label]) => (
        <Button
          key={id}
          size="xs"
          variant="ghost"
          onClick={() => switchMode(id)}
          background={mode === id ? 'var(--tt-card, #ffffff)' : 'transparent'}
          boxShadow={mode === id ? 'var(--tt-shadow-card, 0 1px 4px rgba(0,0,0,0.08))' : 'none'}
          borderRadius="var(--tt-radius-pill, 999px)"
          fontWeight={700}
          fontSize="12px"
          color={mode === id ? 'var(--tt-ink, #17171c)' : 'var(--tt-muted, #9a9aa6)'}
        >
          {label}
        </Button>
      ))}
    </Flex>
  );

  const openRequests = () => {
    setShowRequests(true);
    setSelectedChatId(null);
    setSearchParams({}, { replace: true });
  };
  // The Builder page's own people search (the native inbox keeps its own).
  const search = useInboxSearch(api, true);

  // Spaces: the native sidebar's props; the Builder page draws its menus too.
  const [spacesCollapsed, setSpacesCollapsed] = React.useState<Record<string, boolean>>({});
  const slackProps: SlackSidebarProps = {
    communities,
    activeCommunityId: activeCommunity?.id || null,
    onSelectCommunity: (id) => {
      setActiveCommunityId(id);
      if (selectedChat?.communityId !== id) selectChat(null);
    },
    chats: visibleChats,
    viewerId: userId,
    selectedChatId,
    onSelectChat: selectChat,
    onCreateCommunity: () => setModal({ kind: 'new-community' }),
    onJoinCommunity: () => setModal({ kind: 'join-community' }),
    onCreateChannel: (sectionId) => setModal({ kind: 'new-channel', sectionId: sectionId ?? null }),
    onBrowseChannels: () => setModal({ kind: 'browse-channels' }),
    onInvitePeople: () => setModal({ kind: 'invite' }),
    onCommunitySettings: () => setModal({ kind: 'invite' }),
    onRenameChat: (chat) =>
        setInputRequest({
          title: 'Rename channel',
          placeholder: 'channel-name',
          initial: chat.name || '',
          submitLabel: 'Rename',
          onSubmit: (name) =>
            api
              .updateChat({ id: chat.id, name })
              .then(() => refresh())
              .catch((err: any) => lopu({ title: err?.error || 'Rename failed 😞', status: 'error' }))
        }),
    onCreateSection: () =>
        setInputRequest({
          title: 'New section',
          placeholder: 'Section name',
          submitLabel: 'Create',
          maxLength: 60,
          onSubmit: (name) => {
            if (!activeCommunity) return;
            api
              .sections({ communityId: activeCommunity.id, create: { name } })
              .then(() => refresh())
              .catch((err: any) => lopu({ title: err?.error || 'Section did not create 😞', status: 'error' }));
          }
        }),
    onRenameSection: (sectionId, currentName) =>
        setInputRequest({
          title: 'Rename section',
          placeholder: 'Section name',
          initial: currentName,
          submitLabel: 'Rename',
          maxLength: 60,
          onSubmit: (name) => {
            if (!activeCommunity) return;
            api
              .sections({ communityId: activeCommunity.id, rename: { id: sectionId, name } })
              .then(() => refresh())
              .catch((err: any) => lopu({ title: err?.error || 'Rename failed 😞', status: 'error' }));
          }
        }),
    onNewDm: () => setModal({ kind: 'new-dm' }),
    collapsed: spacesCollapsed,
    onToggleSection: (key) => setSpacesCollapsed((previous) => ({ ...previous, [key]: !previous[key] }))
  };

	const sidebar =
		mode === 'slack' ? (
    <SlackSidebar {...slackProps} />
  ) : (
    <InboxSidebar
      api={api}
      chats={visibleChats}
      viewerId={userId}
      selectedChatId={selectedChatId}
      requestsCount={requestsCount}
      onSelectChat={selectChat}
      onOpenRequests={openRequests}
      onNewGroup={() => setModal({ kind: 'new-group' })}
      onStartDm={startDm}
      onStartLopu={startLopu}
    />
  );

  const mainPane = showRequests ? (
    <RequestsView
      api={api}
      viewerId={userId}
      onBack={() => setShowRequests(false)}
      onAccepted={(chatId) => {
        void refresh().then(() => selectChat(chatId));
      }}
      onChanged={() => void refresh()}
    />
  ) : selectedChat && isLopuAiSource(selectedChat.externalSource) ? (
    // a Lopu conversation IS the assistant chat: the same streamed view as
    // /lopu, minus its conversation list (this page's sidebar is that list)
    <Flex direction="column" height="100%" minWidth={0}>
      <Flex align="center" gap={2} paddingX={3} paddingY={2} borderBottom="1px solid var(--tt-border-light, #f3f3f5)" flexShrink={0}>
        {isMobile ? (
          <Button size="sm" variant="ghost" onClick={() => selectChat(null)} aria-label="Back">
            ←
          </Button>
        ) : null}
        <Box minWidth={0} flex={1} fontWeight={700} fontSize="15px" overflow="hidden" textOverflow="ellipsis" whiteSpace="nowrap">
          🦄 {chatDisplayName(selectedChat, userId)}
        </Box>
        <Button as={Link} to={`/lopu/${encodeURIComponent(selectedChat.id)}`} size="xs" variant="ghost" title="Open in Lopu" aria-label="Open in Lopu">
          ⤢
        </Button>
      </Flex>
      <Box flex={1} minHeight={0}>
        <LopuChatView chatId={selectedChat.id} showConversations={false} />
      </Box>
    </Flex>
  ) : selectedChat ? (
    <ChatView
      key={selectedChat.id}
      openThread={selectedChat.id === linkedChat ? openThread : undefined}
      api={api}
      chatSummary={selectedChat}
      mode={mode}
      onBack={isMobile ? () => selectChat(null) : undefined}
      onOpenDetails={() => setDetailsOpen(true)}
      onChatsChanged={() => void refresh()}
    />
  ) : null;
  const emptyIcon = mode === 'slack' ? '🏛️' : '💬';
  const emptyText = mode === 'slack' ? 'Pick a channel, or create a community to get the party started' : 'Pick a conversation, or search for someone to message';
  const emptyPane = (
    <Flex align="center" justify="center" height="100%" color="var(--tt-muted, #9a9aa6)" fontSize="14px" paddingX={8}>
      <Box textAlign="center" whiteSpace="normal">
        <Box fontSize="40px" marginBottom={2}>
          {emptyIcon}
        </Box>
        {emptyText}
      </Box>
    </Flex>
  );

  const lopuToggle = (
    <Checkbox
      size="md"
      colorScheme="purple"
      sx={{ '& .chakra-checkbox__control': { borderColor: 'var(--tt-muted, #9a9aa6)' }, '& .chakra-checkbox__label': { fontSize: '13px' } }}
      isChecked={showLopuChats}
      onChange={(event) => {
        const show = event.target.checked;
        setLopuPreference({ userId, show });
        writeLocalCache(showLopuChatsKey(userId), show);
      }}
    >
      Show Lopu chats
    </Checkbox>
  );

  const showSidebar = !isMobile || (!selectedChat && !showRequests);
  const showMain = !isMobile || selectedChat || showRequests;

  const renderNative = (modals: React.ReactNode) => (
    <Flex
      direction="column"
      height="100dvh"
      paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))"
      maxWidth="1400px"
      marginX="auto"
      width="100%"
    >
      <Flex
        flex={1}
        minHeight={0}
        boxShadow={{ md: 'var(--tt-shadow-card)' }}
        borderRadius={{ md: 'var(--tt-radius-lg, 16px)' }}
        margin={{ md: 3 }}
        marginTop={{ base: 0, md: 3 }}
        overflow="hidden"
        background="var(--tt-card, #ffffff)"
      >
        {showSidebar ? (
          <Flex
            direction="column"
            width={{ base: '100%', md: mode === 'slack' ? '300px' : '340px' }}
            flexShrink={0}
            borderRight={{ md: '1px solid var(--tt-border-light, #f3f3f5)' }}
            minHeight={0}
          >
						<Flex align="center" justify="center" padding={2} borderBottom="1px solid var(--tt-border-light, #f3f3f5)" position="relative">
              {modeToggle}
              <Button
                size="xs"
                variant="ghost"
                position="absolute"
                right={2}
                borderRadius="var(--tt-radius-pill, 999px)"
                onClick={() => setAiConnectionsOpen(true)}
                aria-label="Connect AI apps"
                title="Connect ChatGPT and Claude"
              >
                ✦ AI
              </Button>
            </Flex>
            <Box paddingX={3} paddingY={2} borderBottom="1px solid var(--tt-border-light, #f3f3f5)">
              {lopuToggle}
            </Box>
            <Box flex={1} minHeight={0}>
              {sidebar}
            </Box>
          </Flex>
        ) : null}
        {showMain ? (
          <Box flex={1} minWidth={0} position="relative">
            {mainPane || emptyPane}
          </Box>
        ) : null}
      </Flex>
      {modals}
    </Flex>
  );

  const modals = (
    <>
      <NewChatModal
        isOpen={modal?.kind === 'new-dm' || modal?.kind === 'new-group'}
        groupOnly={modal?.kind === 'new-group'}
        onClose={() => setModal(null)}
        api={api}
        onCreated={(chatId) => void refresh().then(() => selectChat(chatId))}
      />
      <CommunityCreateModal
        isOpen={modal?.kind === 'new-community'}
        onClose={() => setModal(null)}
        api={api}
        onCreated={(community) => {
          setActiveCommunityId(community.id);
          switchMode('slack');
          void refresh();
        }}
      />
      <CommunityJoinModal
        isOpen={modal?.kind === 'join-community'}
        onClose={() => setModal(null)}
        api={api}
        onJoined={(community) => {
          setActiveCommunityId(community.id);
          switchMode('slack');
          void refresh();
        }}
      />
      <NewChannelModal
        isOpen={modal?.kind === 'new-channel'}
        onClose={() => setModal(null)}
        api={api}
        community={activeCommunity}
        sectionId={modal?.kind === 'new-channel' ? modal.sectionId : null}
        onCreated={(chatId) => void refresh().then(() => selectChat(chatId))}
      />
      <BrowseChannelsModal
        isOpen={modal?.kind === 'browse-channels'}
        onClose={() => setModal(null)}
        api={api}
        community={activeCommunity}
        onJoined={(chatId) => void refresh().then(() => selectChat(chatId))}
      />
      <InvitePeopleModal isOpen={modal?.kind === 'invite'} onClose={() => setModal(null)} api={api} community={activeCommunity} />
      <InputModal request={inputRequest} onClose={() => setInputRequest(null)} />
      <AiConnectionsModal
        isOpen={aiConnectionsOpen}
        onClose={() => setAiConnectionsOpen(false)}
        api={api}
				chats={chats}
		onSynced={refresh}
      />
      {selectedChat ? (
        <ChatDetailsDrawer
          isOpen={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          api={api}
          chat={selectedChat}
          onChanged={() => void refresh()}
          onLeft={() => selectChat(null)}
        />
      ) : null}
    </>
  );

  if (interfaceMode !== 'builder' || electron) return renderNative(modals);

  // Builder Thingtime: the same parts in the viewer's Messages page. Until its
  // module arrives the native layout shows, so the page is never empty.
  const chatRows = inboxConversations(visibleChats).map((chat) => chatRowFields(chat, userId, selectedChatId));
  const messagesScope: ShellMessagesScope = {
    mode,
    show: { list: !!showSidebar, conversation: !!showMain, chats: mode === 'messenger', spaces: mode === 'slack' },
    empty: { visible: !mainPane, icon: emptyIcon, text: emptyText },
    chats: { requests: requestsCount > 0 ? String(requestsCount) : '', rows: chatRows, empty: !chatRows.length },
    spaces: spacesListFields({ communities, activeCommunityId: activeCommunity?.id || null, chats: visibleChats, viewerId: userId, selectedChatId, collapsed: spacesCollapsed }),
    has: {
      lopuToggle: true,
      list: true,
      search: mode === 'messenger',
      results: mode === 'messenger' && (search.results.length > 0 || search.offerLopu),
      spacesAdd: mode === 'slack',
      spaceSettings: mode === 'slack' && !!activeCommunity,
      conversation: !!mainPane
    }
  };
  // A person's photo in a Chats row: `<chat id>~1` or `~2`, drawn with its own crop.
  const chatPhoto = (key: string) => {
    const cut = key.lastIndexOf('~');
    const chat = visibleChats.find((item) => item.id === key.slice(0, cut));
    const profile = chat ? chatAvatarMembers(chat, userId)[Number(key.slice(cut + 1)) - 1] : null;
    return profile?.avatarUrl ? <PresentedImage src={profile.avatarUrl} presentation={profile.avatarPresentation} alt={profile.displayName || profile.username} /> : null;
  };
  // The other person's badges beside a direct message's name, keyed by chat.
  const chatBadges = (key: string) => {
    const chat = visibleChats.find((item) => item.id === key);
    return chat ? <UserBadges userId={directPersonId(chat, userId)} size="xs" /> : null;
  };
  // An admin's section menu, keyed by the section's id.
  const sectionMenu = (key: string) => {
    const section = activeCommunity?.sections.find((entry) => entry.id === key);
    return section ? <SectionMenu {...slackProps} section={section} /> : null;
  };
  return (
    <>
      <React.Suspense fallback={renderNative(null)}>
        <ShellPageHost
          page="messages"
          scope={{ messages: messagesScope }}
          parts={{
            'messages-lopu-toggle': lopuToggle,
            'messages-list': sidebar,
            'messages-search': <InboxSearchInput search={search} lopu />,
            'messages-search-results': <InboxSearchResults search={search} onStartDm={startDm} onStartLopu={startLopu} />,
            'messages-spaces-add': <SpacesAddMenu {...slackProps} />,
            'messages-space-settings': <SpaceSettingsMenu {...slackProps} />,
            'messages-conversation': mainPane
          }}
          keyedParts={{ 'messages-chat-photo': chatPhoto, 'messages-chat-badges': chatBadges, 'messages-section-menu': sectionMenu }}
          menus={{
            'messages-channel': (key) => {
              const chat = visibleChats.find((item) => item.id === key);
              return chat ? channelMenu(chat, slackProps.onRenameChat) : null;
            }
          }}
          handlers={{
            'messages.mode': ({ input }) => {
              if (input.mode === 'slack' || input.mode === 'messenger') switchMode(input.mode);
            },
            'messages.ai': () => setAiConnectionsOpen(true),
            'messages.open': ({ input }) => {
              const chat = visibleChats.find((item) => item.id === input.id);
              if (chat) selectChat(chat);
            },
            'messages.requests': openRequests,
            'messages.new-group': () => setModal({ kind: 'new-group' }),
            'messages.community': ({ input }) => {
              if (typeof input.id === 'string' && communities.some((community) => community.id === input.id)) slackProps.onSelectCommunity(input.id);
            },
            'messages.section': ({ input }) => {
              if (typeof input.id === 'string' && input.id) slackProps.onToggleSection(input.id);
            },
            'messages.add-channel': () => slackProps.onCreateChannel(null),
            'messages.new-dm': slackProps.onNewDm,
            'messages.create-community': slackProps.onCreateCommunity,
            'messages.join-community': slackProps.onJoinCommunity
          }}
        />
      </React.Suspense>
      {modals}
    </>
  );
};
