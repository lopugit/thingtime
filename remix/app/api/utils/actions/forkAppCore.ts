import { BUILDER_CONTENT_KINDS } from '../../../schemas/builderThing';
import { parseWebpageActivation, type WebpageActivation } from '../../../schemas/webpageActivation';
import type { ThingDoc } from '../things/things';
import type { SharedComposition } from './sharedComposition';
import { rewriteComposition } from './forkCompositionCore';

// "Copy this app" copies definitions and leaves rows.
//
// A definition is what the app is: every page, Component, Action and schema in
// the app's folder, whether something uses it or not, and whatever those reach
// by id under the ordinary copy rules.
//
// A row is what the app keeps for somebody: a data Thing in an app data folder,
// a data Thing that an app wrote, or a data Thing whose schema belongs to the
// app. A row never comes along, even when an Action names it by id. The copier's
// own data folder is made when their copy first needs one, so a copy is empty.

const has = (doc: Pick<ThingDoc, 'thingtime'>, kind: string): boolean => !!doc.thingtime?.includes(kind);

export const isAppDefinition = (doc: Pick<ThingDoc, 'thingtime' | 'targetId'>): boolean =>
	!doc.targetId && BUILDER_CONTENT_KINDS.some((kind) => has(doc, kind));

// The keys that resolveSharedComposition writes: `<parent id>:<kind>:<reference>`.
const EDGE = /^(.+?):(component|action|data|schema):([\s\S]+)$/;
export type AppReference = { parent: string; kind: 'component' | 'action' | 'data' | 'schema'; ref: string };
const edge = (key: string): AppReference => {
	const [, parent, kind, ref] = EDGE.exec(key)!;
	return { parent, kind: kind as AppReference['kind'], ref };
};

/** What the app's own definitions reach, without its rows. `written` holds the
 * data Things that are in an app data folder or that an app wrote. */
export const selectAppProgram = (definitions: readonly ThingDoc[], composition: SharedComposition, written: ReadonlySet<string>) => {
	const children = new Map<string, ThingDoc[]>();
	for (const [key, doc] of composition.references) {
		const { parent } = edge(key);
		if (!children.has(parent)) children.set(parent, []);
		children.get(parent)!.push(doc);
	}
	const reach = (follow: (doc: ThingDoc) => boolean): Map<string, ThingDoc> => {
		const found = new Map(definitions.map((doc) => [doc.shareId, doc]));
		// A Map also visits the entries that are added while it is walked.
		for (const { shareId } of found.values()) for (const child of children.get(shareId) || [])
			if (!found.has(child.shareId) && follow(child)) found.set(child.shareId, child);
		return found;
	};
	// A schema that only a saved data Thing names is that Thing's, not the app's.
	const schemas = [...reach((doc) => !has(doc, 'data')).values()].filter((doc) => has(doc, 'schema'));
	const isRow = (doc: ThingDoc): boolean => {
		if (!has(doc, 'data')) return false;
		if (written.has(doc.shareId)) return true;
		const { schemaId, schema } = (doc.crystal || {}) as Record<string, unknown>;
		const named = typeof schemaId === 'string' && schemaId ? composition.references.get(`${doc.shareId}:schema:${schemaId}`) || null : undefined;
		// A schema this person cannot read may well be the app's, so the Thing stays.
		return named === null || schemas.some((own) => own.shareId === named?.shareId ||
			(typeof schema === 'string' && !!schema && (own.shareId === schema || own.crystal?.name === schema)));
	};
	const docs = reach((doc) => !isRow(doc));
	const rows = new Set<string>();
	for (const id of docs.keys()) for (const child of children.get(id) || []) if (!docs.has(child.shareId)) rows.add(child.shareId);
	const missing: AppReference[] = [], required = new Set<string>();
	for (const key of composition.requiredReferences) {
		const reference = edge(key);
		if (!docs.has(reference.parent)) continue;
		if (composition.references.has(key)) required.add(key);
		// A row stays behind whether or not this person could read it.
		else if (reference.kind === 'data') rows.add(reference.ref);
		else missing.push(reference);
	}
	const selected: SharedComposition = { ...composition, docs, requiredReferences: required, data: new Map([...composition.data].filter(([id]) => docs.has(id))) };
	return { composition: selected, rows, missing };
};

const NOUNS: Record<string, [string, string]> = { webpage: ['page', 'pages'], component: ['Component', 'Components'], action: ['Action', 'Actions'], schema: ['schema', 'schemas'], data: ['Thing', 'Things'] };
export const appPartOf = (doc: Pick<ThingDoc, 'thingtime'>): string => BUILDER_CONTENT_KINDS.find((kind) => has(doc, kind)) || 'data';
export const appPartName = (doc: Pick<ThingDoc, 'crystal'>): string => {
	const crystal = (doc.crystal || {}) as Record<string, unknown>;
	const name = [crystal.name, crystal.title, crystal.actionKey, crystal.componentKey, crystal.pageKey].find((value) => typeof value === 'string' && value.trim());
	return typeof name === 'string' ? name.trim() : 'Untitled';
};

/** Why this person cannot copy the app, one line for each thing to repair. A
 * Thing they cannot read is only counted, and a private app folder is not even
 * counted: its contents are not theirs to know. */
export const appRefusals = (unreadable: readonly ThingDoc[], missing: readonly AppReference[], docs: ReadonlyMap<string, ThingDoc>, folderReadable: boolean): string[] => {
	const counts = new Map<string, number>();
	for (const doc of unreadable) counts.set(appPartOf(doc), (counts.get(appPartOf(doc)) || 0) + 1);
	return [
		...(!unreadable.length ? [] : !folderReadable ? ['Some parts of this app are private.']
			: [...counts].map(([kind, count]) => `${count} ${NOUNS[kind][count === 1 ? 0 : 1]} in this app ${count === 1 ? 'is' : 'are'} not shared with you.`)),
		...missing.map(({ parent, kind, ref }) => {
			const doc = docs.get(parent)!;
			return `The ${NOUNS[appPartOf(doc)][0]} “${appPartName(doc)}” uses the ${NOUNS[kind][0]} “${ref}”, which is missing or not shared with you.`;
		})
	];
};

/** The page's saved automatic run and the copied Action it starts. */
export const appActivation = (page: ThingDoc, docs: ReadonlyMap<string, ThingDoc>): { config: WebpageActivation; action: ThingDoc } | null => {
	const config = has(page, 'webpage') ? parseWebpageActivation(page.crystal?.activationAction) : null;
	if (!config) return null;
	const action = docs.get(config.action) || [...docs.values()].find((doc) => doc.ownerId === page.ownerId && has(doc, 'action') && doc.crystal?.actionKey === config.action);
	return action && has(action, 'action') ? { config, action } : null;
};

/** The same automatic run for the copy. A start time that is read from a saved
 * settings row is left out, because that row belongs to the author. */
export const copiedActivation = (page: ThingDoc, docs: ReadonlyMap<string, ThingDoc>, ids: ReadonlyMap<string, string>): WebpageActivation | null => {
	const activation = appActivation(page, docs);
	const action = activation && ids.get(activation.action.shareId);
	if (!activation || !action) return null;
	const { cutoffTime, inputs, ...config } = activation.config;
	return { ...config, action, ...(typeof cutoffTime === 'string' ? { cutoffTime } : {}),
		...(inputs ? { inputs: Object.fromEntries(Object.entries(inputs).map(([key, value]) => [key, (typeof value === 'string' && ids.get(value)) || value])) } : {}) };
};

// A chosen id such as "home" can be an ordinary word on another site.
const GENERATED_ID = /^(?=.*\d)[\w-]{20,}$/;
const ADDRESS = /\/(?:p|t|thing|post)\/[\w-]+|\/(?:builder|things)\?[^"'\s)#]*/g;
const ADDRESS_ID = /(^\/\w+\/|[?&](?:page|thing|app|folder)=)([\w-]+)/g;

/** Page addresses in the copy open the copy, and a whole value that is the id of
 * a copied Thing (what a page hands to its Action) names the copied one.
 * `targets` holds the new id for each old id and page key. On its own or inside
 * a full address, only a generated id counts. */
export const rewriteAppLinks = <T>(value: T, targets: ReadonlyMap<string, string>): T => {
	if (typeof value === 'string') return ((GENERATED_ID.test(value) && targets.get(value)) || value).replace(ADDRESS, (address: string, at: number, text: string) => {
		const onThisSite = at === 0 || /["'(\s]/.test(text[at - 1]);
		return address.replace(ADDRESS_ID, (link, path: string, id: string) => {
			const target = onThisSite || GENERATED_ID.test(id) ? targets.get(id) : undefined;
			return target ? path + target : link;
		});
	}) as T;
	if (Array.isArray(value)) return value.map((entry) => rewriteAppLinks(entry, targets)) as T;
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rewriteAppLinks(entry, targets)])) as T;
};

// What a folder's metadata says about how this one came to be. The app installer
// finds "its" folder by them, so a copy that kept them would be updated in place
// of the installed app. The entry point is set again from the copied page.
const INSTALL_MARKERS = ['suiteKey', 'builtinRevisions', 'installByDefault', 'appData', 'entryPointThingId', 'entryPageId'];

/** The copied folder's content. An uploaded icon belongs to the original folder's
 * owner, so the copy shows the emoji instead; an icon on the web stays. */
export const copiedAppFolder = (name: string, source: Record<string, any> | null, copy: {
	docs: ReadonlyMap<string, ThingDoc>; ids: ReadonlyMap<string, string>; targets: ReadonlyMap<string, string>; entryPoint?: string;
}): Record<string, unknown> => {
	const { icon, iconUrl, description, metadata, renderComponent } = source || {};
	const own = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? Object.entries(metadata).filter(([key]) => !INSTALL_MARKERS.includes(key)) : [];
	const nextMetadata = { ...rewriteAppLinks(Object.fromEntries(own), copy.targets), ...(copy.entryPoint ? { entryPointThingId: copy.entryPoint } : {}) };
	// An app can draw itself in its folder, with an embedded Component or a saved one.
	const actionFor = (ref: string) => copy.docs.get(ref) || [...copy.docs.values()].find((doc) => has(doc, 'action') && doc.crystal?.actionKey === ref);
	const drawn = !renderComponent || typeof renderComponent !== 'object' ? undefined
		: typeof renderComponent.id === 'string' ? { id: copy.ids.get(renderComponent.id) || renderComponent.id }
		: rewriteAppLinks(rewriteComposition(['component'], renderComponent, (_kind, ref) => copy.ids.get(actionFor(ref)?.shareId || '') || ref), copy.targets);
	return {
		name,
		...(icon ? { icon } : {}),
		...(description ? { description } : {}),
		...(typeof iconUrl === 'string' && /^https:/i.test(iconUrl) ? { iconUrl } : {}),
		...(Object.keys(nextMetadata).length ? { metadata: nextMetadata } : {}),
		...(drawn ? { renderComponent: drawn } : {})
	};
};
