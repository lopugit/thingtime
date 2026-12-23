import assert from 'node:assert/strict';
import test from 'node:test';

import { applyLiveMessage, withLivePresence } from './deviceLivePresence';
import { resolvedDevicePresence } from './deviceStatusPresentation';

const states = { mac: { summary: { id: 'mac', lastSeenAt: '2026-12-01T00:00:00.000Z', transportStatus: 'offline', serviceStatus: 'degraded' } }, phone: { summary: { id: 'phone', lastSeenAt: null, transportStatus: 'offline' } } } as any;
const now = Date.parse('2026-12-23T00:00:00.000Z');

test('a linked device reads as online however old its last check-in is', () => {
	const live = applyLiveMessage({}, { type: 'devices', devices: [{ deviceId: 'mac', online: true, at: now - 3_600_000 }] });
	const shown = withLivePresence(states, live);
	assert.equal(resolvedDevicePresence(shown.mac.summary!, now), 'online');
	assert.equal(shown.mac.summary!.serviceStatus, 'running');
	assert.equal(shown.phone, states.phone, 'an unlinked device keeps the API answer');
	assert.equal(states.mac.summary.transportStatus, 'offline', 'the stored state is untouched');
});

test('leaving updates the last contact, and unpairing forgets the device', () => {
	const live = applyLiveMessage({}, { type: 'presence', deviceId: 'mac', online: false, at: now });
	const shown = withLivePresence(states, live);
	assert.deepEqual([resolvedDevicePresence(shown.mac.summary!, now), shown.mac.summary!.lastSeenAt], ['offline', new Date(now).toISOString()]);
	assert.deepEqual(applyLiveMessage(live, { type: 'changed', topic: 'revoked', deviceId: 'mac' }), {});
	assert.equal(applyLiveMessage(live, { type: 'changed', topic: 'device', deviceId: 'mac' }), live);
	assert.equal(withLivePresence(states, {}), states);
});
