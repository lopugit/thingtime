import React from 'react';
import { Box, Flex } from '@chakra-ui/react';
import { BlockErrorBoundary } from '~/components/Builder/BlockErrorBoundary';
import { RenderComponentDisplay } from '~/components/Thingtime/RenderComponentDisplay';
import { renderRootOf } from '~/components/Thingtime/renderComponentDeclaration';
import { useShowUserBadges } from './userBadgePreferences';
import type { UserBadgeDefinition } from './userBadgesCore';
import { useUserBadges } from './userBadgesStore';

// The slot beside a person's name. A badge is a saved Thing drawn by its saved
// Component; this file only places it. The slot sets a font size, so a badge
// sized in `em` follows the name it sits beside.

const FONT_SIZE = { sm: '12px', xs: '10px' } as const;
export type UserBadgeSize = keyof typeof FONT_SIZE;

/** One badge. Draws nothing when its Component is missing, invalid or fails. */
export const UserBadgeView = React.memo(({ badge, size = 'sm' }: { badge: UserBadgeDefinition; size?: UserBadgeSize }) => {
	if (!renderRootOf(badge.component?.render)) return null;
	const name = badge.name || 'Badge';
	return (
		<BlockErrorBoundary name={`badge ${badge.id}`} resetKey={badge} fallback={null}>
			<Box
				as="span"
				role="img"
				aria-label={name}
				title={badge.description ? `${name}: ${badge.description}` : name}
				data-testid="user-badge"
				data-badge-id={badge.id}
				display="inline-flex"
				alignItems="center"
				minWidth={0}
				maxWidth="100%"
				fontSize={FONT_SIZE[size]}
				lineHeight="1.3"
			>
				<RenderComponentDisplay component={badge.component} thing={badge.thing} />
			</Box>
		</BlockErrorBoundary>
	);
});
UserBadgeView.displayName = 'UserBadgeView';

/** The badges in a row. Badges wider together than the space beside the name wrap instead of overflowing. */
export const UserBadgeRow = ({ badges, size }: { badges: readonly UserBadgeDefinition[]; size?: UserBadgeSize }) => {
	const drawable = badges.filter((badge) => renderRootOf(badge.component?.render));
	if (!drawable.length) return null;
	return (
		<Box as="span" data-testid="user-badges" display="inline-flex" flexWrap="wrap" alignItems="center" gap={1} minWidth={0} maxWidth="100%" verticalAlign="middle">
			{drawable.map((badge) => (
				<UserBadgeView key={badge.id} badge={badge} size={size} />
			))}
		</Box>
	);
};

/** A person's badges. Draws nothing while loading, with none, or when the viewer turned badges off. */
export const UserBadges = ({ userId, size }: { userId: string | null | undefined; size?: UserBadgeSize }) => {
	const show = useShowUserBadges();
	const badges = useUserBadges(show ? userId : null);
	const visible = React.useMemo(() => (badges ?? []).filter((item) => !item.hidden).map((item) => item.badge), [badges]);
	return <UserBadgeRow badges={visible} size={size} />;
};

/** A name with a slot after it: the name gives way first (to three characters), then the badges. */
export const NameWithSlot = ({ children, slot }: { children: React.ReactNode; slot: React.ReactNode }) => (
	<Flex alignItems="center" columnGap={1.5} minWidth={0} maxWidth="100%">
		<Box minWidth="3ch" flex="0 1000000 auto">
			{children}
		</Box>
		{slot}
	</Flex>
);

export const NameWithBadges = ({ userId, size, children }: { userId: string | null | undefined; size?: UserBadgeSize; children: React.ReactNode }) => (
	<NameWithSlot slot={<UserBadges userId={userId} size={size} />}>{children}</NameWithSlot>
);
