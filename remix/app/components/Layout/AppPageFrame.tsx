import React from 'react';
import { Global } from '@emotion/react';

// A Webpage with `viewport: "app"` fills the screen under the top bar and lets
// only its own blocks scroll. Mounted while such a page shows, this sizes the
// page frame (Main.tsx) to the visible page area and hides the footer, so the
// document has nothing to scroll. It is not locked: a block that a viewer's own
// app layout puts beside the page frame must stay reachable. Emotion
// removes the rules when the page unmounts, so no other route is affected.
// `body` outranks the single-class rules Chakra gives the same elements.
const APP_PAGE_FRAME_CSS = `
	html, body { overscroll-behavior: none; }
	body .thingtimeFooter { display: none; }
	body .mainFlexRoot { height: var(--thingtime-page-height, 100dvh); min-height: 0; }
	body .mainShiftContainer { height: 100%; }
	body .mainFlexChildrenContainer { height: 100%; min-height: 0; }
	body .ttSiteBlocksPage { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
`;

export const AppPageFrame = () => <Global styles={APP_PAGE_FRAME_CSS} />;

const FILL = { display: 'flex', flexDirection: 'column', flex: '1 1 0', minHeight: 0 } as const;

/** Passes the frame's height through LiveWebpage's wrappers (the execution
 * boundary's fieldset and the preview's box) to the page's own surface. */
export const APP_PAGE_CHAIN_SX = { ...FILL, '& > fieldset, & > fieldset > div': FILL } as const;

/** The block tree fills the surface, and a block with a height passes it to its
 * saved Component's own root. Under an unsized block 100% stays automatic. */
export const APP_PAGE_SURFACE_SX = {
	'& > *': { flex: '1 1 0', minHeight: 0 },
	'& fieldset[data-tt-execution-held], & fieldset[data-tt-execution-held] > [data-live]': { height: '100%' }
} as const;
