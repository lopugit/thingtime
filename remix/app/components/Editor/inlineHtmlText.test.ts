import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { inlineHtmlToText, sanitizeEditorJsInlineHtml } from './inlineHtmlText.ts';

test('turns Editor.js inline markup into plain text', () => {
	assert.equal(inlineHtmlToText('Fish &amp; Chips<br><b>today</b>'), 'Fish & Chips\ntoday');
});

test('decodes escaped entities exactly once', () => {
	assert.equal(inlineHtmlToText('&amp;lt;script&amp;gt;'), '&lt;script&gt;');
});

test('drops unsafe element contents identically without a DOM', () => {
	assert.equal(inlineHtmlToText('<script>alert(1)</script><style>bad</style><template>hidden</template>Safe'), 'Safe');
});

test('preserves safe Editor.js markup and removes unsafe attributes', () => {
	assert.equal(
		sanitizeEditorJsInlineHtml('<b>Bold</b> <a href="https://example.com" onclick="bad()">link</a>'),
		'<b>Bold</b> <a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a>'
	);
});

test('unwraps unsafe and double-encoded links', () => {
	assert.equal(sanitizeEditorJsInlineHtml('<a href="javascript:alert(1)">bad</a>'), 'bad');
	assert.equal(sanitizeEditorJsInlineHtml('<a href="java&amp;#x73;cript:alert(1)">also bad</a>'), 'also bad');
});

test('uses one deterministic entity policy for text and HTML', () => {
	assert.equal(inlineHtmlToText('© &copy; &amp;lt;'), '© &copy; &lt;');
	assert.equal(sanitizeEditorJsInlineHtml('© &copy; &amp;lt;'), '© &amp;copy; &amp;lt;');
});

test('preserves the complete inline allowlist and repairs nesting', () => {
	assert.equal(
		sanitizeEditorJsInlineHtml('<b>b<strong>s<i>i<em>e<u>u<s>s<mark>m<code>c<br>n</b>'),
		'<b>b<strong>s<i>i<em>e<u>u<s>s<mark>m<code>c<br/>n</code></mark></s></u></em></i></strong></b>'
	);
});

test('rejects numeric control-obfuscated schemes', () => {
	assert.equal(sanitizeEditorJsInlineHtml('<a href="java&#x0a;script:alert(1)">bad</a>'), 'bad');
});

test('allows protocol-relative web links explicitly', () => {
	assert.equal(
		sanitizeEditorJsInlineHtml('<a href="//cdn.example.com/page">cdn</a>'),
		'<a href="//cdn.example.com/page" target="_blank" rel="noopener noreferrer">cdn</a>'
	);
});

test('caps inline tag nesting without losing text', () => {
	const nested = `${'<b>'.repeat(200)}content${'</b>'.repeat(200)}`;
	assert.equal(sanitizeEditorJsInlineHtml(nested), `${'<b>'.repeat(64)}content${'</b>'.repeat(64)}`);
	assert.equal(inlineHtmlToText(nested), 'content');
});

test('rejects object and array fields before string coercion', () => {
	assert.equal(sanitizeEditorJsInlineHtml(Array.from({ length: 10_000 }, () => '<b>x</b>')), '');
	assert.equal(inlineHtmlToText({ text: '<b>x</b>' }), '');
	assert.equal(inlineHtmlToText(42), '42');
});

test('render-only mention linking wraps @names in profile links and leaves stored output untouched', () => {
	const source = 'hi @Bob and <b>@carol</b>, mail me@example.com';
	// default (stored drafts, plain sanitizing): no anchors are ever minted
	assert.equal(sanitizeEditorJsInlineHtml(source), 'hi @Bob and <b>@carol</b>, mail me@example.com');
	assert.equal(
		sanitizeEditorJsInlineHtml(source, { linkMentions: true }),
		'hi <a href="/profile/bob" data-tt-mention="bob">@Bob</a> and <b><a href="/profile/carol" data-tt-mention="carol">@carol</a></b>, mail me@example.com'
	);
	// the plain-text projection is identical with or without linking
	assert.equal(inlineHtmlToText(source), 'hi @Bob and @carol, mail me@example.com');
});

test('mention linking follows the shared word-start grammar across tags, links and code', () => {
	const link = (html: string) => sanitizeEditorJsInlineHtml(html, { linkMentions: true });
	// an @ right after formatted word text is mid-word, as in the raw text
	assert.equal(link('<b>word</b>@bob'), '<b>word</b>@bob');
	// after a line break it starts a word
	assert.equal(link('one<br>@bob'), 'one<br/><a href="/profile/bob" data-tt-mention="bob">@bob</a>');
	// never nested inside an author's link or inline code
	assert.equal(link('<a href="https://x.test">@bob</a>'), '<a href="https://x.test" target="_blank" rel="noopener noreferrer">@bob</a>');
	assert.equal(link('<code>@bob</code>'), '<code>@bob</code>');
	// escaped markup inside the name position stays inert text
	assert.equal(link('@bob&lt;script&gt;'), '<a href="/profile/bob" data-tt-mention="bob">@bob</a>&lt;script&gt;');
	// a sentence-ending dot is not part of the name
	assert.equal(link('ask @bob.'), 'ask <a href="/profile/bob" data-tt-mention="bob">@bob</a>.');
});

test('read views can linkify bare URLs without touching existing links or stored html', () => {
	const source = 'Watch https://youtube.com/shorts/Ce5s_kfZWzc?si=a&amp;b=1. <a href="https://a.example">https://b.example</a> <b>x</b>';
	assert.equal(
		sanitizeEditorJsInlineHtml(source, { linkify: true }),
		'Watch <a href="https://youtube.com/shorts/Ce5s_kfZWzc?si=a&amp;b=1" target="_blank" rel="noopener noreferrer nofollow ugc">https://youtube.com/shorts/Ce5s_kfZWzc?si=a&amp;b=1</a>. <a href="https://a.example" target="_blank" rel="noopener noreferrer">https://b.example</a> <b>x</b>'
	);
	// Default (draft/storage) sanitising never adds markup.
	assert.equal(sanitizeEditorJsInlineHtml('see https://a.example'), 'see https://a.example');
	assert.equal(sanitizeEditorJsInlineHtml('https://a.example/"><script>', { linkify: true }), '<a href="https://a.example/" target="_blank" rel="noopener noreferrer nofollow ugc">https://a.example/</a>&quot;&gt;'.replace('&quot;', '"'));
});

test('read views link URLs and mentions together without nesting or stealing a URL’s @', () => {
	const both = (html: string) => sanitizeEditorJsInlineHtml(html, { linkify: true, linkMentions: true });
	assert.equal(
		both('cc @bob see https://x.example/@carol and @dana'),
		'cc <a href="/profile/bob" data-tt-mention="bob">@bob</a> see ' +
			'<a href="https://x.example/@carol" target="_blank" rel="noopener noreferrer nofollow ugc">https://x.example/@carol</a> and ' +
			'<a href="/profile/dana" data-tt-mention="dana">@dana</a>'
	);
	// an @ glued to word text is never a mention (the URL finder also refuses
	// userinfo-style `host@name` URLs), so this stays plain text
	assert.equal(both('https://x.example@bob'), 'https://x.example@bob');
	// inside an author link neither pass adds markup
	assert.equal(
		both('<a href="https://a.example">@bob https://b.example</a>'),
		'<a href="https://a.example" target="_blank" rel="noopener noreferrer">@bob https://b.example</a>'
	);
	// drafts/storage still never gain either kind of link
	assert.equal(sanitizeEditorJsInlineHtml('@bob https://a.example'), '@bob https://a.example');
});
