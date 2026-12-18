import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// The fixed 1:1 Lopu chat ("New message → Lopu", incoming shares) through the
// real lopuChats utility with deterministic storage/auth boundaries. No test
// writes to MongoDB.
const chats = new Map<string, any>();
const inserted: any[] = [];
let raceOnInsert = false;
const missing = { ok: false, status: 404, error: 'Chat not found' };

mock.module('../mongodb/collections', {
	namedExports: {
		getThingsCollection: async () => ({ countDocuments: async () => chats.size, findOne: async () => null }),
		getHomeThingsCollection: async () => ({ findOne: async () => null }),
		withHomeMongoTransaction: async () => {}
	}
});
mock.module('../messenger/messenger', {
	namedExports: {
		resolveChatAccess: async (viewer: string, chatId: string) => {
			const chat = chats.get(chatId);
			if (!chat) return missing;
			return chat.ownerId === viewer ? { chat, member: { crystal: { role: 'owner', state: 'active' } } } : { ok: false, status: 403, error: 'You are not in this chat' };
		},
		chatListEntryFor: async (_viewer: string, chatId: string) => {
			const chat = chats.get(chatId);
			return chat
				? { ok: true, chat: { id: chatId, name: chat.crystal.name, externalSource: chat.crystal.externalSource, myMember: { role: 'owner', state: 'active' } } }
				: missing;
		},
		chatPreviewOf: () => ({}),
		insertChatMember: async () => {},
		listChatsById: async () => [],
		projectMessages: async () => ({ messages: [] })
	}
});
mock.module('../messenger/storage', {
	namedExports: {
		insertMessengerThing: async (_collection: any, doc: any) => {
			if (raceOnInsert) {
				// another tab created the same stable chat between our read and insert
				chats.set(doc.shareId, { ...doc, crystal: { ...doc.crystal, name: 'Created elsewhere' } });
				throw Object.assign(new Error('duplicate'), { code: 11000 });
			}
			inserted.push(doc);
			chats.set(doc.shareId, doc);
		},
		updateMessengerThing: async (_collection: any, filter: any, update: any) => {
			const chat = chats.get(filter.shareId);
			assert.ok(chat, 'updates only an existing chat');
			assert.deepEqual(Object.keys(update.$set).sort(), ['crystal.lopu.archived', 'updatedAt']);
			chat.crystal.lopu.archived = update.$set['crystal.lopu.archived'];
		},
		deleteMessengerThing: async () => { throw new Error('Must not delete a chat'); },
		deleteMessengerThings: async () => { throw new Error('Must not delete messages'); },
		withMessengerStorageTransaction: async (run: (session: unknown) => Promise<void>) => run({})
	}
});
const { LOPU_CHAT_SHARE_ID_PREFIX, findLopuDirectChat, lopuDirectChatId, openLopuDirectChat, stableLopuChatId } = await import('../messenger/lopuChats.ts');

test('the direct chat id is stable per account and distinct from every other creation key', () => {
	assert.equal(lopuDirectChatId('alice'), lopuDirectChatId('alice'));
	assert.notEqual(lopuDirectChatId('alice'), lopuDirectChatId('bob'));
	assert.ok(lopuDirectChatId('alice').startsWith(LOPU_CHAT_SHARE_ID_PREFIX));
	for (const key of ['device-turn:direct', 'transcript:direct', 'voice-capture:direct']) assert.notEqual(lopuDirectChatId('alice'), stableLopuChatId('alice', key));
});

test('opening creates exactly one direct chat named Lopu, then reopens it without writing', async () => {
	chats.clear(); inserted.length = 0;
	assert.equal(await findLopuDirectChat('alice'), null, 'finding never creates');
	assert.equal(inserted.length, 0);
	const first = await openLopuDirectChat('alice', { title: 'Ignored title' } as any);
	assert.equal(first.ok, true);
	if (!first.ok) throw new Error(first.error);
	assert.equal(first.existing, false);
	assert.equal(first.chat.id, lopuDirectChatId('alice'));
	assert.equal(first.chat.name, 'Lopu');
	assert.deepEqual(inserted[0].crystal.externalSource, { access: 'lopu', provider: 'lopu', sourceId: 'lopu', label: 'Lopu', connector: 'thingtime', readOnly: false, direct: true });
	assert.equal(inserted[0].ownerId, 'alice');
	const again = await openLopuDirectChat('alice');
	assert.equal(again.ok, true);
	if (again.ok) {
		assert.equal(again.existing, true);
		assert.equal(again.chat.id, first.chat.id);
	}
	assert.equal(inserted.length, 1, 'a reopen never inserts a second chat');
});

test('an archived direct chat is restored so a shared message can be sent into it', async () => {
	chats.clear(); inserted.length = 0;
	await openLopuDirectChat('alice');
	chats.get(lopuDirectChatId('alice')).crystal.lopu.archived = true;
	const reopened = await findLopuDirectChat('alice');
	assert.ok(reopened && reopened.ok);
	if (reopened && reopened.ok) {
		assert.equal(reopened.existing, true);
		assert.notEqual(reopened.chat.lopu.archived, true);
	}
	assert.equal(chats.get(lopuDirectChatId('alice')).crystal.lopu.archived, false);
});

test('concurrent first opens converge on the one stable chat', async () => {
	chats.clear(); inserted.length = 0;
	raceOnInsert = true;
	try {
		const result = await openLopuDirectChat('alice');
		assert.equal(result.ok, true);
		if (result.ok) {
			assert.equal(result.chat.id, lopuDirectChatId('alice'));
			assert.equal(result.chat.name, 'Created elsewhere');
		}
	} finally { raceOnInsert = false; }
});

test('accounts never see each other’s direct chat', async () => {
	chats.clear(); inserted.length = 0;
	await openLopuDirectChat('alice');
	assert.equal(await findLopuDirectChat('bob'), null);
	const bob = await openLopuDirectChat('bob');
	assert.ok(bob.ok);
	if (bob.ok) assert.notEqual(bob.chat.id, lopuDirectChatId('alice'));
	assert.equal(inserted.length, 2);
});

test('invalid settings refuse creation without writing', async () => {
	chats.clear(); inserted.length = 0;
	const refused = await openLopuDirectChat('alice', { model: 'gpt-9-unknown' });
	assert.equal(refused.ok, false);
	if (!refused.ok) assert.equal(refused.status, 400);
	assert.equal(inserted.length, 0);
});
