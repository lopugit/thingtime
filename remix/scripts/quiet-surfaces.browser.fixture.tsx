/** The real quiet-surfaces design-system stories outside the app shell; synthetic page, real components and recipes. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraWrapper } from '../app/Providers/Chakra/ChakraWrapper';
import { quietEntries } from '../app/routes/docs/design-system/entries/quiet';
import { getBuiltinTheme, themeToCssVars } from '../app/theme/tokens';

// ?theme=Midnight paints a built-in theme's --tt-* vars, the way ThemeHost does on <html>.
const themeName = new URLSearchParams(location.search).get('theme');
if (themeName) {
 for (const [name, value] of Object.entries(themeToCssVars(getBuiltinTheme(themeName)))) document.documentElement.style.setProperty(name, value);
 document.documentElement.dataset.theme = themeName;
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
  <footer>End of fixture</footer>
 </main>;
}
createRoot(document.getElementById('root')!).render(<ChakraWrapper><Fixture /></ChakraWrapper>);
