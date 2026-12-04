import { Box, Button, Flex, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router';

import { CONTRIBUTION_TERMS, SUPPORTER_TIERS } from './growthContent';
import { GROWTH_BORDER, GROWTH_CARD, GROWTH_FOCUS, GROWTH_INK, GROWTH_SURFACE, GROWTH_TEXT, GrowthShell } from './GrowthChrome';

export const PricingPage = () => (
	<GrowthShell
		eyebrow="Pricing"
		title="Free to use. Support if you want to."
		lede="Thingtime is free while in beta. The tiers below are ways to use it, contribute, or ask about paid help. They are not a checkout, and none of them lists a price Thingtime collects on this page."
	>
		<Box as="section" aria-label="Supporter tiers" display="grid" gridTemplateColumns={['1fr', null, '1fr 1fr']} gap={4}>
			{SUPPORTER_TIERS.map((tier) => (
				<Flex key={tier.id} direction="column" alignItems="flex-start" background={GROWTH_CARD} border={`1px solid ${GROWTH_BORDER}`} borderRadius="16px" padding={[5, 6]} minWidth={0}>
					<Text fontFamily="mono" fontSize="12px" letterSpacing="0.08em" textTransform="uppercase" color={GROWTH_TEXT}>{tier.priceLabel}</Text>
					<Text as="h2" marginTop={3} color={GROWTH_INK} fontSize="22px" fontWeight={700} letterSpacing="-0.03em">{tier.title}</Text>
					<Text color={GROWTH_TEXT} fontSize="15px" lineHeight="1.65" marginTop={3} marginBottom={6}>{tier.copy}</Text>
					{tier.action.external ? (
						<Button
							as="a"
							href={tier.action.href}
							target="_blank"
							rel="noopener noreferrer"
							marginTop="auto"
							width="100%"
							minHeight="44px"
							height="auto"
							padding={3}
							whiteSpace="normal"
							fontSize="14px"
							background={GROWTH_INK}
							color={GROWTH_CARD}
							_hover={{ opacity: 0.88 }}
							_focusVisible={GROWTH_FOCUS}
						>
							{tier.action.label} ↗
						</Button>
					) : (
						<Button
							as={RouterLink}
							to={tier.action.href}
							marginTop="auto"
							width="100%"
							minHeight="44px"
							height="auto"
							padding={3}
							whiteSpace="normal"
							fontSize="14px"
							background={GROWTH_SURFACE}
							color={GROWTH_INK}
							border={`1px solid ${GROWTH_BORDER}`}
							_hover={{ opacity: 0.88 }}
							_focusVisible={GROWTH_FOCUS}
						>
							{tier.action.label}
						</Button>
					)}
				</Flex>
			))}
		</Box>
		<Text color={GROWTH_TEXT} fontSize="13px" lineHeight="1.65" marginTop={5}>
			{CONTRIBUTION_TERMS} Review GoFundMe’s fees and terms at checkout. Paid setup and sponsorship are separate agreements. This page does not process payments.
		</Text>
	</GrowthShell>
);

export default PricingPage;
