import { getThingsCollection } from '../mongodb/collections';
import { NAME_PATHS, builtInNames } from './thingNames';
import type { ThingDoc } from './things';
import { findUrlNameRow } from './urlNameRows';

// Some Things answer to a name: an Action to its key, a page to its route. The
// lookups choose by owner and by version or last update, so a token or app that
// reaches only a part of the owner's Things may only save a name that no Thing
// outside its reach already carries.
// Every save is checked, not only a change of the name, because an ordinary
// update also decides which Thing answers.

type NamedCrystal = Record<string, unknown> | null | undefined;
const NAMES: { kind: string; path: string; of: (crystal: Record<string, any>) => unknown }[] = [
	{ kind: 'action', path: 'actionKey', of: (crystal) => crystal.actionKey },
	{ kind: 'component', path: 'componentKey', of: (crystal) => crystal.componentKey },
	{ kind: 'schema', path: 'name', of: (crystal) => crystal.name },
	{ kind: 'webpage', path: 'pageKey', of: (crystal) => crystal.pageKey },
	{ kind: 'webpage', path: 'siteRoute', of: (crystal) => crystal.siteRoute },
	{ kind: 'folder', path: 'metadata.suiteKey', of: (crystal) => (crystal.builderApp === true ? crystal.metadata?.suiteKey : undefined) }
];

/** Whether a save adds, changes or removes a name. */
export const changesName = (kinds: readonly string[], before: NamedCrystal, after: NamedCrystal): boolean =>
	NAMES.some(({ kind, of }) => kinds.includes(kind) && (of(before || {}) || null) !== (of(after || {}) || null));

/** The same for the names that a reference can use in place of an id: not a route
 * or an installed app's folder. */
export const changesReferenceName = (kinds: readonly string[], before: NamedCrystal, after: NamedCrystal): boolean =>
	NAMES.some(({ kind, path, of }) => NAME_PATHS[kind] === path && kinds.includes(kind) && (of(before || {}) || null) !== (of(after || {}) || null));

/** Whether this save would answer to a name that belongs to a Thing this credential or person may not change. */
export const takesHeldName = async (save: {
	ownerId: string;
	kinds: readonly string[];
	crystal: NamedCrystal;
	// The Thing being updated, or null for a new one.
	previous: { shareId: string; crystal: NamedCrystal } | null;
	// The id chosen for a new Thing. A reference can mean it, so it counts as a
	// name. idIsHeldName refuses the names of others.
	shareId?: string | null;
	mayChange: (holder: ThingDoc) => Promise<boolean>;
}): Promise<boolean> => {
	// An id opens before a URL name, and for other people so does a page key.
	const pageKey = save.kinds.includes('webpage') && save.crystal?.pageKey !== save.previous?.crystal?.pageKey ? save.crystal?.pageKey : null;
	for (const wanted of new Set([save.shareId, pageKey])) {
		const named = typeof wanted === 'string' && wanted ? await findUrlNameRow(save.ownerId, wanted) : null;
		const holder = named && ((await (await getThingsCollection()).findOne({ shareId: named.targetId, ownerId: save.ownerId } as any)) as unknown as ThingDoc | null);
		if (holder && !(await save.mayChange(holder))) return true;
	}
	for (const { kind, path, of } of NAMES) {
		if (!save.kinds.includes(kind)) continue;
		const name = of(save.crystal || {}), before = save.previous && of(save.previous.crystal || {});
		for (const wanted of new Set([name, NAME_PATHS[kind] === path ? save.shareId : null])) {
			if (typeof wanted !== 'string' || !wanted) continue;
			// A Thing that already carries a built-in name keeps it, so the owner
			// can let a token change a part of an installed app.
			const added = wanted === name && wanted !== before;
			if (added && (path === 'siteRoute' || (await builtInNames()).has(`${kind}:${wanted}`))) return true;
			const things = await getThingsCollection();
			// The owner's name answers before somebody else's id, so a taken id is not
			// a free name.
			if (added && NAME_PATHS[kind] === path && (await things.findOne({ shareId: wanted, thingtime: kind, ownerId: { $ne: save.ownerId } } as any, { projection: { _id: 1 } }))) return true;
			const holders = things.find({
				ownerId: { $in: added ? [save.ownerId, 'system'] : [save.ownerId] },
				thingtime: kind,
				[`crystal.${path}`]: wanted,
				...(kind === 'folder' ? { 'crystal.builderApp': true } : {}),
				...(save.previous ? { shareId: { $ne: save.previous.shareId } } : {})
			} as any);
			for await (const holder of holders) if (holder.ownerId === 'system' || !(await save.mayChange(holder as unknown as ThingDoc))) return true;
		}
	}
	return false;
};
