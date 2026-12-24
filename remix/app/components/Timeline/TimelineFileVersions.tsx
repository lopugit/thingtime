import { setItemMakingRoom } from '../../hooks/localCache';
import React from 'react';
import { Box, Button, Flex, Text } from '@chakra-ui/react';
import { useApi } from '../../hooks/useApi';
import { useDataPlane } from '../../hooks/useDataPlane';
import { apiErrorMessage } from '../../hooks/apiFailure';
import { useTimelineSession } from '../../timeline/TimelineProvider';
import { TIMELINE_CHANGED_EVENT } from '../../timeline/clientEvents';
import { type TimelineEvent, type TimelineScope } from '../../timeline/contract';
import { rootIdentity } from '../../utils/rootIdentity';
import { getElectronBridge } from '../../utils/electronBridge';
import { attachmentContentUrl } from '../Attachments/attachmentUiCore';
import type { CloudFile, CloudFileCommit } from '../../fileSync/cloudFile';
import { exportFileVersion, supportsFileExport } from '../../fileSync/fileExport.client';
import {
	checkFileRestoreReceipt,
	desktopFileRestoreScope,
	fileContentId,
	fileRestoreCommand,
	fileRestoreKey,
	parseFileRestoreCommand,
	timelineFileVersion
} from '../../fileSync/fileVersions';

export function TimelineFileVersions({ event, onApplied }: { event: TimelineEvent; onApplied(): void }) {
	const session = useTimelineSession();
	const plane = useDataPlane();
	const scope = session.connection?.scope;
	const before = timelineFileVersion(event, 'before'),
		after = timelineFileVersion(event, 'after');
	if (!scope || scope.ownerId !== event.ownerId || scope.dataPlane !== 'home' || (!before && !after)) return null;
	const versions = after ? [{ label: 'Saved file version', file: after }] : [];
	if (before && before.content.attachmentId !== after?.content.attachmentId) versions.unshift({ label: 'Before this change', file: before });
	return (
		<Box mb={4}>
			{plane !== 'home' && (
				<Text fontSize="sm" color="var(--tt-muted)">
					Switch to home storage to download or restore file versions.
				</Text>
			)}
			{versions.map(({ label, file }) => (
				<TimelineFileVersion
					key={`${session.identity}:${event.id}:${file.revision}`}
					label={label}
					version={file}
					scope={scope}
					enabled={!!session.connection?.verified && plane === 'home'}
					onApplied={onApplied}
				/>
			))}
		</Box>
	);
}

type TimelineFileVersionProps = {
	label: string;
	version: CloudFile;
	scope: TimelineScope;
	enabled: boolean;
	onApplied(): void;
};

export function TimelineFileVersion(props: TimelineFileVersionProps) {
	const { scope } = props;
	const bridge = getElectronBridge();
	const identity = React.useSyncExternalStore(rootIdentity.subscribe, rootIdentity.read, rootIdentity.read);
	const [verified, setVerified] = React.useState<{ generation: number; renderer: TimelineScope; restore: TimelineScope | null }>();
	React.useEffect(() => {
		if (!bridge?.getInfo || identity.pending) return;
		let current = true;
		const generation = identity.generation;
		void bridge.getInfo().then(info => {
			if (current && getElectronBridge() === bridge && rootIdentity.read().generation === generation && !rootIdentity.read().pending)
				setVerified({ generation, renderer: scope, restore: desktopFileRestoreScope(scope, info) });
		}).catch(() => {});
		return () => { current = false; };
	}, [bridge, identity.generation, identity.pending, scope]);
	const restoreScope = !bridge ? scope : !identity.pending && verified?.generation === identity.generation && verified.renderer === scope ? verified.restore : null;
	const actionKey = JSON.stringify([identity.generation, scope.ownerId, scope.dataPlane, scope.apiOrigin, restoreScope?.apiOrigin, props.version.id, props.version.revision]);
	return <TimelineFileVersionActions key={actionKey} {...props} enabled={props.enabled && (!bridge || !!restoreScope)} restoreScope={restoreScope} />;
}

function TimelineFileVersionActions({
	label,
	version,
	scope,
	restoreScope,
	enabled,
	onApplied
}: TimelineFileVersionProps & { restoreScope: TimelineScope | null }) {
	const api = useApi();
	const key = restoreScope ? fileRestoreKey(restoreScope, version) : null;
	const [initial] = React.useState(() => {
		try {
			const saved = key ? localStorage.getItem(key) : null;
			return { command: saved ? parseFileRestoreCommand(JSON.parse(saved), version) : null, error: '' };
		} catch {
			return { command: null, error: 'Could not read the saved restore. Reopen History after local storage is available.' };
		}
	});
	const [command, setCommand] = React.useState<CloudFileCommit | null>(initial.command);
	const [review, setReview] = React.useState<CloudFile | null>(null);
	const [error, setError] = React.useState(initial.error);
	const [message, setMessage] = React.useState('');
	const [busy, setBusy] = React.useState(false);
	const [saving, setSaving] = React.useState(false);
	const [refused, setRefused] = React.useState(false);
	const active = React.useRef<AbortController | null>(null);
	const live = React.useRef(enabled);
	live.current = enabled;
	React.useEffect(() => {
		// Effect cleanup also runs during StrictMode's mount replay. Reinstall
		// the current permission state along with the identity subscription.
		live.current = enabled;
		if (!enabled) setBusy(false);
		const unsubscribe = rootIdentity.subscribe(() => {
			active.current?.abort();
			live.current = false;
			setBusy(false);
		});
		return () => {
			unsubscribe();
			active.current?.abort();
			live.current = false;
		};
	}, [enabled]);
	const run = async (work: (check: () => void, signal: AbortSignal) => Promise<void>, restoring = true) => {
		if (!live.current || active.current || (restoring && (!key || initial.error))) return;
		const controller = new AbortController();
		active.current = controller;
		const generation = rootIdentity.read().generation;
		const check = () => {
			controller.signal.throwIfAborted();
			if (!live.current || scope.apiOrigin !== window.location.origin || rootIdentity.read().pending || rootIdentity.read().generation !== generation)
				throw Error('Your account or storage changed. Reopen History.');
		};
		setBusy(true);
		setError('');
		setMessage('');
		try {
			check();
			await work(check, controller.signal);
		} catch (failure) {
			if (!controller.signal.aborted) {
				setError(
					apiErrorMessage(
						failure,
						restoring ? 'Could not finish. Retry checks the same saved restore.' : 'Could not save this version. Check Files before trying again.'
					)
				);
				if (restoring) setRefused((failure as { status?: number })?.status === 409);
			}
		} finally {
			if (active.current === controller) active.current = null;
			if (!controller.signal.aborted) setBusy(false);
		}
	};
	const prepare = () =>
		run(async (check, signal) => {
			if (!key || !restoreScope) return;
			const pending = localStorage.getItem(key);
			if (pending) {
				setCommand(parseFileRestoreCommand(JSON.parse(pending), version));
				return;
			}
			const current = await api.v1.files.read(restoreScope, version.id, { signal });
			check();
			setReview(current);
		});
	const apply = () =>
		run(async (check, signal) => {
			if (!key || !restoreScope || (!command && !review)) return;
			const saved = localStorage.getItem(key);
			const input = command ?? fileRestoreCommand(review!, version, crypto.randomUUID());
			if (saved && JSON.stringify(parseFileRestoreCommand(JSON.parse(saved), version)) !== JSON.stringify(input))
				throw Error('Another restore is pending. Reopen History to check its result.');
			// Persist the immutable command BEFORE sending. Reopening this version
			// retries the same operation even after a lost reply or browser restart.
			setItemMakingRoom(localStorage, key, JSON.stringify(input));
			setCommand(input);
			setReview(null);
			setRefused(false);
			check();
			const result = await api.v1.files.commit(restoreScope, input, { signal });
			check();
			await checkFileRestoreReceipt(result?.file, input, version, scope.ownerId);
			check();
			if (localStorage.getItem(key) === JSON.stringify(input)) localStorage.removeItem(key);
			setCommand(null);
			setMessage('File version restored. Earlier versions remain in History.');
			onApplied();
			window.dispatchEvent(new Event(TIMELINE_CHANGED_EVENT));
			window.dispatchEvent(new Event('thingtime:root-data-refresh'));
		});
	const reviewAgain = () => {
		if (!key || !refused || !command) return;
		try {
			if (localStorage.getItem(key) === JSON.stringify(command)) localStorage.removeItem(key);
			setCommand(null);
			setRefused(false);
			setError('');
			setReview(null);
		} catch {
			setError('Could not clear the refused restore.');
		}
	};
	const contentId = fileContentId(version);
	const save = () =>
		run(async (check, signal) => {
			setSaving(true);
			try {
				const saved = await exportFileVersion(scope, version, signal);
				check();
				setMessage(saved ? 'File saved and checked. This version remains in History.' : 'Save cancelled. This version remains in History.');
			} finally {
				setSaving(false);
			}
		}, false);
	return (
		<Box borderTop="1px solid var(--tt-border-light, #f0f0f2)" pt={3} mt={3} minW={0}>
			<Text fontWeight="600" fontSize="sm">
				{label}
			</Text>
			<Text fontSize="sm" overflowWrap="anywhere">
				{version.name} · {version.content.size.toLocaleString()} bytes
			</Text>
			<Text fontSize="xs" color="var(--tt-muted)" mt={2}>
				Content ID
			</Text>
			<Text as="code" display="block" fontSize="xs" overflowWrap="anywhere" userSelect="text">
				{contentId}
			</Text>
			<Flex gap={2} wrap="wrap" mt={3}>
				{enabled && supportsFileExport() ? (
					<Button size="sm" variant="outline" isDisabled={busy} onClick={() => void save()}>
						Save this version
					</Button>
				) : (
					enabled && (
						<Button
							as="a"
							size="sm"
							variant="outline"
							href={attachmentContentUrl(version.content.attachmentId, true)}
							target="_blank"
							rel="noopener noreferrer"
						>
							Download this version
						</Button>
					)
				)}
				{!review && !command && (
					<Button size="sm" variant="outline" isDisabled={!enabled || !restoreScope || busy || !!initial.error} onClick={() => void prepare()}>
						Review restore
					</Button>
				)}
			</Flex>
			{review && (
				<Box mt={3}>
					<Text fontSize="sm" overflowWrap="anywhere">
						Restore these bytes to “{review.name}” in its current folder{review.trashed ? ' and take it out of Trash' : ''}? The current version stays
						in History.
					</Text>
					<Flex gap={2} wrap="wrap" mt={2}>
						<Button size="sm" isDisabled={!enabled || busy} onClick={() => void apply()}>
							Restore this version
						</Button>
						<Button size="sm" variant="ghost" isDisabled={busy} onClick={() => setReview(null)}>
							Cancel restore
						</Button>
					</Flex>
				</Box>
			)}
			{command && (
				<Box mt={3}>
					<Text fontSize="sm">A restore was started. Retry to check and finish that same operation.</Text>
					<Button mt={2} size="sm" isDisabled={!enabled || busy} onClick={() => void apply()}>
						Retry restore
					</Button>
					{refused && (
						<Button mt={2} ml={2} size="sm" variant="ghost" onClick={reviewAgain}>
							Review latest file
						</Button>
					)}
				</Box>
			)}
			{busy && (
				<Box mt={2}>
					<Text role="status" fontSize="sm">
						{saving ? 'Preparing this version. Choose where to save it in Files…' : 'Checking file version…'}
					</Text>
					{saving && (
						<Button
							size="sm"
							variant="ghost"
							mt={2}
							onClick={() => {
								active.current?.abort();
								setBusy(false);
								setSaving(false);
								setMessage('Saving stopped. Check any file already created in Files before trying again.');
							}}
						>
							Cancel saving
						</Button>
					)}
				</Box>
			)}
			{error && (
				<Text role="alert" fontSize="sm" mt={2} overflowWrap="anywhere">
					{error}
				</Text>
			)}
			{message && (
				<Text role="status" fontSize="sm" mt={2}>
					{message}
				</Text>
			)}
		</Box>
	);
}
