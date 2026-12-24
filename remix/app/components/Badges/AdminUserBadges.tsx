import React from 'react';
import { Box, Button, Flex, FormControl, FormLabel, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay, Spinner, Text } from '@chakra-ui/react';
import { QuietChip, QuietRow, QuietSection } from '~/components/Quiet';
import { apiErrorMessage } from '~/hooks/apiFailure';
import { useApi } from '~/hooks/useApi';
import { BadgePicker } from './BadgePicker';
import { UserBadgeView } from './UserBadges';
import { thingIdOf } from '../Sharing/urlNames.client';
import { thingIdFromInput } from './userBadgesCore';
import { invalidateUserBadges, useUserBadgesState } from './userBadgesStore';

/** The admin's "Badges" control on a profile: see, assign and remove that person's badges. */
export function AdminUserBadges({ userId, label }: { userId: string; label: string }) {
	const [open, setOpen] = React.useState(false);
	const { supported } = useUserBadgesState(null);
	if (!supported) return null;
	return (
		<>
			<Button mt={3} mr={2} size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="admin-badges-open">
				Badges
			</Button>
			<Modal isOpen={open} onClose={() => setOpen(false)} size="lg" scrollBehavior="inside">
				<ModalOverlay />
				<ModalContent mx={3} data-testid="admin-badges-modal">
					<ModalHeader pr={10} overflowWrap="anywhere">
						Badges for {label}
					</ModalHeader>
					<ModalCloseButton />
					<ModalBody pb={5}>
						<AdminBadgesBody userId={userId} />
					</ModalBody>
				</ModalContent>
			</Modal>
		</>
	);
}

// The messages sit below the picker, so bring a new one into view.
const reveal = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest' });

function AdminBadgesBody({ userId }: { userId: string }) {
	const api = useApi();
	const { badges, failed } = useUserBadgesState(userId, { includeHidden: true });
	const [input, setInput] = React.useState('');
	const [busy, setBusy] = React.useState<string | null>(null);
	const [error, setError] = React.useState('');
	const [warnings, setWarnings] = React.useState<string[]>([]);
	const assignedIds = React.useMemo(() => new Set(badges?.map((item) => item.badge.id)), [badges]);

	const run = async (key: string, change: () => Promise<any>) => {
		setBusy(key);
		setError('');
		setWarnings([]);
		try {
			const result = await change();
			if (!result?.ok) throw result;
			return result;
		} catch (failure) {
			setError(apiErrorMessage(failure, 'The badges could not be changed. Try again.'));
			return null;
		} finally {
			// An uncertain change may still have been saved, so read again either way.
			invalidateUserBadges(userId);
			setBusy(null);
		}
	};

	const assign = async (badgeId: string, key: string) => {
		const result = await run(key, () => api.v1.users.badges.assign({ userId, badgeId }));
		if (result) setWarnings(result.warnings ?? []);
		return result;
	};

	const assignPasted = async (event: React.FormEvent) => {
		event.preventDefault();
		const pasted = thingIdFromInput(input);
		const badgeId = pasted && (await thingIdOf(pasted).catch(() => null));
		if (!badgeId) {
			setError('Paste a Thing ID or a link to a Thing.');
			return;
		}
		if (await assign(badgeId, 'assign')) setInput('');
	};

	return (
		<>
			<QuietSection label="Current badges">
				{badges === undefined && !failed && <Spinner size="sm" role="status" aria-label="Loading badges" />}
				{badges === undefined && failed && (
					<Flex role="alert" alignItems="center" gap={2} flexWrap="wrap">
						<Text fontSize="sm">The badges could not be loaded.</Text>
						<Button size="sm" variant="outline" onClick={() => invalidateUserBadges(userId)}>
							Try again
						</Button>
					</Flex>
				)}
				{badges?.length === 0 && (
					<Text fontSize="sm" color="var(--tt-text, #5a5a66)">
						No badges yet.
					</Text>
				)}
				{badges?.map(({ assignmentId, hidden, badge }, index) => (
					<QuietRow key={assignmentId} first={index === 0}>
						<Flex flex="1" minWidth={0} alignItems="center" columnGap={2} rowGap={1} flexWrap="wrap" fontSize="sm" overflowWrap="anywhere">
							<UserBadgeView badge={badge} />
							<span>{badge.name || badge.id}</span>
							{hidden && <QuietChip>Hidden by them</QuietChip>}
						</Flex>
						<Button
							size="sm"
							variant="ghost"
							colorScheme="red"
							flexShrink={0}
							aria-label={`Remove ${badge.name || badge.id}`}
							isDisabled={busy !== null}
							isLoading={busy === assignmentId}
							onClick={() => void run(assignmentId, () => api.v1.users.badges.unassign({ id: assignmentId }))}
						>
							Remove
						</Button>
					</QuietRow>
				))}
			</QuietSection>
			<BadgePicker assignedIds={assignedIds} busy={busy} onAssign={(badgeId) => void assign(badgeId, badgeId)} />
			<Box as="form" onSubmit={assignPasted} mt={5}>
				<FormControl>
					<FormLabel fontSize="sm">Or paste a Thing ID or link</FormLabel>
					<Flex gap={2}>
						<Input flex="1" minWidth={0} placeholder="Thing ID or link" value={input} onChange={(event) => setInput(event.target.value)} autoComplete="off" data-testid="admin-badges-input" />
						<Button type="submit" size="sm" alignSelf="center" flexShrink={0} isDisabled={!input.trim() || busy !== null} isLoading={busy === 'assign'}>
							Assign
						</Button>
					</Flex>
				</FormControl>
				{error && (
					<Text ref={reveal} role="alert" mt={2} fontSize="sm" color="var(--tt-danger, #d33)">
						{error}
					</Text>
				)}
				{warnings.length > 0 && (
					<Box ref={reveal} role="status" mt={2} fontSize="sm" color="var(--tt-text, #5a5a66)" data-testid="admin-badges-warnings">
						{warnings.map((warning) => (
							<Text key={warning}>{warning}</Text>
						))}
					</Box>
				)}
			</Box>
		</>
	);
}
