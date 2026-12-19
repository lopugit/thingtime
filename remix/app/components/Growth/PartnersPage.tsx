import { Box, Button, Flex, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router';

import { SUPPORT_PATH } from '~/components/Support/supportContent';

import { CONTRIBUTION_TERMS, PARTNER_EMAIL, TRACTION_PLACEHOLDERS } from './growthContent';
import { GROWTH_BORDER, GROWTH_CARD, GROWTH_FOCUS, GROWTH_INK, GROWTH_SURFACE, GROWTH_TEXT, GrowthSectionTitle, GrowthShell } from './GrowthChrome';

const Placeholder = ({ label, value }: { label: string; value: string }) => (
	<Flex direction="column" gap={2} background={GROWTH_SURFACE} border={`1px dashed ${GROWTH_BORDER}`} borderRadius="12px" padding={4} minWidth={0}>
		<Text fontSize="12px" fontWeight={600} color={GROWTH_TEXT}>{label}</Text>
		<Text fontFamily="mono" fontSize="18px" color={GROWTH_INK}>{value}</Text>
	</Flex>
);

export const PartnersPage = () => (
	<GrowthShell
		eyebrow="Partners, backers, investors"
		title="Help Thingtime keep going."
		lede="Thingtime is a place to keep everyday information — a car, a tool, a recipe, a note — as something you can edit and share. It runs on the web, on iOS, in Raycast and through a REST API."
	>
		<Box as="section" aria-labelledby="partner-mission-title">
			<GrowthSectionTitle id="partner-mission-title">What this is</GrowthSectionTitle>
			<Text color={GROWTH_TEXT} fontSize="16px" lineHeight="1.7" marginTop={4} maxWidth="720px">
				The founder describes Thingtime as a nonprofit project: a GUI for the internet, where the things people care about stay structured and shareable. This page does not state a tax status, a registration, a valuation or a fundraising total. Confirm those with the organizer before you rely on them.
			</Text>
		</Box>

		<Box as="section" aria-labelledby="partner-traction-title" marginTop={[10, 12]}>
			<GrowthSectionTitle id="partner-traction-title">Traction</GrowthSectionTitle>
			<Text color={GROWTH_TEXT} fontSize="15px" lineHeight="1.7" marginTop={3} maxWidth="720px">
				These slots are empty on purpose. They are not measurements. The founder replaces each [fill in] with a sourced figure before sharing this page as evidence.
			</Text>
			<Box marginTop={5} display="grid" gridTemplateColumns={['1fr', '1fr 1fr']} gap={3}>
				{TRACTION_PLACEHOLDERS.map((item) => (
					<Placeholder key={item.label} label={item.label} value={item.value} />
				))}
			</Box>
		</Box>

		<Box as="section" aria-labelledby="partner-ways-title" marginTop={[10, 12]}>
			<GrowthSectionTitle id="partner-ways-title">Ways to take part</GrowthSectionTitle>
			<Box marginTop={5} display="grid" gridTemplateColumns={['1fr', null, '1fr 1fr 1fr']} gap={4}>
				{[
					{ title: 'Contribute', copy: 'Give once or monthly on the existing GoFundMe. That money supports the project. It does not buy a feature, credit or service.', href: '/pricing', label: 'See how support works' },
					{ title: 'Sponsor', copy: 'Offer funding, infrastructure or service credits from a business. Terms, including any recognition, are agreed before a commitment.', href: `${SUPPORT_PATH}?inquiry=sponsorship`, label: 'Discuss sponsorship' },
					{ title: 'Talk with us', copy: 'Introductions, partnerships and investment conversations start by email. There is no public round on this page.', href: `${SUPPORT_PATH}?inquiry=partner`, label: 'Write to Thingtime' }
				].map((item) => (
					<Flex key={item.title} direction="column" alignItems="flex-start" background={GROWTH_CARD} border={`1px solid ${GROWTH_BORDER}`} borderRadius="16px" padding={5}>
						<Text as="h3" color={GROWTH_INK} fontSize="18px" fontWeight={700}>{item.title}</Text>
						<Text color={GROWTH_TEXT} fontSize="14px" lineHeight="1.65" marginTop={3} marginBottom={5}>{item.copy}</Text>
						<Button as={RouterLink} to={item.href} marginTop="auto" minHeight="42px" fontSize="13px" background={GROWTH_SURFACE} color={GROWTH_INK} border={`1px solid ${GROWTH_BORDER}`} _hover={{ borderColor: GROWTH_INK }} _focusVisible={GROWTH_FOCUS}>
							{item.label}
						</Button>
					</Flex>
				))}
			</Box>
		</Box>

		<Box as="section" aria-labelledby="partner-contact-title" marginTop={[10, 12]} padding={6} border={`1px solid ${GROWTH_BORDER}`} borderRadius="16px" background={GROWTH_CARD}>
			<GrowthSectionTitle id="partner-contact-title">Contact</GrowthSectionTitle>
			<Text color={GROWTH_TEXT} fontSize="15px" lineHeight="1.7" marginTop={3}>
				Write to{' '}
				<Box as="a" href={`mailto:${PARTNER_EMAIL}`} color={GROWTH_INK} textDecoration="underline" _focusVisible={GROWTH_FOCUS}>{PARTNER_EMAIL}</Box>
				. Say who you are and what you have in mind. We will reply as we can. {CONTRIBUTION_TERMS}
			</Text>
		</Box>
	</GrowthShell>
);

export default PartnersPage;
