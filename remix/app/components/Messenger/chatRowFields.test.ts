import assert from 'node:assert/strict';
import test from 'node:test';

import { chatRowFields, inboxConversations } from './chatRowFields';
import type { ChatMember, ChatSummary } from './messengerTypes';

const VIEWER = 'viewer';
const now = new Date().toISOString();

const member = (userId: string, displayName: string | null, avatarUrl: string | null = null): ChatMember =>
	({ userId, profile: displayName === null ? null : { id: userId, username: displayName.toLowerCase(), displayName, avatarUrl }, role: 'member', nickname: null, state: 'active', requestOrigin: null }) as ChatMember;

const chat = (overrides: Partial<ChatSummary>): ChatSummary =>
	({
		id: 'chat-1',
		chatType: 'dm',
		name: null,
		members: [member(VIEWER, 'Me'), member('ada', 'Ada')],
		lastMessage: null,
		unreadCount: 0,
		myMember: null,
		externalSource: null,
		...overrides
	}) as ChatSummary;

test('a direct message: the other person, their letter, and the last line with its author', () => {
	const row = chatRowFields(chat({ unreadCount: 2, lastMessage: { authorId: 'ada', text: 'see you at 6', createdAt: now } as ChatSummary['lastMessage'] }), VIEWER, null);
	assert.equal(row.name, 'Ada');
	assert.equal(row.personId, 'ada');
	assert.equal(row.preview, 'Ada: see you at 6');
	assert.equal(row.unread, true);
	assert.equal(row.active, false);
	assert.equal(row.avatar, 'one');
	assert.equal(row.firstLetter, 'A');
	assert.equal(row.firstPhoto, false);
	assert.equal(row.secondLetter, '');
	assert.ok(row.time, 'a time for the last message');
});

test('an unnamed group: two people (a photo and a letter), the viewer as You, muted and open', () => {
	const row = chatRowFields(
		chat({
			chatType: 'group',
			members: [member(VIEWER, 'Me'), member('ada', 'Ada', 'https://example.com/ada.png'), member('bo', 'Bo'), member('cy', 'Cy')],
			myMember: { muted: true } as ChatSummary['myMember'],
			lastMessage: { authorId: VIEWER, text: '', attachmentCount: 1, createdAt: now } as ChatSummary['lastMessage']
		}),
		VIEWER,
		'chat-1'
	);
	assert.equal(row.name, '👥 Ada, Bo, Cy');
	assert.equal(row.personId, '', 'a group is not one person');
	assert.equal(row.preview, 'You: 📎 Attachment');
	assert.equal(row.muted, true);
	assert.equal(row.active, true);
	assert.equal(row.avatar, 'two');
	assert.deepEqual([row.firstPhoto, row.firstLetter, row.secondPhoto, row.secondLetter], [true, '', false, 'B']);
});

test('AI chats show their disc; empty chats their glyph; a missing profile still shows as ?', () => {
	const lopu = chatRowFields(chat({ externalSource: { access: 'lopu', provider: 'lopu', label: 'Lopu' } as unknown as ChatSummary['externalSource'] }), VIEWER, null);
	assert.deepEqual([lopu.avatar, lopu.source, lopu.glyph, lopu.sourceLabel, lopu.firstLetter], ['source', 'lopu', '🦄', 'Lopu', '']);
	assert.equal(lopu.personId, '', 'an AI chat is not a person');
	const claude = chatRowFields(chat({ externalSource: { access: 'imported', provider: 'claude', label: 'Claude' } as unknown as ChatSummary['externalSource'] }), VIEWER, null);
	assert.deepEqual([claude.source, claude.glyph], ['claude', '✦']);
	const alone = chatRowFields(chat({ chatType: 'group', name: 'Plans', members: [member(VIEWER, 'Me')] }), VIEWER, null);
	assert.deepEqual([alone.avatar, alone.glyph, alone.name, alone.preview, alone.time], ['none', '💬', 'Plans', 'Say hi 👋', '']);
	const ghost = chatRowFields(chat({ members: [member(VIEWER, 'Me'), member('gone', null)] }), VIEWER, null);
	assert.equal(ghost.personId, '');
	assert.deepEqual([ghost.avatar, ghost.firstLetter], ['one', '?']);
	const deleted = chatRowFields(chat({ lastMessage: { authorId: 'ada', deleted: true, createdAt: now } as ChatSummary['lastMessage'] }), VIEWER, null);
	assert.equal(deleted.preview, 'Message deleted');
});

test('the Chats list leaves channels to Spaces', () => {
	const list = inboxConversations([chat({ id: 'a' }), chat({ id: 'b', chatType: 'channel' }), chat({ id: 'c', chatType: 'group' })]);
	assert.deepEqual(list.map((entry) => entry.id), ['a', 'c']);
});
