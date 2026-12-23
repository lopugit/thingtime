import React from 'react';
import { Menu, MenuList, Portal, useMenuContext } from '@chakra-ui/react';

import { isElectronDesktop } from '~/utils/electronBridge';
import { BlockErrorBoundary } from '../Builder/BlockErrorBoundary';
import { BuilderEditing } from '../Builder/NativeComponentControls';
import type { ShellPageHostProps } from '../Shell/ShellPageHost';
import type { ShellNavDocument } from '../Shell/shellNavDocument';

// A viewer's own field rows (schemas/thingtimeApp/fieldRowsComponents.ts). The
// built-in rows of ThingFields and ThingNested draw until the viewer is known to
// have saved their own copy; the editor's state, and so an open draft, stays
// where it is when the rows change over.

export type OwnRowsPage = 'fields' | 'nested';
/** The viewer's saved page and the host that draws it, loaded together. */
export type OwnRows = { document: ShellNavDocument; Host: React.ComponentType<ShellPageHostProps> };

const Probe = React.lazy(() => import('./OwnRowsProbe'));
const ROOTS = '[data-thing-fields], [data-thing-nested]';

/** Looks the viewer's own rows up and passes them on; null means the built-in rows.
 * The desktop app and the Builder's own editors always keep the built-in rows. */
export function WithOwnRows({ page, children }: { page: OwnRowsPage; children: (own: OwnRows | null) => React.ReactNode }) {
	const [own, setOwn] = React.useState<OwnRows | null>(null);
	const pending = React.useRef<(() => void) | null>(null);
	const allowed = !React.useContext(BuilderEditing) && !isElectronDesktop();
	// Changing rows remounts the inputs, so it waits until nobody is typing in one.
	const settle = React.useCallback((next: OwnRows | null) => {
		pending.current?.();
		const apply = () => {
			if (document.activeElement?.matches('input, textarea, select') && document.activeElement.closest(ROOTS)) return;
			pending.current?.();
			setOwn(next);
		};
		const later = () => setTimeout(apply);
		pending.current = () => { document.removeEventListener('focusout', later); pending.current = null; };
		document.addEventListener('focusout', later);
		apply();
	}, []);
	React.useEffect(() => () => pending.current?.(), []);
	return <>
		{allowed && <BlockErrorBoundary name={`own ${page} rows`} resetKey={page} fallback={null}><React.Suspense fallback={null}><Probe page={page} onChange={settle} /></React.Suspense></BlockErrorBoundary>}
		{children(allowed ? own : null)}
	</>;
}

/** The same object until its contents change, so typing a value never redraws the template around it. */
export function useSteady<T>(next: T): T {
	const kept = React.useRef(next);
	if (kept.current !== next && JSON.stringify(kept.current) !== JSON.stringify(next)) kept.current = next;
	return kept.current;
}

/** Focuses a field just added, also when the menu that added it hands focus back to its button in the same frame. */
export function useStartFocused<T extends HTMLElement>(start: boolean) {
	const ref = React.useRef<T>(null);
	React.useEffect(() => {
		if (!start) return;
		const frame = requestAnimationFrame(() => ref.current?.focus());
		return () => cancelAnimationFrame(frame);
	}, [start]);
	return ref;
}

type OpenMenu = { origin: HTMLElement; items: React.ReactNode; end?: boolean };

/** One native menu for every row, opened at the button whose command asked for it. */
export function useRowMenu(sx: React.ComponentProps<typeof MenuList>['sx']) {
	const [menu, setMenu] = React.useState<{ at: OpenMenu; open: boolean } | null>(null);
	const show = React.useCallback((origin: Element | null, items: React.ReactNode, end = false) => {
		if (origin instanceof HTMLElement) setMenu(current => current?.open && current.at.origin === origin ? { ...current, open: false } : { at: { origin, items, end }, open: true });
	}, []);
	const element = <Menu isLazy isOpen={!!menu?.open} onClose={() => setMenu(current => current && { ...current, open: false })} placement={menu?.at.end ? 'bottom-end' : 'bottom-start'}>
		<MenuOrigin origin={menu?.at.origin} open={!!menu?.open} />
		<Portal><MenuList sx={sx}>{menu?.at.items}</MenuList></Portal>
	</Menu>;
	return { show, element };
}

/** Stands in for MenuButton: the menu sits at, ignores presses on, and gives focus back to the template's own button. */
function MenuOrigin({ origin, open }: { origin?: HTMLElement; open: boolean }) {
	const { buttonRef, popper } = useMenuContext();
	React.useLayoutEffect(() => {
		if (!origin) return;
		buttonRef.current = origin as HTMLButtonElement;
		popper.referenceRef(origin);
		origin.setAttribute('aria-expanded', String(open));
		return () => origin.removeAttribute('aria-expanded');
		// eslint-disable-next-line react-hooks/exhaustive-deps -- referenceRef only stores the element
	}, [origin, open]);
	return null;
}
