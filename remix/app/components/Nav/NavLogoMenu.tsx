import React from 'react';
import { Box, Center } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useLocation } from 'react-router';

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
import { useCurrentUser } from '~/hooks/useCurrentUser';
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

/** The right-most navigation control: the Thingtime mark, opening a menu of
 * what you can do on the page you are on. */
export function NavLogoMenu() {
	const { pathname, search } = useLocation();
	const user = useCurrentUser();
	const signedIn = !!user && !user.temporary;
	const lopu = useLopu();
	const { openSearch } = useDrawer();
	const builder = useCurrentPageBuilder();
	const registered = useRegisteredNavPageActions();
	const menu = useThingContextMenu();
	const { closeMenu } = menu;
	const open = menu.menuProps.open;
	const wrapper = React.useRef<HTMLDivElement>(null);
	const trigger = React.useRef<HTMLButtonElement>(null);
	// The account document loads on the first open, never on page load.
	const [sync, setSync] = React.useState(false);
	const [title, setTitle] = React.useState('');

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
			if (!wrapper.current?.contains(target) && !target?.closest?.('.thing-context-menu')) closeMenu();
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
				registered: registered.map((entry) => entry.section)
			}),
		[pathname, search, signedIn, user?.username, user?.isAdmin, builder.active, registered]
	);

	const close = () => {
		closeMenu();
		trigger.current?.focus({ preventScroll: true });
	};
	const toggle = () => {
		if (open) return close();
		setSync(true);
		// without the non-production environment tag ([LC], [VC]…)
		setTitle(
			document.title
				.replace(/^\[[A-Z]{2,4}\]\s*/, '')
				.replace(/^Thingtime - |\s·\sThingtime$/, '')
				.trim()
		);
		menu.openPopover();
	};

	const onAction = (event: ThingContextMenuAction) => {
		const owner = registered.find((entry) => entry.section.id === event.section.id);
		if (owner) return owner.onAction?.(event);
		switch (event.action.command) {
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
		}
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
				<NavLogoMark sync={sync} />
			</Center>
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
		</Box>
	);
}
