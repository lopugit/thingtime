import { getHomeThingsCollection } from '../mongodb/collections';
import { redactNotificationText } from '../errors/adminDiagnostic';
import { emitNotificationOnce, type NotificationActor } from './notifications';

// A question addressed to a user notifies that user. Any feature with questions
// calls these two functions: one when it saves the question Thing, one when the
// question no longer waits for an answer.

export type AskedQuestion = {
	recipientId: string;
	asker: NotificationActor;
	/** What the question belongs to, such as a task title. */
	about?: string | null;
	question: string;
	/** In-app path where the person can read and answer it. */
	href: string;
};

/**
 * Notify once per question Thing, however often this is called. `read` returns the
 * question as it is now, or null when it needs no answer. Never throws.
 */
export const emitQuestionNotification = (questionId: string, read: () => Promise<AskedQuestion | null>): Promise<void> =>
	emitNotificationOnce(`question:${questionId}`, async () => {
		const asked = await read();
		if (!asked) return null;
		const question = redactNotificationText(asked.question);
		return {
			recipientId: asked.recipientId,
			type: 'question',
			actor: asked.asker,
			targetId: questionId,
			title: asked.about ? redactNotificationText(asked.about) : null,
			preview: question,
			detail: question,
			href: asked.href
		};
	});

/** The question was answered or closed: its notification leaves the bell. */
export const markQuestionNotificationRead = async (recipientId: string, questionId: string): Promise<void> => {
	const now = new Date();
	await (await getHomeThingsCollection()).updateMany(
		{ thingtime: 'notification', ownerId: recipientId, readAt: null, targetId: questionId, 'crystal.type': 'question' } as any,
		{ $set: { readAt: now, updatedAt: now } } as any
	);
};
