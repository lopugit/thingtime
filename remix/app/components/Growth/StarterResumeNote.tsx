import { Box, Text } from '@chakra-ui/react';
import React from 'react';
import { Link as RouterLink } from 'react-router';

import { GROWTH_FOCUS, GROWTH_INK, GROWTH_TEXT } from './GrowthChrome';
import { resumeStarterHref, STARTER_DRAFT_STORAGE_KEY } from './growthContent';

// After registration, the browser draft is still here. Point back at it.
export const StarterResumeNote = () => {
	const [href, setHref] = React.useState<string | null>(null);
	React.useEffect(() => {
		try {
			setHref(resumeStarterHref(window.sessionStorage.getItem(STARTER_DRAFT_STORAGE_KEY)));
		} catch {
			setHref(null);
		}
	}, []);
	if (!href) return null;
	return (
		<Text fontSize="xs" color={GROWTH_TEXT}>
			Your starter is still in this browser.{' '}
			<Box as={RouterLink} to={href} color={GROWTH_INK} fontWeight={700} textDecoration="underline" _focusVisible={GROWTH_FOCUS}>
				Open it
			</Box>
		</Text>
	);
};
