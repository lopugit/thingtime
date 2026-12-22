import test from 'node:test';
import assert from 'node:assert/strict';

import { blockMenuModel, createLongPress, hasBlockMenuItems, isMenuKey, keyboardMenuPoint, LONG_PRESS_MS } from './blockMenuCore';

// Manual timers: `tick(ms)` runs what is due.
const fakeTimers = () => {
	let now = 0;
	let next = 0;
	const pending = new Map<number, { at: number; run: () => void }>();
	return {
		set: (run: () => void, ms: number) => {
			pending.set(++next, { at: now + ms, run });
			return next;
		},
		clear: (handle: unknown) => {
			pending.delete(handle as number);
		},
		tick(ms: number) {
			now += ms;
			for (const [id, timer] of [...pending]) {
				if (timer.at > now) continue;
				pending.delete(id);
				timer.run();
			}
		}
	};
};

const setup = (opens = true) => {
	const timers = fakeTimers();
	const presses: { point: { x: number; y: number }; target: string }[] = [];
	const press = createLongPress<string>((point, target) => {
		presses.push({ point, target });
		return opens;
	}, timers);
	return { timers, presses, press };
};

test('a touch held still opens the menu once, blocks the drag, and drops the click it ends with', () => {
	const { timers, presses, press } = setup();
	press.down({ x: 10, y: 20 }, 'touch', 'row');
	assert.equal(press.pressing, true, 'a drag must not start while the press is held');
	timers.tick(LONG_PRESS_MS - 1);
	assert.equal(presses.length, 0);
	timers.tick(1);
	assert.deepEqual(presses, [{ point: { x: 10, y: 20 }, target: 'row' }]);
	assert.equal(press.fired, true);
	press.end();
	assert.equal(press.fired, true, 'the click right after lifting is still dropped');
	press.consume();
	assert.equal(press.fired, false);
	assert.equal(press.pressing, false);
});

test('a lifted press without a click forgets itself, so a later keyboard click still works', () => {
	const { timers, press } = setup();
	press.down({ x: 0, y: 0 }, 'touch', 'row');
	timers.tick(LONG_PRESS_MS);
	press.end();
	timers.tick(400);
	assert.equal(press.fired, false);
});

test('a tap, a scroll and a mouse never open the menu', () => {
	const { timers, presses, press } = setup();
	press.down({ x: 0, y: 0 }, 'touch', 'row');
	timers.tick(200);
	press.end();
	timers.tick(LONG_PRESS_MS);
	press.down({ x: 0, y: 0 }, 'touch', 'row');
	press.move({ x: 0, y: 6 });
	press.move({ x: 0, y: 11 });
	assert.equal(press.pressing, false, 'a moving touch is a scroll or a drag');
	timers.tick(LONG_PRESS_MS);
	press.down({ x: 0, y: 0 }, 'mouse', 'row');
	assert.equal(press.pressing, false);
	timers.tick(LONG_PRESS_MS);
	assert.equal(presses.length, 0);
});

test('a press on something without a menu lets its click through', () => {
	const { timers, press } = setup(false);
	press.down({ x: 0, y: 0 }, 'touch', 'row');
	timers.tick(LONG_PRESS_MS);
	assert.equal(press.fired, false);
	assert.equal(press.pressing, false);
});

test('when the browser opens the menu during a press (Android), the timer stops and the click is dropped', () => {
	const { timers, presses, press } = setup();
	press.down({ x: 0, y: 0 }, 'touch', 'row');
	timers.tick(300);
	press.claim();
	assert.equal(press.fired, true);
	timers.tick(LONG_PRESS_MS);
	assert.equal(presses.length, 0, 'it does not open a second time');
	press.claim();
	press.consume();
	press.claim();
	assert.equal(press.fired, false, 'a right-click with no press in progress claims nothing');
});

test('the context-menu key and Shift+F10 open a menu under the element', () => {
	assert.equal(isMenuKey({ key: 'ContextMenu', shiftKey: false }), true);
	assert.equal(isMenuKey({ key: 'F10', shiftKey: true }), true);
	assert.equal(isMenuKey({ key: 'F10', shiftKey: false }), false);
	assert.equal(isMenuKey({ key: 'Enter', shiftKey: true }), false);
	assert.deepEqual(keyboardMenuPoint({ left: 100, bottom: 40, width: 200 }), { x: 116, y: 40 });
	assert.deepEqual(keyboardMenuPoint({ left: 100, bottom: 40, width: 10 }), { x: 105, y: 40 });
});

test('a menu with no items, or no native part, keeps the browser menu', () => {
	const onAction = () => {};
	assert.equal(hasBlockMenuItems(null), false);
	assert.equal(hasBlockMenuItems({ model: blockMenuModel([]), onAction }), false);
	assert.equal(hasBlockMenuItems({ model: blockMenuModel([{ id: 'rename', label: 'Rename', icon: '✏️' }]), onAction }), true);
	assert.equal(hasBlockMenuItems({ node: null }), false);
	assert.equal(hasBlockMenuItems({ node: 'a native part' }), true);
});
