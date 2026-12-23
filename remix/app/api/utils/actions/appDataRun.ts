import { createHash } from 'node:crypto';

import { isFolderThing } from '~/schemas/folderThing';
import { ACL_OWNER, isProtectedThingtime } from '~/schemas/registry';
import { getThingsCollection } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { appRootOf, hasAppConsent, type AppRoot } from '../things/appConsent';
import { findUserById } from '../auth/users';
import { appNameFor, ensureAppDataFolder, findAppDataFolder } from '../things/appDataFolder';
import { contentExecutionHeld } from '../things/contentExecutionGate';
import { hasRelationalAclEntries, rootAcl } from '../things/relationalAcl';
import { claimReceipt, finishReceipt, pruneReceipts, readReceipt, receiptBody } from '../things/requestReceipt';
import { canViewInherited, fail, isFail, withThingLink, type AppWritten, type Fail, type ThingDoc, type Viewer } from '../things/things';
import { ORDINARY, actionProgramHash } from './runScope';
import { newActionRunId, runAction, writeRunRecord, type ActionOperationPolicy, type AppRunContext } from './execute';
import { resolveSharedComposition, type SharedComposition } from './sharedComposition';

// Runs that keep their data in the runner's own private folder for one app.
//
// Data steps use the RUNNER's authority, never the app author's, and an Action
// with `appData` reaches nothing outside that one folder. When the app belongs
// to somebody else, its page must not learn what happened: the program could
// report private rows through its result, its error or whether it worked. So
// the answer is the same every time, and only Thingtime's own toast, which
// reads the run from the runner's own history, says how it ended.

type Account = NonNullable<Viewer>;
const OUTSIDE = 'That Thing is not in your data folder for this app';

const SHARED = 'Your data for this app is shared with somebody, so this Action cannot write there';
const TEMPLATE = 'An Action with appData cannot save a Thing with its own template or a schema that has one';

const FOLDER = 'An Action with appData saves plain Things only, not a folder';

/** Nobody but the owner can read it, by its own audience or an inherited one. */
const ownerOnly = (doc: ThingDoc): boolean => {
	const acl = rootAcl(doc);
	return acl.length === 1 && acl[0] === ACL_OWNER && !hasRelationalAclEntries(doc);
};

/** A template can put the values beside it into an address that a browser loads. */
const hasTemplate = (values: unknown): boolean => {
	const left = [values];
	while (left.length) {
		const value = left.pop();
		if (!value || typeof value !== 'object') continue;
		if ('renderComponent' in value || typeof (value as { render?: unknown }).render === 'object') return true;
		for (const inner of Object.values(value)) left.push(inner);
	}
	return false;
};

export type AppDataReads = {
	/** One of the runner's own ordinary data Things. */
	thing: (id: string) => Promise<ThingDoc | null>;
	folder: () => Promise<ThingDoc | null>;
	/** A schema that somebody wrote a template for. */
	templated: (schemaId: string) => Promise<boolean>;
};

/** Only the runner's own data Things that are directly in this folder now. */
export const appDataPolicy = (folderId: string, reads: AppDataReads, appWritten: AppWritten = {}): ActionOperationPolicy => {
	const refuse = (message: string): never => { throw new Error(message); };
	const writable = async (values: Record<string, unknown>, schemaId: unknown): Promise<void> => {
		if (isFolderThing({ thingtime: ['data'], crystal: values })) refuse(FOLDER);
		const folder = await reads.folder();
		if (!folder || !ownerOnly(folder)) refuse(SHARED);
		if (hasTemplate(values) || (typeof schemaId === 'string' && await reads.templated(schemaId))) refuse(TEMPLATE);
	};
	const inside = async (id: string): Promise<ThingDoc> => {
		const doc = await reads.thing(id);
		// Missing, another person's and outside the folder all answer the same.
		return doc && doc.folderId === folderId && doc.thingtime?.length === 1 ? doc : refuse(OUTSIDE);
	};
	return {
		step: async () => {},
		access: async (id, operation) => {
			if (operation === 'delete') refuse('This Action cannot delete Things');
			await inside(id);
		},
		create: async (schemaId, values) => {
			await writable(values, schemaId);
			return { acl: [ACL_OWNER], folderId, appWritten };
		},
		update: async (id, values, current) => {
			const doc = await inside(id);
			// Sharing it now changes its revision, so the write below fails.
			if (!ownerOnly(doc)) refuse(SHARED);
			await writable({ ...doc.crystal, ...values }, doc.crystal?.schemaId);
			const updatedAt = new Date(doc.updatedAt).toISOString();
			if (!current.updatedAt || new Date(current.updatedAt).toISOString() !== updatedAt) refuse('That Thing changed while this Action was running. Try again.');
			return { expectedUpdatedAt: updatedAt, appWritten };
		},
		search: async () => [ORDINARY, { folderId }],
		// A Thing moved out since the check is out of reach.
		project: (thing) => (thing.folderId === folderId ? (thing.crystal || {}) as Record<string, unknown> : refuse(OUTSIDE))
	};
};

const confineTo = (runnerId: string, app: () => AppRoot) => (folderId: string): ActionOperationPolicy => {
	const one = async (query: Record<string, unknown>) => (await getThingsCollection()).findOne(query as any) as unknown as Promise<ThingDoc | null>;
	return appDataPolicy(folderId, {
		thing: async (id) => {
			const doc = await one({ ...ORDINARY, shareId: id, thingtime: 'data', ownerId: runnerId });
			return doc && !isProtectedThingtime(doc.thingtime || []) ? doc : null;
		},
		folder: () => one({ shareId: folderId, thingtime: 'folder', ownerId: runnerId }),
		// The runner's own schemas count too, so an author sees the refusal that others will get.
		templated: async (schemaId) => !!await one({ shareId: schemaId, thingtime: 'schema', ownerId: { $ne: 'system' }, 'crystal.render': { $type: 'object' } })
	}, { rootId: app().id, rootOwnerId: app().ownerId });
};

/** The app around one of the runner's own pages. Nothing is read until an
 * Action needs the folder, so other runs from the page do no extra work. */
export const ownAppContext = (viewer: Account, pageId: string): AppRunContext => {
	let app: AppRoot = { id: pageId, ownerId: viewer.id };
	return {
		folder: async () => {
			const page = await (await getThingsCollection()).findOne({ shareId: pageId, ownerId: viewer.id, thingtime: 'webpage' } as any) as unknown as ThingDoc | null;
			if (!page) return fail(404, 'Open this Action from one of your own pages');
			const made = await ensureAppDataFolder(viewer, page);
			if (made.ok) app = made.root;
			return made;
		},
		confine: confineTo(viewer.id, () => app)
	};
};

/** The page author's own Actions on this page that ask for the folder. */
const appDataActions = ({ root, actions }: SharedComposition): Map<ThingDoc, string[]> => {
	const found = new Map<string, { action: ThingDoc; refs: string[] }>();
	for (const [ref, action] of actions) {
		if (action.ownerId !== root.ownerId || action.crystal?.appData !== true) continue;
		const entry = found.get(action.shareId) ?? { action, refs: [] };
		entry.refs.push(ref);
		found.set(action.shareId, entry);
	}
	return new Map([...found.values()].map(({ action, refs }) => [action, refs]));
};

const NOT_AVAILABLE = 'This Action is not available on this page';
const AGREE_FIRST = 'Agree to a private data folder for this app first';

/** The one answer to a run of somebody else's app. It says that the run was
 * taken, never whether it worked. */
export type AppDataAccepted = { ok: true; mode: 'app-data'; status: 'accepted'; runId: string };

export const runAppDataAction = async (
	viewer: Account,
	request: { page: string; action: string; inputs?: unknown; requestId?: string }
): Promise<(Fail & { reason?: 'agree-first' }) | AppDataAccepted> => {
	if (isCustomMongoEndpointActive()) return fail(404, NOT_AVAILABLE);
	const composition = await resolveSharedComposition(viewer, request.page, { contentRoot: true });
	if (isFail(composition)) return fail(404, NOT_AVAILABLE);
	const { root: page } = composition;
	const action = composition.actions.get(request.action);
	if (!action || page.ownerId === viewer.id || page.ownerId === 'system' || action.ownerId !== page.ownerId || action.crystal?.appData !== true || await contentExecutionHeld(action as any))
		return fail(404, NOT_AVAILABLE);
	const things = await getThingsCollection();
	const app = await appRootOf(things, page);
	const folder = await findAppDataFolder(things, viewer.id, app);
	// Agreeing makes the folder, so a deleted folder asks again.
	if (!folder || !await hasAppConsent(things, viewer.id, app, 'app-data')) return { ...fail(409, AGREE_FIRST), reason: 'agree-first' };

	const { requestId } = request, purpose = `app-data:${action.shareId}`;
	// History accepts only a UUID-shaped run id.
	const runId = newActionRunId(requestId && createHash('sha256').update(JSON.stringify([viewer.id, purpose, requestId])).digest('hex')
		.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'));
	const accepted: AppDataAccepted = { ok: true, mode: 'app-data', status: 'accepted', runId };
	const program = actionProgramHash(action.crystal!), startedAt = new Date().toISOString();
	const refused = (error: string, id: string) => writeRunRecord(viewer, action.shareId, {
		status: 'error', mode: 'app-data', folderId: folder.id, startedAt, durationMs: 0, opsUsed: 0, error, inputs: null, result: null, trace: []
	}, id);
	// The same press sent twice runs once and names the same run. Another request
	// under a used id does not run; only the runner's own history says so.
	const body = receiptBody(request.inputs ?? null);
	if (requestId && !await claimReceipt(things, viewer.id, purpose, requestId, action.shareId, { body })) {
		const first = await readReceipt(things, viewer.id, purpose, requestId);
		if (first && first.body !== body) await refused('This request id was already used with other inputs, so nothing ran', newActionRunId());
		return accepted;
	}

	// Without the sets loaded for this request, so each check reads the runner's groups and friends again.
	const reader = () => withThingLink({ ...viewer, groupIds: undefined, friendIds: undefined, subspaceRoles: undefined }, page.shareId);
	const same = (now: ThingDoc | null, before: ThingDoc) => !!now && new Date(now.updatedAt).getTime() === new Date(before.updatedAt).getTime();
	const result = await runAction(viewer, { action: action.shareId, inputs: request.inputs }, undefined, {
		app: { runId, included: { action, references: composition.references }, folder: async () => ({ ok: true, folderId: folder.id }), confine: confineTo(viewer.id, () => app) },
		// Read again before every step: the page, the Action, the agreement and the folder.
		assertAuthorized: async () => {
			const [nowPage, nowAction, nowFolder, agreed] = await Promise.all([
				things.findOne({ shareId: page.shareId } as any) as unknown as Promise<ThingDoc | null>,
				things.findOne({ ...ORDINARY, shareId: action.shareId, ownerId: action.ownerId, thingtime: 'action' } as any) as unknown as Promise<ThingDoc | null>,
				findAppDataFolder(things, viewer.id, app),
				hasAppConsent(things, viewer.id, app, 'app-data')
			]);
			if (!same(nowPage, page) || !await canViewInherited(nowPage!, reader()) || !nowAction || nowAction.crystal?.appData !== true || actionProgramHash(nowAction.crystal) !== program ||
				await contentExecutionHeld(nowAction as any) || nowFolder?.id !== folder.id || !agreed) throw new Error('This app, or your agreement with it, changed while the Action was running');
		}
	}).catch((): Fail => fail(500, 'This Action could not finish'));
	// Refused before its first step, so the executor kept no record: the runner's
	// history says why, and the page still hears the same answer.
	if (result.ok === false) await refused(result.error, runId);
	if (requestId) {
		await finishReceipt(things, viewer.id, purpose, requestId, {}).catch(() => {});
		await pruneReceipts(things, viewer.id, action.shareId);
	}
	return accepted;
};

/** What Thingtime's own controls need to know about an opened page. Display
 * only: every run is checked again. */
/** `by` is the username of the page's author, whose program and templates these are. */
export type PageAppData = { app: string; by: string; agreed: boolean; folderId: string | null; actions: { id: string; name: string; refs: string[] }[] };

export const pageAppData = async (viewer: Account, page: { id: string; ownerId: string }, compose: () => Promise<Fail | SharedComposition>): Promise<PageAppData | null> => {
	if (page.ownerId === viewer.id || page.ownerId === 'system' || isCustomMongoEndpointActive()) return null;
	const things = await getThingsCollection();
	// Most authors have no such Action: answer them without walking the page.
	if (!await things.findOne({ ...ORDINARY, ownerId: page.ownerId, thingtime: 'action', 'crystal.appData': true } as any, { projection: { _id: 1 } })) return null;
	const composition = await compose();
	if (isFail(composition)) return null;
	const actions = [...appDataActions(composition)].map(([action, refs]) => ({ id: action.shareId, name: typeof action.crystal?.name === 'string' ? action.crystal.name : 'Action', refs }));
	if (!actions.length) return null;
	const root = await appRootOf(things, composition.root);
	const [folder, agreed, app, author] = await Promise.all([
		findAppDataFolder(things, viewer.id, root), hasAppConsent(things, viewer.id, root, 'app-data'),
		appNameFor(things, withThingLink(viewer, composition.root.shareId), composition.root, root), findUserById(page.ownerId)
	]);
	return { app, by: author?.username ?? '', agreed: agreed && !!folder, folderId: folder?.id ?? null, actions };
};
