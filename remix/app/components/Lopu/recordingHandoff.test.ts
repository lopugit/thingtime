import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TranscriptPart, canSendRecordingAgain } from './RecordingHandoff';

const draw = (text: string | null, changed: boolean) => renderToStaticMarkup(React.createElement(TranscriptPart, { part: 2, text, changed }));

test('a changed part shows its whole text, and nothing hides it', () => {
	const text = `🦄 Lopu transcription\n\n${'word '.repeat(596)}the end`;
	assert.ok(text.length >= 3000);
	const html = draw(text, true);
	assert.ok(html.includes(text));
	assert.match(html, /Part 2 · Changed/);
	assert.doesNotMatch(html, /<button|aria-expanded|webkit-box|line-clamp/i);
});

test('a long part that did not change opens on a press', () => {
	const html = draw(`🦄 Lopu transcription (2/3)\n\n${'word '.repeat(100)}`, false);
	assert.match(html, /<button[^>]*aria-expanded="false"/);
	assert.doesNotMatch(html, /Lopu transcription/);
	assert.doesNotMatch(draw('Short', false), /<button/);
	assert.match(draw(null, true), /Part 2 · Gone/);
});

test('a recording is sent again only after a refusal before a turn', () => {
	for (const handoffReason of ['turn-limit', 'no-credits', 'not-verified', 'chat-limit']) assert.equal(canSendRecordingAgain({ handoffStatus: 'needs-attention', handoffReason }), true);
	for (const handoffReason of ['transcript-changed', 'model-input-full', null]) assert.equal(canSendRecordingAgain({ handoffStatus: 'needs-attention', handoffReason }), false);
	for (const handoffStatus of ['queued', 'started', 'sent', 'cancelled']) assert.equal(canSendRecordingAgain({ handoffStatus, handoffReason: 'turn-limit' }), false);
});
