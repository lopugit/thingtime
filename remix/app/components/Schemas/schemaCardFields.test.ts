import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { entryToCardSource, registryToCardSource, type BrowseSchemaEntry, type SchemaCardSource } from './schemaBrowseTypes.ts';
// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { COLLAPSED_FIELD_CHIPS, INITIAL_SCHEMA_CARD_UI, commandCard, schemaCardFields, systemThingFields } from './schemaCardFields.ts';
// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { EXAMPLE_SHELL_SCHEMAS_PAGE } from '../Shell/shellScope.ts';
// @ts-ignore Node 24 executes this TypeScript test directly and requires the .ts extension.
import { getThingtimeSchema, thingtimeSchemas } from '../../schemas/registry.ts';

const entry = (overrides: Partial<BrowseSchemaEntry> & { id: string }): BrowseSchemaEntry => ({
	thingtime: ['schema'],
	author: null,
	visibility: 'public',
	acl: ['tt:all'],
	targetId: null,
	crystal: { name: overrides.id, fields: [] },
	tags: [],
	createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
	updatedAt: '',
	reactionCounts: {},
	viewerReactions: [],
	saved: false,
	usageCount: 0,
	...overrides
});

const community = (overrides: Partial<BrowseSchemaEntry> & { id: string }): SchemaCardSource => {
	const card = entryToCardSource(entry(overrides));
	assert.ok(card, 'entry did not make a card');
	return card;
};

const tenFields = ['species', 'site', 'count', 'seenAt', 'notes', 'weather', 'observer', 'photo', 'confirmed', 'habitat'].map((name, i) => ({
	name,
	type: i === 2 ? 'number' : 'string',
	...(i < 2 ? { required: true } : {}),
	description: `The ${name}`
}));

test('schemaCardFields: a community schema as the fields its row template draws', () => {
	const source = community({
		id: 'sightings',
		crystal: { name: 'Sightings', description: 'A bird sighting.', fields: tenFields, forkOf: 'schema-post' },
		author: { id: 'u1', username: 'ada', displayName: 'Ada', avatarUrl: null },
		usageCount: 3
	});
	const card = schemaCardFields(source, INITIAL_SCHEMA_CARD_UI);
	// Every field the Builder scope declares is there.
	assert.deepEqual(Object.keys(card).sort(), Object.keys(EXAMPLE_SHELL_SCHEMAS_PAGE.cards[0]).sort());
	assert.equal(card.id, 'sightings');
	assert.equal(card.title, 'Sightings');
	assert.equal(card.href, '/schemas/sightings');
	assert.equal(card.origin, '🌱 Community');
	assert.equal(card.platform, false);
	assert.equal(card.uses, 3);
	assert.equal(card.forked, true);
	assert.equal(card.author, 'Ada');
	assert.equal(card.authorDetail, '');
	assert.equal(card.time, '2h');
	assert.equal(card.description, 'A bird sighting.');
	// A community schema describes a data crystal: it inherits Thing and Data.
	assert.deepEqual(
		card.inherits.map(({ id, title }) => [id, title]),
		[
			['thing', getThingtimeSchema('thing')?.title],
			['data', getThingtimeSchema('data')?.title]
		]
	);
	assert.equal(card.inherits[0].summary, getThingtimeSchema('thing')?.summary || '');
	// The first eight field chips, then "+2 more".
	assert.equal(card.fields.length, COLLAPSED_FIELD_CHIPS);
	assert.deepEqual(card.fields[0], { path: 'species', type: 'text', required: true, system: false, description: 'The species' });
	assert.deepEqual(card.fields[2], { path: 'count', type: 'number', required: false, system: false, description: 'The count' });
	assert.deepEqual(card.fieldsMore, { visible: true, label: '+2 more' });
	assert.equal(card.creatable, true);
	assert.deepEqual(card.create, { via: '', thingtime: '"data"', target: false, crystal: `schema, ${tenFields.map((field) => field.name).join(', ')}` });
	assert.deepEqual(
		card.adds.map(({ name }) => name),
		systemThingFields().map((field) => field.name)
	);
	assert.ok(card.adds.length > 0 && card.adds.every(({ type }) => type));
	assert.equal(card.community, true);
	assert.equal(card.searchable, true);
	assert.equal(card.docsHref, '');
});

test('schemaCardFields: an opened card shows every field and offers "show less"', () => {
	const source = community({ id: 'sightings', crystal: { name: 'Sightings', fields: tenFields } });
	const open = schemaCardFields(source, { ...INITIAL_SCHEMA_CARD_UI, fieldsOpen: true });
	assert.equal(open.fields.length, tenFields.length);
	assert.deepEqual(open.fieldsMore, { visible: true, label: 'show less' });
	// Eight fields or fewer: no toggle.
	const few = schemaCardFields(community({ id: 'few', crystal: { name: 'Few', fields: tenFields.slice(0, COLLAPSED_FIELD_CHIPS) } }), INITIAL_SCHEMA_CARD_UI);
	assert.equal(few.fieldsMore.visible, false);
	assert.equal(few.fields.length, COLLAPSED_FIELD_CHIPS);
});

test('schemaCardFields: authors — a temporary account shows its detail, a missing one is "anon"', () => {
	const temporary = schemaCardFields(community({ id: 'temp', crystal: { name: 'Temp', fields: [] }, author: { id: 'u2', username: 'guest1', displayName: null, temporary: true, avatarUrl: null } }), INITIAL_SCHEMA_CARD_UI);
	assert.ok(temporary.author);
	assert.ok(temporary.authorDetail, 'a temporary account carries its detail');
	const anon = schemaCardFields(community({ id: 'anon', crystal: { name: 'Anon', fields: [] } }), INITIAL_SCHEMA_CARD_UI);
	assert.equal(anon.author, 'anon');
	assert.equal(anon.authorDetail, '');
	// Fieldless: nothing to search by, nothing to show.
	assert.equal(anon.searchable, false);
	assert.deepEqual(anon.fields, []);
	assert.equal(anon.fieldsMore.visible, false);
	assert.equal(anon.forked, false);
	assert.equal(anon.uses, 0);
});

test('schemaCardFields: platform schemas — no byline, Docs, and the root Thing schema has no create shape', () => {
	const post = schemaCardFields(registryToCardSource(getThingtimeSchema('post')!), INITIAL_SCHEMA_CARD_UI);
	assert.equal(post.id, 'builtin:post');
	assert.equal(post.href, '/schemas/builtin%3Apost');
	assert.equal(post.origin, '🏛 Platform');
	assert.equal(post.platform, true);
	assert.equal(post.author, '');
	assert.equal(post.time, '');
	assert.equal(post.community, false);
	assert.equal(post.docsHref, '/docs/schemas#schema-post');
	assert.equal(post.creatable, true);
	assert.equal(post.inherits[0].id, 'thing');
	assert.ok(post.create.thingtime.includes('"post"'));
	assert.ok(post.adds.length > 0);

	const root = thingtimeSchemas.find((schema) => schema.kind === 'root');
	assert.ok(root, 'the registry has a root Thing schema');
	const thing = schemaCardFields(registryToCardSource(root), INITIAL_SCHEMA_CARD_UI);
	assert.equal(thing.creatable, false);
	assert.deepEqual(thing.inherits, []);
	assert.deepEqual(thing.adds, []);
	assert.equal(thing.create.thingtime, '');
	// A system-stamped field is a dimmed chip with a gear.
	const stamped = schemaCardFields({ ...registryToCardSource(root), fields: [{ name: 'stamp', type: 'string', system: true } as never] }, INITIAL_SCHEMA_CARD_UI);
	assert.deepEqual(stamped.fields, [{ path: 'stamp', type: 'text', required: false, system: true, description: '' }]);

	// A schema created through its own route shows that route instead of the shape chips.
	const via = thingtimeSchemas.find((schema) => schema.createdVia && schema.kind !== 'root');
	if (via) assert.equal(schemaCardFields(registryToCardSource(via), INITIAL_SCHEMA_CARD_UI).create.via, via.createdVia);
	const targeted = thingtimeSchemas.find((schema) => schema.requiresTarget && !schema.createdVia);
	if (targeted) assert.equal(schemaCardFields(registryToCardSource(targeted), INITIAL_SCHEMA_CARD_UI).create.target, true);
});

test('commandCard: only a card on the page, named by its key', () => {
	const cards = [{ key: 'builtin:post' }, { key: 'abc' }];
	assert.equal(commandCard(cards, { id: 'abc' }), cards[1]);
	assert.equal(commandCard(cards, { id: 'builtin:post' }), cards[0]);
	assert.equal(commandCard(cards, { id: 'missing' }), null);
	assert.equal(commandCard(cards, { id: 42 }), null);
	assert.equal(commandCard(cards, {}), null);
});
