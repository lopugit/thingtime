import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyAttributeEdits, canEditComponent, classText,
	appendChild,
	applyCssToStyle,
	cssToStyle,
	duplicateNode,
	editableText,
	childNodePaths,
	elementTrail,
	nodeSettings,
	nodeTrail,
	withNodeSettings,
	isRepeated,
	moveNode,
	nodeAt,
	nodeKind,
	nodeLabel,
	parentElementPath,
	removeNode,
	stampTemplateNodes,
	styleToCss,
	withEditedProps,
	updateNodeAt,
	withNodeText
} from './componentElements';

const card = {
	tag: 'section',
	props: { className: 'card' },
	ttTemplates: { 'head part': { tag: 'header', children: [{ tag: 'strong', children: ['{props.name}'] }] } },
	children: [
		{ tag: 'h2', children: ['Posts'] },
		{ ttEach: { arg: 'result.posts', node: { tag: 'article', children: [{ ttUse: 'head part', props: { name: '{item.name}' } }, { tag: 'p', children: '{item.text}' }] } } },
		{ tag: 'tt-style', props: { rules: [] }, children: [{ tag: 'footer', children: ['End'] }] }
	]
};

test('every element node is stamped with its own path, built-in controls are not', () => {
	const stamped = stampTemplateNodes(card) as any;
	assert.equal(stamped.props['data-tt-node'], '$');
	assert.equal(stamped.props.className, 'card');
	assert.equal(stamped.children[0].props['data-tt-node'], '$.children.0');
	assert.equal(stamped.children[1].ttEach.node.props['data-tt-node'], '$.children.1.ttEach.node');
	assert.equal(stamped.ttTemplates['head part'].props['data-tt-node'], '$.ttTemplates.head%20part');
	assert.equal(stamped.children[2].props['data-tt-node'], undefined);
	assert.equal(stamped.children[2].children[0].props['data-tt-node'], '$.children.2.children.0');
	// the stored template is untouched
	assert.equal((card.children[0] as any).props, undefined);
	// every stamped path reads back the node it was stamped on
	for (const path of ['$', '$.children.0', '$.children.1.ttEach.node', '$.ttTemplates.head%20part', '$.children.2.children.0'])
		assert.equal(nodeAt(stamped, path).props['data-tt-node'], path);
});

test('kinds, repetition, labels and the element trail', () => {
	assert.equal(nodeKind('$'), 'root');
	assert.equal(nodeKind('$.ttTemplates.head%20part'), 'subcomponent');
	assert.equal(nodeKind('$.ttTemplates.head%20part.children.0'), 'element');
	assert.equal(isRepeated('$.children.1.ttEach.node.children.1'), true);
	assert.equal(isRepeated('$.children.0'), false);
	assert.equal(nodeLabel(card), 'section.card');
	assert.equal(nodeLabel({ tag: 'p' }), 'p');
	assert.deepEqual(elementTrail(card, '$.children.1.ttEach.node.children.1'), ['$', '$.children.1.ttEach.node', '$.children.1.ttEach.node.children.1']);
	assert.equal(parentElementPath(card, '$.children.1.ttEach.node'), '$.children.1');
	assert.equal(parentElementPath(card, '$.children.1'), '$');
	assert.equal(parentElementPath(card, '$'), null);
});

test('text: literal text edits in place, data placeholders do not', () => {
	assert.equal(editableText(nodeAt(card, '$.children.0')), 'Posts');
	assert.equal(editableText(nodeAt(card, '$.children.1.ttEach.node.children.1')), null);
	const next = updateNodeAt(card, '$.children.0', (node) => withNodeText(node, 'Latest')) as any;
	assert.deepEqual(next.children[0].children, ['Latest']);
	assert.equal(next.children[1], card.children[1]);
});

test('rearrange, duplicate, delete and add inside sibling lists only', () => {
	const moved = moveNode(card, '$.children.0', 1);
	assert.equal(moved.path, '$.children.1');
	assert.equal((nodeAt(moved.render, '$.children.1') as any).tag, 'h2');
	assert.equal(moveNode(card, '$.children.0', -1).path, '$.children.0');
	const copied = duplicateNode(card, '$.children.0') as any;
	assert.equal(copied.children.length, 4);
	assert.notEqual(copied.children[1], copied.children[0]);
	assert.deepEqual(copied.children[1], copied.children[0]);
	assert.equal((removeNode(card, '$.children.0') as any).children.length, 2);
	assert.throws(() => removeNode(card, '$'), /top of its template/);
	assert.throws(() => duplicateNode(card, '$.children.1.ttEach.node'), /top of its template/);
	const added = appendChild(card, '$.children.0', { tag: 'span', children: ['New'] });
	assert.equal(added.path, '$.children.0.children.1');
	assert.deepEqual(nodeAt(added.render, added.path), { tag: 'span', children: ['New'] });
	// a single child object becomes a list rather than being replaced
	const single = appendChild({ tag: 'div', children: { tag: 'b' } }, '$', { tag: 'i' });
	assert.deepEqual((single.render as any).children, [{ tag: 'b' }, { tag: 'i' }]);
});

test('style objects and CSS declarations convert both ways', () => {
	assert.deepEqual(styleToCss({ marginTop: 4, '--tt-x': 'red', bad: {} }), { 'margin-top': '4', '--tt-x': 'red' });
	assert.deepEqual(cssToStyle({ 'margin-top': '4px', '--tt-x': 'red' }), { marginTop: '4px', '--tt-x': 'red' });
});

test('wrappers and built-in controls are reachable nodes with editable settings', () => {
	assert.deepEqual(nodeTrail(card, '$.children.1.ttEach.node'), ['$', '$.children.1', '$.children.1.ttEach.node']);
	assert.equal(nodeLabel(nodeAt(card, '$.children.1')), 'Each item');
	assert.equal(nodeLabel(nodeAt(card, '$.children.1.ttEach.node.children.0')), 'Use head part');
	// The Inside list reaches what cannot be clicked: the tt-style control and the Each wrapper.
	assert.deepEqual(childNodePaths(card, '$'), ['$.ttTemplates.head%20part', '$.children.0', '$.children.1', '$.children.2']);
	assert.deepEqual(childNodePaths(card, '$.children.1'), ['$.children.1.ttEach.node']);
	assert.deepEqual(childNodePaths(card, '$.children.2'), ['$.children.2.children.0']);
	// A wrapper's settings leave out its drawn content and keep it on write.
	const each = nodeAt(card, '$.children.1');
	assert.deepEqual(nodeSettings(each), { ttEach: { arg: 'result.posts' } });
	const edited = withNodeSettings(each, { ttEach: { arg: 'result.posts', max: 3 } });
	assert.equal(edited.ttEach.max, 3);
	assert.equal(edited.ttEach.node, each.ttEach.node);
	assert.throws(() => withNodeSettings(each, {}), /Keep the ttEach setting/);
	// A tt-* control's settings are its props.
	const style = nodeAt(card, '$.children.2');
	assert.deepEqual(nodeSettings(style), { rules: [] });
	assert.deepEqual(withNodeSettings(style, { rules: [{ selector: 'p' }] }).children, style.children);
	// ttUse: its props are settings, its slots and children stay.
	assert.deepEqual(nodeSettings({ ttUse: 'x', props: { a: 1 }, children: [{ tag: 'b' }] }), { ttUse: 'x', props: { a: 1 } });
});

test('editing one CSS property leaves the other styles as they were', () => {
	const bound = { ttMap: { arg: 'tone', map: { warm: 'red' } } };
	const style = { padding: 8, color: bound, marginTop: '4px', '--tt-x': 'red' };
	const shown = styleToCss(style);
	assert.deepEqual(shown, { padding: '8', 'margin-top': '4px', '--tt-x': 'red' });
	// Nothing changed: numbers stay numbers and the bound colour stays.
	assert.deepEqual(applyCssToStyle(style, shown), style);
	// One value changed, one added.
	assert.deepEqual(applyCssToStyle(style, { ...shown, 'margin-top': '8px', 'font-size': '14px' }), { padding: 8, color: bound, marginTop: '8px', '--tt-x': 'red', fontSize: '14px' });
	// One removed.
	assert.deepEqual(applyCssToStyle(style, { 'margin-top': '4px', '--tt-x': 'red' }), { color: bound, marginTop: '4px', '--tt-x': 'red' });
	// Clearing every plain value of a plain style removes the style.
	assert.equal(applyCssToStyle({ padding: 8 }, {}), undefined);
	assert.deepEqual(applyCssToStyle(undefined, { color: 'red' }), { color: 'red' });
});

test('editing one attribute keeps empty attributes that mean something', () => {
	const option = { tag: 'option', props: { value: '', className: 'old' }, children: 'Any' };
	assert.deepEqual(withEditedProps(option, (props) => ({ ...props, class: undefined, className: 'new' })), { tag: 'option', props: { value: '', className: 'new' }, children: 'Any' });
	const image = { tag: 'img', props: { alt: '', src: '/a.png', className: 'x' } };
	assert.deepEqual(withEditedProps(image, (props) => ({ ...props, className: '' })), { tag: 'img', props: { alt: '', src: '/a.png' } });
	assert.deepEqual(withEditedProps({ tag: 'p', props: { title: 'x' } }, (props) => ({ ...props, title: undefined })), { tag: 'p' });
});

test('only the author edits a Component in place; a platform Component has none', () => {
	assert.equal(canEditComponent({ author: { id: 'me' } }, 'me'), true);
	assert.equal(canEditComponent({ author: { id: 'someone' } }, 'me'), false);
	// no author: a platform (library) Component, which the server refuses to write
	assert.equal(canEditComponent({ author: null }, 'me'), false);
	assert.equal(canEditComponent({}, 'me'), false);
	assert.equal(canEditComponent({ author: { id: 'me' } }, undefined), false);
	assert.equal(canEditComponent({}, undefined), false);
});

test('a bound class is locked, a text class is editable', () => {
	assert.equal(classText({ className: 'card wide' }), 'card wide');
	assert.equal(classText({ class: 'legacy' }), 'legacy');
	assert.equal(classText({}), '');
	assert.equal(classText(undefined), '');
	assert.equal(classText({ className: { ttExpr: ['if', '{on}', 'a', 'b'] } }), null);
	assert.equal(classText({ className: ['a', 'b'] }), null);
	// the element path names a bound class by its tag alone
	assert.equal(nodeLabel({ tag: 'section', props: { className: { ttExpr: ['concat', 'card ', '{tone}'] } } }), 'section');
	assert.equal(nodeLabel({ tag: 'section', props: { className: 'card wide' } }), 'section.card');
});

test('editing one attribute leaves the type and the bindings of the others', () => {
	const props = { width: 80, hidden: true, title: 'Old', href: { ttExpr: ['concat', '/p/', '{id}'] }, 'data-x': 'keep' };
	const shown = { width: '80', hidden: 'true', title: 'Old', 'data-x': 'keep' };
	const name = (attribute: string) => attribute;
	const edited = applyAttributeEdits(props, shown, { ...shown, title: 'New' }, name);
	assert.deepEqual(edited, { ...props, title: 'New' });
	assert.equal(edited.width, 80);
	assert.equal(edited.hidden, true);
	// removed in the editor: removed; added: written; a binding under the same name: kept
	const { 'data-x': _gone, ...rest } = shown;
	assert.deepEqual(applyAttributeEdits(props, shown, { ...rest, alt: '', href: '/typed' }, name), { width: 80, hidden: true, title: 'Old', href: props.href, alt: '' });
	assert.equal(applyAttributeEdits(props, shown, shown, name).width, 80);
});
