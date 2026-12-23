import { folderThingMatch } from '~/schemas/folderThing';
import type { ThingDoc } from './things';

type Doc = Pick<ThingDoc, 'shareId' | 'appWritten'> & { folderId?: string | null; thingtime?: string[] };

/** The server's own key marks an app data folder, never its editable label. */
export const isAppDataRoot = (doc: unknown): boolean =>
	((doc as { uniqueKeys?: { buffer: Uint8Array }[] }).uniqueKeys || [])
		.some((key) => Buffer.from(key.buffer).toString('utf8').startsWith('viewerAppData:'));

/** Every query that treats a person's own data Thing as authority or as
 * configuration spreads this. An app that somebody else wrote may have chosen
 * the content of a marked Thing, so a marked Thing never grants, selects or
 * configures anything until its owner says that they trust it. */
export const trustedOwnData = () => ({ appWritten: { $exists: false } });
/** The same rule for a row that is already read. */
export const isAppWritten = (doc: { appWritten?: unknown }): boolean => doc.appWritten !== undefined;

/** What a read says about such a Thing: never trust it, and, for its owner only,
 * which app wrote it. Another reader would learn which apps the owner uses. */
export type AppDataMark = { appData?: true; appWritten?: { rootId: string } };
export const appDataMarks = async (things: any, docs: readonly (Doc & Pick<ThingDoc, 'ownerId'>)[], viewerId: string | null | undefined): Promise<(doc: Doc & Pick<ThingDoc, 'ownerId'>) => AppDataMark> => {
	const ids = await appDataThingIds(things, docs);
	return (doc) => ids.has(doc.shareId)
		? { appData: true, ...(viewerId && viewerId === doc.ownerId && doc.appWritten?.rootId ? { appWritten: { rootId: doc.appWritten.rootId } } : {}) }
		: {};
};

const FOLDERS_PER_READ = 500;

/** Which of these data Things an app wrote, or are anywhere inside an app data
 * folder. Another person's program may have written them, so nothing may draw
 * them with a template or load an address they contain. The walk reads each
 * folder once, a level at a time. */
export const appDataThingIds = async (things: any, docs: readonly Doc[]): Promise<Set<string>> => {
	const data = docs.filter((doc) => doc.thingtime?.includes('data'));
	const found = new Set(data.filter(isAppWritten).map((doc) => doc.shareId));
	const filed = data.filter((doc) => doc.folderId && !found.has(doc.shareId));
	const parents = new Map<string, string | null>(), inside = new Map<string, boolean>();
	for (let wanted = [...new Set(filed.map((doc) => doc.folderId!))]; wanted.length;) {
		const next = new Set<string>();
		for (const id of wanted) parents.set(id, null);
		for (let from = 0; from < wanted.length; from += FOLDERS_PER_READ) {
			const rows = await things.find({ shareId: { $in: wanted.slice(from, from + FOLDERS_PER_READ) }, ...folderThingMatch() }, { projection: { shareId: 1, folderId: 1, uniqueKeys: 1 } }).toArray();
			for (const row of rows) {
				if (isAppDataRoot(row)) inside.set(row.shareId, true);
				else if (row.folderId) {
					parents.set(row.shareId, row.folderId);
					next.add(row.folderId);
				}
			}
		}
		wanted = [...next].filter((id) => !parents.has(id));
	}
	for (const doc of filed) {
		// Folders on one path share its answer, so a long chain is walked once.
		const path: string[] = [];
		let id: string | null = doc.folderId!;
		for (; id && !inside.has(id); id = parents.get(id) ?? null) {
			inside.set(id, false);
			path.push(id);
		}
		const answer = !!id && inside.get(id)!;
		for (const step of path) inside.set(step, answer);
		if (answer) found.add(doc.shareId);
	}
	return found;
};
