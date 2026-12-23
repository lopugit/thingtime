import React from 'react';

import { useAutomationSwitch } from '~/automation/useAutomationSwitches';
import { useLopu } from '~/components/Lopu/useLopu';
import { useApi } from '~/hooks/useApi';
import { apiErrorMessage } from '~/hooks/apiFailure';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { rootIdentity } from '~/utils/rootIdentity';
import { TransientBlockHost, type TransientBlockActions } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { checkInThisDevice, deviceConnectionHost, forgetOnThisDevice, relinkThisDevice } from './deviceConnection.client';
import { deviceConnectionView, type DeviceConnectionConfirm } from './deviceConnection';
import { deviceConnectionBlocks } from './deviceConnectionBlocks';
import { deviceSyncPageHref } from './deviceNavigation';
import type { DeviceSummary } from './deviceTypes';
import { useMobileDeviceSetupStatus } from './MobileDeviceSetupEntry';

const FOCUS_AFTER: Record<string, string> = { 'take-over': 'take-over-cancel', unpair: 'unpair-cancel' };

/** Status, repair, take over and unpair for one device of any platform. */
export function DeviceConnectionSettings({
	summary,
	ownerId,
	now,
	pairedDeviceIds = [],
	ownedDeviceIds = [],
	onChanged
}: {
	summary: DeviceSummary;
	ownerId: string;
	now: number;
	pairedDeviceIds?: readonly string[];
	ownedDeviceIds?: readonly string[];
	onChanged?: () => unknown;
}) {
	const api = useApi();
	const lopu = useLopu();
	const user = useCurrentUser();
	const reportingEnabled = useAutomationSwitch('mac.node');
	const mobile = useMobileDeviceSetupStatus();
	const [confirm, setConfirm] = React.useState<DeviceConnectionConfirm>(null);
	const [busy, setBusy] = React.useState('');
	const [error, setError] = React.useState('');
	const container = React.useRef<HTMLDivElement>(null);
	const lifetime = React.useRef<AbortController | null>(null);
	React.useEffect(() => {
		const controller = new AbortController();
		lifetime.current = controller;
		return () => controller.abort();
	}, []);

	const host = deviceConnectionHost();
	// Entries of this account that the device in use already holds a key for.
	const ownIds =
		host === 'mobile' ? (mobile?.deviceId ? [mobile.deviceId] : []) : pairedDeviceIds.filter((id) => ownedDeviceIds.includes(id));
	const isThisDevice = ownIds.includes(summary.id);

	const shown = React.useRef<DeviceConnectionConfirm>(null);
	React.useEffect(() => {
		// The pressed button leaves the page with its group, so move focus along.
		const target = confirm ? FOCUS_AFTER[confirm] : shown.current;
		shown.current = confirm;
		if (target) container.current?.querySelector<HTMLElement>(`[data-block-id="device-connection-${target}"]`)?.focus();
	}, [confirm]);

	const run = async (label: string, work: (signal: AbortSignal) => Promise<{ title: string; description?: string }>) => {
		const signal = lifetime.current?.signal;
		if (busy || !signal || signal.aborted) return;
		const generation = rootIdentity.read().generation;
		const current = () => !signal.aborted && rootIdentity.read().generation === generation;
		setBusy(label);
		setError('');
		try {
			const done = await work(signal);
			if (current()) {
				setConfirm(null);
				lopu({ ...done, status: 'success' });
			}
		} catch (cause) {
			if (current()) setError(apiErrorMessage(cause, 'That did not finish. Try again.'));
		} finally {
			if (current()) {
				await Promise.resolve(onChanged?.()).catch(() => {});
				if (current()) setBusy('');
			}
		}
	};
	const disconnect = (id: string) => api.v1.disconnectDevice(id, { expectedActor: ownerId, expectedApiOrigin: window.location.origin });
	const forget = (id: string, signal: AbortSignal) => forgetOnThisDevice(ownerId, id, signal).catch(() => {});

	const actions: TransientBlockActions = {
		check: () =>
			run('Checking…', async (signal) => {
				if (!isThisDevice) return { title: 'Status refreshed', description: 'This is the latest check-in your account has from that device.' };
				if (!(await checkInThisDevice(ownerId, summary.id, signal))) throw new Error('Your account no longer accepts this device. Choose Repair to reconnect it.');
				return { title: 'This device checked in ✨' };
			}),
		repair: () =>
			run('Repairing…', async (signal) => {
				await relinkThisDevice(ownerId, summary.id, signal);
				return { title: 'Connection repaired ✨' };
			}),
		'ask-take-over': () => { setError(''); setConfirm('take-over'); },
		'ask-unpair': () => { setError(''); setConfirm('unpair'); },
		cancel: () => { setError(''); setConfirm(null); },
		'take-over': () =>
			run('Taking over…', async (signal) => {
				await relinkThisDevice(ownerId, summary.id, signal);
				// This hardware is one device now; its earlier entries stay, unpaired.
				const earlier = ownIds.filter((id) => id !== summary.id);
				const left = [];
				for (const id of earlier) {
					try {
						await disconnect(id);
						if (host === 'computer') await forget(id, signal);
					} catch { left.push(id); }
				}
				return {
					title: 'Device taken over ✨',
					description: left.length
						? 'This device’s earlier entry is still paired. Unpair it from its own Connection settings.'
						: 'Choose its local sync folders again on this device.'
				};
			}),
		unpair: () =>
			run('Unpairing…', async (signal) => {
				await disconnect(summary.id);
				if (isThisDevice) await forget(summary.id, signal);
				return { title: 'Device unpaired' };
			})
	};
	const connection = {
		...deviceConnectionView({ summary, now, host, isThisDevice, reportingEnabled, isAdmin: user?.isAdmin === true, confirm, busy, error }),
		syncHref: deviceSyncPageHref(summary.id)
	};
	const scopeKey = JSON.stringify([ownerId, summary.id]);
	return (
		<div ref={container}>
			<SettingsDocumentHost documentKey="device-connection" defaultDocument={deviceConnectionBlocks} scopeKey={scopeKey} title="Connection settings">
				{({ blocks, chrome, editing }) => (
					<TransientBlockHost scopeKey={scopeKey} scope={{ connection }} enabled={!editing} actions={actions}>
						<WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
					</TransientBlockHost>
				)}
			</SettingsDocumentHost>
		</div>
	);
}
