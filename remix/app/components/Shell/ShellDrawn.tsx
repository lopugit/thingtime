import React from 'react';

import { DrawnContent, type Drawn } from '../Actions/drawn';
import type { ShellNavDocument } from './shellNavDocument';

/** The saved pages of the app shell and of a site route read themselves again on this event. */
export const readSavedPageAgain = (detail: { pageKey?: string; siteRoute?: string }) => {
	window.dispatchEvent(new CustomEvent('thingtime:webpage-saved', { detail }));
};

/** What a run from this surface of the app shell names as drawn. */
export const ShellDrawn = ({ document, pageKey, notice, children }: { document: ShellNavDocument; pageKey: string; notice?: Drawn['notice']; children: React.ReactNode }) => {
	const refresh = React.useCallback(() => readSavedPageAgain({ pageKey }), [pageKey]);
	return <DrawnContent root={document.pageId} documents={document.drawn} refresh={refresh} notice={notice}>{children}</DrawnContent>;
};
