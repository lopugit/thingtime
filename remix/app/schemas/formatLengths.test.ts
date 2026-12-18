import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_URL_PART_CHARS, PLATFORM_URL_MAX_CHARS, sanitizeWebpageBlocks, urlPartTooLong, validateThingtimeCrystal } from './registry';

// Formats keep their character patterns; length is not a product limit. Keys
// and routes that travel in an address stay within the CDN's 14 KB per URL.
test('keys, argument names, block ids, routes and field names keep their patterns but not their old lengths', () => {
	const longKey = `card-${'a'.repeat(400)}`;
	const longArg = `title_${'x'.repeat(400)}`;
	const component = validateThingtimeCrystal(['component'], {
		name: 'Card',
		componentKey: longKey,
		render: { tag: 'p', children: `{${longArg}}` },
		args: [{ name: longArg, type: 'string', default: 'hello' }]
	});
	assert.equal(component.ok, true, JSON.stringify(component).slice(0, 300));
	for (const bad of ['Card', 'card--two', 'card key'])
		assert.equal(validateThingtimeCrystal(['component'], { name: 'Card', componentKey: bad, render: { tag: 'p' } }).ok, false, bad);
	assert.equal(validateThingtimeCrystal(['component'], { name: 'Card', render: { tag: 'p' }, args: [{ name: '1st', type: 'string' }] }).ok, false);

	const blockId = `block-${'b'.repeat(400)}`;
	const blocks = sanitizeWebpageBlocks([{ id: blockId, type: 'component', component: longKey }]);
	assert.equal(blocks.ok, true, JSON.stringify(blocks).slice(0, 300));

	const route = `/${'docs/'.repeat(200)}page`;
	const page = validateThingtimeCrystal(['webpage'], { name: 'Docs', siteRoute: route, blocks: [] });
	assert.equal(page.ok, true, JSON.stringify(page).slice(0, 300));
	assert.equal(validateThingtimeCrystal(['webpage'], { name: 'Docs', siteRoute: '/Upper Case', blocks: [] }).ok, false);

	const field = `field_${'f'.repeat(400)}`;
	const schema = validateThingtimeCrystal(['schema'], { name: 'Long fields', fields: [{ name: field, type: 'string' }] });
	assert.equal(schema.ok, true, JSON.stringify(schema).slice(0, 300));
});

test('a route or key past what one URL can carry is refused, because it could never be opened', () => {
	assert.equal(MAX_URL_PART_CHARS, PLATFORM_URL_MAX_CHARS - 1024);
	const route = validateThingtimeCrystal(['webpage'], { name: 'Docs', siteRoute: `/${'a'.repeat(MAX_URL_PART_CHARS)}`, blocks: [] });
	const key = validateThingtimeCrystal(['component'], { name: 'Card', componentKey: 'a'.repeat(MAX_URL_PART_CHARS + 1), render: { tag: 'p' } });
	for (const [field, result] of [['siteRoute', route], ['componentKey', key]] as const) {
		assert.equal(result.ok, false);
		// The refusal names the URL bound, not a pattern the value already meets.
		assert.match(JSON.stringify(result), new RegExp(`${field} is longer than one link can carry.*14 KB`));
	}
	assert.equal(urlPartTooLong('pageKey').includes(MAX_URL_PART_CHARS.toLocaleString('en')), true);
});
