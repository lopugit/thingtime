import assert from 'node:assert/strict';
import test from 'node:test';

import type { DomainsView } from '~/api/utils/domains/dnsRecords';
import { DOMAIN_BLOCKS } from './domainBlocks';
import { domainScope, draftOfRecord, EMPTY_DOMAIN_DRAFT, parseDomainsView } from './domainScope';

const view: DomainsView = {
	domain: 'ada.u.thingtime.com', available: true, allowance: 10,
	records: [
		{ id: 'a', type: 'A', name: 'api', host: 'api.ada.u.thingtime.com', value: '203.0.113.10', ttl: 1 },
		{ id: 'b', type: 'TXT', name: '', host: 'ada.u.thingtime.com', value: 'hello', ttl: 7200 }
	]
};
const base = { view, draft: null, draftError: '', busy: false, loading: false, error: null, confirmingId: null };

test('only a complete view is accepted', () => {
	assert.deepEqual(parseDomainsView(view), view);
	assert.equal(parseDomainsView({ ...view, records: null }), null);
	assert.equal(parseDomainsView({ ...view, allowance: undefined }), null);
	assert.equal(parseDomainsView(null), null);
	assert.equal(parseDomainsView({ ...view, records: [...view.records, { id: 1 }] })?.records.length, 2);
});

test('the plan and the server decide what the owner can do', () => {
	const state = (part: Partial<DomainsView>) => {
		const scope = domainScope({ ...base, view: { ...view, ...part } });
		return [scope.canAdd, scope.rows[0]?.editable ?? null, scope.notice];
	};
	assert.deepEqual(state({}), [true, true, '']);
	assert.deepEqual(state({ allowance: null }), [true, true, '']);
	assert.deepEqual(state({ allowance: 2 }).slice(0, 2), [false, true], 'a full plan can still edit');
	assert.match(String(state({ allowance: 2 })[2]), /Delete one to add another/);
	assert.deepEqual(state({ allowance: 0 }).slice(0, 2), [false, false]);
	assert.match(String(state({ allowance: 0 })[2]), /You can delete them/);
	assert.match(String(state({ allowance: 0, records: [] })[2]), /does not include/);
	assert.match(String(state({ available: false, records: [] })[2]), /not set up/);
	assert.match(String(state({ domain: null, records: [] })[2]), /no domain/);
});

test('the form shows the complete address while the name is typed', () => {
	const address = (name: string) => domainScope({ ...base, draft: { ...EMPTY_DOMAIN_DRAFT, name } }).address;
	assert.equal(address('Api'), 'api.ada.u.thingtime.com');
	assert.equal(address(''), 'ada.u.thingtime.com');
	assert.match(address('a b'), /^Use letters/);
	assert.deepEqual(draftOfRecord(view.records[0]), { id: 'a', type: 'A', name: 'api', value: '203.0.113.10', ttl: '' });
	assert.equal(draftOfRecord(view.records[1]).ttl, '7200');
	assert.equal(domainScope({ ...base, draft: draftOfRecord(view.records[0]) }).saveLabel, 'Save record');
});

test('loading keeps known records on screen and a cold start shows none', () => {
	const refreshing = domainScope({ ...base, loading: true });
	assert.deepEqual([refreshing.coldLoading, refreshing.rows.length, refreshing.saving], [false, 2, false]);
	const cold = domainScope({ ...base, view: null, loading: true });
	assert.deepEqual([cold.coldLoading, cold.empty, cold.notice, cold.canAdd], [true, false, '', false]);
});

test('every binding in the default layout names a scope field', () => {
	const scope = { domain: domainScope({ ...base, draft: EMPTY_DOMAIN_DRAFT }) } as Record<string, any>;
	const item = scope.domain.rows[0];
	const bindings = new Set<string>();
	const visit = (value: unknown, key = '') => {
		if (typeof value === 'string') {
			if (key === 'arg' || key === 'itemsPath') bindings.add(value);
			for (const match of value.matchAll(/\{([a-zA-Z.]+)\}/g)) bindings.add(match[1]);
		} else if (Array.isArray(value)) value.forEach((entry) => visit(entry));
		else if (value && typeof value === 'object') Object.entries(value).forEach(([name, entry]) => visit(entry, name));
	};
	visit(DOMAIN_BLOCKS);
	assert.ok(bindings.size > 15);
	for (const path of bindings) {
		const [root, field] = path.split('.');
		assert.ok(field in (root === 'item' ? item : scope[root]), path);
	}
	// No account data is baked into the stored layout.
	assert.doesNotMatch(JSON.stringify(DOMAIN_BLOCKS), /u\.thingtime\.com/);
});
