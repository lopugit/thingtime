import React from 'react';
import { Box, Button, Checkbox, Input, InputGroup, InputLeftElement, Select, Switch } from '@chakra-ui/react';
import { Search } from 'lucide-react';

import type { DesignSystemStory } from '../ThingContextMenuStories';
import { QCopy, QRow, QSection } from './quietStoryKit';

// Live stories for the Fields and dropdowns entry. Every control is the plain
// themed one: no size, variant or style prop, so a change in the theme or in
// ~/theme/quiet repaints them.

const AUDIENCES = ['Only me', 'Friends', 'Everyone'];
const options = AUDIENCES.map((audience) => <option key={audience}>{audience}</option>);

const ROWS: Array<{ title: string; hint: string; control: React.ReactNode }> = [
	{ title: 'Dropdown (Chakra Select)', hint: '36px, 14px text.', control: <Select aria-label="Audience, Chakra Select">{options}</Select> },
	{
		title: 'Dropdown (plain select)',
		hint: 'The same field and the same open list.',
		control: (
			<select aria-label="Audience, plain select" style={{ width: '100%' }}>
				{options}
			</select>
		)
	},
	{ title: 'Text field', hint: 'A wash, no border, 36px.', control: <Input aria-label="Name" placeholder="Name" /> },
	{
		title: 'Search field',
		hint: 'The text field with an icon in front.',
		control: (
			<InputGroup>
				<InputLeftElement pointerEvents="none">
					<Search size={16} aria-hidden />
				</InputLeftElement>
				<Input type="search" aria-label="Search examples" placeholder="Search…" />
			</InputGroup>
		)
	},
	{ title: 'Tick box (Chakra Checkbox)', hint: '16px with a 14px label.', control: <Checkbox defaultChecked>Remember me</Checkbox> },
	{
		title: 'Tick box (plain input)',
		hint: 'The same 16px box.',
		control: (
			<label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
				<input type="checkbox" defaultChecked /> Remember me
			</label>
		)
	},
	{ title: 'Switch', hint: 'For a setting that applies at once.', control: <Switch aria-label="Notifications" defaultChecked /> },
	{
		title: 'Button',
		hint: 'xs is an alias of sm: both are 32px.',
		control: (
			<Box display="flex" gap="8px">
				<Button size="xs" variant="outline">
					Size xs
				</Button>
				<Button size="sm" variant="outline">
					Size sm
				</Button>
			</Box>
		)
	}
];

const ControlsStory = () => (
	<Box maxWidth="560px" color="var(--tt-ink, #16161a)">
		<QSection>
			{ROWS.map((row, index) => (
				<QRow key={row.title} first={index === 0} css={{ 'flex-wrap': 'wrap', padding: '12px 0' }}>
					<QCopy title={row.title} hint={row.hint} />
					<Box flex="0 0 220px">{row.control}</Box>
				</QRow>
			))}
		</QSection>
	</Box>
);

export const fieldsAndDropdownsStories: DesignSystemStory[] = [
	{
		id: 'one-control-each',
		title: 'One control of each kind',
		description:
			'Every form control with no size, variant or style of its own. The Chakra and plain versions match because both read the same rules. Open a dropdown in Chrome to see the shared list: a card with a check on the chosen option.',
		render: ControlsStory,
		note: 'Safari and Firefox do not support customisable selects yet, so they show the system list.'
	}
];
