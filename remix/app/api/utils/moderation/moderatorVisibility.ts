// What moderators may see of a flagged Thing's content.
//
// Owner decision (13 December 2026): "Private content should stay private,
// only content which is accessible via a public link (anyone with the link) or
// publically (public) should be accessible by moderators."
//
// The rule reuses the canonical read check (canView / canViewInherited) for an
// anonymous visitor who holds the Thing's own link. That is exactly "public or
// anyone with the link": friends, family, private, group and other restricted
// audiences, private subspaces and relational ACL grants all fail it, and
// attached media and comments are judged through the Thing they inherit from.
// The moderation verdict is set aside first, so a blocked or pending Thing is
// judged by its audience rather than hidden by the verdict under review.
// Callers redact text, names and titles for every Thing this returns false
// for; moderation metadata (kind, owner, audience, verdict) stays visible.
import { ACL_INHERIT } from '~/schemas/registry';
import { getHomeThingsCollection, getThingsCollection } from '../mongodb/collections';
import { canView, canViewInherited, prepareRelationalAcls, withThingLink, type ThingDoc } from '../things/things';

export type ModeratorVisibilityLookup = (shareId: string) => Promise<ThingDoc | null>;

const withoutVerdict = (doc: ThingDoc): ThingDoc => {
	const { moderation: _verdict, ...rest } = doc as ThingDoc & { moderation?: unknown };
	return rest as ThingDoc;
};

const aclEntries = (doc: ThingDoc): string[] => (Array.isArray(doc.acl) ? doc.acl.filter((entry): entry is string => typeof entry === 'string') : []);

export const linkHolderCanSee = async (doc: ThingDoc, lookup: ModeratorVisibilityLookup, aclCollection?: unknown): Promise<boolean> => {
	if (!doc || typeof doc.shareId !== 'string' || !doc.shareId) return false;
	const subject = withoutVerdict(doc);
	const viewer = withThingLink(null, subject.shareId);
	if (aclEntries(subject).includes(ACL_INHERIT)) {
		return canViewInherited(
			subject,
			viewer,
			async (shareId) => {
				const ancestor = await lookup(shareId);
				return ancestor ? withoutVerdict(ancestor) : null;
			},
			aclCollection
		);
	}
	if (typeof subject.aclGeneration === 'string' && subject.aclGeneration) {
		await prepareRelationalAcls(aclCollection || (await getThingsCollection()), [subject], viewer);
	}
	return canView(subject, viewer);
};

// Inheritance chains (reply → comment → post, media → post) are prefetched a
// few hops at a time in batches; any longer chain falls back to the cached
// per-hop lookup that canViewInherited drives.
const PREFETCH_HOPS = 4;

// Heavy content never takes part in the access decision, so it is not read.
const VISIBILITY_PROJECTION = { 'crystal.text': 0, 'crystal.blocks': 0 } as const;

export type ModeratorVisibility = (shareIds: readonly string[]) => Promise<Set<string>>;

export const createMongoModeratorVisibility = (): ModeratorVisibility => async (shareIds) => {
	const wanted = [...new Set(shareIds.filter((id) => typeof id === 'string' && !!id))];
	if (!wanted.length) return new Set();
	// Attachments and flags live on home, posts and comments on the selected
	// data plane; they are one collection unless a data-plane override is on.
	const collections = [...new Set([await getHomeThingsCollection(), await getThingsCollection()])];
	const cache = new Map<string, ThingDoc | null>();
	const loadMany = async (ids: string[]) => {
		const missing = [...new Set(ids)].filter((id) => !cache.has(id));
		if (!missing.length) return;
		for (const collection of collections) {
			const pending = missing.filter((id) => !cache.get(id));
			if (!pending.length) break;
			const docs = (await (collection as any).find({ shareId: { $in: pending } }, { projection: VISIBILITY_PROJECTION }).toArray()) as ThingDoc[];
			for (const doc of docs) if (typeof doc.shareId === 'string' && !cache.get(doc.shareId)) cache.set(doc.shareId, doc);
		}
		for (const id of missing) if (!cache.has(id)) cache.set(id, null);
	};
	await loadMany(wanted);
	let frontier = wanted;
	for (let hop = 0; hop < PREFETCH_HOPS && frontier.length; hop += 1) {
		const next = frontier
			.map((id) => cache.get(id))
			.filter((doc): doc is ThingDoc => !!doc && aclEntries(doc).includes(ACL_INHERIT) && typeof doc.targetId === 'string' && !!doc.targetId)
			.map((doc) => String(doc.targetId))
			.filter((id) => !cache.has(id));
		if (!next.length) break;
		await loadMany(next);
		frontier = next;
	}
	const lookup: ModeratorVisibilityLookup = async (shareId) => {
		if (!cache.has(shareId)) await loadMany([shareId]);
		return cache.get(shareId) ?? null;
	};
	const aclCollection = await getThingsCollection();
	const visible = new Set<string>();
	await Promise.all(
		wanted.map(async (id) => {
			const doc = cache.get(id);
			if (doc && (await linkHolderCanSee(doc, lookup, aclCollection))) visible.add(id);
		})
	);
	return visible;
};
