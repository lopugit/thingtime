import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { randomUUID } from 'node:crypto';
import { getThingsCollection } from '../mongodb/collections';
import { thingUniqueKey } from '../mongodb/uniqueKeys';

// The stored rows behind URL names. One protected `url-name` Thing per name,
// child of the Thing it opens (`targetId`, the canonical child link, so the
// existing child index lists a Thing's names and the delete cascade removes
// them). The server-owned root `uniqueKeys` keeps a name unique for its owner.
// This module holds no permission checks: `urlNames.ts` does.

export const URL_NAME_THINGTIME = 'url-name';

// The tag is the name without its owner. It finds a name of an unknown owner
// through the existing `tags` index; the kind is protected, so no other writer
// can add a row to that lookup.
export const urlNameTag = (name: string) => `url-name:${name}`;
export const urlNameKey = (ownerId: string, name: string) => thingUniqueKey('urlName', `${ownerId}:${name}`);

export type UrlNameRow = { shareId: string; ownerId: string; targetId: string; createdAt: Date; crystal: { name: string; setAt: string } };

export const urlNameDocument = (input: { ownerId: string; name: string; targetId: string; now: Date }) => ({
	shareId: randomUUID(),
	schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
	thingtime: [URL_NAME_THINGTIME],
	crystal: { name: input.name, setAt: input.now.toISOString() },
	extended: null,
	ownerId: input.ownerId,
	acl: [ACL_OWNER],
	targetId: input.targetId,
	tags: [urlNameTag(input.name)],
	uniqueKeys: [urlNameKey(input.ownerId, input.name)],
	storageClass: 'control' as const,
	createdAt: input.now,
	updatedAt: input.now
});

export const findUrlNameRow = async (ownerId: string, name: string, session?: any): Promise<UrlNameRow | null> =>
	(await (await getThingsCollection()).findOne({ uniqueKeys: urlNameKey(ownerId, name), thingtime: URL_NAME_THINGTIME, ownerId } as any, session ? { session } : {})) as unknown as UrlNameRow | null;

// `createdAt` is when the name was last set, so the child index
// (`targetId, thingtime, createdAt, shareId`) already has the primary one first.
const NEWEST_FIRST = { createdAt: -1, shareId: -1 } as const;
const PAGE = 50;

/** One page of the names of one Thing, the primary one first. */
export const listUrlNameRows = async (ownerId: string, targetId: string, cursor?: string | null): Promise<{ rows: UrlNameRow[]; nextCursor: string | null } | null> => {
	const after = cursor ? /^(\d{1,15})_([\w-]{1,64})$/.exec(cursor) : null;
	if (cursor && !after) return null;
	const createdAt = after && new Date(Number(after[1]));
	const rows = (await (await getThingsCollection()).find({
		targetId, thingtime: URL_NAME_THINGTIME, ownerId,
		...(after ? { $or: [{ createdAt: { $lt: createdAt } }, { createdAt, shareId: { $lt: after[2] } }] } : {})
	} as any).sort(NEWEST_FIRST).limit(PAGE + 1).toArray()) as unknown as UrlNameRow[];
	const last = rows.length > PAGE ? rows[PAGE - 1] : null;
	return { rows: rows.slice(0, PAGE), nextCursor: last && `${last.createdAt.getTime()}_${last.shareId}` };
};

/** Every `<username>/<name>` that opens one of these Things, for the copy of an app. */
export const urlNameReferences = async (docs: readonly { shareId: string; ownerId: string }[], usernameOf: (ownerId: string) => string | null | undefined): Promise<Map<string, string>> => {
	const owners = new Map(docs.map((doc) => [doc.shareId, doc.ownerId])), ids = [...owners.keys()], found = new Map<string, string>();
	const things = await getThingsCollection();
	for (let from = 0; from < ids.length; from += 500)
		for await (const row of things.find({ targetId: { $in: ids.slice(from, from + 500) }, thingtime: URL_NAME_THINGTIME } as any, { projection: { ownerId: 1, targetId: 1, 'crystal.name': 1 } }) as unknown as AsyncIterable<UrlNameRow>)
			if (owners.get(row.targetId) === row.ownerId && usernameOf(row.ownerId)) found.set(`${usernameOf(row.ownerId)}/${row.crystal.name}`, row.targetId);
	return found;
};

/** The primary name of each of these Things: one query, which reads one name row
 * for each Thing however many names it has. */
export const primaryUrlNames = async (things: any, ids: readonly string[]): Promise<Map<string, string>> => {
	const rows = (await things.aggregate([
		{ $match: { shareId: { $in: ids } } },
		{ $project: { _id: 0, shareId: 1, ownerId: 1 } },
		{ $lookup: {
			from: things.collectionName, localField: 'shareId', foreignField: 'targetId', let: { owner: '$ownerId' }, as: 'urlName',
			pipeline: [{ $match: { thingtime: URL_NAME_THINGTIME, $expr: { $eq: ['$ownerId', '$$owner'] } } }, { $sort: NEWEST_FIRST }, { $limit: 1 }, { $project: { _id: 0, name: '$crystal.name' } }]
		} },
		{ $match: { 'urlName.0': { $exists: true } } }
	]).toArray()) as { shareId: string; urlName: { name: string }[] }[];
	return new Map(rows.map((row) => [row.shareId, row.urlName[0].name]));
};
