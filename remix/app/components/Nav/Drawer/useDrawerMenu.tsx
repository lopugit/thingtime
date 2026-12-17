import React from 'react';
import { useLocation, useMatches, useNavigate } from 'react-router';

import { useMarketingPublications } from '~/components/Marketing/marketingPublicationsStore';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { isKeyPublished } from '~/marketing/publishingCore';
import { OPEN_CUSTOM_DRAWER_SECTION } from './CustomDrawerItems';
import { drawerAncestorPath } from './drawerCustomItems';
import type { DrawerSubItem, DrawerTopItem } from './drawerMenu';
import { drawerMenuModel, drawerRouteSelection, drawerSectionItemsOrder, drawerSectionsOrder, drawerSubItemHref, drawerTopOrder } from './drawerModel';
import { useDrawer } from './useDrawer';

// The drawer body's state and handlers, shared by the native body
// (DrawerContent.tsx) and the Builder drawer (Shell/ShellDrawerHost.tsx), so
// both select, navigate, dismiss and save orderings the same way.
// variant 'panel' = the real drawer; variant 'popup' = the hover preview.
// onNavigate fires after actions that should dismiss the containing surface
// (sub-item navigation, search, avatar); the parent decides what closing means.

export type DrawerVariant = 'panel' | 'popup';

export const useDrawerMenu = (variant: DrawerVariant, onNavigate?: () => void) => {
	const {
		loading,
		open,
		setOpen,
		topLevelLimit,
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

	const model = React.useMemo(
		() => drawerMenuModel({ loggedIn: !!user, isAdmin: !!user?.isAdmin, isPublished, ordering, topLevelLimit, showAllTop, customItems, selectedItem }),
		[user, isPublished, ordering, topLevelLimit, showAllTop, customItems, selectedItem]
	);
	const { orderedTopItems, parents, subSections, currentParentId } = model;

	// mirrors the selection ahead of the setThingtime queue: updated eagerly at
	// click time so the pathname-sync effect never reverts a fresh manual pick
	const selectedItemRef = React.useRef(selectedItem);
	selectedItemRef.current = selectedItem;

	const openChildren = React.useCallback(
		(id: string) => {
			if (!drawerAncestorPath(id, parents).length) return;
			setSelectedItem(id);
			selectedItemRef.current = id;
		},
		[parents, setSelectedItem]
	);

	React.useEffect(() => {
		if (variant !== 'panel') return;
		const select = (event: Event) => {
			const id = (event as CustomEvent<{ parentId?: string }>).detail?.parentId;
			if (id) openChildren(id);
		};
		window.addEventListener(OPEN_CUSTOM_DRAWER_SECTION, select);
		return () => window.removeEventListener(OPEN_CUSTOM_DRAWER_SECTION, select);
	}, [variant, openChildren]);

	// keep the selected top-level item in sync with wherever the user actually
	// navigates. Only the always-mounted panel does this, and only while the
	// drawer is open — every write serializes the whole thingtime tree to
	// localforage, so a hidden drawer must not persist on route changes. The
	// `open` dep re-runs the sync the moment the drawer opens.
	React.useEffect(() => {
		if (variant !== 'panel' || loading || !open) {
			return;
		}
		const matchId = drawerRouteSelection(pathname, model, customItems, selectedItemRef.current);
		if (matchId) {
			selectedItemRef.current = matchId;
			setSelectedItem(matchId);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pathname, loading, variant, open]);

	// A navigating menu click dismisses the containing surface on BOTH
	// viewports: onNavigate covers the popup preview + mobile panel, and
	// setOpen(false) closes the pinned desktop panel too. Search stays on its
	// own path (openSearch honours the "Search closes drawer" setting).
	const dismissAfterNavigate = React.useCallback(() => {
		onNavigate?.();
		setOpen(false);
	}, [onNavigate, setOpen]);

	const onTopItemClick = React.useCallback(
		(item: DrawerTopItem) => {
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

	const subItemHref = React.useCallback((item: DrawerSubItem) => drawerSubItemHref(item, onThingRoute, pathname), [onThingRoute, pathname]);

	const onSubItemClick = React.useCallback(
		(item: DrawerSubItem) => {
			const href = subItemHref(item);
			if (href) navigate(href);
			if (closesOnClick(item.id)) {
				dismissAfterNavigate();
			}
		},
		[navigate, dismissAfterNavigate, subItemHref, closesOnClick]
	);

	const onTopReorder = React.useCallback((newVisibleIds: string[]) => setOrderingFor('toplevel', drawerTopOrder(orderedTopItems, newVisibleIds)), [orderedTopItems, setOrderingFor]);

	const onSubSectionReorder = React.useCallback(
		(sectionGroup: string | null, newSectionIds: string[]) => {
			if (currentParentId) setOrderingFor(currentParentId, drawerSectionItemsOrder(subSections, sectionGroup, newSectionIds));
		},
		[subSections, currentParentId, setOrderingFor]
	);

	// whole-section reorder reuses the per-top-item ordering
	const onGroupSectionReorder = React.useCallback(
		(newSectionKeys: string[]) => {
			if (currentParentId) setOrderingFor(currentParentId, drawerSectionsOrder(subSections, newSectionKeys));
		},
		[subSections, currentParentId, setOrderingFor]
	);

	const onSearchClick = React.useCallback(
		(event?: { preventDefault?: () => void }) => {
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

	return {
		model,
		user,
		pathname,
		onThingRoute,
		identity: user?.id || 'anonymous',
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
	};
};
