import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// Whose messages a turn of Lopu reads, through the real chat utility with rows
// in memory. No test writes to MongoDB.
const chat = { shareId: 'lopu-chat-writers', ownerId: 'owner', crystal: { externalSource: { access: 'lopu', provider: 'lopu' }, lopu: {} } };
const member = { shareId: 'member-1', ownerId: 'owner', crystal: { role: 'owner', state: 'active' } };
let rows: any[] = [], files: any[] = [], clock = 0;

const at = (doc: any, path: string) => path.split('.').reduce((value, key) => value?.[key], doc);
const matches = (doc: any, filter: any): boolean => Object.entries(filter).every(([path, want]: [string, any]) => {
	const value = at(doc, path) ?? null;
	if (want?.$in) return want.$in.includes(value);
	if (want?.$nin) return !want.$nin.includes(value);
	if (want?.$regex) return new RegExp(want.$regex).test(value);
	return path === 'thingtime' ? doc.thingtime.includes(want) : value === want;
});
const find = (filter: any) => {
	let found = [...rows, ...files].filter((doc) => matches(doc, filter));
	const cursor = {
		sort: (order: any) => { found.sort((a, b) => order.createdAt * (a.createdAt - b.createdAt)); return cursor; },
		limit: (count: number) => { found = found.slice(0, count); return cursor; },
		toArray: async () => found
	};
	return cursor;
};
const things = {
	find, countDocuments: async () => 0,
	findOne: async (filter: any, options: any = {}) => filter.thingtime === 'chat' ? chat : filter.thingtime === 'chat-member' ? member : (await find(filter).sort(options.sort ?? { createdAt: 1 }).toArray())[0] ?? null
};
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => things, getHomeThingsCollection: async () => ({ findOne: async () => null }), withHomeMongoTransaction: async (run: (session: unknown) => Promise<void>) => run({}) } });
mock.module('../attachments/attachments', { namedExports: { createReadyAttachmentMessageInsertHook: () => async () => {}, prepareAttachmentCascadeForThing: async () => ({ ok: true }) } });
mock.module('../messenger/messenger', {
	namedExports: {
		resolveChatAccess: async () => ({ chat, member }), chatListEntryFor: async () => ({ ok: true, chat: { id: chat.shareId } }), chatPreviewOf: () => ({}), insertChatMember: async () => {}, listChatsById: async () => [],
		projectMessages: async (_viewer: string, _chat: string, found: any[]) => ({ messages: found.map((row) => ({ id: row.shareId, text: row.crystal.text, attachments: [] })) })
	}
});
mock.module('../messenger/storage', {
	namedExports: {
		insertMessengerThing: async (_collection: unknown, doc: any) => { if (rows.some((row) => row.shareId === doc.shareId)) throw Object.assign(new Error('E11000'), { code: 11000 }); rows.push({ ...doc, createdAt: new Date(Date.now() - 3_600_000 + ++clock) }); },
		updateMessengerThing: async () => {}, deleteMessengerThing: async () => {}, deleteMessengerThings: async () => {}, withMessengerStorageTransaction: async (run: (session: unknown) => Promise<void>) => run({})
	}
});
const { createLopuChat, createLopuNoteReader, loadLopuHistory, persistLopuAssistantTurn, persistLopuUserTurn, readLopuContinuation } = await import('../messenger/lopuChats.ts');

const reference = (id: string) => ({ id, path: '/title', offset: 0, revision: 'a'.repeat(64) }) as any;
const turn = async (word: string, writer: string | null) => {
	const user = await persistLopuUserTurn('owner', { chatId: chat.shareId, requestId: `request-${word}`, text: `asked ${word}`, writer });
	assert.ok(user.ok, JSON.stringify(user));
	files.push({ shareId: `file-${word}`, thingtime: ['attachment'], targetId: rows.at(-1).shareId, attachmentPurpose: 'message', attachmentState: 'ready', createdAt: rows.at(-1).createdAt });
	const reply = await persistLopuAssistantTurn('owner', { chatId: chat.shareId, requestId: `request-${word}`, text: `answered ${word}`, writer, readReferences: [reference(`saved-${word}`)], lopu: { toolCalls: [{ name: 'get_thing', ok: true, summary: `receipt ${word}`, thingId: null }] } as any });
	assert.ok(reply.ok, JSON.stringify(reply));
};
const history = async (writer: string | null, limit = 40) => {
	const loaded = await loadLopuHistory('owner', chat.shareId, { writer, limit });
	assert.ok(loaded.ok);
	return JSON.stringify(loaded);
};
const reset = () => { rows = []; files = []; };

test('a turn reads the messages of the owner and of the same credential, with all that belongs to them', async () => {
	for (const last of ['mine', 'first', 'app']) {
		reset();
		const writers: Record<string, string | null> = { mine: null, first: 'token:first', app: 'app:client' };
		for (const word of [...Object.keys(writers).filter((word) => word !== last), last]) await turn(word, writers[word]);
		for (const [reader, writer] of Object.entries(writers)) {
			const seen = await history(writer);
			for (const word of Object.keys(writers)) for (const part of [`asked ${word}`, `answered ${word}`, `receipt ${word}`, `file-${word}`])
				assert.equal(seen.includes(part), word === 'mine' || word === reader, `${reader} reads ${part}, last ${last}`);
			const newest = [...Object.keys(writers).filter((word) => word !== last), last].filter((word) => word === 'mine' || word === reader).at(-1);
			for (const word of Object.keys(writers)) assert.equal(seen.includes(`saved-${word}`), word === newest, `${reader}, the saved read of ${word}, last ${last}`);
		}
	}
});

test('other messages do not use up the length of the history', async () => {
	reset();
	await turn('mine', null);
	for (let index = 0; index < 60; index += 1) await turn(`other-${index}`, 'token:first');
	const seen = await history(null, 5);
	assert.ok(seen.includes('asked mine') && seen.includes('answered mine'), seen);
	assert.equal(seen.includes('other-'), false);
});

test('the writer is kept beside the content of a chat and a message', async () => {
	reset();
	assert.ok((await createLopuChat('owner', { title: 'One' }, undefined, null, 'token:first')).ok);
	assert.equal(rows[0].thingtime[0], 'chat');
	await turn('first', 'token:first');
	await turn('mine', null);
	for (const row of rows) {
		assert.equal('writtenBy' in row.crystal, false);
		assert.equal(row.writtenBy ?? null, row.crystal.text?.includes('mine') ? null : 'token:first', JSON.stringify(row.crystal));
	}
});

test('a reply is continued by the one that asked for it', async () => {
	reset();
	await turn('mine', null);
	assert.equal((await readLopuContinuation('owner', chat.shareId, 'request-mine', false, null)).ok, true);
	assert.equal((await readLopuContinuation('owner', chat.shareId, 'request-mine', false, 'token:first')).ok, false);
	await turn('first', 'token:first');
	for (const [writer, ok] of [[null, false], ['token:other', false], ['token:first', true]] as const) {
		const answer = await readLopuContinuation('owner', chat.shareId, 'request-first', false, writer);
		assert.equal(answer.ok, ok, String(writer));
		if (answer.ok === false) assert.equal(answer.status, 409);
	}
});

test('a request id is repeated by the same writer only', async () => {
	reset();
	const ask = { chatId: chat.shareId, requestId: 'request-twice', text: 'asked twice' }, reply = { ...ask, text: 'answered twice', lopu: {} as any };
	for (const writer of ['token:first', 'token:first', 'token:other', null]) {
		const statuses = [await persistLopuUserTurn('owner', { ...ask, writer }), await persistLopuAssistantTurn('owner', { ...reply, writer })].map((answer) => (answer.ok === false ? answer.status : 200));
		assert.deepEqual(statuses, writer === 'token:first' ? [200, 200] : [409, 409], String(writer));
	}
	assert.equal(rows.length, 2);
});

test('a note joins a turn under the same rule', async () => {
	reset();
	const { createHash } = await import('node:crypto'), prefix = `note:${createHash('sha256').update('run').digest('hex').slice(0, 32)}:`;
	for (const [word, writer] of [['mine', null], ['first', 'token:first']] as const) await persistLopuUserTurn('owner', { chatId: chat.shareId, requestId: `${prefix}${word}`, text: word, writer });
	assert.deepEqual(await createLopuNoteReader('owner', chat.shareId, 'run', null)(), ['mine']);
	assert.deepEqual(await createLopuNoteReader('owner', chat.shareId, 'run', 'token:first')(), ['mine', 'first']);
});
