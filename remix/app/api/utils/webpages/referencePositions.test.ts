import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { HtmlThingRenderer } from '../../../components/Kinds/HtmlThingRenderer';
import { ChakraThingRenderer } from '../../../components/Kinds/ChakraThingRenderer';
import { WebpageBlocksRenderer } from '../../../components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../../../components/Builder/webpageRuntime';
import { DRAWN_PROPS, resolveTemplate, StoredReferenceUnsupportedError } from '../../../components/ComponentsLibrary/componentTemplate';
import { sanitizeWebpageBlocks } from '../../../schemas/registry';
import { compositionReferences, computedActionKeys, iterateStoredCompositionReferences } from '../actions/sharedCompositionCore';
import { compositionAttachmentIds } from '../actions/compositionMediaCore';
import { rewriteComposition } from '../actions/forkCompositionCore';
import { blockForms, blockValueForms, computedForms, computedSourceForms, controlForms, fileForms, sourceForms, valueForms } from './referencePositions.fixture';

const draw = (element: ReactElement): string => {
	const router = createMemoryRouter([{ id: 'root', path: '/', element: h(ChakraProvider, null, element) }],
		{ initialEntries: ['/'], hydrationData: { loaderData: { root: { user: { id: 'owner' } } } } });
	try { return renderToStaticMarkup(h(RouterProvider, { router })); } finally { router.dispose(); }
};
const drawComponent = (render: any, args: Record<string, unknown> = {}): string => {
	const tree = (root: object) => resolveTemplate({ ...root, children: [render] }, args) as any;
	return draw(h(HtmlThingRenderer, { node: tree({ tag: 'div' }) })) + draw(h(ChakraThingRenderer, { node: tree({ chakra: 'Box' }) }));
};
const drawBlocks = (blocks: any): string => {
	const saved = sanitizeWebpageBlocks(blocks) as any;
	assert.ok(saved.ok, saved.error);
	return draw(h(WebpageRuntimeProvider, { pageId: 'page', pageKey: 'page', suiteKey: null, source: 'user' } as any, h(WebpageBlocksRenderer, { blocks: saved.blocks, componentsByRef: {}, interactive: false } as any)));
};
const controls = (html: string, ref: string): boolean => new RegExp(`data-tt-(?:action|reorder)="${ref}"`, 'i').test(html);
const sources = (tree: unknown): string => JSON.stringify(resolveTemplate((tree as any).node, (tree as any).args ?? {}));
const streamed = (kinds: string[], crystal: Record<string, unknown>) => [...iterateStoredCompositionReferences(kinds, crystal)].filter((ref) => !!ref);
const copyOf = (_kind: string, ref: string) => {
	assert.ok(!ref.startsWith('copied-'), 'A reference is copied once');
	return `copied-${ref}`;
};
const found = { kind: 'action', ref: 'saved', unshared: true };

for (const [name, { node, args = {} }] of Object.entries({ ...controlForms('saved'), ...sourceForms('saved') })) test(`a Component's ${name} is drawn, found and copied`, () => {
	const source = name in sourceForms('saved');
	const live = (render: any) => source ? sources({ node: render, args }) : drawComponent(render, args);
	if (source) assert.ok(live(node).includes('saved'));
	else assert.ok(controls(live(node), 'saved'));
	const crystal = { render: { tag: 'div', children: [node] }, savedArgs: args };
	// A backup reports output it cannot know as unsupported, as it did before.
	if ('ttMerge' in node || ['template prop', 'template prop, nested', 'slot binding'].includes(name)) assert.throws(() => streamed(['component'], crystal), StoredReferenceUnsupportedError);
	else assert.deepEqual(streamed(['component'], crystal), [found]);
	assert.deepEqual(compositionReferences(['component'], crystal), [found]);
	const copy = rewriteComposition(['component'], crystal, copyOf);
	assert.deepEqual(compositionReferences(['component'], copy), [{ ...found, ref: 'copied-saved' }]);
	const drawn = live(copy.render.children[0]);
	assert.ok(drawn.includes('copied-saved') && !/(?<!copied-)saved/.test(drawn), drawn);
});

for (const [name, blocks] of Object.entries(blockForms('saved'))) test(`a page's ${name} is drawn, found and copied`, () => {
	assert.ok(controls(drawBlocks(blocks), 'saved'));
	assert.deepEqual(compositionReferences(['webpage'], { blocks }), [found]);
	assert.deepEqual(streamed(['webpage'], { blocks }), [found]);
	const copy = rewriteComposition(['webpage'], { blocks }, copyOf);
	assert.ok(controls(drawBlocks(copy.blocks), 'copied-saved'));
});

for (const [name, { node, args = {} }] of Object.entries(fileForms('/api/v1/attachments/content?id=picture'))) test(`a file at ${name} is found for a save and a copy`, () => {
	const crystal = { render: node, savedArgs: args };
	assert.deepEqual([...compositionAttachmentIds(['component'], crystal, { every: true })], ['picture']);
	assert.deepEqual([...compositionAttachmentIds(['webpage'], { blocks: [{ id: 'one', type: 'component', component: 'card' }] }, { every: true, component: () => crystal })], ['picture']);
});

const computedIn = (kinds: string[], crystal: Record<string, unknown>): string[] => {
	const computed = { keys: [], feeds: new Map() };
	compositionReferences(kinds, crystal, undefined, undefined, computed);
	return [...computedActionKeys(computed)];
};
for (const [name, node] of Object.entries({ ...computedForms('saved'), ...computedSourceForms('saved') })) test(`an Action chosen when drawing, ${name}, is listed for a save and is not a reference`, () => {
	if (name in computedSourceForms('saved')) assert.ok(sources({ node }).includes('saved'));
	else assert.ok(controls(drawComponent(node), 'saved'));
	const crystal = { render: { tag: 'div', children: ['Text', node] } };
	assert.deepEqual(compositionReferences(['component'], crystal), []);
	assert.equal(computedIn(['component'], crystal).length, 1);
	assert.deepEqual(computedIn(['component'], { render: { tag: 'div', children: ['Changed text', node] } }), computedIn(['component'], crystal));
});
for (const [name, crystal] of Object.entries(valueForms('saved'))) test(`a value that chooses an Action, ${name}, counts as part of its control`, () => {
	assert.ok(controls(drawComponent(crystal.render, { ...Object.fromEntries(crystal.args.map((arg: any) => [arg.name, arg.default])), ...crystal.savedArgs }), 'saved'));
	const listed = (value: any) => JSON.stringify([compositionReferences(['component'], value), computedIn(['component'], value)]);
	assert.notEqual(listed(crystal), listed(valueForms('none')[name]));
	assert.equal(listed({ ...crystal, render: { ...crystal.render, title: 'Changed' } }), listed(crystal));
});
for (const [name, blocks] of Object.entries(blockValueForms('saved', 'card')).filter(([form]) => form !== 'block arguments')) test(`a value on a page that chooses an Action, ${name}, counts as part of its control`, () => {
	const listed = (value: any) => {
		const computed = { keys: [], feeds: new Map() };
		return JSON.stringify([compositionReferences(['webpage'], { blocks: value }, undefined, undefined, computed), [...computedActionKeys(computed)]]);
	};
	assert.notEqual(listed(blocks), listed(blockValueForms('none', 'card')[name]));
	assert.equal(listed([...blocks, { id: 'note', type: 'text', text: 'Changed' }]), listed(blocks));
});
test('built-in controls and an argument without a value are not listed', () => {
	assert.deepEqual(computedIn(['component'], { render: { tag: 'button', ttAction: '$ui' } }), []);
	assert.deepEqual(computedIn(['component'], { args: [{ name: 'chosen', type: 'string' }], render: { tag: 'button', ttAction: '{chosen}' } }), []);
	assert.equal(computedIn(['component'], { render: { tag: 'tt-collection', props: { itemTemplate: { tag: 'button', ttAction: '{item}' } } } }).length, 1);
	assert.equal(computedIn(['component'], { render: { tag: 'button', ttAction: '{query.chosen}' } }).length, 1);
});

test('every prop the renderer draws, and every spelling of a tag, is a position', () => {
	const button = { tag: 'button', ttAction: 'saved' };
	for (const tag of ['tt-dialog', 'TT-DIALOG', 'tt-menu', 'TT-Menu', 'div']) for (const prop of DRAWN_PROPS)
		assert.deepEqual(compositionReferences(['component'], { render: { tag, props: { [prop]: button } } }), [found], `${tag} ${prop}`);
	const shared = [{ kind: 'action', ref: 'saved' }];
	assert.deepEqual(compositionReferences(['component'], { render: { tag: 'TT-DIALOG', children: [button] } }), shared);
	// One reference at both kinds of position is the shared one.
	for (const children of [[button, controlForms('saved')['dialog trigger'].node], [controlForms('saved')['dialog trigger'].node, button]])
		assert.deepEqual(compositionReferences(['component'], { render: { tag: 'div', children } }), shared);
});

test('data, conditions and unbound keys are not references', () => {
	for (const render of [
		{ tag: 'button', ttAction: '{query.key}' },
		{ tag: 'button', props: { 'data-tt-action': '{query.key}' } },
		{ tag: 'button', props: { title: 'saved', 'data-tt-action-inputs': '{"action":"saved"}' } },
		{ ttUse: 'part', props: { action: 'saved', ttActionInputs: { 'data-tt-action': 'saved' } } },
		{ ttIf: { arg: 'x', equals: 'saved', then: 'yes' } }
	]) assert.deepEqual(compositionReferences(['component'], { render }), []);
	// An attribute key that is known only at run time cannot be backed up as complete.
	assert.throws(() => [...iterateStoredCompositionReferences(['component'], { render: { tag: 'button', props: { 'data-tt-action': '{query.key}' } } })], /Runtime-dependent/);
	// Data can never carry a control, however its name is written.
	const drawn = drawComponent({ ttArg: 'saved' }, { saved: { chakra: 'Button', props: { 'Data-TT-Action': 'saved' }, children: ['Go'] } });
	assert.ok(!controls(drawn, 'saved'));
});
