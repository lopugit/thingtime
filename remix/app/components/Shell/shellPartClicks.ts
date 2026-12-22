// A page host draws each native part through a portal into its slot, so React
// bubbles a click inside the part through the host, never through the Builder
// blocks around the slot. A plain click there (text, a picture) should still
// reach the block the slot sits in, as it would in the page itself: a Builder
// row with a native rich-text body opens when its body is clicked. A link,
// button or field inside the part keeps its own click.

export const PART_SLOT_SELECTOR = '[data-user-shell-slot]';
export const PART_ACTION_SELECTOR = '[data-tt-action]';
export const PART_INTERACTIVE_SELECTOR =
	'a[href], button, input, select, textarea, label, summary, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="menuitem"], [contenteditable="true"]';

/** The Builder control a plain click inside a native part belongs to, if any. */
export const partClickControl = (target: Element | null): Element | null => {
	const slot = target?.closest?.(PART_SLOT_SELECTOR) ?? null;
	if (!target || !slot) return null;
	const own = target.closest(PART_INTERACTIVE_SELECTOR);
	if (own && slot.contains(own)) return null;
	return slot.closest(PART_ACTION_SELECTOR);
};
