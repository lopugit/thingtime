import { getThingsCollection, withMongoTransaction } from '../mongodb/collections';
import { findUserByUsername } from '../auth/users';
import { aclMarkerClause, relationalAclCandidateStages } from './relationalAcl';
import { canViewInherited, fail, findNameableThing, findViewableThing, isFail, sanitizeShareId, urlNameWriteFail, visibilityQueryFor, withFriendIds, type Fail, type ThingDoc, type Viewer } from './things';
import { findUrlNameRow, listUrlNameRows, URL_NAME_THINGTIME, urlNameDocument, urlNameTag, type UrlNameRow } from './urlNameRows';
import { normalizeUrlName, urlNameProblem, type PublicUrlName, type UrlNameHolder } from './urlNameRules';

// URL names: a chosen, constant address for a Thing (`/p/route-planner`). A name
// belongs to its owner and can be moved to another of their Things, so a page
// that is rebuilt as a new Thing keeps its address. A name never grants access:
// it becomes an id only for a viewer who can already open that Thing, and it
// carries no link grant, so a Thing shared by its exact link stays closed.

const NOT_FOUND = 'Thing not found';

export type UrlNamesResult = { ok: true; id: string; names: PublicUrlName[]; nextCursor: string | null };
export type UrlNameHeld = Fail & { heldBy?: UrlNameHolder };

const namesOf = async (ownerId: string, id: string, cursor?: string | null): Promise<Fail | UrlNamesResult> => {
	const page = await listUrlNameRows(ownerId, id, cursor);
	if (!page) return fail(400, 'Invalid cursor');
	return { ok: true, id, names: page.rows.map((row, index) => ({ name: row.crystal.name, primary: !cursor && index === 0, setAt: row.crystal.setAt })), nextCursor: page.nextCursor };
};

export const listUrlNames = async (viewer: Viewer, id: string, cursor?: string | null): Promise<Fail | UrlNamesResult> => {
	if (!viewer?.id) return fail(401, 'Unauthorized');
	const thing = await findNameableThing(viewer, id);
	return thing ? namesOf(viewer.id, thing.shareId, cursor) : fail(404, NOT_FOUND);
};

/** Gives a Thing this name and makes it the primary one. A name that already
 * opens another Thing of the owner moves only when `from` names that Thing. */
export const setUrlName = async (viewer: Viewer, input: { id: string; name: unknown; from?: string }): Promise<UrlNameHeld | UrlNamesResult> => {
	if (!viewer?.id) return fail(401, 'Unauthorized');
	const ownerId = viewer.id;
	const name = normalizeUrlName(input.name);
	const problem = urlNameProblem(name);
	if (problem) return fail(400, problem);
	// Reserved id prefixes are short; the rest of a long name cannot matter.
	if (isFail(sanitizeShareId(name.slice(0, 64)))) return fail(400, 'This name starts like an id that Thingtime uses. Choose another one');
	const things = await getThingsCollection();
	try {
		const result = await withMongoTransaction(async (session): Promise<UrlNameHeld | { ok: true; id: string }> => {
			const target = await findNameableThing(viewer, input.id, session);
			if (!target) return fail(404, NOT_FOUND);
			const row = await findUrlNameRow(ownerId, name, session);
			// A deletion at the same moment can leave the name of a Thing that is gone. Such a name is free.
			const holder = row && ((await things.findOne({ shareId: row.targetId, ownerId } as any, { session })) as unknown as ThingDoc | null);
			const refused = await urlNameWriteFail(viewer, holder?.shareId ?? null, name, session);
			if (refused) return refused;
			if (row && holder && row.targetId !== target.shareId && row.targetId !== input.from) {
				const title = holder.crystal?.title || holder.crystal?.name;
				return { ...fail(409, 'This name already opens another of your Things'), heldBy: { id: row.targetId, title: typeof title === 'string' ? title : null } };
			}
			// An id opens before a name, so this name would never open the target.
			if (await things.findOne({ shareId: name, ownerId } as any, { session, projection: { _id: 1 } })) return fail(409, 'This is already the id of one of your Things');
			const now = new Date();
			if (row) await things.updateOne({ shareId: row.shareId, ownerId, thingtime: URL_NAME_THINGTIME } as any,
				{ $set: { targetId: target.shareId, 'crystal.setAt': now.toISOString(), createdAt: now, updatedAt: now } } as any, { session });
			else await things.insertOne(urlNameDocument({ ownerId, name, targetId: target.shareId, now }) as any, { session });
			return { ok: true, id: target.shareId };
		});
		return result.ok === false ? result : namesOf(ownerId, result.id);
	} catch (error: any) {
		if (error?.code === 11000) return fail(409, 'This name was just taken by another of your Things. Reload and try again');
		throw error;
	}
};

/** Frees a name. The Thing it opened stays as it is. */
export const releaseUrlName = async (viewer: Viewer, input: { name: unknown }): Promise<Fail | UrlNamesResult> => {
	if (!viewer?.id) return fail(401, 'Unauthorized');
	const ownerId = viewer.id;
	const name = normalizeUrlName(input.name);
	const things = await getThingsCollection();
	const result = await withMongoTransaction(async (session): Promise<Fail | { ok: true; id: string }> => {
		const row = await findUrlNameRow(ownerId, name, session);
		if (!row) return fail(404, 'Name not found');
		const holder = await things.findOne({ shareId: row.targetId, ownerId } as any, { session, projection: { _id: 1 } });
		const refused = await urlNameWriteFail(viewer, holder && row.targetId, null, session);
		if (refused) return refused;
		await things.deleteOne({ shareId: row.shareId, ownerId, thingtime: URL_NAME_THINGTIME } as any, { session });
		return { ok: true, id: row.targetId };
	});
	return result.ok === false ? result : namesOf(ownerId, result.id);
};

// The normal audience check on the real Thing, without a link grant.
const openedBy = async (viewer: Viewer, row: UrlNameRow | null): Promise<ThingDoc | null> => {
	if (!row) return null;
	const doc = (await (await getThingsCollection()).findOne({ shareId: row.targetId, ownerId: row.ownerId } as any)) as unknown as ThingDoc | null;
	return doc && (await canViewInherited(doc, await withFriendIds(viewer))) ? doc : null;
};

/** What `<username>/…` opens when somebody has that username: that account's Thing
 * with the name, then its Thing whose own id is this text, then the viewer's own
 * Thing with that id, which can be older than the username. Never anybody else's.
 * Null when it opens nothing for this viewer; undefined when the reference is not
 * such an address, and so an ordinary id. */
export const thingAtAccountAddress = async (viewer: Viewer, reference: string): Promise<ThingDoc | null | undefined> => {
	const slash = reference.indexOf('/'), name = reference.slice(slash + 1);
	const owner = slash > 0 ? await findUserByUsername(reference.slice(0, slash)) : null;
	if (!owner) return undefined;
	const ownerId = String(owner._id);
	const row = urlNameProblem(name) ? null : await findUrlNameRow(ownerId, name);
	const named = await openedBy(viewer, row);
	if (named) return named;
	const exact = await (await getThingsCollection()).findOne({ shareId: reference, ownerId: { $in: [ownerId, ...(viewer?.id ? [viewer.id] : [])] } } as any, { projection: { _id: 1 } });
	return exact ? findViewableThing(reference, viewer) : null;
};

/** The Thing that one of the viewer's own names opens. */
export const thingByOwnUrlName = async (viewer: Viewer, name: string): Promise<ThingDoc | null> =>
	viewer?.id && !urlNameProblem(name) ? openedBy(viewer, await findUrlNameRow(viewer.id, name)) : null;

/** The one Thing with this name among all the Things the viewer can already see.
 * Two of them open neither. A bare name is a convenience and depends on who
 * reads it, so links that people share carry the username. */
export const thingBySharedUrlName = async (viewerInput: Viewer, name: string): Promise<ThingDoc | null> => {
	if (urlNameProblem(name)) return null;
	const viewer = await withFriendIds(viewerInput);
	const things = await getThingsCollection();
	const candidates = things.aggregate([
		{ $match: { tags: urlNameTag(name), thingtime: URL_NAME_THINGTIME } },
		{ $lookup: { from: things.collectionName, localField: 'targetId', foreignField: 'shareId', as: 'target' } },
		{ $unwind: '$target' },
		{ $match: { $expr: { $eq: ['$ownerId', '$target.ownerId'] } } },
		{ $replaceRoot: { newRoot: '$target' } },
		...relationalAclCandidateStages(things.collectionName, viewer),
		{ $match: visibilityQueryFor(viewer, []) || aclMarkerClause('tt:all') },
		{ $unset: '_aclCandidate' }
	]) as unknown as AsyncIterable<ThingDoc>;
	let found: ThingDoc | null = null;
	for await (const doc of candidates) {
		if (!(await canViewInherited(doc, viewer))) continue;
		if (found) return null;
		found = doc;
	}
	return found;
};

/** The id to read for a reference that a Thing route or API received. A name
 * becomes the id of the Thing it opens. An id, and a bare name that opens nothing,
 * stay as they are and get the ordinary answer of that read. Null when the
 * reference is an account's address that opens nothing: never read it as an id. */
export const thingIdForReference = async (viewer: Viewer, reference: string): Promise<string | null> => {
	const addressed = await thingAtAccountAddress(viewer, reference);
	if (addressed !== undefined) return addressed?.shareId ?? null;
	if (urlNameProblem(reference)) return reference;
	const exact = (await (await getThingsCollection()).findOne({ shareId: reference } as any)) as unknown as ThingDoc | null;
	if (exact && (exact.ownerId === 'system' || (viewer?.id && exact.ownerId === viewer.id))) return reference;
	const named = await thingByOwnUrlName(viewer, reference);
	if (named) return named.shareId;
	// Another person's link by id keeps its meaning, also when it is an exact link only.
	if (exact && (await findViewableThing(reference, viewer))) return reference;
	return (await thingBySharedUrlName(viewer, reference))?.shareId ?? reference;
};
