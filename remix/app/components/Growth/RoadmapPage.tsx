import { Box, Flex, Text } from '@chakra-ui/react';

import { PUBLIC_CHANGELOG, ROADMAP } from './growthContent';
import { GROWTH_BORDER, GROWTH_CARD, GROWTH_INK, GROWTH_TEXT, GrowthSectionTitle, GrowthShell } from './GrowthChrome';

const columns = [
	{ id: 'now', title: 'Now', note: 'In the product today.', items: ROADMAP.now },
	{ id: 'next', title: 'Next', note: 'Direction, not a delivery promise.', items: ROADMAP.next },
	{ id: 'later', title: 'Later', note: 'Only if it still earns its place.', items: ROADMAP.later }
] as const;

export const RoadmapPage = () => (
	<GrowthShell
		eyebrow="Roadmap"
		title="What exists, and what is next."
		lede="Now is what you can use. Next and later are intentions. They are not dates, and they are not a commitment that a feature will ship."
	>
		<Box as="section" aria-label="Roadmap" display="grid" gridTemplateColumns={['1fr', null, '1fr 1fr 1fr']} gap={4}>
			{columns.map((column) => (
				<Flex key={column.id} direction="column" gap={4} minWidth={0}>
					<Box>
						<GrowthSectionTitle>{column.title}</GrowthSectionTitle>
						<Text color={GROWTH_TEXT} fontSize="13px" marginTop={2}>{column.note}</Text>
					</Box>
					{column.items.map((item) => (
						<Box key={item.title} background={GROWTH_CARD} border={`1px solid ${GROWTH_BORDER}`} borderRadius="14px" padding={4}>
							<Text as="h3" color={GROWTH_INK} fontSize="16px" fontWeight={700} letterSpacing="-0.02em">{item.title}</Text>
							<Text color={GROWTH_TEXT} fontSize="14px" lineHeight="1.6" marginTop={2}>{item.copy}</Text>
						</Box>
					))}
				</Flex>
			))}
		</Box>

		<Box as="section" aria-labelledby="changelog-title" marginTop={[12, 16]}>
			<GrowthSectionTitle id="changelog-title">Recently in the product</GrowthSectionTitle>
			<Text color={GROWTH_TEXT} fontSize="14px" lineHeight="1.6" marginTop={3} maxWidth="640px">
				A short public list. The engineering changelog in the repository is the detailed record.
			</Text>
			<Flex direction="column" gap={3} marginTop={5}>
				{PUBLIC_CHANGELOG.map((item) => (
					<Box key={item.title} background={GROWTH_CARD} border={`1px solid ${GROWTH_BORDER}`} borderRadius="14px" padding={4}>
						<Text as="h3" color={GROWTH_INK} fontSize="16px" fontWeight={700}>{item.title}</Text>
						<Text color={GROWTH_TEXT} fontSize="14px" lineHeight="1.6" marginTop={2}>{item.copy}</Text>
					</Box>
				))}
			</Flex>
		</Box>
	</GrowthShell>
);

export default RoadmapPage;
