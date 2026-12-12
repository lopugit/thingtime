// Admin moderation review of ONE flagged Thing: the Thing itself, where it is
// used (its bound target, folder and parent lineage, plus file Things that
// wrap an attachment) and the Things related to it (attachments, comments and
// shares on it and on the post it is used in).
//
// Generic Thing reads deliberately hide blocked and other accounts' private
// Things from administrators too (things.ts canView): moderators review
// through the moderation queue. This read keeps that boundary narrow — only a
// Thing that HAS a moderationFlag row is readable here, and its relationships
// are returned as bounded summaries (kind, label excerpt, owner, coarse
// audience, moderation state). No ACL entries, link keys, object keys or other
// stored fields leave the server.
//
// Moderators only see the content of Things that are public or shared with
// anyone who has the link (moderatorVisibility.ts). Every other Thing in this
// read, the flagged one included, keeps its kind, owner, audience and verdict
// but has its label, text, file name, title and description withheld.
import { audienceOfAcl, type ThingAudience } from '~/components/Sharing/audienceCore';
import { ACL_INHERIT } from '~/schemas/registry';
import { findUsersByIds } from '../auth/users';
import { getHomeThingsCollection, getThingsCollection } from '../mongodb/collections';
import { moderationFlagShareId, MODERATION_FLAG_THINGTIME } from './analyzeAttachment';
import { TEXT_MODERATED_THINGTIMES } from './analyzeText';
import { toFlagRow, type ModerationFlagRow } from './moderationAdmin';
import { createMongoModeratorVisibility, type ModeratorVisibility } from './moderatorVisibility';

export type ModerationSubjectDoc = {
	shareId?: unknown;
	thingtime?: unknown;
	ownerId?: unknown;
	acl?: unknown;
	targetId?: unknown;
	folderId?: unknown;
	parentId?: unknown;
	crystal?: any;
	moderation?: { status?: unknown } | null;
	attachmentPurpose?: unknown;
	attachmentProfileSlot?: unknown;
	attachmentLinked?: unknown;
	attachmentState?: unknown;
	createdAt?: unknown;
	updatedAt?: unknown;
};

export type ModerationThingSummary = {
	id: string;
	kinds: string[];
	label: string;
	ownerId: string | null;
	ownerUsername: string | null;
	// Effective coarse audience. Attached Things (media on a post, comments)
	// carry ["tt:inherit"]: their audience is resolved through the loaded
	// target chain and audienceInherited is set; null when that target is not
	// part of this read (deleted or beyond the lineage budget).
	audience: ThingAudience | null;
	audienceInherited: boolean;
	moderationStatus: string | null;
	// A moderationFlag row exists, so the Thing has its own review page.
	flagged: boolean;
	// Not public or shared with anyone who has the link: label is the
	// MODERATION_HIDDEN_LABEL placeholder and no content is returned.
	contentHidden: boolean;
	createdAt: string | null;
};

// usedIn relations: the Thing the subject is bound to (an attachment's post,
// a comment's parent), the folder holding it, an authored parent link, or a
// file Thing wrapping an attachment.
export type ModerationUsageRelation = 'target' | 'folder' | 'parent' | 'file';
export type ModerationChildKind = 'attachment' | 'comment' | 'share';

export type ModerationUsage = ModerationThingSummary & {
	relation: ModerationUsageRelation;
	// 1 = directly referenced by the subject, 2 = by that Thing, and so on.
	depth: number;
};

export type ModerationRelatedGroup = {
	kind: ModerationChildKind;
	// The Thing these children belong to: the subject itself, or the Thing it
	// is used in (an attachment's post).
	contextId: string;
	total: number;
	items: ModerationThingSummary[];
};

export type ModerationSubjectThing = ModerationThingSummary & {
	updatedAt: string | null;
	// Full post/comment/share text (attachments carry their description in
	// `attachment`); null for Things without text.
	text: string | null;
	attachment: {
		name: string;
		title: string | null;
		description: string | null;
		contentType: string | null;
		mediaKind: string | null;
		size: number | null;
		purpose: string | null;
		profileSlot: string | null;
		linked: boolean;
	} | null;
};

export type ModerationSubject = {
	flag: ModerationFlagRow;
	// null when the flagged Thing was deleted after it was flagged.
	thing: ModerationSubjectThing | null;
	usedIn: ModerationUsage[];
	// false when a bounded lineage or file-wrapper scan stopped early.
	usedInComplete: boolean;
	related: ModerationRelatedGroup[];
};

export type ModerationSubjectStore = {
	findFlag: (targetId: string) => Promise<any | null>;
	// Exact lookup; `prefer` names the plane the Thing most likely lives on
	// (attachments and flags on home, posts on the selected data plane).
	findThing: (id: string, prefer: 'home' | 'data') => Promise<ModerationSubjectDoc | null>;
	flaggedTargets: (ids: string[]) => Promise<Set<string>>;
	children: (targetId: string, kind: ModerationChildKind, limit: number) => Promise<ModerationSubjectDoc[]>;
	countChildren: (targetId: string, kind: ModerationChildKind) => Promise<number>;
	// File Things in the owner's library whose content is this attachment.
	fileWrappers: (ownerId: string, attachmentId: string, limit: number) => Promise<{ docs: ModerationSubjectDoc[]; complete: boolean }>;
	usernames: (ids: string[]) => Promise<Map<string, string>>;
	// The ids whose content moderators may see (public or link-shared).
	moderatorVisible: ModeratorVisibility;
};

// Presentation batches, not data limits: totals are always reported and the
// Thing pages linked from each row show the complete lists.
export const MODERATION_RELATED_BATCH = 20;
export const MODERATION_LINEAGE_NODES = 50;
export const MODERATION_LABEL_CHARS = 160;
export const MODERATION_HIDDEN_LABEL = 'Content hidden: not public or shared by link';
const MODERATION_CHILD_KINDS: ModerationChildKind[] = ['attachment', 'comment', 'share'];
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export const isModerationSubjectId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

const kindsOf = (doc: ModerationSubjectDoc): string[] =>
	(Array.isArray(doc.thingtime) ? doc.thingtime : [doc.thingtime]).filter((kind): kind is string => typeof kind === 'string' && !!kind);

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

const isoOrNull = (value: unknown): string | null => {
	if (!value) return null;
	const date = new Date(value as any);
	return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

const clip = (value: string, max = MODERATION_LABEL_CHARS): string => {
	const flat = value.replace(/\s+/g, ' ').trim();
	return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

export const moderationThingLabel = (doc: ModerationSubjectDoc): string => {
	const crystal = doc.crystal && typeof doc.crystal === 'object' ? doc.crystal : {};
	const kinds = kindsOf(doc);
	const candidates = kinds.includes('attachment')
		? [crystal.title, crystal.name]
		: [crystal.title, crystal.name, crystal.text];
	for (const candidate of candidates) if (typeof candidate === 'string' && candidate.trim()) return clip(candidate);
	if (kinds.some((kind) => TEXT_MODERATED_THINGTIMES.has(kind))) {
		const images = Array.isArray(crystal.images) ? crystal.images.length : 0;
		if (images) return `${images} linked image${images === 1 ? '' : 's'}`;
	}
	return kinds[0] ? `Untitled ${kinds[0]}` : 'Untitled Thing';
};

const directParents = (doc: ModerationSubjectDoc): { id: string; relation: ModerationUsageRelation }[] => {
	const seen = new Set<string>();
	const out: { id: string; relation: ModerationUsageRelation }[] = [];
	const add = (value: unknown, relation: ModerationUsageRelation) => {
		if (!isModerationSubjectId(value) || value === doc.shareId || seen.has(value)) return;
		seen.add(value);
		out.push({ id: value, relation });
	};
	add(doc.targetId, 'target');
	add(doc.folderId, 'folder');
	add(doc.parentId, 'parent');
	add(doc.crystal?.parentId, 'parent');
	return out;
};

const planeFor = (relation: ModerationUsageRelation | ModerationChildKind): 'home' | 'data' => (relation === 'attachment' ? 'home' : 'data');

export const readModerationSubjectFrom = async (
	store: ModerationSubjectStore,
	targetId: string
): Promise<{ ok: false; status: number; error: string } | { ok: true; subject: ModerationSubject }> => {
	if (!isModerationSubjectId(targetId)) return { ok: false, status: 400, error: 'subject must be a Thing id' };
	const flagDoc = await store.findFlag(targetId);
	// Only flagged Things are readable here; everything else keeps the generic
	// ACL-checked Thing pages.
	if (!flagDoc) return { ok: false, status: 404, error: 'No moderation flag for this Thing' };
	const subjectDoc = await store.findThing(targetId, flagDoc.crystal?.targetKind === 'text' ? 'data' : 'home');
	// A deleted Thing's audience can no longer be checked, so the excerpt and
	// file name kept on its flag stay withheld.
	if (!subjectDoc) return { ok: true, subject: { flag: toFlagRow(flagDoc, false), thing: null, usedIn: [], usedInComplete: true, related: [] } };
	const subjectKinds = kindsOf(subjectDoc);
	const isAttachment = subjectKinds.includes('attachment');
	const ownerId = stringOrNull(subjectDoc.ownerId);

	// Where it is used: walk direct references (target, folder, parent)
	// breadth-first. The visited set terminates cycles; the node budget bounds
	// work on pathological chains and is reported as incomplete.
	const usages: { doc: ModerationSubjectDoc; relation: ModerationUsageRelation; depth: number }[] = [];
	const visited = new Set<string>([targetId]);
	let usedInComplete = true;
	let frontier: { id: string; relation: ModerationUsageRelation; depth: number }[] = directParents(subjectDoc).map((edge) => ({ ...edge, depth: 1 }));
	while (frontier.length) {
		const next: typeof frontier = [];
		for (const edge of frontier) {
			if (visited.has(edge.id)) continue;
			if (usages.length >= MODERATION_LINEAGE_NODES) {
				usedInComplete = false;
				break;
			}
			visited.add(edge.id);
			const doc = await store.findThing(edge.id, planeFor(edge.relation));
			if (!doc) continue;
			usages.push({ doc, relation: edge.relation, depth: edge.depth });
			for (const parent of directParents(doc)) next.push({ ...parent, depth: edge.depth + 1 });
		}
		if (!usedInComplete) break;
		frontier = next;
	}
	if (isAttachment && ownerId) {
		const wrappers = await store.fileWrappers(ownerId, targetId, MODERATION_RELATED_BATCH);
		if (!wrappers.complete) usedInComplete = false;
		for (const doc of wrappers.docs) {
			const id = stringOrNull(doc.shareId);
			if (!id || visited.has(id)) continue;
			visited.add(id);
			usages.push({ doc, relation: 'file', depth: 1 });
		}
	}

	// Related: children of the subject and, for media, of the Thing it is
	// bound to (the other media and the comments on that post).
	const contexts = [targetId];
	const boundTarget = isAttachment && isModerationSubjectId(subjectDoc.targetId) ? subjectDoc.targetId : null;
	if (boundTarget && boundTarget !== targetId) contexts.push(boundTarget);
	const groups: { kind: ModerationChildKind; contextId: string; total: number; docs: ModerationSubjectDoc[] }[] = [];
	await Promise.all(
		contexts.flatMap((contextId) =>
			MODERATION_CHILD_KINDS.map(async (kind) => {
				const [total, docs] = await Promise.all([store.countChildren(contextId, kind), store.children(contextId, kind, MODERATION_RELATED_BATCH + 1)]);
				// The subject is never listed as its own relative (a flagged image
				// is one of its post's attachments), so it leaves the total too.
				const items = docs.filter((doc) => doc.shareId !== targetId).slice(0, MODERATION_RELATED_BATCH);
				const selfCounted = subjectDoc.targetId === contextId && subjectKinds.includes(kind) && (kind !== 'attachment' || subjectDoc.attachmentState === 'ready');
				const visibleTotal = Math.max(items.length, total - (selfCounted ? 1 : 0));
				if (visibleTotal > 0) groups.push({ kind, contextId, total: visibleTotal, docs: items });
			})
		)
	);
	groups.sort((a, b) => contexts.indexOf(a.contextId) - contexts.indexOf(b.contextId) || MODERATION_CHILD_KINDS.indexOf(a.kind) - MODERATION_CHILD_KINDS.indexOf(b.kind));

	const everyDoc = [subjectDoc, ...usages.map((usage) => usage.doc), ...groups.flatMap((group) => group.docs)];
	const ids = [...new Set(everyDoc.map((doc) => stringOrNull(doc.shareId)).filter((id): id is string => !!id))];
	const owners = [...new Set(everyDoc.map((doc) => stringOrNull(doc.ownerId)).filter((id): id is string => !!id && id !== 'system'))];
	const [flagged, usernames, visible] = await Promise.all([store.flaggedTargets(ids), store.usernames(owners), store.moderatorVisible(ids)]);
	const flag = toFlagRow(flagDoc, visible.has(targetId));
	const byId = new Map<string, ModerationSubjectDoc>();
	for (const doc of everyDoc) {
		const id = stringOrNull(doc.shareId);
		if (id && !byId.has(id)) byId.set(id, doc);
	}
	const aclOf = (doc: ModerationSubjectDoc): string[] => (Array.isArray(doc.acl) ? doc.acl.filter((entry): entry is string => typeof entry === 'string') : []);
	// Follow tt:inherit through targets already in this read; the hop cap and
	// seen set keep a malformed cycle from looping.
	const audienceFor = (doc: ModerationSubjectDoc): { audience: ThingAudience | null; audienceInherited: boolean } => {
		let current: ModerationSubjectDoc | undefined = doc;
		const seen = new Set<unknown>();
		for (let hop = 0; current && hop <= MODERATION_LINEAGE_NODES; hop += 1) {
			const acl = aclOf(current);
			if (!acl.includes(ACL_INHERIT)) return { audience: audienceOfAcl(acl), audienceInherited: current !== doc };
			seen.add(current.shareId);
			const target = stringOrNull(current.targetId);
			current = target && !seen.has(target) ? byId.get(target) : undefined;
		}
		return { audience: null, audienceInherited: true };
	};
	const summarize = (doc: ModerationSubjectDoc): ModerationThingSummary => {
		const id = String(doc.shareId || '');
		const owner = stringOrNull(doc.ownerId);
		const status = doc.moderation && typeof doc.moderation === 'object' ? stringOrNull(doc.moderation.status) : null;
		const contentHidden = !visible.has(id);
		return {
			id,
			kinds: kindsOf(doc),
			label: contentHidden ? MODERATION_HIDDEN_LABEL : moderationThingLabel(doc),
			ownerId: owner,
			ownerUsername: owner ? usernames.get(owner) ?? null : null,
			...audienceFor(doc),
			moderationStatus: status,
			flagged: flagged.has(id),
			contentHidden,
			createdAt: isoOrNull(doc.createdAt)
		};
	};

	const crystal = subjectDoc.crystal && typeof subjectDoc.crystal === 'object' ? subjectDoc.crystal : {};
	const subjectSummary = summarize(subjectDoc);
	const shown = !subjectSummary.contentHidden;
	const thing: ModerationSubjectThing = {
		...subjectSummary,
		updatedAt: isoOrNull(subjectDoc.updatedAt),
		text: shown && !isAttachment && typeof crystal.text === 'string' && crystal.text.trim() ? crystal.text : null,
		attachment: isAttachment
			? {
					name: shown && typeof crystal.name === 'string' ? crystal.name : '',
					title: shown ? stringOrNull(crystal.title) : null,
					description: shown ? stringOrNull(crystal.description) : null,
					contentType: stringOrNull(crystal.detectedContentType) ?? stringOrNull(crystal.contentType),
					mediaKind: stringOrNull(crystal.mediaKind),
					size: typeof crystal.size === 'number' && Number.isFinite(crystal.size) ? crystal.size : null,
					purpose: stringOrNull(subjectDoc.attachmentPurpose),
					profileSlot: stringOrNull(subjectDoc.attachmentProfileSlot),
					linked: subjectDoc.attachmentLinked === true
				}
			: null
	};
	return {
		ok: true,
		subject: {
			flag,
			thing,
			usedIn: usages.map((usage) => ({ ...summarize(usage.doc), relation: usage.relation, depth: usage.depth })),
			usedInComplete,
			related: groups.map((group) => ({ kind: group.kind, contextId: group.contextId, total: group.total, items: group.docs.map(summarize) }))
		}
	};
};

// Only the fields a summary needs ever leave Mongo.
const SUMMARY_PROJECTION = {
	_id: 0,
	shareId: 1,
	thingtime: 1,
	ownerId: 1,
	acl: 1,
	targetId: 1,
	folderId: 1,
	parentId: 1,
	'crystal.parentId': 1,
	'crystal.title': 1,
	'crystal.name': 1,
	'crystal.text': 1,
	'crystal.images': 1,
	'crystal.description': 1,
	'crystal.contentType': 1,
	'crystal.detectedContentType': 1,
	'crystal.mediaKind': 1,
	'crystal.size': 1,
	'moderation.status': 1,
	attachmentPurpose: 1,
	attachmentProfileSlot: 1,
	attachmentLinked: 1,
	attachmentState: 1,
	createdAt: 1,
	updatedAt: 1
} as const;

const FILE_WRAPPER_SCAN_MS = 3_000;

export const createMongoModerationSubjectStore = (): ModerationSubjectStore => {
	const collectionFor = (plane: 'home' | 'data') => (plane === 'home' ? getHomeThingsCollection() : getThingsCollection());
	const childMatch = (targetId: string, kind: ModerationChildKind) =>
		kind === 'attachment' ? { targetId, thingtime: 'attachment', attachmentState: 'ready' } : { targetId, thingtime: kind };
	return {
		findFlag: async (targetId) => (await getHomeThingsCollection()).findOne({ shareId: moderationFlagShareId(targetId), thingtime: MODERATION_FLAG_THINGTIME } as any),
		findThing: async (id, prefer) => {
			const order: ('home' | 'data')[] = prefer === 'home' ? ['home', 'data'] : ['data', 'home'];
			const seen = new Set<unknown>();
			for (const plane of order) {
				const collection = await collectionFor(plane);
				// Home and data are the same collection unless a data-plane
				// override is active; never query it twice.
				if (seen.has(collection)) continue;
				seen.add(collection);
				const doc = await collection.findOne({ shareId: id } as any, { projection: SUMMARY_PROJECTION });
				if (doc) return doc as ModerationSubjectDoc;
			}
			return null;
		},
		flaggedTargets: async (ids) => {
			if (!ids.length) return new Set();
			const rows = await (await getHomeThingsCollection())
				.find({ thingtime: MODERATION_FLAG_THINGTIME, shareId: { $in: ids.map(moderationFlagShareId) } } as any, { projection: { _id: 0, targetId: 1 } })
				.toArray();
			return new Set(rows.map((row: any) => String(row.targetId || '')).filter(Boolean));
		},
		children: async (targetId, kind, limit) =>
			(await (await collectionFor(planeFor(kind)))
				.find(childMatch(targetId, kind) as any, { projection: SUMMARY_PROJECTION })
				.sort({ createdAt: 1, shareId: 1 })
				.limit(limit)
				.toArray()) as ModerationSubjectDoc[],
		countChildren: async (targetId, kind) => (await collectionFor(planeFor(kind))).countDocuments(childMatch(targetId, kind) as any),
		fileWrappers: async (ownerId, attachmentId, limit) => {
			try {
				const docs = await (await getThingsCollection())
					.find({ thingtime: 'file', ownerId, 'crystal.content.attachmentId': attachmentId } as any, { projection: SUMMARY_PROJECTION })
					.limit(limit)
					.maxTimeMS(FILE_WRAPPER_SCAN_MS)
					.toArray();
				return { docs: docs as ModerationSubjectDoc[], complete: true };
			} catch {
				return { docs: [], complete: false };
			}
		},
		moderatorVisible: createMongoModeratorVisibility(),
		usernames: async (ids) => {
			const users = await findUsersByIds(ids);
			return new Map(
				users
					.map((user: any) => [String(user?._id || ''), typeof user?.username === 'string' ? user.username : ''] as const)
					.filter(([id, username]) => id && username)
			);
		}
	};
};

export const readModerationSubject = (targetId: string) => readModerationSubjectFrom(createMongoModerationSubjectStore(), targetId);
