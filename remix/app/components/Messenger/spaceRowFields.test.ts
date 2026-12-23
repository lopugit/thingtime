import assert from 'node:assert/strict';
import test from 'node:test';

import type { ChatMember, ChatSummary, Community } from './messengerTypes';
import { channelMenuItems, spacesListFields, unreadBadge } from './spaceRowFields';

const VIEWER = 'viewer';

const member = (userId: string, displayName: string): ChatMember =>
	({ userId, profile: { id: userId, username: displayName.toLowerCase(), displayName, avatarUrl: null }, role: 'member', nickname: null, state: 'active', requestOrigin: null }) as ChatMember;

const chat = (overrides: Partial<ChatSummary>): ChatSummary =>
	({ id: 'chat', chatType: 'dm', name: null, members: [member(VIEWER, 'Me'), member('ada', 'Ada')], lastMessage: null, unreadCount: 0, myMember: null, externalSource: null, communityId: null, sectionId: null, ...overrides }) as ChatSummary;

const community = (overrides: Partial<Community>): Community =>
	({ id: 'crew', name: 'Crew', description: null, avatarUrl: null, myRole: 'owner', memberCount: 2, createdAt: '', sections: [{ id: 'projects', name: 'Projects', order: 0 }], externalSource: null, ...overrides }) as Community;

const fields = (overrides: Partial<Parameters<typeof spacesListFields>[0]> = {}) =>
	spacesListFields({
		communities: [community({}), community({ id: 'book', name: 'Book club', myRole: 'member', sections: [] })],
		activeCommunityId: 'crew',
		chats: [
			chat({ id: 'launch', chatType: 'channel', name: 'launch', communityId: 'crew', sectionId: 'projects', unreadCount: 120 }),
			chat({ id: 'general', chatType: 'channel', name: 'general', communityId: 'crew', sectionId: 'gone' }),
			chat({ id: 'other', chatType: 'channel', name: 'other', communityId: 'book' }),
			chat({ id: 'dm', communityId: 'crew', unreadCount: 1 }),
			chat({ id: 'elsewhere', communityId: null })
		],
		viewerId: VIEWER,
		selectedChatId: 'general',
		collapsed: {},
		...overrides
	});

test('the community switcher, the active community, its sections and channels in order', () => {
	const spaces = fields();
	assert.deepEqual(spaces.communities, [
		{ id: 'crew', name: 'Crew', initials: 'CR', active: true },
		{ id: 'book', name: 'Book club', initials: 'BO', active: false }
	]);
	assert.deepEqual(spaces.community, { visible: true, name: 'Crew', addChannel: true });
	assert.equal(spaces.empty, false);
	// A channel in a missing section falls into Channels; another community's channel is not here.
	assert.deepEqual(
		spaces.sections.map((section) => [section.id, section.name, section.open, section.menu, section.channels.map((row) => row.id)]),
		[
			['projects', 'Projects', true, true, ['launch']],
			['root', 'Channels', true, false, ['general']]
		]
	);
	assert.deepEqual(spaces.sections[0].channels[0], { id: 'launch', prefix: '#', name: 'launch', personId: '', unread: '99+', active: false });
	assert.equal(spaces.sections[1].channels[0].active, true);
	// Only the community's own direct messages.
	assert.deepEqual(spaces.dms, [{ id: 'dm', prefix: '', name: 'Ada', personId: 'ada', unread: '1', active: false }]);
});

test('a folded section, a member (no section menus) and an AI app community (no Add channel)', () => {
	assert.equal(fields({ collapsed: { projects: true } }).sections[0].open, false);
	assert.equal(fields({ collapsed: { root: true } }).sections[1].open, false);
	const member = fields({ communities: [community({ myRole: 'member' })] });
	assert.ok(member.sections.every((section) => !section.menu));
	const managed = fields({ communities: [community({ externalSource: { provider: 'chatgpt', label: 'ChatGPT' } as Community['externalSource'] })] });
	assert.equal(managed.community.addChannel, false);
	assert.ok(managed.sections.every((section) => !section.menu));
});

test('no communities: the empty message, no sections and no direct messages', () => {
	const spaces = fields({ communities: [], activeCommunityId: null });
	assert.equal(spaces.empty, true);
	assert.equal(spaces.community.visible, false);
	assert.deepEqual(spaces.sections, []);
	assert.deepEqual(spaces.dms, []);
});

test('a channel offers Rename on right-click unless an AI app runs it; unread counts cap at 99+', () => {
	assert.deepEqual(channelMenuItems(chat({ chatType: 'channel' })), [{ id: 'rename', label: 'Rename channel', icon: '✏️' }]);
	assert.deepEqual(channelMenuItems(chat({ chatType: 'channel', externalSource: { provider: 'chatgpt', label: 'ChatGPT' } as ChatSummary['externalSource'] })), []);
	assert.deepEqual([0, 3, 99, 100].map(unreadBadge), ['', '3', '99', '99+']);
});
