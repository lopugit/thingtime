import React from 'react';
import { Box } from '@chakra-ui/react';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { PageActionSurface } from '../Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { loadWebpageClient } from '../Builder/useWebpage';
import { useDrawerHoverPreview, type DrawerPreviewPosition } from '../Nav/Drawer/DrawerTrigger';
import { drawerWidthCss, useDrawer, useDrawerLiveWidth, useIsMobileViewport } from '../Nav/Drawer/useDrawer';
import { navVariantPageKey, type BuilderNavVariant } from '../Nav/navVariant';
import { ShellTrustContext, useShellCommand } from './shellContext';
import { applyShellInsets, isDrawerToggleInput, isShellCommandInput, measureShellInsets, writeShellInsetCache } from './shellInsets';
import { acceptResolvedNav, defaultNavDocument, navDocumentCacheKey, readNavDocumentCache, writeNavDocumentCache, type ShellNavDocument } from './shellNavDocument';

// The app-shell navbar: a Builder page drawn in one fixed, viewport-sized
// layer that lets clicks through. Loaded lazily, so the classic navbar costs
// nothing extra. The layer follows the drawer exactly as Nav.tsx does.

// Every wrapper between this layer and the authored root (block frames, the
// execution fieldset, the Component's data-live box, the tt-style container
// and any container blocks of a saved page) fills the layer, draws nothing and
// lets clicks through; the authored bars turn pointer events back on. The
// tt-style wrapper stays a block: it is the size container the rules query.
// Scoped to this layer, so ordinary pages are untouched.
const AUTHORED = '[class*="ttn-"]';
const FILL_LAYER = { height: '100%', minHeight: 0, minWidth: 0, margin: 0, padding: 0, border: 0, background: 'none', pointerEvents: 'none' };
const LAYER_SX = {
	'html.thingtime-native-webview &': { isolation: 'isolate', position: 'fixed', top: 'var(--thingtime-safe-area-top, 0px)' },
	// Any element that holds the authored root, at any depth.
	[`& .ttShellNavSurface *:has(${AUTHORED}):not(${AUTHORED}):not(${AUTHORED} *)`]: FILL_LAYER,
	// The known wrappers, kept as a separate rule so a browser without :has()
	// still applies it (an unknown selector would drop the whole list).
	[`& .ttShellNavSurface > *:not(${AUTHORED}), & fieldset[data-tt-execution-held]:not(${AUTHORED} *), & [data-live]:not(${AUTHORED} *), & [data-tt-style]:not(${AUTHORED} *)`]: FILL_LAYER
};

const REFRESH_ON_FOCUS_AFTER_MS = 15_000;

/** The viewer's saved navbar page, painted from cache and refreshed in the
 * background; the code-defined navbar until (and unless) one exists. */
const useNavDocument = (variant: BuilderNavVariant): ShellNavDocument => {
	const user = useCurrentUser();
	const viewerId = user && !user.temporary ? user.id : null;
	const dataPlane = useDataPlane() || 'home';
	const pageKey = navVariantPageKey(variant);
	const cacheKey = viewerId ? navDocumentCacheKey(viewerId, dataPlane, variant) : null;
	const fallback = React.useMemo(() => defaultNavDocument(variant), [variant]);
	const [loaded, setLoaded] = React.useState<{ key: string | null; document: ShellNavDocument | null }>(() => ({ key: cacheKey, document: cacheKey ? readNavDocumentCache(cacheKey) : null }));
	// A new viewer or data plane paints its own cached copy at once; another
	// viewer's page never shows.
	const saved = loaded.key === cacheKey ? loaded.document : cacheKey ? readNavDocumentCache(cacheKey) : null;

	React.useEffect(() => {
		if (!cacheKey || !viewerId) return;
		let generation = 0;
		let controller: AbortController | null = null;
		let lastAt = 0;
		const refresh = async () => {
			controller?.abort();
			const request = (controller = new AbortController());
			const mine = ++generation;
			lastAt = Date.now();
			const result = await loadWebpageClient({ kind: 'id', id: pageKey }, request.signal);
			if (mine !== generation || request.signal.aborted) return;
			// An outage keeps the cached copy; only a definite answer replaces it.
			if (result.status === 'error') return;
			const accepted = result.status === 'ready' ? acceptResolvedNav(result.data, viewerId, pageKey) : null;
			writeNavDocumentCache(cacheKey, accepted);
			setLoaded({ key: cacheKey, document: accepted });
		};
		void refresh();
		const onSaved = (event: Event) => {
			const key = (event as CustomEvent<{ pageKey?: string | null }>).detail?.pageKey;
			if (!key || key === pageKey) void refresh();
		};
		const onFocus = () => {
			if (Date.now() - lastAt > REFRESH_ON_FOCUS_AFTER_MS) void refresh();
		};
		window.addEventListener('thingtime:webpage-saved', onSaved);
		window.addEventListener('focus', onFocus);
		return () => {
			generation += 1;
			controller?.abort();
			window.removeEventListener('thingtime:webpage-saved', onSaved);
			window.removeEventListener('focus', onFocus);
		};
	}, [cacheKey, viewerId, pageKey]);

	return saved || fallback;
};

const isShown = (element: Element) => {
	const rect = element.getBoundingClientRect();
	return rect.width > 0 && rect.height > 0;
};

/** Measures the authored inset regions and whether the navbar shows its own
 * drawer control, and publishes both on the document root. */
const useShellLayerMeasure = (layer: React.RefObject<HTMLDivElement | null>, variant: BuilderNavVariant) => {
	React.useLayoutEffect(() => {
		const element = layer.current;
		if (!element) return;
		const root = document.documentElement;
		let frame = 0;
		const observed = new Set<Element>();
		const resize = new ResizeObserver(() => schedule());
		const measure = () => {
			const regions = Array.from(element.querySelectorAll('[data-user-shell-inset]'));
			for (const region of regions) {
				if (!observed.has(region)) {
					observed.add(region);
					resize.observe(region);
				}
			}
			const rects = (side: string) => regions.filter((region) => region.getAttribute('data-user-shell-inset') === side).map((region) => region.getBoundingClientRect());
			const box = element.getBoundingClientRect();
			const insets = measureShellInsets({ top: box.top, bottom: window.innerHeight }, rects('top'), rects('bottom'));
			const drawerControl = Array.from(element.querySelectorAll('[data-tt-action-inputs]')).some(
				(control) => isDrawerToggleInput(control.getAttribute('data-tt-action-inputs')) && isShown(control)
			);
			applyShellInsets(root, insets);
			root.classList.toggle('tt-shell-drawer-control', drawerControl);
			writeShellInsetCache(variant, { ...insets, drawerControl });
		};
		const schedule = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(measure);
		};
		measure();
		resize.observe(element);
		const mutations = new MutationObserver(schedule);
		mutations.observe(element, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-user-shell-inset'] });
		window.addEventListener('resize', schedule);
		return () => {
			cancelAnimationFrame(frame);
			resize.disconnect();
			mutations.disconnect();
			window.removeEventListener('resize', schedule);
		};
	}, [layer, variant]);
};

/** The authored control that sent an event, when it runs the shell command `name`. */
const commandControl = (layer: HTMLElement | null, target: EventTarget | null, name: string): HTMLElement | null => {
	const control = target instanceof Element ? target.closest<HTMLElement>('[data-tt-action-inputs]') : null;
	return control && layer?.contains(control) && isShellCommandInput(control.getAttribute('data-tt-action-inputs'), name) ? control : null;
};

/** The drawer preview under the bar that holds the control, at the control's
 * left edge and kept on screen; as the floating trigger's opens under the nav.
 * shortcut: always opens downwards, so a desktop drawer control in a bottom bar
 * would need an upward placement. */
const previewPosition = (control: HTMLElement): DrawerPreviewPosition => {
	const bar = control.closest('[data-user-shell-inset]') || control;
	const left = Math.max(10, Math.min(control.getBoundingClientRect().left, window.innerWidth - 310));
	return { top: `${Math.round(bar.getBoundingClientRect().bottom + 9)}px`, left: `${Math.round(left)}px` };
};

export default function ShellNavHost({ variant }: { variant: BuilderNavVariant }) {
	const navDocument = useNavDocument(variant);
	const { loading, open, direction } = useDrawer();
	const { width: drawerWidth, resizing } = useDrawerLiveWidth();
	const isMobile = useIsMobileViewport();
	const layer = React.useRef<HTMLDivElement>(null);
	useShellLayerMeasure(layer, variant);
	const command = useShellCommand();
	const preview = useDrawerHoverPreview();

	// The floating drawer button is hidden behind the navbar's own drawer
	// control, so that control previews the drawer on hover instead.
	const onMouseOver = (event: React.MouseEvent) => {
		const control = commandControl(layer.current, event.target, 'drawer.toggle');
		if (control && control !== commandControl(layer.current, event.relatedTarget, 'drawer.toggle')) preview.enter(previewPosition(control));
	};
	const onMouseOut = (event: React.MouseEvent) => {
		const control = commandControl(layer.current, event.target, 'drawer.toggle');
		if (control && control !== commandControl(layer.current, event.relatedTarget, 'drawer.toggle')) preview.leave();
	};
	const onClickCapture = (event: React.MouseEvent) => {
		if (commandControl(layer.current, event.target, 'drawer.toggle')) preview.dismiss();
	};
	// As the classic logo: ArrowDown on the page menu button opens the menu;
	// the open menu then takes arrow keys into its items.
	const onKeyDown = (event: React.KeyboardEvent) => {
		if (event.key !== 'ArrowDown' || !command) return;
		const control = commandControl(layer.current, event.target, 'page-menu.toggle');
		if (!control || control.getAttribute('aria-haspopup') !== 'menu' || control.getAttribute('aria-expanded') === 'true') return;
		event.preventDefault();
		command({ op: 'command', name: 'page-menu.toggle' }, control);
	};

	const drawerCssWidth = drawerWidthCss(drawerWidth);
	const desktopOpen = !isMobile && open;
	const mobileOpen = isMobile && open;

	return (
		<>
			<Box
				ref={layer}
				className="ttShellNav"
				data-nav-variant={variant}
				data-nav-page={navDocument.pageId || undefined}
				position="fixed"
				zIndex={9999}
				top="var(--thingtime-safe-area-top, 0px)"
				bottom={0}
				right={direction === 'right' && desktopOpen ? drawerCssWidth : 0}
				left={direction === 'left' && desktopOpen ? drawerCssWidth : 0}
				transform={mobileOpen ? (direction === 'left' ? `translateX(${drawerCssWidth})` : `translateX(calc(-1 * ${drawerCssWidth}))`) : 'none'}
				transition={loading || resizing ? 'none' : 'left 0.28s ease-out, right 0.28s ease-out, transform 0.28s ease-out'}
				pointerEvents="none"
				sx={LAYER_SX}
				onMouseOver={onMouseOver}
				onMouseOut={onMouseOut}
				onClickCapture={onClickCapture}
				onKeyDown={onKeyDown}
			>
				{/* The code-defined navbar and the viewer's own saved page may change preferences. */}
				<ShellTrustContext.Provider value={true}>
					<PageActionSurface actionEnabled className="ttShellNavSurface" height="100%" minHeight={0} pointerEvents="none">
						<WebpageBlocksRenderer blocks={navDocument.blocks} componentsByRef={navDocument.componentsByRef} interactive chrome={null} bare />
					</PageActionSurface>
				</ShellTrustContext.Provider>
			</Box>
			{/* Outside the layer, whose fill rules would reach the drawer's own blocks. */}
			{preview.popup}
		</>
	);
}
