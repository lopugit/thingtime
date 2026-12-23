/** The real quiet-surfaces design-system stories outside the app shell; synthetic page, real components and recipes. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { Badge, Button, Input, Select, Textarea } from '@chakra-ui/react';
import { ChakraWrapper } from '../app/Providers/Chakra/ChakraWrapper';
import { SettingsSection } from '../app/components/Settings/SettingsSection';
import { quietEntries } from '../app/routes/docs/design-system/entries/quiet';
import { getBuiltinTheme, themeToCssVars } from '../app/theme/tokens';

// ?theme=Midnight paints a built-in theme's --tt-* vars, the way ThemeHost does on <html>.
const themeName = new URLSearchParams(location.search).get('theme');
if (themeName) {
 for (const [name, value] of Object.entries(themeToCssVars(getBuiltinTheme(themeName)))) document.documentElement.style.setProperty(name, value);
 document.documentElement.dataset.theme = themeName;
}

// The app-wide half of the system: plain Chakra controls and a native <details>
// with no local styling, so the check measures what the shared theme gives every screen.
function ThemeSample() {
 return <section data-testid="quiet-theme" style={{ display: 'grid', gap: 16, marginBlock: 32, maxWidth: 420 }}>
  <h2>Shared theme</h2>
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
   <Button data-sample="solid">Add a password</Button>
   <Button data-sample="outline" variant="outline">Set up</Button>
   <Button data-sample="ghost" variant="ghost">Keep my access</Button>
   <Button data-sample="ghost-red" variant="ghost" colorScheme="red">Leave vault</Button>
   <Button data-sample="solid-red" colorScheme="red">Leave vault</Button>
  </div>
  <Input data-sample="input" placeholder="Search" aria-label="Search" />
  <Textarea data-sample="textarea" placeholder="Notes" aria-label="Notes" />
  <Select data-sample="select" aria-label="Sort"><option>Newest</option><option>Name</option></Select>
  <div><Badge data-sample="badge" variant="outline">Shared</Badge></div>
  <details data-sample="details"><summary>People and groups</summary><p>Alice, Bob</p></details>
  <div data-sample="settings">
   <SettingsSection eyebrow="Notifications" description="Email and push">First body</SettingsSection>
   <SettingsSection eyebrow="Privacy" description="Who can see you">Second body</SettingsSection>
  </div>
 </section>;
}

function Fixture() {
 return <main style={{ maxWidth: 1040, margin: '0 auto', padding: 16, background: 'var(--tt-page-bg, #ffffff)', color: 'var(--tt-ink, #16161a)' }}>
  <h1>Quiet surfaces fixture</h1>
  {quietEntries.map(entry => <section key={entry.slug} data-entry={entry.slug} style={{ display: 'grid', gap: 24, marginBlock: 32 }}>
   <h2>{entry.title}</h2>
   {entry.stories.map(story => { const Story = story.render; return <article key={story.id} style={{ display: 'grid', gap: 12, minWidth: 0 }}>
    <h3>{story.title}</h3>
    <div data-testid={`design-system-story-${story.id}`} style={{ padding: 16, minWidth: 0, background: 'var(--tt-surface, #fafafb)', borderRadius: 12 }}><Story /></div>
   </article>; })}
  </section>)}
  <ThemeSample />
  <footer>End of fixture</footer>
 </main>;
}
// The app's own router kind: the customised field rows read the signed-in viewer from the root route.
const router = createMemoryRouter([{ id: 'root', path: '/', element: <ChakraWrapper><Fixture /></ChakraWrapper> }]);
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
