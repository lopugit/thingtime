import assert from 'node:assert/strict';
import test from 'node:test';

import { liveRetryMs, openLiveLink, type LiveMessage, type LiveTicket } from './liveLink';

const settle = () => new Promise((resolve) => setImmediate(resolve));
const fixture = (answers: Array<LiveTicket | Error> = []) => {
	const timers: Array<{ run: () => void; ms: number }> = [];
	const sockets: any[] = [];
	const messages: LiveMessage[] = [];
	const connected: boolean[] = [];
	const state = { visible: true, tickets: 0, visibility: () => {} };
	const stop = openLiveLink({
		ticket: async () => {
			state.tickets += 1;
			const answer = answers.shift() ?? { enabled: true, url: 'wss://live.example', protocol: 'p', ticket: 't' };
			if (answer instanceof Error) throw answer;
			return answer;
		},
		connect: (url, protocols) => {
			const socket = { url, protocols, sent: [] as string[], closed: false, onopen: null, onmessage: null, onclose: null, send(text: string) { this.sent.push(text); }, close() { this.closed = true; } };
			sockets.push(socket);
			return socket as any;
		},
		visible: () => state.visible,
		onVisibility: (listener) => { state.visibility = listener; return () => { state.visibility = () => {}; }; },
		setTimer: (run, ms) => { const timer = { run, ms }; timers.push(timer); return timer; },
		clearTimer: (timer) => { const index = timers.indexOf(timer); if (index >= 0) timers.splice(index, 1); },
		random: () => 0.5
	}, { message: (message) => messages.push(message), connected: (value) => connected.push(value) });
	const fire = () => timers.shift()!.run();
	return { state, timers, sockets, messages, connected, stop, fire };
};

test('one idle socket carries nudges and nothing repeats but the keep-alive', async () => {
	const f = fixture();
	await settle();
	assert.deepEqual([f.sockets[0].url, f.sockets[0].protocols], ['wss://live.example', ['p', 't']]);
	f.sockets[0].onopen();
	f.sockets[0].onmessage({ data: '{"type":"changed","topic":"device","deviceId":"mac"}' });
	f.sockets[0].onmessage({ data: '{"type":"other"}' });
	f.sockets[0].onmessage({ data: 'not json' });
	assert.deepEqual(f.messages, [{ type: 'changed', topic: 'device', deviceId: 'mac' }]);
	for (let index = 0; index < 5; index += 1) { f.fire(); f.sockets[0].onmessage({ data: 'pong' }); }
	assert.deepEqual([f.state.tickets, f.sockets.length, f.sockets[0].sent.length], [1, 1, 5]);
	f.stop();
	assert.deepEqual([f.sockets[0].closed, f.timers.length, f.connected], [true, 0, [true, false]]);
});

test('a hidden page lets go after a grace period and returns at once', async () => {
	const f = fixture();
	await settle();
	f.sockets[0].onopen();
	f.state.visible = false; f.state.visibility();
	f.state.visible = true; f.state.visibility();
	assert.equal(f.sockets[0].closed, false, 'a quick switch keeps it');
	f.state.visible = false; f.state.visibility();
	f.timers.at(-1)!.run();
	assert.equal(f.sockets[0].closed, true);
	f.state.visible = true; f.state.visibility();
	await settle();
	assert.equal(f.sockets.length, 2);
	f.stop();
});

test('failures back off, a silent socket is replaced, and off asks nothing more', async () => {
	assert.deepEqual([0, 1, 2, 30].map((failures) => liveRetryMs(failures, () => 0.5)), [5_000, 10_000, 20_000, 3_600_000]);
	const f = fixture([new Error('offline'), { enabled: true, url: 'wss://live.example', protocol: 'p', ticket: 't' }]);
	await settle();
	assert.deepEqual(f.timers.map((timer) => timer.ms), [5_000]);
	f.fire();
	await settle();
	f.sockets[0].onopen();
	f.fire(); f.fire();
	assert.deepEqual([f.sockets[0].closed, f.timers.length], [true, 1], 'no pong: reconnect later');
	f.stop();

	const replaced = fixture();
	await settle();
	replaced.sockets[0].onopen();
	replaced.sockets[0].onclose({ code: 4000 });
	assert.equal(replaced.timers.length, 0);
	const off = fixture([{ enabled: false }]);
	await settle();
	assert.deepEqual([off.sockets.length, off.timers.length], [0, 0]);
});
