import { subspaceSlugFromNotificationPreview } from '~/schemas/registry';

// Where a click on a notification goes. The bell, the /notifications page
// (native and Builder), the push and the email all ask here, so a kind cannot
// open one page from the bell and another from a phone.

const MAX_HREF_CHARS = 300;

/** An in-app path, or null: never another site, whitespace or a backslash. */
export const safeInternalHref = (value: unknown): string | null => {
	if (typeof value !== 'string') return null;
	const href = value.trim();
	if (!href.startsWith('/') || href.startsWith('//') || href.length > MAX_HREF_CHARS) return null;
	// eslint-disable-next-line no-control-regex
	if (/[\\\s\u0000-\u001f\u007f]/.test(href)) return null;
	return href;
};

/** The page for a notification that names nothing that can be opened. */
export const NOTIFICATION_HISTORY_PATH = '/notifications';

/** The "Don't show again" link of a push banner: the history page asks before it turns anything off. */
export const DONT_SHOW_AGAIN_PARAM = 'dontShowAgain';
// The page reads that one notification by id; an older server would answer with the whole list.
export const DONT_SHOW_AGAIN_LINK_REQUIREMENTS = { 'api.notifications-list': '1.13.0' } as const;
export const dontShowAgainPath = (notificationId: string): string => `${NOTIFICATION_HISTORY_PATH}?${DONT_SHOW_AGAIN_PARAM}=${encodeURIComponent(notificationId)}`;

/** One conversation, with the thread open when the message is a thread reply. */
export const chatPath = (chatId: string, threadRootId?: unknown): string =>
	`/messages?chat=${encodeURIComponent(chatId)}${typeof threadRootId === 'string' && threadRootId ? `&thread=${encodeURIComponent(threadRootId)}` : ''}`;

// Kinds with one home page, for a row whose own path is missing.
const HOME: Record<string, string> = {
	'chat-message': '/messages',
	'chat-request': '/messages?view=requests',
	'recording-reminder': '/lopu/recordings',
	'lopu-message': '/lopu',
	'agent-request': '/agent-requests'
};

export type NotificationDestinationRow = {
	type?: string;
	href?: string | null;
	postId?: string | null;
	targetId?: string | null;
	preview?: string | null;
	actorUsername?: string | null;
};

/** Always an in-app path. A row that names nothing opens the notification history. */
export const notificationDestination = (row: NotificationDestinationRow): string => {
	const type = row.type || '';
	// The request may be accepted by now: Messages opens the chat then, and the
	// request list until then.
	if (type === 'chat-request' && row.targetId) return `${HOME[type]}&chat=${encodeURIComponent(row.targetId)}`;
	const href = safeInternalHref(row.href);
	if (href) return href;
	if (row.postId) {
		// postId is the post or comment that was answered, targetId the answer.
		const answer = row.targetId && row.targetId !== row.postId ? `?comment=${encodeURIComponent(row.targetId)}` : '';
		return `/post/${encodeURIComponent(row.postId)}${answer}`;
	}
	if (type.startsWith('subspace-')) {
		const slug = subspaceSlugFromNotificationPreview(row.preview);
		if (slug) return `/s/${encodeURIComponent(slug)}`;
	}
	if (HOME[type]) return HOME[type];
	if (row.actorUsername) return `/profile/${encodeURIComponent(row.actorUsername)}`;
	return NOTIFICATION_HISTORY_PATH;
};
