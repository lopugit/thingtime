import React from 'react';
import { Box, Center } from '@chakra-ui/react';
import { PanelLeft } from 'lucide-react';

import { DrawerContent } from './DrawerContent';
import { noteDrawerInteraction } from './DrawerLayoutSyncHost';
import { DRAWER_POPUP_Z, DRAWER_TRIGGER_Z, useDrawer, useIsMobileViewport } from './useDrawer';

// The single drawer trigger button, fixed to the top left of the screen on
// both mobile and desktop. On desktop, hovering it previews the drawer
// contents in a floating popup (no click needed); clicking pins the drawer
// open as a split view. An app-shell navbar's own drawer control previews the
// same popup through useDrawerHoverPreview (Shell/ShellNavHost.tsx).

const POPUP_OPEN_DELAY_MS = 160;
const POPUP_CLOSE_DELAY_MS = 260;
// Clear the 52px web nav (or taller desktop titlebar), its border, and an 8px gap.
const POPUP_TOP = 'calc(var(--thingtime-safe-area-top, 0px) + max(52px, var(--thingtime-electron-titlebar-height, 0px)) + 9px)';

/** Where the preview opens: CSS lengths for its fixed top-left corner. */
export type DrawerPreviewPosition = { top: string; left: string };

const TRIGGER_POSITION: DrawerPreviewPosition = { top: POPUP_TOP, left: '10px' };

/** The desktop hover preview of the closed drawer. Call `enter` when the
 * pointer reaches a drawer control (with where to open, else under the
 * floating trigger), `leave` when it goes and `dismiss` when the control is
 * clicked; render `popup`. Nothing opens on a phone or while the drawer is open. */
export const useDrawerHoverPreview = () => {
	const { open } = useDrawer();
	const isMobile = useIsMobileViewport();
	const [position, setPosition] = React.useState<DrawerPreviewPosition | null>(null);

	const openTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const closeTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const clearTimers = React.useCallback(() => {
		clearTimeout(openTimerRef.current);
		clearTimeout(closeTimerRef.current);
	}, []);

	React.useEffect(() => {
		return () => {
			clearTimers();
		};
	}, [clearTimers]);

	// the popup is a closed-drawer preview; once pinned open it is redundant
	React.useEffect(() => {
		if (open || isMobile) {
			setPosition(null);
		}
	}, [open, isMobile]);

	const scheduleClose = React.useCallback(() => {
		clearTimeout(closeTimerRef.current);
		closeTimerRef.current = setTimeout(() => {
			setPosition(null);
		}, POPUP_CLOSE_DELAY_MS);
	}, []);

	const enter = React.useCallback(
		(at?: DrawerPreviewPosition) => {
			if (isMobile || open) {
				return;
			}

			clearTimers();
			openTimerRef.current = setTimeout(() => {
				setPosition(at || TRIGGER_POSITION);
			}, POPUP_OPEN_DELAY_MS);
		},
		[isMobile, open, clearTimers]
	);

	const leave = React.useCallback(() => {
		clearTimeout(openTimerRef.current);
		scheduleClose();
	}, [scheduleClose]);

	const dismiss = React.useCallback(() => {
		clearTimers();
		setPosition(null);
	}, [clearTimers]);

	const onPopupMouseEnter = React.useCallback(() => {
		clearTimeout(closeTimerRef.current);
		noteDrawerInteraction();
	}, []);

	const popup =
		!isMobile && position && !open ? (
			<Box
				className="drawerHoverPopup"
				position="fixed"
				zIndex={DRAWER_POPUP_Z}
				top={position.top}
				left={position.left}
				width="300px"
				maxWidth="86vw"
				maxHeight={`min(72dvh, calc(100dvh - ${position.top} - var(--thingtime-safe-area-bottom, 0px) - 10px))`}
				display="flex"
				flexDirection="column"
				background="var(--tt-card, #ffffff)"
				borderRadius="var(--tt-radius-lg, 16px)"
				boxShadow="var(--tt-shadow-popover, 0 16px 40px -12px rgba(20, 20, 40, 0.3))"
				overflow="hidden"
				onMouseEnter={onPopupMouseEnter}
				onMouseLeave={scheduleClose}
			>
				<DrawerContent variant="popup" onNavigate={() => setPosition(null)}></DrawerContent>
			</Box>
		) : null;

	return { enter, leave, dismiss, popup };
};

export const DrawerTrigger = () => {
	const { open, toggleOpen } = useDrawer();
	const preview = useDrawerHoverPreview();
	const { dismiss } = preview;

	const onClick = React.useCallback(() => {
		dismiss();
		toggleOpen();
	}, [dismiss, toggleOpen]);

	return (
		<>
			<Center
				className="drawerTrigger"
				as="button"
				type="button"
				position="fixed"
				zIndex={DRAWER_TRIGGER_Z}
				top="calc(var(--thingtime-safe-area-top) + 8px)"
				left="calc(var(--thingtime-electron-titlebar-left-inset, 0px) + 8px)"
				width="36px"
				height="36px"
				borderRadius="var(--tt-radius-sm, 8px)"
				background="transparent"
				_hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
				opacity={0.75}
				transition="background 0.2s ease-out, opacity 0.2s ease-out"
				cursor="pointer"
				title={open ? 'Close menu' : 'Open menu'}
				aria-label={open ? 'Close menu' : 'Open menu'}
				sx={{
					WebkitTapHighlightColor: 'transparent',
					touchAction: 'manipulation',
					// An app-shell navbar with its own visible drawer control replaces this button.
					'html.tt-shell-drawer-control &': { display: 'none' }
				}}
				onClick={onClick}
				onMouseEnter={() => preview.enter()}
				onMouseLeave={preview.leave}
			>
				<PanelLeft size={16} strokeWidth={1.9} />
			</Center>

			{/* desktop hover preview of the drawer contents */}
			{preview.popup}
		</>
	);
};
