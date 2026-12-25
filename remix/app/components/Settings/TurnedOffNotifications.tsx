import React from 'react';
import { Switch, Text } from '@chakra-ui/react';

import { useLopu } from '~/components/Lopu/useLopu';
import { describeMute } from '~/components/Notifications/noticeMuteCopy';
import { refreshNotificationMutes, turnOnNotices, useNotificationMutes } from '~/components/Notifications/notificationMutes.client';
import { QuietButton, QuietCopy, QuietRow } from '~/components/Quiet';
import { SettingsSection } from './SettingsSection';

// Rows are drawn in batches; there is no limit on how many things are off.
const BATCH = 50;

/** Settings → Notifications → Turned off: everything "Don't show again" stopped. */
export const TurnedOffNotifications = ({ userId }: { userId: string }) => {
	const lopu = useLopu();
	const mutes = useNotificationMutes(userId);
	const [shown, setShown] = React.useState(BATCH);

	React.useEffect(() => {
		refreshNotificationMutes(userId).catch(() => {});
	}, [userId]);

	const turnOn = (which: string[] | 'all') =>
		turnOnNotices(userId, which).catch((error) =>
			lopu({ title: 'Could not turn it back on', description: error instanceof Error ? error.message : undefined, status: 'error', duration: 6000 })
		);

	return (
		<SettingsSection
			eyebrow="Turned off"
			description="What you stopped with “Don't show again”. It is still saved in your history."
			summary={mutes.length ? `${mutes.length.toLocaleString()} turned off` : undefined}
		>
			<div data-testid="turned-off-notifications">
				{mutes.slice(0, shown).map((mute, index) => {
					const { title, hint } = describeMute(mute);
					return (
						<QuietRow key={mute.id} first={!index}>
							<QuietCopy title={title} hint={hint} />
							<Switch flexShrink={0} aria-label={`Turn back on: ${title}, ${hint}`} isChecked={false} isDisabled={mute.id.startsWith('draft-')} onChange={() => void turnOn([mute.id])} />
						</QuietRow>
					);
				})}
				{!mutes.length && (
					<Text fontSize="sm" color="var(--tt-text, #5a5a66)">
						Nothing is turned off.
					</Text>
				)}
				{mutes.length > shown && (
					<QuietButton weight="buttonPlain" css={{ 'margin-inline-start': '-8px' }} onClick={() => setShown(shown + BATCH)}>
						Show more
					</QuietButton>
				)}
			</div>
			{mutes.length > 1 && (
				<div>
					<QuietButton weight="buttonQuiet" onClick={() => void turnOn('all')}>
						Turn all back on
					</QuietButton>
				</div>
			)}
		</SettingsSection>
	);
};
