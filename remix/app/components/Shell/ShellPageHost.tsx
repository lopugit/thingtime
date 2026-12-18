import React from 'react';
import { createPortal } from 'react-dom';
import { Box } from '@chakra-ui/react';

import { PageActionSurface } from '../Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { useLopu } from '../Lopu/useLopu';
import { runShellCommand, type ShellCommandHandlers } from './shellCommands';
import { PROFILE_PAGE_SLOT_NAMES, ShellCommandContext, ShellPageScopeContext, ShellSlotContext, ShellTrustContext, THING_PAGE_SLOT_NAMES, THINGS_PAGE_SLOT_NAMES, type ShellCommandRunner, type ShellPageScope, type ShellSlots } from './shellContext';
import { PROFILE_PAGE_KEY, THINGS_PAGE_KEY, THING_PAGE_KEY, defaultProfilePageDocument, defaultThingPageDocument, defaultThingsPageDocument, profilePageDocumentCacheKey, thingPageDocumentCacheKey, thingsPageDocumentCacheKey } from './shellNavDocument';
import { rememberShellPage } from './shellPageMemory';
import { useShellDocument } from './useShellDocument';
import { useCurrentUser } from '~/hooks/useCurrentUser';

// A Builder page drawn in place of a native page's layout (the Thing page in
// routes/thing.tsx, the profile in Profile/ProfilePage.tsx, the Things library
// in Things/ThingsPage.tsx): the code-defined
// Component, or the viewer's own saved page for that key. The native page
// keeps loading, caching and permissions, and loads this host lazily in
// Builder Thingtime only.
//
// The page gets, for its own subtree only, its `shell.<page>` scope and a
// command runner for its commands. The native parts are portalled into the
// page's slots from outside its trusted action surface: they keep the native
// page's context, so a previewed Component's controls never run with this
// page's trust, and their clicks never reach its command handler.

// Each page: its host class, saved page key, cache key, built-in page and slots.
const PAGES = {
	thing: { className: 'ttShellThingPage', pageKey: THING_PAGE_KEY, cacheKeyFor: thingPageDocumentCacheKey, fallback: defaultThingPageDocument, slotNames: THING_PAGE_SLOT_NAMES },
	profile: { className: 'ttShellProfilePage', pageKey: PROFILE_PAGE_KEY, cacheKeyFor: profilePageDocumentCacheKey, fallback: defaultProfilePageDocument, slotNames: PROFILE_PAGE_SLOT_NAMES },
	things: { className: 'ttShellThingsPage', pageKey: THINGS_PAGE_KEY, cacheKeyFor: thingsPageDocumentCacheKey, fallback: defaultThingsPageDocument, slotNames: THINGS_PAGE_SLOT_NAMES }
} as const;

export type ShellPageName = keyof typeof PAGES;

export type ShellPageHostProps = {
	page: ShellPageName;
	scope: ShellPageScope;
	parts: Partial<Record<string, React.ReactNode>>;
	// Each handler validates its own input; unknown commands go to the app shell.
	handlers: ShellCommandHandlers;
};

// The execution fieldset sizes to its content by default; let long content wrap.
const HOST_SX = { '& fieldset[data-tt-execution-held]': { minWidth: 0, margin: 0, padding: 0, border: 0 } };

export default function ShellPageHost({ page, scope, parts, handlers }: ShellPageHostProps) {
	const { className, pageKey, cacheKeyFor, fallback, slotNames } = PAGES[page];
	const fallbackDocument = React.useMemo(() => fallback(), [fallback]);
	const pageDocument = useShellDocument(pageKey, cacheKeyFor, fallbackDocument);
	const lopu = useLopu();
	const outerRun = React.useContext(ShellCommandContext);
	const outerSlots = React.useContext(ShellSlotContext);

	// Each slot draws an empty anchor; the part is portalled into it below.
	// shortcut: one anchor per slot name; a saved page that repeats a slot shows the part once.
	const [anchors, setAnchors] = React.useState<Partial<Record<string, HTMLElement>>>({});
	const anchorNodes = React.useMemo(
		() =>
			Object.fromEntries(
				slotNames.map((name) => [
					name,
					<span
						key={name}
						style={{ display: 'contents' }}
						ref={(element) => {
							setAnchors((previous) => (previous[name] === (element ?? undefined) ? previous : { ...previous, [name]: element ?? undefined }));
						}}
					/>
				])
			),
		[slotNames]
	);
	const slots = React.useMemo<ShellSlots>(() => ({ ...outerSlots, ...anchorNodes }), [outerSlots, anchorNodes]);

	const latestRef = React.useRef({ handlers, outerRun, lopu });
	latestRef.current = { handlers, outerRun, lopu };

	// The Builder canvas can show this page's data in place of its example.
	const viewerId = useCurrentUser()?.id;
	React.useEffect(() => {
		if (viewerId) rememberShellPage(viewerId, scope);
	});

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
		<>
			<Box className={className} data-shell-page={pageDocument.pageId || undefined} width="100%" minW={0} sx={HOST_SX}>
				{/* The code-defined page and the viewer's own saved page are trusted like the navbar. */}
				<ShellTrustContext.Provider value={true}>
					<ShellCommandContext.Provider value={run}>
						<ShellSlotContext.Provider value={slots}>
							<ShellPageScopeContext.Provider value={scope}>
								<PageActionSurface actionEnabled>
									<WebpageBlocksRenderer blocks={pageDocument.blocks} componentsByRef={pageDocument.componentsByRef} interactive chrome={null} bare />
								</PageActionSurface>
							</ShellPageScopeContext.Provider>
						</ShellSlotContext.Provider>
					</ShellCommandContext.Provider>
				</ShellTrustContext.Provider>
			</Box>
			{slotNames.map((name) => {
				const anchor = anchors[name];
				const part = parts[name];
				return anchor && part !== null && part !== undefined && part !== false ? <React.Fragment key={name}>{createPortal(part, anchor)}</React.Fragment> : null;
			})}
		</>
	);
}
