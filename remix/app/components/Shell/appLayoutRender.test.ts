import assert from 'node:assert/strict';
import test from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import { appLayoutBlocks } from '~/schemas/thingtimeApp/appLayout';

// The root draws the app layout through the Builder renderer. In view mode a
// native block draws exactly what its region draws (no wrapper element), and a
// frame region wraps its child blocks, so the page's DOM is what root.tsx drew
// by hand: #lopuPageViewport > #lopuPageScroll stays a direct child.

const render = (blocks: WebpageBlock[], renderNative: (key: string, block: WebpageBlock, children?: React.ReactNode) => React.ReactNode) => {
	const element = React.createElement(ChakraProvider, null, React.createElement(WebpageBlocksRenderer, { blocks, componentsByRef: {}, renderNative, chrome: null, bare: true }));
	const router = createMemoryRouter([{ id: 'root', path: '/', element }], { hydrationData: { loaderData: { root: { user: null } } } });
	return renderToStaticMarkup(React.createElement(RouterProvider, { router }));
};

// Each region draws a tag named after itself; frames wrap their children.
const regionTag = (key: string, _block: WebpageBlock, children?: React.ReactNode) =>
	key === 'shell' ? React.createElement('div', { id: 'lopuPageViewport' }, children) : key === 'page-scroll' ? React.createElement('div', { id: 'lopuPageScroll' }, children) : React.createElement('i', { 'data-region': key }, children);

test('frames wrap their regions with nothing in between', () => {
	const html = render(appLayoutBlocks(), regionTag);
	assert.match(html, /<div id="lopuPageViewport"><i data-region="devkit"><\/i><i data-region="nav"><\/i><div id="lopuPageScroll"><i data-region="main"><i data-region="page"><\/i><i data-region="footer"><\/i><\/i><\/div><i data-region="drawer"><\/i><\/div>/);
	// Hosts draw in order around the shell.
	assert.ok(html.indexOf('data-region="theme"') < html.indexOf('lopuPageViewport'));
	assert.ok(html.indexOf('data-region="lopu"') > html.indexOf('lopuPageViewport'));
});

test('an unregistered region draws nothing and never its children', () => {
	const html = render([{ id: 'x', type: 'native', native: 'shell', children: [{ id: 'y', type: 'native', native: 'nav' }] } as WebpageBlock], () => null);
	assert.doesNotMatch(html, /nav/);
});
