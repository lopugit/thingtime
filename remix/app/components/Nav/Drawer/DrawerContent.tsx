import { PresentedImage } from '~/components/Media/PresentedImage';
import React from 'react';
import { Box, Center, Flex, Text } from '@chakra-ui/react';
import { useLocation, useMatches, useNavigate } from 'react-router';
import { isPlainLinkClick } from '~/utils/linkNavigation';
import { ChevronDown, Search } from 'lucide-react';

import { Icon } from '../../Icon/Icon';
import { RAINBOW } from '~/theme/rainbow';
import { ROOT_THING_PATH, buildThingModeUrl, parseThingMode, parseThingPath } from '../../Thingtime/thingRoute';
import { drawerAncestorPath, drawerParentOptions } from './drawerCustomItems';
import { CustomDrawerItems, OPEN_CUSTOM_DRAWER_SECTION } from './CustomDrawerItems';
import { EditorDrawerSection } from './EditorDrawerSection';
import { ReorderableList } from './ReorderableList';
import { MarketingPublicationStatus } from '~/components/Marketing/MarketingPublicationStatus';
import { useMarketingPublications } from '~/components/Marketing/marketingPublicationsStore';
import { isKeyPublished } from '~/marketing/publishingCore';

import { applyDrawerOrdering, drawerBuiltinNodes, buildDrawerSubSections, drawerMenuItems, filterDrawerItemsByAuth, filterDrawerTopItems } from './drawerMenu';
import { useDrawer, useIsMobileViewport } from './useDrawer';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { MessengerUnreadBadge } from '../../Messenger/MessengerNotifications';
import { CurrentPageBuilderToggle } from '../../Builder/CurrentPageBuilder';
import { LopuActivityBadge } from '../../Lopu/LopuActivityBadge';
import { LOGIN_TO_CLAIM_LABEL, getUserDisplayName } from '~/utils/userIdentity';

// Shared drawer inner content, used by both the pinned NavDrawer panel and
// the desktop hover popup.
// variant 'panel' = the real drawer; variant 'popup' = hover preview.
// onNavigate fires after actions that should dismiss the containing surface
// (sub-item navigation, search, avatar) — the parent decides what closing means.

interface DrawerContentProps {
	variant: 'panel' | 'popup';
	onNavigate?: () => void;
}

export const UserAvatarCircle = (props: { size?: string; fontSize?: string }) => {
	const user = useCurrentUser();

	// a set avatar always wins — the rainbow initial is only the fallback
	if (user?.avatarUrl) {
		return (
			<Box width={props?.size || '28px'} height={props?.size || '28px'} borderRadius="999px" overflow="hidden" flexShrink={0} border="1px solid var(--tt-border, #ececef)">
				<PresentedImage src={user.avatarUrl} alt={getUserDisplayName(user)} presentation={user.avatarPresentation} />
			</Box>
		);
	}

	const initial = user ? getUserDisplayName(user).trim().charAt(0).toUpperCase() : '?';

	return (
		<Center
			flexShrink={0}
			width={props?.size || '28px'}
			height={props?.size || '28px'}
			borderRadius="999px"
			background={user ? RAINBOW : 'var(--tt-surface-alt, #f5f5f7)'}
			color="white"
			fontSize={props?.fontSize || 'xs'}
			fontWeight={700}
		>
			{user ? initial : <Icon name="rainbow" size={props?.fontSize || '12px'}></Icon>}
		</Center>
	);
};

export const DrawerContent = (props: DrawerContentProps) => {
	const { variant, onNavigate } = props;

	const {
		loading,
		open,
		setOpen,
		direction,
		topLevelLimit,
		topLevelLimitIsUnlimited,
		customItems,
		ordering,
		setOrderingFor,
		closesOnClick,
		selectedItem,
		setSelectedItem,
		collapsedGroups,
		toggleGroupCollapsed,
		setAccountModalOpen,
		openSearch
	} = useDrawer();

	const user = useCurrentUser();
	const isMobile = useIsMobileViewport();
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const matches = useMatches();

	// true when the current page is the catch-all thing route (it's the only
	// route with a '*' param), so mode switches know whether a thing path is
	// on screen to preserve
	const onThingRoute = React.useMemo(() => {
		const lastMatch = matches[matches.length - 1];
		return typeof lastMatch?.params?.['*'] === 'string';
	}, [matches]);

	const [showAllTop, setShowAllTop] = React.useState(false);

	// collapse the "More" section again whenever the drawer closes
	React.useEffect(() => {
		if (variant === 'panel' && !open) {
			setShowAllTop(false);
		}
	}, [variant, open]);

	// publication-gated sections (Marketing) read the shared publish state —
	// catalog-free, one fetch per page load, cached for the first paint
	const publicationsState = useMarketingPublications();
	const { publications } = publicationsState;
	const isPublished = React.useCallback((key: string) => isKeyPublished(publications, key), [publications]);

	const orderedTopItems = React.useMemo(() => {
		const visibleItems = filterDrawerTopItems(drawerMenuItems, !!user, !!user?.isAdmin, isPublished);
		const defaultIds = visibleItems.map((item) => item.id);
		const orderedIds = applyDrawerOrdering(defaultIds, ordering?.toplevel);

		return orderedIds.map((id) => visibleItems.find((item) => item.id === id)).filter(Boolean);
	}, [ordering?.toplevel, user, isPublished]);

	const visibleTopItems = React.useMemo(() => {
		const finiteTopLevelLimit = typeof topLevelLimit === 'number' ? topLevelLimit : orderedTopItems.length;

		if (topLevelLimitIsUnlimited || showAllTop) {
			return orderedTopItems;
		}

		return orderedTopItems.slice(0, finiteTopLevelLimit);
	}, [orderedTopItems, showAllTop, topLevelLimit, topLevelLimitIsUnlimited]);

	const hiddenTopCount =
		topLevelLimitIsUnlimited || typeof topLevelLimit !== 'number'
			? 0
			: Math.max(0, orderedTopItems.length - topLevelLimit);

 const parents = React.useMemo(() => drawerParentOptions(customItems, !!user, !!user?.isAdmin, isPublished), [customItems, user, isPublished]);
 const identity = user?.id || 'anonymous';
 const openChildren = React.useCallback((id: string) => {
  if (!drawerAncestorPath(id, parents).length) return;
  setSelectedItem(id); selectedItemRef.current = id;
 }, [parents, setSelectedItem]);
 React.useEffect(() => {
  if (variant !== 'panel') return;
  const select = (event: Event) => { const id = (event as CustomEvent<{ parentId?: string }>).detail?.parentId; if (id) openChildren(id); };
  window.addEventListener(OPEN_CUSTOM_DRAWER_SECTION, select);
  return () => window.removeEventListener(OPEN_CUSTOM_DRAWER_SECTION, select);
 }, [variant, openChildren]);
	const selectedTopItem = React.useMemo(() => {
		const root = drawerAncestorPath(selectedItem, parents)[0]?.id;
  const custom = customItems.find(item => item.id === root && !item.parentId);
  return orderedTopItems.find((item) => item.id === root) || (custom ? { id: custom.id, label: custom.title, icon: custom.emoji, to: custom.url, children: [] } : orderedTopItems[0]);
	}, [orderedTopItems, selectedItem, customItems, parents]);
 const currentParentId = parents.some(parent => parent.id === selectedItem) ? selectedItem : selectedTopItem?.id;
 const breadcrumbs = drawerAncestorPath(currentParentId, parents);

	// mirrors the selection ahead of the setThingtime queue: updated eagerly at
	// click time so the pathname-sync effect never reverts a fresh manual pick
	const selectedItemRef = React.useRef(selectedItem);
	selectedItemRef.current = selectedItem;

	// keep the selected top-level item in sync with wherever the user actually
	// navigates. Only the always-mounted panel does this, and only while the
	// drawer is open — every write serializes the whole thingtime tree to
	// localforage, so a hidden drawer must not persist on route changes. The
	// `open` dep re-runs the sync the moment the drawer opens.
	React.useEffect(() => {
		if (variant !== 'panel' || loading || !open) {
			return;
		}

		const routeMatchesItem = (item) => {
			if (!item) {
				return false;
			}
			if (item.to === pathname || drawerBuiltinNodes([item]).some(({ item: child }) => child.to === pathname)) {
				return true;
			}
			const prefixes = [item.to, ...drawerBuiltinNodes([item]).map(({ item: child }) => child.to)].filter((to) => to && to !== '/');
			return prefixes.some((prefix) => pathname.startsWith(prefix));
		};

		// routes can live under multiple top-level items (e.g. /branding under
		// both home and branding) — if the intended selection already contains
		// the route, don't fight the user's pick with a first-match scan
		const selectedRoot = drawerAncestorPath(selectedItemRef.current, parents)[0]?.id;
  const customCurrent = customItems.find(item => item.id === selectedItemRef.current && parents.some(parent => parent.id === item.id));
  if (customCurrent) return;
  const current = orderedTopItems.find((item) => item.id === selectedRoot);
		if (routeMatchesItem(current)) {
			return;
		}

		let matchId = null;

		orderedTopItems.forEach((item) => {
			if (matchId) {
				return;
			}
			if (item.to === pathname || drawerBuiltinNodes([item]).some(({ item: child }) => child.to === pathname)) {
				matchId = item.id;
			}
		});

		if (!matchId) {
			orderedTopItems.forEach((item) => {
				if (matchId) {
					return;
				}
				const prefixes = [item.to, ...drawerBuiltinNodes([item]).map(({ item: child }) => child.to)].filter((to) => to && to !== '/');
				if (prefixes.some((prefix) => pathname.startsWith(prefix))) {
					matchId = item.id;
				}
			});
		}

		if (matchId && matchId !== selectedItemRef.current) {
			selectedItemRef.current = matchId;
			setSelectedItem(matchId);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pathname, loading, variant, open]);

	const subItems = React.useMemo(() => {
		const children = filterDrawerItemsByAuth(drawerBuiltinNodes().find(({ item }) => item.id === currentParentId)?.item.children || [], !!user, !!user?.isAdmin, isPublished);
		const defaultIds = children.map((item) => item.id);
		const orderedIds = applyDrawerOrdering(defaultIds, ordering?.[currentParentId]);

		return orderedIds.map((id) => children.find((item) => item.id === id)).filter(Boolean);
	}, [currentParentId, ordering, user, isPublished]);

	const subSections = React.useMemo(() => {
		return buildDrawerSubSections(subItems);
	}, [subItems]);

	// A navigating menu click dismisses the containing surface on BOTH
	// viewports: onNavigate covers the popup preview + mobile panel, and
	// setOpen(false) closes the pinned desktop panel too. Search stays on its
	// own path (openSearch honours the "Search closes drawer" setting).
	const dismissAfterNavigate = React.useCallback(() => {
		onNavigate?.();
		setOpen(false);
	}, [onNavigate, setOpen]);

	const onTopItemClick = React.useCallback(
		(item) => {
			selectedItemRef.current = item.id;
			setSelectedItem(item.id);
			if (item.to) {
				navigate(item.to);
				// unless the item's "close after click" setting is off — turning
				// it off restores the old explore-the-submenu behaviour per item
				if (closesOnClick(item.id)) {
					dismissAfterNavigate();
				}
			}
			// items without a destination only select — the surface stays open
		},
		[setSelectedItem, navigate, closesOnClick, dismissAfterNavigate]
	);

	const subItemHref = React.useCallback(
		(item) => {
			if (item.mode) {
				// mode items switch the mode for the thing path currently on
				// screen instead of opening the mode prefix as a thing path;
				// clicking the active non-view mode toggles back to view
				const currentMode = onThingRoute ? parseThingMode(pathname) : null;
				const thingPath = onThingRoute ? parseThingPath(pathname) : ROOT_THING_PATH;
				const nextMode = item.mode === currentMode && item.mode !== 'view' ? 'view' : item.mode;

				return buildThingModeUrl(nextMode, thingPath);
			}
			return item.to;
		}, [onThingRoute, pathname]
	);
	const onSubItemClick = React.useCallback(
		(item) => {
			const href = subItemHref(item);
			if (href) navigate(href);
			if (closesOnClick(item.id)) {
				dismissAfterNavigate();
			}
		},
		[navigate, dismissAfterNavigate, subItemHref, closesOnClick]
	);

	const onTopReorder = React.useCallback(
		(newVisibleIds: string[]) => {
			const allIds = orderedTopItems.map((item) => item.id);
			const hiddenIds = allIds.filter((id) => !newVisibleIds.includes(id));

			setOrderingFor('toplevel', [...newVisibleIds, ...hiddenIds]);
		},
		[orderedTopItems, setOrderingFor]
	);

	const onSubSectionReorder = React.useCallback(
		(sectionGroup: string | null, newSectionIds: string[]) => {
			const flat = subSections.flatMap((section) => {
				if (section.group === sectionGroup) {
					return newSectionIds;
				}
				return section.items.map((item) => item.id);
			});

			setOrderingFor(currentParentId, flat);
		},
		[subSections, currentParentId, setOrderingFor]
	);

	// whole-section reorder: section order IS the flat item order (sections are
	// grouped by first appearance), so persisting the sections' items
	// concatenated in the new order reuses the existing per-top-item ordering
	const sectionKeyOf = (group: string | null) => group ?? '__ungrouped__';
	const onGroupSectionReorder = React.useCallback(
		(newSectionKeys: string[]) => {
			const byKey = new Map(subSections.map((section) => [sectionKeyOf(section.group), section]));
			const flat = newSectionKeys.flatMap((key) => byKey.get(key)?.items.map((item) => item.id) || []);

			setOrderingFor(currentParentId, flat);
		},
		[subSections, currentParentId, setOrderingFor]
	);

	// whole-section reorder: section order IS the flat item order (sections are
	// grouped by first appearance), so persisting the sections' items
	// concatenated in the new order reuses the existing per-top-item ordering
	const sectionKeyOf = (group: string | null) => group ?? '__ungrouped__';
	const onGroupSectionReorder = React.useCallback(
		(newSectionKeys: string[]) => {
			const byKey = new Map(subSections.map((section) => [sectionKeyOf(section.group), section]));
			const flat = newSectionKeys.flatMap((key) => byKey.get(key)?.items.map((item) => item.id) || []);

			setOrderingFor(selectedTopItem?.id, flat);
		},
		[subSections, selectedTopItem, setOrderingFor]
	);

	const onSearchClick = React.useCallback(
		(event?: React.MouseEvent) => {
			// this same native click bubbles to document where the Commander's
			// ClickAwayListener runs closeCommander, which skips defaultPrevented events
			event?.preventDefault?.();
			openSearch();
			// panel: DrawerSystem closes only on mobile, where the scrim + page
			// shift would bury the nav commander; searchClosesDrawer stays the
			// desktop split-view preference. popup: dismisses the hover preview.
			onNavigate?.();
		},
		[openSearch, onNavigate]
	);

	const onBrandClick = React.useCallback(() => {
		navigate('/');
		dismissAfterNavigate();
	}, [navigate, dismissAfterNavigate]);

	const openSettingsModal = React.useCallback(() => {
		setAccountModalOpen(true);
		if (variant === 'popup') {
			onNavigate?.();
		}
	}, [setAccountModalOpen, variant, onNavigate]);

	// avatar + name go to the profile page; logged out there is no profile, so
	// the row opens the settings modal (it hosts the account switcher / log in)
	const onAccountRowClick = React.useCallback(() => {
		if (user) {
			navigate('/profile');
			dismissAfterNavigate();
			return;
		}
		openSettingsModal();
	}, [user, navigate, dismissAfterNavigate, openSettingsModal]);

	const onSettingsClick = React.useCallback(
		(event: React.MouseEvent) => {
			event.stopPropagation();
			openSettingsModal();
		},
		[openSettingsModal]
	);

	const isActivePath = React.useCallback(
		(to?: string) => {
			return !!to && to === pathname;
		},
		[pathname]
	);

	const topRow = (item) => {
		const selected = selectedTopItem?.id === item.id;

		return (
			<Flex
				as={item.to ? 'a' : 'button'}
				{...(item.to ? { href: item.to } : { type: 'button' as const })}
				className="tt-drawer-row"
				data-selected={selected}

				onClick={(event) => {
					if (!isPlainLinkClick(event)) return;
					event.preventDefault();
					onTopItemClick(item);
				}}
			>
				<span className="tt-drawer-row-icon"><Icon name={item.icon} size="13px"></Icon></span>
				<Text className="tt-drawer-row-label" fontSize="sm" fontWeight={selected ? 600 : 400}>
					{item.label}
					{item.id === 'messages' ? <MessengerUnreadBadge /> : null}
					{item.id === 'lopu' ? <LopuActivityBadge /> : null}
				</Text>
			</Flex>
		);
	};

	const subRow = (item) => {
		const active = item.mode ? onThingRoute && parseThingMode(pathname) === item.mode : isActivePath(item.to);
		const href = subItemHref(item);

		return (
   <Flex alignItems="center" minWidth={0}>
			<Flex
    flex="1" minWidth={0}
				as={href ? 'a' : 'button'}
				{...(href ? { href } : { type: 'button' as const })}
				alignItems="center"
				columnGap={2}
				marginX={2}
				paddingX={3}
				paddingY="6px"
				paddingLeft={item.group ? 6 : 3}
				borderRadius="var(--tt-radius-sm, 9px)"
				background={active ? 'var(--tt-surface-alt, #f5f5f7)' : 'transparent'}
				_hover={{ background: active ? 'var(--tt-surface-alt, #f5f5f7)' : 'var(--tt-surface-hover, #ececee)' }}
				transition="background 0.15s ease"
				cursor="pointer"
				onClick={(event) => {
					if (!isPlainLinkClick(event)) return;
					event.preventDefault();
					onSubItemClick(item);
				}}
			>
				{item.icon && <Icon name={item.icon} size="11px" chakras={{ opacity: 0.85 }}></Icon>}
				<Text fontSize="xs" fontWeight={active ? 600 : 400}>
					{item.label}
				</Text>
			</Flex>
   <Box as="button" type="button" aria-label={`Open submenu for ${item.label}`} title={`Open submenu for ${item.label}`} onClick={() => openChildren(item.id)} padding="6px 10px" marginRight="8px" borderRadius="var(--tt-radius-sm, 9px)" _hover={{ background: 'var(--tt-surface-hover, #ececee)' }}>›</Box>
   </Flex>
		);
	};

	// the fixed trigger button floats over the panel header when the drawer
	// opens from the left — reserve room so the brand row is not covered
	const headerPaddingLeft =
		variant === 'panel' && direction === 'left' ? 'calc(var(--thingtime-electron-titlebar-left-inset, 0px) + 52px)' : '16px';

	return (
		<Flex className="drawerContent" flexDirection="column" width="100%" height={variant === 'popup' ? 'auto' : '100%'} flex={variant === 'popup' ? '1 1 auto' : undefined} minHeight={0}>
			{/* header: brand + search (top right) */}
			<Flex
				className="drawerContentHeader"
				alignItems="center"
				flexShrink={0}
				paddingLeft={headerPaddingLeft}
				paddingRight="12px"
				paddingTop="12px"
				paddingBottom="8px"
			>
				<Flex
					as="a"
					href="/"
					alignItems="center"
					columnGap={2}
					minWidth={0}
					marginLeft="-8px"
					paddingX={2}
					paddingY="4px"
					borderRadius="var(--tt-radius-sm, 9px)"
					_hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
					transition="background 0.15s ease"
					cursor="pointer"
					title="Home"
					onClick={(event) => { if (isPlainLinkClick(event)) { event.preventDefault(); onBrandClick(); } }}
				>
					<Icon name="unicorn" size="13px"></Icon>
					<Text fontSize="sm" fontWeight={600} whiteSpace="nowrap">
						Thingtime
					</Text>
				</Flex>
				<Center
					as="a"
					href="/search"
					marginLeft="auto"
					width="30px"
					height="30px"
					borderRadius="var(--tt-radius-sm, 9px)"
					opacity={0.6}
					_hover={{ opacity: 1, background: 'var(--tt-surface-hover, #ececee)' }}
					transition="background 0.15s ease, opacity 0.15s ease"
					cursor="pointer"
					title="Search"
					onClick={(event) => { if (isPlainLinkClick(event)) onSearchClick(event); }}
				>
					<Search size={15} strokeWidth={2} />
				</Center>
			</Flex>

			{/* scrollable menus */}
			<Box className="drawerMenuScroll" flex={1} minHeight={0} overflowY="auto" overscrollBehaviorY="contain" paddingBottom={2}>
				{/* top-level items (limited, with faint More) */}
				<Flex flexDirection="column" rowGap="1px" paddingTop={1}>
					<ReorderableList
						items={visibleTopItems.map((item) => ({
							id: item.id,
							node: topRow(item)
						}))}
						onReorder={onTopReorder}
					/>
					{hiddenTopCount > 0 && (
						<Flex
							as="button"
							type="button"
							alignItems="center"
							columnGap={1}
							marginX={2}
							paddingX={3}
							paddingY="5px"
							borderRadius="var(--tt-radius-sm, 9px)"
							opacity={0.45}
							_hover={{ opacity: 0.85, background: 'var(--tt-surface-hover, #ececee)' }}
							transition="background 0.15s ease, opacity 0.15s ease"
							cursor="pointer"
							onClick={() => setShowAllTop((prev) => !prev)}
						>
							<Box as="span" transform={showAllTop ? 'rotate(180deg)' : 'none'} transition="transform 0.2s ease-out" display="inline-flex">
								<ChevronDown size={13} strokeWidth={2} />
							</Box>
							<Text fontSize="xs">{showAllTop ? 'Less' : `More (${hiddenTopCount})`}</Text>
						</Flex>
					)}
				</Flex>

				<Box paddingX={5}>
					<MarketingPublicationStatus state={publicationsState} retry={() => void publicationsState.refresh({ force: true })} />
				</Box>
    <CustomDrawerItems preview={variant === 'popup'} onNavigate={onNavigate} onOpenChildren={openChildren} />
				{/* second-level menu for the selected top-level item */}
				{!!currentParentId && (
					<>
						<Text
							paddingX={5}
							paddingTop={5}
							paddingBottom={1}
							fontFamily="mono"
							fontSize="10px"
							fontWeight={600}
							letterSpacing="0.08em"
							textTransform="uppercase"
							color="var(--tt-muted, #9a9aa6)"
						>
							{breadcrumbs.map((crumb, index) => <React.Fragment key={crumb.id}>{index > 0 && ' / '}<Box as="button" type="button" onClick={() => openChildren(crumb.id)} textAlign="left" overflowWrap="anywhere" aria-current={index === breadcrumbs.length - 1 ? 'location' : undefined}>{crumb.title}</Box></React.Fragment>)}
       {breadcrumbs.length > 1 && <Box as="button" type="button" display="block" marginTop="6px" onClick={() => openChildren(breadcrumbs[breadcrumbs.length - 2].id)} aria-label="Back to parent menu">← Back</Box>}
						</Text>
						<Flex flexDirection="column" rowGap="1px">
							{/* sections are themselves reorderable — but only when the drag
							starts from a group header (the handle), so the nested per-item
							lists keep sole ownership of drags that start on their rows */}
							<ReorderableList
								key={`${selectedTopItem?.id}-sections`}
								shouldStartDrag={(event) =>
									Boolean((event.target as Element | null)?.closest?.('[data-drawer-group-handle]'))
								}
								onReorder={onGroupSectionReorder}
								items={subSections.map((section) => {
									if (!section.group) {
										return {
											id: '__ungrouped__',
											node: (
												<ReorderableList
													items={section.items.map((item) => ({
														id: item.id,
														node: subRow(item)
													}))}
													onReorder={(idsInSection) => onSubSectionReorder(null, idsInSection)}
												/>
											)
										};
									}

									const groupKey = `${selectedTopItem?.id}:${section.group}`;
									const collapsed = !!collapsedGroups?.[groupKey];

									return {
										id: section.group,
										node: (
											<>
												<Flex
													data-drawer-group-handle
													title="Click to collapse · hold to drag"
													alignItems="center"
													columnGap={1}
													marginX={2}
													paddingX={3}
													paddingY="5px"
													borderRadius="var(--tt-radius-sm, 9px)"
													opacity={0.7}
													_hover={{ opacity: 1, background: 'var(--tt-surface-hover, #ececee)' }}
													transition="background 0.15s ease, opacity 0.15s ease"
													cursor="pointer"
													onClick={() => toggleGroupCollapsed(groupKey)}
												>
													<Box
														as="span"
														display="inline-flex"
														transform={collapsed ? 'rotate(-90deg)' : 'none'}
														transition="transform 0.2s ease-out"
													>
														<ChevronDown size={12} strokeWidth={2} />
													</Box>
													<Text
														fontFamily="mono"
														fontSize="10px"
														fontWeight={600}
														letterSpacing="0.08em"
														textTransform="uppercase"
														color="var(--tt-muted, #9a9aa6)"
													>
														{section.group}
													</Text>
												</Flex>
												{!collapsed && (
													<ReorderableList
														items={section.items.map((item) => ({
															id: item.id,
															node: subRow(item)
														}))}
														onReorder={(idsInSection) => onSubSectionReorder(section.group, idsInSection)}
													/>
												)}
											</>
										)
									};
								})}
							/>
						</Flex>
      <CustomDrawerItems key={`${identity}:${currentParentId}`} parentId={currentParentId} preview={variant === 'popup'} onNavigate={onNavigate} onOpenChildren={openChildren} />
					</>
				)}

				{/* editor window/config management, shown with the Things menu */}
				{selectedTopItem?.id === 'things' && <EditorDrawerSection onNavigate={dismissAfterNavigate} />}
			</Box>

			{/* sticky account footer: avatar + name open the profile page, the
			gear keeps opening the settings modal */}
			<Flex
				className="drawerAccountFooter"
				alignItems="center"
				flexShrink={0}
				columnGap={2}
				paddingX={3}
				paddingY="10px"
				borderTop="1px solid"
				borderColor="var(--tt-border, #ececef)"
				background="var(--tt-card, #ffffff)"
				_hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
				transition="background 0.15s ease"
				cursor="pointer"
				title={user ? 'Your profile' : 'Log in'}
			>
				<Flex as="a" href={user ? '/profile' : '/login'} align="center" gap={2} flex={1} minWidth={0}
					onClick={(event) => { if (isPlainLinkClick(event)) { event.preventDefault(); onAccountRowClick(); } }}>
				<UserAvatarCircle></UserAvatarCircle>
				{!isMobile && (
					<Text fontSize="xs" fontWeight={600} noOfLines={1}>
						{user ? (user.temporary ? LOGIN_TO_CLAIM_LABEL : getUserDisplayName(user)) : 'Log in'}
					</Text>
				)}
				</Flex>
				{variant === 'panel' && <CurrentPageBuilderToggle onToggle={dismissAfterNavigate} />}
				<Center
					as="a"
					href="/settings"
					marginLeft="auto"
					width="26px"
					height="26px"
					borderRadius="var(--tt-radius-sm, 9px)"
					opacity={0.4}
					_hover={{ opacity: 1, background: 'var(--tt-surface-alt, #f5f5f7)' }}
					transition="background 0.15s ease, opacity 0.15s ease"
					cursor="pointer"
					aria-label="Settings"
					title="Settings"
					onClick={(event) => { if (isPlainLinkClick(event)) { event.preventDefault(); onSettingsClick(event); } }}
				>
					<Icon name="gear" size="11px"></Icon>
				</Center>
			</Flex>
		</Flex>
	);
};
