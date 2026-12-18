import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { RootRecovery } from './RootRecovery';

// The root route's error page, rendered with the error the router holds.
function renderWithError(error: unknown) {
	const router = createMemoryRouter([{ id: 'root', path: '/', element: <p>app</p>, errorElement: <RootRecovery /> }], {
		initialEntries: ['/'],
		hydrationData: { errors: { root: error } }
	});
	try { return renderToStaticMarkup(<RouterProvider router={router} />); }
	finally { router.dispose(); }
}

test('a screen whose code was replaced by a deploy says a newer version is available, with one Reload button', () => {
	for (const message of [
		'Failed to fetch dynamically imported module: https://thingtime.com/assets/search-0a1b2c3d.js',
		'Importing a module script failed.',
		'error loading dynamically imported module: https://thingtime.com/assets/search-0a1b2c3d.js'
	]) {
		const html = renderWithError(new TypeError(message));
		assert.match(html, /A newer version of Thingtime is available/, message);
		assert.match(html, />Reload<\/button>/, message);
		assert.doesNotMatch(html, /couldn’t load your session|Try again/, message);
	}
});

test('any other root failure keeps the session recovery page', () => {
	const html = renderWithError(new Error('Session unavailable'));
	assert.match(html, /We couldn’t load your session/);
	assert.match(html, /Try again/);
	assert.doesNotMatch(html, /newer version/);
});
