import type { SavedLast } from '~/api/utils/things/contentApproval';
import type { ReviewedDocument } from '~/api/utils/things/contentReview';

// What the review of changed content says and decides, without a screen. The
// server decides what waits (api/utils/things/contentApproval.ts).

/** What was drawn: the page, Component or data, and the statement that its read gave for
 * each document in it. Null is a document that this person has not approved. */
export type DrawnDocuments = Record<string, string | null>;

/** Characters that take no room or turn the reading order show as their code. */
export const plainText = (text: string): string =>
	text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

export const saidBy = ({ by, name }: SavedLast): string =>
	by === 'you' ? 'You saved last, after another change.' :
	by === 'person' ? `${name ? `@${plainText(name)}` : 'Another person'} saved last.` :
	by === 'connection' ? `${name ? `Your connection “${plainText(name)}”` : 'An app or token'} saved last.` :
	by === 'action' ? 'An Action saved last.' : by === 'chat' ? 'Lopu saved last, in a chat.' : 'An app or token saved last.';

/** The documents that a refused run waits for, from a thrown failure or from the answer
 * of a browser Action whose child was refused. Null for anything else. */
export const reviewRefusal = (answer: unknown): string[] | null => {
	const { reason, review } = (answer && typeof answer === 'object' ? answer : {}) as { reason?: unknown; review?: { documents?: unknown } | null };
	if (reason !== 'review_needed') return null;
	return Array.isArray(review?.documents) ? review.documents.filter((id): id is string => typeof id === 'string') : [];
};

/** After a refusal the page is read again. These may still wait: what the new read did not
 * find approved, and what the refusal named and the page does not hold, such as an Action. */
export const stillWaiting = (refused: readonly string[], fresh: DrawnDocuments): string[] =>
	[...new Set([...Object.keys(fresh).filter((id) => fresh[id] === null), ...refused.filter((id) => !Object.prototype.hasOwnProperty.call(fresh, id))])];

// The names a control may hold that no Action has (Actions/useTtActionClicks.tsx).
const BUILT_IN = ['', '$ui', '$refresh', '$install'];
export type NamedActions = { loads: string[]; runs: string[] };
/** The Actions that this content names: those that a source or the page's opening starts,
 * and those that a control, a step or a list starts. A help for reading; the review shows all of it. */
export const namedActions = (content: unknown): NamedActions => {
	const loads = new Set<string>(), runs = new Set<string>();
	const visit = (value: unknown, automatic: boolean): void => {
		if (Array.isArray(value)) { for (const entry of value) visit(entry, automatic); return; }
		if (!value || typeof value !== 'object') return;
		for (const [key, entry] of Object.entries(value)) {
			if (['action', 'ttAction', 'data-tt-action'].includes(key) && typeof entry === 'string') { if (!BUILT_IN.includes(entry)) (automatic && key === 'action' ? loads : runs).add(entry); }
			else visit(entry, key === 'source' || key === 'activationAction');
		}
	};
	visit(content, false);
	return { loads: [...loads], runs: [...runs] };
};

/** The person's own connections that saved last and may not run Actions: the review names
 * them with the second way out. Another person's connection is never named. */
export const connectionsWithoutRuns = (documents: readonly ReviewedDocument[]): string[] =>
	[...new Set(documents.filter(({ own, savedBy }) => own && savedBy.by === 'connection' && savedBy.name && savedBy.runsActions === false).map(({ savedBy }) => savedBy.name!))];

const KINDS: Record<string, string> = { webpage: 'Page', component: 'Component', action: 'Action', schema: 'Schema' };
export const kindTitle = (kind: string): string => KINDS[kind] ?? 'Thing';
export const reviewTitle = (documents: readonly { name: string; kind: string }[]): string =>
	documents.length === 1 ? `“${plainText(documents[0].name) || `Untitled ${kindTitle(documents[0].kind).toLowerCase()}`}” changed` : `${documents.length} parts of this page changed`;
