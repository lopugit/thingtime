import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sanitizeWebpageBlocks } from '~/schemas/registry';
import { allowsAuthoredHtmlAttribute, authoredHtmlPropName, HTML_ALLOWED_TAGS } from '../Kinds/htmlRenderPolicy';
import { settingsDocumentBlocks } from '../Settings/settingsDocument';
import { ELEMENT_PRESETS, ELEMENT_PRESET_GROUPS, matchesPreset } from './elementPresets';
import {
	blockLayout,
	canAddBlockChildren,
	collectBlockIds,
	findBlock,
	gridColumnsOf,
	insertBlockRelative,
	withLayoutCss,
	wrapBlock,
	type WebpageBlock
} from './webpageBlocks';

const text = (id: string): WebpageBlock => ({ id, type: 'text', text: `Content ${id}` });

test('every element preset makes an element block the server gate and settings hosts accept', () => {
	const keys = new Set<string>();
	for (const preset of ELEMENT_PRESETS) {
		assert.ok(!keys.has(preset.key), `duplicate preset key ${preset.key}`);
		keys.add(preset.key);
		assert.ok(ELEMENT_PRESET_GROUPS.includes(preset.group), preset.key);
		const block = preset.make(new Set());
		assert.equal(block.type, 'element', preset.key);
		assert.equal(block.tag, preset.tag, preset.key);
		assert.ok(HTML_ALLOWED_TAGS.has(block.tag!), preset.key);
		const ids = collectBlockIds([block]);
		assert.equal(ids.size, 1 + (block.children ? collectBlockIds(block.children).size : 0), `${preset.key} ids are unique`);
		const sanitized = sanitizeWebpageBlocks([block]);
		assert.equal(sanitized.ok, true, `${preset.key}: ${'error' in sanitized ? sanitized.error : ''}`);
		assert.deepEqual(settingsDocumentBlocks([block])[0].tag, block.tag);
	}
	for (const key of ['div', 'column', 'row', 'grid', 'section', 'link', 'span', 'paragraph', 'h2', 'image', 'ul', 'nav', 'header', 'footer', 'button', 'input', 'label'])
		assert.ok(keys.has(key), `missing preset ${key}`);
});

test('Column, Row and Grid are divs whose css sets the layout', () => {
	const make = (key: string) => ELEMENT_PRESETS.find(preset => preset.key === key)!.make(new Set());
	for (const kind of ['column', 'row', 'grid'] as const) {
		const block = make(kind);
		assert.equal(block.tag, 'div');
		assert.deepEqual(block.children, []);
		assert.equal(blockLayout(block)?.kind, kind);
		assert.ok(canAddBlockChildren(block));
	}
	assert.equal(make('row').css?.['flex-wrap'], 'wrap');
	assert.equal(gridColumnsOf(make('grid')), 2);
	assert.equal(blockLayout(make('div')), null);
	const link = make('link');
	assert.equal(link.props?.href, '/');
	assert.equal(link.text, 'Link');
	assert.deepEqual(make('ul').children?.map(child => child.tag), ['li', 'li']);
});

test('a link keeps href, target, rel, aria-label, title, id and class through the server gate', () => {
	const props = { href: 'https://example.com/a', target: '_blank', rel: 'noopener', 'aria-label': 'Example', title: 'Example', id: 'example-link', className: 'cta' };
	for (const name of Object.keys(props)) assert.ok(allowsAuthoredHtmlAttribute(authoredHtmlPropName(name), 'a'), name);
	assert.ok(allowsAuthoredHtmlAttribute(authoredHtmlPropName('class'), 'a'));
	const link = { ...ELEMENT_PRESETS.find(preset => preset.key === 'link')!.make(new Set()), props };
	const sanitized = sanitizeWebpageBlocks([link]);
	assert.equal(sanitized.ok, true);
	if (sanitized.ok) assert.deepEqual(sanitized.blocks[0].props, props);
});

test('preset search matches label, tag and keywords', () => {
	const link = ELEMENT_PRESETS.find(preset => preset.key === 'link')!;
	assert.ok(matchesPreset(link, 'anchor'));
	assert.ok(matchesPreset(link, ' A '));
	assert.ok(matchesPreset(link, 'link href'));
	assert.ok(!matchesPreset(link, 'image'));
	assert.ok(matchesPreset(link, ''));
});

test('blockLayout reads legacy containers and flex or grid elements', () => {
	assert.deepEqual(blockLayout({ id: 'c', type: 'container' }), { kind: 'column', reverse: false });
	assert.deepEqual(blockLayout({ id: 'c', type: 'container', direction: 'row' }), { kind: 'row', reverse: false });
	assert.deepEqual(blockLayout({ id: 'c', type: 'container', direction: 'grid', columns: 3 }), { kind: 'grid', reverse: false });
	assert.deepEqual(blockLayout({ id: 'e', type: 'element', tag: 'div', css: { display: 'flex' } }), { kind: 'row', reverse: false });
	assert.deepEqual(blockLayout({ id: 'e', type: 'element', tag: 'nav', css: { display: 'inline-flex', 'flex-direction': 'column-reverse' } }), { kind: 'column', reverse: true });
	assert.deepEqual(blockLayout({ id: 'e', type: 'element', tag: 'div', css: { display: 'grid' } }), { kind: 'grid', reverse: false });
	assert.equal(blockLayout({ id: 'e', type: 'element', tag: 'div', css: { display: 'block' } }), null);
	assert.equal(blockLayout({ id: 'e', type: 'element', tag: 'div' }), null);
	assert.equal(blockLayout(text('t')), null);
	assert.equal(blockLayout(null), null);
});

test('withLayoutCss switches layout and keeps unrelated declarations', () => {
	const css = { display: 'flex', 'flex-direction': 'row', 'flex-wrap': 'wrap', gap: '8px', padding: '12px' };
	const grid = withLayoutCss(css, 'grid')!;
	assert.equal(grid.display, 'grid');
	assert.equal(grid['flex-direction'], undefined);
	assert.equal(grid['flex-wrap'], undefined);
	assert.equal(grid.gap, '8px');
	assert.equal(grid.padding, '12px');
	assert.equal(gridColumnsOf({ id: 'g', type: 'element', css: grid }), 2);
	const column = withLayoutCss(grid, 'column')!;
	assert.equal(column['flex-direction'], 'column');
	assert.equal(column['grid-template-columns'], undefined);
	assert.deepEqual(withLayoutCss(css, null), { gap: '8px', padding: '12px' });
	assert.equal(withLayoutCss({ display: 'grid' }, null), undefined);
});

test('wrap and cross-axis insertion create valid layout divs the server accepts', () => {
	const blocks: WebpageBlock[] = [text('intro'), { id: 'list', type: 'container', direction: 'column', children: [text('a'), text('b')] }];
	for (const direction of ['column', 'row', 'grid'] as const) {
		const next = wrapBlock(blocks, 'a', direction);
		const wrapper = findBlock(next, 'list')!.children![0];
		assert.equal(wrapper.type, 'element');
		assert.equal(wrapper.tag, 'div');
		assert.equal(blockLayout(wrapper)?.kind, direction);
		assert.deepEqual(wrapper.children?.map(child => child.id), ['a']);
		assert.equal(sanitizeWebpageBlocks(next).ok, true);
	}
	const beside = insertBlockRelative([{ ...text('aligned'), align: 'center', maxWidth: 480 }], 'aligned', 'right', text('new'));
	assert.equal(beside[0].tag, 'div');
	assert.equal(blockLayout(beside[0])?.kind, 'row');
	assert.equal(beside[0].css?.['max-width'], '480px');
	assert.equal(beside[0].css?.['align-self'], 'center');
	assert.deepEqual(beside[0].children?.map(child => child.id), ['aligned', 'new']);
	assert.equal(sanitizeWebpageBlocks(beside).ok, true);
});

test('relative insertion treats a flex or grid div like the matching container', () => {
	const row: WebpageBlock[] = [{ id: 'row', type: 'element', tag: 'div', css: { display: 'flex' }, children: [text('a'), text('b')] }];
	assert.deepEqual(findBlock(insertBlockRelative(row, 'a', 'right', text('new')), 'row')?.children?.map(child => child.id), ['a', 'new', 'b']);
	const column: WebpageBlock[] = [{ id: 'column', type: 'element', tag: 'div', css: { display: 'flex', 'flex-direction': 'column' }, children: [text('a'), text('b')] }];
	assert.deepEqual(findBlock(insertBlockRelative(column, 'b', 'above', text('new')), 'column')?.children?.map(child => child.id), ['a', 'new', 'b']);
	const grid: WebpageBlock[] = [{ id: 'grid', type: 'element', tag: 'div', css: { display: 'grid' }, children: [text('a'), text('b')] }];
	const wrapped = findBlock(insertBlockRelative(grid, 'a', 'below', text('new')), 'grid')!.children!;
	assert.equal(blockLayout(wrapped[0])?.kind, 'column');
	assert.equal(wrapped[1].id, 'b');
});
