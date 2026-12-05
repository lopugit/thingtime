import React from 'react';
import { Box } from '@chakra-ui/react';
import { SettingsSection } from '../Settings/SettingsSection';
import { ChatGPTPlanSettings } from '../Settings/ChatGPTPlanSettings';
import { ClaudeAccounts } from './ClaudeAccounts';

/** One place in the Connections library for AI accounts. Each provider keeps its
 * canonical credential store and flow: Claude accounts use the Secure Vault, and
 * ChatGPT plan accounts use the existing ChatGPT plan runtime. Both bodies are
 * individually editable block documents. Collapsed by default; nothing is
 * fetched until the section is first opened. */
export function AIAccountsSection({ scopeKey, isCurrent }: { scopeKey: string; isCurrent: () => boolean }) {
  const [opened, setOpened] = React.useState(false);
  return <Box id="ai-accounts" minW={0}>
    <SettingsSection eyebrow="AI accounts · Claude and ChatGPT"
      description="Save several Claude and ChatGPT accounts and choose between them in Lopu. ChatGPT plan sign-in runs in the Thingtime desktop app or a self-hosted runtime; a ChatGPT identity without plan usage can be added under Named auth connections."
      onToggle={open => { if (open) setOpened(true); }}>
      {opened ? <>
        <ClaudeAccounts scopeKey={scopeKey} isCurrent={isCurrent} />
        <Box borderTop="1px solid var(--tt-border, #ececef)" paddingTop={4} minW={0}>
          <ChatGPTPlanSettings />
        </Box>
      </> : null}
    </SettingsSection>
  </Box>;
}
