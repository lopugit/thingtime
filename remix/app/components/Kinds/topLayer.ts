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

/** After a dialog has closed: puts focus on the first of these that is still there and takes
 * it, else on the first heading of the page, else on the page. Leaves the scroll position. */
export const focusPage = (first: readonly (Element | null | undefined)[]): void => {
	if (topLayerHeld()) return;
	const page = document.querySelector('.mainFlexChildrenContainer') ?? document.body;
	const takes = (element: Element | null | undefined, make: boolean) => {
		if (!element?.isConnected || element === document.body) return false;
		const added = make && !element.hasAttribute('tabindex');
		if (added) element.setAttribute('tabindex', '-1');
		(element as HTMLElement).focus?.({ preventScroll: true });
		const taken = document.activeElement === element;
		if (added && !taken) element.removeAttribute('tabindex');
		else if (added) element.addEventListener('blur', () => element.removeAttribute('tabindex'), { once: true });
		return taken;
	};
	void (first.some((element) => takes(element, false)) || [...page.querySelectorAll('h1, h2, h3'), page].some((element) => takes(element, true)));
};
