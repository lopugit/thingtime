import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { userBadgesStories } from '~/routes/docs/design-system/entries/UserBadgesStories';
import { UserBadgeRow } from './UserBadges';
import type { UserBadgeDefinition } from './userBadgesCore';

const html = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter><ChakraProvider>{node}</ChakraProvider></MemoryRouter>);
const badge = (id: string, render: unknown): UserBadgeDefinition => ({ id, name: `Name ${id}`, description: 'What it is for', thing: { label: 'Bound text' }, component: { render, args: { label: '' } } });
const label = { tag: 'span', children: ['{label}'] };

test('a badge draws its own Thing data and is labelled for screen readers', () => {
	const markup = html(<UserBadgeRow badges={[badge('one', label)]} />);
	assert.match(markup, /data-testid="user-badges"/);
	assert.match(markup, /role="img" aria-label="Name one" title="Name one: What it is for" data-testid="user-badge" data-badge-id="one"/);
	assert.match(markup, />Bound text</);
});

test('badges without a drawable Component leave no trace', () => {
	assert.doesNotMatch(html(<UserBadgeRow badges={[badge('none', undefined), badge('bad', 'text')]} />), /user-badge/);
	const mixed = html(<UserBadgeRow badges={[badge('bad', undefined), badge('good', label)]} />);
	assert.equal(mixed.match(/data-testid="user-badge"/g)?.length, 1);
});

test('the design-system stories draw their sample badges with their styles', () => {
	const markup = html(userBadgesStories.map((story) => <story.render key={story.id} />));
	assert.equal(markup.match(/data-testid="user-badge"/g)?.length, 5);
	assert.match(markup, />Example</);
	assert.match(markup, /class="sample"/);
	assert.match(markup, /\.sample[^{]*\{[^}]*border-radius/);
});
