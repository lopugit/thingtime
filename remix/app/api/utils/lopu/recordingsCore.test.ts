import assert from 'node:assert/strict';
import test from 'node:test';
import {
	DEFAULT_RECORDING_SETTINGS,
	nextRecordingReminderCheckAt,
	parseRecordingInsights,
	parseRecordingSettingsPatch,
	recordingReminderWindow,
	recordingRetryAt,
	recordingSettingsOf,
	RecordingFailure,
	recordingFailureMessage,
	recordingProviderFailure
} from './recordingsCore';

test('recording failures expose closed actionable messages, never provider errors or signed URLs', () => {
	const privateError = new Error('secret credential https://storage.example/signed?token=private');
	assert.match(recordingFailureMessage(privateError, 'transcription'), /transcribe/);
	assert.match(recordingFailureMessage(privateError, 'analysis'), /transcript is saved/);
	for (const [status, expected] of [[401, /credentials/], [403, /credentials/], [429, /quota/], [500, /transcribe/]] as const) {
		const safe = recordingFailureMessage(recordingProviderFailure({ status, message: privateError.message }, 'transcription'));
		assert.match(safe, expected);
		assert.doesNotMatch(safe, /secret credential|signed\?token/);
	}
	const typed = new RecordingFailure('download');
	typed.message = privateError.message;
	assert.match(recordingFailureMessage(typed), /download the saved audio/);
	assert.doesNotMatch(recordingFailureMessage(typed), /secret credential/);
	assert.match(recordingFailureMessage({ code: 'provider_auth', message: privateError.message }), /save/);
});

test('private audio processing requires opt-in; settings patches do not erase unrelated preferences', () => {
	assert.equal(recordingSettingsOf(null).enabled, false);
	assert.deepEqual(parseRecordingSettingsPatch({ enabled: true }), { enabled: true });
	assert.equal(recordingSettingsOf({ enabled: true, createTodos: false }).createTodos, false);
	assert.throws(() => parseRecordingSettingsPatch({ enabled: 'true' }));
	assert.throws(() => parseRecordingSettingsPatch({ ownerId: 'someone-else' }));
	assert.throws(() => parseRecordingSettingsPatch({ timeZone: 'invalid-zone' }));
	assert.throws(() => parseRecordingSettingsPatch({ reminderHour: 24 }));
});

test('daily reminders use local dates and wait for the preferred hour', () => {
	const settings = { ...DEFAULT_RECORDING_SETTINGS, timeZone: 'Australia/Melbourne', reminderHour: 9 };
	assert.deepEqual(recordingReminderWindow(new Date('2026-09-05T22:59:00Z'), settings), { day: '2026-09-06', due: false });
	assert.deepEqual(recordingReminderWindow(new Date('2026-09-05T23:00:00Z'), settings), { day: '2026-09-06', due: true });
	assert.equal(recordingReminderWindow(new Date('2026-10-03T22:00:00Z'), settings).due, true);
	const ny = { ...settings, timeZone: 'America/New_York', reminderHour: 1 };
	assert.deepEqual(recordingReminderWindow(new Date('2026-11-01T05:30:00Z'), ny), recordingReminderWindow(new Date('2026-11-01T06:30:00Z'), ny));
});

test('reminders wake at the exact local reminder time instead of polling', () => {
	const settings = { ...DEFAULT_RECORDING_SETTINGS, timeZone: 'Australia/Melbourne', reminderHour: 9 };
	const at = (now: string, handled: string | null, value = settings) => nextRecordingReminderCheckAt(new Date(now), value, handled).toISOString();
	assert.equal(at('2026-09-05T20:00:00Z', null), '2026-09-05T23:00:00.000Z', 'today, at 09:00 local');
	assert.equal(at('2026-09-05T23:30:00Z', '2026-09-06'), '2026-09-06T23:00:00.000Z', 'handled today: tomorrow at 09:00');
	assert.equal(at('2026-10-03T00:00:00Z', '2026-10-03'), '2026-10-03T22:00:00.000Z', 'daylight saving starts: 09:00 AEDT');
	assert.equal(at('2026-09-06T00:00:00Z', null, { ...settings, timeZone: 'Asia/Kolkata' }), '2026-09-06T03:30:00.000Z', 'half-hour offsets');
	assert.equal(at('2026-09-05T23:30:00Z', null), '2026-09-05T23:45:00.000Z', 'an unsettled open window is retried at the next quarter-hour');
});

test('personal processing is an explicit bounded selection and legacy settings preserve provider mode', () => {
	assert.equal(recordingSettingsOf(null).runtimeDeviceId, null);
	assert.equal(recordingSettingsOf({ enabled: true }).runtimeDeviceId, null);
	assert.deepEqual(parseRecordingSettingsPatch({ runtimeDeviceId: 'paired-worker_1' }), { runtimeDeviceId: 'paired-worker_1' });
	assert.deepEqual(parseRecordingSettingsPatch({ runtimeDeviceId: null }), { runtimeDeviceId: null });
	for (const value of ['', 'a'.repeat(161), 'https://worker.test', {}, [], 1, true])
		assert.throws(() => parseRecordingSettingsPatch({ runtimeDeviceId: value }));
	assert.deepEqual(parseRecordingSettingsPatch({ timeZone: 'UTC' }), { timeZone: 'UTC' });
});

test('analysis accepts grounded todos for bike tubes and ART toothpaste', () => {
	const transcript = 'Remind me to buy bike tubes and ART toothpaste.';
	const items = [
		{ kind: 'todo', title: 'Buy bike tubes', description: '', evidence: 'buy bike tubes' },
		{ kind: 'todo', title: 'Buy ART toothpaste', description: '', evidence: 'ART toothpaste' }
	];
	assert.deepEqual(parseRecordingInsights(JSON.stringify({ items }), transcript), items);
	assert.equal(parseRecordingInsights(JSON.stringify({ items: [items[0], items[0]] }), transcript).length, 1);
	assert.deepEqual(parseRecordingInsights('{"items":[]}', 'Nothing to remember.'), []);
});

test('model output cannot invent evidence or introduce executable actions', () => {
	assert.throws(() => parseRecordingInsights('{"items":[{"kind":"shell","title":"run","evidence":"hello"}]}', 'hello'));
	assert.throws(() => parseRecordingInsights('{"items":[{"kind":"todo","title":"buy","evidence":"invented"}]}', 'hello'));
	assert.throws(() => parseRecordingInsights('not json', 'hello'));
	assert.throws(() => parseRecordingInsights('x'.repeat(70_000), 'hello'));
});

test('provider failures back off with a bounded delay', () => {
	const now = new Date('2026-09-06T00:00:00Z');
	assert.equal(recordingRetryAt(1, now).toISOString(), '2026-09-06T00:02:00.000Z');
	assert.equal(recordingRetryAt(100, now).toISOString(), '2026-09-06T01:00:00.000Z');
});
