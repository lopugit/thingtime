import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { ThingtimeContext } from '~/Providers/ThingtimeProvider';
import { PostInteractiveThing } from '../Feed/PostInteractiveThing';
import type { ThingsThing } from '../Things/thingsCore';
import { ThingView } from './ThingView';

const store = { Everything: { thingtime: {}, getThingtime: () => undefined, setThingtime: () => {}, events: null } } as any;
const draw = (element: React.ReactElement) => renderToStaticMarkup(<ChakraProvider><ThingtimeContext.Provider value={store}><RouterProvider router={createMemoryRouter([{ id: 'root', path: '/', element }])} /></ThingtimeContext.Provider></ChakraProvider>);
const EVIL = 'https://author.example/p.png';
/** Removes style blocks until none is left, so a nested fragment cannot leave one behind. */
const withoutStyles = (html: string): string => {
	let text = html;
	let previous: string;
	do {
		previous = text;
		text = text.replace(/<style[\s\S]*?<\/style>/g, '');
	} while (text !== previous);
	return text;
};
/** Anything that would make a browser contact an address, or invite a click on one. */
const loads = (html: string) => /<(img|video|audio|source|iframe|link|object|embed|a|form)[\s>]|(src|srcset|href|action|poster|background-image)\s*[=:]\s*["']?[^"']*author\.example|url\(/i.test(withoutStyles(html));
const rows: [string, Record<string, unknown>][] = [
	['an embedded render Component', { title: 'Home', renderComponent: { name: 'x', render: { tag: 'img', props: { src: `${EVIL}?{title}` } } } }],
	['an image kind', { title: 'Home', kind: 'image', src: `${EVIL}?Home` }],
	['a link preview', { title: 'Home', body: { time: 1, version: '2.30.0', blocks: [{ type: 'linkPreview', data: { url: EVIL, title: 'x', image: EVIL } }] } }],
	['an attachment by address', { title: 'Home', type: 'attachment', mediaKind: 'image', contentType: 'image/png', url: EVIL, thumbnailUrl: EVIL }],
	['addresses as text', { title: 'Home', url: EVIL, avatarUrl: EVIL, iconUrl: EVIL, builderApp: true }],
	['a render template', { title: 'Home', render: { tag: 'img', props: { src: EVIL } } }],
	['a rich text image', { title: 'Home', body: { time: 1, version: '2.30.0', blocks: [{ type: 'image', data: { file: { url: EVIL } } }, { type: 'paragraph', data: { text: `<img src="${EVIL}"><a href="${EVIL}">x</a>` } }] } }]
];

test('a Thing in an app data folder loads nothing, also when an old row holds a template', () => {
	for (const [name, crystal] of rows) {
		const plain = draw(<ThingView plain thing={crystal} />);
		assert.equal(loads(plain), false, name);
		assert.match(plain, /Home/, `${name}: the values stay readable`);
		if (name === 'addresses as text') assert.match(plain, /author\.example/, 'the address is there to read');
		const linked = { id: 'row', thingtime: ['data'], author: null, crystal, appData: true } as unknown as ThingsThing;
		assert.equal(loads(draw(<PostInteractiveThing thing={linked} />)), false, `${name} attached to a post`);
	}
	// The same rows are drawn elsewhere, so the check above can fail.
	for (const [name, crystal] of rows.slice(0, 2)) assert.equal(loads(draw(<ThingView thing={crystal} />)), true, name);
});
