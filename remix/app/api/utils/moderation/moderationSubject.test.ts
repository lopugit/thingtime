import assert from 'node:assert/strict';
import test from 'node:test';

import { moderationFlagShareId, MODERATION_FLAG_THINGTIME } from './analyzeAttachment';
import {
	MODERATION_HIDDEN_LABEL,
	MODERATION_LINEAGE_NODES,
	MODERATION_RELATED_BATCH,
	readModerationSubjectFrom,
	type ModerationChildKind,
	type ModerationSubjectDoc,
	type ModerationSubjectStore
} from './moderationSubject';

const AT = new Date('2026-12-01T00:00:00.000Z');

const flagFor = (targetId: string, targetKind: 'attachment' | 'text' = 'attachment', status = 'nsfw') => ({
	shareId: moderationFlagShareId(targetId),
	thingtime: [MODERATION_FLAG_THINGTIME],
	targetId,
	crystal: { targetKind, status, categories: ['violence'], reason: 'flagged', provider: 'openai', attachmentOwnerId: 'owner-1', attachmentName: 'photo.png' },
	createdAt: AT
});

// In-memory store mirroring the Mongo adapter's contract: exact id lookups,
// children by (targetId, kind) in createdAt order, flags keyed by target.
// `hidden` lists the ids moderatorVisibility would refuse (not public or
// link-shared); the canonical rule itself is covered in moderatorVisibility.test.ts.
const memoryStore = (docs: ModerationSubjectDoc[], flags: any[], users: Record<string, string> = {}, hidden: string[] = []) => {
	const calls = { findThing: 0 };
	const byId = new Map(docs.map((doc) => [String(doc.shareId), doc]));
	const kinds = (doc: ModerationSubjectDoc) => (Array.isArray(doc.thingtime) ? doc.thingtime : [doc.thingtime]);
	const childrenOf = (targetId: string, kind: ModerationChildKind) =>
		docs.filter((doc) => doc.targetId === targetId && kinds(doc).includes(kind) && (kind !== 'attachment' || doc.attachmentState === 'ready'));
	const store: ModerationSubjectStore = {
		findFlag: async (targetId) => flags.find((flag) => flag.targetId === targetId) ?? null,
		findThing: async (id) => {
			calls.findThing += 1;
			return byId.get(id) ?? null;
		},
		flaggedTargets: async (ids) => new Set(flags.map((flag) => flag.targetId).filter((id) => ids.includes(id))),
		children: async (targetId, kind, limit) => childrenOf(targetId, kind).slice(0, limit),
		countChildren: async (targetId, kind) => childrenOf(targetId, kind).length,
		fileWrappers: async (ownerId, attachmentId) => ({
			docs: docs.filter((doc) => kinds(doc).includes('file') && doc.ownerId === ownerId && doc.crystal?.content?.attachmentId === attachmentId),
			complete: true
		}),
		usernames: async (ids) => new Map(ids.filter((id) => users[id]).map((id) => [id, users[id]])),
		moderatorVisible: async (ids) => new Set(ids.filter((id) => !hidden.includes(id)))
	};
	return { store, calls };
};

const thing = (shareId: string, thingtime: string[], extra: Partial<ModerationSubjectDoc> = {}): ModerationSubjectDoc => ({
	shareId,
	thingtime,
	ownerId: 'owner-1',
	acl: ['tt:owner', 'tt:all', 'tt:link:secret-key'],
	createdAt: AT,
	updatedAt: AT,
	...extra
});

test('readModerationSubject refuses ids that are malformed or not flagged', async () => {
	const { store } = memoryStore([thing('post-1', ['post'], { crystal: { text: 'hello' } })], []);
	assert.deepEqual(await readModerationSubjectFrom(store, '$where'), { ok: false, status: 400, error: 'subject must be a Thing id' });
	assert.deepEqual(await readModerationSubjectFrom(store, 'post-1'), { ok: false, status: 404, error: 'No moderation flag for this Thing' });
});

test('a flagged image shows where it is used and the other media and comments on its post', async () => {
	const docs = [
		thing('folder-1', ['folder'], { crystal: { name: 'Holiday' } }),
		thing('post-1', ['post'], { folderId: 'folder-1', crystal: { text: '   Look   at\nthis    trip  ' }, moderation: { status: 'clear' } }),
		thing('image-1', ['attachment'], {
			targetId: 'post-1',
			acl: ['tt:inherit'],
			attachmentState: 'ready',
			attachmentPurpose: 'post',
			crystal: { name: 'photo.png', contentType: 'image/png', mediaKind: 'image', size: 1200, description: 'a photo' },
			moderation: { status: 'nsfw' }
		}),
		thing('image-2', ['attachment'], { targetId: 'post-1', acl: ['tt:inherit'], attachmentState: 'ready', crystal: { name: 'second.png' }, moderation: { status: 'blocked' } }),
		thing('image-draft', ['attachment'], { targetId: 'post-1', attachmentState: 'pending', crystal: { name: 'draft.png' } }),
		thing('comment-1', ['comment'], { targetId: 'post-1', ownerId: 'other-1', acl: ['tt:inherit'], crystal: { text: 'nice' } }),
		thing('media-comment', ['comment'], { targetId: 'image-1', ownerId: 'other-1', crystal: { text: 'about the photo' } }),
		thing('file-1', ['file'], { crystal: { name: 'photo.png', content: { attachmentId: 'image-1' } } })
	];
	const { store } = memoryStore(docs, [flagFor('image-1'), flagFor('image-2', 'attachment', 'blocked')], { 'owner-1': 'alex', 'other-1': 'sam' });
	const result = await readModerationSubjectFrom(store, 'image-1');
	assert.equal(result.ok, true);
	if (!result.ok) return;
	const { subject } = result;
	assert.equal(subject.flag.attachmentId, 'image-1');
	assert.equal(subject.thing?.label, 'photo.png');
	assert.equal(subject.thing?.ownerUsername, 'alex');
	// Media carries ["tt:inherit"]: its effective audience is its post's.
	assert.equal(subject.thing?.audience, 'public');
	assert.equal(subject.thing?.audienceInherited, true);
	assert.equal(subject.thing?.moderationStatus, 'nsfw');
	assert.equal(subject.thing?.text, null);
	assert.deepEqual(subject.thing?.attachment, {
		name: 'photo.png',
		title: null,
		description: 'a photo',
		contentType: 'image/png',
		mediaKind: 'image',
		size: 1200,
		purpose: 'post',
		profileSlot: null,
		linked: false
	});

	assert.deepEqual(
		subject.usedIn.map((usage) => [usage.id, usage.relation, usage.depth, usage.label]),
		[
			['post-1', 'target', 1, 'Look at this trip'],
			['folder-1', 'folder', 2, 'Holiday'],
			['file-1', 'file', 1, 'photo.png']
		]
	);
	assert.equal(subject.usedInComplete, true);

	assert.deepEqual(
		subject.related.map((group) => [group.contextId, group.kind, group.total, group.items.map((item) => item.id)]),
		[
			['image-1', 'comment', 1, ['media-comment']],
			['post-1', 'attachment', 1, ['image-2']],
			['post-1', 'comment', 1, ['comment-1']]
		]
	);
	const sibling = subject.related[1].items[0];
	assert.equal(sibling.flagged, true);
	assert.equal(sibling.moderationStatus, 'blocked');
	assert.equal(subject.related[2].items[0].ownerUsername, 'sam');
	assert.equal(subject.related[2].items[0].audience, 'public');
	assert.equal(subject.related[2].items[0].audienceInherited, true);
	assert.equal(subject.usedIn[0].audienceInherited, false);

	// Summaries carry a coarse audience only; ACL entries and link keys stay on the server.
	const serialized = JSON.stringify(subject);
	assert.equal(serialized.includes('tt:link'), false);
	assert.equal(serialized.includes('"acl"'), false);
	assert.equal(serialized.includes('secret-key'), false);
});

test('a flagged comment returns its full text, its thread and its replies', async () => {
	const longText = `start ${'x'.repeat(900)} end`;
	const docs = [
		thing('post-1', ['post'], { crystal: { text: 'root post' } }),
		thing('comment-1', ['comment'], { targetId: 'post-1', crystal: { text: 'parent comment' } }),
		thing('comment-2', ['comment'], { targetId: 'comment-1', crystal: { text: longText }, moderation: { status: 'nsfw' } }),
		...Array.from({ length: MODERATION_RELATED_BATCH + 5 }, (_, index) =>
			thing(`reply-${String(index).padStart(2, '0')}`, ['comment'], { targetId: 'comment-2', crystal: { text: `reply ${index}` } })
		),
		thing('share-1', ['share'], { targetId: 'comment-2', crystal: { text: '' } })
	];
	const { store } = memoryStore(docs, [flagFor('comment-2', 'text')]);
	const result = await readModerationSubjectFrom(store, 'comment-2');
	assert.equal(result.ok, true);
	if (!result.ok) return;
	assert.equal(result.subject.thing?.text, longText);
	assert.equal(result.subject.thing?.attachment, null);
	assert.ok(result.subject.thing!.label.length <= 160);
	assert.ok(result.subject.thing!.label.endsWith('…'));
	assert.deepEqual(
		result.subject.usedIn.map((usage) => [usage.id, usage.depth]),
		[
			['comment-1', 1],
			['post-1', 2]
		]
	);
	const replies = result.subject.related.find((group) => group.kind === 'comment')!;
	assert.equal(replies.total, MODERATION_RELATED_BATCH + 5);
	assert.equal(replies.items.length, MODERATION_RELATED_BATCH);
	assert.equal(result.subject.related.find((group) => group.kind === 'share')?.items[0].label, 'Untitled share');
});

test('lineage cycles terminate and long chains report an incomplete scan', async () => {
	const cyclic = [
		thing('a', ['comment'], { targetId: 'b', crystal: { text: 'a' } }),
		thing('b', ['comment'], { targetId: 'c', crystal: { text: 'b' } }),
		thing('c', ['comment'], { targetId: 'a', crystal: { text: 'c' } })
	];
	const cycle = await readModerationSubjectFrom(memoryStore(cyclic, [flagFor('a', 'text')]).store, 'a');
	assert.equal(cycle.ok, true);
	if (cycle.ok) {
		assert.deepEqual(cycle.subject.usedIn.map((usage) => usage.id), ['b', 'c']);
		assert.equal(cycle.subject.usedInComplete, true);
	}

	const chain = Array.from({ length: MODERATION_LINEAGE_NODES + 10 }, (_, index) =>
		thing(`n${index}`, ['comment'], { targetId: `n${index + 1}`, crystal: { text: `node ${index}` } })
	);
	const { store, calls } = memoryStore(chain, [flagFor('n0', 'text')]);
	const long = await readModerationSubjectFrom(store, 'n0');
	assert.equal(long.ok, true);
	if (long.ok) {
		assert.equal(long.subject.usedIn.length, MODERATION_LINEAGE_NODES);
		assert.equal(long.subject.usedInComplete, false);
	}
	assert.ok(calls.findThing <= MODERATION_LINEAGE_NODES + 1);
});

test('a flag whose Thing was deleted still opens, without a Thing', async () => {
	const result = await readModerationSubjectFrom(memoryStore([], [flagFor('gone-1', 'text')]).store, 'gone-1');
	assert.deepEqual(result, {
		ok: true,
		subject: { flag: result.ok ? result.subject.flag : null, thing: null, usedIn: [], usedInComplete: true, related: [] }
	});
	assert.equal(result.ok && result.subject.flag.targetKind, 'text');
	// Its audience can no longer be checked, so the stored evidence stays withheld.
	assert.equal(result.ok && result.subject.flag.contentHidden, true);
	assert.equal(result.ok && result.subject.flag.attachmentName, '');
	assert.equal(result.ok && result.subject.flag.excerpt, null);
});

test('moderators get no content from Things that are not public or shared by link', async () => {
	const docs = [
		thing('post-1', ['post'], { acl: ['tt:owner'], crystal: { text: 'my private trip' } }),
		thing('image-1', ['attachment'], {
			targetId: 'post-1',
			acl: ['tt:inherit'],
			attachmentState: 'ready',
			attachmentPurpose: 'post',
			crystal: { name: 'private.png', title: 'Private title', description: 'private words', contentType: 'image/png', mediaKind: 'image', size: 10 },
			moderation: { status: 'blocked' }
		}),
		thing('image-2', ['attachment'], { targetId: 'post-1', acl: ['tt:inherit'], attachmentState: 'ready', crystal: { name: 'other-private.png' } }),
		thing('comment-1', ['comment'], { targetId: 'post-1', acl: ['tt:inherit'], crystal: { text: 'private reply' } })
	];
	const flag = { ...flagFor('image-1'), crystal: { ...flagFor('image-1').crystal, attachmentName: 'private.png', excerpt: 'private words' } };
	const { store } = memoryStore(docs, [flag], { 'owner-1': 'alex' }, ['post-1', 'image-1', 'image-2', 'comment-1']);
	const result = await readModerationSubjectFrom(store, 'image-1');
	assert.ok(result.ok);
	const { subject } = result;
	assert.deepEqual(
		{ name: subject.flag.attachmentName, excerpt: subject.flag.excerpt, hidden: subject.flag.contentHidden, status: subject.flag.status },
		{ name: '', excerpt: null, hidden: true, status: 'nsfw' }
	);
	assert.equal(subject.thing?.contentHidden, true);
	assert.equal(subject.thing?.label, MODERATION_HIDDEN_LABEL);
	assert.deepEqual(
		{ name: subject.thing?.attachment?.name, title: subject.thing?.attachment?.title, description: subject.thing?.attachment?.description, mediaKind: subject.thing?.attachment?.mediaKind },
		{ name: '', title: null, description: null, mediaKind: 'image' }
	);
	// Kind, owner, audience and verdict stay visible so the flag can be judged.
	assert.deepEqual(
		{ owner: subject.thing?.ownerUsername, audience: subject.thing?.audience, status: subject.thing?.moderationStatus },
		{ owner: 'alex', audience: 'private', status: 'blocked' }
	);
	const everyRow = [...subject.usedIn, ...subject.related.flatMap((group) => group.items)];
	assert.ok(everyRow.length >= 3);
	for (const row of everyRow) {
		assert.equal(row.contentHidden, true, row.id);
		assert.equal(row.label, MODERATION_HIDDEN_LABEL, row.id);
	}
	const serialized = JSON.stringify(subject);
	for (const secret of ['my private trip', 'private.png', 'Private title', 'private words', 'other-private.png', 'private reply']) {
		assert.equal(serialized.includes(secret), false, secret);
	}
});

test('a text flag on a link-shared post keeps its excerpt', async () => {
	const docs = [thing('post-1', ['post'], { acl: ['tt:hidden', 'tt:user'], crystal: { text: 'shared by link' } })];
	const flag = { ...flagFor('post-1', 'text'), crystal: { ...flagFor('post-1', 'text').crystal, excerpt: 'shared by link' } };
	const result = await readModerationSubjectFrom(memoryStore(docs, [flag]).store, 'post-1');
	assert.ok(result.ok);
	assert.equal(result.subject.flag.excerpt, 'shared by link');
	assert.equal(result.subject.flag.contentHidden, false);
	assert.equal(result.subject.thing?.text, 'shared by link');
	assert.equal(result.subject.thing?.audience, 'hidden');
});

test('inherited audiences resolve through the target chain and stay unknown when the target is gone', async () => {
	const docs = [
		thing('post-private', ['post'], { acl: ['tt:owner'], crystal: { text: 'only me' } }),
		thing('comment-a', ['comment'], { targetId: 'post-private', acl: ['tt:inherit'], crystal: { text: 'first' } }),
		thing('reply-b', ['comment'], { targetId: 'comment-a', acl: ['tt:inherit'], crystal: { text: 'reply' } }),
		thing('orphan', ['attachment'], { targetId: 'deleted-post', acl: ['tt:inherit'], crystal: { name: 'orphan.png' } })
	];
	const { store } = memoryStore(docs, [flagFor('reply-b', 'text'), flagFor('orphan')]);
	const reply = await readModerationSubjectFrom(store, 'reply-b');
	assert.equal(reply.ok && reply.subject.thing?.audience, 'private');
	assert.equal(reply.ok && reply.subject.thing?.audienceInherited, true);
	const orphan = await readModerationSubjectFrom(store, 'orphan');
	assert.equal(orphan.ok && orphan.subject.thing?.audience, null);
	assert.equal(orphan.ok && orphan.subject.thing?.audienceInherited, true);
});
