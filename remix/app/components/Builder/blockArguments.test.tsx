import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { WebpageBlocksRenderer } from './WebpageBlocksRenderer';
import type { WebpageBlock } from './webpageBlocks';
import { PageActionSurface } from './PageActionSurface';

// Page blocks draw their own argument values: a text block reads {tokens}
// from its args, and each Component block passes its Thing values in.
const card = {
	id: 'card',
	crystal: {
		name: 'Card',
		args: [{ name: 'person', default: { name: 'Ada', langs: ['en', 'fr'] } }],
		render: { tag: 'article', children: [{ tag: 'h3', children: ['{person.name}'] }, { tag: 'ul', children: [{ ttEach: { arg: 'person.langs', node: { tag: 'li', children: ['{item}'] } } }] }] }
	}
};

const draw = (blocks: WebpageBlock[]) => {
	const page = <ChakraProvider><PageActionSurface actionEnabled={false}>
		<WebpageBlocksRenderer blocks={blocks} componentsByRef={{ card } as never} interactive={false} />
	</PageActionSurface></ChakraProvider>;
	const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: page }], {
		initialEntries: ['/p/page'],
		hydrationData: { loaderData: { root: { user: { id: 'owner' } } } }
	});
	try { return renderToStaticMarkup(<RouterProvider router={router} />); }
	finally { router.dispose(); }
};

test('a text block draws {tokens} from its own arguments', () => {
	const html = draw([
		{ id: 'greet', type: 'text', style: 'heading', text: 'Hello {who}', args: { who: 'world' } },
		{ id: 'plain', type: 'text', text: 'Literal {who}' }
	]);
	assert.match(html, /Hello world/);
	assert.match(html, /Literal \{who\}/, 'a text block without arguments keeps its braces');
});

test('each Component block draws its own Thing argument value', () => {
	const html = draw([
		{ id: 'a', type: 'component', component: 'card' },
		{ id: 'b', type: 'component', component: 'card', args: { person: { name: 'Grace', langs: ['en'] } } }
	]);
	assert.match(html, /<h3[^>]*>Ada<\/h3>/);
	assert.match(html, /<li[^>]*>fr<\/li>/);
	assert.match(html, /<h3[^>]*>Grace<\/h3>/);
});
