import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesLopuContact } from './lopuContact';
import { messengerVisibleChats, shareableChats } from './conversationVisibility';
import { isDirectLopuChat, type ChatSummary } from './messengerTypes';

test('people search offers Lopu for its names, not for other handles', () => {
  for (const query of ['lo', 'Lop', 'Lopu', '  LOPU ', '@lopu', 'assist', 'Thingtime  assistant', 'ai assistant']) assert.equal(matchesLopuContact(query), true, query);
  for (const query of ['', 'l', '@l', 'lopu2', 'lopu chat', 'nikk', 'thingtime2', 'xlopu']) assert.equal(matchesLopuContact(query), false, query);
});

const lopu = { access: 'lopu', provider: 'lopu', sourceId: 'lopu', label: 'Lopu', connector: 'thingtime', readOnly: false } as const;
const chats = [
  { id: 'person', chatType: 'dm' },
  { id: 'notebook', chatType: 'group', externalSource: lopu },
  { id: 'direct', chatType: 'group', externalSource: { ...lopu, direct: true } },
  { id: 'spoofed', chatType: 'group', externalSource: { access: 'imported', provider: 'claude', sourceId: 'desk', label: 'Claude', connector: 'claude-desktop', readOnly: true, direct: true } },
  { id: 'live', chatType: 'group', externalSource: { access: 'live', provider: 'chatgpt', readOnly: false } }
] as unknown as ChatSummary[];
const ids = (rows: ChatSummary[]) => rows.map((row) => row.id);

test('the direct Lopu chat is listed and shareable like a DM; other AI chats are not', () => {
  assert.deepEqual(chats.filter(isDirectLopuChat).map((chat) => chat.id), ['direct']);
  assert.deepEqual(ids(messengerVisibleChats(chats)), ['person', 'direct', 'spoofed', 'live']);
  assert.deepEqual(ids(messengerVisibleChats(chats, true)), ids(chats));
  assert.deepEqual(ids(shareableChats(chats)), ['person', 'direct']);
});
