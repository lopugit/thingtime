import assert from 'node:assert/strict';
import test from 'node:test';
import { credentialMayReadKind } from './conversationReads';

const lopu = { externalSource: { access: 'lopu' } }, turn = { lopu: { role: 'assistant' } }, plain = { text: 'Hello' };

test('chats are read in Messages, and Lopu chats as Things with lopu.chat', () => {
	const things = { scopes: ['things'] }, chat = { scopes: ['things', 'lopu.chat'] };
	assert.equal(credentialMayReadKind(chat, ['chat'], lopu), true);
	assert.equal(credentialMayReadKind(chat, ['chat-message'], turn), true);
	for (const kind of ['chat', 'chat-message']) assert.equal(credentialMayReadKind(chat, [kind], plain), false);
	assert.equal(credentialMayReadKind(chat, ['chat-member'], lopu), false);
	for (const crystal of [lopu, turn, plain]) for (const kind of ['chat', 'chat-message', 'chat-member']) assert.equal(credentialMayReadKind(things, [kind], crystal), false);
	for (const kind of ['post', 'data', 'custom-emoji', 'follow']) assert.equal(credentialMayReadKind(things, [kind], plain), true);
});
