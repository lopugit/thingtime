import { Box, Flex, Text } from '@chakra-ui/react';
import React from 'react';
import { Link as RouterLink } from 'react-router';

import { PageShell } from '~/components/Layout/PageShell';

import { GROWTH_LINKS } from './growthContent';

export const GROWTH_INK = 'var(--tt-ink, #16161a)';
export const GROWTH_TEXT = 'var(--tt-text, #5a5a66)';
export const GROWTH_BORDER = 'var(--tt-border, #e5e5eb)';
export const GROWTH_CARD = 'var(--tt-card, #fff)';
export const GROWTH_SURFACE = 'var(--tt-surface, #fafafb)';
export const GROWTH_FOCUS = { outline: `2px solid ${GROWTH_INK}`, outlineOffset: '3px' };

export const GrowthShell = ({
	eyebrow,
	title,
	lede,
	children
}: {
	eyebrow: string;
	title: string;
	lede: string;
	children: React.ReactNode;
}) => (
	<PageShell width={1100} columnProps={{ rowGap: 0, paddingX: [5, 8], paddingBottom: [12, 20] }}>
		<Flex as="header" direction="column" alignItems="flex-start" paddingTop={[10, 16]} paddingBottom={[8, 10]}>
			<Box as={RouterLink} to="/" color={GROWTH_TEXT} fontSize="13px" marginBottom={8} _hover={{ color: GROWTH_INK }} _focusVisible={GROWTH_FOCUS}>
				← Back to Thingtime
			</Box>
			<Text fontFamily="mono" fontSize="11px" fontWeight={600} letterSpacing="0.12em" color={GROWTH_TEXT} textTransform="uppercase">
				{eyebrow}
			</Text>
			<Text as="h1" marginTop={4} maxWidth="820px" color={GROWTH_INK} fontFamily="heading" fontSize={['36px', '52px', '60px']} fontWeight={700} letterSpacing="-0.05em" lineHeight="1.05">
				{title}
			</Text>
			<Text color={GROWTH_TEXT} fontSize={['16px', '18px']} lineHeight="1.7" maxWidth="680px" marginTop={5}>
				{lede}
			</Text>
		</Flex>
		{children}
		<GrowthLinkRow />
	</PageShell>
);

export const GrowthLinkRow = () => (
	<Flex as="nav" aria-label="Thingtime growth pages" gap={3} flexWrap="wrap" marginTop={[12, 16]} paddingTop={6} borderTop={`1px solid ${GROWTH_BORDER}`}>
		{GROWTH_LINKS.map((link) => (
			<Box
				key={link.href}
				as={RouterLink}
				to={link.href}
				fontSize="13px"
				fontWeight={600}
				color={GROWTH_INK}
				padding="8px 12px"
				border={`1px solid ${GROWTH_BORDER}`}
				borderRadius="999px"
				background={GROWTH_CARD}
				_hover={{ borderColor: GROWTH_INK }}
				_focusVisible={GROWTH_FOCUS}
			>
				{link.label}
			</Box>
		))}
	</Flex>
);

export const GrowthSectionTitle = ({ children, id }: { children: React.ReactNode; id?: string }) => (
	<Text as="h2" id={id} color={GROWTH_INK} fontSize={['22px', '28px']} fontWeight={700} letterSpacing="-0.03em" lineHeight="1.2">
		{children}
	</Text>
);
