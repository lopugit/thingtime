import React from 'react';
import { Box, Flex, Text } from '@chakra-ui/react';
import { NameWithSlot, UserBadgeRow, type UserBadgeSize } from '~/components/Badges/UserBadges';
import type { UserBadgeDefinition } from '~/components/Badges/userBadgesCore';
import type { DesignSystemStory } from '../ThingContextMenuStories';

// Live stories for the User badges entry: the real row and name layout, fed
// synthetic badges. Real badges are saved Things; none is defined in source.

const component = {
	render: {
		tag: 'tt-style',
		props: {
			rules: [
				{
					selector: '.sample',
					declarations: {
						display: 'inline-block',
						padding: '0 0.5em',
						'border-radius': '99px',
						background: 'var(--tt-surface-alt, #f5f5f7)',
						color: 'var(--tt-ink, #16161a)',
						'white-space': 'nowrap'
					}
				}
			]
		},
		children: [{ tag: 'span', props: { className: 'sample' }, children: ['{label}'] }]
	},
	args: { label: 'Label' }
};
const sample = (label: string): UserBadgeDefinition => ({ id: `story-${label}`, name: label, description: 'A sample badge', thing: { label }, component });
const ONE = [sample('Example')];
const TWO = [sample('Example'), sample('Second')];

const Name = (props: { name: string; badges: readonly UserBadgeDefinition[]; size?: UserBadgeSize }) => (
	<NameWithSlot slot={<UserBadgeRow badges={props.badges} size={props.size} />}>
		<Text fontSize={props.size === 'xs' ? 'xs' : 'sm'} fontWeight={700} color="var(--tt-ink, #16161a)" noOfLines={1} wordBreak="break-all">
			{props.name}
		</Text>
	</NameWithSlot>
);

const SizesStory = () => (
	<Flex flexDirection="column" rowGap={3}>
		<Name name="Petal" badges={TWO} />
		<Name name="Petal" badges={TWO} size="xs" />
		<Name name="Petal" badges={[]} />
	</Flex>
);

const LongNameStory = () => (
	<Box width="240px" maxWidth="100%">
		<Name name={'a-very-long-handle-'.repeat(3)} badges={ONE} />
	</Box>
);

export const userBadgesStories: DesignSystemStory[] = [
	{
		id: 'user-badge-sizes',
		title: 'Beside a name',
		description: 'The sm size beside post authors and profile names, the xs size beside comment and shared-post authors, and a person with no badges, whose name leaves no gap.',
		render: SizesStory
	},
	{
		id: 'user-badge-long-name',
		title: 'A long name',
		description: 'The name shortens first, so the badge stays whole and the row never grows wider than its container.',
		render: LongNameStory
	}
];
