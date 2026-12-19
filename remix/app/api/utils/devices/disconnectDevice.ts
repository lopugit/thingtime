import { getHomeThingsCollection, getSessionsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { revokedSessionPipeline } from '../auth/sessions';
import { deleteAccountedThing, HOME_ACCOUNTED_STORAGE_OPTIONS } from '../storage/accountedThings';
import { deviceFail, type DeviceFail } from './deviceCore';

/** Revoke the owner's paired credentials and optionally remove the device itself. */
export const disconnectDevice = async (ownerId: string, input: unknown): Promise<DeviceFail | { ok: true; deviceId: string; disconnected: true; deleted?: true }> => {
	if (
		!input ||
		typeof input !== 'object' ||
		Array.isArray(input) ||
		!Object.prototype.hasOwnProperty.call(input, 'deviceId') ||
		Object.keys(input).some((key) => key !== 'deviceId' && key !== 'deleteDevice') ||
		(Object.prototype.hasOwnProperty.call(input, 'deleteDevice') && (input as { deleteDevice?: unknown }).deleteDevice !== true)
	) {
		return deviceFail(400, 'An exact deviceId request is required');
	}
	const { deviceId, deleteDevice } = input as { deviceId: unknown; deleteDevice?: true };
	if (typeof deviceId !== 'string' || !deviceId || deviceId.length > 160 || deviceId !== deviceId.trim())
		return deviceFail(400, 'deviceId is required');
	return withHomeMongoTransaction(async (session) => {
		const things = await getHomeThingsCollection();
		const filter = { shareId: deviceId, ownerId, thingtime: 'device' };
		const device = await things.findOne(filter as any, { session, projection: { _id: 1 } });
		if (!device) return deviceFail(404, 'Device not found');
		await (
			await getSessionsCollection()
		).updateMany({ userId: ownerId, purpose: 'device', 'meta.deviceId': deviceId, revokedAt: null }, revokedSessionPipeline(new Date()), { session });
		if (deleteDevice) {
			await deleteAccountedThing(things, { ...filter, _id: device._id }, { ...HOME_ACCOUNTED_STORAGE_OPTIONS, session });
			return { ok: true, deviceId, disconnected: true, deleted: true } as const;
		}
		return { ok: true, deviceId, disconnected: true } as const;
	});
};
