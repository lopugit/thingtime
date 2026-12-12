import assert from 'node:assert/strict';
import test from 'node:test';

import type { ThingDoc } from '../things/things';
import { linkHolderCanSee } from './moderatorVisibility';

// The owner's rule: moderators see public and anyone-with-the-link content
// only. These run the canonical canView/canViewInherited checks, so a change
// to an audience's meaning shows up here.
const doc = (shareId: string, thingtime: string[], acl: string[], extra: Record<string, unknown> = {}): ThingDoc =>
	({ shareId, thingtime, ownerId: 'owner-1', acl, crystal: {}, ...extra }) as unknown as ThingDoc;

const visibleIn = (docs: ThingDoc[]) => {
	const byId = new Map(docs.map((entry) => [entry.shareId, entry]));
	return (id: string) => linkHolderCanSee(byId.get(id)!, async (shareId) => byId.get(shareId) ?? null);
};

test('public and link-shared Things are visible; private, friends, family and custom are not', async () => {
	const can = visibleIn([
		doc('public', ['post'], ['tt:all']),
		doc('link', ['post'], ['tt:hidden', 'tt:user']),
		doc('private', ['post'], ['tt:user']),
		doc('friends', ['post'], ['-tt:all', 'tt:userFriends', 'tt:user']),
		doc('family', ['post'], ['-tt:all', 'tt:userFamily', 'tt:user']),
		doc('custom', ['post'], ['tt:custom', 'tt:user', 'tt:user/bob']),
		doc('custom-link', ['post'], ['tt:custom', 'tt:hidden', 'tt:user', 'tt:user/bob'])
	]);
	assert.equal(await can('public'), true);
	assert.equal(await can('link'), true);
	assert.equal(await can('private'), false);
	assert.equal(await can('friends'), false);
	assert.equal(await can('family'), false);
	assert.equal(await can('custom'), false);
	// A custom audience with a link-shared baseline is readable by anyone with the link.
	assert.equal(await can('custom-link'), true);
});

test('the verdict under review never hides a Thing from moderators', async () => {
	const can = visibleIn([
		doc('blocked-post', ['post'], ['tt:all'], { moderation: { status: 'blocked' } }),
		doc('pending-post', ['post'], ['tt:hidden', 'tt:user'], { moderation: { status: 'pending' } }),
		doc('blocked-private', ['post'], ['tt:user'], { moderation: { status: 'blocked' } })
	]);
	assert.equal(await can('blocked-post'), true);
	assert.equal(await can('pending-post'), true);
	assert.equal(await can('blocked-private'), false);
});

test('attached media and comments are judged by the Thing they inherit from', async () => {
	const can = visibleIn([
		doc('public-post', ['post'], ['tt:all']),
		doc('link-post', ['post'], ['tt:hidden', 'tt:user']),
		doc('private-post', ['post'], ['tt:user']),
		doc('blocked-on-public', ['attachment'], ['tt:inherit'], { targetId: 'public-post', moderation: { status: 'blocked' } }),
		doc('on-link', ['attachment'], ['tt:inherit'], { targetId: 'link-post', moderation: { status: 'nsfw' } }),
		doc('on-private', ['attachment'], ['tt:inherit'], { targetId: 'private-post', moderation: { status: 'blocked' } }),
		doc('comment-link', ['comment'], ['tt:inherit'], { targetId: 'link-post' }),
		doc('reply-link', ['comment'], ['tt:inherit'], { targetId: 'comment-link' }),
		doc('comment-private', ['comment'], ['tt:inherit'], { targetId: 'private-post' }),
		doc('reply-private', ['comment'], ['tt:inherit'], { targetId: 'comment-private' }),
		doc('orphan', ['attachment'], ['tt:inherit'], { targetId: 'deleted-post' })
	]);
	assert.equal(await can('blocked-on-public'), true);
	assert.equal(await can('on-link'), true);
	assert.equal(await can('on-private'), false);
	assert.equal(await can('reply-link'), true);
	assert.equal(await can('reply-private'), false);
	// A broken chain cannot prove an audience, so it stays hidden.
	assert.equal(await can('orphan'), false);
});

test('private subspaces and protected kinds stay hidden even with a public ACL', async () => {
	const can = visibleIn([
		doc('subspace-post', ['post'], ['tt:all'], { subspacePrivate: true, crystal: { subspaceId: 'space-1' } }),
		doc('mail', ['mail-message'], ['tt:all'])
	]);
	assert.equal(await can('subspace-post'), false);
	assert.equal(await can('mail'), false);
});
