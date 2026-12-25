import { createHmac, timingSafeEqual } from 'node:crypto';

import { capabilitySatisfies } from '../capabilities/capabilityContract';
import { getThingsCollection } from '../mongodb/collections';
import { mongoDataPlane } from '../mongodb/dataPlane';
import { approvalHash, approvalKind, readApproval, readApprovals, reviewNeeded, type ReviewNeeded } from '../things/contentApproval';
import { signingKey } from '../things/discussionCursor';
import { writtenByProgram } from '../timeline/mutationContext';
import { fail, getThing, isFail, withThingLink, type Fail, type PublicThing, type ThingDoc, type Viewer } from '../things/things';
import { pageDocuments } from '../webpages/webpages';
import { RENDERED_RUN_VERSION } from '~/schemas/browserActions';

// Whether a run that starts from drawn content may use the authority of the person
// who opened it: each document that was drawn has to be one that they approved.
//
// A read says which documents that were, with a signed statement for each, and the
// run sends them back. So a run reads none of them again. The Action itself is
// always checked as it is now (execute.ts).

/** What was drawn: the page, or the Component on its own, and each document in it
 * with its statement. Null is a document that this person has not approved. */
export type DrawnContent = { root: string; documents: Record<string, string | null> };

const PURPOSE = 'thingtime:drawn-content:v1';
const signature = (viewerId: string, documentId: string, hash: string, rootId: string): Buffer | null => {
	const key = signingKey(PURPOSE);
	return key && createHmac('sha256', key).update(JSON.stringify([viewerId, documentId, hash, rootId, mongoDataPlane()])).digest();
};
/** This person had approved this content of the document when it was drawn. */
export const signDrawn = (viewerId: string, documentId: string, hash: string, rootId: string): string | null => {
	const signed = signature(viewerId, documentId, hash, rootId);
	return signed && `${hash}.${signed.toString('base64url')}`;
};
/** A document that was read by itself names itself as its root. */
export const drawnAsApproved = (statement: unknown, viewerId: string, documentId: string, rootId: string): boolean => {
	const [, hash, sent] = (typeof statement === 'string' && /^([0-9a-f]{64})\.([A-Za-z0-9_-]{43})$/.exec(statement)) || [];
	return !!hash && [rootId, documentId].some((root) => {
		const signed = signature(viewerId, documentId, hash, root);
		return !!signed && timingSafeEqual(signed, Buffer.from(sent, 'base64url'));
	});
};

/** Reads the approvals of the documents that a read is about to answer with. */
export const drawnContent = async (viewerId: string, root: string, docs: readonly ThingDoc[]): Promise<DrawnContent> => {
	const held = docs.filter((doc) => approvalKind(doc));
	const approvals = await readApprovals(await getThingsCollection(), held, viewerId);
	return { root, documents: Object.fromEntries(held.map((doc, index) => [doc.shareId, approvals[index].approved ? signDrawn(viewerId, doc.shareId, approvalHash(doc), root) : null])) };
};

/** The same for one Thing as a read or a save answers it. Nothing for an Action,
 * which is checked at its run, and for a page of somebody else. */
export const drawnThings = async (viewerId: string | undefined, answered: readonly PublicThing[]): Promise<{ drawn?: Pick<DrawnContent, 'documents'> }> => {
	const held = answered.filter((thing) => ![null, 'action'].includes(approvalKind(thing)) && (!thing.author || thing.author.id === viewerId || thing.thingtime.includes('component')));
	if (!viewerId || !held.length) return {};
	// A Thing of Thingtime is answered without its owner.
	const unnamed = held.filter((thing) => !thing.author).map((thing) => thing.id);
	const owners = new Map<string, string>();
	if (unnamed.length) for await (const row of (await getThingsCollection()).find({ shareId: { $in: unnamed } } as any, { projection: { shareId: 1, ownerId: 1 } })) owners.set(row.shareId as string, row.ownerId as string);
	const docs = held.map((thing) => ({ shareId: thing.id, ownerId: thing.author?.id ?? owners.get(thing.id) ?? '', thingtime: thing.thingtime, crystal: thing.crystal, updatedAt: thing.updatedAt }) as unknown as ThingDoc);
	const each = await Promise.all(docs.map((doc) => drawnContent(viewerId, doc.shareId, [doc])));
	return { drawn: { documents: Object.assign({}, ...each.map((drawn) => drawn.documents)) } };
};

const isId = (value: unknown): value is string => typeof value === 'string' && !!value && value.length <= 128;
export const drawnWaits = (root: string, documents: string[]): ReviewNeeded =>
	reviewNeeded(`/thing/${encodeURIComponent(root)}`, documents, 'This page or something that it draws has changes that you have not approved.');

/** From this moment a run from drawn content names its page or what was drawn, also from
 * an older client. It is at least 7 days after the web release and the Mac release that
 * send it are both out; it moves when one of them comes later than 28 December 2026. */
export const NAMED_FROM: Date | null = new Date('2027-01-05T00:00:00Z');

/** The refusal of a run that starts from drawn content, or null. */
export const renderedRunRefusal = async (viewer: NonNullable<Viewer>, body: { source?: unknown; page?: unknown; appData?: unknown; drawn?: unknown; executionVersion?: unknown }, clock = { now: Date.now(), from: NAMED_FROM }): Promise<Fail | ReviewNeeded | null> => {
	const { page, drawn } = body, rendered = body.source === 'component' || body.appData === true;
	const own = async (id: string) => (await getThingsCollection()).findOne({ shareId: id, ownerId: { $in: [viewer.id, 'system'] } } as any) as unknown as Promise<ThingDoc | null>;
	if (drawn === undefined) {
		if (!rendered) return null;
		if (typeof body.executionVersion === 'string' && capabilitySatisfies(body.executionVersion, RENDERED_RUN_VERSION)) return fail(400, 'A run from a page or a Component names what was drawn');
		// An older client sends no statements. From the day above it names its page.
		if (typeof page !== 'string') return clock.from && clock.now >= clock.from.getTime() ? fail(409, 'Reload or update Thingtime, then try again.') : null;
		const root = await own(page);
		if (!root) return drawnWaits(page, [page]);
		const docs = await documentsOf(viewer, root, own);
		if (!docs) return drawnWaits(page, [page]);
		const approvals = await readApprovals(await getThingsCollection(), docs, viewer.id), changed = docs.filter((_doc, index) => !approvals[index].settled);
		return changed.length ? drawnWaits(page, changed.map((doc) => doc.shareId)) : null;
	}
	const { root, documents } = (drawn && typeof drawn === 'object' ? drawn : {}) as { root?: unknown; documents?: unknown };
	if (!isId(root) || !documents || typeof documents !== 'object' || Array.isArray(documents)) return fail(400, 'drawn must hold a root id and its documents');
	const sent = new Map(Object.entries(documents)), changed = [...sent].filter(([id, statement]) => !drawnAsApproved(statement, viewer.id, id, root)).map(([id]) => id);
	if (changed.length) return drawnWaits(root, changed);
	if (sent.has(root)) return null;
	// Two roots hold no drawing: the Action that calls this one, and data that a schema draws.
	const holder = await (await getThingsCollection()).findOne({ shareId: root } as any) as unknown as ThingDoc | null;
	if (holder?.thingtime?.includes('action')) {
		// Only the host of a browser Action names one. An Action that this person may not read answers like one that is not there.
		if (!writtenByProgram()) return drawnWaits(root, [root]);
		if (holder.ownerId !== viewer.id) { const read = await getThing(viewer, root); return !isFail(read) && read.thing.id === root ? null : drawnWaits(root, [root]); }
		return (await readApproval(await getThingsCollection(), holder, viewer.id)).approved ? null : reviewNeeded(`/actions/${encodeURIComponent(root)}`, [root], 'This Action has changes that you have not approved.');
	}
	const schemas = holder && [viewer.id, 'system'].includes(holder.ownerId) && !approvalKind(holder) ? await documentsOf(viewer, holder, own) : null;
	return schemas?.every((doc) => sent.has(doc.shareId)) ? null : drawnWaits(root, [root]);
};

/** What the owner of an opened page has not approved: the page, or a document in it that
 * this visitor sees. It keeps a changed page from its visitors. What such a run may do is
 * decided by its grant and its scope alone, also when no page is named. */
export const pageWaits = async (visitor: NonNullable<Viewer>, page: ThingDoc): Promise<string[]> => {
	const things = await getThingsCollection();
	const docs = await documentsOf(withThingLink(visitor, page.shareId)!, page, async (id) => things.findOne({ shareId: id, ownerId: { $in: [page.ownerId, 'system'] } } as any) as unknown as Promise<ThingDoc | null>);
	const approvals = docs && await readApprovals(things, docs, page.ownerId);
	return docs ? docs.filter((_doc, index) => !approvals![index].approved).map((doc) => doc.shareId) : [page.shareId];
};

/** The documents that hold the controls of this root. Null when it has none, and
 * then nothing says that its person approved them. */
const documentsOf = async (viewer: NonNullable<Viewer>, root: ThingDoc, own: (id: string) => Promise<ThingDoc | null>): Promise<ThingDoc[] | null> => {
	if (root.thingtime?.includes('webpage')) return pageDocuments(viewer, root);
	if (approvalKind(root)) return [root];
	if (!root.thingtime?.includes('data')) return null;
	const schema = isId(root.crystal?.schemaId) ? await own(root.crystal.schemaId) : null;
	return schema?.thingtime?.includes('schema') && schema.crystal?.render ? [schema] : null;
};
