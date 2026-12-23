import type { LiveMessage } from '~/live/liveLink';
import type { DeviceRuntimeState } from './deviceTypes';

export type LivePresence = Readonly<Record<string, { online: boolean; at: number }>>;

/** Who the live link says is connected. */
export const applyLiveMessage = (previous: LivePresence, message: LiveMessage): LivePresence => {
	if (message.type === 'devices') return Object.fromEntries(message.devices.map(({ deviceId, online, at }) => [deviceId, { online, at }]));
	if (message.type === 'presence') return { ...previous, [message.deviceId]: { online: message.online, at: message.at } };
	if (message.topic !== 'revoked' || !message.deviceId || !previous[message.deviceId]) return previous;
	const { [message.deviceId]: _revoked, ...rest } = previous;
	return rest;
};

/**
 * Adds live presence to what the API last said. A device the link has not seen
 * keeps the API's answer: phones and older Mac apps report without a link.
 */
export const withLivePresence = (states: Record<string, DeviceRuntimeState>, live: LivePresence): Record<string, DeviceRuntimeState> => {
	const ids = Object.keys(live).filter((id) => states[id]?.summary);
	if (!ids.length) return states;
	const next = { ...states };
	for (const id of ids) {
		const { online, at } = live[id];
		const summary = states[id].summary!;
		const lastSeenAt = Math.max(at, Date.parse(summary.lastSeenAt ?? '') || 0);
		next[id] = {
			...states[id],
			summary: { ...summary, lastSeenAt: new Date(lastSeenAt).toISOString(), ...(online ? { liveLink: true, transportStatus: 'online', serviceStatus: 'running' } : {}) }
		};
	}
	return next;
};
