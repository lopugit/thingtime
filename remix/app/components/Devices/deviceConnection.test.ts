import assert from 'node:assert/strict';
import { settingsDocumentBlocks } from '../Settings/settingsDocument';
import { deviceConnectionBlocks } from './deviceConnectionBlocks';
import test from 'node:test';
import { deviceConnectionView, offlineDeviceExplanation } from './deviceConnection';
import type { DeviceSummary } from './deviceTypes';

const now = Date.parse('2026-12-22T12:00:00Z');
const summary = (overrides: Partial<DeviceSummary> = {}) =>
	({ id: 'mac', name: 'Studio Mac', platform: 'macos', pairingStatus: 'paired', transportStatus: 'offline', lastSeenAt: '2026-12-20T12:00:00Z', ...overrides } as DeviceSummary);
const view = (overrides: Partial<Parameters<typeof deviceConnectionView>[0]> = {}) =>
	deviceConnectionView({ summary: summary(), now, host: 'computer', isThisDevice: true, reportingEnabled: false, isAdmin: false, confirm: null, busy: '', error: '', ...overrides });

test('a paired Mac with reporting off is described as paired, not disconnected', () => {
	const result = view();
	assert.equal(result.pairing, 'Paired to your account');
	assert.equal(result.lastCheckIn, '2d ago');
	assert.match(result.reporting, /^Off\./);
	assert.equal(result.showAdminLink, false);
	assert.equal(view({ isAdmin: true }).showAdminLink, true);
	assert.match(offlineDeviceExplanation(summary(), 'offline', false), /is paired/);
	assert.match(offlineDeviceExplanation(summary(), 'offline', true), /is offline/);
	assert.match(offlineDeviceExplanation(summary({ pairingStatus: 'revoked' }), 'offline', false), /not paired/);
});

test('repair is for the device in use, take over is for any other one, and a browser offers neither', () => {
	const offers = (overrides: Parameters<typeof view>[0]) => { const { canRepair, canTakeOver, canUnpair } = view(overrides); return [canRepair, canTakeOver, canUnpair]; };
	assert.deepEqual(offers({}), [true, false, true]);
	assert.deepEqual(offers({ isThisDevice: false }), [false, true, true]);
	assert.deepEqual(offers({ isThisDevice: false, host: 'mobile' }), [false, true, true]);
	assert.deepEqual(offers({ isThisDevice: false, host: null }), [false, false, true]);
	assert.deepEqual(offers({ isThisDevice: false, summary: summary({ pairingStatus: 'revoked' }) }), [false, true, false]);
});

test('a confirmation replaces the actions and names what changes', () => {
	const result = view({ isThisDevice: false, host: 'mobile', confirm: 'take-over' });
	assert.deepEqual([result.idle, result.confirmTakeOver, result.confirmUnpair], [false, true, false]);
	assert.match(result.takeOverText, /Studio Mac.*this phone.*signed out/s);
});

test('the shipped layout is a valid settings document and reads only fields the view has', () => {
	assert.doesNotThrow(() => settingsDocumentBlocks(deviceConnectionBlocks));
	const view = deviceConnectionView({
		summary: { id: 'mac', name: 'Mac', platform: 'macos' } as any, now: 0, host: 'browser', isThisDevice: false,
		reportingEnabled: true, isAdmin: false, confirm: null, busy: '', error: ''
	});
	const known = new Set([...Object.keys(view), 'syncHref']);
	const used = [...JSON.stringify(deviceConnectionBlocks).matchAll(/connection\.([A-Za-z]+)/g)].map((match) => match[1]);
	assert.deepEqual(used.filter((name) => !known.has(name)), []);
});
