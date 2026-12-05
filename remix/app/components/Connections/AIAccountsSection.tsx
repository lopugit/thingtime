import React from 'react';
import { Box } from '@chakra-ui/react';
import { SettingsSection } from '../Settings/SettingsSection';
import { ChatGPTPlanSettings } from '../Settings/ChatGPTPlanSettings';
import { AIVaultAccounts } from './AIVaultAccounts';

/** One place in the Connections library for AI accounts. Each provider keeps its
 * canonical credential store and flow: Claude, Grok and Gemini accounts use the
 * Secure Vault through one provider-configurable implementation, and ChatGPT
 * plan accounts use the existing ChatGPT plan runtime. Every body is an
 * individually editable block document. The section and each provider group
 * start collapsed; nothing is fetched until the section is first opened, and a
 * group's cards mount when that group is first opened. */
export function AIAccountsSection({ scopeKey, isCurrent, iconsEnabled = false }: { scopeKey: string; isCurrent: () => boolean; iconsEnabled?: boolean }) {
  const [opened, setOpened] = React.useState(false);
  const [planOpened, setPlanOpened] = React.useState(false);
  return <Box id="ai-accounts" minW={0}>
    <SettingsSection eyebrow="AI accounts · Claude, ChatGPT, Grok and Gemini"
      description="Save several accounts per AI provider and choose between them in Lopu. Grok and Gemini use API keys here; a Gemini API grant with your Google account and a ChatGPT identity can be added under Named auth connections."
      onToggle={open => { if (open) setOpened(true); }}>
      <AIVaultAccounts scopeKey={scopeKey} isCurrent={isCurrent} active={opened} iconsEnabled={iconsEnabled} />
      <Box id="ai-accounts-chatgpt" minW={0}>
        <SettingsSection eyebrow="ChatGPT plan" summary="Sign in through the Thingtime desktop app or a self-hosted runtime"
          onToggle={open => { if (open) setPlanOpened(true); }}>
          {planOpened ? <ChatGPTPlanSettings /> : null}
        </SettingsSection>
      </Box>
    </SettingsSection>
  </Box>;
}
