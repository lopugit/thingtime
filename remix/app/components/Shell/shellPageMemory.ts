import React from 'react';

import type { ShellPageScope } from './shellContext';
import { DEFAULT_SHELL_FIELDS, DEFAULT_SHELL_NESTED, EXAMPLE_SHELL_FIELDS, EXAMPLE_SHELL_NESTED } from './shellFieldRowsScope';
import { DEFAULT_SHELL_DOCS, DEFAULT_SHELL_FEED, DEFAULT_SHELL_LOPU_PAGE, DEFAULT_SHELL_MESSAGES, DEFAULT_SHELL_NOTIFICATIONS_PAGE, DEFAULT_SHELL_PASSWORDS, DEFAULT_SHELL_SCHEMAS_PAGE, DEFAULT_SHELL_SEARCH_PAGE, DEFAULT_SHELL_COMPONENTS_PAGE, DEFAULT_SHELL_PROFILE, DEFAULT_SHELL_SETTINGS, DEFAULT_SHELL_THING, DEFAULT_SHELL_THINGS, EXAMPLE_SHELL_DOCS, EXAMPLE_SHELL_FEED, EXAMPLE_SHELL_LOPU_PAGE, EXAMPLE_SHELL_MESSAGES, EXAMPLE_SHELL_NOTIFICATIONS_PAGE, EXAMPLE_SHELL_PASSWORDS, EXAMPLE_SHELL_SCHEMAS_PAGE, EXAMPLE_SHELL_SEARCH_PAGE, EXAMPLE_SHELL_COMPONENTS_PAGE, EXAMPLE_SHELL_PROFILE, EXAMPLE_SHELL_SETTINGS, EXAMPLE_SHELL_THING, EXAMPLE_SHELL_THINGS, type ShellScope } from './shellScope';

// The Builder canvas draws a Thing page, profile, Things page, feed, settings or Messages template with
// example data, so every section is there to select. "Show my data" swaps in
// the last one of each this viewer opened in this tab instead: data they have
// already read, held in memory only and never saved.

type ShellPageMemory = { viewerId: string | null; pages: ShellPageScope; showMine: boolean };

let memory: ShellPageMemory = { viewerId: null, pages: {}, showMine: false };
const listeners = new Set<() => void>();
const publish = (next: ShellPageMemory) => {
	memory = next;
	for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};
const read = () => memory;

/** Remember a page's scope once it shows a loaded Thing or profile. The password
 * manager's is left out on purpose: its canvas always shows the example. So does
 * the docs home's, which holds only public counts. */
export const rememberShellPage = (viewerId: string, scope: ShellPageScope): void => {
	const pages = memory.viewerId === viewerId ? memory.pages : {};
	const next: ShellPageScope = { ...pages };
	if (scope.thing?.ready) next.thing = scope.thing;
	if (scope.profile?.ready) next.profile = scope.profile;
	if (scope.things) next.things = scope.things;
	if (scope.feed) next.feed = scope.feed;
	if (scope.messages) next.messages = scope.messages;
	if (scope.notificationsPage) next.notificationsPage = scope.notificationsPage;
	if (scope.searchPage) next.searchPage = scope.searchPage;
	if (scope.schemasPage) next.schemasPage = scope.schemasPage;
	if (scope.componentsPage) next.componentsPage = scope.componentsPage;
	if (scope.lopuPage) next.lopuPage = scope.lopuPage;
	if (scope.settings) next.settings = scope.settings;
	// The pages rebuild their scope on every render; publish only real changes.
	if (memory.viewerId === viewerId && JSON.stringify(next) === JSON.stringify(pages)) return;
	publish({ ...memory, viewerId, pages: next });
};

export const setShowMyShellData = (showMine: boolean): void => {
	if (memory.showMine !== showMine) publish({ ...memory, showMine });
};

/** The remembered pages for this viewer, only while "Show my data" is on; and whether it is on. */
export const useShellPageMemory = (viewerId: string | null | undefined): { showMine: boolean; pages: ShellPageScope } => {
	const current = React.useSyncExternalStore(subscribe, read, read);
	return React.useMemo(() => ({ showMine: current.showMine, pages: viewerId && current.viewerId === viewerId ? current.pages : {} }), [current, viewerId]);
};

/**
 * The shell scope a template reads. While editing, a Builder canvas outside a
 * Thing page, profile, Things page, feed, settings, Messages or notifications page gets an example one, so every section of those pages is
 * there to select; with "Show my data" on, the last one this viewer opened.
 */
export const useCanvasShellScope = (shell: ShellScope, editing: boolean, viewerId: string | null | undefined): ShellScope => {
	const remembered = useShellPageMemory(viewerId);
	return React.useMemo(() => {
		if (!editing) return shell;
		const mine = remembered.showMine ? remembered.pages : {};
		return {
			...shell,
			thing: shell.thing === DEFAULT_SHELL_THING ? mine.thing || EXAMPLE_SHELL_THING : shell.thing,
			profile: shell.profile === DEFAULT_SHELL_PROFILE ? mine.profile || EXAMPLE_SHELL_PROFILE : shell.profile,
			things: shell.things === DEFAULT_SHELL_THINGS ? mine.things || EXAMPLE_SHELL_THINGS : shell.things,
			feed: shell.feed === DEFAULT_SHELL_FEED ? mine.feed || EXAMPLE_SHELL_FEED : shell.feed,
			messages: shell.messages === DEFAULT_SHELL_MESSAGES ? mine.messages || EXAMPLE_SHELL_MESSAGES : shell.messages,
			notificationsPage: shell.notificationsPage === DEFAULT_SHELL_NOTIFICATIONS_PAGE ? mine.notificationsPage || EXAMPLE_SHELL_NOTIFICATIONS_PAGE : shell.notificationsPage,
			searchPage: shell.searchPage === DEFAULT_SHELL_SEARCH_PAGE ? mine.searchPage || EXAMPLE_SHELL_SEARCH_PAGE : shell.searchPage,
			schemasPage: shell.schemasPage === DEFAULT_SHELL_SCHEMAS_PAGE ? mine.schemasPage || EXAMPLE_SHELL_SCHEMAS_PAGE : shell.schemasPage,
			componentsPage: shell.componentsPage === DEFAULT_SHELL_COMPONENTS_PAGE ? mine.componentsPage || EXAMPLE_SHELL_COMPONENTS_PAGE : shell.componentsPage,
			lopuPage: shell.lopuPage === DEFAULT_SHELL_LOPU_PAGE ? mine.lopuPage || EXAMPLE_SHELL_LOPU_PAGE : shell.lopuPage,
			passwords: shell.passwords === DEFAULT_SHELL_PASSWORDS ? EXAMPLE_SHELL_PASSWORDS : shell.passwords,
			docs: shell.docs === DEFAULT_SHELL_DOCS ? EXAMPLE_SHELL_DOCS : shell.docs,
			settings: shell.settings === DEFAULT_SHELL_SETTINGS ? mine.settings || EXAMPLE_SHELL_SETTINGS : shell.settings,
			// Always the example: the names inside a password entry are not remembered.
			fields: shell.fields === DEFAULT_SHELL_FIELDS ? EXAMPLE_SHELL_FIELDS : shell.fields,
			nested: shell.nested === DEFAULT_SHELL_NESTED ? EXAMPLE_SHELL_NESTED : shell.nested
		};
	}, [shell, editing, remembered]);
};
