import { Box } from '@chakra-ui/react';
import { PageShell } from '~/components/Layout/PageShell';
import { AgentRequests } from '~/components/AgentRequests/AgentRequests';

// /agent-requests[?request=<id>] — where an agent-request notification lands.
// Renders its own signed-out state (sign in, then return here). PageShell
// clears the fixed nav so the editable heading block is never hidden under it.
export default function AgentRequestsRoute() {
  return (
    <PageShell width={760} columnProps={{ pt: 4 }}>
      <Box as="main" width="100%" minW={0}>
        <AgentRequests />
      </Box>
    </PageShell>
  );
}
