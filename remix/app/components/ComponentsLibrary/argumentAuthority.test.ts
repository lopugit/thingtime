// Sharing grants a Component's Actions, and checks a collaborator's save, from
// what visitStoredTemplateActions finds. So an argument value must never draw a
// control the walk does not visit.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compositionReferences } from '../../api/utils/actions/sharedCompositionCore';
import { resolveBlockArguments, resolveBlockProps } from '../Builder/templateBlocks';
import { iterateStoredTemplateActions, resolveTemplate, visitStoredTemplateActions } from './componentTemplate';

const OWNER = 'owner-private-action';
const control = { 'data-tt-action': OWNER, 'data-tt-action-inputs': '{"id":"x"}', title: 'Kept' };
const source = { source: { action: OWNER, inputs: {} } };
const button = { tag: 'button', props: control, children: ['Press'] };
const collection = { tag: 'tt-collection', props: { ...source, itemTemplate: button } };

// The Actions a drawn tree can run: control attributes and source props.
const live = (node: unknown): string[] => {
	if (!node || typeof node !== 'object') return [];
	return Object.entries(node).flatMap(([key, value]) =>
		['data-tt-action', 'data-tt-reorder', 'ttAction'].includes(key) ? [String(value)] : /source$/i.test(key) && (value as any)?.action ? [String((value as any).action)] : live(value));
};
const visited = (render: unknown, scope: Record<string, unknown> = {}): string[] => {
	const found: string[] = [];
	visitStoredTemplateActions(render, scope, (action) => found.push(action));
	return found;
};
const streamed = (render: unknown, scope: Record<string, unknown>): string[] =>
	[...iterateStoredTemplateActions(render, scope)].flatMap((step) => (step ? [step.action] : []));

test('an argument value never draws a live Action', () => {
	const cases: [string, unknown, unknown][] = [
		['child', { tag: 'div', children: [{ ttArg: 'x' }] }, button],
		['bare children', { tag: 'div', children: { ttArg: 'x' } }, [button]],
		['fallback', { tag: 'div', children: [{ ttArg: 'missing', fallback: 'x' }] }, button],
		['inside a Thing', { tag: 'div', children: [{ ttArg: 'x.icon' }] }, { icon: button }],
		['nested element', { tag: 'div', children: [{ ttArg: 'x' }] }, { tag: 'p', children: [button] }],
		['reorder', { tag: 'div', children: [{ ttArg: 'x' }] }, { tag: 'ul', props: { 'data-tt-reorder': OWNER } }],
		['collection element', { tag: 'div', children: [{ ttArg: 'x' }] }, collection],
		['Chakra collection element', { tag: 'div', children: [{ ttArg: 'x' }] }, { ...collection, tag: undefined, chakra: 'Collection' }],
		['spread props', { tag: 'button', props: { ttArg: 'x' } }, control],
		['spread props through ttIf', { tag: 'button', props: { ttIf: { arg: 'x', then: { ttArg: 'x' } } } }, control],
		['computed props', { tag: 'button', props: { ttExpr: ['first', '{x}'] } }, [control]],
		['merged props', { tag: 'button', props: { ttMerge: [{ type: 'button' }, { ttArg: 'x' }] } }, control],
		['tag and props', { tag: { ttArg: 'x.tag' }, props: { ttArg: 'x.props' } }, collection],
		['collection source', { tag: 'tt-collection', props: { source: { ttArg: 'x' } } }, source.source],
		['merged collection source', { tag: 'tt-collection', props: { source: { ttMerge: [{ inputs: {} }, { ttArg: 'x' }] } } }, source.source],
		['collection props', { tag: 'tt-collection', props: { ttArg: 'x' } }, { ...source, itemTemplate: button }],
		['map sources', { tag: 'tt-mapbox', props: { ttArg: 'x' } }, { favouritesSource: source.source, routeSource: source.source, pointsSource: source.source }],
		['row template', { tag: 'tt-collection', props: { itemTemplate: { ttArg: 'x' } } }, { tag: 'button', ttAction: OWNER }],
		['dialog trigger', { tag: 'tt-dialog', props: { triggerContent: { ttArg: 'x' } } }, button],
		['spread dialog trigger', { tag: 'tt-dialog', props: { ttArg: 'x' } }, { triggerContent: button, closeContent: [button] }],
		['list item', { tag: 'div', children: [{ ttEach: { arg: 'x', node: { ttArg: 'item' } } }] }, [button]],
		['let value', { tag: 'div', children: [{ ttLet: { bind: { y: '{x}' }, node: { ttArg: 'y' } } }] }, button],
		['computed child', { tag: 'div', children: [{ ttExpr: ['first', '{x}'] }] }, [button]],
		['template prop', { tag: 'div', ttTemplates: { part: { tag: 'p', children: [{ ttArg: 'props.icon' }] } }, children: [{ ttUse: 'part', props: { icon: { ttArg: 'x' } } }] }, button],
		['element in a template prop', { tag: 'div', ttTemplates: { part: { tag: 'p', children: [{ ttArg: 'props.icon' }] } }, children: [{ ttUse: 'part', props: { icon: { tag: 'button', props: { ttArg: 'x' }, children: [{ ttArg: 'x.child' }] } } }] }, { ...control, child: button }],
		['slot value', { tag: 'div', ttTemplates: { part: { ttSlot: 'default', bind: { icon: { ttArg: 'props.icon' } } } }, children: [{ ttUse: 'part', props: { icon: { ttArg: 'x' } }, children: [{ ttArg: 'slot.icon' }] }] }, button]
	];
	for (const [name, render, x] of cases) {
		assert.deepEqual(visited(render, { x }), [], `${name}: discovery does not visit data`);
		assert.deepEqual(live(resolveTemplate(render, { x })), [], `${name}: nothing live is drawn`);
	}
	// A shared copy drawn first as data does not reach a drawn position.
	const both = { tag: 'div', props: { value: { ttArg: 'x' } }, children: [{ ttArg: 'x' }] } as const;
	const drawn = resolveTemplate(both, { x: button }) as any;
	assert.deepEqual(drawn.props.value, button);
	assert.deepEqual(drawn.children, [{ tag: 'button', props: { title: 'Kept' }, children: ['Press'] }]);
});

test('an argument value never supplies the inputs of the Action the template wrote', () => {
	const x = { 'data-tt-action-inputs': '{"id":"x"}', 'data-tt-modifier-action-inputs': { id: 'x' }, title: 'Kept' };
	const drawn = resolveTemplate({ tag: 'button', props: { ttArg: 'x' }, ttAction: 'mine' }, { x }) as any;
	assert.deepEqual(drawn.props, { title: 'Kept', 'data-tt-action': 'mine' });
	// The template itself may still write them, with a value from data.
	const authored = resolveTemplate({ tag: 'button', props: { 'data-tt-modifier-action-inputs': { id: '{id}' } }, ttAction: 'mine' }, { id: 'x' }) as any;
	assert.deepEqual(authored.props['data-tt-modifier-action-inputs'], { id: 'x' });
});

test('template operators in an argument stay inert when a row template is resolved again', () => {
	const smuggled = [
		{ tag: 'button', ttAction: OWNER },
		{ tag: 'button', props: { ttIf: { arg: 'index', then: control, else: control } } },
		{ tag: 'tt-{kind}', props: { source: { action: OWNER } } },
		{ tag: 'tt-collection', props: { source: { ttMerge: [{ action: OWNER }] } } }
	];
	for (const x of smuggled) for (const itemTemplate of [{ ttArg: 'x' }, { tag: 'p', children: [{ ttArg: 'x' }] }, { tag: 'p', props: { ttArg: 'x.props' } }]) {
		const once = resolveTemplate({ tag: 'tt-collection', props: { itemTemplate } }, { x }) as any;
		assert.deepEqual(live(resolveTemplate(once.props.itemTemplate, { x, kind: 'collection', index: 0 })), []);
	}
});

test('what the template itself writes keeps its Action, and data keeps every key', () => {
	const part = { part: { tag: 'p', children: [{ ttArg: 'props.icon' }] } };
	const passed = { tag: 'div', ttTemplates: part, children: [{ ttUse: 'part', props: { icon: { tag: 'button', ttAction: 'mine', children: ['Go'] } } }] };
	assert.deepEqual(live(resolveTemplate(passed, {})), ['mine']);
	const authored = [
		{ tag: 'tt-collection', props: { source: { action: 'mine', inputs: { q: '{x}' } } } },
		{ tag: 'tt-collection', props: { itemTemplate: { ttTemplate: { tag: 'button', ttAction: 'mine' } } } },
		{ tag: 'button', props: { ttMerge: [{ 'data-tt-action': 'mine' }, { ttArg: 'attributes' }] } },
		{ tag: 'button', props: { ttArg: 'attributes' }, ttAction: 'mine' }
	];
	for (const render of authored) assert.deepEqual(live(resolveTemplate(render, { x: 'q', attributes: control })), ['mine']);

	// Saving or editing a value that holds blocks must not lose their Actions.
	const saved = resolveTemplate({ tag: 'button', ttAction: 'save', ttActionInputs: { block: { ttArg: 'x' }, both: { ttMerge: [{ ttArg: 'x.props' }] } } }, { x: button }) as any;
	assert.deepEqual(JSON.parse(saved.props['data-tt-action-inputs']), { block: button, both: control });
	assert.deepEqual((resolveTemplate({ tag: 'tt-editor', props: { value: { ttArg: 'x' } } }, { x: collection }) as any).props.value, collection);
});

test('discovery visits every list item a selection can show', () => {
	const rows = [{ rank: 2, action: 'first-stored' }, { rank: 1, action: OWNER }];
	const node = { tag: 'button', ttAction: '{item.action}' };
	const selections = [{ sort: { field: 'rank' } }, { where: { field: 'rank', equals: 1 } }, { search: { term: 'own', fields: ['action'] } }];
	for (const selection of selections) {
		const render = { tag: 'div', children: [{ ttEach: { arg: 'rows', max: 1, ...selection, node } }] };
		for (const action of live(resolveTemplate(render, { rows }))) assert.ok(visited(render, { rows }).includes(action), JSON.stringify(selection));
		assert.deepEqual(visited(render, { rows }), ['first-stored', OWNER]);
		assert.deepEqual(streamed(render, { rows }), ['first-stored', OWNER]);
	}
	// Without a selection only the items `max` can draw are granted.
	assert.deepEqual(visited({ tag: 'div', children: [{ ttEach: { arg: 'rows', max: 1, node } }] }, { rows }), ['first-stored']);
	// A list picked by a key known only at run time.
	const keyed = { tag: 'div', children: [{ ttEach: { arg: 'byKind', keyArg: 'query.kind', node } }] };
	assert.deepEqual(visited(keyed, { byKind: { a: [rows[0]], b: [rows[1]] } }), ['first-stored', OWNER]);
	assert.deepEqual(live(resolveTemplate(keyed, { byKind: { a: [rows[0]], b: [rows[1]] }, query: { kind: 'b' } })), [OWNER]);
	// The same walk checks a block argument a collaborator saves.
	const render = { tag: 'div', children: [{ ttEach: { arg: 'rows', max: 1, sort: { field: 'rank' }, node } }] };
	assert.deepEqual(compositionReferences(['component'], { args: [{ name: 'rows' }], render }, { rows }).map(({ ref }) => ref), ['first-stored', OWNER]);
});

test('page blocks do not draw an Action from an argument either', () => {
	const block = { id: 'c', type: 'component', component: 'card', args: { label: 'Hi {name}', x: { tag: 'button', ttAction: OWNER } } } as any;
	// A map marker resolves tokens in its text values; a Thing value stays data.
	assert.deepEqual(resolveBlockArguments(block, { name: 'Ada' }, true), { label: 'Hi Ada', x: { tag: 'button', ttAction: OWNER } });
	const x = { ...source, itemTemplate: button };
	for (const props of [{ source: '{x.source}' }, { source: { ttArg: 'x.source' } }, { itemTemplate: '{x.itemTemplate}' }, { triggerContent: '{x.itemTemplate}' }])
		assert.deepEqual(live(resolveBlockProps(props, { x })), [], JSON.stringify(props));
	assert.deepEqual(resolveBlockProps({ source: { action: 'mine' }, value: '{x}' }, { x }), { source: { action: 'mine' }, value: x });
});
