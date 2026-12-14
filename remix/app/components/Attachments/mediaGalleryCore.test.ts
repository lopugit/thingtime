import assert from 'node:assert/strict';
import test from 'node:test';
import { galleryDeeplinkPosition, galleryRedirectPath, gallerySharePath, mediaPageLink, withGalleryDeeplink } from './mediaGalleryCore';
import { attachmentCountLimit } from '../../schemas/attachmentLimits';
import { planAttachmentReorder, planAttachmentSync } from '../../api/utils/attachments/attachmentCore';

test('large post and comment galleries preserve every id and reject duplicates during reorder and edit', () => {
	const ids = Array.from({ length: 80 }, (_, i) => `media-${i}`);
	const requested = [...ids].reverse();
	assert.deepEqual(planAttachmentReorder(requested, ids, attachmentCountLimit()), { ok: true, orderedIds: requested });
	assert.equal(planAttachmentSync([...requested, 'new-video'], ids, [], attachmentCountLimit()).ok, true);
	assert.equal(planAttachmentSync([...requested, ids[0]], ids, [], attachmentCountLimit()).ok, false);
	assert.equal(planAttachmentSync(requested, ids, [], attachmentCountLimit('comment')).ok, true);
	assert.equal(planAttachmentSync([...requested, ids[0]], ids, [], attachmentCountLimit('comment')).ok, false);
});

test('media permalinks omit legacy secret keys and preserve composition context', () => {
	assert.equal(mediaPageLink('video-1', '/api/v1/attachments/content?id=video-1'), '/media/video-1');
	assert.equal(
		mediaPageLink('video-1', '/api/v1/attachments/content?id=video-1&key=secret&sharedRoot=post-1&download=true'),
		'/media/video-1?sharedRoot=post-1'
	);
	assert.equal(mediaPageLink('video-1', '/api/v1/attachments/content?id=video-1&key=secret'), '/media/video-1');
	assert.equal(mediaPageLink('video-1', 'https://storage.example/video.mp4?key=private'), '/media/video-1');
	assert.equal(mediaPageLink('video-1', '/api/v1/attachments/content?id=other&key=private'), '/media/video-1');
});

test('gallery deeplinks name a Thing and a 1-based image, implied on the Thing\'s own post page', () => {
	assert.equal(galleryDeeplinkPosition('/feed?gallery=post-1&image=3', 'post-1'), 2);
	assert.equal(galleryDeeplinkPosition('/feed?gallery=post-1&image=3', 'post-2'), null);
	assert.equal(galleryDeeplinkPosition('/post/post-1?image=1', 'post-1'), 0);
	assert.equal(galleryDeeplinkPosition('/post/post-1/?image=64', 'post-1'), 63);
	assert.equal(galleryDeeplinkPosition('/post/post%3A1?image=2', 'post:1'), 1);
	// a comment shown on its parent's page needs the explicit gallery
	assert.equal(galleryDeeplinkPosition('/post/post-1?image=2', 'comment-1'), null);
	assert.equal(galleryDeeplinkPosition('/post/post-1?gallery=comment-1&image=2', 'comment-1'), 1);
	assert.equal(galleryDeeplinkPosition('/post/post-1?gallery=comment-1&image=2', 'post-1'), null);
	assert.equal(galleryDeeplinkPosition('/feed?image=2', 'post-1'), null);
	for (const image of ['0', '-1', '1.5', 'abc', '', '1e3', '9999999999']) {
		assert.equal(galleryDeeplinkPosition(`/post/post-1?image=${image}`, 'post-1'), null, image);
	}
});

test('gallery deeplinks round-trip and only clear the gallery they name', () => {
	assert.equal(withGalleryDeeplink('/feed?tab=new#top', 'post-1', 2), '/feed?tab=new&gallery=post-1&image=3#top');
	assert.equal(withGalleryDeeplink('/feed?gallery=post-1&image=3', 'post-1', 0), '/feed?gallery=post-1&image=1');
	assert.equal(withGalleryDeeplink('/post/post-1?key=k', 'post-1', 4), '/post/post-1?key=k&image=5');
	assert.equal(withGalleryDeeplink('/post/post-1?gallery=post-1&image=2', 'post-1', 1), '/post/post-1?image=2');
	assert.equal(withGalleryDeeplink('/post/post-1', 'comment-1', 0), '/post/post-1?gallery=comment-1&image=1');
	assert.equal(withGalleryDeeplink('/feed?tab=new&gallery=post-1&image=3', 'post-1', null), '/feed?tab=new');
	assert.equal(withGalleryDeeplink('/post/post-1?key=k&image=5', 'post-1', null), '/post/post-1?key=k');
	assert.equal(withGalleryDeeplink('/feed?gallery=post-2&image=3', 'post-1', null), '/feed?gallery=post-2&image=3');
	for (const position of [0, 7, 63]) {
		assert.equal(galleryDeeplinkPosition(withGalleryDeeplink('/feed', 'post-1', position), 'post-1'), position);
		assert.equal(galleryDeeplinkPosition(gallerySharePath('/feed', 'post-1', position), 'post-1'), position);
	}
});

test('gallery share links open the Thing\'s own page and never carry a secret key', () => {
	assert.equal(gallerySharePath('/feed?gallery=post-1&image=1', 'post-1', 0), '/post/post-1?image=1');
	assert.equal(gallerySharePath('/post/post-1?key=secret&sharedRoot=root-1', 'post-1', 2), '/post/post-1?image=3&sharedRoot=root-1');
	assert.equal(gallerySharePath('/post/post-1?sharedRoot=root-1', 'comment-1', 1), '/post/comment-1?image=2');
	assert.equal(gallerySharePath('/feed', 'a/b', 0), '/post/a%2Fb?image=1');
});

test('a gallery deeplink on a fresh page load moves to the Thing\'s own post page', () => {
	assert.equal(galleryRedirectPath('https://thingtime.com/feed?gallery=post-1&image=4'), '/post/post-1?image=4');
	assert.equal(galleryRedirectPath('/s/space?sort=new&gallery=post-1&image=2#x'), '/post/post-1?image=2');
	assert.equal(galleryRedirectPath('/feed?gallery=a%2Fb&image=1'), '/post/a%2Fb?image=1');
	// post pages stay: a comment's gallery renders on its parent's page
	assert.equal(galleryRedirectPath('/post/post-1?gallery=comment-1&image=2'), null);
	assert.equal(galleryRedirectPath('/post/post-1?image=2'), null);
	for (const href of ['/feed', '/feed?image=2', '/feed?gallery=post-1', '/feed?gallery=post-1&image=0', '/feed?gallery=&image=1']) {
		assert.equal(galleryRedirectPath(href), null, href);
	}
	// where it lands, the Thing's own gallery opens at the same position
	assert.equal(galleryDeeplinkPosition(galleryRedirectPath('/feed?gallery=post-1&image=4') || '', 'post-1'), 3);
});
