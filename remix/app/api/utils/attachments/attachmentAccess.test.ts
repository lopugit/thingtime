import { foundPostId, foundPostDigest } from '../things/foundPosts';
import assert from 'node:assert/strict';
import test from 'node:test';

import { attachmentTargetAclAllows, createCanViewHomeAttachmentTarget, profileAttachmentTargetAllows } from './attachmentAccess';
import { thingUniqueKeyFilter } from '../mongodb/uniqueKeys';
import { aclEntryId, legacyAclFence } from '../things/relationalAcl';

const post = (overrides: Record<string, unknown> = {}) => ({
	shareId: 'post-1',
	ownerId: 'owner-1',
	thingtime: ['post'],
	targetId: null,
	acl: ['tt:all'],
	...overrides
});

test('attachment targets share the ordinary hidden-link, group, revocation and token fences', () => {
	const hidden = post({ thingtime: ['webpage'], acl: ['tt:hidden'], linkKey: 'fixture-link' });
	assert.equal(attachmentTargetAclAllows(hidden, null), true);
	assert.equal(attachmentTargetAclAllows(hidden, { id: '', linkKeys: new Set(['wrong']) }), true);
	assert.equal(attachmentTargetAclAllows(hidden, { id: '', linkKeys: new Set(['fixture-link']) }), true);
	assert.equal(attachmentTargetAclAllows({ ...hidden, acl: ['tt:user'] }, { id: '', linkKeys: new Set(['fixture-link']) }), false);
	const group = post({ acl: ['tt:custom', 'tt:group/group-1'] });
	assert.equal(attachmentTargetAclAllows(group, { id: 'reader', groupIds: new Set(['group-1']) }), true);
	assert.equal(attachmentTargetAclAllows(group, { id: 'reader', groupIds: new Set() }), false);
	assert.equal(attachmentTargetAclAllows(hidden, { id: 'owner-1', pat: { tokenId: 'token', onlyCreatedThings: false, visibility: 'public' } }), false);
});

test('narrow attachment target ACL check handles owners, public grants, exclusions, and fails closed', () => {
	assert.equal(attachmentTargetAclAllows(post(), null), true);
	assert.equal(attachmentTargetAclAllows(post({ acl: ['tt:user'] }), { id: 'reader-1' }), false);
	assert.equal(attachmentTargetAclAllows(post({ acl: ['tt:user'] }), { id: 'owner-1' }), true);
	assert.equal(
		attachmentTargetAclAllows(post({ acl: ['tt:all', '-tt:user/blocked'] }), {
			id: 'reader-1',
			username: 'blocked'
		}),
		false
	);
	assert.equal(
		attachmentTargetAclAllows(post({ acl: ['tt:user/invited'] }), {
			id: 'reader-2',
			username: 'invited'
		}),
		true
	);
	assert.equal(attachmentTargetAclAllows(post({ thingtime: ['post', 'share'], targetId: 'root-1' }), null), false);
	assert.equal(attachmentTargetAclAllows(post({ acl: ['tt:inherit'] }), { id: 'reader-1' }), false);
	assert.equal(attachmentTargetAclAllows(null, { id: 'reader-1' }), false);
});

test('home attachment reads apply relational subject grants and exclusions from the home collection', async () => {
  const target = {
    ...post({ acl: legacyAclFence(['tt:all', 'tt:custom']), aclBaselineVersion: 1, aclGeneration: 'generation-1', aclRevision: 'revision-1' }),
    aclBaseline: ['tt:all', 'tt:custom']
  };
  const viewer = { id: 'bob-id', username: 'bob', friendIds: new Set<string>(), groupIds: new Set<string>(),
    subspaceRoles: new Map(), extAccountIds: new Set<string>() };
  const grant = (entry: string) => ({ shareId: aclEntryId(target.shareId, 'generation-1', entry), targetId: target.shareId,
    ownerId: target.ownerId, thingtime: ['acl-entry'], crystal: { revision: 'generation-1', entry } });
  let rows = [grant('-tt:user/bob')];
  const queries: any[] = [];
  const view = createCanViewHomeAttachmentTarget({ getThings: async () => ({
    findOne: async (query: any, options: any) => {
      if (query.shareId !== target.shareId) return null;
      assert.equal(options.projection.aclGeneration, 1, 'the projected target must retain its relation generation');
      return target;
    },
    find: (query: any) => {
      queries.push(query);
      return { async *[Symbol.asyncIterator]() { yield* query.shareId.$in.includes(target.shareId) ? [target] : rows.filter(row => query.shareId.$in.includes(row.shareId)); } };
    }
  } as any) });
  const attachment = { shareId: 'media-1', targetId: target.shareId, ownerId: target.ownerId, attachmentPurpose: 'post' as const };
  assert.equal(await view(viewer, attachment), false, 'a public baseline must not bypass a relational exclusion');
  target.aclBaseline = ['tt:user', 'tt:custom']; target.acl = legacyAclFence(target.aclBaseline);
  rows = [grant('tt:user/bob')];
  assert.equal(await view(viewer, attachment), true, 'a private root must honor its relational reader');
  rows = [];
  assert.equal(await view(viewer, attachment), false, 'revocation applies on the next media read');
  assert.ok(queries.length >= 3);
});

const profileAttachment = (overrides: Record<string, unknown> = {}) => ({
	shareId: 'attachment-1',
	ownerId: 'user-1',
	targetId: 'user-1',
	attachmentPurpose: 'profile' as const,
	attachmentProfileSlot: 'avatar' as const,
	...overrides
});

test('profile attachment authorization requires canonical public user ownership and the exact current slot reference', () => {
	const target = {
		shareId: 'user-1',
		ownerId: 'user-1',
		thingtime: ['user'],
		targetId: null,
		acl: ['tt:all'],
		avatarAttachmentId: 'attachment-1',
		bannerAttachmentId: 'attachment-2'
	};
	assert.equal(profileAttachmentTargetAllows(profileAttachment(), target), true);
	assert.equal(profileAttachmentTargetAllows(profileAttachment({ shareId: 'stale' }), target), false);
	assert.equal(profileAttachmentTargetAllows(profileAttachment({ ownerId: 'other' }), target), false);
	assert.equal(profileAttachmentTargetAllows(profileAttachment({ attachmentProfileSlot: 'banner' }), target), false);
	assert.equal(profileAttachmentTargetAllows(profileAttachment(), { ...target, acl: ['tt:user'] }), false);
	assert.equal(profileAttachmentTargetAllows(profileAttachment(), { ...target, thingtime: ['post'] }), false);
	assert.equal(
		profileAttachmentTargetAllows(profileAttachment(), {
			shareId: 'user-1',
			legacy: true,
			avatarAttachmentId: 'attachment-1'
		}),
		true
	);
});

test('home target lookup supports exact legacy profile refs but never falls through a colliding home Thing', async () => {
	const legacyId = '664f1c2a9d3e5b0012345678';
	let homeThing: any = null;
	const legacy = { _id: legacyId, avatarAttachmentId: 'attachment-1' };
	const canView = createCanViewHomeAttachmentTarget({
		getThings: async () => ({ findOne: async () => homeThing } as any),
		getUsers: async () => ({ findOne: async () => legacy } as any)
	});
	const attachment = profileAttachment({ ownerId: legacyId, targetId: legacyId });
	assert.equal(await canView(null, attachment), true);

	homeThing = { shareId: legacyId, ownerId: legacyId, thingtime: ['post'], targetId: null, acl: ['tt:all'] };
	assert.equal(await canView(null, attachment), false);

	homeThing = {
		shareId: legacyId,
		ownerId: legacyId,
		thingtime: ['user'],
		targetId: null,
		acl: ['tt:all'],
		avatarAttachmentId: 'attachment-1'
	};
	assert.equal(await canView(null, attachment), true);
});

test('comment attachment authorization walks the exact home comment chain to the root ACL and fails closed on cycles or owner mismatch', async () => {
	const docs = new Map<string, any>([
		['comment-1', { shareId: 'comment-1', ownerId: 'author-1', thingtime: ['post', 'comment'], targetId: 'comment-2', acl: ['tt:inherit'] }],
		['comment-2', { shareId: 'comment-2', ownerId: 'author-2', thingtime: ['comment'], targetId: 'post-1', acl: ['tt:inherit'] }],
		['post-1', post()]
	]);
	const canView = createCanViewHomeAttachmentTarget({
		getThings: async () => ({ findOne: async (filter: any) => docs.get(filter.shareId) || null } as any),
		getUsers: async () => ({ findOne: async () => null } as any)
	});
	const attachment = {
		shareId: 'attachment-1',
		ownerId: 'author-1',
		targetId: 'comment-1',
		attachmentPurpose: 'comment' as const
	};
	assert.equal(await canView(null, attachment), true);
	assert.equal(await canView(null, { ...attachment, ownerId: 'attacker' }), false);
	docs.set('comment-2', { ...docs.get('comment-2'), targetId: 'comment-1' });
	assert.equal(await canView(null, attachment), false);
});

test('message attachment authorization requires the exact live message and an active or pending chat membership', async () => {
	let memberState: string | null = 'active';
	const canView = createCanViewHomeAttachmentTarget({
		memberFilter: async (key) => thingUniqueKeyFilter('memberKey', key),
		getThings: async () =>
			({
				findOne: async (filter: any) => {
					if (filter.shareId === 'message-1') {
						return { shareId: 'message-1', ownerId: 'author-1', thingtime: ['chat-message'], targetId: 'chat-1', crystal: {} };
					}
					if (filter.thingtime === 'chat' && filter.shareId === 'chat-1') return { shareId: 'chat-1', crystal: {} };
					if (filter.thingtime === 'chat-member' && memberState && filter.ownerId === 'reader-1') {
						assert.deepEqual(filter.uniqueKeys, thingUniqueKeyFilter('memberKey', 'chat-1:reader-1').uniqueKeys);
						assert.equal(filter.targetId, 'chat-1');
						assert.deepEqual(filter['crystal.state'], { $in: ['active', 'pending'] });
						return { shareId: 'member-1', crystal: { state: memberState } };
					}
					return null;
				}
			} as any),
		getUsers: async () => ({ findOne: async () => null } as any)
	});
	const attachment = {
		shareId: 'attachment-1',
		ownerId: 'author-1',
		targetId: 'message-1',
		attachmentPurpose: 'message' as const
	};
	assert.equal(await canView({ id: 'reader-1' }, attachment), true);
	assert.equal(await canView(null, attachment), false);
	memberState = null;
	assert.equal(await canView({ id: 'reader-1' }, attachment), false);
});

test('custom emoji attachment authorization requires the exact emoji reference and community membership when scoped', async () => {
	let communityScoped = false;
	let member = true;
	const canView = createCanViewHomeAttachmentTarget({
		memberFilter: async (key) => thingUniqueKeyFilter('memberKey', key),
		getThings: async () =>
			({
				findOne: async (filter: any) => {
					if (filter.shareId === 'emoji-1') {
						return {
							shareId: 'emoji-1',
							ownerId: 'author-1',
							thingtime: ['custom-emoji'],
							targetId: communityScoped ? 'community-1' : null,
							emojiAttachmentId: 'attachment-1'
						};
					}
					if (filter.thingtime === 'community' && filter.shareId === 'community-1') return { shareId: 'community-1', crystal: {} };
					if (filter.thingtime === 'community-member' && member) {
						assert.deepEqual(filter.uniqueKeys, thingUniqueKeyFilter('memberKey', 'community-1:reader-1').uniqueKeys);
						assert.equal(filter.targetId, 'community-1');
						assert.equal(filter.ownerId, 'reader-1');
						return { shareId: 'community-member-1' };
					}
					return null;
				}
			} as any),
		getUsers: async () => ({ findOne: async () => null } as any)
	});
	const attachment = {
		shareId: 'attachment-1',
		ownerId: 'author-1',
		targetId: 'emoji-1',
		attachmentPurpose: 'emoji' as const
	};
	assert.equal(await canView({ id: 'reader-1' }, attachment), true);
	assert.equal(await canView(null, attachment), false);
	assert.equal(await canView({ id: 'reader-1' }, { ...attachment, shareId: 'stale' }), false);
	communityScoped = true;
	assert.equal(await canView({ id: 'reader-1' }, attachment), true);
	member = false;
	assert.equal(await canView({ id: 'reader-1' }, attachment), false);
});

test('post-purpose media binds to webpage targets too — authorized by the page ACL, filter-shape exact', async () => {
	let captured: any = null;
	let page: any = { shareId: 'page-1', ownerId: 'owner-1', thingtime: ['webpage'], targetId: null, acl: ['tt:all'] };
	const canView = createCanViewHomeAttachmentTarget({
		getThings: async () =>
			({
				findOne: async (filter: any) => {
					captured = filter;
					return page;
				}
			} as any),
		getUsers: async () => ({ findOne: async () => null } as any)
	});
	const attachment = { shareId: 'att-1', ownerId: 'owner-1', attachmentPurpose: 'post', targetId: 'page-1' } as any;
	// public page: anonymous viewer sees the media
	assert.equal(await canView(null, attachment), true);
	assert.deepEqual(captured.thingtime, { $in: ['post', 'webpage'] });
	// private page: only the owner does
	page = { ...page, acl: ['tt:user'] };
	assert.equal(await canView(null, attachment), false);
	assert.equal(await canView({ id: 'owner-1' } as any, attachment), true);
});


test('collected post content rechecks account/browser proof and the current link generation', async () => {
 const target: any = post({ acl: ['tt:hidden'], linkKey: 'collected-key' });
 const discovery = (id: string) => ({ shareId: foundPostId(id, target.shareId), ownerId: id, targetId: target.shareId, thingtime: ['post-discovery'], crystal: { linkKeyDigest: foundPostDigest('collected-key') } });
 const receipts = [discovery('reader'), discovery('anonymous-fixture')];
 const canRead = createCanViewHomeAttachmentTarget({ getThings: async () => ({ findOne: async (query: any) => query.shareId === target.shareId ? target : receipts.find(row => row.shareId === query.shareId) || null } as any) });
 const media = { shareId: 'video', ownerId: target.ownerId, targetId: target.shareId, attachmentPurpose: 'post' as const };
 assert.equal(await canRead({ id: 'reader' }, media), true);
 assert.equal(await canRead({ id: '', anonymousId: 'anonymous-fixture' }, media), true);
 assert.equal(await canRead(null, media), true);
 assert.equal(await canRead({ id: 'someone-else' }, media), true);
 assert.equal(await canRead({ id: 'reader', pat: { tokenId: 'pat', onlyCreatedThings: false } }, media), true);
 target.linkKey = 'rotated';
 assert.equal(await canRead({ id: 'reader' }, media), true);
 target.linkKey = 'collected-key'; target.acl = ['tt:user'];
 assert.equal(await canRead({ id: '', anonymousId: 'anonymous-fixture' }, media), false);
});

test('comment galleries inherit through media and remain private after root revocation', async () => {
 const docs = new Map<string, any>([
  ['reply', { shareId: 'reply', ownerId: 'author', thingtime: ['post', 'comment'], targetId: 'media', acl: ['tt:inherit'] }],
  ['media', { shareId: 'media', ownerId: 'root-owner', thingtime: ['attachment'], targetId: 'post-1', acl: ['tt:inherit'] }],
  ['post-1', post()]
 ]);
 const view = createCanViewHomeAttachmentTarget({ getThings: async () => ({ findOne: async (filter: any) => docs.get(filter.shareId) || null } as any) });
 const file = { shareId: 'file', ownerId: 'author', targetId: 'reply', attachmentPurpose: 'comment' as const };
 assert.equal(await view(null, file), true);
 docs.set('post-1', post({ acl: ['tt:user'] }));
 assert.equal(await view(null, file), false);
 assert.equal(await view({ id: 'owner-1' }, file), true);
 docs.set('media', { ...docs.get('media'), targetId: 'reply' });
 assert.equal(await view({ id: 'owner-1' }, file), false);
});

test('comment galleries on collected media load the discovery proof through the projected home lookup', async () => {
 const root: any = post({ acl: ['tt:hidden'], linkKey: 'collected-key' });
 const receipt = { shareId: foundPostId('anonymous-fixture', root.shareId), ownerId: 'anonymous-fixture', targetId: root.shareId, thingtime: ['post-discovery'], crystal: { linkKeyDigest: foundPostDigest('collected-key') } };
 const docs = new Map<string, any>([
  [root.shareId, root], [receipt.shareId, receipt],
  ['media', { shareId: 'media', ownerId: root.ownerId, thingtime: ['attachment'], targetId: root.shareId, acl: ['tt:inherit'] }],
  ['reply', { shareId: 'reply', ownerId: 'author', thingtime: ['post', 'comment'], targetId: 'media', acl: ['tt:inherit'] }]
 ]);
 const view = createCanViewHomeAttachmentTarget({ getThings: async () => ({ findOne: async (filter: any, options: any) => {
  const doc = docs.get(filter.shareId);
  if (doc === receipt) {
   assert.equal(options?.projection?.['crystal.linkKeyDigest'], 1, 'discovery digest must survive the database projection');
  }
  return doc || null;
 } } as any) });
 const file = { shareId: 'comment-file', ownerId: 'author', targetId: 'reply', attachmentPurpose: 'comment' as const };
 const viewer = { id: '', anonymousId: 'anonymous-fixture' };
 assert.equal(await view(viewer, file), true);
 assert.equal(await view({ id: '', anonymousId: 'unrelated-browser' }, file), true);
 assert.equal(await view({ id: '', anonymousId: 'anonymous-fixture', pat: { tokenId: 'token', onlyCreatedThings: false, visibility: 'public' } }, file), false);
 root.linkKey = 'rotated';
 assert.equal(await view(viewer, file), true);
});

test('shared file bytes follow the live audience and current binding only', async () => {
  const { attachmentContentVersion } = await import('./contentFingerprint');
  const attachment = { shareId: 'video', ownerId: 'owner-1', targetId: 'file-1', attachmentPurpose: 'file' as const,
    objectKey: 'object', objectVersionId: 'v1' };
  const content = { attachmentId: 'video', version: attachmentContentVersion('video', 'object', 'v1') };
  const file = { ...post(), shareId: 'file-1', thingtime: ['file'], crystal: { trashed: false, content } };
  const read = createCanViewHomeAttachmentTarget({ getThings: async () => ({ findOne: async () => file } as any) });
  for (const audience of ['tt:all', 'tt:hidden']) {
    file.acl = [audience];
    assert.equal(await read(null, attachment), true);
    assert.equal(await read(null, { ...attachment, ownerId: 'other' }), false);
    assert.equal(await read(null, { ...attachment, objectVersionId: 'old' }), false);
    assert.equal(await read(null, { ...attachment, shareId: 'previous' }), false);
    file.crystal.trashed = true;
    assert.equal(await read(null, attachment), false);
    file.crystal.trashed = false;
    file.acl = ['tt:user'];
    assert.equal(await read(null, attachment), false);
  }
});
