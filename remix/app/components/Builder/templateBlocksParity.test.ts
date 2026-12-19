import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { resolveTemplate } from '../ComponentsLibrary/componentTemplate';
import { HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { compositionReferences, iterateStoredCompositionReferences } from '../../api/utils/actions/sharedCompositionCore';
import { rewriteComposition } from '../../api/utils/actions/forkCompositionCore';
import { sanitizeWebpageBlocks } from '../../schemas/registry';
import { usesExpandedTemplateBlocks } from '../../schemas/authoredControls';
import { ComponentDataScope } from './ComponentSelect';
import { templateToBlocks } from './templateBlocks';
import { WebpageBlocksRenderer } from './WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from './webpageRuntime';
import type { WebpageBlock } from './webpageBlocks';

// "Expand into editable blocks" on a Component that uses the React-parity
// operators: the blocks draw what the Component draws, and each part edits on
// its own. Synthetic data only.

const scope = {
	owner: 'sam',
	query: {},
	tasks: [
		{ id: 't1', title: 'Wash van', status: 'open' },
		{ id: 't2', title: 'Pay rego', status: 'done' },
		{ id: 't3', title: 'Fit racks', status: 'open' }
	]
};

const component = () => ({
	tag: 'tt-style',
	props: { rules: [{ selector: '.task', declarations: { padding: '8px' } }] },
	ttTemplates: {
		card: {
			tag: 'article',
			props: { class: 'task' },
			children: [
				{ tag: 'h3', children: ['{props.title}'] },
				{ ttSlot: 'actions', fallback: { tag: 'span', children: ['No actions'] } }
			]
		}
	},
	children: [
		{ tag: 'tt-effect', props: { on: 'mount', run: { op: 'set', scope: 'page', key: 'seen', value: 'yes' } } },
		{ tag: 'p', children: ['Open tasks: ', { ttCount: { arg: 'tasks', where: [{ path: 'status', value: 'open' }] } }] },
		{ tag: 'p', children: [{ ttExpr: ['concat', 'All ', { ttExpr: ['count', '{tasks}'] }], onError: '?' }] },
		{
			ttEach: {
				arg: 'tasks',
				keyField: 'id',
				max: 2,
				pageArg: 'query.pg',
				before: { tag: 'nav', children: ['Page {list.page} of {list.totalPages}'] },
				after: { tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'query', params: { pg: '{list.nextPage}' } }, children: ['Next'] },
				node: {
					ttUse: 'card',
					props: { title: '{item.title}' },
					slots: { actions: [{ tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'done', value: '{item.id}' }, children: ['Done'] }] }
				}
			}
		},
		{ ttUse: 'card', props: { title: 'Spare' } },
		{ tag: 'tt-dialog', props: { id: 'help', title: 'Help', triggerContent: { tag: 'span', children: ['Open help'] } }, children: [{ tag: 'p', children: ['Help for {owner}'] }] },
		{ ttLet: { bind: { shout: { ttExpr: ['concat', 'Hi ', '{owner}'] } }, node: { tag: 'p', children: ['{shout}'] } } }
	]
});

const h = React.createElement;
const page = (child: React.ReactNode) => {
	const tree = h(ChakraProvider, null, h(WebpageRuntimeProvider, { pageId: 'page', pageKey: 'key', suiteKey: null, source: 'user', children: h(ComponentDataScope.Provider, { value: scope }, child) }));
	const router = createMemoryRouter([{ id: 'root', path: '/', element: tree }], { hydrationData: { loaderData: { root: { user: { id: 'owner' } } } } });
	try {
		return renderToStaticMarkup(h(RouterProvider, { router }));
	} finally {
		router.dispose();
	}
};
// Block ids mark the Builder's selection boundaries; React ids differ per tree.
const normal = (markup: string) => {
	const styleIds = [...new Set([...markup.matchAll(/data-tt-style="([^"]+)"/g)].map((match) => match[1]))];
	const bare = markup.replace(/<style data-emotion[^>]*>[\s\S]*?<\/style>/g, '').replace(/ data-block-id="[^"]*"/g, '');
	return styleIds.reduce((text, id, index) => text.split(id).join(`style${index}`), bare);
};
const drawComponent = (template: unknown) => normal(page(h(HtmlThingRenderer, { node: resolveTemplate(template, scope) as never })));
const drawBlocks = (blocks: WebpageBlock[]) => normal(page(h(WebpageBlocksRenderer, { blocks, componentsByRef: {}, bare: true })));
const expand = (template: unknown) => {
	let next = 0;
	return templateToBlocks(template, (kind) => `${kind.replace(/[^a-z0-9]+/g, '-')}-${++next}`);
};
const walk = (blocks: WebpageBlock[], visit: (block: WebpageBlock) => void) => {
	for (const block of blocks) {
		visit(block);
		if (block.children) walk(block.children, visit);
	}
};
const find = (blocks: WebpageBlock[], match: (block: WebpageBlock) => boolean): WebpageBlock => {
	let found: WebpageBlock | undefined;
	walk(blocks, (block) => (found ??= match(block) ? block : undefined));
	assert.ok(found, 'block found');
	return found!;
};

test('a Component with effects, dialogs, child templates, slots, pagers and expressions expands into blocks that draw the same HTML', () => {
	const blocks = expand(component());
	const kinds = new Set<string>();
	walk(blocks, (block) => kinds.add(block.wrap ? Object.keys(block.wrap)[0] : block.part ? `part:${block.part}` : block.value !== undefined ? 'value' : block.tag || block.type));
	for (const kind of ['tt-style', 'tt-effect', 'tt-dialog', 'ttUse', 'ttSlot', 'ttLet', 'value', 'part:before', 'part:after', 'part:trigger', 'collection'])
		assert.ok(kinds.has(kind), `expanded blocks include ${kind}`);
	const expected = drawComponent(component());
	assert.match(expected, /Open tasks: 2/);
	assert.match(expected, /Page 1 of 2/);
	assert.match(expected, /<h3>Spare<\/h3><span>No actions<\/span>/);
	assert.equal(drawBlocks(blocks), expected);
	// The writer keeps every new field, and what it keeps draws the same.
	const saved = sanitizeWebpageBlocks(blocks);
	assert.equal(saved.ok, true, JSON.stringify(saved));
	assert.deepEqual((saved as { blocks: unknown }).blocks, JSON.parse(JSON.stringify(blocks)));
	assert.equal(drawBlocks((saved as unknown as { blocks: WebpageBlock[] }).blocks), expected);
	assert.equal(usesExpandedTemplateBlocks(blocks), true, 'saving these blocks negotiates the new contract');
});

test('a nested text, a control and a repeated-row field each edit on their own and survive save', () => {
	const blocks = expand(component());
	find(blocks, (block) => block.tag === 'p' && block.text === 'Help for {owner}').text = 'Help with {owner}';
	const done = find(blocks, (block) => block.tag === 'button' && block.text === 'Done');
	done.text = 'Finish';
	done.props = { ...done.props, 'data-tt-action-inputs': { op: 'set', scope: 'page', key: 'finished', value: '{item.id}' } };
	// The card's title is drawn once per row and once for the spare card.
	for (const title of [find(blocks, (block) => block.tag === 'h3' && block.text === '{props.title}')]) title.text = 'Task: {props.title}';
	const saved = sanitizeWebpageBlocks(blocks) as unknown as { ok: boolean; blocks: WebpageBlock[] };
	assert.equal(saved.ok, true);
	const edited = component() as any;
	edited.children[5].children[0].children = ['Help with {owner}'];
	const slot = edited.children[3].ttEach.node.slots.actions[0];
	slot.children = ['Finish'];
	slot.ttActionInputs = { op: 'set', scope: 'page', key: 'finished', value: '{item.id}' };
	const markup = drawBlocks(saved.blocks);
	assert.match(markup, /Help with sam/);
	assert.match(markup, /&quot;key&quot;:&quot;finished&quot;,&quot;value&quot;:&quot;t1&quot;/);
	assert.match(markup, /<h3>Task: Wash van<\/h3>/);
	// The row edit reaches every row of the list and only the list's copy of the card.
	assert.match(markup, /<h3>Task: Pay rego<\/h3>/);
	assert.match(markup, /<h3>Spare<\/h3>/);
	edited.ttTemplates.card.children[0].children = ['Task: {props.title}'];
	edited.children[4] = { ttUse: 'card2', props: { title: 'Spare' } };
	edited.ttTemplates.card2 = { ...component().ttTemplates.card };
	assert.equal(markup, drawComponent(edited));
});

test('expansion refuses what blocks cannot yet draw the same way', () => {
	assert.throws(() => expand({ ttTemplates: { tree: { tag: 'ul', children: [{ ttUse: 'tree' }] } }, node: { ttUse: 'tree' } }), /uses itself/);
	assert.throws(() => expand({ ttTemplates: { unused: { tag: 'p' } }, node: { tag: 'div' } }), /never used/);
	assert.throws(() => expand({ ttExpr: ['upper', '{a}'], onError: { tag: 'b', children: ['bad'] } }), /on error/);
	assert.throws(() => expand({ ttMerge: [{ tag: 'p' }] }), /cannot yet be expanded/);
	assert.match((sanitizeWebpageBlocks([{ id: 'x', type: 'element', tag: 'div', wrap: { ttUse: 'a b' } }]) as any).error, /wrap must be/);
	assert.match((sanitizeWebpageBlocks([{ id: 'x', type: 'element', tag: 'span', value: { tag: 'script' } }]) as any).error, /value must be/);
	assert.match((sanitizeWebpageBlocks([{ id: 'x', type: 'element', tag: 'span', part: 'header' }]) as any).error, /part must be/);
});

test('sharing finds and copying rebinds Actions inside an expanded child template and a dialog', () => {
	const template = {
		ttTemplates: { card: { tag: 'article', children: [{ tag: 'button', ttAction: 'archive-task', children: ['Archive'] }, { ttSlot: 'default' }] } },
		node: {
			tag: 'div',
			children: [
				{ ttUse: 'card', props: { title: 'x' }, children: [{ tag: 'button', ttAction: 'star-task', children: ['Star'] }] },
				{ tag: 'tt-dialog', props: { title: 'Help', closeOnAction: 'send-help', triggerContent: { tag: 'button', ttAction: 'open-help', children: ['?'] } }, children: [{ tag: 'button', ttAction: 'send-help', children: ['Send'] }] }
			]
		}
	};
	const blocks = expand(template);
	const found = (refs: { kind: string; ref: string }[]) => refs.filter((ref) => ref.kind === 'action').map((ref) => ref.ref).sort();
	const expected = ['archive-task', 'open-help', 'send-help', 'star-task'];
	assert.deepEqual(found(compositionReferences(['webpage'], { blocks })), expected);
	assert.deepEqual(found([...iterateStoredCompositionReferences(['webpage'], { blocks })].filter((ref): ref is NonNullable<typeof ref> => !!ref)), expected);
	const copy = rewriteComposition(['webpage'], { blocks }, (_kind, ref) => `copy-${ref}`);
	assert.deepEqual(found(compositionReferences(['webpage'], copy)), expected.map((ref) => `copy-${ref}`));
	assert.equal(find(copy.blocks, (block) => block.tag === 'tt-dialog').props?.closeOnAction, 'copy-send-help');
	// A template body sees only its props: a reference built from the caller's
	// scope is not a stored grant, as in the Component.
	const scoped = expand({ ttTemplates: { card: { tag: 'button', ttAction: '{kind}-task' } }, node: { ttUse: 'card' } });
	assert.deepEqual(found(compositionReferences(['webpage'], { blocks: [{ id: 'root', type: 'container', args: { kind: 'archive' }, children: scoped }] })), []);
});
