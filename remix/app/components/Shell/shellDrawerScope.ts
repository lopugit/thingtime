import type { DrawerSubItem, DrawerTopItem } from '../Nav/Drawer/drawerMenu';
import { drawerAccountLink, drawerGroupKey, drawerMoreLabel, drawerSectionKey, drawerSubItemActive, drawerSubItemHref, isSameIdSet, type DrawerMenuModel } from '../Nav/Drawer/drawerModel';
import type { PresentableUserIdentity } from '~/utils/userIdentity';
import type { DrawerDirection, ShellDrawerScope } from './shellScope';

// `shell.drawer` for the Builder drawer: the native drawer's menu model
// (Nav/Drawer/drawerModel.ts, the same code DrawerContent.tsx draws from) as
// plain template data. No React here.

export type ShellDrawerExtras = {
	variant: 'panel' | 'popup';
	open: boolean;
	direction: DrawerDirection;
	showAllTop: boolean;
	collapsedGroups: Record<string, boolean | undefined>;
	pathname: string;
	// The page is the catch-all Thing route (mode items keep its Thing path).
	onThingRoute: boolean;
	// The viewer (a temporary one included), or null for a visitor.
	user: PresentableUserIdentity | null;
	// The Messages row's unread text (Messenger's useMessengerUnreadText): '' for none.
	messagesBadge: string;
	// One of Lopu's turns is running (LopuActivityBadge).
	lopuBusy: boolean;
	// The page-layout Builder (CurrentPageBuilder): enabled draws the toggle.
	pageBuilder: { enabled: boolean; active: boolean };
};

export const buildShellDrawerScope = (model: DrawerMenuModel, extras: ShellDrawerExtras): ShellDrawerScope => {
	const { visibleTopItems, hiddenTopCount, selectedTopItem, currentParentId, breadcrumbs, subSections } = model;
	const badge = extras.messagesBadge;
	const last = breadcrumbs.length - 1;
	return {
		open: extras.open,
		direction: extras.direction,
		variant: extras.variant,
		top: visibleTopItems.map((item) => {
			const messages = item.id === 'messages';
			return {
				id: item.id,
				label: item.label,
				icon: item.icon || '',
				href: item.to || '',
				selected: selectedTopItem?.id === item.id,
				hasBadge: messages && badge !== '',
				badge: messages ? badge : '',
				busy: item.id === 'lopu' && extras.lopuBusy
			};
		}),
		more: { available: hiddenTopCount > 0, expanded: extras.showAllTop, label: hiddenTopCount > 0 ? drawerMoreLabel(extras.showAllTop, hiddenTopCount) : '' },
		level: {
			visible: !!currentParentId,
			id: currentParentId || '',
			nested: breadcrumbs.length > 1,
			backId: breadcrumbs.length > 1 ? breadcrumbs[last - 1].id : '',
			crumbs: breadcrumbs.map((crumb, index) => ({ id: crumb.id, label: crumb.title, current: index === last, separator: index > 0 ? ' / ' : '' }))
		},
		sections: currentParentId
			? subSections.map((section) => ({
					key: drawerSectionKey(section.group),
					label: section.group || '',
					grouped: !!section.group,
					expanded: !section.group || !extras.collapsedGroups[drawerGroupKey(selectedTopItem?.id, section.group)],
					items: section.items.map((item) => ({
						id: item.id,
						label: item.label,
						icon: item.icon || '',
						href: drawerSubItemHref(item, extras.onThingRoute, extras.pathname) || '',
						active: drawerSubItemActive(item, extras.onThingRoute, extras.pathname)
					}))
				}))
			: [],
		builder: { available: extras.variant === 'panel' && extras.pageBuilder.enabled, active: extras.variant === 'panel' && extras.pageBuilder.enabled && extras.pageBuilder.active },
		account: drawerAccountLink(extras.user)
	};
};

// ── command inputs, checked against what the drawer shows ─────────────────

/** The row `drawer.open-item {id}` names: a top-level section the viewer may
 * see or a row of the second level on screen; null for anything else. */
export const drawerOpenItemTarget = (model: DrawerMenuModel, id: unknown): { kind: 'top'; item: DrawerTopItem } | { kind: 'sub'; item: DrawerSubItem } | null => {
	if (typeof id !== 'string' || !id) return null;
	const top = model.orderedTopItems.find((item) => item.id === id);
	if (top) return { kind: 'top', item: top };
	const sub = model.subItems.find((item) => item.id === id);
	return sub ? { kind: 'sub', item: sub } : null;
};

/** The collapsed-groups key `drawer.group.toggle {key}` flips; null for an
 * unknown section or the unnamed one, which does not fold. */
export const drawerGroupToggleKey = (model: DrawerMenuModel, key: unknown): string | null => {
	const section = model.currentParentId ? model.subSections.find((entry) => entry.group && drawerSectionKey(entry.group) === key) : undefined;
	return section?.group ? drawerGroupKey(model.selectedTopItem?.id, section.group) : null;
};

export type DrawerReorder = { list: 'top'; ids: string[] } | { list: 'sections'; ids: string[] } | { list: 'items'; group: string | null; ids: string[] };

/** A `drawer.reorder {list, group?, ids}` input, kept only when `ids` is exactly
 * a new order of that list as the drawer shows it; null changes nothing. */
export const drawerReorderInput = (model: DrawerMenuModel, input: Record<string, unknown>): DrawerReorder | null => {
	const { list, ids } = input;
	if (list === 'top') return isSameIdSet(model.visibleTopItems.map((item) => item.id), ids) ? { list, ids } : null;
	if (!model.currentParentId) return null;
	if (list === 'sections') return isSameIdSet(model.subSections.map((section) => drawerSectionKey(section.group)), ids) ? { list, ids } : null;
	if (list !== 'items') return null;
	const section = model.subSections.find((entry) => drawerSectionKey(entry.group) === input.group);
	return section && isSameIdSet(section.items.map((item) => item.id), ids) ? { list, group: section.group, ids } : null;
};
