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

export type UrlNameRow = { shareId: string; ownerId: string; targetId: string; crystal: { name: string; setAt: string } };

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

const newestFirst = (a: UrlNameRow, b: UrlNameRow) => b.crystal.setAt.localeCompare(a.crystal.setAt) || a.crystal.name.localeCompare(b.crystal.name);

/** The names of one Thing, the primary one (most recently set) first. */
export const listUrlNameRows = async (ownerId: string, targetId: string): Promise<UrlNameRow[]> =>
	((await (await getThingsCollection()).find({ targetId, thingtime: URL_NAME_THINGTIME, ownerId } as any).toArray()) as unknown as UrlNameRow[]).sort(newestFirst);

/** The primary name of each of these Things, in one indexed read. */
export const primaryUrlNames = async (things: any, docs: readonly { shareId: string; ownerId: string }[]): Promise<Map<string, string>> => {
	const owners = new Map(docs.map((doc) => [doc.shareId, doc.ownerId]));
	const rows = (await things.find({ targetId: { $in: [...owners.keys()] }, thingtime: URL_NAME_THINGTIME }, { projection: { ownerId: 1, targetId: 1, crystal: 1 } }).toArray()) as UrlNameRow[];
	const names = new Map<string, string>();
	for (const row of rows.sort(newestFirst)) if (owners.get(row.targetId) === row.ownerId && !names.has(row.targetId)) names.set(row.targetId, row.crystal.name);
	return names;
};
