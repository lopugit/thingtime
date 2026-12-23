import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { entryToCardSource, type BrowseComponentEntry, type ComponentCardSource } from './componentBrowseTypes.ts';
// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { commandCard, componentCardFields, componentCardHref, initialCardUi } from './componentCardFields.ts';
// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { EXAMPLE_SHELL_COMPONENTS_PAGE, type ShellComponentsCard } from '../Shell/shellScope.ts';

const entry = (overrides: Partial<BrowseComponentEntry> & { id: string }): BrowseComponentEntry => ({
	thingtime: ['component'],
	author: null,
	visibility: 'public',
	acl: ['tt:all'],
	targetId: null,
	crystal: { name: overrides.id, library: 'antd', category: 'input', componentKey: 'toggle', familyKey: 'toggle', render: { tag: 'div' } },
	tags: [],
	createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
	updatedAt: '',
	reactionCounts: {},
	viewerReactions: [],
	saved: false,
	usageCount: 0,
	...overrides
});

const source = (overrides: Partial<BrowseComponentEntry> & { id: string }, patch: Partial<ComponentCardSource> = {}): ComponentCardSource => {
	const card = entryToCardSource(entry(overrides));
	assert.ok(card, 'entry did not make a card');
	return { ...card, ...patch };
};

test('componentCardFields: one card as the fields its row template draws', () => {
	const family = source(
		{
			id: 'toggle-antd',
			crystal: { name: 'Toggle', description: 'An on/off switch.', library: 'antd', category: 'input', componentKey: 'toggle', familyKey: 'toggle', version: 2, render: { tag: 'div' } },
			author: { id: 'u1', username: 'ada', displayName: 'Ada', avatarUrl: null },
			tags: ['input', 'Made by Thingtime'],
			reactionCounts: { '❤️': 3, '✨': 1, '👀': 0 },
			viewerReactions: ['❤️'],
			usageCount: 3
		},
		{ designs: [{ id: 'toggle-antd', library: 'antd' }, { id: 'toggle-mui', library: 'mui' }] }
	);
	const card = componentCardFields(family, initialCardUi(family), null);
	// Every field the Builder scope declares is there.
	assert.deepEqual(Object.keys(card).sort(), Object.keys(EXAMPLE_SHELL_COMPONENTS_PAGE.cards[0]).sort());
	assert.equal(card.id, family.key);
	assert.equal(card.title, 'Toggle');
	assert.equal(card.href, '/components/toggle');
	assert.equal(card.docsHref, '/components/toggle/docs');
	assert.equal(card.library, 'Ant Design');
	assert.equal(card.origin, '🌱 Community');
	assert.equal(card.category, 'input');
	assert.equal(card.version, 2);
	assert.equal(card.versions, 3);
	assert.equal(card.author, 'Ada');
	assert.equal(card.authorDetail, '');
	assert.ok(card.time);
	assert.equal(card.description, 'An on/off switch.');
	assert.deepEqual(card.designs, {
		visible: true,
		count: 2,
		items: [
			{ card: family.key, id: 'toggle-antd', label: 'Ant Design', active: true },
			{ card: family.key, id: 'toggle-mui', label: 'MUI', active: false }
		]
	});
	// Only reactions someone made, each naming its card; the viewer's own is marked.
	assert.deepEqual(card.reactions, [
		{ card: family.key, token: '❤️', count: 3, mine: true },
		{ card: family.key, token: '✨', count: 1, mine: false }
	]);
	// Attribution first.
	assert.deepEqual(card.tags, [
		{ tag: 'Made by Thingtime', attribution: true },
		{ tag: 'input', attribution: false }
	]);
	assert.equal(card.saved, false);
	assert.equal(card.versionOpen, false);
});

test('componentCardFields: the shown design, the open save panel and a lone card', () => {
	const family = source({ id: 'pricing', crystal: { name: 'Pricing', library: 'shadcn', category: 'marketing', render: { tag: 'div' } }, saved: true, usageCount: 1 });
	const sibling = source({ id: 'pricing-mui', crystal: { name: 'Pricing (MUI)', library: 'mui', category: 'marketing', render: { tag: 'div' } }, saved: false });
	const lone: ShellComponentsCard = componentCardFields(family, initialCardUi(family));
	assert.equal(lone.origin, '🏛 Platform');
	assert.equal(lone.version, 0);
	assert.equal(lone.versions, 1);
	assert.equal(lone.description, '');
	assert.equal(lone.designs.visible, false);
	assert.deepEqual(lone.reactions, []);
	assert.deepEqual(lone.tags, []);
	assert.equal(lone.saved, true);
	assert.equal(lone.author, 'Thingtime');
	// The click-through's design is the one shown, and its own saved state counts.
	const shown = componentCardFields({ ...family, designs: [{ id: 'pricing', library: 'shadcn' }, { id: 'pricing-mui', library: 'mui' }] }, { ...initialCardUi(family), active: sibling, versionOpen: true });
	assert.equal(shown.id, family.key);
	assert.equal(shown.title, 'Pricing (MUI)');
	assert.equal(shown.saved, false);
	assert.equal(shown.versionOpen, true);
	assert.deepEqual(
		shown.designs.items.map((design) => design.active),
		[false, true]
	);
});

test('componentCardHref: the deep link, the shown design and the owner’s Builder', () => {
	const family = source({ id: 'card-a', crystal: { name: 'Card', library: 'antd', category: 'layout', familyKey: 'card', render: { tag: 'div' } } }, { designs: [{ id: 'card-a', library: 'antd' }, { id: 'card-b', library: 'mui' }, { id: 'card-c', library: 'mui' }] });
	const other = source({ id: 'card-b', crystal: { name: 'Card', library: 'mui', category: 'layout', familyKey: 'card', render: { tag: 'div' } } });
	const antd = source({ id: 'card-d', crystal: { name: 'Card', library: 'chakra', category: 'layout', familyKey: 'card', render: { tag: 'div' } } });
	assert.equal(componentCardHref(family, family), '/components/card');
	// Two renditions of one library: the design id; otherwise the library.
	assert.equal(componentCardHref(family, other), '/components/card?design=card-b');
	assert.equal(componentCardHref(family, antd, null, '/docs'), '/components/card/docs?design=chakra');
	// The owner's own component opens in its page editor; Docs stays on the docs page.
	const mine = source({ id: 'mine', author: { id: 'u1', username: 'ada', displayName: null, avatarUrl: null } });
	assert.equal(componentCardHref(mine, mine, 'u1'), '/thing/mine?edit=data');
	assert.equal(componentCardHref(mine, mine, 'u1', '/docs'), `/components/${encodeURIComponent(mine.familyKey || mine.componentKey || mine.id)}/docs`);
	assert.equal(componentCardHref(mine, mine, 'u2'), `/components/${encodeURIComponent(mine.familyKey || mine.componentKey || mine.id)}`);
});

test('initialCardUi: a saved version reopens with its snapshot over the defaults', () => {
	const family = source({
		id: 'saved',
		crystal: { name: 'Saved', render: { tag: 'div' }, args: [{ name: 'label', type: 'string', default: 'Hi' }, { name: 'size', type: 'string', default: 'md' }], savedArgs: { size: 'lg' } }
	});
	assert.deepEqual(initialCardUi(family), {
		active: null,
		values: { label: 'Hi', size: 'lg' },
		argsOpen: false,
		schemaOpen: false,
		versionOpen: false,
		versionName: '',
		versionAcl: ['tt:user'],
		savingVersion: false,
		pickerOpen: false
	});
});

test('commandCard: a card command names a card on the page by its key', () => {
	const cards = [{ key: 'a' }, { key: 'b' }];
	assert.equal(commandCard(cards, { id: 'b' }), cards[1]);
	for (const id of [undefined, '', 'missing', 3, null, ['a'], { key: 'a' }]) assert.equal(commandCard(cards, { id }), null, `${JSON.stringify(id)} named a card`);
});
