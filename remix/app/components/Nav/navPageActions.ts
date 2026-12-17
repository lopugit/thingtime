import React from 'react';

import type { ThingContextMenuAction } from '../Thingtime/ContextMenu/ThingContextMenu';
import type { ThingContextMenuModel, ThingContextSection } from '../Thingtime/ContextMenu/contextMenuModel';
import { navThingEditSection } from './navPageMenu';

// Pages add their own actions to the navigation logo's page menu here: the
// things only the open page knows (the viewer owns it, a draft is unsaved…).
// A page calls useNavPageActions(section, onAction) while it is mounted; the
// menu reads the live list. Actions with an href are plain links; the rest
// reach the page's onAction.

export type NavPageActionsEntry = { section: ThingContextSection; onAction?: (event: ThingContextMenuAction) => void };

const entries = new Map<symbol, NavPageActionsEntry>();
const listeners = new Set<() => void>();
let snapshot: NavPageActionsEntry[] = [];

const publish = () => {
	snapshot = Array.from(entries.values());
	listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};
const none: NavPageActionsEntry[] = [];

/** Register this page's menu section while mounted; pass null when there is nothing to offer. */
export function useNavPageActions(section: ThingContextSection | null, onAction?: (event: ThingContextMenuAction) => void) {
	const handler = React.useRef(onAction);
	handler.current = onAction;
	const serialised = section ? JSON.stringify(section) : '';
	React.useEffect(() => {
		if (!serialised) return;
		const key = Symbol('nav-page-actions');
		entries.set(key, { section: JSON.parse(serialised), onAction: (event) => handler.current?.(event) });
		publish();
		return () => {
			entries.delete(key);
			publish();
		};
	}, [serialised]);
}

/** Offer the edit of the Thing this page shows in the page menu. `model` is
 * that Thing's own context menu (null when it is not the page's Thing) and
 * `onAction` that menu's handler, so the Edit reaches the same command. */
export const useNavThingEditAction = (model: ThingContextMenuModel | null, onAction?: (event: ThingContextMenuAction) => void) =>
	useNavPageActions(navThingEditSection(model), onAction);

export const useRegisteredNavPageActions = (): NavPageActionsEntry[] => React.useSyncExternalStore(subscribe, () => snapshot, () => none);
