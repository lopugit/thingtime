import React from 'react';
import { useDrawer } from '~/components/Nav/Drawer/useDrawer';
import { drawerItemClosesOnClick, drawerMenuItems, filterDrawerItemsByAuth, filterDrawerTopItems } from '~/components/Nav/Drawer/drawerMenu';
import { useMarketingPublications } from '~/components/Marketing/marketingPublicationsStore';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { isKeyPublished } from '~/marketing/publishingCore';
import type { SettingRowModel } from './settingsRows';

/**
 * Close menu after click: a heading, then a switch for each drawer item (its
 * children indented under it). Navigating items default on; off keeps the
 * drawer open for that item (submenu browsing). A dense rows section.
 */
export const useDrawerCloseRows = (): SettingRowModel[] => {
	const user = useCurrentUser();
	// the "Close after click" list mirrors the drawer, so it needs the same
	// publish state DrawerContent reads — without it every publication-gated
	// item (Marketing) fails closed here and a visitor can no longer configure
	// a section they can actually see. It must also use the drawer's own pair
	// of filters (filterDrawerTopItems for the sections, filterDrawerItemsByAuth
	// for their children): a top-level section is listed as soon as ANY child is
	// visible, so gating it on its own key would hide Marketing here while the
	// drawer still shows it (published `category:landing`, unpublished `hub`).
	const { publications } = useMarketingPublications();
	const isPublished = React.useCallback((key: string) => isKeyPublished(publications, key), [publications]);
	const { closeOnClick, setCloseOnClickFor } = useDrawer();
	const item = (entry: { id: string; icon?: string; label: string }, level: 0 | 1): SettingRowModel => ({
		id: entry.id,
		label: [entry.icon, entry.label].filter(Boolean).join(' '),
		level,
		switch: { checked: drawerItemClosesOnClick(closeOnClick, entry.id), onChange: (checked) => setCloseOnClickFor(entry.id, checked) }
	});
	return [
		{ id: 'heading', label: 'Close after click', hint: 'Which menu items close the drawer when clicked (desktop and mobile)' },
		...filterDrawerTopItems(drawerMenuItems, !!user, !!user?.isAdmin, isPublished).flatMap((top) => [
			item(top, 0),
			...filterDrawerItemsByAuth(top.children || [], !!user, !!user?.isAdmin, isPublished).map((child) => item(child, 1))
		])
	];
};
