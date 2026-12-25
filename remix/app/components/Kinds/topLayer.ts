// The browser draws modal dialogs and popovers in its top layer, over everything
// else. While one dialog holds it, page content opens nothing there and does not
// scroll; the browser itself keeps focus inside a modal dialog.

type Held = Pick<HTMLDialogElement, 'showModal'>;
const holding = new Set<Held>();
export const topLayerHeld = (): boolean => holding.size > 0;

const refuse = (event: Event) => { if ((event as ToggleEvent).newState === 'open') event.preventDefault(); };
const each = <T extends Element>(selector: string, work: (element: T) => void) => {
	// A browser without the selector has none of these open.
	try { document.querySelectorAll<T>(selector).forEach(work); } catch {}
};

/** Whether a modal dialog of the page is open: it covers a notice in the page. */
export const pageDialogOpen = (): boolean => { let open = false; each('dialog:modal', () => { open = true; }); return open; };

/** Shows this dialog as the last one in the top layer until the returned function runs.
 * Put it in a shadow root: what is closed and refused here is everything outside one. */
export const holdTopLayer = (dialog: Held): (() => void) => {
	if (!holding.size) document.addEventListener('beforetoggle', refuse, true);
	holding.add(dialog);
	dialog.showModal();
	each<HTMLDialogElement>('dialog:modal', (open) => open.close());
	each<HTMLElement>(':popover-open', (open) => open.hidePopover());
	return () => {
		if (holding.delete(dialog) && !holding.size) document.removeEventListener('beforetoggle', refuse, true);
	};
};
