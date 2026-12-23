import type { ShareItem, ShareRule } from '~/api/utils/things/shareItems';
import { aclAllows } from '~/schemas/registry';

// Pure state for "Choose what is included": what each tick means, and the
// exact entries one save adds and removes.

export type ShareLevel = 'read' | 'comment' | 'write';
const RANK: Record<ShareLevel, number> = { read: 1, comment: 2, write: 3 };
const rank = (level: ShareLevel | null): number => (level ? RANK[level] : 0);
const entryOf = (subject: string, level: ShareLevel): string => (level === 'read' ? subject : `${subject}/${level}`);

/** Chosen changes for one item, by subject. Anything not named stays as saved. */
export type ItemDraft = { levels: Record<string, ShareLevel | null>; run: Record<string, boolean> };
export type ShareDrafts = Record<string, ItemDraft>;
export type TickState = { checked: boolean; mixed: boolean; locked: boolean; why?: string };

export const savedLevel = (item: ShareItem, subject: string): ShareLevel | null =>
	(['write', 'comment', 'read'] as const).find((level) => item.audience?.entries.includes(entryOf(subject, level))) ?? null;
const levelOf = (item: ShareItem, draft: ItemDraft | undefined, subject: string) => (draft && subject in draft.levels ? draft.levels[subject] : savedLevel(item, subject));
const runsOf = (item: ShareItem, draft: ItemDraft | undefined, subject: string) => draft?.run[subject] ?? !!item.run?.entries.includes(subject);

// What one person or group can open is decided by the rule the server uses.
const allows = (entries: readonly string[], subject: string): boolean => aclAllows([...entries], subject.startsWith('tt:group/')
	? { id: 'visitor', groupIds: new Set([subject.slice('tt:group/'.length)]) }
	: { id: 'visitor', username: subject.slice('tt:user/'.length) }, 'owner');
const ownEntries = (subject: string) => new Set((['read', 'comment', 'write'] as const).map((level) => entryOf(subject, level)));
/** An exclusion saved on the Thing: no grant given here can get past it. */
export const isBlocked = (item: ShareItem, subject: string): boolean => !!item.audience && !allows([...item.audience.entries, subject], subject);
/** Why a subject can open it without a tick of its own, or null. */
const readsAnyway = (item: ShareItem, subject: string): string | null => {
	const by = item.includedBy.find(({ entries }) => allows(entries, subject));
	if (by) return `Included because “${by.name}” uses it`;
	const own = ownEntries(subject);
	return !isBlocked(item, subject) && allows((item.audience?.entries ?? []).filter((entry) => !own.has(entry)), subject) ? 'Everyone can already open it' : null;
};

/** Who else can open it, set on the Thing itself. */
export const audienceText = (item: ShareItem): string | null => {
	const entries = item.audience?.entries ?? [];
	const open = aclAllows(entries, null, 'owner') ? ['Everyone can open it'] : [
		entries.includes('tt:hidden') && 'Anyone with the link can open it',
		entries.includes('tt:userFriends') && 'Your friends can open it',
		entries.includes('tt:userFamily') && 'Your family circle can open it'
	].filter(Boolean);
	return open.length ? `${open.join('. ')}.` : null;
};
export const blockedSubjects = (item: ShareItem): string[] =>
	[...new Set((item.audience?.entries ?? []).flatMap((entry) => /^-(tt:(?:user|group)\/[^/]+)/.exec(entry)?.[1] ?? []))];
export const includedText = (item: ShareItem): string | null => {
	if (item.includedByRoot) return 'Included because this page uses it. Everyone who can open the page can see it.';
	if (item.includedBy.length) return `Included because ${item.includedBy.map(({ name }) => `“${name}”`).join(', ')} ${item.includedBy.length === 1 ? 'uses' : 'use'} it. Everyone who can open ${item.includedBy.length === 1 ? 'that' : 'one of those'} can see it.`;
	return item.mayBeIncluded ? 'May be included by a page or another shared Thing here. Open “Choose what is included” there to be sure.' : null;
};

export const levelTick = (item: ShareItem, draft: ItemDraft | undefined, subjects: readonly string[], option: ShareLevel): TickState => {
	if (option === 'read' && item.includedByRoot) return { checked: true, mixed: false, locked: true, why: 'Included because this page uses it' };
	const states = subjects.map((subject) => {
		const anyway = option === 'read' ? readsAnyway(item, subject) : null, blocked = isBlocked(item, subject);
		const level = blocked ? 0 : rank(levelOf(item, draft, subject));
		const why = anyway ?? (blocked ? 'Blocked on the Thing itself' : level > RANK[option] ? 'Part of the stronger tick' : null);
		return { has: !!anyway || level >= RANK[option], blocked: blocked && !anyway, why };
	});
	const having = states.filter((state) => state.has).length, open = states.filter((state) => !state.blocked);
	// A blocked person keeps the box from being full, but it can still be cleared for the rest.
	const checked = !!open.length && open.every((state) => state.has);
	const why = states.length && states.every((state) => state.why) ? states[0].why! : undefined;
	return { checked, mixed: having > 0 && having < states.length, locked: !!why, ...(why ? { why } : {}) };
};
export const runTick = (item: ShareItem, draft: ItemDraft | undefined, subjects: readonly string[]): TickState => {
	const having = subjects.filter((subject) => runsOf(item, draft, subject)).length;
	return { checked: !!subjects.length && having === subjects.length, mixed: having > 0 && having < subjects.length, locked: false };
};

const emptyDraft: ItemDraft = { levels: {}, run: {} };
export const setLevel = (item: ShareItem, draft: ItemDraft = emptyDraft, subjects: readonly string[], option: ShareLevel, on: boolean): ItemDraft => {
	const levels = { ...draft.levels };
	for (const subject of subjects) {
		if (isBlocked(item, subject)) continue;
		const now = levelOf(item, draft, subject), saved = savedLevel(item, subject);
		if (on && rank(now) < RANK[option]) levels[subject] = option;
		// Unticking goes back to what was saved below it, and never leaves more than that.
		if (!on && rank(now) >= RANK[option]) levels[subject] = option === 'read' ? null : rank(saved) < RANK[option] ? saved : 'read';
	}
	return { ...draft, levels };
};
export const setRun = (draft: ItemDraft = emptyDraft, subjects: readonly string[], on: boolean): ItemDraft => ({ ...draft, run: { ...draft.run, ...Object.fromEntries(subjects.map((subject) => [subject, on])) } });

/** Comment and Edit only count on a custom audience, so a first one adds it. */
const needsCustom = (item: ShareItem, add: readonly string[]): boolean => !item.audience?.entries.includes('tt:custom') && add.some((entry) => /\/(?:comment|write)$/.test(entry));

const audienceChange = (item: ShareItem, draft: ItemDraft) => {
	const add: string[] = [], remove: string[] = [];
	for (const [subject, level] of Object.entries(draft.levels)) {
		const wanted = level && entryOf(subject, level);
		if (wanted && !item.audience!.entries.includes(wanted)) add.push(wanted);
		for (const other of ['read', 'comment', 'write'] as const) {
			const entry = entryOf(subject, other);
			if (entry !== wanted && item.audience!.entries.includes(entry)) remove.push(entry);
		}
	}
	if (needsCustom(item, add)) add.unshift('tt:custom');
	return { add, remove };
};

/** Said before saving, whenever a tick would change what everyone else can do. */
export const customNotice = (item: ShareItem, draft: ItemDraft | undefined): string | null => {
	if (!draft || !item.audience || !audienceChange(item, draft).add.includes('tt:custom')) return null;
	const others = item.audience.entries.some((entry) => !entry.startsWith('-') && entry !== 'tt:user' && !entry.startsWith('tt:user/') && !entry.startsWith('tt:group/'));
	return others
		? 'Saving this turns on a custom audience: everyone else who can open it will only be able to read it.'
		: 'Saving this turns on a custom audience. Nobody else gets access.';
};

export type ShareChange = { id: string; audience?: { add: string[]; remove: string[]; expectedRevision: string | null }; run?: { add: string[]; remove: string[]; expectedRevision: string | null } };
export const shareChanges = (items: ReadonlyMap<string, ShareItem>, drafts: ShareDrafts): ShareChange[] =>
	Object.entries(drafts).flatMap(([id, draft]) => {
		const item = items.get(id);
		if (!item?.audience) return [];
		const audience = audienceChange(item, draft);
		const run = { add: [] as string[], remove: [] as string[] };
		for (const [subject, on] of Object.entries(draft.run)) if (on !== !!item.run?.entries.includes(subject)) run[on ? 'add' : 'remove'].push(subject);
		const change: ShareChange = {
			id,
			...(audience.add.length || audience.remove.length ? { audience: { ...audience, expectedRevision: item.audience.revision } } : {}),
			...(item.run && (run.add.length || run.remove.length) ? { run: { ...run, expectedRevision: item.run.revision } } : {})
		};
		return change.audience || change.run ? [change] : [];
	});

/** Sends the changes in order, `size` at a time, and stops at the first part
 * that fails: what was sent before it stays saved. */
export const saveInParts = async (changes: ShareChange[], size: number, send: (part: ShareChange[]) => Promise<unknown>): Promise<{ saved: number; failure?: unknown }> => {
	let saved = 0;
	while (saved < changes.length) {
		const part = changes.slice(saved, saved + size);
		try { await send(part); } catch (failure) { return { saved, failure }; }
		saved += part.length;
	}
	return { saved };
};

const VERB = { read: 'can read', create: 'can create', update: 'can change' } as const;
export const ruleText = (rule: ShareRule): string => {
	const what = rule.ids !== null ? `${rule.ids} chosen ${rule.ids === 1 ? 'Thing' : 'Things'}` : `${rule.operation === 'create' ? '' : 'all '}“${rule.schema ?? 'Things'}”`;
	const where = rule.folder ? ` in “${rule.folder}”` : '';
	const fields = rule.fields === '*' ? 'every field' : rule.fields.length ? `only ${rule.fields.join(', ')}` : 'no fields';
	return `Its runs ${VERB[rule.operation]} ${what}${where}: ${fields}.${rule.count === null ? '' : ` ${rule.count} now.`}`;
};
