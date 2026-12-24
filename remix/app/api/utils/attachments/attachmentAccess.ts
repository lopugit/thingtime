import { attachmentContentVersion } from './contentFingerprint';
import { linkedSubspaceId, subspaceMessagingAccess } from '../messenger/subspaceAccess';
import { withFoundPostGrant } from '../things/foundPosts';
import { subspaceAttachmentTargetAllows } from '../subspaces/subspaceMediaCore';
import { ObjectId } from 'mongodb';

import { getHomeThingsCollection, getUsersCollection } from '../mongodb/collections';
import { relationshipLookupFilter } from '../mongodb/relationshipLookup';
import { ACL_ALL, ACL_INHERIT, ACL_OWNER, aclFromVisibility, type ThingVisibility } from '../../../schemas/registry';
import { withThingLink, withFriendIds, canView, canViewInherited, type ThingDoc, type Viewer } from '../things/things';
import type { AttachmentPurpose, ProfileAttachmentSlot } from './attachmentCore';

export type AttachmentAccessViewer = (NonNullable<Viewer> & { isAdmin?: boolean; sharedRoot?: string }) | null;

type AttachmentTargetAclDoc = {
  aclGeneration?: string;
  aclBaseline?: string[];
  aclBaselineVersion?: number;
  aclRevision?: string;
	shareId: string;
	ownerId: string;
	thingtime?: unknown;
	targetId?: unknown;
	acl?: unknown;
	visibility?: ThingVisibility;
	linkKey?: string | null;
};

export type AttachmentAccessDocument = {
	objectKey?: string;
	objectVersionId?: string;
	shareId: string;
	ownerId: string;
	targetId?: string;
	attachmentPurpose?: AttachmentPurpose;
	attachmentProfileSlot?: ProfileAttachmentSlot;
};

type ProfileAttachmentTargetDoc = {
	shareId: string;
	ownerId?: string;
	thingtime?: unknown;
	targetId?: unknown;
	acl?: unknown;
	legacy?: boolean;
	avatarAttachmentId?: unknown;
	bannerAttachmentId?: unknown;
};

export const attachmentTargetAclAllows = (doc: AttachmentTargetAclDoc | null, viewer: AttachmentAccessViewer): boolean => {
	// exactly a top-level post OR a webpage (builder saves bind post-purpose
	// media to page things) — anything else fails closed
	if (
		!doc ||
		!Array.isArray(doc.thingtime) ||
		doc.thingtime.length !== 1 ||
		(doc.thingtime[0] !== 'post' && doc.thingtime[0] !== 'webpage') ||
		(doc.targetId !== undefined && doc.targetId !== null)
	) {
		return false;
	}
	const acl =
		Array.isArray(doc.acl) && doc.acl.length && doc.acl.every((entry) => typeof entry === 'string')
			? (doc.acl as string[])
			: aclFromVisibility(doc.visibility) || [ACL_OWNER];
	if (acl.includes(ACL_INHERIT)) return false;
	return canView({ ...doc, acl } as ThingDoc, withThingLink(viewer, doc.shareId));
};

export const profileAttachmentTargetAllows = (attachment: AttachmentAccessDocument, target: ProfileAttachmentTargetDoc | null): boolean => {
	if (
		attachment.attachmentPurpose !== 'profile' ||
		(attachment.attachmentProfileSlot !== 'avatar' && attachment.attachmentProfileSlot !== 'banner') ||
		!attachment.targetId ||
		attachment.ownerId !== attachment.targetId ||
		!target ||
		target.shareId !== attachment.targetId
	) {
		return false;
	}

	if (!target.legacy) {
		if (
			target.ownerId !== target.shareId ||
			!Array.isArray(target.thingtime) ||
			target.thingtime.length !== 1 ||
			target.thingtime[0] !== 'user' ||
			target.targetId !== null ||
			!Array.isArray(target.acl) ||
			target.acl.length !== 1 ||
			target.acl[0] !== ACL_ALL
		) {
			return false;
		}
	}

	const currentId = attachment.attachmentProfileSlot === 'avatar' ? target.avatarAttachmentId : target.bannerAttachmentId;
	return currentId === attachment.shareId;
};

type AttachmentTargetAccessDependencies = {
	memberFilter: (key: string) => Promise<Record<string, unknown>>;
	getThings: typeof getHomeThingsCollection;
	getUsers: typeof getUsersCollection;
};

const exactThingtime = (value: unknown, expected: readonly string[]): boolean =>
	Array.isArray(value) && value.length === expected.length && expected.every((entry, index) => value[index] === entry);

const canViewCommentAttachment = async (
	things: Awaited<ReturnType<typeof getHomeThingsCollection>>,
	viewer: AttachmentAccessViewer,
	attachment: AttachmentAccessDocument
): Promise<boolean> => {
	if (!attachment.targetId) return false;
	const lookup = async (id: string): Promise<ThingDoc | null> => (await things.findOne({ shareId: id } as any, {
		projection: { shareId: 1, ownerId: 1, thingtime: 1, targetId: 1, acl: 1, aclGeneration: 1, aclBaseline: 1, aclBaselineVersion: 1, aclRevision: 1, visibility: 1, linkKey: 1, moderation: 1, subspacePrivate: 1, 'crystal.subspaceId': 1, 'crystal.linkKeyDigest': 1 }
	})) as ThingDoc | null;
	const target = await lookup(attachment.targetId);
	if (!target || target.ownerId !== attachment.ownerId ||
		!(exactThingtime(target.thingtime, ['comment']) || exactThingtime(target.thingtime, ['post', 'comment']))) return false;
	// Comments can target media as well as posts/replies. Follow the canonical
	// inheritance chain through either kind, preserving cycle and audience gates.
	return canViewInherited(target, withThingLink(viewer, target.shareId), lookup, things);
};

const canViewMessageAttachment = async (
	things: Awaited<ReturnType<typeof getHomeThingsCollection>>,
	viewer: AttachmentAccessViewer,
	attachment: AttachmentAccessDocument,
	memberFilter: AttachmentTargetAccessDependencies['memberFilter']
): Promise<boolean> => {
	if (!viewer?.id || !attachment.targetId) return false;
	const message = (await things.findOne({ shareId: attachment.targetId } as any, {
		projection: { shareId: 1, ownerId: 1, thingtime: 1, targetId: 1, 'crystal.deletedAt': 1 }
	})) as any;
	if (
		!message ||
		!exactThingtime(message.thingtime, ['chat-message']) ||
		message.ownerId !== attachment.ownerId ||
		typeof message.targetId !== 'string' ||
		!message.targetId ||
		message.crystal?.deletedAt
	) {
		return false;
	}
  const chat = await things.findOne({ thingtime: 'chat', shareId: message.targetId } as any);
  if (!chat || (viewer.pat && !(await canViewInherited(chat as any, viewer)))) return false;
  if ((chat as any).crystal?.communityId) {
    const community = await things.findOne({ thingtime: 'community', shareId: (chat as any).crystal.communityId } as any);
    if (!community) return false;
    if (linkedSubspaceId(community)) {
      const access = await subspaceMessagingAccess(things, community, viewer.id);
      if (!access?.allowed) return false;
    }
  }
	const memberKey = `${message.targetId}:${viewer.id}`;
	const member = await things.findOne(
		{
			thingtime: 'chat-member',
			targetId: message.targetId,
			ownerId: viewer.id,
			...await memberFilter(memberKey),
			'crystal.state': { $in: ['active', 'pending'] }
		} as any,
		{ projection: { shareId: 1 } }
	);
	return !!member;
};

const canViewEmojiAttachment = async (
	things: Awaited<ReturnType<typeof getHomeThingsCollection>>,
	viewer: AttachmentAccessViewer,
	attachment: AttachmentAccessDocument,
	memberFilter: AttachmentTargetAccessDependencies['memberFilter']
): Promise<boolean> => {
	if (!viewer?.id || !attachment.targetId) return false;
	const emoji = (await things.findOne({ shareId: attachment.targetId } as any, {
		projection: { shareId: 1, ownerId: 1, thingtime: 1, targetId: 1, emojiAttachmentId: 1 }
	})) as any;
	if (
		!emoji ||
		!exactThingtime(emoji.thingtime, ['custom-emoji']) ||
		emoji.ownerId !== attachment.ownerId ||
		emoji.emojiAttachmentId !== attachment.shareId
	) {
		return false;
	}
	if (emoji.targetId === null || emoji.targetId === undefined) return true;
	if (typeof emoji.targetId !== 'string' || !emoji.targetId) return false;
  const community = await things.findOne({ thingtime: 'community', shareId: emoji.targetId } as any);
  if (!community) return false;
  if (linkedSubspaceId(community)) {
    const access = await subspaceMessagingAccess(things, community, viewer.id);
    return !!access?.allowed;
  }
	const member = await things.findOne(
		{
			thingtime: 'community-member',
			targetId: emoji.targetId,
			ownerId: viewer.id,
			...await memberFilter(`${emoji.targetId}:${viewer.id}`),
			'crystal.state': { $ne: 'left' }
		} as any,
		{ projection: { shareId: 1 } }
	);
	return !!member;
};

// Bound attachments authorize against one exact home target: either a
// top-level post ACL or a canonical/legacy user's current managed-media slot.
// Keep this lean: no post projection, comments, reactions, shares, graph
// lookup, attachment aggregation, recursion, or caller-selected data plane.
export const createCanViewHomeAttachmentTarget = (overrides: Partial<AttachmentTargetAccessDependencies> = {}) => {
	const dependencies: AttachmentTargetAccessDependencies = {
		memberFilter: (key) => relationshipLookupFilter('memberKey', key, { home: true }),
		getThings: getHomeThingsCollection,
		getUsers: getUsersCollection,
		...overrides
	};
	return async (viewer: AttachmentAccessViewer, attachment: AttachmentAccessDocument): Promise<boolean> => {
		const targetId = attachment.targetId;
		if (!targetId) return false;
		const things = await dependencies.getThings();

		if (attachment.attachmentPurpose === 'subspace-icon' || attachment.attachmentPurpose === 'subspace-banner') {
			const target = await things.findOne({ shareId: targetId } as any, { projection: { shareId: 1, thingtime: 1, iconAttachmentId: 1, bannerAttachmentId: 1 } });
			return subspaceAttachmentTargetAllows(attachment, target);
		}

		if (attachment.attachmentPurpose === 'profile') {
			// Query by globally unique shareId first, then validate the exact canonical
			// user shape. A colliding/malformed home Thing must not fall through to a
			// legacy user row and authorize a different object.
			const thing = (await things.findOne({ shareId: targetId } as any, {
				projection: {
					shareId: 1,
					ownerId: 1,
					thingtime: 1,
					targetId: 1,
					acl: 1,
					avatarAttachmentId: 1,
					bannerAttachmentId: 1
				}
			})) as ProfileAttachmentTargetDoc | null;
			if (thing) return profileAttachmentTargetAllows(attachment, thing);
			if (!ObjectId.isValid(targetId)) return false;
			const legacy = (await (
				await dependencies.getUsers()
			).findOne({ _id: new ObjectId(targetId) }, { projection: { avatarAttachmentId: 1, bannerAttachmentId: 1 } })) as any;
			return profileAttachmentTargetAllows(
				attachment,
				legacy
					? {
							shareId: String(legacy._id),
							legacy: true,
							avatarAttachmentId: legacy.avatarAttachmentId,
							bannerAttachmentId: legacy.bannerAttachmentId
					  }
					: null
			);
		}

		// Draft media stays private even if a corrupt row carries a wider ACL.
        if (viewer?.id === attachment.ownerId && (attachment.attachmentPurpose === 'post' || attachment.attachmentPurpose === 'comment')) {
          const draft = await things.findOne({ shareId: targetId, ownerId: viewer.id, thingtime: ['draft'], acl: [ACL_OWNER], draftDeleted: { $ne: true } } as any, { projection: { shareId: 1 } });
          if (draft) return true;
        }

		if (attachment.attachmentPurpose === 'comment') {
			return canViewCommentAttachment(things, viewer, attachment);
		}
		if (attachment.attachmentPurpose === 'message') {
			return canViewMessageAttachment(things, viewer, attachment, dependencies.memberFilter);
		}
		if (attachment.attachmentPurpose === 'emoji') {
			return canViewEmojiAttachment(things, viewer, attachment, dependencies.memberFilter);
		}
		if (attachment.attachmentPurpose === 'file') {
			// Old versions can retain their targetId for History. Only the live
			// attachment and exact object version inherit the file audience.
			if (!attachment.objectKey || !attachment.objectVersionId) return false;
			const lookup = async (shareId: string) => await things.findOne({ shareId } as any) as ThingDoc | null;
			const file = await lookup(targetId);
			if (!file || !exactThingtime(file.thingtime, ['file']) || file.ownerId !== attachment.ownerId ||
				file.targetId != null || file.appId != null || file.crystal?.trashed !== false || file.crystal.symbolicLink) return false;
			const content = file.crystal.content as { attachmentId?: string; version?: string } | undefined;
			if (content?.attachmentId !== attachment.shareId ||
				content.version !== attachmentContentVersion(attachment.shareId, attachment.objectKey, attachment.objectVersionId)) return false;
			return canViewInherited(file, withThingLink(viewer, targetId), lookup, things);
		}
		if (attachment.attachmentPurpose !== undefined && attachment.attachmentPurpose !== 'post') return false;
		// post-purpose media binds to top-level posts AND to webpages (builder
		// saves) — both authorize by the target's own top-level ACL
		const target = (await things.findOne(
			{ shareId: targetId, thingtime: { $in: ['post', 'webpage'] }, targetId: null } as any,
			{
				projection: { shareId: 1, ownerId: 1, thingtime: 1, targetId: 1, acl: 1, aclGeneration: 1, aclBaseline: 1, aclBaselineVersion: 1, aclRevision: 1, visibility: 1, linkKey: 1, moderation: 1, subspacePrivate: 1, 'crystal.subspaceId': 1 }
			}
		)) as AttachmentTargetAclDoc | null;
		if (!target) return false;
    if (target.aclGeneration) {
      if ((!exactThingtime(target.thingtime, ['post']) && !exactThingtime(target.thingtime, ['webpage'])) || target.targetId != null) return false;
      const lookup = async (shareId: string) => await things.findOne({ shareId } as any) as ThingDoc | null;
      return canViewInherited(target as ThingDoc, withThingLink(await withFriendIds(viewer), target.shareId), lookup, things);
    }
    if (attachmentTargetAclAllows(target, viewer)) return true;
    return attachmentTargetAclAllows(target, await withFoundPostGrant(target as ThingDoc, viewer, async (shareId) => await things.findOne({ shareId } as any) as ThingDoc | null));
	};
};

export const canViewHomeAttachmentTarget = createCanViewHomeAttachmentTarget();
