import type { ShareItem, ShareRule } from '~/api/utils/things/shareItems';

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

export const levelTick = (item: ShareItem, draft: ItemDraft | undefined, subjects: readonly string[], option: ShareLevel): TickState => {
	if (option === 'read' && item.includedByRoot) return { checked: true, mixed: false, locked: true, why: 'Included because this page uses it' };
	const ranks = subjects.map((subject) => rank(levelOf(item, draft, subject)));
	const having = ranks.filter((value) => value >= RANK[option]).length;
	const checked = !!ranks.length && having === ranks.length;
	const stronger = checked && ranks.every((value) => value > RANK[option]);
	return { checked, mixed: having > 0 && !checked, locked: stronger, ...(stronger ? { why: 'Part of the stronger tick' } : {}) };
};
export const runTick = (item: ShareItem, draft: ItemDraft | undefined, subjects: readonly string[]): TickState => {
	const having = subjects.filter((subject) => runsOf(item, draft, subject)).length;
	return { checked: !!subjects.length && having === subjects.length, mixed: having > 0 && having < subjects.length, locked: false };
};

const emptyDraft: ItemDraft = { levels: {}, run: {} };
export const setLevel = (item: ShareItem, draft: ItemDraft = emptyDraft, subjects: readonly string[], option: ShareLevel, on: boolean): ItemDraft => {
	const levels = { ...draft.levels };
	for (const subject of subjects) {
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

const VERB = { read: 'can read', create: 'can create', update: 'can change' } as const;
export const ruleText = (rule: ShareRule): string => {
	const what = rule.ids !== null ? `${rule.ids} chosen ${rule.ids === 1 ? 'Thing' : 'Things'}` : `${rule.operation === 'create' ? '' : 'all '}“${rule.schema ?? 'Things'}”`;
	const where = rule.folder ? ` in “${rule.folder}”` : '';
	const fields = rule.fields === '*' ? 'every field' : rule.fields.length ? `only ${rule.fields.join(', ')}` : 'no fields';
	return `Its runs ${VERB[rule.operation]} ${what}${where}: ${fields}.${rule.count === null ? '' : ` ${rule.count} now.`}`;
};
