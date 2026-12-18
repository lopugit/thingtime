import React from 'react';
import { Flex } from '@chakra-ui/react';
import { useLocation } from 'react-router';

import { Footer } from '../Nav/Footer';
import { drawerWidthCss, useDrawer, useDrawerLiveWidth, useIsMobileViewport } from '../Nav/Drawer/useDrawer';

// Full-bleed app surfaces own the whole viewport (fixed-height panes with
// their own internal scroll), so the footer and its tail spacer stay off —
// a chat that scrolls the page under the composer is unusable. Matched by
// prefix so /lopu/:chatId deep links stay full-bleed too.
const FULL_BLEED_PATHS = ['/messages', '/lopu'];
const isFullBleedPath = (pathname: string) => FULL_BLEED_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));

// The page area, in three parts the app layout (schemas/thingtimeApp/appLayout.ts)
// places as separate regions: the frame that makes room for the drawer, the
// page content, and the footer.

/** The page frame: content resizes beside a pinned desktop drawer and shifts
 * sideways under an open mobile one. Holds the page content and the footer. */
export const MainFrame = ({ children }: { children?: React.ReactNode }) => {
	const { loading, open, direction } = useDrawer();
	const { width: drawerWidth, resizing } = useDrawerLiveWidth();
	const isMobile = useIsMobileViewport();

	// viewport-clamped drawer width shared with NavDrawer/Nav
	const shiftCss = drawerWidthCss(drawerWidth);

	// desktop split view: content resizes beside the pinned drawer
	const desktopPad = !isMobile && open ? shiftCss : '0px';

	// mobile: content keeps its size and shifts sideways instead of resizing
	const mobileShift = isMobile && open ? (direction === 'left' ? `translateX(${shiftCss})` : `translateX(calc(-1 * ${shiftCss}))`) : null;

	return (
		<Flex
			className="mainFlexRoot"
			sx={{
				'*': {
					whiteSpace: 'pre-wrap'
				}
			}}
			position="relative"
			// alignItems="center"
			alignItems="flex-start"
			justifyContent="center"
			flexDirection="column"
			overflow="hidden"
			width="100%"
			minH="var(--thingtime-page-height, 100dvh)"
			maxWidth="100vw"
			paddingLeft={direction === 'left' ? desktopPad : undefined}
			paddingRight={direction === 'right' ? desktopPad : undefined}
			// An app-shell navbar's bottom dock; unset (0) with the classic navbar.
			paddingBottom="var(--tt-shell-inset-bottom, 0px)"
			// override the global 0.2s-ease padding rule so the split-view edge
			// tracks the drawer's 0.28s ease-out, and follows live resize exactly
			transition={loading || resizing ? 'none' : 'padding 0.28s ease-out'}
		>
			<Flex
				className="mainShiftContainer"
				flexDirection="column"
				width="100%"
				transform={mobileShift || 'none'}
				transition={loading || resizing ? 'none' : 'transform 0.28s ease-out'}
			>
				{children}
			</Flex>
		</Flex>
	);
};

/** The page content column inside the frame. */
export const MainContent = ({ children }: { children?: React.ReactNode }) => (
	<Flex
		className="mainFlexChildrenContainer"
		position="relative"
		// alignItems="center"
		alignItems="flex-start"
		// justifyContent="center"
		justifyContent="flex-start"
		flexDirection="column"
		// Clip overflow without creating a hidden scroll container. Focus
		// inside a wide inspector must not pan the whole page sideways.
		overflow="clip"
		width="100%"
		minH="var(--thingtime-page-height, 100dvh)"
		maxWidth="100vw"
	>
		{children}
	</Flex>
);

/** The footer, left off full-bleed app surfaces. */
export const MainFooter = () => (isFullBleedPath(useLocation().pathname) ? null : <Footer />);
