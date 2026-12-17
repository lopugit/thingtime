import React from 'react';
import { Box } from '@chakra-ui/react';

import { MarketingPublicationStatus } from '~/components/Marketing/MarketingPublicationStatus';
import { useCurrentPageBuilder } from '../Builder/CurrentPageBuilder';
import { PageActionSurface } from '../Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { useLopuStreamingActivity } from '../Lopu/LopuActivityBadge';
import { useLopu } from '../Lopu/useLopu';
import { useMessengerUnreadText } from '../Messenger/MessengerNotifications';
import { CustomDrawerItems } from '../Nav/Drawer/CustomDrawerItems';
import { UserAvatarCircle } from '../Nav/Drawer/DrawerContent';
import { EditorDrawerSection } from '../Nav/Drawer/EditorDrawerSection';
import { useDrawer } from '../Nav/Drawer/useDrawer';
import { useDrawerMenu, type DrawerVariant } from '../Nav/Drawer/useDrawerMenu';
import { runShellCommand, type ShellCommandHandlers } from './shellCommands';
import { ShellCommandContext, ShellDrawerScopeContext, ShellSlotContext, ShellTrustContext, type ShellCommandRunner, type ShellSlots } from './shellContext';
import { buildShellDrawerScope, drawerGroupToggleKey, drawerOpenItemTarget, drawerReorderInput } from './shellDrawerScope';
import { DRAWER_PAGE_KEY, defaultDrawerDocument, drawerDocumentCacheKey } from './shellNavDocument';
import { useShellDocument } from './useShellDocument';

// The Builder drawer body: a Builder page (the code-defined drawer Component,
// or the viewer's own saved page thingtime-drawer) drawn inside the native
// panel or hover popup, which keep their own chrome. Loaded lazily by
// Nav/Drawer/DrawerBody.tsx in Builder Thingtime only.
//
// The body gets three things from here, for its own subtree only:
//   • `shell.drawer`, from the same menu model the native body draws;
//   • a command runner that handles the drawer commands for this surface
//     (panel or popup decide how a click dismisses) and passes the rest on;
//   • the slots that stay native: status, the viewer's own items, the Things
//     editor section and the account picture.

// Every wrapper between this host and the authored root (block frames, the
// execution fieldset, the Component's data-live box, the tt-style container
// and any container blocks of a saved page) fills it as a column, so the
// authored scroll area scrolls in the panel and shrinks in the popup.
const AUTHORED = '[class*="ttd-"]';
const FILL = { display: 'flex', flexDirection: 'column', flex: '1 1 auto', height: '100%', minHeight: 0, minWidth: 0, margin: 0, padding: 0, border: 0 };
const HOST_SX = {
	// Any element that holds the authored root, at any depth.
	[`& *:has(${AUTHORED}):not(${AUTHORED}):not(${AUTHORED} *)`]: FILL,
	// The known wrappers, kept separate so a browser without :has() still applies it.
	[`& .ttShellDrawerSurface, & .ttShellDrawerSurface > *:not(${AUTHORED}), & fieldset[data-tt-execution-held]:not(${AUTHORED} *), & [data-live]:not(${AUTHORED} *), & [data-tt-style]:not(${AUTHORED} *)`]: FILL,
	// A fieldset lays its children out in an inner box that never shrinks below
	// their height, so in the hover popup (a max-height, no fixed height) the
	// footer was pushed out of view. Without a box of its own its child takes
	// its place in the column; it still holds its controls while an Action runs.
	[`& fieldset[data-tt-execution-held]:not(${AUTHORED}):not(${AUTHORED} *)`]: { display: 'contents' },
	// The floating drawer button is hidden while the navbar draws its own drawer
	// control (Shell/ShellNavHost.tsx), so nothing covers the header then.
	'html.tt-shell-drawer-control &': { '--tt-drawer-head-inset': '0px' }
};

export default function ShellDrawerHost({ variant, onNavigate }: { variant: DrawerVariant; onNavigate?: () => void }) {
	const fallback = React.useMemo(() => defaultDrawerDocument(), []);
	const drawerDocument = useShellDocument(DRAWER_PAGE_KEY, drawerDocumentCacheKey, fallback);
	const { open, direction } = useDrawer();
	const menu = useDrawerMenu(variant, onNavigate);
	const { model, user, pathname, onThingRoute, identity, publicationsState, showAllTop, collapsedGroups, openChildren, dismissAfterNavigate } = menu;
	const pageBuilder = useCurrentPageBuilder();
	const lopuBusy = useLopuStreamingActivity();
	const messagesBadge = useMessengerUnreadText();
	const lopu = useLopu();
	const outerRun = React.useContext(ShellCommandContext);
	const outerSlots = React.useContext(ShellSlotContext);

	const scope = React.useMemo(
		() =>
			buildShellDrawerScope(model, {
				variant,
				open,
				direction,
				showAllTop,
				collapsedGroups,
				pathname,
				onThingRoute,
				user: user || null,
				messagesBadge,
				lopuBusy,
				pageBuilder: { enabled: pageBuilder.enabled, active: pageBuilder.active }
			}),
		[model, variant, open, direction, showAllTop, collapsedGroups, pathname, onThingRoute, user, messagesBadge, lopuBusy, pageBuilder.enabled, pageBuilder.active]
	);

	const { currentParentId, selectedTopItem } = model;
	const preview = variant === 'popup';
	const slots = React.useMemo<ShellSlots>(
		() => ({
			...outerSlots,
			'drawer-status': (
				<Box paddingX={5}>
					<MarketingPublicationStatus state={publicationsState} retry={() => void publicationsState.refresh({ force: true })} />
				</Box>
			),
			'drawer-custom-top': <CustomDrawerItems preview={preview} onNavigate={onNavigate} onOpenChildren={openChildren} />,
			'drawer-custom-level': currentParentId ? <CustomDrawerItems key={`${identity}:${currentParentId}`} parentId={currentParentId} preview={preview} onNavigate={onNavigate} onOpenChildren={openChildren} /> : undefined,
			// The Things editor section shows with the Things menu, as in the native drawer.
			'drawer-editor': selectedTopItem?.id === 'things' ? <EditorDrawerSection onNavigate={dismissAfterNavigate} /> : undefined,
			'account-avatar': <UserAvatarCircle />
		}),
		[outerSlots, publicationsState, preview, onNavigate, openChildren, currentParentId, identity, selectedTopItem?.id, dismissAfterNavigate]
	);

	// The drawer commands for this surface, calling what the native body's
	// handlers call. Every other command goes to the app shell's runner.
	const handlers: ShellCommandHandlers = {
		'drawer.open-item': ({ input }) => {
			const target = drawerOpenItemTarget(model, input.id);
			if (target?.kind === 'top') menu.onTopItemClick(target.item);
			else if (target) menu.onSubItemClick(target.item);
		},
		'drawer.select': ({ input }) => {
			if (typeof input.id === 'string') openChildren(input.id);
		},
		'drawer.group.toggle': ({ input }) => {
			const key = drawerGroupToggleKey(model, input.key);
			if (key) menu.toggleGroupCollapsed(key);
		},
		'drawer.more.toggle': () => menu.setShowAllTop((previous) => !previous),
		'drawer.reorder': ({ input }) => {
			const order = drawerReorderInput(model, input);
			if (order?.list === 'top') menu.onTopReorder(order.ids);
			else if (order?.list === 'sections') menu.onGroupSectionReorder(order.ids);
			else if (order?.list === 'items') menu.onSubSectionReorder(order.group, order.ids);
		},
		'settings.open': () => menu.openSettingsModal(),
		'account.open': () => menu.onAccountRowClick(),
		'page-builder.toggle': () => {
			// As CurrentPageBuilderToggle: the panel only, and only where it is drawn.
			if (preview || !pageBuilder.enabled) return;
			pageBuilder.toggle();
			dismissAfterNavigate();
		},
		// Inside the drawer, search and the brand follow the drawer's own rules.
		'search.open': () => menu.onSearchClick(),
		'home.open': () => menu.onBrandClick()
	};
	const latestRef = React.useRef({ handlers, outerRun, lopu });
	latestRef.current = { handlers, outerRun, lopu };

	const run = React.useCallback<ShellCommandRunner>((input, origin, trusted) => {
		const current = latestRef.current;
		const name = input.name;
		if (current.outerRun && !(typeof name === 'string' && Object.prototype.hasOwnProperty.call(current.handlers, name))) {
			current.outerRun(input, origin, trusted);
			return;
		}
		runShellCommand(input, origin, { handlers: current.handlers, setPreference: () => {}, trusted: false, notify: (notice) => current.lopu({ ...notice }) });
	}, []);

	return (
		<Box
			className="ttShellDrawer"
			data-variant={variant}
			data-drawer-page={drawerDocument.pageId || undefined}
			display="flex"
			flexDirection="column"
			flex="1 1 auto"
			height={preview ? 'auto' : '100%'}
			minHeight={0}
			width="100%"
			// As the native header: room for the floating drawer button over a left
			// panel's corner (the template adds its own 16px).
			sx={{ '--tt-drawer-head-inset': variant === 'panel' && direction === 'left' ? 'calc(var(--thingtime-electron-titlebar-left-inset, 0px) + 36px)' : '0px', ...HOST_SX }}
		>
			{/* The code-defined drawer and the viewer's own saved page are trusted like the navbar. */}
			<ShellTrustContext.Provider value={true}>
				<ShellCommandContext.Provider value={run}>
					<ShellSlotContext.Provider value={slots}>
						<ShellDrawerScopeContext.Provider value={scope}>
							<PageActionSurface actionEnabled className="ttShellDrawerSurface">
								<WebpageBlocksRenderer blocks={drawerDocument.blocks} componentsByRef={drawerDocument.componentsByRef} interactive chrome={null} bare />
							</PageActionSurface>
						</ShellDrawerScopeContext.Provider>
					</ShellSlotContext.Provider>
				</ShellCommandContext.Provider>
			</ShellTrustContext.Provider>
		</Box>
	);
}
