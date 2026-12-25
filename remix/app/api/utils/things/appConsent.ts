import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { ACL_ENTRY_KIND } from './relationalAcl';
import type { ThingDoc } from './things';

// What a visitor agreed to, once per app and purpose.
//
// The row belongs to the VISITOR and points at the app root. It is a protected
// acl-entry with its own family, so generic reads refuse it, exports leave it
// out, and no audience, token or run check can match it. It grants nothing by
// itself: each feature checks it beside its own permission checks.

/** Add a purpose here when another feature needs its own agreement.
 * `page-load`: the app owner's rows may load when the page opens.
 * `app-data`: the app may use the visitor's own private data folder for it. */
export const APP_CONSENT_PURPOSES = ['page-load', 'app-data'] as const;
export type AppConsentPurpose = (typeof APP_CONSENT_PURPOSES)[number];
export const isAppConsentPurpose = (value: unknown): value is AppConsentPurpose => APP_CONSENT_PURPOSES.includes(value as AppConsentPurpose);
export type AppRoot = { id: string; ownerId: string };
type OpenedPage = Pick<ThingDoc, 'shareId' | 'ownerId' | 'folderId'>;

/** The page's folders, nearest first, and the top one unless the chain is broken. */
const foldersOf = async (things: any, page: OpenedPage): Promise<{ ids: string[]; top: any | null }> => {
	const ids: string[] = [];
	let folderId = page.folderId, top: any = null;
	while (folderId && !ids.includes(folderId)) {
		ids.push(folderId);
		top = await things.findOne({ shareId: folderId, ownerId: page.ownerId, thingtime: 'folder' }, { projection: { shareId: 1, folderId: 1, 'crystal.builderApp': 1 } });
		folderId = top?.folderId;
	}
	return { ids, top: top?.folderId ? null : top };
};

/** The app a stored page belongs to: its top-level folder when that folder is
 * a Builder app, else the page itself. Derived here, never sent by a page. */
export const appRootOf = async (things: any, page: OpenedPage): Promise<AppRoot> => {
	const { top } = await foldersOf(things, page);
	return { id: top?.crystal?.builderApp === true ? top.shareId : page.shareId, ownerId: page.ownerId };
};

const consentRow = (visitorId: string, root: AppRoot, purpose: AppConsentPurpose) => ({
	shareId: `acl-entry:${Buffer.byteLength(root.id, 'utf8')}:${root.id}:consent:${purpose}:${visitorId}`,
	thingtime: ACL_ENTRY_KIND, ownerId: visitorId, targetId: root.id, 'crystal.family': 'consent', 'crystal.purpose': purpose, 'crystal.appOwnerId': root.ownerId
});

export const hasAppConsent = async (things: any, visitorId: string, root: AppRoot, purpose: AppConsentPurpose): Promise<boolean> =>
	!!await things.findOne(consentRow(visitorId, root, purpose), { projection: { _id: 1 } });

/** Pass the opened `page` whenever there is one. Its app can change (the page
 * moves, or its folder stops being an app), so taking an agreement back also
 * removes the ones a later move would bring into force again: this page's, its
 * folders', and those of every other page now in the same app. */
export const setAppConsent = async (things: any, visitorId: string, root: AppRoot, purpose: AppConsentPurpose, agreed: boolean, page?: OpenedPage): Promise<void> => {
	const { shareId } = consentRow(visitorId, root, purpose);
	const mine = { thingtime: ACL_ENTRY_KIND, ownerId: visitorId, 'crystal.family': 'consent', 'crystal.purpose': purpose };
	if (!agreed) {
		const roots = [root.id, ...(page ? [page.shareId, ...(await foldersOf(things, page)).ids] : [])];
		for (const row of await things.find({ ...mine, 'crystal.appOwnerId': root.ownerId, targetId: { $nin: roots } }).toArray()) {
			const other = await things.findOne({ shareId: row.targetId, ownerId: root.ownerId }, { projection: { shareId: 1, ownerId: 1, folderId: 1 } });
			if ((page && row.crystal.pageId === page.shareId) || (other && (await appRootOf(things, other)).id === root.id)) roots.push(row.targetId);
		}
		await things.deleteMany({ ...mine, targetId: { $in: roots } });
		return;
	}
	const now = new Date();
	await things.updateOne({ shareId }, { $setOnInsert: {
		schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, shareId, thingtime: [ACL_ENTRY_KIND], ownerId: visitorId, targetId: root.id, parentId: root.id,
		acl: [ACL_OWNER], storageClass: 'control', crystal: { family: 'consent', purpose, appOwnerId: root.ownerId, ...(page ? { pageId: page.shareId } : {}) }, createdAt: now, updatedAt: now
	} }, { upsert: true }).catch((error: any) => { if (error?.code !== 11000) throw error; /* agreed twice at once */ });
	// The app's agreement replaces the one for this page alone.
	if (page && page.shareId !== root.id) await things.deleteMany({ ...mine, targetId: page.shareId });
};

/** Rows to remove with a Thing: its owner's grants, every visitor's consent and
 * request receipts, and what others approved of it. The owner's own approval stays
 * for a recovery (contentApproval.ts). */
export const accessRowsOf = (doc: { shareId: string; ownerId: string }) => ({
	thingtime: ACL_ENTRY_KIND, targetId: doc.shareId, $or: [
		{ ownerId: doc.ownerId, 'crystal.family': { $ne: 'approval' } },
		{ ownerId: { $ne: doc.ownerId }, 'crystal.family': 'approval' },
		{ 'crystal.family': { $in: ['consent', 'receipt'] } }
	]
});
