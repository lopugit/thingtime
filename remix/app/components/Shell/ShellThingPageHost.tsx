import React from 'react';
import { createPortal } from 'react-dom';
import { Box } from '@chakra-ui/react';

import { PageActionSurface } from '../Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { useLopu } from '../Lopu/useLopu';
import { runShellCommand, type ShellCommandHandlers } from './shellCommands';
import { ShellCommandContext, ShellSlotContext, ShellThingScopeContext, ShellTrustContext, THING_PAGE_SLOT_NAMES, type ShellCommandRunner, type ShellSlots } from './shellContext';
import { THING_PAGE_KEY, defaultThingPageDocument, thingPageDocumentCacheKey } from './shellNavDocument';
import type { ShellThingScope } from './shellScope';
import { useShellDocument } from './useShellDocument';

// The Builder Thing page: a Builder page (the code-defined Thing page
// Component, or the viewer's own saved page thingtime-thing) drawn in place of
// the native layout of routes/thing.tsx, which keeps loading, caching and
// permissions. Loaded lazily by that route in Builder Thingtime only.
//
// The page gets, for its own subtree only, `shell.thing` and a command runner
// for the Thing page commands. The native parts (menu, panels, preview, data,
// comments) are portalled into the page's slots from outside its trusted
// action surface: they keep the native page's context, so a previewed
// Component's controls never run with this page's trust, and their clicks
// never reach its command handler.

export type ThingPageSlotName = (typeof THING_PAGE_SLOT_NAMES)[number];

export type ThingPageCommands = {
	copy: () => void;
	retry: () => void;
	toggleView: (view: 'preview' | 'data') => void;
	go: (to: 'back' | 'page' | 'post') => void;
};

// The execution fieldset sizes to its content by default; let long content wrap.
const HOST_SX = { '& fieldset[data-tt-execution-held]': { minWidth: 0, margin: 0, padding: 0, border: 0 } };

export default function ShellThingPageHost({ scope, parts, commands }: { scope: ShellThingScope; parts: Partial<Record<ThingPageSlotName, React.ReactNode>>; commands: ThingPageCommands }) {
	const fallback = React.useMemo(() => defaultThingPageDocument(), []);
	const pageDocument = useShellDocument(THING_PAGE_KEY, thingPageDocumentCacheKey, fallback);
	const lopu = useLopu();
	const outerRun = React.useContext(ShellCommandContext);
	const outerSlots = React.useContext(ShellSlotContext);

	// Each slot draws an empty anchor; the part is portalled into it below.
	// shortcut: one anchor per slot name; a saved page that repeats a slot shows the part once.
	const [anchors, setAnchors] = React.useState<Partial<Record<ThingPageSlotName, HTMLElement>>>({});
	const anchorNodes = React.useMemo(
		() =>
			Object.fromEntries(
				THING_PAGE_SLOT_NAMES.map((name) => [
					name,
					<span
						key={name}
						style={{ display: 'contents' }}
						ref={(element) => {
							setAnchors((previous) => (previous[name] === (element ?? undefined) ? previous : { ...previous, [name]: element ?? undefined }));
						}}
					/>
				])
			) as Record<ThingPageSlotName, React.ReactNode>,
		[]
	);
	const slots = React.useMemo<ShellSlots>(() => ({ ...outerSlots, ...anchorNodes }), [outerSlots, anchorNodes]);

	const handlers: ShellCommandHandlers = {
		'thing.copy': () => commands.copy(),
		'thing.retry': () => commands.retry(),
		'thing.view.toggle': ({ input }) => {
			if (input.view === 'preview' || input.view === 'data') commands.toggleView(input.view);
		},
		'thing.go': ({ input }) => {
			if (input.to === 'back' || input.to === 'page' || input.to === 'post') commands.go(input.to);
		}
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
		<>
			<Box className="ttShellThingPage" data-thing-page={pageDocument.pageId || undefined} width="100%" minW={0} sx={HOST_SX}>
				{/* The code-defined page and the viewer's own saved page are trusted like the navbar. */}
				<ShellTrustContext.Provider value={true}>
					<ShellCommandContext.Provider value={run}>
						<ShellSlotContext.Provider value={slots}>
							<ShellThingScopeContext.Provider value={scope}>
								<PageActionSurface actionEnabled>
									<WebpageBlocksRenderer blocks={pageDocument.blocks} componentsByRef={pageDocument.componentsByRef} interactive chrome={null} bare />
								</PageActionSurface>
							</ShellThingScopeContext.Provider>
						</ShellSlotContext.Provider>
					</ShellCommandContext.Provider>
				</ShellTrustContext.Provider>
			</Box>
			{THING_PAGE_SLOT_NAMES.map((name) => {
				const anchor = anchors[name];
				const part = parts[name];
				return anchor && part !== null && part !== undefined && part !== false ? <React.Fragment key={name}>{createPortal(part, anchor)}</React.Fragment> : null;
			})}
		</>
	);
}
