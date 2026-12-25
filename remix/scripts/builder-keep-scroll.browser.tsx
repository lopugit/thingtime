import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { BuilderEditing } from '../app/components/Builder/NativeComponentControls';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';

// A page with two views, a list of 200 made-up places and a detail, for
// data-tt-keep-scroll. Driven by scripts/test-builder-keep-scroll-ui.mjs.
// ?late=300: the rows come that many ms after the list is drawn. ?virtual: windowed rows.
// ?plain: the list has no name, as before this attribute, for the "before" pictures.

const names = ['Harbour steps', 'Glass pavilion', 'Fern gully', 'Old signal box', 'Paper mill', 'Tidal pool', 'North lookout', 'Clay studio', 'Orchard gate', 'Sundial court'];
const items = Array.from({ length: 200 }, (_, index) => ({ id: `row-${index + 1}`, title: `${index + 1}. ${names[index % names.length]}` }));
const late = Number(new URLSearchParams(location.search).get('late')) || 0;
const virtual = location.search.includes('virtual');
const plain = location.search.includes('plain');

const press = (className: string, label: string, inputs: unknown) => ({ tag: 'button', props: { type: 'button', className }, ttAction: '$ui', ttActionInputs: inputs, children: [label] });
const set = (key: string, value: string) => ({ op: 'set', scope: 'page', key, value });
const row = {
	tag: 'li',
	props: {
		className: 'row', id: '{item.id}', style: { height: '44px', display: 'flex', gap: '8px', alignItems: 'center', boxSizing: 'border-box', padding: '0 16px' },
		'data-tt-reveal': { ttIf: { arg: 'item.id', op: 'eq', valueArg: 'query.picked', then: true, else: false } }
	},
	children: [
		{ tag: 'span', props: { style: { flex: 1 } }, children: ['{item.title}'] },
		press('open', 'Open', set('view', 'detail'))
	]
};
const rows = { ttEach: { arg: 'result.items', ...(virtual ? { virtualize: { estimate: 44, overscan: 400 } } : {}), node: row } };
const list = {
	tag: 'div', children: [
		{
			tag: 'ul',
			// scroll-behavior: a restore must still be instant.
			props: { className: 'list', ...(plain ? {} : { 'data-tt-keep-scroll': 'places-{query.group}' }), style: { height: '60vh', overflowY: 'auto', scrollBehavior: 'smooth', margin: 0, padding: 0, listStyle: 'none' } },
			children: [
				// Stays in sight, so it can be pressed from anywhere in the list.
				{ tag: 'li', props: { style: { position: 'sticky', top: 0, height: '44px', padding: '0 16px', background: 'var(--page)' } }, children: [press('top', 'To the top', { op: 'scroll', target: 'top', behavior: 'auto' })] },
				late ? { ttIf: { arg: 'query.rows', op: 'eq', value: 'here', then: rows } } : rows
			]
		},
		...(late ? [{ tag: 'tt-effect', props: { on: 'interval', intervalMs: late, times: 1, run: set('rows', 'here') } }] : [])
	]
};
const detail = { tag: 'section', props: { className: 'detail', style: { padding: '16px' } }, children: [
	{ tag: 'h2', children: ['A place'] },
	press('back', 'Back to the list', set('view', 'list')),
	press('pick-5', 'Pick row 5', set('picked', 'row-5')),
	// The rows are gone only after the list is: a list that loses its rows while it shows is at its top.
	...(late ? [{ tag: 'tt-effect', props: { on: 'mount', run: set('rows', '') } }] : [])
] };
const render = { tag: 'main', children: [
	{ tag: 'p', props: { style: { padding: '8px 16px 0', fontWeight: 600 } }, children: [plain ? 'A list without a name' : 'A list with data-tt-keep-scroll'] },
	{ tag: 'nav', props: { style: { display: 'flex', gap: '8px', padding: '8px 16px' } }, children: [
		press('group-a', 'Group A', set('group', 'a')), press('group-b', 'Group B', set('group', 'b')), press('pick-60', 'Pick row 60', set('picked', 'row-60'))
	] },
	{ ttIf: { arg: 'query.view', op: 'eq', value: 'detail', then: detail, else: list } }
] };
// Another Component that reads no page state: randomInt rolls again each time it is drawn.
const other = { tag: 'p', props: { className: 'roll', hidden: true }, children: [{ ttExpr: ['randomInt', 1, 1000000000] }] };

const blocks = [
	{ id: 'other', type: 'component', component: 'other' },
	{ id: 'example', type: 'component', component: 'example', source: { action: 'list-places' } }
] as any;
const componentsByRef = { example: { id: 'example', crystal: { name: 'Example', render } }, other: { id: 'other', crystal: { name: 'Other', render: other } } } as any;
// A page runs its sources only with the statements of what it drew.
const drawn = { documents: { 'keep-page': 'made-up statement' } };

type Mode = { viewer: string; interactive: boolean; editing: boolean; turn: number };
const fixture = {
	api: { v1: { actions: { run: async () => ({ status: 'ok', result: { items } }) } } },
	user: { id: 'viewer-one' },
	/** Draw the page again from nothing: as another viewer, as a preview or in Builder Edit. */
	show: (_mode: Partial<Omit<Mode, 'turn'>>) => {}
};
(window as any).keepFixture = fixture;

function Fixture() {
	const [mode, setMode] = React.useState<Mode>({ viewer: 'viewer-one', interactive: true, editing: false, turn: 0 });
	fixture.show = (next) => {
		if (next.viewer) fixture.user = { id: next.viewer };
		setMode((before) => ({ ...before, ...next, turn: before.turn + 1 }));
	};
	const router = React.useMemo(() => createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
		<ChakraProvider>
			<BuilderEditing.Provider value={mode.editing}>
				<WebpageRuntimeProvider pageId="keep-page" pageKey={null} suiteKey={null} source="user" drawn={drawn}>
					<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive={mode.interactive} /></PageActionSurface>
				</WebpageRuntimeProvider>
			</BuilderEditing.Provider>
		</ChakraProvider>
	) }], { initialEntries: ['/p/keep-page'] }), [mode]);
	return <RouterProvider key={mode.turn} router={router} />;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
