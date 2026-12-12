import assert from 'node:assert/strict';
import test from 'node:test';

import type { ModerationSubject, ModerationThingSummary } from '~/api/utils/moderation/moderationSubject';
import { settingsDocumentBlocks } from '~/components/Settings/settingsDocument';
import { MODERATION_SUBJECT_BLOCKS } from './moderationSubjectBlocks';
import { MODERATION_HIDDEN_LABEL } from '~/api/utils/moderation/moderationSubject';
import {
	canonicalThingHref,
	MODERATION_PREVIEW_UNAVAILABLE,
	moderationAudienceLabel,
	moderationHiddenNote,
	moderationReviewScope,
	relatedGroupHeading,
	usageRelationLabel
} from './moderationSubjectCore';

const summary = (id: string, kinds: string[], extra: Partial<ModerationThingSummary> = {}): ModerationThingSummary => ({
	id,
	kinds,
	label: id,
	ownerId: 'owner-123456789',
	ownerUsername: null,
	audience: 'private',
	audienceInherited: false,
	moderationStatus: null,
	flagged: false,
	contentHidden: false,
	createdAt: null,
	...extra
});

const flag = {
	id: 'modflag-image-1',
	attachmentId: 'image-1',
	targetKind: 'attachment' as const,
	excerpt: null,
	status: 'nsfw',
	categories: ['violence'],
	reason: 'OpenAI flagged: violence (0.6).',
	provider: 'openai',
	model: null,
	attachmentOwnerId: 'owner-123456789',
	attachmentName: 'photo.png',
	attachmentPurpose: 'post',
	contentHidden: false,
	reviewedBy: null,
	reviewedAt: null,
	createdAt: null,
	updatedAt: null
};

const imageSubject: ModerationSubject = {
	flag,
	thing: {
		...summary('image-1', ['attachment'], { ownerUsername: 'alex', audience: 'public', audienceInherited: true, moderationStatus: 'nsfw', flagged: true, label: 'photo.png' }),
		updatedAt: null,
		text: null,
		attachment: { name: 'photo.png', title: null, description: 'desc', contentType: 'image/png', mediaKind: 'image', size: 10, purpose: 'post', profileSlot: null, linked: false }
	},
	usedIn: [
		{ ...summary('post-1', ['post'], { label: 'Look at this' }), relation: 'target', depth: 1 },
		{ ...summary('folder 1', ['folder'], { label: 'Holiday' }), relation: 'folder', depth: 2 },
		{ ...summary('data-1', ['note'], { label: 'Note' }), relation: 'parent', depth: 3 }
	],
	usedInComplete: false,
	related: [
		{ kind: 'attachment', contextId: 'post-1', total: 25, items: [summary('image-2', ['attachment'], { flagged: true, moderationStatus: 'blocked' })] },
		{ kind: 'comment', contextId: 'image-1', total: 1, items: [summary('comment-1', ['comment'])] }
	]
};

test('each kind links to the page it already has', () => {
	assert.equal(canonicalThingHref({ id: 'image-1', kinds: ['attachment'] }), '/media/image-1');
	assert.equal(canonicalThingHref({ id: 'post-1', kinds: ['post'] }), '/post/post-1');
	assert.equal(canonicalThingHref({ id: 'comment-1', kinds: ['comment'] }), '/post/comment-1');
	assert.equal(canonicalThingHref({ id: 'folder 1', kinds: ['folder'] }), '/things?folder=folder%201');
	assert.equal(canonicalThingHref({ id: 'share-1', kinds: ['share'] }), '/thing/share-1');
});

test('the review scope links the Thing, where it is used and flagged relatives', () => {
	const scope = moderationReviewScope(imageSubject, { busy: false, notice: '' });
	assert.equal(scope.review.hasThing, true);
	assert.equal(scope.review.actionsDisabled, false);
	assert.equal(scope.subject.title, 'photo.png');
	assert.equal(scope.subject.eyebrow, 'Media · image/png · for post');
	assert.equal(scope.subject.meta, 'Media · @alex · Public (from the Thing it’s attached to) · moderation nsfw · flagged');
	assert.match(scope.subject.verdict, /^Flag: NSFW · violence · OpenAI flagged: violence \(0\.6\)\. · by openai · not reviewed yet$/);
	assert.equal(scope.subject.hasImage, true);
	assert.equal(scope.subject.previewUrl, '/api/v1/attachments/content?id=image-1');
	assert.equal(scope.subject.pageHref, '/media/image-1');
	assert.equal(scope.subject.pageLabel, 'Open media page');
	assert.equal(scope.subject.hasPage, true);
	assert.equal(scope.subject.thingHref, '/thing/image-1');

	assert.deepEqual(
		scope.usedIn.items.map((item) => [item.relationLabel, item.href, item.thingHref, item.hasPage, item.hasReview]),
		[
			['Used in', '/post/post-1', '/thing/post-1', true, false],
			['In folder · 1 level up', '/things?folder=folder%201', '/thing/folder%201', true, false],
			['Parent · 2 levels up', '/thing/data-1', '/thing/data-1', false, false]
		]
	);
	assert.match(scope.usedIn.summary, /stopped before/);

	const [media, comments] = scope.related.groups;
	assert.equal(media.heading, 'Other media on the Thing it’s used in · 25');
	assert.equal(media.more, 'Showing 1 of 25. Open the Thing page for the rest.');
	assert.equal(media.items[0].reviewHref, '/admin/moderation/image-2');
	assert.equal(media.items[0].hasReview, true);
	assert.equal(comments.heading, 'Comments on this Thing · 1');
	assert.equal(comments.more, '');
	assert.equal(scope.related.count, '26');
	assert.equal(media.items[0].meta, 'Media · owner owner-12… · Private · moderation blocked · flagged');
});

test('a deleted Thing keeps its flag and the review actions; a cold load shows nothing yet', () => {
	const gone = moderationReviewScope({ flag: { ...flag, targetKind: 'text', excerpt: 'some words' }, thing: null, usedIn: [], usedInComplete: true, related: [] }, { busy: false, notice: '' });
	assert.equal(gone.review.missing, true);
	assert.equal(gone.review.hasFlag, true);
	assert.equal(gone.review.actionsDisabled, false);
	assert.equal(gone.subject.title, 'some words');
	assert.equal(gone.subject.eyebrow, 'Text · no longer exists');
	assert.equal(gone.subject.hasRaw, false);
	assert.equal(gone.review.hasThing, false);
	assert.equal(gone.usedIn.empty, 'Unknown: the Thing no longer exists.');
	assert.equal(gone.related.empty, 'Unknown: the Thing no longer exists.');

	const cold = moderationReviewScope(null, { busy: true, notice: '' });
	assert.equal(cold.review.hasFlag, false);
	assert.equal(cold.review.actionsDisabled, true);
	assert.equal(cold.usedIn.empty, '');
	assert.equal(cold.related.empty, '');
});

test('relation labels and group headings read naturally', () => {
	assert.equal(usageRelationLabel({ relation: 'target', depth: 2 }), 'Inside · 1 level up');
	assert.equal(usageRelationLabel({ relation: 'file', depth: 1 }), 'File in the owner’s library');
	assert.equal(relatedGroupHeading({ kind: 'share', contextId: 'x', total: 3 }, 'x'), 'Shares on this Thing · 3');
});

test('attached Things describe the audience they inherit', () => {
	assert.equal(moderationAudienceLabel({ audience: 'friends', audienceInherited: false }), 'Friends');
	assert.equal(moderationAudienceLabel({ audience: 'public', audienceInherited: true }), 'Public (from the Thing it’s attached to)');
	assert.equal(moderationAudienceLabel({ audience: null, audienceInherited: true }), 'audience follows the Thing it’s attached to');
});

test('the default review layout passes the settings-document sanitizer the page mounts it with', () => {
	// SettingsDocumentHost validates the default document on mount; a duplicate
	// block id or a non-intrinsic block would crash the review page.
	assert.doesNotThrow(() => settingsDocumentBlocks(MODERATION_SUBJECT_BLOCKS));
	const ids: string[] = [];
	const visit = (blocks: any[] = []) => blocks.forEach((block) => { ids.push(block.id); visit(block.children); visit(block.else); visit(block.empty); });
	visit(MODERATION_SUBJECT_BLOCKS);
	assert.equal(new Set(ids).size, ids.length);
});

test('an evidence preview the admin cannot load is explained instead of shown broken', () => {
	const loaded = moderationReviewScope(imageSubject, { busy: false, notice: '' });
	assert.equal(loaded.subject.hasImage, true);
	assert.equal(loaded.subject.hasPreviewNote, false);
	const failed = moderationReviewScope(imageSubject, { busy: false, notice: '', previewUnavailable: true });
	assert.equal(failed.subject.hasImage, false);
	assert.equal(failed.subject.hasRaw, false);
	assert.equal(failed.subject.hasPreviewNote, true);
	assert.equal(failed.subject.previewNote, MODERATION_PREVIEW_UNAVAILABLE);
});

test('content moderators may not see is explained, never requested', () => {
	const hiddenSubject: ModerationSubject = {
		...imageSubject,
		flag: { ...flag, attachmentName: '', contentHidden: true },
		thing: {
			...imageSubject.thing!,
			label: MODERATION_HIDDEN_LABEL,
			audience: 'private',
			audienceInherited: true,
			contentHidden: true,
			attachment: { ...imageSubject.thing!.attachment!, name: '', description: null }
		},
		related: [{ kind: 'comment', contextId: 'image-1', total: 1, items: [summary('comment-1', ['comment'], { label: MODERATION_HIDDEN_LABEL, contentHidden: true })] }]
	};
	const scope = moderationReviewScope(hiddenSubject, { busy: false, notice: '' });
	assert.equal(scope.subject.title, MODERATION_HIDDEN_LABEL);
	assert.equal(scope.subject.previewUrl, '');
	assert.equal(scope.subject.hasImage, false);
	assert.equal(scope.subject.hasRaw, false);
	assert.equal(scope.subject.hasPreviewNote, true);
	assert.equal(
		scope.subject.previewNote,
		'Moderators only see public and link-shared content. Its audience is Private (from the Thing it’s attached to), so its content stays private: judge it from the flag details above.'
	);
	assert.match(scope.subject.meta, /content hidden/);
	assert.match(scope.related.groups[0].items[0].meta, /content hidden/);
	// The review actions stay available: the verdict can still be overridden.
	assert.equal(scope.review.actionsDisabled, false);
	assert.equal(moderationHiddenNote({ audience: null, audienceInherited: true }).includes('can’t be confirmed'), true);
});
