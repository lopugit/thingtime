import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider, useWebpageRuntime } from '../app/components/Builder/webpageRuntime';

// Actions run only from content that says what was drawn.
const drawn = { documents: {} };

// The page side of scripts/check-builder-rerenders.mjs. It mounts one saved
// page in the real renderer and records React renders and DOM mutations.
type Render = { block: string; ms: number };
const { key, blocks, componentsByRef, actionResults } = await (await fetch('/page.json')).json();
const checker = {
	drawn: [] as string[], renders: [] as Render[], reactMs: 0, mutations: [] as string[], missingActions: [] as string[],
	query: {} as Record<string, string>, startedAt: 0, lastAt: 0,
	reset() { Object.assign(checker, { renders: [], reactMs: 0, mutations: [], startedAt: 0 }); },
	// Called by the Profilers that check-builder-rerenders.mjs puts around what each Component draws.
	record(block: string, _phase: string, ms: number) {
		if (!checker.drawn.includes(block)) checker.drawn.push(block);
		checker.renders.push({ block, ms });
		checker.lastAt = performance.now();
	}
};
(window as any).rerenderChecker = checker;

// Saved Actions answer from the file's `actionResults`; every other API call is refused.
const run = async ({ action }: { action: string }) => {
	if (!(action in actionResults) && !checker.missingActions.includes(action)) checker.missingActions.push(action);
	return { status: 'ok', result: actionResults[action] ?? null };
};
const offline = (): any => new Proxy(() => {}, { get: (_target, name) => (name === 'then' ? undefined : offline()), apply: () => Promise.reject(new Error('The re-render checker has no API')) });
(window as any).rerenderCheckerApi = { v1: new Proxy({ actions: { run } }, { get: (target, name) => Reflect.get(target, name) ?? offline() }) };

const PageState = () => { checker.query = useWebpageRuntime().query; return null; };
// An ordinary Builder input bound to the key, first on the page so using it never scrolls.
const probe = { id: 'rerender-probe', type: 'element', tag: 'input', props: { type: 'text', 'aria-label': 'Re-render probe', 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'set', scope: 'page', key } } };

const root = document.getElementById('root')!;
const componentBlocks = new Set<string>();
const collect = (list: any[]) => { for (const block of list) { if (block.type === 'component') componentBlocks.add(block.id); collect(block.children || []); } };
collect(blocks);
new MutationObserver((records) => {
	for (const { target } of records) {
		let host = (target instanceof Element ? target : target.parentElement)?.closest('[data-block-id]');
		if (host?.getAttribute('data-block-id') === probe.id) continue;
		while (host && !componentBlocks.has(host.getAttribute('data-block-id')!)) host = host.parentElement?.closest('[data-block-id]');
		checker.mutations.push(host?.getAttribute('data-block-id') ?? '');
		checker.lastAt = performance.now();
	}
}).observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
window.addEventListener('input', () => { checker.startedAt = checker.lastAt = performance.now(); }, { capture: true });

const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
	<ChakraProvider>
		<React.Profiler id="page" onRender={(_id, _phase, ms) => { checker.reactMs += ms; }}>
			<WebpageRuntimeProvider pageId="page" pageKey={null} suiteKey={null} source="user" drawn={drawn}>
				<PageState />
				<PageActionSurface actionEnabled><WebpageBlocksRenderer seamless blocks={[probe, ...blocks] as any} componentsByRef={componentsByRef} interactive /></PageActionSurface>
			</WebpageRuntimeProvider>
		</React.Profiler>
	</ChakraProvider>
) }], { initialEntries: ['/p/page'] });
createRoot(root).render(<RouterProvider router={router} />);
