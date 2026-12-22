import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { toastFromResult } from '../Actions/useTtActionClicks';
import { ActionResult } from './ActionResult';

test('one Action result is announced once: by the Lopu toast, not also by the inline result panel', () => {
	const result = { message: 'Priority saved.' };
	const html = renderToStaticMarkup(React.createElement(ActionResult, { outcome: { action: 'set-priority', ok: true, result, error: null } }));
	assert.match(html, /Priority saved\./, 'the panel still shows the result');
	assert.doesNotMatch(html, /role="(status|alert)"|aria-live/, 'the panel is not a second live region');
	assert.equal(toastFromResult(result, { title: 'x', description: 'y' })?.description, 'Priority saved.', 'the toast carries the announcement');
	const failed = renderToStaticMarkup(React.createElement(ActionResult, { outcome: { action: 'set-priority', ok: false, result: null, error: 'Nope' } }));
	assert.doesNotMatch(failed, /role="(status|alert)"|aria-live/, 'a failure is announced by its error toast only');
});
