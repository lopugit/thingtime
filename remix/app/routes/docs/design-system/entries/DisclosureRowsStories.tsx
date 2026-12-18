import React from 'react';
import { Box, Text } from '@chakra-ui/react';
import { ChevronRight } from 'lucide-react';

import { QUIET_MARKER_RULE, quietStyle, quietSx } from '~/theme/quiet';
import type { DesignSystemStory } from '../ThingContextMenuStories';
import { BEFORE, Compare, MONO, PhoneFrame, QCopy, QDisclosure, QRegion, QRow, QSection } from './quietStoryKit';

// Live stories for the Disclosure rows entry: the chevron row itself, the
// rule for when not to fold at all, and how to quiet a native <details> when
// its behaviour (mounted form state, find-in-page) is the reason it exists.

const MARKUP = `<button type="button" aria-expanded="false" aria-controls="people">
  <span>
    <span>People & groups</span>
    <span>1 person or group</span>
  </span>
  <svg aria-hidden="true"><!-- chevron-right, 16px --></svg>
</button>
<div id="people" hidden>…</div>`;

const DisclosureRowStory = () => (
	<Compare>
		<PhoneFrame label="Tap a row">
			<QRegion css={{ 'padding-block': '8px 16px' }}>
				<QSection>
					<QDisclosure first title="People & groups" hint="1 person or group">
						<QRow first css={{ 'min-height': '0', padding: '0' }}>
							<QCopy title="Alice" hint="Owns this vault" />
						</QRow>
					</QDisclosure>
					<QDisclosure title="Sharing link" hint="Off">
						<Text as="p" style={quietStyle('rowHint')}>
							Anyone you send the link to can ask to join. A manager approves each request.
						</Text>
					</QDisclosure>
					<QDisclosure title="Activity" hint="Last opened today">
						<QRow first css={{ 'min-height': '0', padding: '0' }}>
							<QCopy title="Office printer opened" hint="Today, by you" />
						</QRow>
						<QRow css={{ 'min-height': '0', padding: '10px 0 0' }}>
							<QCopy title="Analytics password changed" hint="Monday, by Alice" />
						</QRow>
					</QDisclosure>
				</QSection>
			</QRegion>
		</PhoneFrame>
		<Box minWidth={0}>
			<Text
				fontFamily={MONO}
				fontSize="10px"
				fontWeight={600}
				letterSpacing="0.08em"
				textTransform="uppercase"
				color="var(--tt-muted, #9a9aa6)"
				marginBottom={3}
			>
				The markup it renders
			</Text>
			<Box
				as="pre"
				margin={0}
				padding={4}
				overflowX="auto"
				background="var(--tt-surface-alt, #f5f5f7)"
				borderRadius="var(--tt-radius-md, 12px)"
				color="var(--tt-ink, #16161a)"
				fontFamily={MONO}
				fontSize="12px"
				lineHeight="1.6"
				whiteSpace="pre"
			>
				{MARKUP}
			</Box>
		</Box>
	</Compare>
);

// --- fold only what is long -------------------------------------------------

const FACTS = [
	{ label: 'Website', value: 'printer.local' },
	{ label: 'Username', value: 'printer-admin' },
	{ label: 'Vault', value: 'Alice’s team' }
];

const FoldOrShowStory = () => (
	<Compare>
		<PhoneFrame label="Before · three taps to read three lines">
			<div style={{ display: 'grid', gap: '12px', padding: '16px' }}>
				{FACTS.map((fact) => (
					<details data-native-disclosure key={fact.label} style={BEFORE.surface}>
						<summary style={BEFORE.summary}>
							<strong>{fact.label}</strong>
						</summary>
						<div style={BEFORE.sectionBody}>
							<p style={{ margin: 0 }}>{fact.value}</p>
						</div>
					</details>
				))}
			</div>
		</PhoneFrame>
		<PhoneFrame label="After · nothing to open">
			<QRegion css={{ 'padding-block': '8px' }}>
				<QSection>
					{FACTS.map((fact, index) => (
						<QRow key={fact.label} first={index === 0}>
							<span style={quietStyle('rowHint', { flex: '0 0 96px' })}>{fact.label}</span>
							<span style={quietStyle('rowTitle')}>{fact.value}</span>
						</QRow>
					))}
				</QSection>
			</QRegion>
		</PhoneFrame>
	</Compare>
);

// --- when it has to stay a <details> ----------------------------------------

const QuietDetails = (props: { title: string; hint: string; first?: boolean; children: React.ReactNode }) => (
	<Box
		as="details"
		style={props.first ? undefined : quietStyle('rowDivider')}
		sx={{
			[`& > ${QUIET_MARKER_RULE.selector}`]: QUIET_MARKER_RULE.declarations,
			'&[open] > summary [data-quiet-chevron]': quietStyle('chevronOpen')
		}}
	>
		<Box as="summary" sx={quietSx('disclosure')}>
			<QCopy title={props.title} hint={props.hint} />
			<ChevronRight aria-hidden="true" data-quiet-chevron style={quietStyle('chevron')} />
		</Box>
		<div style={quietStyle('disclosureBody')}>{props.children}</div>
	</Box>
);

const NativeDetailsStory = () => (
	<Compare>
		<PhoneFrame label="Before · browser default">
			<div style={{ display: 'grid', gap: '12px', padding: '16px' }}>
				<details data-native-disclosure style={BEFORE.surface}>
					<summary style={BEFORE.summary}>
						<strong>Password history</strong> <span style={{ fontSize: '13px' }}>4 earlier passwords</span>
					</summary>
					<div style={BEFORE.sectionBody}>
						<label style={{ display: 'grid', gap: '6px' }}>
							<span>Note</span>
							<input defaultValue="" placeholder="Type, close, reopen" style={{ ...BEFORE.control, width: '100%' }} />
						</label>
					</div>
				</details>
			</div>
		</PhoneFrame>
		<PhoneFrame label="After · same element, quiet recipe">
			<QRegion css={{ 'padding-block': '8px' }}>
				<QSection>
					<QuietDetails first title="Password history" hint="4 earlier passwords">
						<input aria-label="Note" defaultValue="" placeholder="Type, close, reopen" style={quietStyle('field')} />
					</QuietDetails>
				</QSection>
			</QRegion>
		</PhoneFrame>
	</Compare>
);

export const disclosureRowsStories: DesignSystemStory[] = [
	{
		id: 'disclosure-row',
		title: 'The disclosure row',
		description:
			'A whole-row button with aria-expanded, a title and a hint on the left, and one 16px chevron on the right that turns a quarter when the row opens. The body starts on the same left edge as the title: opening a row adds content, not indentation.',
		render: DisclosureRowStory,
		note: 'The chevron is QUIET.chevron, a thin line in the hint colour. It is the only affordance: no leading triangle, no border around the row, no fill change at rest.'
	},
	{
		id: 'fold-or-show',
		title: 'Fold only what is long',
		description:
			'A disclosure costs a tap and hides the answer. If the body is three lines or fewer, or the hint already says what the body would say, show it as static rows. Fold a list that grows, a form, or anything most people never need.',
		render: FoldOrShowStory
	},
	{
		id: 'quiet-details',
		title: 'When it has to stay a <details>',
		description:
			'A native <details> keeps its body mounted while closed, so a half-typed form survives, and browsers open it for find-in-page. When that is the reason it exists, keep the element and change its clothes: QUIET.disclosure on the summary, QUIET_MARKER_RULE to drop the triangle in WebKit, and a rule that turns the chevron when [open]. Type in each field, close the section and open it again.',
		render: NativeDetailsStory,
		note: 'Inline css cannot reach ::-webkit-details-marker or [open]. In a Builder Component those two rules go in its tt-style; in React they go in sx, as this story does.'
	}
];
