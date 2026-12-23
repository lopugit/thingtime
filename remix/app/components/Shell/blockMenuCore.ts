import type { ReactNode } from 'react';

import type { ThingContextMenuAction } from '../Thingtime/ContextMenu/ThingContextMenu';
import type { ThingContextAction, ThingContextMenuModel } from '../Thingtime/ContextMenu/contextMenuModel';

// A block's context menu, and the three ways to open it: right-click, a touch
// long-press, and the keyboard (the context-menu key or Shift+F10). The Builder
// pages' blocks and the native rows they mirror share it, so both layouts open
// the same menu the same ways. `BlockMenu.tsx` wires it to React events.

/** The items, drawn by the shared Thing context menu, or a native part drawn in its place. */
export type BlockMenuSpec = { title?: string } & (
	| { model: ThingContextMenuModel; onAction: (action: ThingContextMenuAction) => void }
	| { node: ReactNode }
);

/** A flat list of items as the shared menu's model. */
export const blockMenuModel = (items: Pick<ThingContextAction, 'id' | 'label' | 'icon' | 'danger' | 'disabled'>[]): ThingContextMenuModel => ({
	sections: [{ id: 'block', actions: items }]
});

/** Whether a menu has anything to show. */
export const hasBlockMenuItems = (spec: BlockMenuSpec | null): spec is BlockMenuSpec =>
	!!spec && ('model' in spec ? spec.model.sections.some((section) => section.actions.length > 0) : spec.node !== null && spec.node !== undefined && spec.node !== false);

export const LONG_PRESS_MS = 500;
// A touch that moves further than this is a scroll or a drag, not a press.
export const LONG_PRESS_SLOP_PX = 10;
// The click a touch long-press ends with arrives within this time of lifting.
const CLICK_AFTER_PRESS_MS = 400;

export type MenuPoint = { x: number; y: number };

/** The context-menu key, or Shift+F10. */
export const isMenuKey = (event: { key: string; shiftKey: boolean }): boolean => event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');

/** Where a keyboard-opened menu appears: just under the element's start. */
export const keyboardMenuPoint = (rect: { left: number; bottom: number; width: number }): MenuPoint => ({ x: rect.left + Math.min(16, rect.width / 2), y: rect.bottom });

type Timers = { set: (run: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
const browserTimers: Timers = { set: (run, ms) => setTimeout(run, ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) };

/**
 * Tracks a touch or pen press; `onPress` runs after LONG_PRESS_MS unless the
 * pointer moved or lifted, and returns whether it opened a menu. While a press
 * is held (`pressing`) a drag must not start; once it opened a menu (`fired`)
 * the click it ends with is dropped. A mouse never long-presses.
 */
export const createLongPress = <Target>(onPress: (point: MenuPoint, target: Target) => boolean, timers: Timers = browserTimers) => {
	let timer: unknown = null;
	let reset: unknown = null;
	let start: MenuPoint | null = null;
	let fired = false;
	const stopTimer = () => {
		if (timer !== null) timers.clear(timer);
		timer = null;
		start = null;
	};
	const clearFired = () => {
		if (reset !== null) timers.clear(reset);
		reset = null;
		fired = false;
	};
	return {
		down(point: MenuPoint, pointerType: string, target: Target) {
			stopTimer();
			clearFired();
			if (pointerType === 'mouse') return;
			start = point;
			timer = timers.set(() => {
				timer = null;
				fired = onPress(point, target);
			}, LONG_PRESS_MS);
		},
		move(point: MenuPoint) {
			if (start && Math.hypot(point.x - start.x, point.y - start.y) > LONG_PRESS_SLOP_PX) stopTimer();
		},
		end() {
			stopTimer();
			if (fired && reset === null) reset = timers.set(clearFired, CLICK_AFTER_PRESS_MS);
		},
		/** The browser opened the menu itself during a press (Android fires contextmenu on long-press). */
		claim() {
			if (timer === null) return;
			stopTimer();
			fired = true;
		},
		/** The click after a long-press was dropped. */
		consume: clearFired,
		get pressing() {
			return timer !== null || fired;
		},
		get fired() {
			return fired;
		}
	};
};
