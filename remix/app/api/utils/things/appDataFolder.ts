import { createHash } from 'node:crypto';

import { ACL_OWNER } from '~/schemas/registry';
import { getThingsCollection } from '../mongodb/collections';
import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { appRootOf, type AppRoot } from './appConsent';
import { canViewInherited, createThing, isFail, type Fail, type ThingDoc, type Viewer } from './things';

// One private folder per person per app, for the data that app keeps for them.
//
// The folder is an ordinary folder in the person's own library: they can open,
// rename, move, export, share and delete it. Only its unique key ties it to the
// app, and only the server writes that key, so no page, input or copied Thing
// can name another folder. A copied app is another root and gets its own folder.

const folderKey = (viewerId: string, root: AppRoot) =>
	thingUniqueKey('viewerAppData', createHash('sha256').update(JSON.stringify([viewerId, root.id])).digest('hex'));

export const findAppDataFolder = async (things: any, viewerId: string, root: AppRoot): Promise<{ id: string } | null> => {
	const doc = await things.findOne({ uniqueKeys: folderKey(viewerId, root), ownerId: viewerId, thingtime: 'folder' }, { projection: { shareId: 1 } });
	return doc ? { id: doc.shareId } : null;
};

const isAppDataRoot = (doc: ThingDoc, viewerId: string): boolean =>
	doc.ownerId === viewerId && ((doc as { uniqueKeys?: { buffer: Uint8Array }[] }).uniqueKeys || [])
		.some((key) => Buffer.from(key.buffer).toString('utf8').startsWith('viewerAppData:'));

/** Whether this is the person's own Thing in (or is) one of their app data
 * folders, judged by the server's key and never by the editable folder label. */
export const inOwnAppDataFolder = async (doc: ThingDoc, viewer: Viewer, read: (id: string) => Promise<ThingDoc | null>): Promise<boolean> => {
	const seen = new Set<string>();
	for (let next: ThingDoc | null = doc; viewer && next && next.ownerId === viewer.id && !seen.has(next.shareId);) {
		if (isAppDataRoot(next, viewer.id)) return true;
		seen.add(next.shareId);
		next = next.folderId ? await read(next.folderId) : null;
	}
	return false;
};

const nameOf = (doc: ThingDoc | null): string => {
	const crystal = (doc?.crystal || {}) as Record<string, unknown>;
	const name = [crystal.name, crystal.title].find((value) => typeof value === 'string' && value.trim());
	return typeof name === 'string' ? name.trim() : '';
};

/** The app's name for this person. A private app folder around a shared page
 * keeps its name private; the page's own name is used instead. */
export const appNameFor = async (things: any, viewer: Viewer, page: ThingDoc, root: AppRoot): Promise<string> => {
	const folder = root.id === page.shareId ? null : await things.findOne({ shareId: root.id, ownerId: root.ownerId, thingtime: 'folder' }) as ThingDoc | null;
	return (folder && await canViewInherited(folder, viewer) && nameOf(folder)) || nameOf(page) || 'This app';
};

/** The person's folder for the app that holds this stored page, made on first use. */
export const ensureAppDataFolder = async (viewer: NonNullable<Viewer>, page: ThingDoc): Promise<Fail | { ok: true; folderId: string; created: boolean }> => {
	const things = await getThingsCollection();
	const root = await appRootOf(things, page);
	const existing = await findAppDataFolder(things, viewer.id, root);
	if (existing) return { ok: true, folderId: existing.id, created: false };
	const name = await appNameFor(things, viewer, page, root);
	const created = await createThing(viewer.id, {
		thingtime: ['folder'],
		acl: [ACL_OWNER],
		crystal: { name, description: `Your own data for “${name}”. Only you can see it unless you share it.`, metadata: { appData: true } }
	}, viewer, null, { uniqueKeys: [folderKey(viewer.id, root)] });
	if (!isFail(created)) return { ok: true, folderId: created.doc.shareId, created: true };
	// The unique index lets one of two simultaneous first runs win; the other uses its folder.
	const winner = await findAppDataFolder(things, viewer.id, root);
	return winner ? { ok: true, folderId: winner.id, created: false } : created;
};
