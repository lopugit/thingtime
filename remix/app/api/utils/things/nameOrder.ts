// Several Things of one owner can hold the same key, name or route. This is the
// one order that says which of them answers:
//   1. a Thing that a limited credential made gives way to any other holder;
//   2. the highest version, for a kind whose versions are revisions of one key;
//   3. the newest one, but the first folder of an installed app;
//   4. the smallest id.
// Nothing here changes when other people react or comment, so `updatedAt` has no
// part in it. No server imports: the browser uses the same order.

export type NamedKind = 'action' | 'component' | 'schema' | 'webpage' | 'folder' | 'data';
// The Builder raises a page's version at every save, so it does not tell which page is newer.
const orderOf = (kind: NamedKind) => ({ version: kind !== 'webpage' && kind !== 'folder', created: kind === 'folder' ? 1 : -1 });

/** A stored Thing (`limitedCreator`, `appId`), or its public form (`givesWay`). */
export type NameHolder = {
	shareId?: string;
	id?: string;
	createdAt?: Date | string | null;
	crystal?: Record<string, any> | null;
	limitedCreator?: string | null;
	appId?: string | null;
	givesWay?: boolean;
};
export const givesWay = (holder: NameHolder): boolean => !!(holder.givesWay || holder.limitedCreator || holder.appId);

/** Sorts the holders of one name. The first one answers. */
export const answersFirst = (kind: NamedKind) => (a: NameHolder, b: NameHolder): number => {
	const { version, created } = orderOf(kind);
	const versionOf = (holder: NameHolder) => (version && Number(holder.crystal?.version)) || 0;
	const madeAt = (holder: NameHolder) => +new Date(holder.createdAt || 0) || 0;
	const idOf = (holder: NameHolder) => holder.shareId ?? holder.id ?? '';
	return Number(givesWay(a)) - Number(givesWay(b)) || versionOf(b) - versionOf(a) || created * (madeAt(a) - madeAt(b)) || (idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0);
};

/** The same order for an aggregation over stored Things. */
export const nameOrderStages = (kind: NamedKind): Record<string, any>[] => {
	const { version, created } = orderOf(kind);
	return [
		{ $set: { _givesWay: { $or: ['$limitedCreator', '$appId'] } } },
		{ $sort: { _givesWay: 1, ...(version ? { 'crystal.version': -1 } : {}), createdAt: created, shareId: 1 } },
		{ $unset: '_givesWay' }
	];
};
