import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// persistLopuUserTurn through the real utility with deterministic storage and
// attachment-binding boundaries. No test writes to MongoDB.
const chat = { shareId: 'lopu-chat-turns', ownerId: 'owner', crystal: { externalSource: { access: 'lopu', provider: 'lopu' }, lopu: {} } };
const member = { shareId: 'member-1', ownerId: 'owner', crystal: { role: 'owner', state: 'active' } };
const inserted: any[] = [];
const bound: string[][] = [];
let transactions = 0;

mock.module('../mongodb/collections', {
	namedExports: {
		getThingsCollection: async () => ({ findOne: async (filter: any) => (filter.thingtime === 'chat' ? chat : member) }),
		getHomeThingsCollection: async () => ({ findOne: async () => null }),
		withHomeMongoTransaction: async (run: (session: unknown) => Promise<void>) => { transactions++; await run({}); }
	}
});
mock.module('../attachments/attachments', {
	namedExports: {
		createReadyAttachmentMessageInsertHook: (ids: string[]) => async () => { bound.push([...ids]); },
		prepareAttachmentCascadeForThing: async () => ({ ok: true })
	}
});
mock.module('../messenger/messenger', {
	namedExports: {
		resolveChatAccess: async () => ({ chat, member }),
		chatListEntryFor: async () => ({ ok: true, chat: { id: chat.shareId } }),
		chatPreviewOf: () => ({}),
		insertChatMember: async () => {},
		listChatsById: async () => [],
		projectMessages: async (_viewer: string, _chat: string, rows: any[]) => ({ messages: rows.map(row => ({ id: row.shareId, text: row.crystal.text, attachments: [] })) })
	}
});
mock.module('../messenger/storage', {
	namedExports: {
		insertMessengerThing: async (_collection: unknown, doc: any) => { inserted.push(doc); },
		updateMessengerThing: async () => {},
		deleteMessengerThing: async () => {},
		deleteMessengerThings: async () => {},
		withMessengerStorageTransaction: async (run: (session: unknown) => Promise<void>) => run({})
	}
});
const { LOPU_USER_TURN_MAX_CHARS, persistLopuUserTurn } = await import('../messenger/lopuChats.ts');

test('a Lopu turn binds any number of attachments to the persisted user message', async () => {
	inserted.length = 0; bound.length = 0;
	const attachmentIds = Array.from({ length: 250 }, (_, index) => `att-${index}`);
	const result = await persistLopuUserTurn('owner', { chatId: chat.shareId, requestId: 'req-many-files', text: 'Look at all of these', attachmentIds });
	assert.equal(result.ok, true);
	assert.deepEqual(bound, [attachmentIds]);
	assert.equal(transactions > 0, true, 'attachment binding stays transactional');
	for (const bad of [['../escape'], [42 as any]]) {
		const refused = await persistLopuUserTurn('owner', { chatId: chat.shareId, requestId: 'req-bad', text: 'x', attachmentIds: bad });
		assert.equal(refused.ok, false);
	}
});

test('attached Thing/page links are persisted after the prompt without counting against its cap', async () => {
	inserted.length = 0;
	const prompt = 'p'.repeat(8000);
	const references = '\n\nAttached Things:\n' + Array.from({ length: 2000 }, (_, index) => `/thing/thing-${index}`).join('\n');
	assert.ok(prompt.length + references.length > LOPU_USER_TURN_MAX_CHARS);
	const result = await persistLopuUserTurn('owner', { chatId: chat.shareId, requestId: 'req-many-things', text: prompt, references });
	assert.equal(result.ok, true);
	assert.equal(inserted.map(row => row.crystal.text).join(''), prompt + references, 'every link is persisted, split into relational segments');
	assert.ok(inserted.length > 1);
	const tooLong = await persistLopuUserTurn('owner', { chatId: chat.shareId, requestId: 'req-too-long', text: 'q'.repeat(LOPU_USER_TURN_MAX_CHARS + 1) });
	assert.equal(tooLong.ok, false, 'the prompt itself keeps its cap');
});
