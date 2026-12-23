import type { DeviceSummary } from './deviceTypes';
import { deviceLastSeenLabel, resolvedDevicePresence } from './deviceStatusPresentation';

/** What the app you are using can pair: this computer, this phone, or nothing (a browser). */
export type DeviceConnectionHost = 'computer' | 'mobile' | null;
export type DeviceConnectionConfirm = 'take-over' | 'unpair' | null;

const PLATFORM_NAMES: Record<string, string> = {
	macos: 'Mac',
	ios: 'iPhone or iPad',
	android: 'Android device',
	watchos: 'Apple Watch',
	windows: 'Windows computer',
	linux: 'Linux computer'
};
export const devicePlatformName = (platform: string): string => PLATFORM_NAMES[platform] || 'Device';

/** Why a paired device can look offline while its connection is fine. */
export const offlineDeviceExplanation = (
	summary: Pick<DeviceSummary, 'pairingStatus' | 'platform'>,
	presence: 'stale' | 'offline',
	reportingEnabled: boolean
): string => {
	if (summary.pairingStatus === 'revoked') return 'This device is not paired. Repair it or take it over in Connection settings.';
	if (summary.platform === 'macos' && !reportingEnabled)
		return 'This Mac is paired. Automatic status reports are turned off, so it checks in when Thingtime starts, wakes or reconnects. The details below are from its last check-in.';
	return presence === 'stale'
		? 'This device has stopped reporting recently. Queueable actions can wait for it to reconnect.'
		: 'This device is offline. Live state may be stale, and unsupported offline actions remain disabled.';
};

export type DeviceConnectionView = ReturnType<typeof deviceConnectionView>;

export const deviceConnectionView = (input: {
	summary: DeviceSummary;
	now: number;
	host: DeviceConnectionHost;
	/** This device's entry is the computer or phone the person is using. */
	isThisDevice: boolean;
	reportingEnabled: boolean;
	isAdmin: boolean;
	confirm: DeviceConnectionConfirm;
	busy: string;
	error: string;
}) => {
	const { summary, now, host, isThisDevice, reportingEnabled, confirm, busy } = input;
	const paired = summary.pairingStatus !== 'revoked';
	const online = paired && resolvedDevicePresence(summary, now) === 'online';
	const mac = summary.platform === 'macos';
	const here = host === 'computer' ? 'this computer' : 'this phone';
	return {
		pairing: paired ? 'Paired to your account' : 'Not paired',
		lastCheckIn: online ? 'Just now' : deviceLastSeenLabel(summary.lastSeenAt, now).replace(/^Last seen /, '').replace(/^./, (letter) => letter.toUpperCase()),
		type: [devicePlatformName(summary.platform), summary.system?.model].filter(Boolean).join(' · '),
		files: summary.lastSyncAt ? deviceLastSeenLabel(summary.lastSyncAt, now).replace(/^Last seen /, '') : '',
		reporting: !mac
			? 'While its Thingtime app is open'
			: reportingEnabled
			? 'On'
			: summary.liveLink
			? 'Connected. It reports while you have this page open.'
			: 'Off. It checks in when Thingtime starts, wakes or reconnects.',
		showAdminLink: mac && !reportingEnabled && input.isAdmin,
		hint: isThisDevice
			? 'This is the device you are using.'
			: host
			? `Take over moves this entry, with its folders and history, to ${here}.`
			: 'To repair or take over a device, open Thingtime in the Mac or phone app on the device that should use this entry.',
		canRepair: isThisDevice,
		canTakeOver: Boolean(host) && !isThisDevice,
		canUnpair: paired,
		idle: !confirm,
		confirmTakeOver: confirm === 'take-over',
		confirmUnpair: confirm === 'unpair',
		takeOverText: `“${summary.name}” will become ${here}. Its name, type and status are replaced with ${here}'s. Folders, history and Things stay. The device that used this entry is signed out of it, waiting commands are cancelled, and local sync folders must be chosen again on ${here}.`,
		unpairText: `“${summary.name}” will be signed out and stop syncing. Its folders, history and Things stay in your account, and you can repair or take it over later.`,
		disabled: Boolean(busy),
		busy,
		error: input.error
	};
};
