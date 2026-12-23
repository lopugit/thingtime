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

/** The app a stored page belongs to: its top-level folder when that folder is
 * a Builder app, else the page itself. Derived here, never sent by a page. */
export const appRootOf = async (things: any, page: Pick<ThingDoc, 'shareId' | 'ownerId' | 'folderId'>): Promise<AppRoot> => {
	const own = { id: page.shareId, ownerId: page.ownerId };
	const seen = new Set<string>();
	let folderId = page.folderId;
	while (folderId && !seen.has(folderId)) {
		seen.add(folderId);
		const folder = await things.findOne({ shareId: folderId, ownerId: page.ownerId, thingtime: 'folder' }, { projection: { folderId: 1, 'crystal.builderApp': 1 } });
		if (!folder) return own;
		if (!folder.folderId) return folder.crystal?.builderApp === true ? { id: folderId, ownerId: page.ownerId } : own;
		folderId = folder.folderId;
	}
	return own;
};

const consentRow = (visitorId: string, root: AppRoot, purpose: AppConsentPurpose) => ({
	shareId: `acl-entry:${Buffer.byteLength(root.id, 'utf8')}:${root.id}:consent:${purpose}:${visitorId}`,
	thingtime: ACL_ENTRY_KIND, ownerId: visitorId, targetId: root.id, 'crystal.family': 'consent', 'crystal.purpose': purpose, 'crystal.appOwnerId': root.ownerId
});

export const hasAppConsent = async (things: any, visitorId: string, root: AppRoot, purpose: AppConsentPurpose): Promise<boolean> =>
	!!await things.findOne(consentRow(visitorId, root, purpose), { projection: { _id: 1 } });

export const setAppConsent = async (things: any, visitorId: string, root: AppRoot, purpose: AppConsentPurpose, agreed: boolean): Promise<void> => {
	const { shareId } = consentRow(visitorId, root, purpose);
	if (!agreed) {
		await things.deleteOne({ shareId, thingtime: ACL_ENTRY_KIND, ownerId: visitorId });
		return;
	}
	const now = new Date();
	await things.updateOne({ shareId }, { $setOnInsert: {
		schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, shareId, thingtime: [ACL_ENTRY_KIND], ownerId: visitorId, targetId: root.id, parentId: root.id,
		acl: [ACL_OWNER], storageClass: 'control', crystal: { family: 'consent', purpose, appOwnerId: root.ownerId }, createdAt: now, updatedAt: now
	} }, { upsert: true }).catch((error: any) => { if (error?.code !== 11000) throw error; /* agreed twice at once */ });
};

/** Rows to remove with a Thing: its owner's grants and every visitor's consent. */
export const accessRowsOf = (doc: { shareId: string; ownerId: string }) => ({
	thingtime: ACL_ENTRY_KIND, targetId: doc.shareId, $or: [{ ownerId: doc.ownerId }, { 'crystal.family': 'consent' }]
});
