import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { createThing, deleteThing, fail, isFail, withThingLink, type Viewer, type Fail, type ThingDoc } from '../things/things';
import { copyWaits } from '../things/contentApproval';
import { getThingsCollection } from '../mongodb/collections';
import { type SharedComposition } from './sharedComposition';
import { rewriteComposition, rewriteCopiedActionIds, copiedThingId } from './forkCompositionCore';
import { rewriteCopiedAttachmentReferences, bindCopiedTemplateMedia } from './forkMediaCore';
import { compositionAttachmentIds } from './compositionMediaCore';
import { copySharedAttachment, deleteAttachment, createReadyAttachmentPostInsertHook, createReadyAttachmentCommentInsertHook, inspectReadyAttachmentsForPost, inspectReadyAttachmentsForComment } from '../attachments/attachments';
import { MAX_ATTACHMENTS_PER_TARGET } from '../attachments/attachmentStore';
import { copiedPartIds, lendsAudience } from '../things/sharedParts';
import { listForkBoundMedia } from './forkBoundMedia';
import { resolveForkComposition } from './forkComments';

export type ForkDependencies = {
	create: typeof createThing;
	remove: typeof deleteThing;
	copyFile: typeof copySharedAttachment;
	removeFile: typeof deleteAttachment;
	bind: typeof createReadyAttachmentPostInsertHook;
	listBoundFiles: typeof listForkBoundMedia;
	inspect: typeof inspectReadyAttachmentsForPost;
	inspectComment: typeof inspectReadyAttachmentsForComment;
	bindComment: typeof createReadyAttachmentPostInsertHook;
	/** Whether the copy waits for the copier, because the original does. */
	waits: (doc: ThingDoc, copierId: string) => Promise<boolean>;
	revalidate: (viewer: Viewer, id: string) => Promise<SharedComposition | Fail>;
	uuid: () => string;
};
export const production: ForkDependencies = { create: createThing, remove: deleteThing, copyFile: copySharedAttachment,
	removeFile: deleteAttachment, bind: createReadyAttachmentPostInsertHook, listBoundFiles: listForkBoundMedia, uuid: randomUUID,
	inspect: inspectReadyAttachmentsForPost, inspectComment: inspectReadyAttachmentsForComment,
	bindComment: createReadyAttachmentCommentInsertHook,
	waits: async (doc, copierId) => copyWaits(await getThingsCollection(), doc, copierId),
	revalidate: resolveForkComposition };

/** What copying a whole app adds to copying one Thing with its parts. */
export type ForkPlan = {
	/** Who owns the app. */
	ownerId: string;
	/** The Thing through which this person may read a part and its files. */
	readRoot: (docId: string) => string;
	/** The new folders, each one after the folder it is in. */
	folders: (ids: ReadonlyMap<string, string>) => { shareId: string; folderId?: string; crystal: Record<string, unknown>; from: ThingDoc | null }[];
	/** The new id for each old folder, so an Action that saves in one saves in the copy. */
	folderIds: ReadonlyMap<string, string>;
	/** The new folder for a part. */
	folderFor: (docId: string) => string;
	/** The last change to a part's copied content. */
	finish: (doc: ThingDoc, crystal: Record<string, any>, ids: ReadonlyMap<string, string>) => Record<string, any>;
};

export const forkComposition = async (viewer: Viewer, composition: SharedComposition, deps: ForkDependencies = production, plan?: ForkPlan): Promise<Fail | { ok: true; id: string; copied: number; ids: string[]; filesCopied: number }> => {
	if (!viewer?.id) return fail(401, 'Sign in to copy this app');
	const sourceDocs = [...composition.docs.values()];
	const docs = sourceDocs.filter(doc => !doc.thingtime.includes('attachment'));
	// A copy must be independently usable, never a quietly incomplete shell.
	for (const ref of composition.requiredReferences) {
		if (!composition.references.has(ref)) return fail(403, 'A referenced dependency is unavailable. Ask the owner to repair its sharing before copying.');
	}
	const ids = new Map(docs.map((doc) => [doc.shareId, copiedThingId(deps.uuid())]));
	for (const [from, to] of plan?.folderIds || []) ids.set(from, to);
	const suffix = deps.uuid().slice(0, 8);
	const created: string[] = [];
	const files = new Map<string, string>();
	const targets = new Map<string, string>();
	const abort = new AbortController();
	const timeout = setTimeout(() => abort.abort(), 120_000);
	timeout.unref?.();
	const revalidate = async () => {
		if (abort.signal.aborted) throw new Error('The copy timed out');
		const fresh = await deps.revalidate(viewer, composition.root.shareId);
		if (isFail(fresh) || fresh.docs.size !== sourceDocs.length || sourceDocs.some((doc) => !isDeepStrictEqual(fresh.docs.get(doc.shareId), doc)) ||
			[...fresh.requiredReferences].some((ref) => !fresh.references.has(ref))) throw new Error('The original sharing changed while copying');
	};
	try {
		await revalidate();
		// Data provenance validates against existing schema docs at create time.
		// All other references can use their preallocated ids immediately.
		docs.sort((a, b) => Number(b.thingtime.includes('schema')) - Number(a.thingtime.includes('schema')));
		// Discover render positions, including every persisted component instance.
		// This is only a copy plan: copyFile freshly authorizes each source against
		// the real shared root and pins its exact stored version before S3 writes.
		const mediaFor = (doc: typeof docs[number], crystal = doc.crystal || {}, copied?: Map<string, Record<string, any>>, replacements = files, every = false): Set<string> => {
			const found = new Set<string>();
			for (const context of composition.contexts.get(doc.shareId) || [undefined]) {
				for (const id of compositionAttachmentIds(doc.thingtime, crystal, {
					every,
					args: context && rewriteCopiedAttachmentReferences(context, replacements, { attachmentIds: true }),
					component: (ref) => {
						const source = composition.references.get(`${doc.shareId}:component:${ref}`)
							|| docs.find((candidate) => ids.get(candidate.shareId) === ref || candidate.shareId === ref);
						return source && (copied?.get(source.shareId) || source.crystal);
					}
				})) found.add(id);
			}
			return found;
		};
		// Preserve each contained Thing's gallery before assigning unbound render
		// dependencies. A file also embedded elsewhere still gets copied once.
		for (const file of await deps.listBoundFiles(docs)) {
			if (!ids.has(file.targetId)) throw new Error('An attached file has an unavailable target');
			targets.set(file.id, file.targetId);
		}
		for (const doc of docs) for (const id of mediaFor(doc)) if (!targets.has(id)) targets.set(id, doc.shareId);
		// A file at a position that gives visitors nothing is copied when this
		// person can read it themselves, and otherwise left as it is.
		const optional = new Set<string>();
		for (const doc of docs) for (const id of mediaFor(doc, undefined, undefined, undefined, true)) if (!targets.has(id)) { targets.set(id, doc.shareId); optional.add(id); }
		const perTarget = new Map<string, number>();
		for (const target of targets.values()) perTarget.set(target, (perTarget.get(target) || 0) + 1);
		if ([...perTarget.values()].some((count) => count > MAX_ATTACHMENTS_PER_TARGET)) return fail(422, 'A copied Thing has too many files');
		const rewriteMedia = (replacements: Map<string, string>) => {
			const rewritten = new Map(docs.map((doc) => [doc.shareId, rewriteCopiedAttachmentReferences(doc.crystal || {}, replacements)]));
			for (const doc of docs) if (doc.thingtime.includes('component')) {
				const crystal = rewritten.get(doc.shareId)!;
				rewritten.set(doc.shareId, bindCopiedTemplateMedia(crystal, replacements, mediaFor(doc, crystal, rewritten, replacements)));
			}
			return rewritten;
		};
		// Prove retargetability before reserving quota. Runtime-assembled URLs that
		// cannot be rewritten must not produce a copy still tied to the source.
		const plannedIds = new Map([...targets.keys()].map((id, index) => [id, `fork-file-${index}-${suffix}`]));
		const planned = rewriteMedia(plannedIds);
		for (const doc of docs) for (const id of mediaFor(doc, planned.get(doc.shareId), planned, plannedIds)) {
			if (targets.has(id) && !optional.has(id)) return fail(422, 'A templated file reference cannot yet be copied independently');
		}
		for (const id of targets.keys()) {
			if (abort.signal.aborted) throw new Error('The copy timed out');
			const target = composition.docs.get(targets.get(id)!);
			const purpose = target?.thingtime.includes('comment') ? 'comment' : 'post';
			// Its files are read through the same link as the Thing itself.
			const root = plan ? plan.readRoot(targets.get(id)!) : composition.root.shareId;
			const result = await deps.copyFile({ ...withThingLink(viewer, root), sharedRoot: root }, id, abort.signal, purpose);
			if (isFail(result) && optional.has(id) && [403, 404].includes(result.status)) continue;
			if (isFail(result)) throw new Error(result.error);
			files.set(id, result.id);
			ids.set(id, result.id);
		}
		const crystals = rewriteMedia(files);
		await revalidate();
		// A copy of somebody else's page or app is the copier's own choice, except for what they own in it.
		const ownRoot = (plan?.ownerId ?? composition.root.ownerId) === viewer.id;
		const waits = async (doc: ThingDoc | null) => (doc && (ownRoot || doc.ownerId === viewer.id) && await deps.waits(doc, viewer.id) ? { restored: 'copy' as const } : {});
		for (const { from, ...folder } of plan?.folders(ids) || []) {
			const result = await deps.create(viewer.id, { ...folder, thingtime: ['folder'], acl: ['tt:user'] }, viewer, null, await waits(from));
			if (isFail(result)) throw new Error(result.error);
			created.push(result.doc.shareId);
		}
		for (const doc of docs) {
			if (abort.signal.aborted) throw new Error('The copy timed out');
			let crystal = rewriteComposition(doc.thingtime, crystals.get(doc.shareId)!, (kind, ref) => {
				const target = composition.references.get(`${doc.shareId}:${kind}:${ref}`);
				return (target && ids.get(target.shareId)) || ids.get(ref) || ref;
			}, composition.contexts.get(doc.shareId));
			if (doc.thingtime.includes('action')) crystal = rewriteCopiedActionIds(crystal, ids);
			for (const field of ['componentKey', 'actionKey', 'pageKey']) {
				if (typeof crystal[field] === 'string') crystal[field] = `${crystal[field].slice(0, 48)}-${suffix}`;
			}
			if (doc.thingtime.includes('schema') && typeof crystal.name === 'string') crystal.name = `${crystal.name.slice(0, 48)}-${suffix}`;
			if (doc.thingtime.includes('webpage')) {
				delete crystal.siteRoute;
				// A saved automatic run is an owner opt-in, not a copied dependency.
				delete crystal.activationAction;
				crystal.forkOf = doc.shareId;
			}
			const boundFiles = [...files].filter(([source]) => targets.get(source) === doc.shareId).map(([, copied]) => copied);
			const comment = doc.thingtime.includes('comment');
			const inspected = await (comment ? deps.inspectComment : deps.inspect)(viewer.id, boundFiles);
			if (isFail(inspected)) throw new Error(inspected.error);
			if (comment && !ids.has(doc.targetId!)) throw new Error('A comment has an unavailable parent');
			// Copies belong to a private library, not the source community.
			if (doc.thingtime.includes('post')) { delete crystal.subspaceId; delete crystal.flairId; }
			if (plan) crystal = plan.finish(doc, crystal, ids);
			const result = await deps.create(viewer.id, { ...(comment ? { targetId: ids.get(doc.targetId!) } : {}), ...(plan ? { folderId: plan.folderFor(doc.shareId) } : {}), shareId: ids.get(doc.shareId), thingtime: doc.thingtime, crystal, extended: doc.extended, acl: ['tt:user'], tags: doc.tags }, viewer, null,
				{ appWritten: doc.appWritten, ...(await waits(doc)),
					...(doc.sharedPartIds ? { sharedPartIds: copiedPartIds([...doc.sharedPartIds, ...docs.filter((part) => lendsAudience(doc, part)).map((part) => part.shareId)]
						.filter((id) => doc.ownerId === viewer.id || ids.has(id)), ids) } : {}),
					postAttachments: { hasAny: inspected.hasAny, hasVisual: inspected.hasVisual },
					...(boundFiles.length ? { afterInsert: (comment ? deps.bindComment : deps.bind)(boundFiles) } : {}) });
			if (isFail(result)) throw new Error(result.error);
			created.push(result.doc.shareId);
		}
		await revalidate();
		return { ok: true, id: ids.get(composition.root.shareId)!, copied: docs.length, ids: created, filesCopied: files.size };
	} catch (error) {
		abort.abort();
		let cleanupFailed = false;
		for (const id of created.reverse()) {
			try { if (isFail(await deps.remove(viewer, id))) cleanupFailed = true; } catch { cleanupFailed = true; }
		}
		for (const [source, id] of files) {
			try {
				const result = await deps.removeFile(viewer.id, { id, targetId: ids.get(targets.get(source)!) });
				if (isFail(result) || result.deferred) cleanupFailed = true;
			} catch { cleanupFailed = true; }
		}
		return fail(422, `${error instanceof Error ? error.message : 'Copy failed'}${cleanupFailed ? ' Some private partial-copy cleanup is pending.' : ''}`);
	} finally { clearTimeout(timeout); }
};
