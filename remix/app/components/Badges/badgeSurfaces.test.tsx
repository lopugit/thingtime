import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import React from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';

// Everyone holds one badge named after their id, so the markup shows whose
// badges each surface asks for. Batching is covered in userBadgesCore.test.ts.
const asked: unknown[] = [];
mock.module('./userBadgesStore', {
	namedExports: {
		useUserBadges: (userId: string | null | undefined) => {
			asked.push(userId || null);
			return userId ? [{ assignmentId: `a-${userId}`, hidden: userId === 'hides', badge: { id: `badge-${userId}`, name: 'Badge', description: null, thing: {}, component: { render: { tag: 'span', children: ['★'] } } } }] : undefined;
		}
	}
});
// Loaded after the mock (this file compiles to CommonJS: no top-level await).
const surfaces = async () => ({
	...(await import('~/components/Messenger/MessageRow')),
	...(await import('~/components/Messenger/InboxSidebar')),
	...(await import('~/components/Notifications/NotificationRow')),
	...(await import('~/components/Search/SearchPage')),
	...(await import('~/components/Feed/PostViewersModal'))
});

const html = (node: React.ReactNode) =>
	renderToStaticMarkup(
		<RouterProvider router={createMemoryRouter([{ id: 'root', path: '/', element: <ChakraProvider>{node}</ChakraProvider> }], { hydrationData: { loaderData: { root: { user: null } } } })} />
	);
const badgesIn = (markup: string) => [...markup.matchAll(/data-badge-id="badge-([^"]+)"/g)].map((match) => match[1]);
const person = (id: string, extra: object = {}) => ({ id, username: id, displayName: `Name ${id}`, avatarUrl: null, bio: null, ...extra });
const noop = () => {};

test('a person in search shows their badge between their name and @username', async () => {
	const { PersonCard } = await surfaces();
	const markup = html(<PersonCard person={person('ada')} />);
	assert.deepEqual(badgesIn(markup), ['ada']);
	assert.ok(markup.indexOf('Name ada') < markup.indexOf('data-badge-id') && markup.indexOf('data-badge-id') < markup.indexOf('@ada'));
	assert.deepEqual(badgesIn(html(<PersonCard person={person('hides')} />)), [], 'a badge its recipient hid stays hidden');
	assert.deepEqual(badgesIn(html(<PersonCard person={person('temp', { temporary: true })} />)), []);
});

test('a message shows its author’s badge once per group, in both modes, and never for an AI author', async () => {
	const { MessageRow } = await surfaces();
	const message = (extra: object = {}) => ({ id: 'm', chatId: 'c', authorId: 'ada', author: person('ada'), text: 'hi', attachments: [], deleted: false, editedAt: null, replyTo: null, systemType: null, reactionCounts: {}, viewerReactions: [], threadCount: 0, createdAt: '2026-12-23T00:00:00.000Z', ...extra });
	const row = (mode: 'slack' | 'messenger', extra: object = {}, grouped = false) =>
		badgesIn(html(<MessageRow message={message(extra) as never} mode={mode} isMine={false} grouped={grouped} members={[]} customEmojis={{}} pickerEmojis={[]} seenBy={[]} onReact={noop} />));
	for (const mode of ['slack', 'messenger'] as const) {
		assert.deepEqual(row(mode), ['ada'], mode);
		assert.deepEqual(row(mode, {}, true), [], `${mode} grouped`);
		assert.deepEqual(row(mode, { externalSource: { access: 'lopu', provider: 'lopu', label: 'Lopu', role: 'assistant' } }), [], `${mode} AI`);
	}
});

test('people found in Messages and direct-message rows show badges; groups do not', async () => {
	const { InboxSearchResults, InboxSidebar } = await surfaces();
	assert.deepEqual(badgesIn(html(<InboxSearchResults search={{ query: 'a', setQuery: noop, results: [person('ada'), person('bo')], offerLopu: true }} onStartDm={noop} />)), ['ada', 'bo']);
	const member = (id: string) => ({ userId: id, profile: person(id), nickname: null, role: 'member', state: 'active' });
	const chat = (id: string, chatType: string, ...others: string[]) => ({ id, chatType, name: null, members: ['me', ...others].map(member), lastMessage: null, unreadCount: 0, myMember: null, externalSource: null });
	const chats = [chat('one', 'dm', 'ada'), chat('two', 'group', 'ada', 'bo')] as never;
	assert.deepEqual(badgesIn(html(<InboxSidebar api={{} as never} chats={chats} viewerId="me" selectedChatId={null} requestsCount={0} onSelectChat={noop} onOpenRequests={noop} onNewGroup={noop} onStartDm={noop} />)), ['ada']);
});

test('a notification shows its actor’s badge, in the page and the bell; system notes and mod teams have none', async () => {
	const { NotificationRow } = await surfaces();
	const item = (extra: object = {}) => ({ id: 'n', type: 'comment', category: 'social', actorId: 'ada', actorUsername: 'ada', actorName: 'Ada', actorAvatarUrl: null, targetId: null, postId: null, preview: null, readAt: null, createdAt: '2026-12-23T00:00:00.000Z', ...extra });
	for (const dense of [false, true]) assert.deepEqual(badgesIn(html(<NotificationRow item={item()} dense={dense} />)), ['ada']);
	assert.deepEqual(badgesIn(html(<NotificationRow item={item({ type: 'system-message', category: 'system', actorId: 'thingtime' })} />)), []);
	assert.deepEqual(badgesIn(html(<NotificationRow item={item({ type: 'subspace-ban', actorId: 'subspace', actorUsername: null })} />)), []);
});

test('the viewers list shows each viewer’s badge, linked name or not', async () => {
	const { ViewerName } = await surfaces();
	const linked = html(<ViewerName user={person('ada')} onNavigate={noop} />);
	assert.deepEqual(badgesIn(linked), ['ada']);
	assert.match(linked, /href="\/profile\/ada"/);
	const temporary = html(<ViewerName user={person('temp', { temporary: true })} onNavigate={noop} />);
	assert.deepEqual(badgesIn(temporary), []);
	assert.doesNotMatch(temporary, /href=/);
});

test('no surface asks for the badges of someone who is not a Thingtime user', () => {
	assert.deepEqual([...new Set(asked)].sort(), ['ada', 'bo', 'hides', null].sort());
});
