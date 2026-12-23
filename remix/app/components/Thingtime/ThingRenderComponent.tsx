import React from 'react';
import { ContentExecutionBoundary } from '../Builder/ContentExecutionHold';
import { Box, Text } from '@chakra-ui/react';
import { useRouteLoaderData } from 'react-router';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useCharacterScope } from '../Characters/CharacterScope';
import { useDataPlane } from '~/hooks/useDataPlane';
import { loadedRenderComponent, readRenderComponent, type LoadedRenderComponent } from './renderComponentCache';
import { RenderComponentDisplay } from './RenderComponentDisplay';
import { renderComponentDeclaration, referencedRenderComponent, renderComponentReadOptions } from './renderComponentCore';

/** The Component a Thing declares as its renderer: embedded, or read through
 * the Things API for exactly this viewer, account, origin and data plane. */
export function useRenderComponent(thing: unknown) {
  const api = useApi();
  const apiRef = React.useRef(api); apiRef.current = api;
  const actor = useCurrentUser();
  const character = useCharacterScope();
  const root = useRouteLoaderData('root') as { user?: { id?: string } } | undefined;
  const plane = useDataPlane();
  const declaration = renderComponentDeclaration(thing);
  const reference = declaration?.kind === 'reference' ? declaration.id : null;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const viewer = JSON.stringify([origin, root?.user?.id, actor?.id, character?.id, plane]);
  const [loaded, setLoaded] = React.useState<(LoadedRenderComponent & { viewer: string; reference: string }) | null>(null);
  React.useEffect(() => {
    if (!reference) return;
    let disposed = false;
    const settle = (result: LoadedRenderComponent) => { if (!disposed) setLoaded({ ...result, viewer, reference }); };
    // Shared by every card, so no single card may abort it. A card that comes
    // back into view reads again, once for all cards (`since`): a revoked or
    // edited Component must not stay on screen.
    const read = (since = 0) => {
      readRenderComponent(viewer, reference, async () => {
        const result = await apiRef.current.v1.things.get({ id: reference }, renderComponentReadOptions({ actor: actor?.id, character: character?.id, plane, origin }, new AbortController().signal));
        return { component: referencedRenderComponent(result?.thing, reference), executionHeld: result?.thing?.executionHeld === true };
      }, since).then(settle, () => settle({ component: null, executionHeld: false }));
    };
    read();
    const focus = (event: Event) => read(event.timeStamp);
    const visible = (event: Event) => { if (document.visibilityState === 'visible') read(event.timeStamp); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', visible);
    return () => {
      disposed = true;
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [viewer, reference, plane, actor?.id, character?.id, origin]);
  const current = loaded?.viewer === viewer && loaded.reference === reference ? loaded : loadedRenderComponent(viewer, reference);
  const component = declaration?.kind === 'embedded' ? declaration.component : current?.component;
  return { component: component || null, loading: !!reference && !current, executionHeld: declaration?.kind === 'reference' && current?.executionHeld === true };
}

/** The frame a display-only Component is drawn in: held content stays inert,
 * and its clicks and submits do not reach the card around it. */
export function RenderComponentFrame({ executionHeld, children }: { executionHeld?: boolean; children: React.ReactNode }) {
  return <ContentExecutionBoundary held={executionHeld}>
    <Box display="flow-root" minW={0} w="100%" overflowWrap="anywhere" onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); event.stopPropagation(); }}>
      {children}
    </Box>
  </ContentExecutionBoundary>;
}

export function ThingRenderComponent({ thing }: { thing: unknown }) {
  const { component, loading, executionHeld: componentHeld } = useRenderComponent(thing);
  if (!component) return <Text role="status" fontSize="sm" color="var(--tt-muted)">{loading ? 'Opening render Component…' : 'This render Component is unavailable or invalid. Open the data view to inspect this Thing.'}</Text>;
  // Keep the server envelope alongside the extracted crystal. Display-only
  // rendering must inherit holds from both the data and its saved Component.
  const executionHeld = (!!thing && typeof thing === 'object' && (thing as { executionHeld?: unknown }).executionHeld === true) || componentHeld;
  return <RenderComponentFrame executionHeld={executionHeld}><RenderComponentDisplay component={component} thing={thing} /></RenderComponentFrame>;
}
