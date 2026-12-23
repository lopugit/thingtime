import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { getElectronBridge } from '~/utils/electronBridge';
import { requestMobileDevice, supportsMobileDevice, type MobileDeviceStatus } from './mobileDeviceBridge';
import { mobileDeviceScope, publishMobileDeviceObservation } from './mobileDeviceObservations';
import { rootIdentity } from '~/utils/rootIdentity';
import type { DeviceConnectionHost } from './deviceConnection';

export const deviceConnectionHost = (): DeviceConnectionHost =>
	getElectronBridge()?.nodeCompletePairing ? 'computer' : supportsMobileDevice() ? 'mobile' : null;

/** One phone request whose answer every mounted device view shares. */
const phone = async (ownerId: string, action: 'status' | 'pair', signal: AbortSignal, relinkDeviceId?: string): Promise<MobileDeviceStatus> => {
	const scope = mobileDeviceScope(window.location.origin, ownerId, rootIdentity.read().generation);
	const status = await requestMobileDevice(ownerId, action, signal, undefined, relinkDeviceId);
	publishMobileDeviceObservation(scope, status);
	return status;
};

/** Asks this device to report now. True when the account accepted the report. */
export const checkInThisDevice = async (ownerId: string, deviceId: string, signal: AbortSignal): Promise<boolean> => {
	if (deviceConnectionHost() === 'mobile') return (await phone(ownerId, 'status', signal)).state === 'paired';
	const bridge = getElectronBridge();
	if (!bridge?.nodeCheckIn) throw new Error('Update Thingtime Desktop on this computer to check in from here.');
	const report = (await bridge.nodeCheckIn()).devices.find((device) => device.deviceId === deviceId);
	if (report?.outcome === 'failed') throw new Error('This computer could not reach Thingtime. Check its network and try again.');
	return report?.outcome === 'reported';
};

const relinkChallenge = async (ownerId: string, deviceId: string, signal: AbortSignal): Promise<string> => {
	await requireThingtimeCapability('api.devices-pairing', '1.2.0', window.location.origin);
	const response = await fetch('/api/v1/devices/pairing', {
		method: 'POST',
		credentials: 'include',
		headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
		body: JSON.stringify({ deviceId }),
		signal
	});
	const payload = (await response.json().catch(() => null)) as {
		ok?: boolean; error?: string; ownerId?: string; deviceId?: string; pairing?: { pairingSecret?: string };
	} | null;
	const secret = payload?.pairing?.pairingSecret;
	if (!response.ok || payload?.ok !== true || !secret) throw new Error(payload?.error || 'Thingtime could not start reconnecting this device.');
	// A server that ignored deviceId would add another device instead.
	if (payload.deviceId !== deviceId || payload.ownerId !== ownerId) throw new Error('Your account or this device changed. Reload and try again.');
	return secret;
};

/** Makes the device this app runs on use an existing device entry. */
export const relinkThisDevice = async (ownerId: string, deviceId: string, signal: AbortSignal): Promise<void> => {
	if (deviceConnectionHost() === 'mobile') {
		const status = await phone(ownerId, 'pair', signal, deviceId);
		if (status.state !== 'paired' || status.deviceId !== deviceId) throw new Error('This phone did not finish reconnecting. Try again.');
		return;
	}
	const bridge = getElectronBridge();
	const status = await bridge?.nodeGetStatus?.();
	if (!bridge?.nodeCompletePairing || status?.loginItem?.registered !== true) throw new Error('Start the Thingtime Node service on this computer first.');
	// A claim whose answer was lost must be settled before another one starts.
	if (status.recoverablePairing === true) await bridge.nodeResumePairing?.({ commandId: `pair-resume-${crypto.randomUUID()}` });
	const pairingSecret = await relinkChallenge(ownerId, deviceId, signal);
	const completed = await bridge.nodeCompletePairing({ pairingSecret, commandId: `relink-${crypto.randomUUID()}` });
	if (completed.pairingStatus !== 'paired') throw new Error('This computer did not finish reconnecting. Try again.');
};

/** Drops this computer's saved key once the account has disconnected the device.
 * Older desktop builds keep the refused key, which can no longer do anything. */
export const forgetOnThisDevice = async (ownerId: string, deviceId: string, signal: AbortSignal): Promise<void> => {
	if (deviceConnectionHost() === 'mobile') await phone(ownerId, 'status', signal);
	else await getElectronBridge()?.nodeForgetDevice?.({ deviceId });
};
