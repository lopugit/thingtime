import { NOTIFICATION_TYPE_CATEGORY, isNotificationType, type NotificationType } from './registry';

// "Don't show again": one mute contract for every notification surface.
// A mute is { surface, type, subType?, actorId? }. A part that is absent
// matches everything, so { type: 'comment' } is every comment and
// { type: 'comment', actorId } is one person's comments. The same pure
// functions run in the browser (before a toast shows) and on the server
// (before a push, and in the bell's query), so both always agree.

export const NOTIFICATION_MUTE_SURFACES = ['notification', 'toast'] as const;
export type NotificationMuteSurface = (typeof NOTIFICATION_MUTE_SURFACES)[number];

export type NotificationMuteKey = {
	surface: NotificationMuteSurface;
	type: string;
	subType: string | null;
	actorId: string | null;
};

/** One mute as the API returns it. */
export type NotificationMute = NotificationMuteKey & {
	id: string;
	/** What the owner saw when they turned it off, in plain words. */
	label: string | null;
	actorName: string | null;
	createdAt: string;
};

/** What a caller sends to turn something off. */
export type NotificationMuteInput = {
	type: string;
	subType?: string | null;
	actorId?: string | null;
	label?: string | null;
};

/** The confirmation after "Don't show again": it can never be turned off itself. */
export const TURNED_OFF_NOTICE_TYPE = 'toast:turned-off';
export const canTurnOff = (key: NotificationMuteKey): boolean => key.type !== TURNED_OFF_NOTICE_TYPE && Boolean(key.surface === 'notification' || key.subType || !/^toast:(success|error|info|warning|note)$/.test(key.type));

const MAX_SUB_TYPE_CHARS = 200;
const TOAST_TYPE_PATTERN = /^[a-z0-9][a-z0-9:._-]{0,79}$/;
// Letters-then-quote-then-letters is an apostrophe ("Couldn’t"), never a name.
const QUOTED = /(^|[^\p{L}\p{N}])(["“”«»‘’'])(?=\S)(.+?)(["“”«»‘’'])(?![\p{L}\p{N}])/gu;
// @name, s/subspace, #channel, :emoji: and web addresses.
const NAMED = /https?:\/\/\S+|@[\p{L}\p{N}._-]*[\p{L}\p{N}]|(?<![\p{L}\p{N}/])s\/[a-z0-9_]+|#[\p{L}\p{N}_-]*[\p{L}\p{N}]|:[a-z0-9_-]*[a-z][a-z0-9_-]*:/giu;
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu;

/**
 * The stable half of a message's words: lower case, without emoji, with digits,
 * quoted names, @names and addresses replaced by a placeholder. "Saved “Beans” ✨" and
 * "Saved “Peas” ✨" are the same kind of message.
 */
export const normalizeNoticeText = (value: unknown): string =>
	(typeof value === 'string' ? value : '')
		.normalize('NFC')
		.replace(QUOTED, '$1*')
		.replace(NAMED, '*')
		// Digits first: the characters 0-9 also carry the Emoji property.
		.replace(/\d+(?:[.,:]\d+)*/g, '#')
		.replace(EMOJI, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, MAX_SUB_TYPE_CHARS)
		.trim();

/** A short mark for why something failed. The words can hold private text, so they are never stored in the key. */
export const failureMark = (reason: unknown): string => {
	const text = normalizeNoticeText(reason);
	let high = 0xdeadbeef;
	let low = 0x41c6ce57;
	for (let index = 0; index < text.length; index++) {
		high = Math.imul(high ^ text.charCodeAt(index), 2654435761);
		low = Math.imul(low ^ text.charCodeAt(index), 1597334677);
	}
	return text && `${(high >>> 0).toString(36)}-${(low >>> 0).toString(36)}`;
};

export const noticeSurfaceOf = (type: string): NotificationMuteSurface => (isNotificationType(type) ? 'notification' : 'toast');

export type NoticeIdentityInput = {
	type?: string;
	subType?: string;
	status?: string;
	title?: string;
	description?: string;
};

/**
 * A toast's identity. Callers with changing words pass `type`/`subType`;
 * everyone else gets `toast:<status>` plus the normalised title (the
 * description when there is no title). An error adds a mark of its description: many
 * failures share one title ("That didn't work"), and turning one off must
 * never hide another.
 */
export const noticeIdentity = (input: NoticeIdentityInput): NotificationMuteKey => {
	const type = input.type || `toast:${input.status || 'note'}`;
	// An explicit type without a sub type is one kind of message, whatever it says.
	const subType = input.subType || (input.type ? '' : (input.status === 'error' && `${normalizeNoticeText(input.title).slice(0, 160)} ${failureMark(input.description)}`.trim()) || normalizeNoticeText(input.title) || normalizeNoticeText(input.description));
	return { surface: noticeSurfaceOf(type), type, subType: subType ? subType.slice(0, MAX_SUB_TYPE_CHARS) : null, actorId: null };
};

type StoredNotice = {
	type: string;
	actorId?: string | null;
	targetId?: string | null;
	postId?: string | null;
	title?: string | null;
	detail?: string | null;
	preview?: string | null;
	outcome?: string | null;
	noticeType?: string | null;
	noticeSubType?: string | null;
};

export type NotificationThread = 'post' | 'comment' | 'conversation' | 'subspace';

// The one post, comment, conversation or subspace a notification belongs to.
// Types left out have no thread to turn off: a follow names only a person, and
// a new post or a share is its own post.
const THREAD_OF: Partial<Record<NotificationType, NotificationThread>> = {
	comment: 'post',
	reply: 'comment',
	reaction: 'post',
	mention: 'post',
	'chat-message': 'conversation',
	'chat-request': 'conversation',
	'subspace-role': 'subspace',
	'subspace-ban': 'subspace',
	'subspace-join-request': 'subspace',
	'subspace-join-accepted': 'subspace'
};
export const NOTIFICATION_THREAD_TYPES = Object.keys(THREAD_OF);

// System notes whose title says which action, reminder or alert it was.
const TITLED_TYPES: readonly string[] = ['action-run', 'lopu-reminder', 'lopu-message', 'device-alert'];

/** Someone did this, so turning it off can be about that person or thread. */
export const isPersonNotification = (type: string): boolean => isNotificationType(type) && NOTIFICATION_TYPE_CATEGORY[type] !== 'system';

export const notificationThread = (item: StoredNotice): { kind: NotificationThread; id: string } | null => {
	const kind = THREAD_OF[item.type as NotificationType];
	const id = item.postId || item.targetId;
	// A mention in a chat names the chat; one in a post or comment names the post.
	return kind && id ? { kind: item.type === 'mention' && !item.postId ? 'conversation' : kind, id } : null;
};

/** The identity of a stored notification: the same key its toast has. */
export const notificationIdentity = (item: StoredNotice): NotificationMuteKey => {
	if (item.type === 'system-message') {
		// A saved toast. Rows older than api.notifications-record 1.1.0 carry no key.
		if (item.noticeType) return { surface: noticeSurfaceOf(item.noticeType), type: item.noticeType, subType: item.noticeSubType || null, actorId: null };
		return noticeIdentity({ status: item.outcome === 'ok' ? 'success' : item.outcome === 'error' ? 'error' : 'info', title: item.title || '', description: item.detail || item.preview || '' });
	}
	const person = isPersonNotification(item.type);
	return {
		surface: 'notification',
		type: item.type,
		subType: person ? notificationThread(item)?.id || null : TITLED_TYPES.includes(item.type) ? normalizeNoticeText(item.title) || null : null,
		actorId: person ? item.actorId || null : null
	};
};

export const muteMatches = (mute: NotificationMuteKey, key: NotificationMuteKey): boolean =>
	mute.surface === key.surface &&
	mute.type === key.type &&
	(!mute.subType || mute.subType === key.subType) &&
	(!mute.actorId || mute.actorId === key.actorId);

export const isMuted = (mutes: readonly NotificationMuteKey[], key: NotificationMuteKey): boolean => mutes.some((mute) => muteMatches(mute, key));

/** Every mute that would silence `key`: at most four, whatever the list's size. */
export const muteKeysFor = (key: NotificationMuteKey): NotificationMuteKey[] =>
	(key.subType ? [null, key.subType] : [null]).flatMap((subType) =>
		(key.actorId ? [null, key.actorId] : [null]).map((actorId) => ({ surface: key.surface, type: key.type, subType, actorId }))
	);

export const sameMuteKey = (a: NotificationMuteKey, b: NotificationMuteKey): boolean =>
	a.surface === b.surface && a.type === b.type && (a.subType || null) === (b.subType || null) && (a.actorId || null) === (b.actorId || null);

const bounded = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

/** Validate one mute from a request. The surface always follows from the type. */
export const parseMuteInput = (input: unknown): (NotificationMuteKey & { label: string | null }) | null => {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
	const { type, subType, actorId, label, ...rest } = input as Record<string, unknown>;
	if (Object.keys(rest).length || typeof type !== 'string') return null;
	// `system-message` is the saved copy of every toast, never one kind of notice.
	if (type === 'system-message' || type === TURNED_OFF_NOTICE_TYPE || (!isNotificationType(type) && !TOAST_TYPE_PATTERN.test(type))) return null;
	if (subType != null && !bounded(subType, MAX_SUB_TYPE_CHARS)) return null;
	if (actorId != null && !bounded(actorId, 128)) return null;
	if (label != null && typeof label !== 'string') return null;
	return { surface: noticeSurfaceOf(type), type, subType: (subType as string) || null, actorId: (actorId as string) || null, label: (label as string) || null };
};

/** An explicit toast key from a request; null when it is not one. */
export const isNoticeType = (value: unknown): value is string => typeof value === 'string' && value !== 'system-message' && (isNotificationType(value) || TOAST_TYPE_PATTERN.test(value));
export const isNoticeSubType = (value: unknown): value is string => bounded(value, MAX_SUB_TYPE_CHARS);
