import { Box, Flex } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router';

import { GROWTH_PATHS } from './growthContent';

// The standalone /t/:id page has no site footer. This bar is the visitor's
// way back to the canonical page and onward to their own starter.
export const PublicShareCredit = ({ pageHref }: { pageHref: string }) => (
	<Flex
		position="fixed"
		bottom={0}
		left={0}
		right={0}
		zIndex={10000}
		minHeight="44px"
		paddingX={4}
		paddingTop="8px"
		paddingBottom="calc(8px + var(--thingtime-safe-area-bottom, 0px))"
		alignItems="center"
		justifyContent="center"
		gap={3}
		flexWrap="wrap"
		background="var(--tt-card, #fff)"
		borderTop="1px solid var(--tt-border, #e5e5eb)"
		color="var(--tt-ink, #16161a)"
		fontSize="13px"
		lineHeight="1.3"
	>
		<Box
			as="a"
			href={pageHref}
			data-testid="thingtime-credit"
			fontWeight={650}
			color="var(--tt-ink, #16161a)"
			_hover={{ textDecoration: 'underline' }}
			_focusVisible={{ outline: '2px solid var(--tt-ink, #16161a)', outlineOffset: '3px' }}
		>
			Made with Thingtime
		</Box>
		<Box aria-hidden="true" color="var(--tt-muted, #9a9aa6)">
			·
		</Box>
		<Box
			as={RouterLink}
			to={GROWTH_PATHS.start}
			data-testid="thingtime-create-your-own"
			fontWeight={650}
			color="var(--tt-ink, #16161a)"
			_hover={{ textDecoration: 'underline' }}
			_focusVisible={{ outline: '2px solid var(--tt-ink, #16161a)', outlineOffset: '3px' }}
		>
			Create your own
		</Box>
	</Flex>
);

// In-flow credit for a public /p/:id visit, where the site footer also shows.
export const VisitorShareCredit = () => (
	<Flex
		data-testid="thingtime-visitor-credit"
		width="100%"
		minHeight="44px"
		paddingX={4}
		paddingY={3}
		alignItems="center"
		justifyContent="center"
		gap={3}
		flexWrap="wrap"
		background="var(--tt-card, #fff)"
		borderTop="1px solid var(--tt-border, #e5e5eb)"
		color="var(--tt-text, #5a5a66)"
		fontSize="13px"
	>
		<Box as="span" fontWeight={650} color="var(--tt-ink, #16161a)">
			Made with Thingtime
		</Box>
		<Box aria-hidden="true">·</Box>
		<Box
			as={RouterLink}
			to={GROWTH_PATHS.start}
			fontWeight={650}
			color="var(--tt-ink, #16161a)"
			_hover={{ textDecoration: 'underline' }}
			_focusVisible={{ outline: '2px solid var(--tt-ink, #16161a)', outlineOffset: '3px' }}
		>
			Create your own
		</Box>
	</Flex>
);
