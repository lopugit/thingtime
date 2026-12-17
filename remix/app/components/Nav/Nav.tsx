import React from 'react';
import { Box, Center, Flex } from '@chakra-ui/react';
import { ArrowLeft, ArrowRight, RotateCw, Search } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';

import { CommanderV2 } from '../Commander/CommanderV2';
import { Icon } from '../Icon/Icon';
import { NotificationsBell } from './NotificationsBell';
import { NavLogoMenu } from './NavLogoMenu';
import { drawerWidthCss, useDrawer, useDrawerLiveWidth, useIsMobileViewport } from './Drawer/useDrawer';
import { useThingtime } from '../Thingtime/useThingtime';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '../Lopu/useLopu';
import { LopuNavButton } from '../Lopu/LopuNavButton';
import { motionOK, partyConfetti } from '~/eggs/eggs';
import { getUserDisplayName } from '~/utils/userIdentity';

// 🥚 Easter egg: rapid 7-click streak on the nav 🦄 makes it gallop.
const GALLOP_STREAK = 7;
const STREAK_WINDOW_MS = 1500;

export const useUnicornGallop = () => {
	const lopu = useLopu();
	const count = React.useRef(0);
	const last = React.useRef(0);
	const [galloping, setGalloping] = React.useState(false);

	const onLogoClick = React.useCallback(() => {
		const now = Date.now();
		count.current = now - last.current < STREAK_WINDOW_MS ? count.current + 1 : 1;
		last.current = now;
		if (count.current >= GALLOP_STREAK) {
			count.current = 0;
			if (motionOK()) {
				setGalloping(true);
				window.setTimeout(() => setGalloping(false), 1100);
			}
			partyConfetti(4);
			lopu({
				title: 'You found the gallop 🦄💨',
				description: 'Seven clicks of pure curiosity. Ride on, explorer.',
				status: 'success'
			});
		}
	}, [lopu]);

	return { onLogoClick, galloping };
};

const NavAccountLink = (props: { claimedUser: ReturnType<typeof useCurrentUser> | null; className: string }) => {
	const { claimedUser, className } = props;

	return (
		<Center className={className} borderRadius="var(--tt-radius-sm, 8px)" cursor="pointer" display="flex" height="36px" paddingX={2} whiteSpace="nowrap">
			{claimedUser ? (
				<Link to="/profile" aria-label={getUserDisplayName(claimedUser)} title={getUserDisplayName(claimedUser)}>
					<Flex flexDir="row" gap={2} alignItems="center">
						<Box className="nav-account-name" fontSize="xs" fontWeight="600" maxWidth={{ base: '5ch', md: '24ch' }} overflow="hidden" textOverflow="ellipsis" title={getUserDisplayName(claimedUser)}>
							{getUserDisplayName(claimedUser)}
						</Box>
						<Icon transform={['', 'scaleX(-100%)']} size="12px" name="🌈"></Icon>
					</Flex>
				</Link>
			) : (
				<Link to="/login">
					<Flex flexDir="row" gap={2} alignItems="center">
						<Box fontSize="xs" opacity={0.5}>
							Login
						</Box>
						<Icon transform={['', 'scaleX(-100%)']} size="12px" name="🌈"></Icon>
					</Flex>
				</Link>
			)}
		</Center>
	);
};

const navigationIcons = { Back: ArrowLeft, Forward: ArrowRight, Refresh: RotateCw };

const NavNavigationButton = ({ label, onClick }: { label: keyof typeof navigationIcons; onClick: () => void }) => {
	const ButtonIcon = navigationIcons[label];

	return (
		<Center
			className={label === 'Refresh' ? 'nav-navigation-button nav-refresh-button' : 'nav-navigation-button electron-titlebar-navigation-button'}
			as="button"
			type="button"
			flexShrink={0}
			width={{ base: '44px', md: '36px' }}
			height={{ base: '44px', md: '36px' }}
			borderRadius="var(--tt-radius-sm, 8px)"
			opacity={0.74}
			cursor="pointer"
			title={label}
			aria-label={label}
			_hover={{ opacity: 1, background: 'var(--tt-surface-hover, #ececee)' }}
			_focusVisible={{ opacity: 1, outline: '2px solid currentColor', outlineOffset: '-2px' }}
			sx={{
				WebkitTapHighlightColor: 'transparent',
				touchAction: 'manipulation',
				'html.thingtime-electron-desktop &.nav-refresh-button': { display: 'none' }
			}}
			onClick={onClick}
		>
			<ButtonIcon size={16} strokeWidth={1.9} aria-hidden="true" />
		</Center>
	);
};

export const Nav = (props) => {
	const { thingtime } = useThingtime();

	const user = useCurrentUser();
	const claimedUser = user?.temporary ? null : user;

	const { loading, open, direction, openSearch } = useDrawer();
	const { width: drawerWidth, resizing } = useDrawerLiveWidth();
	const isMobile = useIsMobileViewport();

	const { onLogoClick, galloping } = useUnicornGallop();
	const gallopSx = galloping ? { animation: 'tt-gallop 1.1s ease-in-out' } : undefined;

	const { pathname } = useLocation();

	const navigate = useNavigate();

	// follow the drawer: desktop split view offsets the fixed nav, mobile
	// shifts it along with the page content (content never resizes there);
	// widths go through the shared viewport-clamped CSS expression
	const drawerCssWidth = drawerWidthCss(drawerWidth);
	const desktopOpen = !isMobile && open;
	const mobileOpen = isMobile && open;

	const inEditorMode = React.useMemo(() => {
		if (pathname.slice(0, 7) === '/editor') {
			return true;
		}

		return false;
	}, [pathname]);

	const inEditMode = React.useMemo(() => {
		if (pathname.slice(0, 5) === '/edit') {
			return true;
		}

		return false;
	}, [pathname]);

	const editorToggleable = /^\/(things|edit|editor)\/.+/.test(pathname);

	const toggleEdit = React.useCallback(
		(e) => {
			// if first characters of pathname are /things replace with /edit
			// or if first characters of pathname are /edit replace with /things
			if (pathname.slice(0, 7) === '/things') {
				const newPathname = pathname.replace('/things', '/edit');
				navigate(newPathname);
			} else if (pathname.slice(0, 7) === '/editor') {
				const newPathname = pathname.replace('/editor', '/things');
				navigate(newPathname);
			} else if (pathname.slice(0, 5) === '/edit') {
				const newPathname = pathname.replace('/edit', '/things');
				navigate(newPathname);
			} else if (thingtime.get('thingtimeUrlPageVisible')) {
				const newPathname = pathname.replace('/', '/edit/');
				navigate(newPathname);
			}
		},
		[pathname, navigate, thingtime]
	);

	const toggleEditor = React.useCallback(
		(e) => {
			// if first characters of pathname are /things replace with /edit
			// or if first characters of pathname are /edit replace with /things
			if (pathname.slice(0, 7) === '/editor') {
				const newPathname = pathname.replace('/editor', '/edit');
				navigate(newPathname);
			} else if (pathname.slice(0, 5) === '/edit') {
				const newPathname = pathname.replace('/edit', '/editor');
				navigate(newPathname);
			}
		},
		[pathname, navigate]
	);

	const onElectronSearchClick = React.useCallback(
		(event: React.MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			openSearch();
		},
		[openSearch]
	);

	const navigateBack = React.useCallback(() => {
		navigate(-1);
	}, [navigate]);

	const navigateForward = React.useCallback(() => {
		navigate(1);
	}, [navigate]);

	return (
		<>
			<Box
				className="thingtimeTopNav"
				position="fixed"
				zIndex={9999}
				top="var(--thingtime-safe-area-top, 0px)"
				right={direction === 'right' && desktopOpen ? drawerCssWidth : 0}
				left={direction === 'left' && desktopOpen ? drawerCssWidth : 0}
				transform={mobileOpen ? (direction === 'left' ? `translateX(${drawerCssWidth})` : `translateX(calc(-1 * ${drawerCssWidth}))`) : 'none'}
				transition={loading || resizing ? 'none' : 'left 0.28s ease-out, right 0.28s ease-out, transform 0.28s ease-out'}
				background="color-mix(in srgb, var(--tt-card, #ffffff) 78%, transparent)"
				borderBottom="1px solid var(--tt-border-light, #f0f0f2)"
				sx={{
					backdropFilter: 'blur(14px)',
					WebkitBackdropFilter: 'blur(14px)',
					'html.thingtime-native-webview &': {
						background: 'var(--tt-card, white)',
						isolation: 'isolate',
						position: 'fixed',
						top: 'var(--thingtime-safe-area-top, 0px)'
					}
				}}
			>
				<Flex
					className="thingtimeTopNavInner"
					as="nav"
					position="relative"
					alignItems="center"
					justifyContent="center"
					flexDirection="row"
					width="100%"
					maxWidth="100%"
					height="52px"
					minHeight="52px"
					marginY={0}
					paddingLeft="18px"
					paddingRight="18px"
					paddingY={0}
					sx={{
						'@media (max-width: 47.99em)': {
							'html:not(.thingtime-electron-desktop) &': {
								paddingLeft: '48px',
								paddingRight: '8px',
								'& .nav-left-section': { minWidth: 0, flexShrink: 1 },
								'& .nav-navigation-button': { minWidth: '28px', flexShrink: 1 },
								'& .nav-right-section': { columnGap: '4px' }
							}
						},
						'@media (max-width: 400px)': {
							'html:not(.thingtime-electron-desktop) &': {
								'& .nav-right-section': { columnGap: '2px' },
								'& .nav-right-account-button': {
									paddingInline: 0,
									'& a > div': { gap: '4px' },
									'& .nav-account-name': { maxWidth: '4ch' }
								}
							}
						},
						'@media (max-width: 340px)': {
							'html:not(.thingtime-electron-desktop) & .nav-right-account-button .nav-account-name': {
								display: 'none'
							}
						}
					}}
					// bg='white'
					// boxShadow={'0px 0px 10px rgba(0,0,0,0.1)'}
				>
					<Center
						className="nav-left-section"
						position="relative"
						zIndex={10000}
						flexShrink={0}
						display="flex"
						height="36px"
						marginRight="auto"
						columnGap={{ base: 0, md: 2 }}
						// leave room for the fixed drawer trigger button at the top
						// left of the screen — needed unless the drawer is pinned
						// on the left (then the nav starts right of the trigger)
						paddingLeft={{ base: 0, md: direction === 'left' && desktopOpen ? 0 : 'var(--thingtime-electron-titlebar-nav-start, 34px)' }}
						sx={{
							'@media (max-width: 47.99em)': {
								'& > :not(.nav-navigation-button)': { display: 'none' },
								'html.thingtime-electron-desktop &': { display: 'none' }
							}
						}}
					>
						<NavNavigationButton label="Back" onClick={navigateBack} />
						<NavNavigationButton label="Forward" onClick={navigateForward} />
						<NavNavigationButton label="Refresh" onClick={() => window.location.reload()} />
						<Center
							className="electron-titlebar-home-button"
							borderRadius="var(--tt-radius-sm, 8px)"
							cursor="pointer"
							height="36px"
							onClick={onLogoClick}
							sx={gallopSx}
							transform="scaleX(-100%)"
							width="36px"
						>
							<Link to="/">
								<Icon size="12px" name="🦄"></Icon>
							</Link>
						</Center>
						<Center
							className="electron-titlebar-search-button"
							as="button"
							type="button"
							display={['none', 'flex']}
							width="36px"
							height="36px"
							borderRadius="var(--tt-radius-sm, 8px)"
							opacity={0.74}
							cursor="pointer"
							title="Open Commander search"
							aria-label="Open Commander search"
							_hover={{ opacity: 1, background: 'var(--tt-surface-hover, #ececee)' }}
							sx={{
								WebkitTapHighlightColor: 'transparent',
								touchAction: 'manipulation',
								'html.thingtime-electron-desktop &': { display: 'flex' }
							}}
							onClick={onElectronSearchClick}
						>
							<Search size={16} strokeWidth={1.9} />
						</Center>
						<NavAccountLink className="electron-titlebar-account-button" claimedUser={claimedUser} />
						{claimedUser && !isMobile ? (
							<Center className="electron-titlebar-notifications-button" height="36px">
								<NotificationsBell />
							</Center>
						) : null}
					</Center>
					<CommanderV2 key={user?.id || "anonymous"} global id="nav" />
					{/* relative + above the commander host (zIndex 9999): the centered
				search pill is absolutely positioned, and long usernames (and now
				the bell) can extend under it — these controls must stay tappable */}
				<Center
					className="nav-right-section"
					flexShrink={0}
					columnGap={[2, 8]}
					height="100%"
					marginLeft="auto"
					position="relative"
					zIndex={10000}
				>
						{/* 🦄 Lopu opener — toggles the floating chat window (hidden on
						/lopu*, where the page is the chat); the same ring as the launcher */}
						<LopuNavButton />
						<Center as="button" type="button" display={{ base: 'flex', md: 'none' }} width="36px" height="36px"
							aria-label="Open Commander search" title="Search" onClick={onElectronSearchClick}>
							<Search size={18} />
						</Center>
						{inEditMode && (
							<Center
								// transform="scaleX(-100%)"
								cursor="pointer"
								onClick={toggleEditor}
							>
								<Icon
									chakras={{
										opacity: inEditorMode ? 1 : 0.3
									}}
									size="12px"
									name="👀"
								></Icon>
							</Center>
						)}
						{editorToggleable && (
							<Center transform="scaleX(-100%)" cursor="pointer" onClick={toggleEdit}>
								<Icon
									chakras={{
										opacity: inEditMode ? 1 : 0.3
									}}
									size="12px"
									name="🎨"
								></Icon>
							</Center>
						)}
						{isMobile ? <NavAccountLink className="nav-right-account-button" claimedUser={claimedUser} /> : null}
						{claimedUser && isMobile ? (
							<Center>
								<NotificationsBell />
							</Center>
						) : null}
						<Center display={['flex', 'none']} cursor="pointer" onClick={onLogoClick} sx={gallopSx}>
							<Link to="/">
								<Icon size="12px" name="🦄"></Icon>
							</Link>
						</Center>
						{/* right-most: the Thingtime mark opens this page's menu */}
						<NavLogoMenu />
					</Center>
				</Flex>
			</Box>
		</>
	);
};
