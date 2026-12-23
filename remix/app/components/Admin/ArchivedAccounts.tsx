import React from 'react';
import {
	AlertDialog,
	AlertDialogBody,
	AlertDialogContent,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogOverlay,
	Box,
	Button,
	Flex,
	FormControl,
	FormLabel,
	Input,
	Spinner,
	Text
} from '@chakra-ui/react';

import { formatBytes } from '~/components/Apps/ConnectedAppsSection';
import { useLopu } from '~/components/Lopu/useLopu';
import { QuietDisclosure } from '~/components/Quiet';
import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';

import { canConfirmDeletion, deletedCountsLabel, deletionSummary } from './archivedAccountsCore';
import type { ArchivedAccountContents, ArchivedAccountRow } from './archivedAccountsCore';

const TRUNCATE = { overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' };

const errorText = (error: any, fallback: string): string => error?.error || error?.message || fallback;

const InlineError = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
	<Flex align="center" gap={2} role="alert" wrap="wrap">
		<Text color="var(--tt-danger, #d6455a)" flex="1 1 200px" fontSize="sm" overflowWrap="anywhere">
			{message}
		</Text>
		{onRetry && (
			<Button onClick={onRetry} variant="outline">
				Retry
			</Button>
		)}
	</Flex>
);

const InlineLoading = ({ label }: { label: string }) => (
	<Box role="status">
		<Spinner label={label} size="sm" />
	</Box>
);

// The same frame as the tier confirmation dialog (TierManager).
const Dialog = ({
	cancelRef,
	children,
	isOpen,
	onClose
}: {
	cancelRef: React.RefObject<HTMLButtonElement>;
	children: React.ReactNode;
	isOpen: boolean;
	onClose: () => void;
}) => (
	<AlertDialog isCentered isOpen={isOpen} leastDestructiveRef={cancelRef} onClose={onClose} scrollBehavior="inside">
		<AlertDialogOverlay />
		<AlertDialogContent
			bg="var(--tt-card, #ffffff)"
			borderRadius="var(--tt-radius-xl, 20px)"
			boxShadow="var(--tt-shadow-popover, 0 16px 40px -12px rgba(20, 20, 40, 0.3))"
			mx={3}
		>
			{children}
		</AlertDialogContent>
	</AlertDialog>
);

/** Asks before closing an active account. Mounted all the time, so focus returns to the row when it closes. */
export const ArchiveAccountDialog = ({
	account,
	onArchived,
	onClose
}: {
	account: { id: string; username: string } | null;
	onArchived: (id: string) => void;
	onClose: () => void;
}) => {
	const api = useApi();
	const lopu = useLopu();
	const cancelRef = React.useRef<HTMLButtonElement>(null);
	const [busy, setBusy] = React.useState(false);

	const archive = async () => {
		if (!account) return;
		setBusy(true);
		try {
			const result = await api.v1.admin.archiveUser({ userId: account.id });
			if (result?.ok !== true) throw result;
			lopu({ title: `@${account.username} archived`, description: 'You can restore the account from Archived accounts.', status: 'success' });
			onArchived(account.id);
		} catch (error: any) {
			lopu({ title: `Could not archive @${account.username}`, description: errorText(error, 'Please try again.'), status: 'error' });
		} finally {
			setBusy(false);
			onClose();
		}
	};

	return (
		<Dialog cancelRef={cancelRef} isOpen={account !== null} onClose={() => !busy && onClose()}>
			<AlertDialogHeader color="var(--tt-ink, #16161a)" overflowWrap="anywhere">
				Archive @{account?.username}?
			</AlertDialogHeader>
			<AlertDialogBody>
				<Text color="var(--tt-text, #5a5a66)" fontSize="sm">
					The account is closed. They are signed out everywhere and can no longer sign in, their profile disappears, and someone else can use the
					username and email. Nothing they made is removed, and you can restore the account later.
				</Text>
			</AlertDialogBody>
			<AlertDialogFooter gap={2}>
				<Button ref={cancelRef} isDisabled={busy} onClick={onClose} variant="ghost">
					Cancel
				</Button>
				<Button isLoading={busy} onClick={() => void archive()}>
					Archive account
				</Button>
			</AlertDialogFooter>
		</Dialog>
	);
};

const DeleteAccountForm = ({
	account,
	busy,
	cancelRef,
	onClose,
	onDeleted,
	onFailed,
	setBusy
}: {
	account: ArchivedAccountRow;
	busy: boolean;
	cancelRef: React.RefObject<HTMLButtonElement>;
	onClose: () => void;
	onDeleted: (id: string) => void;
	onFailed: () => void;
	setBusy: (busy: boolean) => void;
}) => {
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const lopu = useLopu();
	const [contents, setContents] = React.useState<ArchivedAccountContents | null>(null);
	const [previewError, setPreviewError] = React.useState('');
	const [attempt, setAttempt] = React.useState(0);
	const [typed, setTyped] = React.useState('');
	const [error, setError] = React.useState('');

	React.useEffect(() => {
		const controller = new AbortController();
		setPreviewError('');
		apiRef.current.v1.admin
			.archivedUser({ id: account.id }, { signal: controller.signal })
			.then((result: any) => {
				if (controller.signal.aborted) return;
				if (result?.ok !== true || !result.contents) throw result;
				setContents(result.contents);
			})
			.catch((failure: any) => {
				if (!controller.signal.aborted) setPreviewError(errorText(failure, 'Could not check what this account owns.'));
			});
		return () => controller.abort();
	}, [account.id, attempt]);

	const allowed = canConfirmDeletion(account.username, typed, contents);

	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!allowed || busy) return;
		setBusy(true);
		setError('');
		try {
			const result = await api.v1.admin.deleteArchivedUser({ userId: account.id, username: typed });
			if (result?.ok !== true) throw result;
			lopu({ title: `@${account.username} deleted`, description: `Removed ${deletedCountsLabel(result.deleted)}.`, status: 'success' });
			onDeleted(account.id);
			onClose();
		} catch (failure: any) {
			setError(errorText(failure, 'Could not delete this account.'));
			onFailed();
		} finally {
			setBusy(false);
		}
	};

	return (
		<Flex as="form" direction="column" minH={0} onSubmit={submit}>
			<AlertDialogHeader color="var(--tt-ink, #16161a)" overflowWrap="anywhere">
				Delete @{account.username} permanently?
			</AlertDialogHeader>
			<AlertDialogBody display="grid" gap={4}>
				{contents ? (
					<Text color="var(--tt-text, #5a5a66)" fontSize="sm" overflowWrap="anywhere">
						{deletionSummary(account.username, contents, formatBytes(contents.attachmentBytes))}
					</Text>
				) : previewError ? (
					<InlineError message={previewError} onRetry={() => setAttempt((value) => value + 1)} />
				) : (
					<InlineLoading label="Checking what this account owns" />
				)}
				<FormControl isDisabled={busy}>
					<FormLabel fontSize="sm" overflowWrap="anywhere">
						Type {account.username} to confirm
					</FormLabel>
					<Input autoCapitalize="none" autoComplete="off" onChange={(event) => setTyped(event.target.value)} spellCheck={false} value={typed} />
				</FormControl>
				{error && <InlineError message={error} />}
			</AlertDialogBody>
			<AlertDialogFooter flexWrap="wrap" gap={2}>
				<Button ref={cancelRef} isDisabled={busy} onClick={onClose} variant="ghost">
					Cancel
				</Button>
				<Button colorScheme="red" isDisabled={!allowed} isLoading={busy} type="submit">
					Delete account permanently
				</Button>
			</AlertDialogFooter>
		</Flex>
	);
};

const ArchivedRow = ({
	account,
	first,
	onDelete,
	onRestored
}: {
	account: ArchivedAccountRow;
	first: boolean;
	onDelete: () => void;
	onRestored: (id: string) => void;
}) => {
	const api = useApi();
	const lopu = useLopu();
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState('');
	const [askUsername, setAskUsername] = React.useState(false);
	const [username, setUsername] = React.useState('');
	const usernameRef = React.useRef<HTMLInputElement>(null);

	// The Restore button that had focus is replaced by the field.
	React.useEffect(() => {
		if (askUsername) usernameRef.current?.focus();
	}, [askUsername]);

	const restore = async (nextUsername?: string) => {
		setBusy(true);
		setError('');
		try {
			const result = await api.v1.admin.restoreUser({ userId: account.id, ...(nextUsername ? { username: nextUsername } : {}) });
			if (result?.ok !== true) throw result;
			lopu({ title: `@${result.user?.username || nextUsername || account.username} restored`, status: 'success' });
			onRestored(account.id);
		} catch (failure: any) {
			setError(errorText(failure, 'Could not restore this account.'));
			// The API client passes a refusal's `reason` through, but not its `code`.
			// Without either, a 409 still offers the field: a new username is the only remedy we have.
			const code = failure?.reason ?? failure?.code;
			if (failure?.status === 409) setAskUsername(code !== 'email-taken');
		} finally {
			setBusy(false);
		}
	};

	const archivedOn = new Date(account.archivedAt).toLocaleDateString(undefined, { dateStyle: 'medium' });

	return (
		<Box as="li" style={first ? undefined : quietStyle('rowDivider')}>
			<div style={quietStyle('row', { 'flex-wrap': 'wrap' })}>
				<div style={quietStyle('rowCopy', { flex: '1 1 200px' })}>
					<span style={quietStyle('rowTitle', TRUNCATE)} title={account.displayName || account.username}>
						{account.displayName || account.username}
					</span>
					<span style={quietStyle('rowHint', TRUNCATE)} title={account.email ? `@${account.username} · ${account.email}` : `@${account.username}`}>
						@{account.username}
						{account.email ? ` · ${account.email}` : ''}
					</span>
					<span style={quietStyle('rowHint')}>
						{account.deleting ? 'Deleting…' : `Archived ${archivedOn}${account.archivedBy ? ` by @${account.archivedBy.username}` : ''}`}
					</span>
				</div>
				<Flex flexShrink={0} gap={2}>
					{!askUsername && (
						<Button aria-label={`Restore @${account.username}`} isDisabled={account.deleting} isLoading={busy} onClick={() => void restore()} variant="outline">
							Restore
						</Button>
					)}
					<Button aria-label={`Delete @${account.username}`} colorScheme="red" isDisabled={busy} onClick={onDelete} variant="ghost">
						Delete
					</Button>
				</Flex>
			</div>
			{(error || askUsername) && (
				<Box display="grid" gap={2} pb={3}>
					{error && <InlineError message={error} />}
					{askUsername && (
						<form
							onSubmit={(event) => {
								event.preventDefault();
								if (username.trim() && !busy) void restore(username.trim());
							}}
						>
							<FormControl>
								<FormLabel fontSize="sm">New username</FormLabel>
								<Flex align="center" gap={2}>
									<Input
										ref={usernameRef}
										autoCapitalize="none"
										autoComplete="off"
										minW={0}
										onChange={(event) => setUsername(event.target.value)}
										spellCheck={false}
										value={username}
									/>
									<Button flexShrink={0} isDisabled={!username.trim() || account.deleting} isLoading={busy} type="submit" variant="outline">
										Restore
									</Button>
								</Flex>
							</FormControl>
						</form>
					)}
				</Box>
			)}
		</Box>
	);
};

/**
 * The closed accounts below the users list. Nothing is fetched until the
 * section is first opened; `refreshKey` changes after an account is archived.
 * Mount it with the admin's id as `key`, so no row outlives an account switch.
 */
export const ArchivedAccounts = ({ onRestored, refreshKey }: { onRestored: () => void; refreshKey: number }) => {
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const [opened, setOpened] = React.useState(false);
	const [rows, setRows] = React.useState<ArchivedAccountRow[] | null>(null);
	const [nextCursor, setNextCursor] = React.useState<string | null>(null);
	const [loading, setLoading] = React.useState(false);
	const [failure, setFailure] = React.useState<{ cursor?: string; message: string } | null>(null);
	const [deleteFor, setDeleteFor] = React.useState<ArchivedAccountRow | null>(null);
	const [deleting, setDeleting] = React.useState(false);
	const cancelRef = React.useRef<HTMLButtonElement>(null);
	const requestRef = React.useRef<AbortController | null>(null);

	const load = React.useCallback(async (cursor?: string) => {
		requestRef.current?.abort();
		const controller = new AbortController();
		requestRef.current = controller;
		setLoading(true);
		setFailure(null);
		try {
			const page = await apiRef.current.v1.admin.archivedUsers({ cursor }, { signal: controller.signal });
			if (controller.signal.aborted) return;
			if (page?.ok !== true || !Array.isArray(page.accounts)) throw page;
			const accounts: ArchivedAccountRow[] = page.accounts;
			setRows((current) => (cursor && current ? [...current, ...accounts.filter((row) => !current.some((known) => known.id === row.id))] : accounts));
			setNextCursor(page.nextCursor || null);
		} catch (error: any) {
			if (!controller.signal.aborted) setFailure({ cursor, message: errorText(error, 'Could not load archived accounts.') });
		} finally {
			if (!controller.signal.aborted) setLoading(false);
		}
	}, []);

	React.useEffect(() => {
		if (!opened) return;
		void load();
		return () => requestRef.current?.abort();
	}, [load, opened, refreshKey]);

	const remove = (id: string) => setRows((current) => current?.filter((row) => row.id !== id) ?? null);

	return (
		<Box mt={6}>
			<QuietDisclosure first hint="Closed accounts you can restore or delete" onToggle={(open) => open && setOpened(true)} title="Archived accounts">
				{rows && rows.length > 0 && (
					<Box as="ul" aria-label="Archived accounts" listStyleType="none" m={0} minW={0} p={0}>
						{rows.map((row, index) => (
							<ArchivedRow
								key={row.id}
								account={row}
								first={index === 0}
								onDelete={() => setDeleteFor(row)}
								onRestored={(id) => {
									remove(id);
									onRestored();
								}}
							/>
						))}
					</Box>
				)}
				{rows?.length === 0 && !nextCursor && !loading && !failure && <Text fontSize="sm">No archived accounts.</Text>}
				{loading && !rows && <InlineLoading label="Loading archived accounts" />}
				{failure && <InlineError message={failure.message} onRetry={() => void load(failure.cursor)} />}
				{nextCursor && !failure && (
					<Button isLoading={loading} justifySelf="start" onClick={() => void load(nextCursor)} variant="outline">
						Show more
					</Button>
				)}
			</QuietDisclosure>
			<Dialog cancelRef={cancelRef} isOpen={deleteFor !== null} onClose={() => !deleting && setDeleteFor(null)}>
				{deleteFor && (
					<DeleteAccountForm
						key={deleteFor.id}
						account={deleteFor}
						busy={deleting}
						cancelRef={cancelRef}
						onClose={() => setDeleteFor(null)}
						onDeleted={remove}
						// A failed delete may have started or even finished, so read the list again.
						onFailed={() => void load()}
						setBusy={setDeleting}
					/>
				)}
			</Dialog>
		</Box>
	);
};
