import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';
import { BuilderDrawer } from '../app/components/Builder/BuilderDrawer';
import { fastListRecipeExample, fastPageBlocksExample, pitfallFilterSelectsExample, pitfallPresetManagerExample } from '../app/docs/builderGuide';

// Actions run only from content that says what was drawn.
const drawn = { documents: {} };

// Synthetic, account-independent page for the guide's "Common pitfalls & best
// practices for agents" (/docs/builder/pitfalls). The documented examples are
// imported as they are published, and drawn beside the trap markup that caused
// the original bugs (plain-div rows beside a same-named field, a non-empty
// "All" sentinel), which the runtime now handles too. Driven by
// scripts/test-builder-pitfalls-ui.mjs on a 360px phone.

type Preset = { id: string; name: string; drive?: string; sort?: string; note: string; folder: string };
const vans = Array.from({ length: 60 }, (_, index) => ({
	id: `van-${index}`,
	title: `Van ${index}`,
	price: 20_000 + ((index * 7) % 60) * 500,
	drive: index % 3 === 0 ? 'awd' : 'fwd',
	score: 1_000 - index
}));
let nextId = 4;
const store: { presets: Preset[]; calls: { action: string; inputs: Record<string, unknown> }[] } = {
	presets: [
		{ id: 'p1', name: 'Alpha', drive: 'awd', sort: 'cheap', note: 'first', folder: 'inbox' },
		{ id: 'p2', name: 'Beta', drive: 'fwd', sort: 'best', note: 'second', folder: 'inbox' },
		// Saved before the drive and sort filters existed.
		{ id: 'p3', name: 'Old preset', note: 'third', folder: 'inbox' }
	],
	calls: []
};
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const run = async ({ action, inputs }: { action: string; inputs: Record<string, unknown> }) => {
	store.calls.push({ action, inputs });
	if (action === 'list-vans') return { status: 'ok', result: { items: vans } };
	if (action === 'list-presets') return { status: 'ok', result: { items: store.presets.map((preset) => ({ ...preset })) } };
	if (action === 'delete-preset') {
		const id = text(inputs.id), name = text(inputs.pname);
		if (!id && !name) return { status: 'error', error: 'Choose a preset to delete' };
		const match = store.presets.find((preset) => (id ? preset.id === id : preset.name === name));
		if (!match) return { status: 'error', error: 'That preset no longer exists' };
		store.presets = store.presets.filter((preset) => preset !== match);
		return { status: 'ok', result: { message: `Deleted ${match.name}` } };
	}
	if (action === 'save-preset') {
		const name = text(inputs.pname);
		if (!name) return { status: 'error', error: 'Name the preset' };
		const values = { name, drive: text(inputs.drive), sort: text(inputs.sort) };
		const id = text(inputs.id);
		store.presets = id
			? store.presets.map((preset) => (preset.id === id ? { ...preset, ...values } : preset))
			: [...store.presets, { id: `p${nextId++}`, note: '', folder: 'inbox', ...values }];
		return { status: 'ok', result: { message: `Saved ${name}` } };
	}
	if (action === 'update-preset') {
		const name = text(inputs.pname);
		store.presets = store.presets.map((preset) => (preset.name === name ? { ...preset, note: String(inputs.note ?? preset.note), folder: String(inputs.folder ?? preset.folder) } : preset));
		return { status: 'ok', result: {} };
	}
	return { status: 'error', error: `Unknown action ${action}` };
};
// ?builder=live or ?builder=edit adds the edit-mode blocks below; focusin
// records which fields took focus on their own.
const builder = new URLSearchParams(location.search).get('builder');
const focused: string[] = [];
document.addEventListener('focusin', (event) => focused.push((event.target as Element).className));
(window as any).pitfallsFixture = { store, api: { v1: { actions: { run } } }, focused };

const option = (value: string, label = value) => ({ tag: 'option', props: { value }, children: [label] });

// ── The trap markup the runtime now handles ─────────────────────────────────
// A non-empty "All" sentinel and a plain (non-$ui) select on the same key.
const trapSelects = {
	tag: 'section', props: { className: 'trap-selects' }, children: [
		{ tag: 'select', props: { 'aria-label': 'Pass', className: 'pass', value: '{query.pass}' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'pass' }, children: [option('All'), option('yes', 'Passed'), option('no', 'Failed')] },
		{ tag: 'select', props: { name: 'grade', 'aria-label': 'Grade', className: 'grade', value: '{query.pass}' }, children: [option('All'), option('yes', 'Passed'), option('no', 'Failed')] },
		{ tag: 'button', props: { type: 'button', className: 'trap-reset' }, ttAction: '$ui', ttActionInputs: { op: 'reset', scope: 'page', keys: ['pass'] }, children: ['Reset pass'] },
		{ tag: 'p', props: { className: 'trap-state' }, children: ['pass={query.pass}'] }
	]
};
// A Save box and list rows in plain divs, no fieldsets.
const trapManager = {
	tag: 'section', props: { className: 'trap-manager' }, children: [
		{ tag: 'input', props: { name: 'pname', 'aria-label': 'Trap preset name', className: 'save-name' } },
		{ tag: 'select', props: { name: 'folder', 'aria-label': 'Move to', className: 'move-to' }, children: [option('archive', 'Archive'), option('inbox', 'Inbox')] },
		{ ttEach: {
			arg: 'result.items', keyField: 'id',
			node: { tag: 'div', props: { className: 'row', 'data-user-row': '{item.name}' }, children: [
				{ tag: 'span', children: ['{item.name}:{item.note}:{item.folder}'] },
				{ tag: 'input', props: { name: 'note', 'aria-label': 'Note for {item.name}', className: 'note', value: '{item.note}' } },
				{ tag: 'button', props: { type: 'button', className: 'rename' }, ttAction: 'update-preset', ttActionInputs: { pname: '{item.name}', note: 'unchanged' }, children: ['Save note'] },
				{ tag: 'button', props: { type: 'button', className: 'delete' }, ttAction: 'delete-preset', ttActionInputs: { pname: '{item.name}' }, children: ['Delete'] }
			] }
		} }
	]
};

// defaultValue (api.webpages-resolve 1.26.0): a non-first default option, an
// option that matches value winning over it, and text fields.
const conditionOptions = [option('new', 'New'), option('used', 'Used'), option('any', 'Any')];
const defaultFields = {
	tag: 'section', props: { className: 'default-fields' }, children: [
		{ tag: 'select', props: { 'aria-label': 'Condition', className: 'cond', value: '{query.cond}', defaultValue: 'used' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'cond' }, children: conditionOptions },
		{ tag: 'select', props: { name: 'cond2', 'aria-label': 'Condition copy', className: 'cond-plain', value: '{query.cond}', defaultValue: 'used' }, children: conditionOptions },
		{ tag: 'select', props: { 'aria-label': 'Body', className: 'body', value: '{query.body}', defaultValue: 'van' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'body' }, children: [option('', 'Any body'), option('van', 'Van'), option('ute', 'Ute')] },
		{ tag: 'input', props: { name: 'label', 'aria-label': 'Label', className: 'label', defaultValue: 'My van' } },
		{ tag: 'input', props: { 'aria-label': 'Search', className: 'search', value: '{query.q}', defaultValue: 'vans' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'q' } },
		{ tag: 'input', props: { type: 'checkbox', 'aria-label': 'AWD only', className: 'awd', checked: '{query.awd}', defaultChecked: true }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'awd' } },
		{ tag: 'input', props: { type: 'checkbox', name: 'awd2', 'aria-label': 'AWD copy', className: 'awd-plain', checked: '{query.awd}', defaultChecked: true } },
		{ tag: 'input', props: { type: 'checkbox', 'aria-label': 'Manual only', className: 'manual', checked: '{query.manual}' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'manual' } },
		{ tag: 'button', props: { type: 'button', className: 'cond-reset' }, ttAction: '$ui', ttActionInputs: { op: 'reset', scope: 'page', keys: ['cond', 'body', 'q', 'awd', 'manual'] }, children: ['Reset condition'] }
	]
};
// The row trap in a Chakra-style template: a same-named "Overwrite" select
// beside keyed Card rows whose Delete passes the row's own name.
const chakraManager = {
	chakra: 'Box', props: { className: 'chakra-manager' }, children: [
		{ chakra: 'SelectRecords', props: { name: 'pname', title: 'Overwrite preset', optionsPath: 'result.items', valuePath: 'name', labelPath: 'name', compact: true } },
		{ chakra: 'Button', props: { className: 'overwrite', size: 'sm' }, ttAction: 'update-preset', ttActionInputs: { note: 'overwritten' }, children: ['Overwrite'] },
		{ ttEach: {
			arg: 'result.items', keyField: 'id',
			node: { chakra: 'Card', props: { className: 'chakra-row', 'data-user-row': '{item.name}' }, children: [
				{ chakra: 'Text', children: ['{item.name}:{item.note}'] },
				{ chakra: 'Button', props: { className: 'chakra-delete', size: 'sm' }, ttAction: 'delete-preset', ttActionInputs: { pname: '{item.name}' }, children: ['Delete'] }
			] }
		} }
	]
};

// Builder edit mode (api.webpages-resolve 1.28.0): autoFocus, autoPlay,
// disabled, inert and draggable are saved and apply on the live page, not while editing.
const editModeTemplate = {
	tag: 'section', props: { className: 'edit-mode' }, children: [
		{ tag: 'input', props: { 'aria-label': 'Component focus', className: 'component-focus', autoFocus: true } },
		{ tag: 'div', props: { className: 'inert-inner', inert: true, draggable: true }, children: ['Inert inside a Component'] }
	]
};
const editModeBlocks = [
	{ id: 'block-focus', type: 'element', tag: 'input', props: { 'aria-label': 'Block focus', className: 'block-focus', autoFocus: true } },
	{ id: 'inert-block', type: 'element', tag: 'div', props: { className: 'inert-block', inert: true, draggable: true }, text: 'Inert block' },
	{ id: 'edit-mode', type: 'component', component: 'edit-mode' },
	{ id: 'off-button', type: 'element', tag: 'button', props: { type: 'button', className: 'off-button', disabled: true }, text: 'Disabled button' }
];

const blocks = [
	...(builder ? editModeBlocks : fastPageBlocksExample),
	{ id: 'trap-selects', type: 'component', component: 'trap-selects' },
	{ id: 'trap-manager', type: 'component', component: 'trap-manager', source: { action: 'list-presets' } },
	{ id: 'default-fields', type: 'component', component: 'default-fields' },
	{ id: 'chakra-manager', type: 'component', component: 'chakra-manager', source: { action: 'list-presets' } }
] as any;
const componentsByRef = Object.fromEntries(
	Object.entries({
		'van-filters': pitfallFilterSelectsExample,
		'van-presets': pitfallPresetManagerExample,
		'van-list': fastListRecipeExample,
		'trap-selects': trapSelects,
		'trap-manager': trapManager,
		'default-fields': defaultFields,
		'chakra-manager': chakraManager,
		'edit-mode': editModeTemplate
	}).map(([id, render]) => [id, { id, crystal: { name: id, render } }])
) as any;
function Page() {
	const [selectedId, setSelected] = React.useState<string | null>(null);
	const chrome = builder === 'edit' ? { seamlessMode: 'builder' as const, hoverId: null, selectedId, onHover: () => {}, onSelect: setSelected, onInsert: () => {}, onMove: () => {} } : null;
	const draft = { blocks, setBlocks() {}, componentsByRef, dirty: false, editorScope: 'synthetic-pitfalls', resolved: { source: 'user', page: { id: 'pitfalls-page' } }, branch: null,
		save: async () => ({ ok: true }), discardDraft() {}, resetToDefault: async () => ({ ok: true }) } as any;
	return <ChakraProvider>
		<WebpageRuntimeProvider pageId="pitfalls-page" pageKey={null} suiteKey={null} source="user" drawn={drawn}>
			<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive chrome={chrome as any} /></PageActionSurface>
			<p className="selected">{selectedId}</p>
			{chrome && selectedId ? <BuilderDrawer title="Block settings" draft={draft} selectedId={selectedId} onDeselect={() => setSelected(null)} onClose={() => setSelected(null)}
				mode="page" pageName="Pitfalls" onPageName={() => {}} audienceAcl={['tt:user']} onAudienceAcl={() => {}} hideTransfer /> : null}
		</WebpageRuntimeProvider>
	</ChakraProvider>;
}
const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: <Page /> }], { initialEntries: [`/p/pitfalls-page${location.search}`] });
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
