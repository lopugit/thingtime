import React from 'react';
import { Box, Text } from '@chakra-ui/react';

import { QUIET_STATES, quietStyle } from '~/theme/quiet';
import type { DesignSystemStory } from '../ThingContextMenuStories';
import { BEFORE, MONO, QButton, QCopy, QRow, QSection } from './quietStoryKit';

// Live stories for the Button weights entry: the four weights, the same three
// moments from the password screens re-weighted, and every weight in every
// state. All buttons are the QUIET.button* recipes, unmodified.

const WEIGHTS = [
	{
		weight: 'buttonPrimary',
		label: 'Add a password',
		name: 'Primary',
		use: 'The one thing this region is for. One per region, or none.'
	},
	{
		weight: 'buttonQuiet',
		label: 'Set up',
		name: 'Quiet',
		use: 'Any other action that should still look pressable.'
	},
	{
		weight: 'buttonPlain',
		label: 'Keep my access',
		name: 'Plain',
		use: 'Cancel, dismiss, navigate, and secondary actions beside a heading.'
	},
	{
		weight: 'buttonPlainDanger',
		label: 'Leave vault',
		name: 'Plain danger',
		use: 'A destructive action at rest. It asks before it does anything.'
	},
	{
		weight: 'buttonAside',
		label: "Don't show again",
		name: 'Aside',
		use: 'A small grey option below everything else, such as turning a message off.'
	},
	{
		weight: 'buttonDanger',
		label: 'Leave vault',
		name: 'Danger',
		use: 'Only the confirming press of a destructive action.'
	}
] as const;

const WeightsStory = () => (
	<Box maxWidth="560px" color="var(--tt-ink, #16161a)">
		<QSection>
			{WEIGHTS.map((entry, index) => (
				<QRow key={entry.weight} first={index === 0} css={{ 'flex-wrap': 'wrap', padding: '12px 0' }}>
					<QCopy title={entry.name} hint={entry.use} />
					<span style={{ display: 'flex', flex: '0 0 160px', justifyContent: 'flex-end' }}>
						<QButton weight={entry.weight}>{entry.label}</QButton>
					</span>
				</QRow>
			))}
		</QSection>
	</Box>
);

// --- the same three moments, re-weighted ------------------------------------

const Label = (props: { children: React.ReactNode }) => (
	<Text
		fontFamily={MONO}
		fontSize="10px"
		fontWeight={600}
		letterSpacing="0.08em"
		textTransform="uppercase"
		color="var(--tt-muted, #9a9aa6)"
	>
		{props.children}
	</Text>
);

const MOMENTS: Array<{ title: string; why: string; before: React.ReactNode; after: React.ReactNode }> = [
	{
		title: 'Confirming a destructive action',
		why: 'Two equal outlines made the reader compare labels to find the safe one. The confirming press is the only filled button; the way out is plain.',
		before: (
			<>
				<button type="button" style={{ ...BEFORE.control, color: 'var(--tt-danger, #b42318)' }}>
					Leave vault
				</button>
				<button type="button" style={BEFORE.control}>
					Keep my access
				</button>
			</>
		),
		after: (
			<>
				<QButton weight="buttonDanger">Leave vault</QButton>
				<QButton weight="buttonPlain">Keep my access</QButton>
			</>
		)
	},
	{
		title: 'A one-time setup prompt',
		why: 'Setup is optional, so it is quiet: a wash says “pressable” without competing with the list below it.',
		before: (
			<button type="button" style={BEFORE.control}>
				Set up passkeys
			</button>
		),
		after: <QButton weight="buttonQuiet">Set up passkeys</QButton>
	},
	{
		title: 'A secondary action beside a control',
		why: 'An outlined button beside an outlined select reads as two fields. Plain text is enough when the position already says “action”.',
		before: (
			<>
				<select aria-label="Vault" style={BEFORE.control}>
					<option>All items</option>
				</select>
				<button type="button" style={BEFORE.control}>
					New vault
				</button>
			</>
		),
		after: (
			<>
				<select aria-label="Vault" style={quietStyle('field', { width: 'auto' })}>
					<option>All items</option>
				</select>
				<QButton weight="buttonPlain">New vault</QButton>
			</>
		)
	}
];

const MomentsStory = () => (
	<Box maxWidth="720px" color="var(--tt-ink, #16161a)">
		<QSection>
			{MOMENTS.map((moment, index) => (
				<QRow key={moment.title} first={index === 0} css={{ display: 'grid', gap: '12px', padding: '16px 0' }}>
					<QCopy title={moment.title} hint={moment.why} />
					<Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 240px), 1fr))" gap={4}>
						<Box display="grid" gap={2}>
							<Label>Before</Label>
							<Box display="flex" flexWrap="wrap" gap="8px" alignItems="center">
								{moment.before}
							</Box>
						</Box>
						<Box display="grid" gap={2}>
							<Label>After</Label>
							<Box display="flex" flexWrap="wrap" gap="8px" alignItems="center">
								{moment.after}
							</Box>
						</Box>
					</Box>
				</QRow>
			))}
		</QSection>
	</Box>
);

// --- every weight in every state --------------------------------------------

const STATE_COLUMNS = ['Rest', 'Hover', 'Focus', 'Disabled'] as const;

// A resting button with one state's declarations laid over it, so the matrix
// shows states that normally need a pointer or a keyboard to appear.
const Frozen = (props: { weight: (typeof WEIGHTS)[number]['weight']; state: (typeof STATE_COLUMNS)[number]; label: string }) => {
	const states = QUIET_STATES[props.weight];
	const overlay =
		props.state === 'Hover'
			? states?.hover
			: props.state === 'Focus'
				? states?.['focus-visible']
				: props.state === 'Disabled'
					? states?.disabled
					: undefined;
	return (
		<button type="button" tabIndex={-1} aria-hidden="true" style={{ ...quietStyle(props.weight, overlay), pointerEvents: 'none' }}>
			{props.label}
		</button>
	);
};

const StatesStory = () => (
	<Box overflowX="auto" color="var(--tt-ink, #16161a)">
		<Box display="grid" gridTemplateColumns="96px repeat(4, minmax(132px, 1fr))" columnGap={4} rowGap={4} alignItems="center" minWidth="680px">
			<span />
			{STATE_COLUMNS.map((state) => (
				<Label key={state}>{state}</Label>
			))}
			{WEIGHTS.map((entry) => (
				<React.Fragment key={entry.weight}>
					<Text fontSize="13px" color="var(--tt-text, #5a5a66)">
						{entry.name}
					</Text>
					{STATE_COLUMNS.map((state) => (
						<Box key={state}>
							<Frozen weight={entry.weight} state={state} label={entry.label} />
						</Box>
					))}
				</React.Fragment>
			))}
		</Box>
	</Box>
);

export const buttonWeightsStories: DesignSystemStory[] = [
	{
		id: 'weights',
		title: 'Weights, not outlines',
		description:
			'A button says how much it matters by how much ink it carries: filled, washed, or text only. None of the weights has a border, and all of them are the same 32px tall with 12px horizontal padding, so removing the outline costs nothing in reach.',
		render: WeightsStory
	},
	{
		id: 'moments',
		title: 'Three moments, re-weighted',
		description:
			'The three button groups from the password screens. Before, every button used the same bordered control, so a destructive action, its cancel, an optional setup and a secondary create all looked alike. After, each takes the weight its consequence deserves.',
		render: MomentsStory
	},
	{
		id: 'states',
		title: 'Every weight in every state',
		description:
			'Rest, hover, keyboard focus and disabled for each weight, frozen so they can be compared. Hover moves one step along the fill ramp; focus is always the same 2px accent outline; disabled is half opacity.',
		render: StatesStory,
		note: 'The state declarations come from QUIET_STATES. quietSx() applies them in React, and quietStateRules() returns them as tt-style rules for a Builder Component.'
	}
];
