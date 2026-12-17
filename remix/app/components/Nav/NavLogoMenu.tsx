import React from 'react';
import { Box, Center } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useLocation, useNavigate } from 'react-router';

import { useCurrentPageBuilder } from '../Builder/CurrentPageBuilder';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import { useLopu } from '../Lopu/useLopu';
import { copyText } from '../Marketing/marketingDownload';
import { SettingsDocumentHost, useSettingsDocumentPreview } from '../Settings/SettingsDocumentHost';
import { ThingContextMenu, type ThingContextMenuAction } from '../Thingtime/ContextMenu/ThingContextMenu';
import { useThingContextMenu } from '../Thingtime/ContextMenu/useThingContextMenu';
import { useDrawer } from './Drawer/useDrawer';
import { NAV_LOGO_DOCUMENT_KEY, navLogoBlocks } from './navLogoBlocks';
import { useRegisteredNavPageActions } from './navPageActions';
import { buildNavPageMenu, navPagePlace } from './navPageMenu';
import { useNavVariant } from './useNavVariant';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { isElectronDesktop } from '~/utils/electronBridge';
import { RAINBOW } from '~/theme/rainbow';

const drawLogo = (blocks: WebpageBlock[]) => <WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={null} bare />;

/** The saved navigation logo. It paints from this browser's cached copy with no
 * request; `sync` mounts the account document so another device's edits arrive. */
export function NavLogoMark({ sync = false }: { sync?: boolean }) {
	const cached = useSettingsDocumentPreview(NAV_LOGO_DOCUMENT_KEY, navLogoBlocks);
	if (!sync) return drawLogo(cached);
	return (
		<SettingsDocumentHost documentKey={NAV_LOGO_DOCUMENT_KEY} defaultDocument={navLogoBlocks} scopeKey="nav" title="Navigation logo" showLayoutControls={false}>
			{({ blocks }) => drawLogo(blocks)}
		</SettingsDocumentHost>
	);
}

// The menu's Thingtime flair: a rainbow hairline, a soft pop from the logo's
// corner, and the mark's squares landing one after another in the header.
const menuIn = keyframes({ from: { opacity: 0, scale: '0.94' }, to: { opacity: 1, scale: '1' } });
const squareIn = keyframes({ from: { opacity: 0, transform: 'scale(0.2)' }, to: { transform: 'scale(1)' } });
const MENU_SURFACE_SX = {
	transformOrigin: 'top right',
	animation: `${menuIn} 180ms cubic-bezier(0.2, 0.9, 0.3, 1.2)`,
	'&::before': { content: '""', position: 'absolute', top: 0, left: 0, right: 0, height: '3px', background: RAINBOW, zIndex: 1, pointerEvents: 'none' },
	'& .tt-page-menu-mark svg > *': { transformBox: 'fill-box', transformOrigin: 'center', animation: `${squareIn} 320ms cubic-bezier(0.2, 0.9, 0.3, 1.4) backwards` },
	'& .tt-page-menu-mark svg > *:nth-of-type(2)': { animationDelay: '60ms' },
	'& .tt-page-menu-mark svg > *:nth-of-type(3)': { animationDelay: '120ms' },
	'& .tt-page-menu-mark svg > *:nth-of-type(4)': { animationDelay: '180ms' },
	'@media (prefers-reduced-motion: reduce)': { animation: 'none', '& .tt-page-menu-mark svg > *': { animation: 'none' } }
};

// Switching the interface replaces the navbar that opened this menu, so its
// control cannot take focus back. Hand focus to the new navbar's page-menu
// control once it is drawn (a Builder navbar loads lazily), unless focus has
// moved somewhere else in the meantime.
const PAGE_MENU_TRIGGER = '.nav-logo-menu button[aria-label="Page menu"], .ttShellNav [data-tt-action-inputs*="page-menu.toggle"]';
const visiblePageMenuTrigger = () => Array.from(document.querySelectorAll<HTMLElement>(PAGE_MENU_TRIGGER)).find((element) => element.getClientRects().length > 0) || null;
const focusNextPageMenuTrigger = () => {
	const before = visiblePageMenuTrigger();
	let frames = 180;
	const step = () => {
		const next = visiblePageMenuTrigger();
		if (next && next !== before) {
			const active = document.activeElement;
			if (!active || active === document.body) next.focus();
			return;
		}
		if (--frames > 0) requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
};

// The open page's title, without the non-production environment tag ([LC], [VC]…).
export const currentPageTitle = (): string =>
	typeof document === 'undefined'
		? ''
		: document.title
				.replace(/^\[[A-Z]{2,4}\]\s*/, '')
				.replace(/^Thingtime - |\s·\sThingtime$/, '')
				.trim();

/** The page menu itself: its model, actions and surface. The classic logo opens
 * it as a popover under itself; an app-shell navbar opens it at any control
 * (NavPageMenuAnchor). `inside` says which clicks belong to the opener, and
 * `focusBack` returns focus to it when the menu closes. */
function useNavPageMenu({ inside, focusBack }: { inside: (target: Element | null) => boolean; focusBack: () => void }) {
	const { pathname, search } = useLocation();
	const navigate = useNavigate();
	const user = useCurrentUser();
	const signedIn = !!user && !user.temporary;
	const lopu = useLopu();
	const { openSearch } = useDrawer();
	const builder = useCurrentPageBuilder();
	const registered = useRegisteredNavPageActions();
	const { variant, mode, builderVariant, setVariant, setMode } = useNavVariant();
	const menu = useThingContextMenu();
	const { closeMenu } = menu;
	const open = menu.menuProps.open;
	// The account document loads on the first open, never on page load.
	const [sync, setSync] = React.useState(false);
	const [title, setTitle] = React.useState('');
	const insideRef = React.useRef(inside);
	insideRef.current = inside;

	// Builder mode is a saved preference: switch it on first, then enter this page.
	const enterBuilder = React.useRef(false);
	React.useEffect(() => {
		if (enterBuilder.current && builder.enabled) {
			enterBuilder.current = false;
			if (!builder.active) builder.toggle();
		}
	}, [builder]);

	React.useEffect(() => closeMenu(), [pathname, search, closeMenu]);
	React.useEffect(() => {
		if (!open) return;
		const dismiss = (event: PointerEvent) => {
			const target = event.target as Element | null;
			if (!insideRef.current(target) && !target?.closest?.('.thing-context-menu')) closeMenu();
		};
		document.addEventListener('pointerdown', dismiss, true);
		return () => document.removeEventListener('pointerdown', dismiss, true);
	}, [open, closeMenu]);

	const place = navPagePlace(pathname);
	const model = React.useMemo(
		() =>
			buildNavPageMenu({
				pathname,
				search,
				signedIn,
				username: user?.username,
				admin: !!user?.isAdmin,
				pageBuilderActive: builder.active,
				canShare: typeof navigator !== 'undefined' && typeof navigator.share === 'function',
				registered: registered.map((entry) => entry.section),
				// The desktop app always draws Classic; its bridge is there from boot.
				navigation: isElectronDesktop() ? null : { mode, variant, builderVariant }
			}),
		[pathname, search, signedIn, user?.username, user?.isAdmin, builder.active, registered, mode, variant, builderVariant]
	);

	const close = () => {
		closeMenu();
		focusBack();
	};
	const prepare = () => {
		setSync(true);
		setTitle(currentPageTitle());
	};

	const onAction = (event: ThingContextMenuAction) => {
		const owner = registered.find((entry) => entry.section.id === event.section.id);
		if (owner) return owner.onAction?.(event);
		switch (event.action.command) {
			case 'back':
				navigate(-1);
				break;
			case 'forward':
				navigate(1);
				break;
			case 'copy-link':
				copyText(window.location.href).then((copied) =>
					copied
						? lopu({ title: 'Link copied', status: 'success' })
						: lopu({ title: 'The link could not be copied', description: window.location.href, status: 'error' })
				);
				break;
			case 'share':
				// Dismissing the share sheet rejects; that is not an error.
				navigator.share({ title: document.title, url: window.location.href }).catch(() => {});
				break;
			case 'toggle-page-builder':
				if (builder.enabled) builder.toggle();
				else {
					enterBuilder.current = true;
					builder.setEnabled(true);
				}
				break;
			case 'refresh':
				window.location.reload();
				break;
			case 'open-search':
				openSearch();
				break;
			// The same preference Settings, Appearance changes; the chosen navbar replaces this one.
			case 'toggle-interface-mode':
				setMode(mode === 'native' ? 'builder' : 'native');
				focusNextPageMenuTrigger();
				break;
			case 'set-nav-variant':
				setVariant(event.action.payload);
				focusNextPageMenuTrigger();
				break;
		}
	};

	const surface = (
		<ThingContextMenu
			{...menu.menuProps}
			onSurfaceMouseEnter={undefined}
			onSurfaceMouseLeave={undefined}
			onPinnedChange={undefined}
			model={model}
			meta={{ path: title || place, type: title && title.toLowerCase() !== place.toLowerCase() ? place : 'Thingtime' }}
			headerLead={
				<Box className="tt-page-menu-mark" flexShrink={0} aria-hidden="true">
					<NavLogoMark />
				</Box>
			}
			surfaceSx={MENU_SURFACE_SX}
			onClose={close}
			onAction={onAction}
		/>
	);

	return { menu, open, sync, prepare, close, surface };
}

/** The right-most navigation control: the Thingtime mark, opening a menu of
 * what you can do on the page you are on. */
export function NavLogoMenu() {
	const wrapper = React.useRef<HTMLDivElement>(null);
	const trigger = React.useRef<HTMLButtonElement>(null);
	const page = useNavPageMenu({
		inside: (target) => !!wrapper.current?.contains(target),
		focusBack: () => trigger.current?.focus({ preventScroll: true })
	});
	const { open } = page;

	const toggle = () => {
		if (open) return page.close();
		page.prepare();
		page.menu.openPopover();
	};

	return (
		<Box ref={wrapper} className="nav-logo-menu" position="relative" display="inline-flex" flexShrink={0}>
			<Center
				ref={trigger}
				as="button"
				type="button"
				// narrower on phones, where the nav shares one row with the username
				width={{ base: '28px', md: '36px' }}
				height="36px"
				borderRadius="var(--tt-radius-sm, 8px)"
				cursor="pointer"
				aria-label="Page menu"
				aria-haspopup="menu"
				aria-expanded={open}
				title="Page menu"
				background={open ? 'var(--tt-surface-hover, #ececee)' : 'transparent'}
				_hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
				_focusVisible={{ outline: '2px solid var(--tt-accent, hotpink)', outlineOffset: '-2px' }}
				sx={{
					WebkitTapHighlightColor: 'transparent',
					touchAction: 'manipulation',
					// the mark is display only: the button owns every click
					'& > *': { pointerEvents: 'none', transition: 'transform 320ms cubic-bezier(0.2, 0.9, 0.3, 1.3)' },
					'&:hover > *, &[aria-expanded="true"] > *': { transform: 'rotate(90deg)' },
					'@media (prefers-reduced-motion: reduce)': { '& > *': { transition: 'none' }, '&:hover > *, &[aria-expanded="true"] > *': { transform: 'none' } }
				}}
				onClick={toggle}
				onKeyDown={(event) => {
					if (event.key === 'ArrowDown' && !open) {
						event.preventDefault();
						toggle();
					}
				}}
			>
				<NavLogoMark sync={page.sync} />
			</Center>
			{page.surface}
		</Box>
	);
}

export type NavPageMenuAnchorHandle = { toggle: (origin: Element | null) => void };

/** The same page menu, opened from any control of an app-shell navbar
 * (`$ui` command `page-menu.toggle`). It opens at the control's lower-left
 * corner and the menu keeps itself inside the viewport. `onOpenChange` tells
 * the shell whether it is open (`shell.pageMenu.open`). */
export const NavPageMenuAnchor = React.forwardRef<NavPageMenuAnchorHandle, { onOpenChange?: (open: boolean) => void }>(function NavPageMenuAnchor({ onOpenChange }, ref) {
	const anchor = React.useRef<Element | null>(null);
	const page = useNavPageMenu({
		inside: (target) => !!(target && anchor.current?.contains(target)),
		focusBack: () => (anchor.current instanceof HTMLElement ? anchor.current.focus({ preventScroll: true }) : undefined)
	});
	const pageRef = React.useRef(page);
	pageRef.current = page;
	React.useEffect(() => onOpenChange?.(page.open), [page.open, onOpenChange]);
	React.useImperativeHandle(
		ref,
		() => ({
			toggle(origin) {
				const current = pageRef.current;
				if (current.open && origin === anchor.current) return current.close();
				anchor.current = origin;
				const rect = origin?.getBoundingClientRect();
				current.prepare();
				current.menu.openAtPointer({ clientX: rect ? rect.left : window.innerWidth, clientY: rect ? rect.bottom + 4 : 56 });
			}
		}),
		[]
	);
	return page.surface;
});
