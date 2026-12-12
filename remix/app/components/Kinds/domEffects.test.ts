import assert from 'node:assert/strict';
import test from 'node:test';

import { blurTarget, controlDialog, controlMedia, downloadFile, downloadName } from './domEffects';

const fakeMedia = () => {
	const calls: string[] = [];
	const media = {
		paused: true,
		muted: false,
		currentTime: 12,
		play() {
			calls.push('play');
			this.paused = false;
			return Promise.reject(new Error('NotAllowedError'));
		},
		pause() {
			calls.push('pause');
			this.paused = true;
		}
	};
	return { media, calls };
};

test('$ui media drives an <audio>/<video> by id and ignores other elements', async () => {
	const { media, calls } = fakeMedia();
	const lookup = (id: string) => (id === 'clip' ? (media as unknown as Element) : id === 'div' ? ({} as Element) : null);
	assert.ok(controlMedia({ target: '#clip', action: 'toggle' }, lookup));
	assert.ok(controlMedia({ target: 'clip', action: 'toggle' }, lookup));
	assert.ok(controlMedia({ target: 'clip', action: 'restart' }, lookup));
	assert.equal(media.currentTime, 0);
	assert.ok(controlMedia({ target: 'clip', action: 'seek', time: 42.5 }, lookup));
	assert.equal(media.currentTime, 42.5);
	controlMedia({ target: 'clip', action: 'seek', time: -1 }, lookup);
	controlMedia({ target: 'clip', action: 'seek', time: 'soon' }, lookup);
	assert.equal(media.currentTime, 42.5);
	controlMedia({ target: 'clip', action: 'toggleMute' }, lookup);
	assert.equal(media.muted, true);
	controlMedia({ target: 'clip', action: 'unmute' }, lookup);
	assert.equal(media.muted, false);
	assert.deepEqual(calls, ['play', 'pause', 'play']);
	assert.equal(controlMedia({ target: 'div', action: 'play' }, lookup), false, 'not a media element');
	assert.equal(controlMedia({ target: 'missing', action: 'play' }, lookup), false, 'retried until the element appears');
	await new Promise((resolve) => setTimeout(resolve, 0)); // a refused play() never surfaces as an unhandled rejection
});

test('$ui dialog opens and closes a <dialog>, letting tt-dialog run its own dismissal', () => {
	const make = (cancelHandled: boolean) => {
		const dialog = {
			open: false,
			events: [] as string[],
			showModal() {
				this.open = true;
			},
			close() {
				this.open = false;
			},
			dispatchEvent(event: Event) {
				this.events.push(event.type);
				if (cancelHandled) event.preventDefault();
				return !event.defaultPrevented;
			}
		};
		return dialog;
	};
	const plain = make(false);
	const lookup = (id: string) => (id === 'filters' ? (plain as unknown as Element) : null);
	assert.ok(controlDialog({ target: 'filters' }, lookup));
	assert.equal(plain.open, true);
	assert.ok(controlDialog({ target: 'filters', action: 'toggle' }, lookup));
	assert.equal(plain.open, false);
	assert.deepEqual(plain.events, ['cancel']);
	const owned = make(true);
	owned.open = true;
	controlDialog({ target: 'x', action: 'close' }, () => owned as unknown as Element);
	assert.equal(owned.open, true, 'a tt-dialog that handles cancel (closeDisabled, closeQuery) decides');
	assert.equal(controlDialog({ target: 'nope' }, () => null), false);
});

test('$ui blur drops focus from the target or the focused element', () => {
	let blurred = 0;
	const field = { blur: () => blurred++ };
	assert.ok(blurTarget({ target: 'q' }, (id) => (id === 'q' ? (field as unknown as Element) : null)));
	assert.equal(blurred, 1);
	assert.equal(blurTarget({ target: 'missing' }, () => null), false);
	assert.ok(blurTarget({ target: 'has space' }, () => null), 'an invalid id is ignored, not retried');
});

test('$ui download saves only text with a safe name and an allowed type', () => {
	assert.deepEqual(downloadFile({ text: 'a,b', filename: 'vans', type: 'text/csv' }), { name: 'vans.csv', type: 'text/csv', text: 'a,b' });
	assert.deepEqual(downloadFile({ text: '{}', filename: 'data.json', type: 'application/json' }), { name: 'data.json', type: 'application/json', text: '{}' });
	assert.equal(downloadFile({ text: 'x', type: 'text/html' })!.type, 'text/plain', 'html and scripts are never offered');
	assert.equal(downloadFile({ filename: 'x' }), null);
	assert.equal(downloadName('../../etc/passwd', 'text/plain'), 'etc-passwd.txt');
	assert.equal(downloadName('..', 'text/csv'), 'download.csv');
	assert.equal(downloadName('re:port<1>', 'text/markdown'), 're-port-1-.md');
	assert.equal(downloadName(undefined, 'text/calendar'), 'download.ics');
});
