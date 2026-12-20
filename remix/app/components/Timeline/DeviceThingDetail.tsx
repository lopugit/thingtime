import React from 'react';
import { Box, Flex, Input, Text, Textarea } from '@chakra-ui/react';
import { QuietButton, QuietCopy, QuietRow } from '../Quiet';
import type { HistoryCard } from '../../timeline/browserModel';
import type { TimelineEvent } from '../../timeline/contract';
import { deviceComparison, sizeLabel, type DeviceThing, type DeviceThingStorage, type TimelineSource } from '../../timeline/sources';
import { HistoryChangeBox } from './TimelineCompareNow';
import { createThingStorageClient } from '../Things/thingStorageClient';
import { ThingtimeApiError } from '../../hooks/apiFailure';
import { HistoryMessages } from './TimelineMessages';
import { VersionNameBadge } from './TimelineEventBrowser';

type State = { path?: string; kind?: string; size?: number | null; modifiedAt?: string | null; indexedAt?: string | null };
const stateOf = (snapshot: TimelineEvent['before']) => (snapshot?.value ?? null) as State | null;
const when = (value: string | null | undefined) => (value ? new Date(value).toLocaleString() : '—');
const bytes = (value: number | null | undefined) => (typeof value === 'number' ? sizeLabel(value) : '—');

/** Sets cloud sync on the account copy, if there is one: the same switch as
 * Sync with cloud / Keep on this device on any other Thing. */
async function setAccountCloudSync(ownerId: string, thingId: string, cloudSync: boolean) {
	const client = createThingStorageClient(
		{ origin: window.location.origin, ownerId, dataPlane: 'home' },
		{ signal: AbortSignal.timeout(30_000), assertCurrent: () => {}, onIdentityChange: () => {} }
	);
	let current;
	try {
		current = await client.read(thingId);
	} catch (error) {
		if (error instanceof ThingtimeApiError && error.status === 404) return;
		throw error;
	}
	if (current.policy.cloudSync === cloudSync) return;
	await client.save({ id: thingId, expectedSourceRevision: current.source.revision, expectedPolicyRevision: current.policy.revision, policy: { cloudSync } });
}

function storageText(storage: DeviceThingStorage | undefined, folder: boolean) {
	if (!storage) return 'On this device only. Saving to your account copies its record and history, never its contents.';
	if (storage.via) return 'Saved to your account with its folder. New changes sync from this device.';
	if (storage.status === 'kept') return 'Kept on this device. The account copy and its history stay; new changes are not uploaded.';
	if (folder && storage.inside === false) return 'Saved to your account. Update Commander to include what is inside this folder.';
	return `Saved to your account${folder ? ' with everything inside it' : ''}. New changes sync from this device${storage.syncedAt ? ` (last ${when(storage.syncedAt)})` : ''}.`;
}

/**
 * One event about a device-stored Thing, such as a file Commander saw on this
 * Mac. The source owns path, size and times (read-only); notes and names are
 * the Thing's own properties and stay on this device with it.
 */
export function DeviceThingDetail({
	event,
	card,
	source,
	thing,
	storage,
	ownerId,
	onThisThing,
	onChanged,
	compareFrom,
	onCompare
}: {
	event: TimelineEvent;
	card: HistoryCard | null;
	source: TimelineSource | undefined;
	thing: DeviceThing | undefined;
	storage: DeviceThingStorage | undefined;
	ownerId: string | null;
	onThisThing: (thingId: string) => void;
	onChanged: () => Promise<void>;
	/** The version chosen with "Compare from this version", shared with account versions. */
	compareFrom: TimelineEvent | null;
	onCompare: (event: TimelineEvent | null) => void;
}) {
	const before = stateOf(event.before);
	const after = stateOf(event.after);
	const now = after ?? before;
	const [note, setNote] = React.useState('');
	const [name, setName] = React.useState(card?.name ?? '');
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState('');
	React.useEffect(() => setName(card?.name ?? ''), [card?.name]);

	const run = async (action: () => Promise<void>, refresh = true) => {
		setBusy(true);
		setError('');
		try {
			await action();
			if (refresh) await onChanged();
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : 'That did not work. Try again.');
		} finally {
			setBusy(false);
		}
	};
	const folder = (thing?.type ?? now?.kind) === 'folder' || now?.kind === 'directory';
	// Saving needs the signed-in account and a source that can save; a Thing inside a saved folder follows the folder.
	const canSave = !!source?.save && !!ownerId && !storage?.via && storage?.status !== 'syncing';
	const canKeep = !!source?.keep && !!ownerId && !storage?.via && storage?.status === 'syncing';
	const comparison = React.useMemo(() => (compareFrom && compareFrom.id !== event.id ? deviceComparison(compareFrom, event) : null), [compareFrom, event]);
	const changed = (key: 'size' | 'modifiedAt') => event.operation === 'update' && before && after && key in before && before[key] !== after[key];

	return (
		<Box flex="1" minW={0} borderRadius="xl" boxShadow="var(--tt-shadow-card, 0 0 0 1px rgba(0, 0, 0, 0.06))" p={4}>
			<Flex align="center" gap={2} wrap="wrap">
				<Text as="h2" fontWeight="700" fontSize="lg" minW={0} overflowWrap="anywhere">
					{event.label}
				</Text>
				{card?.name ? <VersionNameBadge name={card.name} /> : null}
			</Flex>
			<Text fontSize="sm" color="var(--tt-muted)" mt={1}>
				{source?.label ?? 'This device'} · {storage?.status === 'syncing' ? 'saved to your account' : 'kept on this device'} · {when(event.occurredAt)}
			</Text>
			<Box mt={3}>
				<QuietRow first>
					<QuietCopy title="Path" hint={<span style={{ overflowWrap: 'anywhere' }}>{thing?.path ?? now?.path ?? '—'}</span>} />
				</QuietRow>
				<QuietRow>
					<QuietCopy title="Type" hint={thing?.type ?? now?.kind ?? 'file'} />
				</QuietRow>
				{now?.kind === 'file' ? (
					<QuietRow>
						<QuietCopy title="Size" hint={changed('size') ? `${bytes(before?.size)} → ${bytes(after?.size)}` : bytes(now?.size)} />
					</QuietRow>
				) : null}
				<QuietRow>
					<QuietCopy title="Modified" hint={changed('modifiedAt') ? `${when(before?.modifiedAt)} → ${when(after?.modifiedAt)}` : when(now?.modifiedAt)} />
				</QuietRow>
				<QuietRow>
					<QuietCopy title="Storage" hint={storageText(storage, folder)} />
				</QuietRow>
				{storage?.error ? (
					<Text fontSize="sm" color="var(--tt-danger, #c53030)" mt={1}>
						{storage.error}
					</Text>
				) : null}
			</Box>
			<Flex gap={2} wrap="wrap" mt={3}>
				<QuietButton weight="buttonQuiet" onClick={() => onThisThing(event.thingId)}>
					This Thing's history
				</QuietButton>
				<QuietButton weight="buttonQuiet" onClick={() => onCompare(event)}>
					Compare from this version
				</QuietButton>
				{compareFrom ? (
					<QuietButton weight="buttonPlain" onClick={() => onCompare(null)}>
						Clear comparison
					</QuietButton>
				) : null}
				{source ? (
					<>
						<QuietButton weight="buttonQuiet" disabled={busy || event.operation === 'delete'} onClick={() => void run(() => source.reveal(event.thingId), false)}>
							Reveal in Finder
						</QuietButton>
						<QuietButton weight="buttonQuiet" disabled={busy} onClick={() => void run(() => source.openInApp(event.thingId), false)}>
							Open in Commander
						</QuietButton>
						{canSave ? (
							<QuietButton
								weight="buttonQuiet"
								disabled={busy}
								onClick={() =>
									void run(async () => {
										// Sync again after Keep on this device: the account copy accepts uploads first.
										if (storage?.status === 'kept') await setAccountCloudSync(ownerId!, event.thingId, true);
										await source.save!(event.thingId, ownerId!);
									})
								}
							>
								{storage?.status === 'kept' ? 'Sync with cloud' : folder ? 'Sync this folder' : 'Save to account'}
							</QuietButton>
						) : null}
						{canKeep ? (
							<QuietButton
								weight="buttonPlain"
								disabled={busy}
								onClick={() =>
									void run(async () => {
										await source.keep!(event.thingId);
										await setAccountCloudSync(ownerId!, event.thingId, false);
									})
								}
							>
								Keep on this device
							</QuietButton>
						) : null}
					</>
				) : null}
			</Flex>
			{compareFrom ? (
				<Box mt={4}>
					<Text fontWeight="600" fontSize="sm">
						Read-only comparison
					</Text>
					<Text fontSize="xs" color="var(--tt-muted)" mb={2}>
						From {compareFrom.label} · {when(compareFrom.occurredAt)}. Select another version of this Thing.
					</Text>
					{!comparison ? (
						<Text fontSize="sm">Choose the second version in History.</Text>
					) : comparison.error ? (
						<Text role="status" fontSize="sm">
							{comparison.error}
						</Text>
					) : comparison.changes.length ? (
						comparison.changes.map((change) => <HistoryChangeBox key={change.path[0]} change={change} labels={['Then', 'Selected']} />)
					) : (
						<Text fontSize="sm">These versions are the same.</Text>
					)}
				</Box>
			) : null}
			{source ? (
				<Box mt={4}>
					<Text fontSize="sm" fontWeight="600" mb={1}>
						Version name
					</Text>
					<Flex gap={2}>
						<Input size="sm" value={name} placeholder="Name this version" aria-label="Version name" onChange={(change) => setName(change.target.value)} />
						<QuietButton weight="buttonQuiet" disabled={busy || !name.trim() || name.trim() === card?.name} onClick={() => void run(() => source.name(event.thingId, event.id, name))}>
							Save
						</QuietButton>
						{card?.name ? (
							<QuietButton weight="buttonPlain" disabled={busy} onClick={() => void run(() => source.name(event.thingId, event.id, null))}>
								Clear
							</QuietButton>
						) : null}
					</Flex>
					<Text fontSize="sm" fontWeight="600" mt={4} mb={1}>
						Notes
					</Text>
					{card ? (
						<HistoryMessages
							card={card}
							actions={(view) => (
								<QuietButton weight="buttonPlain" disabled={busy} onClick={() => void run(() => source.removeNote(event.thingId, event.id, view.note.id))}>
									Remove
								</QuietButton>
							)}
						/>
					) : null}
					<Textarea size="sm" mt={2} value={note} placeholder="Add a note to this version" aria-label="Note" onChange={(change) => setNote(change.target.value)} />
					<Flex mt={2} justify="flex-end">
						<QuietButton
							weight="buttonPrimary"
							disabled={busy || !note.trim()}
							onClick={() =>
								void run(async () => {
									await source.note(event.thingId, event.id, note);
									setNote('');
								})
							}
						>
							Add note
						</QuietButton>
					</Flex>
				</Box>
			) : null}
			{error ? (
				<Text role="alert" fontSize="sm" color="var(--tt-danger, #b42318)" mt={2}>
					{error}
				</Text>
			) : null}
		</Box>
	);
}
