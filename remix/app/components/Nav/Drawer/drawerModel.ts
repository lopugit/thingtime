import { ROOT_THING_PATH, buildThingModeUrl, parseThingMode, parseThingPath } from '../../Thingtime/thingRoute';
import { drawerAncestorPath, drawerParentOptions, type CustomDrawerItem, type DrawerParentOption } from './drawerCustomItems';
import { applyDrawerOrdering, buildDrawerSubSections, drawerBuiltinNodes, drawerMenuItems, filterDrawerItemsByAuth, filterDrawerTopItems, type DrawerSubItem, type DrawerSubSection, type DrawerTopItem } from './drawerMenu';
import type { DrawerTopLevelLimit } from './drawerPreferences';
import { LOGIN_TO_CLAIM_LABEL, getUserDisplayName, type PresentableUserIdentity } from '~/utils/userIdentity';

// What the drawer body shows, as plain data: the one computation behind both
// the native drawer (DrawerContent.tsx) and the Builder drawer's `shell.drawer`
// scope (Shell/shellDrawerScope.ts). No React here, so both stay identical.

export type DrawerMenuInputs = {
	loggedIn: boolean;
	isAdmin: boolean;
	// Marketing publication keys (marketing/publishingCore isKeyPublished).
	isPublished: (key: string) => boolean;
	ordering: Record<string, string[] | undefined>;
	topLevelLimit: DrawerTopLevelLimit;
	// The "More" list is expanded.
	showAllTop: boolean;
	customItems: CustomDrawerItem[];
	selectedItem: string;
};

export type DrawerMenuModel = {
	orderedTopItems: DrawerTopItem[];
	visibleTopItems: DrawerTopItem[];
	hiddenTopCount: number;
	parents: DrawerParentOption[];
	// The top-level section that holds the selection (a custom top-level item
	// stands in as one with no children); the first item when nothing matches.
	selectedTopItem: DrawerTopItem | undefined;
	// Whose children the second level shows; undefined draws no second level.
	currentParentId: string | undefined;
	breadcrumbs: DrawerParentOption[];
	subItems: DrawerSubItem[];
	subSections: DrawerSubSection[];
};

const ordered = <T extends { id: string }>(items: T[], saved: string[] | undefined): T[] =>
	applyDrawerOrdering(
		items.map((item) => item.id),
		saved
	)
		.map((id) => items.find((item) => item.id === id))
		.filter((item): item is T => !!item);

export const drawerMenuModel = (inputs: DrawerMenuInputs): DrawerMenuModel => {
	const { loggedIn, isAdmin, isPublished, ordering, topLevelLimit, showAllTop, customItems, selectedItem } = inputs;
	const orderedTopItems = ordered(filterDrawerTopItems(drawerMenuItems, loggedIn, isAdmin, isPublished), ordering?.toplevel);
	const limited = typeof topLevelLimit === 'number';
	const visibleTopItems = !limited || showAllTop ? orderedTopItems : orderedTopItems.slice(0, topLevelLimit);
	const hiddenTopCount = limited ? Math.max(0, orderedTopItems.length - topLevelLimit) : 0;

	const parents = drawerParentOptions(customItems, loggedIn, isAdmin, isPublished);
	const root = drawerAncestorPath(selectedItem, parents)[0]?.id;
	const custom = customItems.find((item) => item.id === root && !item.parentId);
	const selectedTopItem = orderedTopItems.find((item) => item.id === root) || (custom ? { id: custom.id, label: custom.title, icon: custom.emoji, to: custom.url, children: [] } : orderedTopItems[0]);
	const currentParentId = parents.some((parent) => parent.id === selectedItem) ? selectedItem : selectedTopItem?.id;
	const breadcrumbs = drawerAncestorPath(currentParentId, parents);

	const children = filterDrawerItemsByAuth(drawerBuiltinNodes().find(({ item }) => item.id === currentParentId)?.item.children || [], loggedIn, isAdmin, isPublished);
	const subItems = currentParentId ? ordered(children, ordering?.[currentParentId]) : children;

	return { orderedTopItems, visibleTopItems, hiddenTopCount, parents, selectedTopItem, currentParentId, breadcrumbs, subItems, subSections: buildDrawerSubSections(subItems) };
};

/** The "More (3)" / "Less" toggle's text. */
export const drawerMoreLabel = (showAllTop: boolean, hiddenTopCount: number): string => (showAllTop ? 'Less' : `More (${hiddenTopCount})`);

/** A section's key: its group name, or `__ungrouped__`. */
export const drawerSectionKey = (group: string | null): string => group ?? '__ungrouped__';

/** The collapsed-groups key of one named group under the selected section. */
export const drawerGroupKey = (selectedTopId: string | undefined, group: string): string => `${selectedTopId}:${group}`;

// ── links ──────────────────────────────────────────────────────────────────

/** Where a second-level row links. Mode items switch the mode for the Thing
 * path on screen instead of opening the mode prefix as a Thing path; the
 * active non-view mode toggles back to view. */
export const drawerSubItemHref = (item: DrawerSubItem, onThingRoute: boolean, pathname: string): string | undefined => {
	if (!item.mode) return item.to;
	const currentMode = onThingRoute ? parseThingMode(pathname) : null;
	const thingPath = onThingRoute ? parseThingPath(pathname) : ROOT_THING_PATH;
	return buildThingModeUrl(item.mode === currentMode && item.mode !== 'view' ? 'view' : item.mode, thingPath);
};

/** Whether a second-level row is the page on screen. */
export const drawerSubItemActive = (item: DrawerSubItem, onThingRoute: boolean, pathname: string): boolean =>
	item.mode ? onThingRoute && parseThingMode(pathname) === item.mode : !!item.to && item.to === pathname;

// ── following the route ────────────────────────────────────────────────────

const routeMatchesItem = (item: DrawerTopItem | undefined, pathname: string): boolean => {
	if (!item) return false;
	if (item.to === pathname || drawerBuiltinNodes([item]).some(({ item: child }) => child.to === pathname)) return true;
	const prefixes = [item.to, ...drawerBuiltinNodes([item]).map(({ item: child }) => child.to)].filter((to): to is string => !!to && to !== '/');
	return prefixes.some((prefix) => pathname.startsWith(prefix));
};

/** The top-level item the drawer should select for this route, or null to keep
 * the current selection. Routes can live under several top-level items (e.g.
 * /branding under home and branding): a selection that already holds the route
 * wins over a first-match scan, and a selected custom item is never replaced. */
export const drawerRouteSelection = (pathname: string, model: Pick<DrawerMenuModel, 'orderedTopItems' | 'parents'>, customItems: CustomDrawerItem[], selectedItem: string): string | null => {
	const { orderedTopItems, parents } = model;
	if (customItems.some((item) => item.id === selectedItem && parents.some((parent) => parent.id === item.id))) return null;
	const selectedRoot = drawerAncestorPath(selectedItem, parents)[0]?.id;
	if (routeMatchesItem(orderedTopItems.find((item) => item.id === selectedRoot), pathname)) return null;
	const exact = orderedTopItems.find((item) => item.to === pathname || drawerBuiltinNodes([item]).some(({ item: child }) => child.to === pathname));
	const match =
		exact ||
		orderedTopItems.find((item) => [item.to, ...drawerBuiltinNodes([item]).map(({ item: child }) => child.to)].filter((to): to is string => !!to && to !== '/').some((prefix) => pathname.startsWith(prefix)));
	return match && match.id !== selectedItem ? match.id : null;
};

// ── saved order after a drag ───────────────────────────────────────────────

/** The top-level order to save: the dragged visible rows, then the rows "More" hides. */
export const drawerTopOrder = (orderedTopItems: DrawerTopItem[], visibleIds: string[]): string[] => [
	...visibleIds,
	...orderedTopItems.map((item) => item.id).filter((id) => !visibleIds.includes(id))
];

/** The second-level order to save after the rows of one section moved. */
export const drawerSectionItemsOrder = (subSections: DrawerSubSection[], group: string | null, ids: string[]): string[] =>
	subSections.flatMap((section) => (section.group === group ? ids : section.items.map((item) => item.id)));

/** The second-level order to save after whole sections moved: section order is
 * the flat item order (sections group by first appearance). */
export const drawerSectionsOrder = (subSections: DrawerSubSection[], keys: string[]): string[] => {
	const byKey = new Map(subSections.map((section) => [drawerSectionKey(section.group), section]));
	return keys.flatMap((key) => byKey.get(key)?.items.map((item) => item.id) || []);
};

/** True when `next` is exactly a reordering of `current`. */
export const isSameIdSet = (current: string[], next: unknown): next is string[] =>
	Array.isArray(next) && next.length === current.length && next.every((id) => typeof id === 'string') && new Set(next).size === next.length && next.every((id) => current.includes(id as string));

/** The footer account link: the viewer's profile, or Log in for a visitor. A
 * temporary viewer's link still opens the profile, labelled as the way to claim it. */
export const drawerAccountLink = (user: PresentableUserIdentity | null | undefined): { label: string; href: string } =>
	user ? { label: user.temporary ? LOGIN_TO_CLAIM_LABEL : getUserDisplayName(user), href: '/profile' } : { label: 'Log in', href: '/login' };
