import React from 'react';
import { Box, Button, Flex, Switch, Text } from '@chakra-ui/react';

import { ALL_SUITES } from '~/schemas/appSuites/index';
import { materializeSuite } from '~/schemas/behaviourSuites';
import { suitePageRevision } from '~/schemas/suitePageRevision';
import { APP_REGIONS, type AppRegionKey } from '~/schemas/thingtimeApp/appLayout';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '../Lopu/useLopu';
import { setShowMyShellData, useShellPageMemory } from '../Shell/shellPageMemory';
import { installSuiteOnServer, suiteKeyOfPage } from './installSuite';
import type { UseWebpageDraft } from './useWebpage';

// The Builder's page section for a viewer's own copy of an installed app page:
// reset it to the built-in version, a passive note when the built-in page has
// changed since the copy was made, and, for pages drawn from the app shell's
// Thing page or profile scope, a switch between example data and the viewer's.

const WASH = 'var(--tt-wash, rgba(22, 22, 26, 0.04))';
const MUTED = 'var(--tt-muted, #6f6f7b)';
const SHELL_PAGE_DATA = /\bshell\.(thing|profile)\b/;

type Origin = { suiteKey: string; suiteTitle: string; pageKey: string; revision: string | null };

const readThing = async (id: string, signal: AbortSignal): Promise<Record<string, any> | null> => {
	const response = await fetch(`/api/v1/things?ids=${encodeURIComponent(JSON.stringify([id]))}`, { credentials: 'same-origin', cache: 'no-store', signal });
	const data = await response.json().catch(() => null);
	return response.ok && Array.isArray(data?.things) ? data.things[0] || null : null;
};

export function SuitePageControls({ draft }: { draft: UseWebpageDraft }) {
	const page = draft.resolved?.source === 'user' ? draft.resolved.page : null;
	const viewer = useCurrentUser();
	const lopu = useLopu();
	const memory = useShellPageMemory(viewer?.id);

	// Which installed app page this copy is, and the built-in page's current revision.
	const suiteKey = suiteKeyOfPage(page?.crystal);
	const crystalPageKey = page?.crystal?.pageKey;
	const origin = React.useMemo<Origin | null>(() => {
		const suite = suiteKey ? ALL_SUITES.find((entry) => entry.key === suiteKey) : null;
		if (!suite || typeof crystalPageKey !== 'string') return null;
		const bundle = materializeSuite(suite, 'own');
		const builtIn = bundle.pages.find((entry) => entry.pageKey === crystalPageKey);
		return builtIn ? { suiteKey: suite.key, suiteTitle: suite.title, pageKey: builtIn.key, revision: suitePageRevision(bundle, builtIn.key) } : null;
	}, [suiteKey, crystalPageKey]);

	// The revision this copy was made from, kept in its app's metadata; unknown for older copies.
	const pageId = page?.id;
	const [baseline, setBaseline] = React.useState<{ pageId: string; revision: string | null } | null>(null);
	const [supported, setSupported] = React.useState(false);
	const [reloads, setReloads] = React.useState(0);
	React.useEffect(() => {
		if (!pageId || !origin) return;
		const controller = new AbortController();
		void (async () => {
			try {
				await requireThingtimeCapability('api.webpages-suites-install', '1.8.0');
				if (controller.signal.aborted) return;
				setSupported(true);
				const thing = await readThing(pageId, controller.signal);
				const folder = typeof thing?.folderId === 'string' ? await readThing(thing.folderId, controller.signal) : null;
				const metadata = folder?.crystal?.metadata;
				const revision = metadata?.suiteKey === origin.suiteKey ? metadata?.builtinRevisions?.[origin.pageKey] : null;
				if (!controller.signal.aborted) setBaseline({ pageId, revision: typeof revision === 'string' ? revision : null });
			} catch {
				// An older origin, or the copy cannot be read: no reset, no note.
			}
		})();
		return () => controller.abort();
	}, [pageId, origin, reloads]);

	const [confirming, setConfirming] = React.useState(false);
	const [resetting, setResetting] = React.useState(false);
	const reset = async () => {
		if (!origin || resetting) return;
		setResetting(true);
		try {
			await installSuiteOnServer(origin.suiteKey, { pages: [origin.pageKey] });
			setConfirming(false);
			lopu({ title: 'Page reset ✨', description: `Your copy now matches the built-in ${origin.suiteTitle} page.`, status: 'success' });
			draft.refresh();
			setReloads((count) => count + 1);
		} catch {
			lopu({ title: 'Could not reset this page', description: 'Nothing was changed. Try again in a moment.', status: 'error' });
		} finally {
			setResetting(false);
		}
	};

	const usesShellData = React.useMemo(() => {
		try {
			return SHELL_PAGE_DATA.test(JSON.stringify([draft.blocks, draft.componentsByRef]));
		} catch {
			return false;
		}
	}, [draft.blocks, draft.componentsByRef]);

	if (!page || (!origin && !usesShellData)) return null;
	const known = baseline?.pageId === pageId ? baseline.revision : null;
	const newer = !!(origin?.revision && known && known !== origin.revision);
	const hasMine = !!(memory.pages.thing || memory.pages.profile);

	return (
		<Flex direction="column" gap={2} data-testid="builder-suite-page">
			{origin && supported ? (
				<>
					<Text color={MUTED} fontSize="11px">
						Your copy of the {origin.suiteTitle} app’s page.
					</Text>
					{draft.repaired?.length ? (
						<Box role="status" bg={WASH} borderRadius="8px" px={2} py={2} data-testid="builder-suite-page-repaired">
							<Text fontSize="12px">
								Added since your copy was made: {draft.repaired.map((key) => APP_REGIONS[key as AppRegionKey] || key).join(', ')}. They sit where the built-in layout has them; Save to keep them in your copy.
							</Text>
						</Box>
					) : null}
					{newer && !confirming ? (
						<Box role="status" bg={WASH} borderRadius="8px" px={2} py={2}>
							<Text fontSize="12px">A newer built-in version of this page is available.</Text>
							<Button mt={2} size="xs" variant="outline" isDisabled={draft.dirty} onClick={() => setConfirming(true)}>
								Use the new version
							</Button>
						</Box>
					) : null}
					{confirming ? (
						<Box bg={WASH} borderRadius="8px" px={2} py={2}>
							<Text fontSize="12px">Replace your copy of this page with the built-in version? Your changes to it are lost.</Text>
							<Flex mt={2} gap={2}>
								<Button size="xs" colorScheme="red" isLoading={resetting} loadingText="Resetting" onClick={() => void reset()} data-testid="builder-suite-page-reset-confirm">
									Reset
								</Button>
								<Button size="xs" variant="ghost" isDisabled={resetting} onClick={() => setConfirming(false)}>
									Cancel
								</Button>
							</Flex>
						</Box>
					) : (
						<Button alignSelf="flex-start" size="xs" variant="outline" isDisabled={draft.dirty} title={draft.dirty ? 'Save or discard your changes first' : undefined} onClick={() => setConfirming(true)} data-testid="builder-suite-page-reset">
							Reset to default
						</Button>
					)}
				</>
			) : null}
			{usesShellData ? (
				<Flex direction="column" gap={1}>
					<Flex as="label" alignItems="center" gap={2} fontSize="12px" cursor="pointer">
						<Switch size="sm" isChecked={memory.showMine} onChange={(event) => setShowMyShellData(event.target.checked)} />
						Show my data on the canvas
					</Flex>
					<Text color={MUTED} fontSize="11px">
						{memory.showMine && !hasMine
							? 'Open a Thing or a profile in Builder Thingtime in this tab, then come back. Until then the canvas shows the example.'
							: 'Shows the last Thing and profile you opened in this tab in place of the example. Nothing is saved.'}
					</Text>
				</Flex>
			) : null}
		</Flex>
	);
}
