import React from 'react';
import { Flex, Switch } from '@chakra-ui/react';
import { useLopu } from '~/components/Lopu/useLopu';
import { SettingRow } from '~/components/Settings/SettingsSection';
import { apiErrorMessage } from '~/hooks/apiFailure';
import { useApi } from '~/hooks/useApi';
import { UserBadgeView } from './UserBadges';
import type { UserBadge } from './userBadgesCore';
import { invalidateUserBadges, setUserBadgeHiddenLocally } from './userBadgesStore';

/** Settings → Profile → Your badges: show or hide each badge you were given. */
export function OwnBadges({ userId, badges }: { userId: string; badges: readonly UserBadge[] }) {
	const api = useApi();
	const lopu = useLopu();
	const [saving, setSaving] = React.useState<ReadonlySet<string>>(new Set());

	const setHidden = async (id: string, hidden: boolean) => {
		setSaving((previous) => new Set(previous).add(id));
		setUserBadgeHiddenLocally(userId, id, hidden);
		try {
			await api.v1.users.badges.setVisibility({ id, hidden });
		} catch (error) {
			setUserBadgeHiddenLocally(userId, id, !hidden);
			lopu({ title: 'Your badge was not changed', description: apiErrorMessage(error, 'Try again.'), status: 'error' });
		} finally {
			invalidateUserBadges(userId);
			setSaving((previous) => new Set([...previous].filter((entry) => entry !== id)));
		}
	};

	return (
		<Flex flexDirection="column" data-testid="own-badges">
			{badges.map(({ assignmentId, hidden, badge }) => {
				const name = badge.name || 'Badge';
				return (
					<SettingRow
						key={assignmentId}
						label={
							<Flex alignItems="center" columnGap={2} rowGap={1} flexWrap="wrap">
								<UserBadgeView badge={badge} />
								<span>{name}</span>
							</Flex>
						}
						hint={badge.description || undefined}
					>
						<Switch
							aria-label={`Show ${name} beside your name`}
							isChecked={!hidden}
							isDisabled={saving.has(assignmentId)}
							onChange={(event) => void setHidden(assignmentId, !event.target.checked)}
						/>
					</SettingRow>
				);
			})}
		</Flex>
	);
}
