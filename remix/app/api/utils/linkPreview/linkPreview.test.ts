import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import test from 'node:test';

// @ts-ignore Node 24 executes TypeScript directly and requires the extension.
import { buildLinkPreview, extractPageMetadata, parseLinkPreviewRequest, parseOembed, LinkPreviewInputError } from './linkPreviewCore.ts';
// @ts-ignore Node 24 executes TypeScript directly and requires the extension.
import { clearLinkPreviewMemo, fetchLinkPreview, LinkPreviewFetchError, type LinkPreviewDeps } from './linkPreview.server.ts';

test('request validation accepts only public-looking http(s) links', () => {
	assert.equal(parseLinkPreviewRequest({ url: ' https://Example.com/a#frag ' }), 'https://example.com/a');
	assert.equal(parseLinkPreviewRequest({ url: 'https://www.instagram.com/p/X/?a=1&amp;b=2' }), 'https://www.instagram.com/p/X/?a=1&b=2');
	for (const body of [null, {}, { url: 5 }, { url: 'javascript:alert(1)' }, { url: 'https://a.example:8080/' }, { url: 'https://a.example', extra: 1 }, { url: 'x'.repeat(9000) }])
		assert.throws(() => parseLinkPreviewRequest(body), LinkPreviewInputError, JSON.stringify(body)?.slice(0, 60));
});

const PAGE = `<!doctype html><html><head>
<meta charset="utf-8">
<title>Fallback &amp; title</title>
<meta property="og:title" content="Sebastian on Instagram: &quot;AI giants&quot;">
<meta property="og:description" content="7,761 likes &#x2022; caption">
<meta property="og:image" content="https://cdn.example/img.jpg?a=1&amp;b=2">
<meta property="og:site_name" content="Instagram">
<meta property="og:url" content="https://www.instagram.com/someone/p/DdgngwSDNhG/">
<link rel="icon" href="/small.png" sizes="16x16"><link rel="apple-touch-icon" href="/touch.png">
<link rel="alternate" type="application/json+oembed" href="/oembed?x=1">
</head><body><meta property="og:title" content="ignored body tag"></body></html>`;

test('Open Graph metadata is extracted, decoded and resolved', () => {
	const meta = extractPageMetadata(PAGE, 'https://www.instagram.com/p/DdgngwSDNhG/');
	assert.equal(meta.title, 'Sebastian on Instagram: "AI giants"');
	assert.equal(meta.description, '7,761 likes • caption');
	assert.equal(meta.image, 'https://cdn.example/img.jpg?a=1&b=2');
	assert.equal(meta.siteName, 'Instagram');
	assert.equal(meta.favicon, 'https://www.instagram.com/touch.png');
	assert.equal(meta.canonicalUrl, 'https://www.instagram.com/someone/p/DdgngwSDNhG/');
	assert.equal(meta.oembedUrl, 'https://www.instagram.com/oembed?x=1');
	const preview = buildLinkPreview('https://www.instagram.com/p/DdgngwSDNhG/', 'https://www.instagram.com/p/DdgngwSDNhG/', meta);
	assert.equal(preview.kind, 'post');
	assert.equal(preview.provider, 'instagram');
	assert.equal(preview.canonicalUrl, 'https://www.instagram.com/someone/p/DdgngwSDNhG/');
});

test('unsafe or oversized metadata never reaches the preview', () => {
	const meta = extractPageMetadata(
		`<head><meta property="og:image" content="javascript:alert(1)"><meta property="og:title" content="${'t'.repeat(1000)}"><meta name="description" content="<script>x</script> hi"></head>`,
		'https://a.example/'
	);
	assert.equal(meta.image, undefined);
	assert.ok(meta.title!.length <= 300 && meta.title!.endsWith('…'));
	assert.equal(meta.description, 'x hi');
	assert.equal(extractPageMetadata('<head><meta property="og:image" content="http://a.example/i.png"></head>', 'https://a.example/').image, 'https://a.example/i.png');
});

test('oEmbed fields map without ever returning provider html', () => {
	const meta = parseOembed(
		{ title: 'Clip', author_name: 'Someone', provider_name: 'YouTube', thumbnail_url: 'https://i.ytimg.com/vi/x/hq.jpg', html: '<iframe src="https://evil.example">' },
		'https://youtu.be/dQw4w9WgXcQ'
	);
	assert.deepEqual(meta, { title: 'Clip', description: undefined, siteName: 'YouTube', author: 'Someone', image: 'https://i.ytimg.com/vi/x/hq.jpg', imageWidth: undefined, imageHeight: undefined });
	assert.equal(parseOembed({ html: '<blockquote><p lang="en">Hello <a href="#">world</a></p>&mdash; X</blockquote>' }, 'https://x.com/a/status/12345').description, 'Hello world');
});

// ————— guarded fetcher —————

type Reply = { status?: number; headers?: Record<string, string>; body?: string | Buffer };
const fakeDeps = (dns: Record<string, string>, replies: Record<string, Reply>, log: string[] = []): LinkPreviewDeps => {
	const requester = (url: URL, options: any, callback: (response: any) => void) => ({
		on: () => undefined,
		end: () => {
			// The socket must use the pinned, vetted address.
			options.lookup(url.hostname, { all: true }, (_error: unknown, rows: Array<{ address: string }>) => log.push(`${url.href}@${rows[0].address}`));
			const reply = replies[url.href];
			if (!reply) throw new Error(`unexpected request ${url.href}`);
			const response: any = Readable.from([Buffer.isBuffer(reply.body) ? reply.body : Buffer.from(reply.body ?? '')]);
			response.statusCode = reply.status ?? 200;
			response.headers = reply.headers ?? { 'content-type': 'text/html; charset=utf-8' };
			queueMicrotask(() => callback(response));
		}
	});
	return {
		lookup: async (hostname: string) => {
			if (!(hostname in dns)) throw new Error('ENOTFOUND');
			return [{ address: dns[hostname], family: dns[hostname].includes(':') ? 6 : 4 }];
		},
		http: requester as any,
		https: requester as any
	};
};

test('pages are fetched through a pinned public address, gzip included', async () => {
	clearLinkPreviewMemo();
	const log: string[] = [];
	const deps = fakeDeps(
		{ 'www.instagram.com': '157.240.8.174' },
		{
			'https://www.instagram.com/p/DdgngwSDNhG/': {
				headers: { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' },
				body: gzipSync(PAGE)
			}
		},
		log
	);
	const preview = await fetchLinkPreview('https://www.instagram.com/p/DdgngwSDNhG/', undefined, deps);
	assert.equal(preview.title, 'Sebastian on Instagram: "AI giants"');
	assert.equal(preview.image, 'https://cdn.example/img.jpg?a=1&b=2');
	assert.deepEqual(log, ['https://www.instagram.com/p/DdgngwSDNhG/@157.240.8.174']);
});

test('private targets and redirects into private networks are refused before any request', async () => {
	clearLinkPreviewMemo();
	const deps = fakeDeps(
		{ 'internal.example': '10.0.0.5', 'meta.example': '169.254.169.254', 'public.example': '93.184.216.34', 'v6.example': 'fd00::1' },
		{ 'https://public.example/go': { status: 302, headers: { location: 'http://meta.example/latest/meta-data/' } } }
	);
	for (const url of ['https://internal.example/', 'https://v6.example/', 'http://127.0.0.1/', 'https://localhost/', 'https://public.example/go'])
		await assert.rejects(fetchLinkPreview(url, undefined, deps), (error: unknown) => error instanceof LinkPreviewFetchError && error.code === 'NOT_PUBLIC', url);
});

test('known providers use oEmbed first and direct media links need no body', async () => {
	clearLinkPreviewMemo();
	const deps = fakeDeps(
		{ 'www.youtube.com': '142.250.66.238', 'cdn.example': '93.184.216.34' },
		{
			'https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fyoutube.com%2Fshorts%2FCe5s_kfZWzc': {
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ title: 'Mitre saw', author_name: 'Michael', provider_name: 'YouTube', thumbnail_url: 'https://i.ytimg.com/vi/Ce5s_kfZWzc/hq2.jpg' })
			},
			'https://cdn.example/clip.mp4': { headers: { 'content-type': 'video/mp4' }, body: 'not read' }
		}
	);
	const video = await fetchLinkPreview('https://youtube.com/shorts/Ce5s_kfZWzc', undefined, deps);
	assert.equal(video.kind, 'video');
	assert.equal(video.provider, 'youtube');
	assert.equal(video.title, 'Mitre saw');
	assert.equal(video.author, 'Michael');
	const clip = await fetchLinkPreview('https://cdn.example/clip.mp4', undefined, deps);
	assert.deepEqual([clip.kind, clip.mediaType, clip.title], ['video', 'video/mp4', 'clip.mp4']);
});
