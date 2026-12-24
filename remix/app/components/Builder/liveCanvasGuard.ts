// What the page may take from the pointer and the keyboard in the Builder's
// Edit mode, which draws the page with its real controls. React listens at the
// root, so the guard listens before it, on the window of the page's document.

const CONTROL = 'a, button, input, select, textarea, label, summary, [role="button"], [contenteditable], [data-tt-action], [data-tt-map-marker]';
const FIELD = 'input, select, textarea, [contenteditable]:not([contenteditable="false"])';
// Whole apps inside a page, and controls that write by themselves, stay out of reach.
const WRITES = '[data-tt-discussion], [data-tt-native-upload], .service-workspace';
const EDITOR = '.ttDropWell, .ttInlineRichTextEditor, .ttArgEditPopover';

export type LiveCanvas = {
	/** A click that selects. */
	onClick: (event: MouseEvent) => void;
	/** Clicks and keys belong to the page. Alt (Option) hands over a single click. */
	interacting: () => boolean;
	/** The element whose text is being typed over, if any. */
	typing: () => HTMLElement | null;
	/** Whether a block is a Thingtime screen rather than page content. */
	native: (blockId: string) => boolean;
	onHover: (blockId: string | null) => void;
	onContextMenu: (blockId: string, frame: HTMLElement, x: number, y: number) => void;
	/** A link to somewhere else was not followed. */
	onLeave: () => void;
};

/** A link that stays on this page: another query or section of it. */
export const staysOnPage = (href: string, at: string): boolean => {
	try {
		const to = new URL(href, at), from = new URL(at);
		return to.origin === from.origin && to.pathname === from.pathname && to.searchParams.get('page') === from.searchParams.get('page');
	} catch {
		return false;
	}
};

export const guardLiveCanvas = (page: HTMLElement, canvas: LiveCanvas): (() => void) => {
	const owner = page.ownerDocument;
	const view = owner.defaultView!;
	let replaying = false;
	// The field that an Alt click handed over keeps taking keys while it has the focus.
	let handed: Element | null = null;

	const targetOf = (event: Event): HTMLElement | null => {
		const node = event.target as Node | null;
		const target = node?.nodeType === 1 ? (node as HTMLElement) : node?.parentElement ?? null;
		return target && page.contains(target) && !target.closest(EDITOR) ? target : null;
	};
	const frameOf = (target: Element) => target.closest<HTMLElement>('[data-block-id]');
	const reaches = (target: Element, alt: boolean): boolean => {
		if (!alt && !canvas.interacting()) return false;
		const frame = frameOf(target);
		return !target.closest(WRITES) && !(frame && canvas.native(frame.dataset.blockId || ''));
	};
	const stop = (event: Event) => {
		event.preventDefault();
		event.stopImmediatePropagation();
	};

	const click = (event: MouseEvent) => {
		const target = targetOf(event);
		// A field that was changed runs its steps through a hidden button (ComponentChange).
		if (!target || replaying || (!event.isTrusted && target.hidden)) return;
		// The caret moves, and neither the control being typed over nor a link around it acts.
		if (canvas.typing()?.contains(target)) return stop(event);
		if (!reaches(target, event.altKey)) {
			stop(event);
			canvas.onClick(event);
			return;
		}
		const link = target.closest<HTMLAnchorElement>('a[href]');
		if (!link) return;
		// Only a relative link is followed inside the page; a full address would load the Builder again.
		if (!/^[/?#]/.test(link.getAttribute('href') || '') || !staysOnPage(link.href, owner.baseURI)) {
			// An Action on the link still answers for itself.
			if (link.closest('[data-tt-action]')) return event.preventDefault();
			stop(event);
			canvas.onLeave();
		} else if (event.altKey) {
			// Alt on a link means download to the browser, so send a plain click.
			stop(event);
			replaying = true;
			try {
				target.dispatchEvent(new (view as unknown as typeof globalThis).MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view, detail: event.detail, clientX: event.clientX, clientY: event.clientY }));
			} finally {
				replaying = false;
			}
		}
	};
	const press = (event: MouseEvent) => {
		const target = targetOf(event);
		if (!target) return;
		if (canvas.typing()?.contains(target)) return event.stopImmediatePropagation();
		if (reaches(target, event.altKey)) {
			if (event.altKey) handed = target.closest(FIELD);
			return;
		}
		if (!target.closest(CONTROL)) return;
		event.stopImmediatePropagation();
		if (event.type === 'mousedown') {
			// No focus, no open select, no slider drag; an inspector field commits.
			event.preventDefault();
			(document.activeElement as HTMLElement | null)?.blur?.();
		}
		// Open menus of the editor close on a press outside them.
		owner.body.dispatchEvent(new (view as unknown as typeof globalThis).MouseEvent(event.type, { bubbles: true }));
	};
	const key = (event: Event) => {
		const target = targetOf(event);
		const field = target?.closest(FIELD);
		if (!target || !field || field === handed || canvas.typing()?.contains(target) || reaches(target, false)) return;
		if (event.type === 'keydown') {
			const { key: name, metaKey, ctrlKey } = event as KeyboardEvent;
			if (name === 'Tab' || name === 'Escape' || metaKey || ctrlKey) return;
		}
		stop(event);
	};
	const never = (event: Event) => {
		if (targetOf(event)) stop(event);
	};
	const over = (event: Event) => {
		const target = targetOf(event);
		if (event.type === 'focusin' && target && target.closest(FIELD) !== handed) handed = null;
		const frame = target && !canvas.interacting() && !canvas.typing() ? frameOf(target) : null;
		if (frame) canvas.onHover(frame.dataset.blockId || null);
	};
	const leave = (event: MouseEvent) => {
		if (!(event.relatedTarget as Element | null)?.closest?.('.ttBlockChip')) canvas.onHover(null);
	};
	const menu = (event: MouseEvent) => {
		const target = targetOf(event);
		if (!target || canvas.typing()?.contains(target) || reaches(target, event.altKey)) return;
		const frame = frameOf(target);
		if (!frame) return;
		stop(event);
		canvas.onContextMenu(frame.dataset.blockId || '', frame, event.clientX, event.clientY);
	};

	const listeners: Array<[string, (event: any) => void]> = [
		['click', click], ['pointerdown', press], ['mousedown', press], ['keydown', key], ['beforeinput', key],
		['dragstart', never], ['submit', never], ['contextmenu', menu], ['pointerover', over], ['focusin', over]
	];
	for (const [name, listener] of listeners) view.addEventListener(name, listener, true);
	page.addEventListener('mouseleave', leave);
	return () => {
		for (const [name, listener] of listeners) view.removeEventListener(name, listener, true);
		page.removeEventListener('mouseleave', leave);
	};
};
