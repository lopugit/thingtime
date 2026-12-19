import React from 'react';
import { Box, Flex, Link as ChakraLink, Text } from '@chakra-ui/react';
import { Link } from 'react-router';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { isBuilderApp, type ThingsThing } from '~/components/Things/thingsCore';
import { builderAppEntryPointId, builderAppLaunchHref } from './builderAppNavigation';
import { releasedBuilderApps, releasedCapabilityForPage, type ReleasedBuilderApp } from './releasedBuilderApps';
import { useBuilderAccountOrigin } from './ReleasedBuilderCapability';

type PublicAppThing = ThingsThing & { author?: { id?: string }; acl?: string[] };

function isDefaultPublication(app: ReleasedBuilderApp, thing: PublicAppThing) {
	return thing.id === app.folderId && thing.author?.id === app.publisherId &&
		thing.acl?.includes('tt:all') && isBuilderApp(thing) &&
		thing.crystal?.metadata?.installByDefault === true && builderAppEntryPointId(thing) === app.pageId;
}

/** Default installation is an active launch in the app collection. It never
 * copies public Things into every account or grants a Node permission. */
export function DefaultBuilderApps() {
	const origin = useBuilderAccountOrigin();
	const user = useCurrentUser();
	const plane = useDataPlane();
	return origin ? <AppList key={JSON.stringify([origin, user?.id, plane])} origin={origin} /> : null;
}

function AppList({ origin }: { origin: string }) {
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const [apps, setApps] = React.useState<PublicAppThing[]>([]);
	React.useEffect(() => {
		const controller = new AbortController();
		const read = (id: string) => apiRef.current.v1.things.get({ id }, { signal: controller.signal });
		void Promise.allSettled(releasedBuilderApps.filter(app => app.origin === origin).map(async app => {
			const result = await read(app.folderId);
			if (!result?.ok || !result.thing || !isDefaultPublication(app, result.thing)) return null;
			const page = await read(app.pageId);
			return page?.ok && releasedCapabilityForPage(page.thing, origin) === app.capability ? result.thing : null;
		})).then(results => {
			if (!controller.signal.aborted) setApps(results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []));
		});
		return () => controller.abort();
	}, [origin]);
	if (!apps.length) return null;
	return <Box as="section" aria-label="Included Builder apps" maxWidth="1200px" marginX="auto" width="100%" paddingX={4} paddingY={3}>
		<Text as="h2" fontSize="sm" fontWeight="700" marginBottom={2}>Included apps</Text>
		<Flex gap={2} wrap="wrap">
			{apps.map(app => {
				const href = builderAppLaunchHref(app);
				return href && <ChakraLink as={Link} key={app.id} to={href} background="var(--tt-surface-alt, #f5f5f7)" color="var(--tt-ink, #16161a)" borderRadius="var(--tt-radius-sm, 8px)" paddingX={3} paddingY={2}>
					{app.crystal?.name}
				</ChakraLink>;
			})}
		</Flex>
	</Box>;
}
