import assert from 'node:assert/strict';
import test from 'node:test';
import { compositionReferences } from '~/api/utils/actions/sharedCompositionCore';
import { capabilitySatisfies } from '~/api/utils/capabilities/capabilityContract';
import { validateThingtimeCrystal } from '~/schemas/registry';
import {
	nextWebpageActivationBoundary, parseWebpageActivation, savedPageActivation, webpageActivationKey,
	actionActivationWriteMinimum, webpageActivationQuery, stableActivationEnsureBatch, stableActivationEnsureKey, WEBPAGE_ACTIVATION_REQUIREMENTS
} from '~/schemas/webpageActivation';
import { createTemplateResolver, writtenRecord } from '../ComponentsLibrary/componentTemplate';
import { activationMayHaveWritten, ensuredThings, awaitedInputs } from './activationWait';
import { buildActionRunBody } from '../Actions/actionRunRequest';
import { finishBrowserAction } from '../Actions/actionFlowResult';

const authored = {
	action: 'ensure-daily', cadence: 'day', timeZone: 'Australia/Melbourne',
	dayInput: 'day', inputs: { enabled: false, width: 0 }, queryResult: { selectedId: 'record.id' }
};
test('the webpage write gate saves only an exact, literal activation binding', () => {
	const result = validateThingtimeCrystal(['webpage'], { name: 'Daily desk', blocks: [], activationAction: authored });
	assert.ok(result.ok);
	assert.deepEqual(result.crystal.activationAction, authored);
	for (const invalid of [
		{ ...authored, timeZone: 'Unreal/Nowhere' },
		{ ...authored, cutoffTime: '24:00' },
		{ ...authored, cutoffTime: '18:30\n' },
		{ ...authored, cutoffTime: { thingId: 'settings', schemaId: 'settings-schema', field: 'cutoff.nested' } },
		{ ...authored, action: '{query.action}' },
		{ ...authored, inputs: { day: '2026-01-01' } },
		{ ...authored, queryResult: { key: 'record.id' } },
		{ ...authored, queryResult: { selectedId: 'constructor.id' } },
		{ ...authored, readAfter: 'list-today' },
		{ ...authored, readAfter: ['{query.action}'] },
		{ ...authored, cadence: 'open' }
	]) assert.equal(validateThingtimeCrystal(['webpage'], { name: 'Daily desk', blocks: [], activationAction: invalid }).ok, false);
});

test('activation uses the authored civil date and rolls across a DST-short day', () => {
	const binding = { ...parseWebpageActivation(authored)!, cutoffTime: '00:00' };
	const now = Date.parse('2026-10-03T14:00:00Z');
	const boundary = Date.parse('2026-10-04T13:00:00Z');
	assert.equal(webpageActivationKey(binding, now - 1), '2026-10-03');
	assert.equal(webpageActivationKey(binding, now), '2026-10-04');
	assert.equal(webpageActivationKey(binding, boundary), '2026-10-05');
	assert.ok(Math.abs(nextWebpageActivationBoundary(binding, now)! - boundary) <= 1000);
});

test('a non-midnight cutoff advances once, including skipped and repeated local times', () => {
	const binding = { ...parseWebpageActivation(authored)!, cutoffTime: '02:30' };
	for (const [instant, before, after] of [
		['2026-11-10T15:30:00Z', '2026-11-11', '2026-11-12'],
		['2026-10-03T16:00:00Z', '2026-10-04', '2026-10-05'],
		['2026-04-04T15:30:00Z', '2026-04-05', '2026-04-06']
	]) {
		const boundary = Date.parse(instant);
		assert.equal(webpageActivationKey(binding, boundary - 1), before);
		assert.equal(webpageActivationKey(binding, boundary), after);
		assert.equal(nextWebpageActivationBoundary(binding, boundary - 1), boundary);
	}
	assert.equal(webpageActivationKey(binding, Date.parse('2026-04-04T16:05:00Z')), '2026-04-06');
});

test('activation adopts only declared scalar result paths and never sends caller inputs', () => {
	const binding = parseWebpageActivation(authored)!;
	assert.deepEqual(webpageActivationQuery(binding, { record: { id: 'route', extra: 'ignored' }, key: 'secret' }), { selectedId: 'route' });
	assert.deepEqual(webpageActivationQuery(binding, { record: { id: { route: 'bad' } } }), {});
	assert.deepEqual(webpageActivationQuery(binding, Object.create({ record: { id: 'inherited' } })), {});
	assert.deepEqual(buildActionRunBody({
		action: authored.action, source: 'activation', activationPageId: 'page',
		activationPageRevision: '2026-11-08T00:00:00.000Z', activationOnceKey: '2026-11-09', inputs: { day: 'wrong' }
	}), { action: authored.action, source: 'activation', activationPageId: 'page',
		activationPageRevision: '2026-11-08T00:00:00.000Z', activationOnceKey: '2026-11-09' });
});

test('only a page that can still run and was saved again is a changed page', () => {
	const asked = { userId: 'owner', pageId: 'page', action: authored.action, revision: '2026-11-08T00:00:00.000Z' };
	const page = { id: 'page', author: { id: 'owner' }, thingtime: ['webpage'], acl: ['tt:user'], updatedAt: asked.revision, crystal: { activationAction: authored } };
	assert.deepEqual(savedPageActivation(page, asked), { binding: parseWebpageActivation(authored), changed: false });
	const saved = { ...page, updatedAt: '2026-11-08T00:01:00.000Z' };
	assert.equal(savedPageActivation(saved, asked)?.changed, true);
	for (const other of [{ id: 'other' }, { author: { id: 'other' } }, { author: null }, { thingtime: ['data'] }, { acl: ['tt:all'] }, { acl: ['tt:user', 'tt:friends'] }, { executionHeld: true },
		{ crystal: { activationAction: authored, siteRoute: '/home' } }, { crystal: {} }, { crystal: { activationAction: { ...authored, action: 'another' } } }])
		assert.equal(savedPageActivation({ ...saved, ...other }, asked), null, JSON.stringify(other));
});

test('activation negotiates both additive capabilities and rejects prior or breaking contracts', () => {
	for (const [feature, prior] of [['api.actions-run', '1.44.0'], ['api.webpages-resolve', '1.14.0']] as const) {
		const minimum = WEBPAGE_ACTIVATION_REQUIREMENTS[feature];
		assert.equal(capabilitySatisfies(prior, minimum), false);
		assert.equal(capabilitySatisfies(minimum, minimum), true);
		assert.equal(capabilitySatisfies(minimum.replace(/0$/, '1'), minimum), true);
		assert.equal(capabilitySatisfies('2.0.0', minimum), false);
	}
});

test('scheduled writes negotiate additive support and automatic batches bind only verified days', () => {
	const each = { ttExpr: ['civilDateRange', '$input.day', '$step.1.crystal.count'] };
	const steps = [{ op: 'things.ensure', key: '$item', each }];
	assert.equal(actionActivationWriteMinimum({ steps }, 'api.things'), '1.57.0');
	assert.equal(actionActivationWriteMinimum({ activationAction: authored }, 'api.things'), '1.56.0');
	assert.equal(actionActivationWriteMinimum({ activationAction: { ...authored, cutoffTime: '14:30' } }, 'api.things-update'), '1.23.0');
	assert.equal(actionActivationWriteMinimum({ activationAction: { ...authored, cutoffTime: '14:30', readAfter: [] } }, 'api.things'), '1.86.0');
	assert.equal(actionActivationWriteMinimum({ activationAction: { ...authored, readAfter: ['list-today'] } }, 'api.things-update'), '1.46.0');
	assert.equal(stableActivationEnsureBatch('$item', each, 'day'), true);
	assert.equal(stableActivationEnsureBatch('$item', { ttExpr: ['civilDateRange', '$input.other', 30] }, 'day'), false);
	assert.equal(stableActivationEnsureBatch('$index', each, 'day'), false);
	assert.equal(stableActivationEnsureBatch('$item', ['2026-11-11'], 'day'), false);
});

test('automatic ensure can only use a literal identity or the bound day', () => {
	for (const key of ['per-account', '$$literal', '$input.day']) assert.equal(stableActivationEnsureKey(key, 'day'), true);
	for (const key of ['$now', '$input.other', '$step.1.value', { ttExpr: ['random'] }, { ttConcat: ['prefix-', '$input.day'] }])
		assert.equal(stableActivationEnsureKey(key, 'day'), false);
	assert.equal(stableActivationEnsureKey('$input.day'), false);
});

test('a private activation does not add a shared composition dependency', () => {
	assert.deepEqual(compositionReferences(['webpage'], {
		activationAction: authored,
		blocks: [{ id: 'display', type: 'component', component: 'editable-display' }]
	}).map(({ kind, ref }) => ({ kind, ref })), [{ kind: 'component', ref: 'editable-display' }]);
});

test('readAfter is saved once per Action, and an empty list is kept: it says that no other source depends on the run', () => {
	for (const [readAfter, saved] of [[['list-today', 'list-today'], ['list-today']], [[], []]]) {
		const result = validateThingtimeCrystal(['webpage'], { name: 'Daily desk', blocks: [], activationAction: { ...authored, readAfter } });
		assert.ok(result.ok);
		assert.deepEqual((result.crystal.activationAction as { readAfter?: string[] }).readAfter, saved);
	}
});

test('a run counts as read-only only when its trace shows every step', () => {
	const step = (op: string, more = {}) => ({ step: '1', op, ms: 1, ...more });
	for (const trace of [[], [step('things.search'), step('things.get'), step('compute'), step('return')], [step('things.ensure', { note: 'skipped' })], [step('things.ensure', { status: 'skipped' })]])
		assert.equal(activationMayHaveWritten({ trace }), false);
	for (const run of [undefined, null, {}, { trace: 'none' }, { trace: [null] }, { trace: [step('things.ensure')] }, { trace: [step('http.request')] }, { trace: [step('later.step')] },
		{ trace: Array.from({ length: 60 }, () => step('compute')) }]) assert.equal(activationMayHaveWritten(run), true);
});

test('an ensure step only read when it answers with a Thing known before the page opened', () => {
	const run = (...steps: Record<string, unknown>[]) => ({ trace: [...steps.map((more) => ({ step: '1', op: 'things.ensure', ms: 1, ...more })), { step: '9', op: 'return', ms: 0 }] });
	const known = new Set(ensuredThings(run({ target: 'today' }, { target: 'settings' })));
	assert.deepEqual([...known], ['today', 'settings']);
	assert.equal(activationMayHaveWritten(run({ target: 'today' }), known), false);
	assert.equal(activationMayHaveWritten(run({ target: 'settings' }, { target: 'today' }), known), false);
	// Made again after a deletion, another day, a batch, and nothing known.
	for (const other of [run({ target: 'new' }), run({ target: 'today' }, { target: 'new' }), run({ target: 'today' }, { note: '2 items' }), run({})])
		assert.equal(activationMayHaveWritten(other, known), true);
	assert.equal(activationMayHaveWritten(run({ target: 'today' })), true);
	assert.equal(activationMayHaveWritten({ trace: [{ step: '1', op: 'things.create', ms: 1, target: 'today' }] }, known), true, 'only an ensure step finds a Thing');
	assert.deepEqual(ensuredThings(run({ note: '2 items' })), []);
	assert.deepEqual(ensuredThings(undefined), []);
});

test('a browser run leaves the sources as they are only when each of its requests is known to read', async () => {
	const run = async (requests: [method: string, path: string, more?: Record<string, unknown>][]) => {
		const answer = await finishBrowserAction({ ok: true, status: 'prepared', execution: 'browser', actionId: 'pick', viewer: { id: 'owner' }, inputs: {}, program: {
			name: 'Pick', runtime: 'browser', capabilities: [{ capability: 'http.request', endpoints: [...new Set(requests.map(([method, path]) => `${method} ${path}`))] }],
			steps: [...requests.map(([method, path, more]) => ({ op: 'http.request', method, path, feature: 'api.things', minimumVersion: '1.0.0', ...(method === 'GET' ? {} : { body: {} }), ...more })), { op: 'return', value: { id: 'one' } }]
		} }, { assertIdentity: () => {}, prepare: async () => { throw new Error('No child expected'); },
			request: async (step) => ({ things: [{ id: String(step.query.cursor ?? 'first') }], nextCursor: step.query.cursor ? null : 'second' }) });
		assert.equal(answer.status, 'ok', answer.error);
		return answer;
	};
	const things: [string, string] = ['GET', '/api/v1/things'];
	const paged = await run([[...things, { pagination: { itemsPath: 'things', cursorPath: 'nextCursor', cursorParam: 'cursor' } }]]);
	assert.equal(paged.trace.filter((step: { op: string }) => step.op === 'http.request').length, 2, 'the second page is a step of its own');
	assert.equal(activationMayHaveWritten(paged), false);
	assert.equal(activationMayHaveWritten(await run([things, ['GET', '/api/v1/things/search']])), false);
	assert.equal(activationMayHaveWritten(await run([['POST', '/api/v1/things', { when: false }]])), false, 'a skipped write');
	for (const other of [['POST', '/api/v1/things'], ['GET', '/api/v1/things-get'], ['GET', '/api/v1/moderation/sweep']] as [string, string][])
		assert.equal(activationMayHaveWritten(await run([things, other])), true, other.join(' '));
});

test('a source waits only for a key that it names in what is saved', () => {
	const activation = { pending: true, keys: new Set(['selectedId']), sources: new Set(['list-today']), ensured: new Set<string>() };
	const names = (inputs: unknown, bindings?: Record<string, unknown>, action = 'read') => awaitedInputs(activation, action, { inputs, bindings });
	assert.deepEqual(names({ id: '{query.selectedId}', size: 5 }), ['id']);
	assert.deepEqual(names({ id: { ttArg: 'query.selectedId' } }), ['id']);
	assert.deepEqual(names({ id: '{itemId}' }, { itemId: '{query.selectedId}' }), ['id']);
	assert.deepEqual(names({ size: 5 }, undefined, 'list-today'), []);
	for (const inputs of [undefined, {}, { id: '{query.selectedIdentity}' }, { id: '{query.other}' }, { id: '{item.query.selectedId}' }, { id: '{query}' }, { id: 'selectedId' }])
		assert.equal(names(inputs), null);
	assert.equal(names({ size: '{size}' }, { itemId: '{query.selectedId}' }), null, 'an argument that the source does not read');
	assert.equal(awaitedInputs(undefined, 'list-today', { inputs: { id: '{query.selectedId}' } }), null);
});

test('a resolved list source still shows which page state its author named', () => {
	const source = { action: 'list-entries', inputs: { parent: '{query.selectedId}' } };
	const drawn = createTemplateResolver()({ tag: 'section', children: [{ tag: 'tt-collection', props: { source } }] }, { query: { selectedId: 'one' } }) as any;
	const resolved = drawn.children[0].props.source;
	assert.deepEqual(resolved.inputs, { parent: 'one' });
	assert.equal(writtenRecord(resolved), source);
	assert.equal(writtenRecord(createTemplateResolver()(resolved, {}) as any), source);
});
