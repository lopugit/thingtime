import React from 'react';
import { Box, Button, Flex, FormControl, FormLabel, Input, Spinner, Text } from '@chakra-ui/react';
import { QuietRow } from '~/components/Quiet';
import { apiErrorMessage } from '~/hooks/apiFailure';
import { useApi } from '~/hooks/useApi';
import { UserBadgeView } from './UserBadges';
import type { UserBadgeDefinition } from './userBadgesCore';

const SEARCH_DELAY_MS = 250;

type Choices = {
	assignedIds: ReadonlySet<string>;
	/** The badge being assigned; any other change in the dialog passes its own key. */
	busy: string | null;
	onAssign: (badgeId: string) => void;
};

/** Search and pick a badge. Reads the badges this admin can assign, a page at a time. */
export function BadgePicker(props: Choices) {
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const [query, setQuery] = React.useState('');
	const [list, setList] = React.useState<{ badges: UserBadgeDefinition[]; nextCursor: string | null } | null>(null);
	const [loading, setLoading] = React.useState(true);
	const [failure, setFailure] = React.useState<{ message: string; cursor?: string } | null>(null);
	const latest = React.useRef(0);
	const term = query.trim();

	const load = React.useCallback(async (q: string, cursor?: string) => {
		const request = ++latest.current;
		setLoading(true);
		setFailure(null);
		try {
			const page = await apiRef.current.v1.users.badges.candidates({ q, cursor });
			if (request !== latest.current) return;
			setList((previous) => ({ badges: cursor && previous ? [...previous.badges, ...page.badges] : page.badges, nextCursor: page.nextCursor }));
		} catch (error) {
			if (request !== latest.current) return;
			setFailure({ message: apiErrorMessage(error, 'The badges to assign could not be loaded.'), cursor });
		}
		setLoading(false);
	}, []);

	React.useEffect(() => {
		// The last results stay while the next search waits, but cannot load more.
		setLoading(true);
		const timer = setTimeout(() => void load(term), term ? SEARCH_DELAY_MS : 0);
		return () => {
			clearTimeout(timer);
			latest.current += 1;
		};
	}, [term, load]);

	return (
		<BadgePickerView
			{...props}
			query={query}
			onQuery={setQuery}
			badges={list?.badges}
			hasMore={!!list?.nextCursor}
			loading={loading}
			error={failure?.message}
			onRetry={() => void load(term, failure?.cursor)}
			onMore={() => void load(term, list?.nextCursor ?? undefined)}
		/>
	);
}

export function BadgePickerView(
	props: Choices & {
		query: string;
		onQuery: (query: string) => void;
		/** Undefined before the first answer. */
		badges: readonly UserBadgeDefinition[] | undefined;
		hasMore: boolean;
		loading: boolean;
		error?: string;
		onRetry: () => void;
		onMore: () => void;
	}
) {
	const { badges, loading, error, busy, assignedIds } = props;
	return (
		<Box mt={5} data-testid="admin-badges-picker">
			<FormControl>
				<FormLabel fontSize="sm">Assign a badge</FormLabel>
				<Flex alignItems="center" gap={2}>
					<Input
						type="search"
						flex="1"
						minWidth={0}
						placeholder="Search badges"
						value={props.query}
						onChange={(event) => props.onQuery(event.target.value)}
						autoComplete="off"
						data-testid="admin-badges-search"
					/>
					<Flex width={4} flexShrink={0}>
						{loading && <Spinner size="sm" role="status" aria-label="Loading badges to assign" />}
					</Flex>
				</Flex>
			</FormControl>
			{error && (
				<Flex role="alert" mt={2} alignItems="center" gap={2} flexWrap="wrap">
					<Text fontSize="sm" minWidth={0} overflowWrap="anywhere">
						{error}
					</Text>
					<Button size="sm" variant="outline" onClick={props.onRetry}>
						Retry
					</Button>
				</Flex>
			)}
			{badges?.length === 0 && !loading && !error && (
				<Text mt={2} fontSize="sm" color="var(--tt-text, #5a5a66)">
					{props.query.trim() ? 'No badges match this search.' : 'No badges to assign yet. A badge is a saved Thing with a render Component.'}
				</Text>
			)}
			{!!badges?.length && (
				<Box mt={2} maxHeight="280px" overflowY="auto" overflowX="hidden" role="group" aria-label="Badges to assign" aria-busy={loading}>
					{badges.map((badge, index) => {
						const name = badge.name || badge.id;
						const assigned = assignedIds.has(badge.id);
						return (
							<QuietRow key={badge.id} first={index === 0}>
								<Flex flex="1" minWidth={0} alignItems="center" columnGap={2} rowGap={1} flexWrap="wrap" data-testid="admin-badges-candidate" data-badge-id={badge.id}>
									<UserBadgeView badge={badge} />
									<Box flex="1 1 120px" minWidth={0} fontSize="sm">
										<Text isTruncated title={name}>
											{name}
										</Text>
										{badge.description && (
											<Text isTruncated fontSize="xs" color="var(--tt-text, #5a5a66)" title={badge.description}>
												{badge.description}
											</Text>
										)}
									</Box>
								</Flex>
								<Button
									size="sm"
									variant="outline"
									flexShrink={0}
									aria-label={`${assigned ? 'Assigned' : 'Assign'} ${name}`}
									isDisabled={assigned || busy !== null}
									isLoading={busy === badge.id}
									onClick={() => props.onAssign(badge.id)}
								>
									{assigned ? 'Assigned' : 'Assign'}
								</Button>
							</QuietRow>
						);
					})}
					{props.hasMore && !error && (
						<Button mt={1} size="sm" variant="ghost" isDisabled={loading} onClick={props.onMore}>
							Load more
						</Button>
					)}
				</Box>
			)}
		</Box>
	);
}
