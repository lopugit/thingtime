// One conversation in the Chats list (Messenger mode), as plain fields. The
// native row (InboxSidebar) and the Builder Messages page's row template both
// read these, so the two show the same values.

import { timeAgo } from '../Feed/feedTypes';
import { chatDisplayName, directPersonId, externalSourceAvatar, isLopuAiSource, memberDisplayName, type ChatSummary, type MessengerProfile } from './messengerTypes';
import type { ShellChatRow } from '~/components/Shell/shellScope';
import { getUserDisplayName } from '~/utils/userIdentity';

/** The Chats list shows every conversation but channels (those live in Spaces). */
export const inboxConversations = (chats: ChatSummary[]): ChatSummary[] => chats.filter((chat) => chat.chatType !== 'channel');

/** The members a conversation's avatar shows: up to two people other than the viewer. */
export const chatAvatarMembers = (chat: ChatSummary, viewerId: string | null): (MessengerProfile | null)[] =>
	(chat.members || []).filter((member) => member.userId !== viewerId).slice(0, 2).map((member) => member.profile);

const letter = (profile: MessengerProfile | null): string => (profile ? getUserDisplayName(profile).slice(0, 1).toUpperCase() : '?');

/** "You: see you at 6", "Message deleted", "· activity ·" or "Say hi 👋". */
export const chatPreview = (chat: ChatSummary, viewerId: string | null): string => {
	const last = chat.lastMessage;
	if (!last) return 'Say hi 👋';
	if (last.deleted) return 'Message deleted';
	if (last.systemType) return '· activity ·';
	const author =
		last.externalSource?.role === 'user'
			? 'You'
			: last.externalSource
				? last.externalSource.authorName || last.externalSource.label
				: last.authorId === viewerId
					? 'You'
					: memberDisplayName((chat.members || []).find((member) => member.userId === last.authorId)) || last.authorName || '';
	return `${author ? `${author}: ` : ''}${last.text || (last.attachmentCount ? '📎 Attachment' : '…')}`;
};

export const chatRowFields = (chat: ChatSummary, viewerId: string | null, selectedChatId: string | null): ShellChatRow => {
	const source = chat.externalSource ? (isLopuAiSource(chat.externalSource) ? 'lopu' : chat.externalSource.provider === 'chatgpt' ? 'chatgpt' : 'claude') : '';
	const members = source ? [] : chatAvatarMembers(chat, viewerId);
	const [first, second] = members;
	return {
		id: chat.id,
		name: `${chat.chatType === 'group' && !chat.name ? '👥 ' : ''}${chatDisplayName(chat, viewerId)}`,
		personId: directPersonId(chat, viewerId),
		time: chat.lastMessage ? timeAgo(chat.lastMessage.createdAt) : '',
		preview: chatPreview(chat, viewerId),
		muted: !!chat.myMember?.muted,
		unread: chat.unreadCount > 0,
		active: chat.id === selectedChatId,
		avatar: source ? 'source' : members.length === 2 ? 'two' : members.length === 1 ? 'one' : 'none',
		source,
		glyph: chat.externalSource ? externalSourceAvatar(chat.externalSource).glyph : members.length ? '' : chat.chatType === 'channel' ? '#' : '💬',
		sourceLabel: chat.externalSource?.label || '',
		// A member whose profile is missing still shows, as "?".
		firstPhoto: !!first?.avatarUrl,
		firstLetter: members.length > 0 && !first?.avatarUrl ? letter(first ?? null) : '',
		secondPhoto: !!second?.avatarUrl,
		secondLetter: members.length > 1 && !second?.avatarUrl ? letter(second ?? null) : ''
	};
};
