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

export function PostLinkedThings({ value, linkedThings, compact, poll, subjectId }: { subjectId?: string; value: unknown; linkedThings?: PublicPost['linkedThings']; compact?: boolean; poll?: PollRenderPollContext }) {
  const user = useCurrentUser();
  const references = postThingReferences(value);
  if (!references.length) return <ThingView subjectId={subjectId} thing={value} compact={compact} poll={poll} />;
  const byId = new Map((linkedThings || []).map(entry => [entry.id, entry]));
  const draft = postThingDraft(value);
  return <Flex direction="column" gap={3} minW={0}>
    {draft && <ThingView thing={draft} compact={compact} />}
    {references.map(reference => {
      const thing = byId.get(reference.id)?.thing;
      return <Box key={`${reference.id}:${reference.mode}`} background="var(--tt-surface-alt, #f5f5f7)" borderRadius="var(--tt-radius-sm, 8px)" p={3} minW={0} overflow="hidden">
        {thing ? <>
          <Flex gap={2} mb={2} align="center"><Text as={Link} to={thingOpenHref(thing, 'feed', user?.id)} fontWeight={600} fontSize="sm" overflowWrap="anywhere">{thingDisplayName(thing)}</Text><Text ml="auto" flexShrink={0} fontSize="xs" color="var(--tt-text, #5a5a66)">{reference.mode === 'data' ? 'Data' : 'Interactive'}</Text><PersistedThingMenu id={thing.id} initialThing={thing} label={`${thingDisplayName(thing)} actions`} /></Flex>
          {reference.mode === 'data' ? <ThingView plain={thing.appData} subjectId={thing.id} thing={thing.crystal} initialMode="data" compact={compact} /> : <PostInteractiveThing thing={thing} compact={compact} />}
        </> : <Text fontSize="sm" color="var(--tt-text, #5a5a66)">This attached Thing is unavailable or private.</Text>}
      </Box>;
    })}
  </Flex>;
}
