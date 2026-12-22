import { useCharacterContentPath } from '../Characters/CharacterScope';
import { readActionOutcome, actionOutcomeDescription } from '../../timeline/actionOutcome';
import { CharacterContentScope } from '../Characters/CharacterContentScope';
import { TimelineProvider } from '../../timeline/TimelineProvider';
import { TimelineEventBrowser, VersionNameBadge } from './TimelineEventBrowser';
import { TimelineVersionNameEditor } from './TimelineVersionNameEditor';
import { HistoryChangeBox, TimelineCompareNow, useTimelineCompareNow } from './TimelineCompareNow';
import { historyAncestryLine } from './timelineVersionControls';
import { readHistoryFilters, writeHistoryFilters, historyCard, historyComparison, type HistoryFilters } from '../../timeline/browserModel';
import { HistoryMessageComposer } from './TimelineMessages';
import { TIMELINE_PENDING_MAX_EVENTS, type LocalTimelineRow } from '../../timeline/localStore';
import { useHistoryPrefs } from '../../timeline/historyPrefsClient';
import { COMPONENT_BINDING_PREFIX } from '../../timeline/componentBindings';
import { TimelinePagePreview } from './TimelinePagePreview';
import { TimelineFileVersions } from './TimelineFileVersions';
import { CLOUD_FILE_ADAPTER } from '../../fileSync/cloudFile';
import { historyStorageForThing, timelineFolderHref, type TimelineStorage } from '../../timeline/storageScope';
import { TimelineStorageProvider, useTimelineSession, useSelectedTimelineSession } from '../../timeline/TimelineProvider';
import { TIMELINE_SNAPSHOT_PARTS_ADAPTER } from '../../timeline/snapshotParts';
import React from 'react';
import { useMediaQuery } from '@chakra-ui/react';
import { TimelineBranches } from './TimelineBranches';
import { Badge, Box, Button, Flex, Heading, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay, Tab, TabList, TabPanel, TabPanels, Tabs, Text } from '@chakra-ui/react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { DRAWER_MODAL_OVERLAY_Z, DRAWER_MODAL_Z } from '../Nav/Drawer/useDrawer';
import { PageHeader, PageShell } from '../Layout/PageShell';
import { useCurrentUser } from '../../hooks/useCurrentUser';
import { useThingTimeline } from '../../timeline/useThingTimeline';
import type { TimelineEvent, TimelineSnapshot } from '../../timeline/contract';
import { timelineDisplayChanges, timelineChangeLabel, timelineValueLabel } from '../../timeline/changes';
import { TimelineVersionActions } from './TimelineVersionActions';
import { useApi } from '../../hooks/useApi';
import { useDataPlane } from '../../hooks/useDataPlane';
import { thingHistoryHref } from '../../utils/dataPlane';
import { apiErrorMessage } from '../../hooks/apiFailure';

import { workspaceStorageIdentity, subscribeWorkspaceStorage } from '../../local-workspace/storageStatus.client';

const OPEN_HISTORY = 'thingtime:open-history';
/** Under the account sync hold, from this many pending rows the status line warns that the device queue is bounded (TIMELINE_PENDING_MAX_EVENTS). */
export const HISTORY_HOLD_WARNING_PENDING = 1600;
const HISTORY_SETTINGS_HREF = '/settings/history';
const PAUSED_THING_TITLE = 'Draft history is paused for this Thing on your devices: the Builder page and definition editors do not capture drafts. Saved versions still record.';
export function openThingHistory(thingId: string, thingtime?: readonly string[]) {
	window.dispatchEvent(new CustomEvent(OPEN_HISTORY, { detail: { thingId, storage: historyStorageForThing(thingtime) } }));
}

const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const preview = (snapshot: TimelineSnapshot | null) => {
	if (!snapshot) return 'This Thing does not exist at this point.';
	if (snapshot.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER)
		return 'The complete data for this large version is retained in your account. Full preview is not available here yet.';
	const text = JSON.stringify(snapshot.value, null, 2);
	return text.length > 16_000 ? `${text.slice(0, 16_000)}\n… Preview shortened for display.` : text;
};
const sourceLabel = (event: TimelineEvent) => ({ client: 'Editor', api: 'API', ai: 'Lopu', action: 'Action', system: 'Thingtime' }[event.source]);

function TimelinePanel({ thingId, folderId, urlState = false }: { thingId: string | null; folderId?: string; urlState?: boolean }) {
	const contentPath = useCharacterContentPath();
	const [params, setParams] = useSearchParams();
	// The Settings → History "Show messages" row is the per-viewer default; the in-panel toggle writes the same cache field.
	const history = useHistoryPrefs();
	const showMessages = history.showMessages;
	const [filters, setFilters] = React.useState(() => readHistoryFilters(urlState ? params : new URLSearchParams(), thingId ?? '', { messages: showMessages }));
	React.useEffect(() => {
		setFilters(readHistoryFilters(urlState ? params : new URLSearchParams(), thingId ?? '', { messages: showMessages }));
	}, [urlState, params, thingId, showMessages]);
	const changeFilters = (next: HistoryFilters) => {
		// Controls and cached history respond before route revalidation finishes.
		setFilters(next);
		if (next.messages !== filters.messages) history.setShowMessages(next.messages);
		if (urlState) setParams(writeHistoryFilters(params, next, { messages: showMessages }), { replace: true, preventScrollReset: true });
	};
	// A device-stored Thing's history comes only from its device's source.
	const deviceScope = isDeviceThingId(filters.thingId);
	const timeline = useThingTimeline(filters.thingId || null, !deviceScope, filters.related);
	const hidden = filters.hidden.join(',');
	const shown = React.useMemo(() => (deviceScope ? sources : sources.filter((source) => !hidden.split(',').includes(source.id))), [sources, hidden, deviceScope]);
	const external = useTimelineSources(shown, !filters.thingId || deviceScope, deviceScope ? filters.thingId : null);
	const session = useTimelineSession();
	const held = session.held;
	const pausedThing = !!filters.thingId && history.prefs.pausedThingIds.includes(filters.thingId);
	// Scope-wide queue size while held, refreshed on the history hook's own cadence (its rows change on every poll), not per render.
	const [devicePending, setDevicePending] = React.useState<number | null>(null);
	const store = session.connection?.store;
	React.useEffect(() => {
		if (!held || !store) { setDevicePending(null); return; }
		let alive = true;
		void store.pendingCount().then(count => { if (alive) setDevicePending(count); }).catch(() => { if (alive) setDevicePending(null); });
		return () => { alive = false; };
	}, [held, store, timeline.rows]);
	const dataPlane = useDataPlane();
	const api = useApi();
	const homeHistory = session.connection?.scope.dataPlane === 'home';
	const differentSource = homeHistory && dataPlane !== 'home';
	const navigate = useNavigate();
	const [opening, setOpening] = React.useState(false);
	const [openError, setOpenError] = React.useState('');
	const [selection, setSelection] = React.useState<{ identity: string; event: TimelineEvent } | null>(null);
	const selected = selection?.identity === timeline.identity ? selection.event : null;
	const setSelected = (event: TimelineEvent | null) => setSelection(event ? { identity: timeline.identity, event } : null);
	const [comparison, setComparison] = React.useState<{ identity: string; event: TimelineEvent } | null>(null);
	const compareFrom = comparison?.identity === timeline.identity ? comparison.event : null;
	const comparisonResult = React.useMemo(() => (selected && compareFrom ? historyComparison(compareFrom, selected) : null), [selected, compareFrom]);
	const [showData, setShowData] = React.useState(false);
	// Tab choice is fenced by history identity and event: a new selection opens on Changes.
	const [tabChoice, setTabChoice] = React.useState<{ key: string; tab: number } | null>(null);
	const detailKey = selected ? `${timeline.identity}:${selected.id}` : '';
	const tab = tabChoice?.key === detailKey ? tabChoice.tab : 0;
	const selectedRow = React.useMemo<LocalTimelineRow | null>(
		() => (selected ? timeline.rows.find((row) => row.event.id === selected.id) ?? { scope: '', event: selected, receipt: null, status: 'accepted', accessedAt: 0, bytes: 1 } : null),
		[selected, timeline.rows]
	);
	const selectedCard = React.useMemo(
		() => (selectedRow ? historyCard(selectedRow, timeline.notes.get(selectedRow.event.id), timeline.names.get(selectedRow.event.id)) : null),
		[selectedRow, timeline.notes, timeline.names]
	);
	// Typed version names outlive the detail panel (the mobile sheet unmounts it on Escape); keyed by history identity and event.
	const nameDrafts = React.useRef(new Map<string, string>());
	const now = useTimelineCompareNow(selected, selectedRow?.status);
	const versions = React.useMemo(
		() =>
			selected
				? timeline.rows
						.filter((row) => row.event.thingId === selected.thingId && row.event.mode !== 'effect')
						.sort(
							(a, b) =>
								(a.receipt?.position ?? Number.MAX_SAFE_INTEGER) - (b.receipt?.position ?? Number.MAX_SAFE_INTEGER) ||
								a.event.occurredAt.localeCompare(b.event.occurredAt) ||
								a.event.id.localeCompare(b.event.id)
						)
				: [],
		[selected, timeline.rows]
	);
	const outcome = selected ? readActionOutcome(selected) : null;
	const largeVersion = selected?.before?.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER || selected?.after?.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER;
	const changes = React.useMemo(
		() => (selected && selected.mode !== 'effect' && !largeVersion ? timelineDisplayChanges(selected.before, selected.after) : []),
		[selected, largeVersion]
	);

	const pending = timeline.rows.filter((row) => row.status === 'pending').length;
	const deviceCard = selected && isDeviceEvent(selected) ? external.cards.find((card) => card.row.event.id === selected.id) ?? null : null;
	const detail = selected && isDeviceEvent(selected) ? (
		<DeviceThingDetail
			key={detailKey}
			event={selected}
			card={deviceCard}
			source={external.sourceOf(selected)}
			thing={external.thing(selected.thingId)}
			storage={external.storage(selected.thingId)}
			ownerId={session.connection?.scope.ownerId ?? null}
			onThisThing={(id) => changeFilters({ ...filters, thingId: id, related: false, day: '' })}
			onChanged={async () => {
				const source = external.sourceOf(selected);
				if (source) await external.reloadThing(source, selected.thingId);
			}}
			compareFrom={compareFrom}
			onCompare={(event) => setComparison(event ? { identity: timeline.identity, event } : null)}
		/>
	) : selected ? (
		<Box flex="1" minW={0} borderRadius="xl" boxShadow="var(--tt-shadow-card, 0 0 0 1px rgba(0, 0, 0, 0.06))" p={4}>
			<Flex justify="space-between" align="center" gap={2} mb={3} flexWrap="wrap">
				<Heading size="sm" minW={0} overflowWrap="anywhere">
					{selected.label}
					{selectedCard?.name ? <VersionNameBadge name={selectedCard.name} /> : null}
				</Heading>
				<Button size="xs" flexShrink={0} variant="ghost" onClick={() => setSelected(null)}>
					Close preview
				</Button>
			</Flex>
			<Text fontSize="xs" color="var(--tt-muted)" mb={4}>
				{selected.mode === 'effect' ? 'Activity' : selected.branchId === 'main' ? 'Saved version' : 'Private variation'} · {date(selected.occurredAt)}{' '}
				· {sourceLabel(selected)}
			</Text>
			<Text fontSize="xs" color="var(--tt-muted)" mb={3}>
				{outcome ? `Run began ${date(outcome.startedAt)}` : historyAncestryLine(selected)}{' '}
				{!outcome ? `· ${selected.mode === 'draft' ? 'Private draft' : selected.operation}` : ''}
			</Text>
			<Tabs index={tab} onChange={(index) => setTabChoice({ key: detailKey, tab: index })} variant="line" size="sm" isLazy lazyBehavior="keepMounted">
				<TabList flexWrap="wrap" mb={3}>
					<Tab flexShrink={0}>Changes</Tab>
					<Tab flexShrink={0}>Message</Tab>
					<Tab flexShrink={0}>Versions</Tab>
				</TabList>
				<TabPanels>
					<TabPanel px={0} py={0}>
						{largeVersion && !now.preview ? (
							<Text fontSize="sm" mb={3}>
								The complete data for this large version is retained in your account. Full preview is not available here yet.
							</Text>
						) : null}
						{outcome ? (
							<Box mb={3} data-testid="timeline-action-outcome">
								<Text fontSize="sm">{actionOutcomeDescription(outcome)}</Text>
								{outcome.durationMs !== null ? (
									<Text fontSize="sm" mt={2}>
										{outcome.durationMs} ms · {outcome.opsUsed} operations · {outcome.childActionsUsed} child Actions
									</Text>
								) : null}
								<Text fontSize="xs" mt={2} overflowWrap="anywhere">
									Run: {outcome.runId}
								</Text>
								<Text fontSize="xs" mt={2} color="var(--tt-muted)">
									Inputs, results and error details are omitted from this receipt. This activity cannot be restored or replayed.
								</Text>
							</Box>
						) : null}
						<Flex gap={2} wrap="wrap" mb={3}>
							{selected.mode !== 'effect' ? (
								<Button size="sm" variant="outline" onClick={() => setComparison({ identity: timeline.identity, event: selected })}>
									Compare from this version
								</Button>
							) : null}
							{compareFrom ? (
								<Button size="sm" variant="ghost" onClick={() => setComparison(null)}>
									Clear comparison
								</Button>
							) : null}
							{selected.mode !== 'effect' && selected.after !== null && (selectedRow?.status === 'accepted' || now.caption) ? (
								// Enabled for split-snapshot versions and deleted Things too: the server resolves both sides and the
								// parser accepts a null `current`. The preview costs a POST (timeline.write budget) and applies nothing.
								// A pending row under the sync hold shows the control inert with its reason instead of a server 404.
								now.preview ? (
									<Button size="sm" variant="ghost" onClick={() => now.clear()}>
										Back to before / after
									</Button>
								) : (
									<Button size="sm" variant="outline" isLoading={now.busy} isDisabled={!now.enabled} title={now.caption || undefined} onClick={() => void now.compare()}>
										Compare with now
									</Button>
								)
							) : null}
						</Flex>
						{now.caption ? (
							<Text fontSize="xs" color="var(--tt-muted)" mb={3}>
								{now.caption}
							</Text>
						) : null}
						{now.error ? (
							<Text role="alert" fontSize="sm" mb={3} overflowWrap="anywhere">
								{now.error}
							</Text>
						) : null}
						{compareFrom ? (
							<Box mb={3}>
								<Text fontWeight="600" fontSize="sm">
									Read-only comparison
								</Text>
								<Text fontSize="xs" color="var(--tt-muted)" mb={2}>
									From {compareFrom.label} · {date(compareFrom.occurredAt)}. Select another version of this Thing, including a variation.
								</Text>
								{compareFrom.id === selected.id ? (
									<Text fontSize="sm">Choose the second version in History.</Text>
								) : comparisonResult?.error ? (
									<Text role="status" fontSize="sm">
										{comparisonResult.error}
									</Text>
								) : (
									<>
										<Text fontSize="sm" mb={2}>
											{comparisonResult?.changes.length ?? 0} changed content properties
										</Text>
										{comparisonResult?.dependenciesChanged ? (
											<Text fontSize="sm" mb={2}>
												Recorded component dependencies also differ. Open each version's recorded page preview to inspect them.
											</Text>
										) : null}
										{comparisonResult?.changes.map((change, index) => (
											<Box key={index} mb={2}>
												<Text fontSize="sm" fontWeight="600">
													{timelineChangeLabel(change.path)}
												</Text>
												<Text fontSize="xs" overflowWrap="anywhere">
													Then: {timelineValueLabel(change.before, change.path)}
												</Text>
												<Text fontSize="xs" overflowWrap="anywhere">
													Selected: {timelineValueLabel(change.after, change.path)}
												</Text>
											</Box>
										))}
									</>
								)}
							</Box>
						) : null}
						<TimelinePagePreview key={`page-preview:${timeline.identity}:${selected.id}`} event={selected} />
						<TimelineFileVersions key={`file-versions:${timeline.identity}:${selected.id}`} event={selected} onApplied={() => void timeline.refresh()} />
						{now.preview ? (
							<TimelineCompareNow preview={now.preview} />
						) : (
							changes.map((change, index) => <HistoryChangeBox key={index} change={change} labels={['Before', 'After']} />)
						)}
						<Button size="sm" variant="ghost" mb={3} onClick={() => setShowData((value) => !value)} aria-expanded={showData}>
							{showData ? 'Hide data' : 'View data'}
						</Button>
						{showData
							? (outcome ? (['after'] as const) : (['before', 'after'] as const)).map((side) => (
									<Box key={side} mb={4}>
										<Text fontWeight="600" fontSize="sm" mb={2}>
											{outcome ? 'Execution receipt' : side === 'before' ? 'Before' : 'After'}
										</Text>
										<Box
											as="pre"
											fontSize="xs"
											whiteSpace="pre-wrap"
											overflowWrap="anywhere"
											maxH="280px"
											overflow="auto"
											p={3}
											borderRadius="md"
											bg="var(--tt-surface)"
										>
											{preview(selected[side])}
										</Box>
									</Box>
							  ))
							: null}
						{!selected.thingId.startsWith(COMPONENT_BINDING_PREFIX) ? (
							<Button
								size="sm"
								variant="outline"
								isLoading={opening}
								isDisabled={!session.connection}
								onClick={async () => {
									const scope = session.connection?.scope;
									if (!scope) return;
									setOpening(true);
									setOpenError('');
									try {
										if (differentSource) await api.v1.mongodb.endpoint.set({ reset: true });
										navigate(contentPath(thingHistoryHref(selected.thingId, scope.dataPlane, scope.ownerId)));
									} catch (error) {
										setOpenError(apiErrorMessage(error, 'Could not open this Thing. Your history is still here.'));
									} finally {
										setOpening(false);
									}
								}}
							>
								{differentSource ? 'Open Thing in home' : 'Open Thing'}
							</Button>
						) : null}
						{differentSource && !selected.thingId.startsWith(COMPONENT_BINDING_PREFIX) ? (
							<Text fontSize="xs" color="var(--tt-muted)" mt={2}>
								Opening this Thing switches your selected database to your home account.
							</Text>
						) : null}
						{openError ? (
							<Text role="status" fontSize="sm" mt={2}>
								{openError}
							</Text>
						) : null}
						<TimelineVersionActions key={`${timeline.identity}:${selected.id}`} event={selected} rowPending={selectedRow?.status === 'pending'} onApplied={() => void timeline.refresh()} />
					</TabPanel>
					<TabPanel px={0} py={0}>
						{selectedCard ? <HistoryMessageComposer key={detailKey} card={selectedCard} /> : null}
					</TabPanel>
					<TabPanel px={0} py={0}>
						<Flex direction="column" gap={1} align="stretch" role="group" aria-label="Loaded versions of this Thing">
							{versions.map((row) => {
								// A row is a non-interactive container: the select button and the name/export strip are siblings, so
								// typing, Enter and Save never select the row and no control is nested inside a button.
								const active = row.event.id === selected.id;
								const name = timeline.names.get(row.event.id);
								return (
									<Box key={row.event.id} className="history-version" data-selected={active} minW={0}>
										<Button
											size="sm"
											variant="ghost"
											justifyContent="flex-start"
											w="100%"
											h="auto"
											py={2}
											whiteSpace="normal"
											textAlign="left"
											aria-current={active ? 'true' : undefined}
											onClick={() => {
												// Choosing from the list keeps the Versions tab open for the new selection.
												setTabChoice({ key: `${timeline.identity}:${row.event.id}`, tab: 2 });
												setSelected(row.event);
											}}
										>
											<Box minW={0}>
												<Text className="history-version-label" fontSize="sm" fontWeight={active ? '700' : '500'} overflowWrap="anywhere">
													{row.event.label}
													{name ? <VersionNameBadge name={name.name} /> : null}
												</Text>
												<Text fontSize="xs" fontWeight="400" color="var(--tt-muted)" overflowWrap="anywhere">
													{row.event.branchId === 'main' ? 'Saved version' : 'Private variation'} · {date(row.event.occurredAt)} ·{' '}
													{row.status === 'accepted' && !timeline.localOnly ? 'Synced to your account' : 'Saved on this device'}
												</Text>
											</Box>
										</Button>
										<TimelineVersionNameEditor
											key={`${timeline.identity}:${row.event.id}`}
											row={row}
											current={name}
											drafts={nameDrafts.current}
											draftKey={`${timeline.identity}:${row.event.id}`}
										/>
									</Box>
								);
							})}
						</Flex>
						{!versions.length ? (
							<Text fontSize="sm" color="var(--tt-muted)">
								No loaded versions of this Thing.
							</Text>
						) : null}
						{timeline.nextBefore !== null ? (
							<Text fontSize="xs" color="var(--tt-muted)" mt={2}>
								Loaded versions only · load older changes to see more
							</Text>
						) : null}
					</TabPanel>
				</TabPanels>
			</Tabs>
		</Box>
	) : null;

	if (!timeline.signedIn) return <Text>Sign in to see your Timeline.</Text>;
	if (folderId && timeline.folderId && timeline.folderId !== folderId)
		return <Text>This Timeline is not available in the current account or data source.</Text>;
	return (
		<Flex direction="column" gap={4} minW={0}>
			<Flex gap={2} wrap="wrap" align="center">
				<Text flex="1" fontSize="sm" color="var(--tt-muted)">
					{held
						? `Sync paused · ${devicePending ?? pending} waiting on this device`
						: pending
						? `${pending} ${pending === 1 ? 'change' : 'changes'} waiting to sync`
						: timeline.error
						? 'Could not refresh history'
						: timeline.ready
						? timeline.localOnly ? 'Saved on this device · never uploaded' : 'Saved to your account'
						: 'Opening history…'}
				</Text>
				{pausedThing ? (
					<Badge variant="subtle" colorScheme="orange" title={PAUSED_THING_TITLE} aria-label={`Paused. ${PAUSED_THING_TITLE}`}>
						Paused
					</Badge>
				) : null}

				<Button size="sm" variant="outline" onClick={() => void Promise.all([timeline.refresh(), external.refresh()])}>
					Refresh
				</Button>
				{!urlState ? (
					<Button
						size="sm"
						variant="ghost"
						onClick={() => navigate(contentPath(`/history?${writeHistoryFilters(new URLSearchParams({ storage: homeHistory ? 'home' : 'selected' }), filters)}`))}
					>
						Open History browser
					</Button>
				) : null}
			</Flex>
			{held ? (
				<Text role="status" fontSize="sm" color="var(--tt-muted)">
					{devicePending !== null && devicePending >= HISTORY_HOLD_WARNING_PENDING
						? `Resume soon — this device holds at most ${TIMELINE_PENDING_MAX_EVENTS} changes. `
						: 'Changes stay on this device until you resume syncing. '}
					<Button as={Link} to={HISTORY_SETTINGS_HREF} size="xs" variant="link">
						History settings
					</Button>
				</Text>
			) : null}
			{differentSource ? (
				<Text fontSize="sm" color="var(--tt-muted)">
					Home account history · your selected database is unchanged.
				</Text>
			) : null}
			{timeline.error ? (
				<Text role="status" fontSize="sm" color="var(--tt-muted)">
					{timeline.error} {timeline.rows.length ? 'Your cached changes are still here.' : ''}
				</Text>
			) : null}
			{filters.related ? (
				<Text fontSize="sm" color="var(--tt-muted)">
					Changes to this page and your Things used by its current saved composition, including Components, Actions, Data and Schemas.
					{timeline.related ? ` ${timeline.related.thingIds.length} owned Things included.` : timeline.localOnly ? ' Related Things are resolved on this device.' : ' Related Things are refreshed when online.'}
					{timeline.related?.sharedCount
						? ` ${timeline.related.sharedCount} shared Things are used here; their authors' private histories stay private.`
						: ''}
				</Text>
			) : null}
			{filters.thingId ? <TimelineBranches key={timeline.identity} thingId={filters.thingId} selected={selected} selectedStatus={selectedRow?.status} onSelect={setSelected} /> : null}
			<Flex direction={{ base: 'column', lg: selected ? 'row' : 'column' }} gap={4} minW={0} align="stretch">
				<Box flex={selected ? '0 0 48%' : '1'} minW={0}>
					<TimelineEventBrowser
						localOnly={timeline.localOnly}
						rows={timeline.rows}
						external={external.cards}
						sources={sources}
						notes={timeline.notes}
						names={timeline.names}
						filters={filters}
						onFilters={changeFilters}
						selected={selected}
						onSelect={setSelected}
						initialThingId={thingId}
						older={async () => {
							await Promise.all([timeline.nextBefore !== null ? timeline.older() : null, external.older()]);
						}}
						hasOlder={timeline.nextBefore !== null || external.hasOlder}
						ready={deviceScope || timeline.ready}
					/>
				</Box>
				<HistoryDetails activity={selected?.mode === 'effect'} onClose={() => setSelected(null)}>
					{selected ? detail : null}
				</HistoryDetails>
			</Flex>
		</Flex>
	);
}

function HistoryDetails({ children, onClose, activity }: { children: React.ReactNode; onClose: () => void; activity: boolean }) {
	const [mobile] = useMediaQuery('(max-width: 820px)');
	if (!children) return null;
	if (mobile)
		return (
			<Modal isOpen onClose={onClose} scrollBehavior="inside" motionPreset="none">
				<ModalOverlay zIndex={DRAWER_MODAL_OVERLAY_Z} />
				<ModalContent
					aria-label={activity ? 'Activity details' : 'Version details'}
					maxW="100%"
					maxH="80dvh"
					overflow="hidden"
					mb={0}
					borderBottomRadius={0}
					containerProps={{ zIndex: DRAWER_MODAL_Z, alignItems: 'flex-end' }}
				>
					<ModalHeader>{activity ? 'Activity details' : 'Version details'}</ModalHeader>
					<ModalCloseButton />
					{/* Leave the final controls reachable above floating launchers and the phone safe area. */}
					<ModalBody px={2} minH={0} overflowY="auto"
						pb="calc(var(--thingtime-safe-area-bottom, env(safe-area-inset-bottom, 0px)) + 80px)"
						scrollPaddingBottom="calc(var(--thingtime-safe-area-bottom, env(safe-area-inset-bottom, 0px)) + 80px)"
						overscrollBehavior="contain">
						{children}
					</ModalBody>
				</ModalContent>
			</Modal>
		);
	return (
		<Box
			as="aside"
			aria-label={activity ? 'Activity details' : 'Version details'}
			flex="1"
			minW={0}
			position="sticky"
			top="calc(var(--tt-nav-clearance, 54px) + 12px)"
			alignSelf="flex-start"
			maxH="80dvh"
			overflowY="auto"
		>
			{children}
		</Box>
	);
}

export function TimelineLibrary({ folderId, storage = 'selected' }: { folderId: string; storage?: TimelineStorage }) {
	const contentPath = useCharacterContentPath();
	const navigate = useNavigate();
	const user = useCurrentUser();
	const selected = useSelectedTimelineSession();
	return (
		<PageShell width={1100} columnProps={{ pt: 4 }}>
			<Button alignSelf="flex-start" variant="ghost" size="sm" onClick={() => navigate(contentPath('/things'))}>
				← Things
			</Button>
			<PageHeader eyebrow="Thingtime · Things" title="Timeline" variant="ink" subtitle="Your changes across Thingtime, saved in one place." />
			{selected.connection?.scope.dataPlane !== 'home' && selected.connection?.scope.dataPlane !== 'local-workspace' ? (
				<Flex gap={2} wrap="wrap" role="group" aria-label="History location">
					<Button
						size="sm"
						variant={storage === 'home' ? 'solid' : 'outline'}
						aria-pressed={storage === 'home'}
						onClick={() => navigate(contentPath(timelineFolderHref(folderId, 'home')))}
					>
						Home account
					</Button>
					<Button
						size="sm"
						variant={storage === 'selected' ? 'solid' : 'outline'}
						aria-pressed={storage === 'selected'}
						onClick={() => navigate(contentPath(timelineFolderHref(folderId, 'selected')))}
					>
						Selected database
					</Button>
				</Flex>
			) : null}
			<TimelineStorageProvider storage={storage}>
				<TimelinePanel key={`${user?.id}:${folderId}:${storage}`} thingId={null} folderId={folderId} />
			</TimelineStorageProvider>
		</PageShell>
	);
}

export function HistoryPage() {
	const [params, setParams] = useSearchParams();
	const sources = useDesktopTimelineSources();
	const user = useCurrentUser();
	const selected = useSelectedTimelineSession();
	const storage: TimelineStorage = params.get('storage') === 'selected' ? 'selected' : 'home';
	return (
		<PageShell width={1180} columnProps={{ pt: 4 }}>
			<PageHeader
				eyebrow="Thingtime"
				title="History"
				variant="ink"
				subtitle="Every change, in its place. Explore your Things as they were."
				after={
					<Button as={Link} to={HISTORY_SETTINGS_HREF} size="sm" variant="outline" flexShrink={0}>
						History settings
					</Button>
				}
			/>
			{selected.connection?.scope.dataPlane !== 'home' ? (
				<Flex gap={2} wrap="wrap" role="group" aria-label="History location">
					{(['home', 'selected'] as const).map((value) => (
						<Button
							key={value}
							size="sm"
							variant={storage === value ? 'solid' : 'outline'}
							aria-pressed={storage === value}
							onClick={() => {
								const next = new URLSearchParams(params);
								next.set('storage', value);
								next.delete('thing');
								setParams(next);
							}}
						>
							{value === 'home' ? 'Home account' : 'Selected database'}
						</Button>
					))}
				</Flex>
			) : null}
			<TimelineStorageProvider storage={storage}>
				<TimelinePanel key={`${user?.id}:${storage}`} thingId={null} urlState sources={sources} />
			</TimelineStorageProvider>
			<MacFileHistory />
		</PageShell>
	);
}

/** The Thing page's owner-only History section. Collapsed by default so the
 * page mounts no Timeline panel (and starts no 10 s / 15 s polls) until the
 * viewer asks for it; the links go to the full browser and to its settings. */
export function ThingHistorySection({ thingId, thingtime }: { thingId: string; thingtime?: readonly string[] }) {
	const user = useCurrentUser();
	const [open, setOpen] = React.useState(false);
	const storage = historyStorageForThing(thingtime);
	const browserHref = `/history?${new URLSearchParams({ storage, thing: thingId })}`;
	return (
		<Box as="section" aria-label="History" borderWidth="1px" borderColor="var(--tt-border)" borderRadius="xl" p={{ base: 4, md: 6 }} minW={0}>
			<Flex align="center" justify="space-between" gap={3} wrap="wrap" mb={open ? 3 : 0}>
				<Heading as="h2" fontSize="md">
					History
				</Heading>
				<Flex gap={2} wrap="wrap">
					<Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
						{open ? 'Hide history' : 'Show history'}
					</Button>
					<Button as={Link} to={browserHref} size="sm" variant="ghost">
						Open History browser
					</Button>
					<Button as={Link} to={HISTORY_SETTINGS_HREF} size="sm" variant="ghost">
						History settings
					</Button>
				</Flex>
			</Flex>
			{open ? (
				<TimelineStorageProvider storage={storage}>
					<TimelinePanel key={`${user?.id}:${thingId}:${storage}`} thingId={thingId} />
				</TimelineStorageProvider>
			) : null}
		</Box>
	);
}

export function TimelineHost() {
	const [query] = useSearchParams();
	const character = query.get('character');
	const identity = React.useSyncExternalStore(subscribeWorkspaceStorage, workspaceStorageIdentity, () => '');
	const [selectedTarget, setTarget] = React.useState<{ identity: string; thingId: string; storage: TimelineStorage } | null>(null);
	const target = selectedTarget?.identity === identity ? selectedTarget : null;
	const location = useLocation();
	React.useEffect(() => setTarget(null), [location.key]);
	React.useEffect(() => {
		const open = (event: Event) => {
			const id = (event as CustomEvent).detail?.thingId;
			if (identity && typeof id === 'string' && id.length > 0 && id.length <= 200)
				setTarget({ identity, thingId: id, storage: (event as CustomEvent).detail?.storage === 'home' ? 'home' : 'selected' });
		};
		window.addEventListener(OPEN_HISTORY, open);
		return () => window.removeEventListener(OPEN_HISTORY, open);
	}, [identity]);
	return (
		<Modal isOpen={target !== null} onClose={() => setTarget(null)} size="5xl" scrollBehavior="inside" isCentered>
			<ModalOverlay zIndex={DRAWER_MODAL_OVERLAY_Z} />
			<ModalContent maxW="min(1100px, calc(100vw - 24px))" maxH="calc(100dvh - 24px)" containerProps={{ zIndex: DRAWER_MODAL_Z }}>
				<ModalHeader pr={12}>
					<Flex align="center" gap={3} wrap="wrap">
						History
						<Button as={Link} to={HISTORY_SETTINGS_HREF} size="xs" variant="link">
							History settings
						</Button>
					</Flex>
				</ModalHeader>
				<ModalCloseButton />
				<ModalBody pb={6} minW={0}>
					{target ? (
						<CharacterHistoryTarget actorId={character} storage={target.storage}>
							<TimelinePanel key={`${identity}:${character}:${target.thingId}:${target.storage}`} thingId={target.thingId} />
						</CharacterHistoryTarget>
					) : null}
				</ModalBody>
			</ModalContent>
		</Modal>
	);
}

function CharacterHistoryTarget({actorId, storage, children}: {actorId:string|null;storage:TimelineStorage;children:React.ReactNode}) {
	const content = <TimelineStorageProvider storage={storage}>{children}</TimelineStorageProvider>;
	return actorId ? <CharacterContentScope actorId={actorId}><TimelineProvider>{content}</TimelineProvider></CharacterContentScope> : content;
}
