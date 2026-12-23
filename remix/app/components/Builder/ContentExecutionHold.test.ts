import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ContentExecutionBoundary } from './ContentExecutionHold';

// Clicks, submits, disabled descendants and kept DOM nodes need a browser:
// scripts/test-restore-execution-hold-ui.mjs covers them.
const draw = (held: boolean) => renderToStaticMarkup(React.createElement(ContentExecutionBoundary, { held, children: React.createElement('button', null, 'Press') }));

test('the execution wrapper draws no box, held or not', () => {
	for (const held of [true, false]) assert.match(draw(held), new RegExp(`<fieldset [^>]*data-tt-execution-held="${held}" style="display:contents"[^>]*><button>Press</button></fieldset>`));
});

test('only a hold disables the fieldset and says why', () => {
	assert.match(draw(true), /role="status"/);
	assert.match(draw(true), /<fieldset disabled=""/);
	assert.doesNotMatch(draw(false), /role="status"|disabled/);
});
