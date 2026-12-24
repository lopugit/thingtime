import { getThingsCollection } from '../mongodb/collections';
import type { ThingDoc } from './things';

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

let builtIn: Promise<ReadonlySet<string>> | null = null;
/** `<kind>:<name>` of every part of every built-in app, read from the apps themselves. */
export const builtInNames = (): Promise<ReadonlySet<string>> => (builtIn ??= (async () => {
	// Loaded here because both modules reach things.ts.
	const [{ ALL_SUITES }, { materializeSuite }, { SITE_GLOBAL_PAGE_KEY }] = await Promise.all([
		import('~/schemas/appSuites/index'), import('~/schemas/behaviourSuites'), import('../webpages/webpages')
	]);
	const names = new Set([`webpage:${SITE_GLOBAL_PAGE_KEY}`]);
	for (const suite of ALL_SUITES) {
		const { schemas, components, actions, pages } = materializeSuite(suite, 'own');
		names.add(`folder:${suite.key}`);
		for (const { crystal } of schemas) names.add(`schema:${crystal.name}`);
		for (const { crystal } of components) names.add(`component:${crystal.componentKey}`);
		for (const { crystal } of actions) names.add(`action:${crystal.actionKey}`);
		for (const { pageKey } of pages) names.add(`webpage:${pageKey}`);
	}
	return names;
})().catch((error) => { builtIn = null; throw error; }));

/** Whether a save adds, changes or removes a name. */
export const changesName = (kinds: readonly string[], before: NamedCrystal, after: NamedCrystal): boolean =>
	NAMES.some(({ kind, of }) => kinds.includes(kind) && (of(before || {}) || null) !== (of(after || {}) || null));

/** Whether this save would answer to a name that belongs to a Thing this credential or person may not change. */
export const takesHeldName = async (save: {
	ownerId: string;
	kinds: readonly string[];
	crystal: NamedCrystal;
	// The Thing being updated, or null for a new one.
	previous: { shareId: string; crystal: NamedCrystal } | null;
	// The id chosen for a new Thing: an id answers before a name does.
	shareId?: string | null;
	mayChange: (holder: ThingDoc) => Promise<boolean>;
}): Promise<boolean> => {
	for (const { kind, path, of } of NAMES) {
		if (!save.kinds.includes(kind)) continue;
		const name = of(save.crystal || {}), before = save.previous && of(save.previous.crystal || {});
		for (const wanted of new Set([name, save.shareId])) {
			if (typeof wanted !== 'string' || !wanted) continue;
			// A Thing that already carries a built-in name keeps it, so the owner
			// can let a token change a part of an installed app.
			const added = wanted !== before;
			if (added && ((path === 'siteRoute' && wanted === name) || (await builtInNames()).has(`${kind}:${wanted}`))) return true;
			const holders = (await getThingsCollection()).find({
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
