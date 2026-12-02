import React from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { CurrentPageBuilderProvider, CurrentPageBuilderToggle, useCurrentPageBuilder } from '../../app/components/Builder/CurrentPageBuilder';

function FixtureControls() {
  const { enabled, setEnabled } = useCurrentPageBuilder();
  return <ChakraProvider resetCSS={false}>
    <label><input data-builder-mode-fixture type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /> Builder mode</label>
    <CurrentPageBuilderToggle />
  </ChakraProvider>;
}

/** Give isolated document fixtures an explicit Builder entry without the app shell. */
export function CurrentPageBuilderFixture({ children }: { children: React.ReactNode }) {
  return <CurrentPageBuilderProvider accountId="builder-fixture">
    <FixtureControls />
    {children}
  </CurrentPageBuilderProvider>;
}
