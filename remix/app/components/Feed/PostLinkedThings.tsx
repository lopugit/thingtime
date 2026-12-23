import { useCurrentUser } from '~/hooks/useCurrentUser';
import { PersistedThingMenu } from '../Thingtime/ContextMenu/PersistedThingMenu';
import { PostInteractiveThing } from './PostInteractiveThing';
import React from 'react';
import { Box, Flex, Text } from '@chakra-ui/react';
import { Link } from 'react-router';
import { ThingView } from '~/components/Thingtime/ThingView';
import type { PollRenderPollContext } from '~/components/Kinds';
import { thingDisplayName, thingOpenHref } from '~/components/Things/thingsCore';
import { postThingDraft, postThingReferences } from './postThingReferences';
import type { PublicPost } from './feedTypes';
import type { PostThingFrame } from './postDesign';

// Bare frame: the title row lies over the Thing and shows only while it has
// keyboard focus or its menu is open, so nothing shifts and nothing is lost.
export const BARE_TITLE_ROW_SX = {
  position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1, background: 'var(--tt-card, #fff)',
  '&:not(:focus-within):not(:has([aria-expanded="true"]))': { clipPath: 'inset(50%)', pointerEvents: 'none' }
} as const;

export function PostLinkedThings({ value, linkedThings, compact, poll, subjectId, frame }: { frame?: PostThingFrame; subjectId?: string; value: unknown; linkedThings?: PublicPost['linkedThings']; compact?: boolean; poll?: PollRenderPollContext }) {
  const user = useCurrentUser();
  const references = postThingReferences(value);
  if (!references.length) return <ThingView subjectId={subjectId} thing={value} compact={compact} poll={poll} />;
  const byId = new Map((linkedThings || []).map(entry => [entry.id, entry]));
  const draft = postThingDraft(value);
  const bare = frame === 'bare';
  return <Flex direction="column" gap={3} minW={0}>
    {draft && <ThingView thing={draft} compact={compact} />}
    {references.map(reference => {
      const thing = byId.get(reference.id)?.thing;
      return <Box key={`${reference.id}:${reference.mode}`} data-tt-thing-frame={bare ? 'bare' : undefined} position={bare ? 'relative' : undefined} background={bare ? undefined : 'var(--tt-surface-alt, #f5f5f7)'} borderRadius={bare ? undefined : 'var(--tt-radius-sm, 8px)'} p={bare ? 0 : 3} minW={0} overflow="hidden">
        {thing ? <>
          <Flex gap={2} mb={bare ? 0 : 2} px={bare ? 4 : undefined} py={bare ? 2 : undefined} align="center" sx={bare ? BARE_TITLE_ROW_SX : undefined}><Text as={Link} to={thingOpenHref(thing, 'feed', user?.id)} fontWeight={600} fontSize="sm" overflowWrap="anywhere">{thingDisplayName(thing)}</Text><Text ml="auto" flexShrink={0} fontSize="xs" color="var(--tt-text, #5a5a66)">{reference.mode === 'data' ? 'Data' : 'Interactive'}</Text><PersistedThingMenu id={thing.id} initialThing={thing} label={`${thingDisplayName(thing)} actions`} /></Flex>
          {reference.mode === 'data' ? <ThingView plain={thing.appData} subjectId={thing.id} thing={thing.crystal} initialMode="data" compact={compact} bare={bare} /> : <PostInteractiveThing thing={thing} compact={compact} bare={bare} />}
        </> : <Text p={bare ? 3 : undefined} fontSize="sm" color="var(--tt-text, #5a5a66)">This attached Thing is unavailable or private.</Text>}
      </Box>;
    })}
  </Flex>;
}
