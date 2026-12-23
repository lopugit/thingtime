export type ArchivedAccountRow = {
	id: string;
	username: string;
	displayName: string;
	email: string | null;
	archivedAt: string;
	archivedBy: { id: string; username: string } | null;
	deleting: boolean;
};

export type ArchivedAccountContents = {
	things: number;
	byKind: Record<string, number>;
	attachments: number;
	attachmentBytes: number;
	sessions: number;
};

const LISTED_KINDS = 5;

const count = (value: number, singular: string, plural: string) => `${value.toLocaleString('en-US')} ${value === 1 ? singular : plural}`;

/** "12 Things, 3 files, 4 sessions and tokens": what a finished delete removed. */
export const deletedCountsLabel = (deleted: { things: number; attachments: number; sessions: number }) =>
	`${count(deleted.things, 'Thing', 'Things')}, ${count(deleted.attachments, 'file', 'files')}, ${count(deleted.sessions, 'session or token', 'sessions and tokens')}`;

/** Exactly what a permanent delete removes. `fileSize` is the already formatted attachmentBytes. */
export const deletionSummary = (username: string, contents: ArchivedAccountContents, fileSize: string) => {
	const kinds = Object.entries(contents.byKind)
		.filter(([, total]) => total > 0)
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	const listed = kinds.slice(0, LISTED_KINDS).map(([kind, total]) => `${kind}: ${total.toLocaleString('en-US')}`).join(', ');
	const more = kinds.length - LISTED_KINDS;
	const breakdown = listed ? ` (${listed}${more > 0 ? ` and ${count(more, 'more kind', 'more kinds')}` : ''})` : '';
	return (
		`This permanently removes @${username}'s account and everything it owns: ` +
		`${count(contents.things, 'Thing', 'Things')}${breakdown}, ` +
		`${count(contents.attachments, 'file', 'files')} (${fileSize}), ` +
		`${count(contents.sessions, 'session or token', 'sessions and tokens')}. ` +
		'Things other people made are not removed. This cannot be undone.'
	);
};

/** The delete button unlocks only once the contents are on screen and the username is typed exactly. */
export const canConfirmDeletion = (username: string, typed: string, contents: ArchivedAccountContents | null) => contents !== null && typed === username;
