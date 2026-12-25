import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { templateToBlocks } from '../app/components/Builder/templateBlocks';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';

// Actions run only from content that says what was drawn.
const drawn = { documents: {} };

// Synthetic, account-independent page for item state that a $ui step with
// `item` and `persist` remembers. Driven by scripts/test-builder-item-state-ui.mjs.
// The address says what this visit loads:
//   ?stops=a,b,c   the stops the Action answers with (default s1 to s6)
//   &whole=1       the Action says the list is complete (listComplete)
//   &fail=1        the Action fails, as when the device is offline
//   &viewer=u2     another account
//   &page=other    another page
//   &expanded=1    the list as Builder blocks instead of one Component
const params = new URLSearchParams(location.search);
const page = params.get('page') || 'page';
const titles: Record<string, string> = { s1: 'Fern garden', s2: 'Harbour path', s3: 'Clock tower', s4: 'Glass bridge', s5: 'Old library', s6: 'Night market' };
const stops = (params.get('stops') ?? 's1,s2,s3,s4,s5,s6').split(',').filter(Boolean).map((id) => ({ id, title: titles[id] || id, note: 'Meet at the gate. Bring water and a hat.' }));
const answer = params.has('fail') ? { status: 'error', error: 'Offline' } : { status: 'ok', result: { stops, ...(params.has('whole') ? { listComplete: true } : {}) } };
const fixture = {
	loads: 0, commits: 0, rolls: {} as Record<string, string[]>,
	api: { v1: { actions: { run: async () => { fixture.loads++; return answer; } } } }
};
(window as any).itemStateFixture = fixture;

const fold = (extra: Record<string, unknown> = {}) => ({ op: 'toggle', key: 'folded', item: '{itemKey}', persist: 'local', ...extra });
const button = (label: unknown, className: string, inputs: Record<string, unknown>) => ({
	tag: 'button', props: { type: 'button', className, style: { minHeight: 36, padding: '0 12px', border: '1px solid #c9c9d2', borderRadius: 8, background: '#fff' } }, ttAction: '$ui', ttActionInputs: inputs, children: [label]
});
const isFolded = (then: unknown, otherwise: unknown) => ({ ttIf: { arg: 'itemState.folded', then, else: otherwise } });
const card = {
	tag: 'article', props: { className: 'stop', 'data-user-id': '{item.id}', style: { border: '1px solid #dcdce3', borderRadius: 12, padding: 12, background: '#fff' } }, children: [
		{ tag: 'div', props: { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } }, children: [{ tag: 'strong', children: ['{item.title}'] }, button(isFolded('Unfold', 'Fold'), 'fold', fold())] },
		isFolded('', { tag: 'p', props: { className: 'note', style: { margin: '8px 0' } }, children: ['{item.note}'] }),
		isFolded('', { tag: 'div', props: { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } }, children: [
			button('Star, this visit only', 'star', { op: 'toggle', key: 'starred', item: '{itemKey}' }), button('Forget', 'forget', { op: 'set', key: 'folded', value: false, item: '{itemKey}', persist: false })
		] }),
		{ ttIf: { arg: 'itemState.starred', then: { tag: 'small', props: { className: 'starred' }, children: ['Starred'] } } },
		// A row rolls again exactly when it is drawn again.
		{ tag: 'small', props: { className: 'roll', hidden: true }, children: [{ ttExpr: ['randomInt', 1, 1000000000] }] }
	]
};
const list = {
	tag: 'section', props: { className: 'list', style: { display: 'grid', gap: 10, padding: 12 } }, children: [
		{ ttEach: { arg: 'result.stops', search: { valueArg: 'query.q', paths: ['title'] }, max: 4, pageArg: 'query.pg', empty: { tag: 'p', props: { className: 'none' }, children: ['No stops'] }, node: card } }
	]
};
const controls = { tag: 'nav', props: { style: { display: 'flex', gap: 8, padding: 12 } }, children: [
	button('Next page', 'next', { op: 'set', scope: 'page', key: 'pg', value: '2' }), button('First page', 'first', { op: 'set', scope: 'page', key: 'pg', value: '' }),
	button('Only "night"', 'filter', { op: 'set', scope: 'page', key: 'q', value: 'night' }), button('All', 'all', { op: 'set', scope: 'page', key: 'q', value: '' })
] };
// Two lists on the page with the same item keys.
const component = (id: string, extra: Record<string, unknown> = {}) => ({ id: `${id}-block`, type: 'component', component: id, ...extra });
const source = { action: 'list-stops' };
let ids = 0;
const blocks = params.has('expanded')
	? [{ id: 'grid', type: 'container', direction: 'column', source: { ...source, passive: true }, children: templateToBlocks(list, (kind) => `${kind}-${++ids}`) }]
	: [component('controls'), component('stops', { source }), component('again', { source })];
const crystals: Record<string, unknown> = { controls, stops: list, again: list };
const componentsByRef = Object.fromEntries(Object.entries(crystals).map(([id, render]) => [id, { id, crystal: { name: id, render } }]));

const root = document.getElementById('root')!;
// Every number a row ever showed, from the first draw on.
new MutationObserver(() => {
	for (const roll of document.querySelectorAll('.roll')) {
		const id = roll.closest('.stop')!.getAttribute('data-user-id')!;
		const seen = (fixture.rolls[id] ??= []);
		if (roll.closest('.list') === document.querySelector('.list') && seen.at(-1) !== roll.textContent) seen.push(roll.textContent!);
	}
}).observe(root, { subtree: true, childList: true, characterData: true });

const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
	<ChakraProvider>
		<React.Profiler id="page" onRender={() => { fixture.commits++; }}>
			<WebpageRuntimeProvider pageId={page} pageKey={null} suiteKey={null} source="user" drawn={drawn}>
				<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks as any} componentsByRef={componentsByRef as any} interactive /></PageActionSurface>
			</WebpageRuntimeProvider>
		</React.Profiler>
	</ChakraProvider>
) }], { initialEntries: [`/p/${page}`] });
createRoot(root).render(<RouterProvider router={router} />);
