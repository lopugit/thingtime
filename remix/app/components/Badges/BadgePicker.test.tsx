import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { BadgePickerView } from './BadgePicker';
import type { UserBadgeDefinition } from './userBadgesCore';

const noop = () => {};
const badge = (id: string): UserBadgeDefinition => ({
	id, name: `Name ${id}`, description: `About ${id}`, thing: { label: `Drawn ${id}` }, component: { render: { tag: 'span', children: ['{label}'] }, args: { label: '' } }
});
const html = (over: Partial<React.ComponentProps<typeof BadgePickerView>>) =>
	renderToStaticMarkup(
		<MemoryRouter>
			<ChakraProvider>
				<BadgePickerView query="" onQuery={noop} badges={[]} hasMore={false} loading={false} onRetry={noop} onMore={noop} assignedIds={new Set()} busy={null} onAssign={noop} {...over} />
			</ChakraProvider>
		</MemoryRouter>
	);
const button = (markup: string, label: string) => markup.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? '';

test('each candidate shows its drawn badge, name, description and whether the person has it', () => {
	const markup = html({ badges: [badge('one'), badge('two')], assignedIds: new Set(['two']), hasMore: true });
	assert.equal(markup.match(/data-testid="admin-badges-candidate"/g)?.length, 2);
	for (const text of ['Drawn one', 'Name one', 'About one', 'Load more']) assert.match(markup, new RegExp(`>${text}<`));
	assert.ok(button(markup, 'Assign Name one'));
	assert.doesNotMatch(button(markup, 'Assign Name one'), /disabled=/);
	assert.match(button(markup, 'Assigned Name two'), /disabled=/);
	assert.match(button(html({ badges: [badge('one')], busy: 'assign' }), 'Assign Name one'), /disabled=/);
});

test('empty is only claimed after loading succeeds, and a failure keeps the last list', () => {
	assert.match(html({}), /No badges to assign yet/);
	assert.match(html({ query: 'x' }), /No badges match this search/);
	const loading = html({ badges: undefined, loading: true });
	assert.match(loading, /role="status" aria-label="Loading badges to assign"/);
	for (const markup of [loading, html({ loading: true }), html({ error: 'Offline' })]) assert.doesNotMatch(markup, /No badges/);
	const failed = html({ badges: [badge('one')], hasMore: true, error: 'Offline' });
	assert.match(failed, /role="alert"/);
	assert.match(failed, />Retry</);
	assert.match(failed, /Name one/);
	assert.doesNotMatch(failed, /Load more/);
});
