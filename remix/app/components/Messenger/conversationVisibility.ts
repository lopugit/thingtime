import { isDirectLopuChat, isLopuAiSource, type ChatSummary } from './messengerTypes';

export const showLopuChatsKey = (userId: string | null) => `tt-messenger-show-lopu:${userId || 'anon'}`;

// Filter presentation only: retain the full list for explicit conversation links.
// The fixed 1:1 Lopu chat is a contact DM, so it stays listed either way; the
// toggle hides the other (notebook-style) Lopu conversations.
export const messengerVisibleChats = (chats: ChatSummary[], showLopuChats = false): ChatSummary[] =>
  showLopuChats ? chats : chats.filter((chat) => !isLopuAiSource(chat.externalSource) || isDirectLopuChat(chat));

// Incoming shares offer ordinary account conversations plus the direct Lopu
// chat. Imported/live agent sessions and other Lopu notebooks have their own
// destination contracts, so sharing never silently sends to them.
export const shareableChats = (chats: ChatSummary[]): ChatSummary[] =>
  chats.filter((chat) => !chat.externalSource || isDirectLopuChat(chat));

export const spaceDirectMessages = (chats: ChatSummary[], communityId: string | null): ChatSummary[] =>
  communityId ? chats.filter((chat) => chat.chatType !== 'channel' && chat.communityId === communityId) : [];
