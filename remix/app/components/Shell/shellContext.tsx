import React from 'react';

import { DEFAULT_SHELL_SCOPE, type ShellScope } from './shellScope';

// The app shell publishes one `shell` scope for the whole window. Templates
// read it through a store rather than a context so a template that never
// mentions `shell` does not redraw when the drawer opens or a notification
// arrives: it keeps reading the frozen default.

let current: ShellScope = DEFAULT_SHELL_SCOPE;
let currentKey = '';
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const publishShellScope = (next: ShellScope | null): void => {
	const key = next ? JSON.stringify(next) : '';
	if (key === currentKey) return;
	currentKey = key;
	current = next || DEFAULT_SHELL_SCOPE;
	for (const listener of listeners) listener();
};

const readDefault = () => DEFAULT_SHELL_SCOPE;
const readCurrent = () => current;

/** The live `shell` scope; the default when `enabled` is false. */
export const useShellScope = (enabled = true): ShellScope => React.useSyncExternalStore(subscribe, enabled ? readCurrent : readDefault, readDefault);

/** Whether a template refers to the `shell` scope at all. */
export const templateUsesShell = (render: unknown): boolean => {
	if (!render || typeof render !== 'object') return false;
	try {
		return /\bshell\b/.test(JSON.stringify(render));
	} catch {
		return false;
	}
};

// Runs one `$ui` `command` input. Supplied by the app shell (ShellProvider).
export type ShellCommandRunner = (input: Record<string, unknown>, origin: Element | null, trusted: boolean) => void;

export const ShellCommandContext = React.createContext<ShellCommandRunner | null>(null);

// True only inside the app-shell navbar host when the navbar's definition is
// the code default, a system-seeded copy or the viewer's own saved page. It
// gates `preference.set`; every other command is a plain navigation gesture.
export const ShellTrustContext = React.createContext(false);

/** The `command` runner for this surface, with its trust level applied. */
export const useShellCommand = (): ((input: Record<string, unknown>, origin: Element | null) => void) | undefined => {
	const run = React.useContext(ShellCommandContext);
	const trusted = React.useContext(ShellTrustContext);
	return React.useMemo(() => (run ? (input: Record<string, unknown>, origin: Element | null) => run(input, origin, trusted) : undefined), [run, trusted]);
};
