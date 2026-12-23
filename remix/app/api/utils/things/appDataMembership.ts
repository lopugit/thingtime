import type { ThingDoc } from './things';

type Doc = Pick<ThingDoc, 'shareId'> & { folderId?: string | null; thingtime?: string[] };

/** The server's own key marks an app data folder, never its editable label. */
export const isAppDataRoot = (doc: unknown): boolean =>
	((doc as { uniqueKeys?: { buffer: Uint8Array }[] }).uniqueKeys || [])
		.some((key) => Buffer.from(key.buffer).toString('utf8').startsWith('viewerAppData:'));

/** Which of these data Things are anywhere inside an app data folder. Another
 * person's program may have written them, so nothing may draw them with a
 * template or load an address they contain. One query per folder level. */
export const appDataThingIds = async (things: any, docs: readonly Doc[]): Promise<Set<string>> => {
	const filed = docs.filter((doc) => doc.folderId && doc.thingtime?.includes('data'));
	const folders = new Map<string, { root: boolean; parent: string | null }>();
	let wanted = [...new Set(filed.map((doc) => doc.folderId!))];
	while (wanted.length) {
		for (const id of wanted) folders.set(id, { root: false, parent: null });
		const rows = await things.find({ shareId: { $in: wanted }, thingtime: 'folder' }, { projection: { shareId: 1, folderId: 1, uniqueKeys: 1 } }).toArray();
		for (const row of rows) folders.set(row.shareId, { root: isAppDataRoot(row), parent: row.folderId || null });
		wanted = [...new Set(rows.flatMap((row: any) => (row.folderId && !folders.has(row.folderId) ? [row.folderId] : [])))] as string[];
	}
	return new Set(filed.filter((doc) => {
		const seen = new Set<string>();
		for (let id: string | null = doc.folderId!; id && !seen.has(id); id = folders.get(id)?.parent ?? null) {
			if (folders.get(id)?.root) return true;
			seen.add(id);
		}
		return false;
	}).map((doc) => doc.shareId));
};
