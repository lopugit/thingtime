import React from 'react';

import { QuietButton } from '~/components/Quiet';

/** The small grey "Don't show again" of every toast, bell row and history row. */
export const DontShowAgain = (props: { about: string; onPress: () => void; css?: Record<string, string> }) => (
	<QuietButton
		weight="buttonAside"
		css={props.css}
		data-dont-show-again=""
		aria-label={`Don't show again: ${props.about}`}
		onClick={props.onPress}
	>
		Don't show again
	</QuietButton>
);
