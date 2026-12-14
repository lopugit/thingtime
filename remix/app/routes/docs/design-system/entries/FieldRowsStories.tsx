import React from 'react';
import { Box } from '@chakra-ui/react';

import { ThingFields } from '~/components/Thingtime/ThingFields';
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

const RecipesStory = () => (
	<Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 260px), 1fr))" gap={6} alignItems="start" color="var(--tt-ink, #16161a)">
		{(['fieldLabel', 'fieldValue', 'fieldGroup'] as const).map((recipe) => (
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
		id: 'field-rows-recipes',
		title: 'Recipes',
		description: 'The three recipes the layout adds. The label tint is the link colour mixed towards the ink so it keeps 4.5:1 on a card and on a wash.',
		render: RecipesStory
	}
];
