import { isPersonNotification, type NotificationMute, type NotificationMuteInput, type NotificationMuteKey } from '~/schemas/notificationMutes';
import { NOTIFICATION_TYPE_META } from './notificationCore';
import { isNotificationType } from '~/schemas/registry';

// The words for turning a notification off: the dialog's choices and the
// Settings list. Pure, so both are tested without a browser.

const typeLabel = (type: string): string => (isNotificationType(type) ? NOTIFICATION_TYPE_META[type].label : type);
const inSentence = (type: string): string => {
	const label = typeLabel(type);
	return label.charAt(0).toLowerCase() + label.slice(1);
};

// What a sub type of a person's notification names: [the choice, the list row].
const THREADS: Record<string, [string, string]> = {
	comment: ['This post only', 'One post'],
	reply: ['Replies to this comment only', 'One comment'],
	reaction: ['This post or comment only', 'One post or comment'],
	mention: ['This post or conversation only', 'One post or conversation'],
	'chat-message': ['This conversation only', 'One conversation'],
	'chat-request': ['This conversation only', 'One conversation']
};
const threadCopy = (type: string): [string, string] => THREADS[type] || ['This subspace only', 'One subspace'];

export type MuteChoiceId = 'person' | 'thread' | 'type';
export type MuteChoice = { id: MuteChoiceId; label: string; hint: string; mute: NotificationMuteInput };

/** The tick boxes for a notification from a person; [] turns off in one press. */
export const muteChoices = (key: NotificationMuteKey, label: string, actorName?: string | null): MuteChoice[] => {
	if (!isPersonNotification(key.type)) return [];
	const name = actorName || 'this person';
	const about = inSentence(key.type);
	const others = key.type === 'connection-message' ? `Other ${about} still show.` : `Other people's ${about} still show.`;
	return [
		...(key.actorId ? [{ id: 'person' as const, label: `From ${name} only`, hint: others, mute: { type: key.type, actorId: key.actorId, label } }] : []),
		...(key.subType ? [{ id: 'thread' as const, label: threadCopy(key.type)[0], hint: 'From everyone, but only here.', mute: { type: key.type, subType: key.subType, label } }] : []),
		{ id: 'type' as const, label: `All ${about}`, hint: 'From everyone, everywhere. This also turns off its push switch in Settings.', mute: { type: key.type } }
	];
};

/** What the ticks do together, said beside them. */
export const muteChoicesNote = (choices: MuteChoice[], ticked: ReadonlySet<MuteChoiceId>): string => {
	if (ticked.has('type') && ticked.size > 1) return `“${choices.find((choice) => choice.id === 'type')?.label}” already covers the other choices.`;
	if (ticked.size > 1) return 'Both are turned off: everything from this person, and everyone here.';
	return '';
};

/** The mutes to save: the widest choice alone when it covers the rest. */
export const mutesToSave = (choices: MuteChoice[], ticked: ReadonlySet<MuteChoiceId>): NotificationMuteInput[] => {
	const chosen = choices.filter((choice) => ticked.has(choice.id));
	return (chosen.some((choice) => choice.id === 'type') ? chosen.filter((choice) => choice.id === 'type') : chosen).map((choice) => choice.mute);
};

/** One row of Settings → Notifications → Turned off. */
export const describeMute = (mute: NotificationMute): { title: string; hint: string } => {
	if (mute.surface === 'toast') {
		const kind = mute.type === 'toast:error' ? 'Error message on screen' : 'Message on screen';
		return { title: mute.label || mute.subType || mute.type.replace(/^toast:/, '').replace(/-/g, ' '), hint: kind };
	}
	const parts = [
		mute.actorId && `From ${mute.actorName || (mute.type === 'connection-message' ? 'one connection' : 'one person')} only`,
		mute.subType && (isPersonNotification(mute.type) ? threadCopy(mute.type)[1] : 'One kind'),
		!mute.actorId && !mute.subType && 'All of them'
	].filter(Boolean);
	return { title: typeLabel(mute.type), hint: `${parts.join(', ')}${mute.label && (mute.subType || (mute.actorId && !mute.actorName)) ? `: ${mute.label}` : ''}` };
};
