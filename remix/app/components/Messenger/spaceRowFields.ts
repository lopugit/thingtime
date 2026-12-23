// The Spaces list (Slack mode) as plain fields: the community switcher, the
// active community's sections and channels, and its direct messages. The
// native sidebar (SlackSidebar) and the Builder Messages page both read these,
// so the two show the same values.

import { spaceDirectMessages } from './conversationVisibility';
import { chatDisplayName, directPersonId, isLopuAiSource, type ChatSummary, type Community } from './messengerTypes';
import type { ShellSpaceRow, ShellSpacesScope } from '~/components/Shell/shellScope';
import { blockMenuModel, type BlockMenuSpec } from '~/components/Shell/blockMenuCore';

export type SpaceSection = { id: string | null; name: string; channels: ChatSummary[] };

/** The community on show: the chosen one, else the first. */
export const activeCommunity = (communities: Community[], activeCommunityId: string | null): Community | null =>
	communities.find((community) => community.id === activeCommunityId) || communities[0] || null;

/** Owners and admins of a community Thingtime manages (not an AI app's). */
export const isCommunityAdmin = (community: Community | null): boolean =>
	!!community && !community.externalSource && (community.myRole === 'owner' || community.myRole === 'admin');

/** The active community's sections in order, then "Channels" for the rest. */
export const spaceSections = (community: Community | null, chats: ChatSummary[]): SpaceSection[] => {
	const sections = community?.sections || [];
	const bySection = new Map<string | null, ChatSummary[]>();
	for (const channel of chats.filter((chat) => chat.chatType === 'channel' && chat.communityId === community?.id)) {
		const key = channel.sectionId && sections.some((section) => section.id === channel.sectionId) ? channel.sectionId : null;
		if (!bySection.has(key)) bySection.set(key, []);
		bySection.get(key)!.push(channel);
	}
	return [...sections.map((section) => ({ id: section.id, name: section.name, channels: bySection.get(section.id) || [] })), { id: null, name: 'Channels', channels: bySection.get(null) || [] }];
};

/** A section's key: its id, or "root" for the trailing Channels section. */
export const sectionKey = (section: { id: string | null }): string => section.id || 'root';

/** A channel's right-click menu; none for an AI app's channel. */
export const channelMenuItems = (chat: ChatSummary): { id: 'rename'; label: string; icon: string }[] =>
	chat.externalSource ? [] : [{ id: 'rename', label: 'Rename channel', icon: '✏️' }];

/** A channel row's menu, in the native sidebar and the Builder page alike; none for a channel that can't be renamed. */
export const channelMenu = (chat: ChatSummary, onRename: (chat: ChatSummary) => void): BlockMenuSpec | null => {
	const items = channelMenuItems(chat);
	return items.length ? { title: `#${chat.name}`, model: blockMenuModel(items), onAction: ({ action }) => action.id === 'rename' && onRename(chat) } : null;
};

/** "3", "99+" or '' for none. */
export const unreadBadge = (count: number): string => (count > 99 ? '99+' : count > 0 ? String(count) : '');

export const channelRowFields = (chat: ChatSummary, selectedChatId: string | null): ShellSpaceRow => ({
	id: chat.id,
	prefix: '#',
	name: chat.name || '',
	personId: '',
	unread: unreadBadge(chat.unreadCount),
	active: chat.id === selectedChatId
});

export const directRowFields = (chat: ChatSummary, viewerId: string | null, selectedChatId: string | null): ShellSpaceRow => ({
	id: chat.id,
	prefix: '',
	name: `${isLopuAiSource(chat.externalSource) ? '🦄 ' : chat.chatType === 'group' ? '👥 ' : ''}${chatDisplayName(chat, viewerId)}`,
	personId: directPersonId(chat, viewerId),
	unread: unreadBadge(chat.unreadCount),
	active: chat.id === selectedChatId
});

export const spacesListFields = (input: {
	communities: Community[];
	activeCommunityId: string | null;
	chats: ChatSummary[];
	viewerId: string | null;
	selectedChatId: string | null;
	collapsed: Record<string, boolean>;
}): ShellSpacesScope => {
	const community = activeCommunity(input.communities, input.activeCommunityId);
	const admin = isCommunityAdmin(community);
	return {
		communities: input.communities.map((entry) => ({ id: entry.id, name: entry.name, initials: entry.name.slice(0, 2).toUpperCase(), active: entry.id === community?.id })),
		community: community ? { visible: true, name: community.name, addChannel: !community.externalSource } : { visible: false, name: '', addChannel: false },
		sections: community
			? spaceSections(community, input.chats).map((section) => ({
					id: sectionKey(section),
					name: section.name,
					open: !input.collapsed[sectionKey(section)],
					menu: admin && !!section.id,
					channels: section.channels.map((chat) => channelRowFields(chat, input.selectedChatId))
				}))
			: [],
		empty: !community,
		dms: spaceDirectMessages(input.chats, community?.id ?? null).map((chat) => directRowFields(chat, input.viewerId, input.selectedChatId))
	};
};
