import assert from 'node:assert/strict';
import test from 'node:test';

import { COMPONENT_BLOCK_PROPS, sanitizeWebpageBlocks } from './registry';
import { templateToBlocks } from '../components/Builder/templateBlocks';

test('a component block keeps an anchor id and its data-tt-reveal binding', () => {
	const result = sanitizeWebpageBlocks([{
		id: 'cards', type: 'component', component: 'van-cards',
		props: { id: 'results', 'data-tt-reveal': '{query.focus}', 'data-tt-reveal-block': 'start', 'data-tt-reveal-behavior': 'smooth', onClick: 'alert(1)', style: { color: 'red' } }
	}]);
	assert.ok(result.ok);
	assert.deepEqual((result as any).blocks[0].props, { id: 'results', 'data-tt-reveal': '{query.focus}', 'data-tt-reveal-block': 'start', 'data-tt-reveal-behavior': 'smooth' }, 'other keys are ignored, as before');
	assert.deepEqual(COMPONENT_BLOCK_PROPS, ['id', 'data-tt-reveal', 'data-tt-reveal-block', 'data-tt-reveal-behavior']);
});

test('a wrong component block prop names its exact field and the allowed values', () => {
	const refuse = (props: unknown) => sanitizeWebpageBlocks([{ id: 'cards', type: 'component', component: 'van-cards', props }]) as any;
	assert.match(refuse({ id: '9 lives' }).error, /Block cards props\.id must be an HTML id/);
	assert.match(refuse({ 'data-tt-reveal': { nested: true } }).error, /Block cards props\.data-tt-reveal must be a string \(up to 512 characters\), number or boolean/);
	assert.match(refuse({ 'data-tt-reveal-block': 'sideways' }).error, /props\.data-tt-reveal-block must be start, center, end or nearest/);
	assert.match(refuse({ 'data-tt-reveal-behavior': 'instant' }).error, /props\.data-tt-reveal-behavior must be smooth or auto/);
	assert.match(refuse(['id']).error, /Block cards props must be an object \(allowed keys: id, data-tt-reveal/);
	assert.ok(sanitizeWebpageBlocks([{ id: 'cards', type: 'component', component: 'van-cards' }]).ok, 'props stay optional');
});

test('expanding a windowed, keyed ttEach keeps its window and keys', () => {
	let next = 0;
	const blocks = templateToBlocks({ ttEach: { arg: 'result.items', key: 'vin', max: 12, maxArg: 'query.limit', pageArg: 'query.page', node: { tag: 'article', children: ['{item.title}'] } } }, (kind) => `${kind}-${++next}`);
	assert.deepEqual(blocks[0].props, { itemsPath: 'result.items', transparent: true, templateEach: true, maxItems: 12, keyField: 'vin', maxArg: 'query.limit', pageArg: 'query.page' });
	const [paged] = templateToBlocks({ ttEach: { arg: 'result.items', node: 'x', after: { tag: 'nav' } } }, (kind) => kind);
	assert.equal(paged.children?.at(-1)?.part, 'after', 'an after node is its own editable block');
});
