import { getThingsCollection } from '../mongodb/collections';
import { rootAcl } from './relationalAcl';
import type { ThingDoc } from './things';

/** Where each kind of Thing keeps the name that references use. */
export const NAME_PATHS: Record<string, string> = { action: 'actionKey', component: 'componentKey', schema: 'name', webpage: 'pageKey' };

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

/** Whether an id chosen for a new Thing is already a name of its kind: of a
 * built-in part, of a Thing of Thingtime, or of a public Thing of somebody else.
 * A name of a Thing that is not public is not reported. */
export const idIsHeldName = async (ownerId: string, kinds: readonly string[], shareId: string): Promise<boolean> => {
	for (const kind of kinds) {
		const path = NAME_PATHS[kind];
		if (!path) continue;
		if ((await builtInNames()).has(`${kind}:${shareId}`)) return true;
		const holders = (await getThingsCollection()).find({ thingtime: kind, [`crystal.${path}`]: shareId } as any, {
			projection: { ownerId: 1, acl: 1, visibility: 1, aclGeneration: 1, aclBaseline: 1, aclBaselineVersion: 1 }
		});
		for await (const holder of holders as unknown as AsyncIterable<ThingDoc>)
			if (holder.ownerId === 'system' || (holder.ownerId !== ownerId && rootAcl(holder).includes('tt:all'))) return true;
	}
	return false;
};
