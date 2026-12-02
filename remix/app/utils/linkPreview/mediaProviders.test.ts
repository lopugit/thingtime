import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node 24 executes TypeScript directly and requires the extension.
import { findUrlsInText, LINK_PREVIEW_FRAME_ORIGINS, normalizePreviewUrl, parseMediaEmbed, previewUrlHost, previewUrlKey } from './mediaProviders.ts';
// @ts-ignore build-time CSP module
import { prodCsp, devCsp } from '../../../scripts/csp.mjs';

const cases: Array<[string, string, string, Record<string, unknown>?]> = [
	['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1'],
	['https://youtu.be/dQw4w9WgXcQ?t=1m30s', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1&start=90'],
	['https://youtube.com/shorts/Ce5s_kfZWzc?si=VRLMUNS53lZNn-7X', 'youtube', 'https://www.youtube-nocookie.com/embed/Ce5s_kfZWzc?autoplay=1&rel=0&playsinline=1', { aspectRatio: 9 / 16 }],
	['https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1&list=PL1234567890'],
	['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1'],
	['https://www.youtube.com/live/dQw4w9WgXcQ', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1'],
	['https://vimeo.com/76979871', 'vimeo', 'https://player.vimeo.com/video/76979871?autoplay=1&dnt=1'],
	['https://vimeo.com/76979871/abcdef1234', 'vimeo', 'https://player.vimeo.com/video/76979871?autoplay=1&dnt=1&h=abcdef1234'],
	['https://vimeo.com/channels/staffpicks/76979871', 'vimeo', 'https://player.vimeo.com/video/76979871?autoplay=1&dnt=1'],
	['https://player.vimeo.com/video/76979871?h=abc123def', 'vimeo', 'https://player.vimeo.com/video/76979871?autoplay=1&dnt=1&h=abc123def'],
	['https://www.dailymotion.com/video/x8abcd1_some-title', 'dailymotion', 'https://www.dailymotion.com/embed/video/x8abcd1?autoplay=1'],
	['https://dai.ly/x8abcd1', 'dailymotion', 'https://www.dailymotion.com/embed/video/x8abcd1?autoplay=1'],
	['https://www.loom.com/share/0123456789abcdef0123456789abcdef', 'loom', 'https://www.loom.com/embed/0123456789abcdef0123456789abcdef?autoplay=1'],
	['https://www.twitch.tv/videos/1234567', 'twitch', 'https://player.twitch.tv/?video=1234567&parent=thingtime.com&autoplay=true'],
	['https://clips.twitch.tv/FunnyClipSlug-abc', 'twitch', 'https://clips.twitch.tv/embed?clip=FunnyClipSlug-abc&parent=thingtime.com&autoplay=true'],
	['https://www.twitch.tv/somechannel', 'twitch', 'https://player.twitch.tv/?channel=somechannel&parent=thingtime.com&autoplay=true'],
	['https://streamable.com/abc123', 'streamable', 'https://streamable.com/e/abc123?autoplay=1'],
	['https://www.tiktok.com/@someone/video/7234567890123456789', 'tiktok', 'https://www.tiktok.com/player/v1/7234567890123456789?autoplay=1&rel=0'],
	['https://www.instagram.com/p/DdgngwSDNhG/?img_index=2&amp;psln=MWNnbDA5dTdlZ2xvaQ==', 'instagram', 'https://www.instagram.com/p/DdgngwSDNhG/embed/captioned/'],
	['https://www.instagram.com/reel/C1a2b3c4d5e/', 'instagram', 'https://www.instagram.com/reel/C1a2b3c4d5e/embed/captioned/'],
	['https://www.instagram.com/sebastianhardy_/p/DdgngwSDNhG/', 'instagram', 'https://www.instagram.com/p/DdgngwSDNhG/embed/captioned/'],
	['https://x.com/someone/status/1234567890123', 'x', 'https://platform.twitter.com/embed/Tweet.html?id=1234567890123&dnt=true'],
	['https://twitter.com/someone/status/1234567890123?s=20', 'x', 'https://platform.twitter.com/embed/Tweet.html?id=1234567890123&dnt=true'],
	['https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', 'spotify', 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC', { height: 152 }],
	['https://open.spotify.com/intl-de/album/4uLU6hMCjMI75M1A2tKUQC', 'spotify', 'https://open.spotify.com/embed/album/4uLU6hMCjMI75M1A2tKUQC', { height: 352 }],
	[
		'https://soundcloud.com/artist-name/track-name',
		'soundcloud',
		'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist-name%2Ftrack-name&auto_play=true&visual=false&show_comments=false'
	],
	[
		'https://www.facebook.com/somepage/videos/1234567890/',
		'facebook',
		'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fsomepage%2Fvideos%2F1234567890%2F&show_text=false&autoplay=true'
	]
];

test('known media links map to rebuilt player URLs', () => {
	for (const [link, provider, embedUrl, extra] of cases) {
		const result = parseMediaEmbed(link);
		assert.ok(result, `expected a player for ${link}`);
		assert.equal(result.provider, provider, link);
		assert.equal(result.embedUrl, embedUrl, link);
		for (const [key, value] of Object.entries(extra ?? {})) assert.equal((result as Record<string, unknown>)[key], value, `${link} ${key}`);
	}
});

test('every constructed player stays inside the CSP frame allowlist', () => {
	for (const [link] of cases) {
		const origin = new URL(parseMediaEmbed(link)!.embedUrl).origin;
		assert.ok(LINK_PREVIEW_FRAME_ORIGINS.includes(origin), `${origin} missing from LINK_PREVIEW_FRAME_ORIGINS`);
	}
	for (const policy of [prodCsp, devCsp]) {
		const frameSrc = policy
			.split(';')
			.map((part: string) => part.trim())
			.find((part: string) => part.startsWith('frame-src '))!
			.split(/\s+/)
			.slice(1);
		for (const origin of LINK_PREVIEW_FRAME_ORIGINS) assert.ok(frameSrc.includes(origin), `frame-src is missing ${origin}`);
		assert.ok(!frameSrc.includes('https:') && !frameSrc.includes('*'), 'frame-src must stay an exact allowlist');
	}
});

test('hostile or unknown links never produce a player', () => {
	for (const link of [
		'javascript:alert(1)',
		'https://evil.example/watch?v=dQw4w9WgXcQ',
		'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
		'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
		'https://www.youtube.com/watch?v=short',
		'https://vimeo.com/about',
		'https://www.twitch.tv/directory',
		'https://www.instagram.com/someone/',
		'https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ',
		'https://open.spotify.com/user/someone',
		'ftp://youtube.com/watch?v=dQw4w9WgXcQ',
		''
	]) {
		assert.equal(parseMediaEmbed(link), null, link);
	}
});

test('Twitch players carry only a safe embedding hostname', () => {
	assert.match(parseMediaEmbed('https://www.twitch.tv/videos/1234567', { parentHost: 'dev.thingtime.com' })!.embedUrl, /parent=dev\.thingtime\.com/);
	assert.match(parseMediaEmbed('https://www.twitch.tv/videos/1234567', { parentHost: 'evil.example&channel=x' })!.embedUrl, /parent=thingtime\.com/);
});

test('URL normalisation and identity', () => {
	assert.equal(normalizePreviewUrl(' https://a.example/x?a=1&amp;b=2 '), 'https://a.example/x?a=1&b=2');
	assert.equal(normalizePreviewUrl('www.example.com/a'), 'https://www.example.com/a');
	assert.equal(normalizePreviewUrl('data:text/html,hi'), null);
	assert.equal(normalizePreviewUrl('https://localhost'), null);
	assert.equal(previewUrlKey('https://youtu.be/dQw4w9WgXcQ'), previewUrlKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=abc'));
	assert.equal(previewUrlKey('https://www.example.com/a/?utm_source=x'), previewUrlKey('http://example.com/a'));
	assert.notEqual(previewUrlKey('https://example.com/a?id=1'), previewUrlKey('https://example.com/a?id=2'));
	assert.equal(previewUrlHost('https://www.instagram.com/p/x'), 'instagram.com');
});

test('URLs are found in prose without trailing punctuation', () => {
	const text = 'Look (https://en.wikipedia.org/wiki/Foo_(bar)) and https://youtube.com/shorts/Ce5s_kfZWzc?si=x. Also https://a.example/b, ok!';
	assert.deepEqual(
		findUrlsInText(text).map((match) => match.url),
		['https://en.wikipedia.org/wiki/Foo_(bar)', 'https://youtube.com/shorts/Ce5s_kfZWzc?si=x', 'https://a.example/b']
	);
	const [first] = findUrlsInText('see https://a.example/x now');
	assert.deepEqual(first, { url: 'https://a.example/x', start: 4, end: 23 });
});
