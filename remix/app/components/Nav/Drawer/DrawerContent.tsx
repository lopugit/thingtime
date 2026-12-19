import { PresentedImage } from '~/components/Media/PresentedImage';
import React from 'react';
import { Box, Center, Flex, Text } from '@chakra-ui/react';
import { isPlainLinkClick } from '~/utils/linkNavigation';
import { Search } from 'lucide-react';
import { QuietChevron } from '~/components/Quiet';

import { Icon } from '../../Icon/Icon';
import { RAINBOW } from '~/theme/rainbow';
import { CustomDrawerItems } from './CustomDrawerItems';
import { EditorDrawerSection } from './EditorDrawerSection';
import { ReorderableList } from './ReorderableList';
import { MarketingPublicationStatus } from '~/components/Marketing/MarketingPublicationStatus';

import { drawerAccountLink, drawerGroupKey, drawerSubItemActive } from './drawerModel';
import { useDrawer, useIsMobileViewport } from './useDrawer';
import { useDrawerMenu } from './useDrawerMenu';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { MessengerUnreadBadge } from '../../Messenger/MessengerNotifications';
import { CurrentPageBuilderToggle } from '../../Builder/CurrentPageBuilder';
import { LopuActivityBadge } from '../../Lopu/LopuActivityBadge';
import { getUserDisplayName } from '~/utils/userIdentity';

// Shared drawer inner content, used by both the pinned NavDrawer panel and
// the desktop hover popup. State and handlers live in useDrawerMenu, shared
// with the Builder drawer (Shell/ShellDrawerHost.tsx).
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
			<Box width={props?.size || '28px'} height={props?.size || '28px'} borderRadius="999px" overflow="hidden" flexShrink={0}>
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

	const { direction } = useDrawer();
	const isMobile = useIsMobileViewport();
	const {
		model,
		user,
		pathname,
		onThingRoute,
		identity,
		publicationsState,
		showAllTop,
		setShowAllTop,
		collapsedGroups,
		toggleGroupCollapsed,
		openChildren,
		dismissAfterNavigate,
		onTopItemClick,
		subItemHref,
		onSubItemClick,
		onTopReorder,
		onSubSectionReorder,
		onGroupSectionReorder,
		onSearchClick,
		onBrandClick,
		openSettingsModal,
		onAccountRowClick
	} = useDrawerMenu(variant, onNavigate);
	const { visibleTopItems, hiddenTopCount, selectedTopItem, currentParentId, breadcrumbs, subSections } = model;
	const account = drawerAccountLink(user);

	const onSettingsClick = React.useCallback(
		(event: React.MouseEvent) => {
			event.stopPropagation();
			openSettingsModal();
		},
		[setSelectedItem, navigate]
	);

	const onSubItemClick = React.useCallback(
		(item) => {
			if (item.mode) {
				// mode items switch the mode for the thing path currently on
				// screen instead of opening the mode prefix as a thing path;
				// clicking the active non-view mode toggles back to view
				const currentMode = onThingRoute ? parseThingMode(pathname) : null;
				const thingPath = onThingRoute ? parseThingPath(pathname) : ROOT_THING_PATH;
				const nextMode = item.mode === currentMode && item.mode !== 'view' ? 'view' : item.mode;

				navigate(buildThingModeUrl(nextMode, thingPath));
			} else if (item.to) {
				navigate(item.to);
			}
			onNavigate?.();
		},
		[navigate, onNavigate, onThingRoute, pathname]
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

			setOrderingFor(selectedTopItem?.id, flat);
		},
		[subSections, selectedTopItem, setOrderingFor]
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
		onNavigate?.();
	}, [navigate, onNavigate]);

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
		const active = drawerSubItemActive(item, onThingRoute, pathname);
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
				borderRadius="var(--tt-radius-xs, 6px)"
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
   <Box as="button" type="button" aria-label={`Open submenu for ${item.label}`} title={`Open submenu for ${item.label}`} onClick={() => openChildren(item.id)} padding="6px 10px" marginRight="8px" borderRadius="var(--tt-radius-sm, 8px)" _hover={{ background: 'var(--tt-surface-hover, #ececee)' }}>›</Box>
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
					borderRadius="var(--tt-radius-sm, 8px)"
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
					borderRadius="var(--tt-radius-sm, 8px)"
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
							borderRadius="var(--tt-radius-xs, 6px)"
							opacity={0.45}
							_hover={{ opacity: 0.85, background: 'var(--tt-surface-hover, #ececee)' }}
							transition="background 0.15s ease, opacity 0.15s ease"
							cursor="pointer"
							onClick={() => setShowAllTop((prev) => !prev)}
						>
							<Text fontSize="xs">{showAllTop ? 'Less' : `More (${hiddenTopCount})`}</Text>
							<Box as="span" marginLeft="auto" display="inline-flex">
								<QuietChevron open={showAllTop} />
							</Box>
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
				borderTop="1px solid var(--tt-border-light, #f0f0f2)"
				background="var(--tt-card, #ffffff)"
				_hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
				transition="background 0.15s ease"
				cursor="pointer"
				title={user ? 'Your profile' : 'Log in'}
				onClick={onAccountRowClick}
			>
				<Flex as="a" href={account.href} align="center" gap={2} flex={1} minWidth={0}
					onClick={(event) => { if (isPlainLinkClick(event)) { event.preventDefault(); onAccountRowClick(); } }}>
				<UserAvatarCircle></UserAvatarCircle>
				{!isMobile && (
					<Text fontSize="xs" fontWeight={600} noOfLines={1}>
						{account.label}
					</Text>
				)}
				<Center
					as="button"
					type="button"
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
					onClick={onSettingsClick}
				>
					<Icon name="gear" size="11px"></Icon>
				</Center>
			</Flex>
		</Flex>
	);
};
