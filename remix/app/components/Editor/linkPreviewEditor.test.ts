import assert from 'node:assert/strict';
import test from 'node:test';

import { finishedLinks } from './editorLinkPreviewAutoDetect';
import { firstLinkInText } from './LinkPreviewTool';
import { blocksToText } from './editorJsValue';

test('only finished links are auto-previewed while typing', () => {
	assert.deepEqual(finishedLinks('see https://youtube.com/shorts/Ce5s_kfZWzc', false), []);
	assert.deepEqual(finishedLinks('see https://youtube.com/shorts/Ce5s_kfZWzc ', false), ['https://youtube.com/shorts/Ce5s_kfZWzc']);
	assert.deepEqual(finishedLinks('see https://a.example/x.', true), ['https://a.example/x']);
	assert.deepEqual(finishedLinks('no links here', true), []);
});

test('paragraph → preview conversion finds the first link in text or html', () => {
	assert.equal(firstLinkInText('Look <a href="https://a.example/x?a=1&amp;b=2">here</a>'), 'https://a.example/x?a=1&b=2');
	assert.equal(firstLinkInText('Watch https://vimeo.com/76979871, it rules'), 'https://vimeo.com/76979871');
	assert.equal(firstLinkInText('nothing'), null);
});

test('link previews serialise to their link in plain text', () => {
	assert.equal(blocksToText([{ type: 'paragraph', data: { text: 'Hi' } }, { type: 'linkPreview', data: { link: 'https://a.example/', meta: { title: 'T' } } }]), 'Hi\n\nhttps://a.example/');
});
