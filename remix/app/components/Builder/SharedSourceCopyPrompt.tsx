import React from 'react';
import { Button, Flex, Text } from '@chakra-ui/react';
import { useWebpageRuntime } from './webpageRuntime';

// One quiet line under a live Component whose source only loads with its
// owner's account. The button opens the page's own copy dialog
// (useCopyPage via runtime.install), which explains what copying means and
// sends a signed-out viewer to sign in first.
export const SharedSourceCopyPrompt = () => {
	const runtime = useWebpageRuntime();
	if (!runtime.install) return null;
	return (
		<Flex data-testid="shared-source-copy-prompt" alignItems="center" flexWrap="wrap" columnGap={3} rowGap={2} paddingY={2} minWidth={0}>
			<Text margin={0} flex="1 1 16rem" minWidth={0} fontSize="sm" color="var(--tt-text, #5a5a66)">
				This part loads with its owner’s account. Make your own copy to load it with yours.
			</Text>
			<Button variant="outline" isDisabled={runtime.installing} onClick={() => void runtime.install?.()}>
				Copy to my Builder
			</Button>
		</Flex>
	);
};
