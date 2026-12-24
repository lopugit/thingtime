import { BUILDER_CONTENT_KINDS } from '../../../schemas/builderThing';
import { idComesFirst } from '../webpages/componentResolutionCore';
import { parseWebpageActivation, type WebpageActivation } from '../../../schemas/webpageActivation';
import { answersFirst } from '../things/nameOrder';
import type { ThingDoc } from '../things/things';
import type { SharedComposition } from './sharedComposition';
import { rewriteComposition } from './forkCompositionCore';

// "Copy this app" copies definitions and leaves saved data.
//
// A definition is what the app is: every page, Component, Action and schema in
// the app's folder, whether something uses it or not, and whatever those reach
// by id under the ordinary copy rules.
//
// Every data Thing is saved data and never comes along, even when an Action
// names it by id. Its schema, its folder and who wrote it do not matter: the
// copier would keep the content after the author stops sharing. The copier's own
// data folder is made when their copy first needs one, so a copy starts empty.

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

/** What the app's own definitions reach, without its rows. */
export const selectAppProgram = (definitions: readonly ThingDoc[], composition: SharedComposition) => {
	const children = new Map<string, ThingDoc[]>();
	for (const [key, doc] of composition.references) {
		const { parent } = edge(key);
		if (!children.has(parent)) children.set(parent, []);
		children.get(parent)!.push(doc);
	}
	const docs = new Map(definitions.map((doc) => [doc.shareId, doc])), rows = new Set<string>();
	// A Map also visits the entries that are added while it is walked.
	for (const { shareId } of docs.values()) for (const child of children.get(shareId) || []) {
		if (!isAppDefinition(child)) rows.add(child.shareId);
		else if (!docs.has(child.shareId)) docs.set(child.shareId, child);
	}
	const missing: AppReference[] = [], required = new Set<string>();
	for (const key of composition.requiredReferences) {
		const reference = edge(key);
		if (!docs.has(reference.parent)) continue;
		if (composition.references.has(key)) required.add(key);
		// A row stays behind whether or not this person could read it.
		else if (reference.kind === 'data') rows.add(reference.ref);
		else missing.push(reference);
	}
	const selected: SharedComposition = { ...composition, docs, requiredReferences: required, data: new Map() };
	return { composition: selected, rows, missing };
};

const NOUNS: Record<string, [string, string]> = { webpage: ['page', 'pages'], component: ['Component', 'Components'], action: ['Action', 'Actions'], schema: ['schema', 'schemas'] };
export const appPartOf = (doc: Pick<ThingDoc, 'thingtime'>): string => BUILDER_CONTENT_KINDS.find((kind) => has(doc, kind))!;
export const appPartName = (doc: Pick<ThingDoc, 'crystal'>): string => {
	const crystal = (doc.crystal || {}) as Record<string, unknown>;
	const name = [crystal.name, crystal.title, crystal.actionKey, crystal.componentKey, crystal.pageKey].find((value) => typeof value === 'string' && value.trim());
	return typeof name === 'string' ? name.trim() : 'Untitled';
};

export const SHARED_BY_LINK = 'Some parts of this app are shared only by link. Open the link to the app’s folder, or ask its owner to share the parts with you.';
export const NO_START_PAGE = 'Some parts of this app are shared only by link, and the app has no start page that leads to them. Ask its owner to choose a start page, or to share the parts with you.';

/** Why this person cannot copy the app, one line for each thing to repair. A
 * Thing they cannot read is only counted, and a private app folder is not even
 * counted: its contents are not theirs to know. `byLink` is the line for parts that
 * are shared by link and that this person has no link to. */
export const appRefusals = (unreadable: readonly ThingDoc[], byLink: string | null, missing: readonly AppReference[], docs: ReadonlyMap<string, ThingDoc>, folderReadable: boolean): string[] => {
	const counts = new Map<string, number>();
	for (const doc of unreadable) counts.set(appPartOf(doc), (counts.get(appPartOf(doc)) || 0) + 1);
	return [
		...(!unreadable.length ? [] : !folderReadable ? ['Some parts of this app are private.']
			: [...counts].map(([kind, count]) => `${count} ${NOUNS[kind][count === 1 ? 0 : 1]} in this app ${count === 1 ? 'is' : 'are'} not shared with you.`)),
		...(byLink ? [byLink] : []),
		...missing.map(({ parent, kind, ref }) => {
			const doc = docs.get(parent)!;
			return `The ${NOUNS[appPartOf(doc)][0]} “${appPartName(doc)}” uses the ${NOUNS[kind][0]} “${ref}”, which is missing or not shared with you.`;
		})
	];
};

/** The app's Action that this owner's page or folder names: the owner's (or
 * Thingtime's) by id, or the owner's by key. One that gives way answers by its id
 * after the key, and not at all when the key is `held` by one that is not here. */
const appAction = (ownerId: string | undefined, docs: ReadonlyMap<string, ThingDoc>, ref: string, held?: ReadonlySet<string>): ThingDoc | undefined => {
	const byId = docs.get(ref);
	const mine = byId && has(byId, 'action') && (byId.ownerId === ownerId || byId.ownerId === 'system') ? byId : undefined;
	if (mine && idComesFirst(mine, ownerId)) return mine;
	return [...docs.values()].filter((doc) => doc.ownerId === ownerId && has(doc, 'action') && doc.crystal?.actionKey === ref).sort(answersFirst('action'))[0] ?? (held?.has(ref) ? undefined : mine);
};

/** The page's saved automatic run and the copied Action it starts. It starts
 * only an Action of the page's owner. */
export const appActivation = (page: ThingDoc, docs: ReadonlyMap<string, ThingDoc>): { config: WebpageActivation; action: ThingDoc } | null => {
	const config = has(page, 'webpage') ? parseWebpageActivation(page.crystal?.activationAction) : null;
	if (!config) return null;
	const action = appAction(page.ownerId, docs, config.action);
	return action && action.ownerId === page.ownerId ? { config, action } : null;
};

/** The same automatic run for the copy. A start time that is read from a saved
 * settings row is left out, because that row belongs to the author. */
export const copiedActivation = (page: ThingDoc, docs: ReadonlyMap<string, ThingDoc>, ids: ReadonlyMap<string, string>): WebpageActivation | null => {
	const activation = appActivation(page, docs);
	const action = activation && ids.get(activation.action.shareId);
	if (!activation || !action) return null;
	const { cutoffTime, inputs, readAfter, ...config } = activation.config;
	// The copied sources name the copied Actions, so the list must name them too.
	return { ...config, action, ...(typeof cutoffTime === 'string' ? { cutoffTime } : {}),
		...(readAfter ? { readAfter: readAfter.map((ref) => ids.get(appAction(page.ownerId, docs, ref)?.shareId ?? '') ?? ref) } : {}),
		...(inputs ? { inputs: Object.fromEntries(Object.entries(inputs).map(([key, value]) => [key, (typeof value === 'string' && ids.get(value)) || value])) } : {}) };
};

// A chosen id such as "home" can be an ordinary word on another site.
const GENERATED_ID = /^(?=.*\d)[\w-]{20,}$/;
// A username can hold dots; an id, a page key and a URL name cannot.
const ADDRESS = /\/(?:p|t|thing|post)\/(?:[\w.-]+\/)?[\w-]+|\/(?:builder|things)\?[^"'\s)#]*/g;
const ADDRESS_ID = /(^\/\w+\/|[?&](?:page|thing|app|folder)=)((?:[\w.-]+\/)?[\w-]+)/g;

/** The new id for each copied part and folder, and for each copied page's key and
 * each part's primary `<username>/<name>`. */
type Lookup = Pick<ReadonlyMap<string, string>, 'get'>;
export type AppLinks = { ids: Lookup; pages: Lookup };

/** Text and object keys in the copy name the copy. A generated id counts wherever
 * it stands with no id character on either side, as in a copied Action. A chosen
 * id or a page key counts only in an address on this site, where it cannot be an
 * ordinary word, and a long page key also when it is the whole value. */
export const rewriteAppLinks = <T>(value: T, links: AppLinks): T => {
	const text = (found: string): string => ((GENERATED_ID.test(found) && links.pages.get(found)) || found)
		// A percent escape is matched first, so its hex digits never join an id.
		.replace(/%[0-9a-f]{2}|[\w-]+/gi, (token) => (GENERATED_ID.test(token) && links.ids.get(token)) || token)
		.replace(ADDRESS, (address: string, at: number, all: string) => {
			const onThisSite = at === 0 || /["'(\s]/.test(all[at - 1]);
			return address.replace(ADDRESS_ID, (link, path: string, id: string) => {
				const target = onThisSite || GENERATED_ID.test(id) ? links.ids.get(id) ?? links.pages.get(id) : undefined;
				return target ? path + target : link;
			});
		});
	const walk = (entry: any): any => {
		if (typeof entry === 'string') return text(entry);
		if (Array.isArray(entry)) return entry.map(walk);
		if (!entry || typeof entry !== 'object') return entry;
		return Object.fromEntries(Object.entries(entry).map(([key, inner]) => [text(key), walk(inner)]));
	};
	return walk(value);
};

/** The same for one copied part. rewriteCopiedActionIds has already changed the
 * ids in an Action, so only page keys are left there. A schema's fields name
 * saved values, and nothing in them is an id. `forkOf` names the original. */
export const rewriteAppPart = (doc: Pick<ThingDoc, 'thingtime'>, crystal: Record<string, any>, links: AppLinks): Record<string, any> => {
	if (has(doc, 'schema')) return crystal.render ? { ...crystal, render: rewriteAppLinks(crystal.render, links) } : crystal;
	return { ...rewriteAppLinks(crystal, has(doc, 'action') ? { ...links, ids: new Map() } : links), ...(crystal.forkOf ? { forkOf: crystal.forkOf } : {}) };
};

/** The parts that this one names in its text, by the rule that points the same
 * text at the copy. `forkOf` says where it came from, which is not a link. */
export const appPartsNamedBy = (doc: Pick<ThingDoc, 'thingtime' | 'crystal'>, links: AppLinks): Set<string> => {
	const named = new Set<string>();
	const noted = (known: Lookup): Lookup => ({ get: (key) => {
		const id = known.get(key);
		if (id) named.add(id);
		return id;
	} });
	const { forkOf: _origin, ...crystal } = (doc.crystal || {}) as Record<string, any>;
	rewriteAppLinks(has(doc, 'schema') ? crystal.render : crystal, { ids: noted(links.ids), pages: noted(links.pages) });
	return named;
};

// What a folder's metadata says about how this one came to be. The app installer
// finds "its" folder by them, so a copy that kept them would be updated in place
// of the installed app. The entry point is set again from the copied page.
const INSTALL_MARKERS = ['suiteKey', 'builtinRevisions', 'installByDefault', 'appData', 'entryPointThingId', 'entryPageId'];

/** The Actions that a folder's own drawing names. */
export const drawnActions = (source: Record<string, any> | null | undefined): string[] => {
	const drawing = source?.renderComponent, refs = new Set<string>();
	if (drawing && typeof drawing === 'object' && typeof drawing.id !== 'string') rewriteComposition(['component'], drawing, (_kind, ref) => { refs.add(ref); return ref; });
	return [...refs];
};

/** The copied folder's content. An uploaded icon belongs to the original folder's
 * owner, so the copy shows the emoji instead; an icon on the web stays. `held` are
 * the names of the owner's Actions: one that is not in the copy is missing in it. */
export const copiedAppFolder = (name: string, source: Record<string, any> | null, copy: {
	ownerId: string; docs: ReadonlyMap<string, ThingDoc>; ids: ReadonlyMap<string, string>; links: AppLinks; held: ReadonlySet<string>; entryPoint?: string;
}): Record<string, unknown> => {
	const { icon, iconUrl, description, metadata, renderComponent } = source || {};
	const own = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? Object.entries(metadata).filter(([key]) => !INSTALL_MARKERS.includes(key)) : [];
	const nextMetadata = { ...rewriteAppLinks(Object.fromEntries(own), copy.links), ...(copy.entryPoint ? { entryPointThingId: copy.entryPoint } : {}) };
	// An app can draw itself in its folder, with an embedded Component or a saved one.
	const drawn = !renderComponent || typeof renderComponent !== 'object' ? undefined
		: typeof renderComponent.id === 'string' ? { id: copy.ids.get(renderComponent.id) || renderComponent.id }
		: rewriteAppLinks(rewriteComposition(['component'], renderComponent, (_kind, ref) => {
			const action = appAction(copy.ownerId, copy.docs, ref, copy.held);
			return !action && copy.held.has(ref) ? '' : copy.ids.get(action?.shareId ?? ref) || ref;
		}), copy.links);
	return {
		name,
		...(icon ? { icon } : {}),
		...(description ? { description } : {}),
		...(typeof iconUrl === 'string' && /^https:/i.test(iconUrl) ? { iconUrl } : {}),
		...(Object.keys(nextMetadata).length ? { metadata: nextMetadata } : {}),
		...(drawn ? { renderComponent: drawn } : {})
	};
};
