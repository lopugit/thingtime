import { randomUUID } from 'node:crypto';
import { createLopuChat, getLopuChat, persistLopuUserTurn, persistLopuAssistantTurn, startedByWriter, type LopuWriter } from '../messenger/lopuChats';
import type { Viewer } from '../things/things';
import { createTranscriptPage } from './voice';

// Transcription is an input mode, not a second conversation database. All
// membership checks and storage charges use the same writers as typed turns.
export async function saveLopuTranscript(ownerId: string, input: { chatId?: unknown; requestId?: unknown; transcript: string; sessionId: string; writer: LopuWriter; pageAuthor: NonNullable<Viewer> | null }) {
	const requestId = typeof input.requestId === 'string' ? input.requestId : `transcript-${randomUUID()}`;
	if (!/^[A-Za-z0-9_-]{1,128}$/.test(requestId)) throw new Error('Invalid transcript request id.');
	if (Array.from(input.transcript).length > 12000) throw new Error('Please split transcripts longer than 12000 characters.');
	const chat = input.chatId ? await getLopuChat(ownerId, input.chatId) : await createLopuChat(ownerId, { title: input.transcript.slice(0, 80) }, { creationKey: `transcript:${requestId}` }, null, input.writer);
	if (chat.ok === false) throw new Error(chat.error);
	const outside = await startedByWriter(chat.chat.id, input.writer);
	if (outside) throw new Error(outside.error);
	const turn = await persistLopuUserTurn(ownerId, { chatId: chat.chat.id, requestId, text: input.transcript, writer: input.writer });
	if (turn.ok === false) throw new Error(turn.error);
	const page = input.pageAuthor && await createTranscriptPage(input.pageAuthor, input.sessionId, input.transcript, { chatId: chat.chat.id, requestId });
	const reply = await persistLopuAssistantTurn(ownerId, { chatId: chat.chat.id, requestId, writer: input.writer, text: page ? `Transcript saved: [${page.title}](/thing/${encodeURIComponent(page.id)})` : 'Transcript saved.', lopu: { billing: 'free', provider: 'fallback' } });
	if (reply.ok === false) throw new Error(reply.error);
	return { chatId: chat.chat.id, page, messages: [...turn.messages, ...reply.messages] };
}
