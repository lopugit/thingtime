import { dailyMetric, embeddedApp, type publicBoard } from '../Builder/appParticipation';
import { Participation } from '../Builder/Participation';
import { ComponentInstanceIdentity } from '../Builder/componentInstanceIdentity';
import { useDataPlane } from '~/hooks/useDataPlane';
import { thingPresentationData } from '../Thingtime/renderComponentDeclaration';
import React from 'react';
import { Box, Text } from '@chakra-ui/react';
import { ThingView } from '~/components/Thingtime/ThingView';
import { LiveTemplate, useComponentArgValues, useThingSource } from '~/components/Builder/liveComponent';
import { DrawnContent } from '~/components/Actions/drawn';
import { WebpageRuntimeProvider, useStableWebpageRuntime } from '~/components/Builder/webpageRuntime';
import { WebpageBlocksRenderer } from '~/components/Builder/WebpageBlocksRenderer';
import { useWebpageDraft } from '~/components/Builder/useWebpage';
import { useActionRunConfirm } from '~/components/Actions/ActionRunConfirm';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import type { ThingsThing } from '~/components/Things/thingsCore';

function LinkedComponent({ thing }: { thing: ThingsThing }) {
  const { argValues } = useComponentArgValues(thing.crystal, null);
  // An attached reference never smuggles a source action that runs on mount.
  const { scope } = useThingSource({ source: null, cacheId: thing.id, argValues, interactive: true });
  const { confirm, dialog } = useActionRunConfirm({ enabled: true });
  return <>{thing.crystal.render ? <LiveTemplate render={thing.crystal.render} scope={{ ...argValues, ...scope }} interactive confirm={confirm} /> : <ThingView subjectId={thing.id} thing={thing.crystal} />}{dialog}</>;
}
function EmbeddedApp({ thing, definition }: { thing: ThingsThing; definition: Record<string, unknown> }) {
  const metric = dailyMetric(thing.crystal.metadata?.dailyMetric);
  const { argValues } = useComponentArgValues(definition, null);
  const [board, display] = React.useState<Partial<ReturnType<typeof publicBoard>>>();
  const gesture = React.useRef(false);
  const { confirm, dialog } = useActionRunConfirm({ enabled: true });
  return <ComponentInstanceIdentity.Provider value={thing.id}>
    <Box onClickCapture={event => {
      if (event.isTrusted && (event.target as Element).closest?.('button[data-tt-action="$ui"]')) gesture.current = true;
    }}>
      <LiveTemplate render={definition.render} interactive confirm={confirm}
        scope={{ ...argValues, ...board }}
        localPanel={metric?.panelKey}
        localFooter={metric ? (values, close) => <Participation
          createdAt={thing.createdAt} requested={metric.dayKey ? values[metric.dayKey] : undefined}
          open={!metric.panelKey || values[metric.panelKey] === true} light={!!metric.lightKey && values[metric.lightKey] === true} close={close} app={thing.id} metric={metric} gesture={gesture}
          finished={values[metric.completed] === true} value={values[metric.value]} display={display} /> : undefined} />
    </Box>
    {dialog}
  </ComponentInstanceIdentity.Provider>;
}

function LinkedPage({ thing }: { thing: ThingsThing }) {
  const target = React.useMemo(() => ({ kind: 'id' as const, id: thing.id }), [thing.id]);
  // Viewing an attachment must not make it Lopu's active builder target.
  const page = useWebpageDraft(target, { editable: false });
  const runtime = useStableWebpageRuntime();
  return page.resolved ? <DrawnContent root={page.resolved.page?.id ?? null} documents={page.drawn} needsSave={page.needsSave} refresh={page.refresh} reload={runtime.refresh}><WebpageBlocksRenderer blocks={page.blocks} componentsByRef={page.componentsByRef} interactive /></DrawnContent> : <Text fontSize="sm" color="var(--tt-muted)">{page.loading ? 'Opening page…' : 'Open this page to view its content.'}</Text>;
}
export function PostInteractiveThing({ thing, compact, bare }: { thing: ThingsThing; compact?: boolean; bare?: boolean }) {
  const user = useCurrentUser();
  const plane = useDataPlane();
  const app = embeddedApp(thing);
  const owner = !!user?.id && thing.author?.id === user.id;
  const component = thing.thingtime.includes('component');
  const webpage = thing.thingtime.includes('webpage');
  if (thing.appData) return <ThingView plain thing={thing.crystal} />;
  if (app && !thing.executionHeld) return <WebpageRuntimeProvider key={JSON.stringify([user?.id, plane, thing.id, thing.updatedAt])}
    pageId={thing.id} pageKey={null} suiteKey={null} source={owner ? 'user' : 'system'} shared={!owner} drawn={{ updatedAt: thing.updatedAt }}>
    <EmbeddedApp thing={thing} definition={app} />
  </WebpageRuntimeProvider>;
  if (!component && !webpage) return <ThingView subjectId={thing.id} thing={thingPresentationData(thing.crystal)} compact={compact} bare={bare} />;
  // Reuse the canonical runtime: visitors execute only the shared read-only
  // composition, and owner mutations still go through the action confirmation.
  return <WebpageRuntimeProvider key={`${user?.id || 'anonymous'}:${thing.id}`} pageId={thing.id} pageKey={typeof thing.crystal.pageKey === 'string' ? thing.crystal.pageKey : null} suiteKey={null} source={owner ? 'user' : 'system'} shared={!owner} drawn={{ updatedAt: thing.updatedAt }}>
    <Box minW={0}>{component ? <LinkedComponent thing={thing} /> : <LinkedPage thing={thing} />}</Box>
  </WebpageRuntimeProvider>;
}
