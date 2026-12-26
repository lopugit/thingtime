// What a newer build added to an app page's template, for a viewer's saved
// copy that does not have it yet.
//
// The saved Thing is never rewritten for its owner. The app draws the copy
// with the addition in place (Shell/ShellPageHost.tsx), the Builder opens it
// the same way and names what was added (Builder/useWebpage.ts `repaired`),
// and it is written only when the owner saves. Each addition is ordinary
// elements in the Component's `render`, so the owner can move, restyle or
// delete them; a deleted one is not added again (each `render` below says how
// it tells).
//
// One row per page key. A page's blocks have their own repair in appLayout.ts.

import { NOTIFICATIONS_TURN_OFF_LABEL, withNotificationsTurnOff } from './notificationsPageComponent';

type Addition = {
	/** What the Builder says was added. */
	label: string;
	/** The Component's `render` with the addition, or null when there is nothing to add. */
	render: (render: unknown) => Record<string, unknown> | null;
};

const ADDITIONS: Record<string, Addition> = {
	// suiteAppPageKey('thingtime', 'notifications')
	'thingtime-notifications': { label: NOTIFICATIONS_TURN_OFF_LABEL, render: withNotificationsTurnOff }
};

type ComponentLike = { id: string; crystal?: Record<string, any> | null };

export type SavedPageAdditions = {
	/** The new `render` of each Component that gained something, by Component id. */
	renders: Record<string, Record<string, unknown>>;
	/** What was added, for the Builder's note. */
	added: string[];
};

const NONE: SavedPageAdditions = Object.freeze({ renders: Object.freeze({}), added: Object.freeze([]) as unknown as string[] });

/** The additions for the Components of the page saved under `pageKey`. */
export const savedPageAdditions = (pageKey: unknown, componentsByRef: Record<string, ComponentLike | null | undefined> | null | undefined): SavedPageAdditions => {
	const addition = typeof pageKey === 'string' && Object.prototype.hasOwnProperty.call(ADDITIONS, pageKey) ? ADDITIONS[pageKey] : null;
	if (!addition || !componentsByRef) return NONE;
	const renders: Record<string, Record<string, unknown>> = {};
	for (const component of Object.values(componentsByRef)) {
		if (!component?.id || renders[component.id]) continue;
		const render = addition.render(component.crystal?.render);
		if (render) renders[component.id] = render;
	}
	return Object.keys(renders).length ? { renders, added: [addition.label] } : NONE;
};

/** `componentsByRef` with those renders in place; the same object when there are none. */
export const withSavedPageAdditions = <T extends ComponentLike>(componentsByRef: Record<string, T | null>, renders: SavedPageAdditions['renders']): Record<string, T | null> => {
	if (!Object.keys(renders).length) return componentsByRef;
	return Object.fromEntries(
		Object.entries(componentsByRef).map(([ref, component]) => [
			ref,
			component && Object.prototype.hasOwnProperty.call(renders, component.id) ? { ...component, crystal: { ...component.crystal, render: renders[component.id] } } : component
		])
	);
};
