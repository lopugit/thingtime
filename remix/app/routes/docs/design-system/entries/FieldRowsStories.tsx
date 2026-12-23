import React from 'react';
import { Box } from '@chakra-ui/react';

import { defaultFieldsDocument, defaultNestedDocument, type ShellNavDocument } from '~/components/Shell/shellNavDocument';
import { ThingFields } from '~/components/Thingtime/ThingFields';
import { ThingNested } from '~/components/Thingtime/ThingNested';
import type { NestedValue } from '~/components/Thingtime/nestedValue';
import { PASSWORD_ENTRY_KIND } from '~/passwords/model';
import { getThingtimeSchema } from '~/schemas/registry';
import { quietStyle } from '~/theme/quiet';
import type { DesignSystemStory } from '../ThingContextMenuStories';
import { PhoneFrame, QRegion, RecipeTable } from './quietStoryKit';

// Live stories for the Field rows entry: the Thingtime fields layout drawing a
// Thing from its schema. Synthetic values only.

const SCHEMA = getThingtimeSchema(PASSWORD_ENTRY_KIND)!;
const SAMPLE = {
	title: 'Example login',
	passwordType: 'login',
	tags: ['work'],
	favorite: true,
	fields: [
		{ id: 'username', label: 'username', type: 'text', value: 'sample@example.invalid' },
		{ id: 'password', label: 'password', type: 'password', value: 'synthetic-sample-only' },
		{ id: 'website', label: 'website', type: 'url', value: 'https://example.invalid' },
		{ id: 'notes', label: 'notes', type: 'notes', value: 'Renews in March.', section: 'Notes' }
	]
};

const ReadingStory = () => (
	<PhoneFrame label="After · reading a Thing">
		<QRegion>
			<ThingFields thing={SAMPLE} schema={SCHEMA} />
		</QRegion>
	</PhoneFrame>
);

const EditingStory = () => {
	const [thing, setThing] = React.useState<Record<string, any>>(SAMPLE);
	return (
		<Box maxWidth="360px" color="var(--tt-ink, #16161a)">
			<span style={quietStyle('sectionLabel')}>Editing · try the handle, the minus and “add another field”</span>
			<Box marginTop="8px">
				<ThingFields thing={thing} schema={SCHEMA} edit onChange={setThing} />
			</Box>
		</Box>
	);
};

// A synthetic Component-shaped Thing: nested Things, a List, and every atomic type.
const NESTED_SAMPLE: NestedValue = {
	name: 'Sample card',
	description: 'A synthetic definition with nested fields.',
	published: true,
	columns: 2,
	render: { tag: 'div', props: { className: 'card', role: 'group' }, children: [{ tag: 'h3', text: '{title}' }, { tag: 'p', text: '{body}' }] },
	args: [{ name: 'title', type: 'string' }, { name: 'body', type: 'string' }],
	notes: null
};
const NESTED_SCHEMA = getThingtimeSchema('component') ?? undefined;

const NestedReadingStory = () => (
	<PhoneFrame label="Nested · reading a Thing">
		<QRegion>
			<ThingNested thing={NESTED_SAMPLE} />
		</QRegion>
	</PhoneFrame>
);

const NestedEditingStory = () => {
	const [thing, setThing] = React.useState<NestedValue>(NESTED_SAMPLE);
	return (
		<Box maxWidth="420px" color="var(--tt-ink, #16161a)">
			<span style={quietStyle('sectionLabel')}>Editing · rename a field, change its type, add one, switch Indent off</span>
			<Box marginTop="8px">
				<ThingNested thing={thing} schema={NESTED_SCHEMA} edit onChange={setThing} />
			</Box>
		</Box>
	);
};

// What someone can save from the Builder: their own template over the same rows.
const ShellPageHost = React.lazy(() => import('~/components/Shell/ShellPageHost'));
const customised = (page: ShellNavDocument, render: Record<string, unknown>) => ({
	Host: ShellPageHost,
	document: {
		...page,
		pageId: 'design-system-example',
		componentsByRef: Object.fromEntries(Object.entries(page.componentsByRef).map(([ref, component]) => [ref, { ...component, crystal: { ...component.crystal, render } }]))
	}
});
const valueSlot = (name: string) => ({ tag: 'div', props: { 'data-user-shell-slot': name, 'data-user-shell-key': '{item.id}' }, children: ['Its value'] });
const CARD = { background: 'var(--tt-surface-alt, #f5f5f7)', color: 'var(--tt-ink, #16161a)', borderRadius: 8, padding: '12px 16px', marginTop: 8 };
const CUSTOM_FIELDS = customised(defaultFieldsDocument(), {
	tag: 'div',
	children: [{
		ttEach: { arg: 'shell.fields.sections', keyField: 'id', node: { tag: 'div', children: [{
			ttEach: { arg: 'item.rows', keyField: 'id', node: { ttIf: {
				arg: 'item.type', op: 'eq', value: 'password',
				then: { tag: 'div', props: { style: CARD }, children: [
					{ tag: 'strong', children: ['{item.name}'] }, valueSlot('fields-value'),
					{ tag: 'button', props: { type: 'button', 'aria-pressed': '{item.revealed}', style: { minHeight: 32, fontWeight: 600 } }, ttAction: '$ui', ttActionInputs: { op: 'command', name: 'fields.reveal', id: '{item.id}' }, children: ['{item.revealLabel}'] }
				] },
				else: { tag: 'div', props: { style: { padding: '8px 16px' } }, children: ['{item.name}', valueSlot('fields-value')] }
			} } }
		}] } }
	}]
});
const CUSTOM_NESTED = customised(defaultNestedDocument(), {
	tag: 'div',
	children: [{ ttEach: { arg: 'shell.nested.rows', keyField: 'id', node: { ttIf: {
		arg: 'item.path', op: 'eq', value: 'name',
		then: { tag: 'div', props: { style: CARD }, children: [{ tag: 'strong', children: ['Called'] }, valueSlot('nested-value')] },
		else: { ttIf: { arg: 'item.kind', op: 'eq', value: 'field', then: { tag: 'div', props: { style: { padding: '8px 16px' } }, children: ['{item.path}', valueSlot('nested-value')] }, else: '' } }
	} } } }]
});

const CustomisedStory = () => (
	<React.Suspense fallback={null}>
		<Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 300px), 1fr))" gap={6} alignItems="start">
			<PhoneFrame label="After · passwords drawn their own way">
				<ThingFields thing={SAMPLE} schema={SCHEMA} own={CUSTOM_FIELDS} />
			</PhoneFrame>
			<PhoneFrame label="After · the name drawn its own way">
				<ThingNested thing={NESTED_SAMPLE} own={CUSTOM_NESTED} />
			</PhoneFrame>
		</Box>
	</React.Suspense>
);

const RecipesStory = () => (
	<Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 260px), 1fr))" gap={6} alignItems="start" color="var(--tt-ink, #16161a)">
		{(['fieldLabel', 'fieldValue', 'fieldRows'] as const).map((recipe) => (
			<Box key={recipe}>
				<span style={quietStyle('sectionLabel')}>{recipe}</span>
				<RecipeTable recipe={recipe} />
			</Box>
		))}
	</Box>
);

export const fieldRowsStories: DesignSystemStory[] = [
	{
		id: 'field-rows-reading',
		title: 'Reading: label over value',
		description:
			'A Thing and its schema, drawn by the Thingtime fields layout. Each field is one row: a small tinted label over the value. The whole row copies the value, an eye reveals a secret, and a link opens. Rows are separated by a hairline, and a secret is not in the page until it is revealed.',
		render: ReadingStory,
		note: 'Empty fields are not shown while reading. Choices, switches and tags from the schema become chips under the heading.'
	},
	{
		id: 'field-rows-editing',
		title: 'Editing: rename, retype, reorder, add',
		description:
			'The same Thing in edit mode. A group is one wash; each row holds a handle (drag it, or open it for Move up, Move down and the field type), the label and value as plain text inputs, and a remove button. “add another field” opens the list of field types the schema allows and puts the cursor in the new label.',
		render: EditingStory,
		note: 'The label and value inputs share one 48px row; clicking anywhere on the row focuses the value. The row, not each input, shows the focus outline.'
	},
	{
		id: 'field-rows-nested-reading',
		title: 'Nested: a Thing inside a Thing',
		description:
			'The nested layout draws any Thing value, at any depth. A value is a label over its text. A nested Thing or List is a disclosure row with its type and size and one trailing chevron. With Indent on, its fields sit behind a single guide hairline; with Indent off they stay flush, on one more layer of shading, under a small breadcrumb such as “render › props”.',
		render: NestedReadingStory,
		note: 'Indent, Expand all and Collapse all sit above the rows. The viewer’s Indent choice is remembered on the device.'
	},
	{
		id: 'field-rows-nested-editing',
		title: 'Nested: name, value type, value',
		description:
			'In edit mode every row is a name input over a value input, then the value type (Text, Number, Yes / No, Thing, List, Empty) and a ⋯ menu for Move up, Move down, Duplicate and Remove. Changing the type keeps the data where it can: a number becomes its text, text holding JSON becomes a Thing. Each Thing and List ends with an add row that offers the schema’s missing fields first and then every value type. A schema names the expected type and choices; it never limits what can be added.',
		render: NestedEditingStory,
		note: 'Used for Thing data on /thing/<id>, the Action program composer and Timeline branch edits. No box inside a box: depth is the guide line or the shading, never a bordered card.'
	},
	{
		id: 'field-rows-customised',
		title: 'Customised: your own rows',
		description:
			'Both layouts are Builder pages. A saved copy draws the same rows from a template: here a password sits on its own wash with a worded button, and a Thing’s name has its own label. One condition on the type, the schema or the path picks the rows to change. The template gets names and types only; the app draws each value in a slot.',
		render: CustomisedStory,
		note: 'Make your copy from Settings, Appearance: Customise password entries in Builder, or Customise Thing data in Builder. Without a copy, the built-in rows above draw.'
	},
	{
		id: 'field-rows-recipes',
		title: 'Recipes',
		description: 'The three recipes the layout adds. The label tint is the link colour mixed towards the ink so it keeps 4.5:1 on a card and on a wash.',
		render: RecipesStory
	}
];
