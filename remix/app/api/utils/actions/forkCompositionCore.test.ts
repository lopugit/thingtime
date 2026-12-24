import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteComposition, rewriteCopiedActionIds } from './forkCompositionCore';
import { sanitizeActionCrystal } from '../../../schemas/registry';
import { resolveTemplate } from '../../../components/ComponentsLibrary/componentTemplate';
import { compositionReferences, storedComponentScope } from './sharedCompositionCore';

test('collection source Actions are exported and remapped in nested row templates for HTML and Chakra', () => {
	for (const tag of [{ tag: 'tt-collection' }, { chakra: 'Collection' }]) {
		const original = { render: { ...tag, props: { source: { action: 'outer', inputs: { value: 'outer' } }, itemTemplate: { ttTemplate: { ...tag, props: { source: { action: 'inner', inputs: { id: '{item.id}' } } } } } } } };
		assert.deepEqual(compositionReferences(['component'], original).map((ref) => ref.ref), ['outer', 'inner']);
		const copy = rewriteComposition(['component'], original, (_kind, ref) => `copy-${ref}`);
		assert.deepEqual(compositionReferences(['component'], copy).map((ref) => ref.ref), ['copy-outer', 'copy-inner']);
		assert.equal(copy.render.props.source.inputs.value, 'outer');
		assert.equal(copy.render.props.itemTemplate.ttTemplate.props.source.inputs.id, '{item.id}');
		assert.deepEqual(compositionReferences(['component'], { render: { ...tag, props: { source: { action: '{item.id}' }, metadata: { source: { action: 'fake' } } } } }), []);
	}
});

test('forks preserve argument programs while rebinding each saved instance and fork-of-fork', () => {
	const original = {
		savedArgs: { action: 'default', label: 'draw-default' },
		render: { tag: 'button', ttAction: 'draw-{action}', ttActionInputs: { note: '{label}' }, children: ['{label}'] }
	};
	const contexts = [undefined, { action: 'one' }, { action: 'two' }];
	const copy = rewriteComposition(['component'], original, (_kind, ref) => (ref.startsWith('draw-') ? `copy-${ref}` : ref), contexts);
	const second = rewriteComposition(['component'], copy, (_kind, ref) => (ref.startsWith('copy-draw-') ? `second-${ref}` : ref), contexts);
	for (const [doc, prefix] of [
		[copy, 'copy-'],
		[second, 'second-copy-']
	] as const) {
		assert.equal(doc.render.ttAction, 'draw-{action}');
		assert.deepEqual(doc.savedArgs, original.savedArgs);
		for (const args of contexts) {
			const result: any = resolveTemplate(doc.render, storedComponentScope(doc, args));
			assert.equal(result.props['data-tt-action'], `${prefix}draw-${args?.action || 'default'}`);
			assert.equal(result.props['data-tt-action-inputs'], '{"note":"draw-default"}');
			assert.deepEqual(result.children, ['draw-default']);
			assert.equal(result.ttActionRefs, undefined);
			assert.deepEqual(
				compositionReferences(['component'], doc, args).map(({ ref }) => ref),
				[`${prefix}draw-${args?.action || 'default'}`]
			);
		}
	}
	assert.equal((original.render as any).ttActionRefs, undefined);
});

test('forks rewrite executable references and capability scopes without rewriting ordinary content', () => {
	const original = {
		name: 'child',
		steps: [
			{ op: 'actions.invoke', action: 'child' },
			{ op: 'return', value: 'child' }
		],
		capabilities: [{ capability: 'actions.invoke', actions: ['child'] }]
	};
	const copy = rewriteComposition(['action'], original, (_kind, ref) => (ref === 'child' ? 'copy-child' : ref));
	assert.equal(copy.steps[0].action, 'copy-child');
	assert.deepEqual(copy.capabilities[0].actions, ['copy-child']);
	assert.equal(copy.steps[1].value, 'child');
	assert.equal(copy.name, 'child');
	assert.equal(original.steps[0].action, 'child');
});

test('forks retarget nested components and conditional controls', () => {
	assert.equal(
		rewriteComposition(
			['webpage'],
			{ blocks: [{ type: 'container', children: [{ type: 'component', component: 'card', source: { action: 'load' } }] }] },
			(_kind, ref) => `copy-${ref}`
		).blocks[0].children[0].source.action,
		'copy-load'
	);
	assert.equal(
		rewriteComposition(['component'], { render: { ttIf: { then: { ttAction: 'draw' } } } }, (_kind, ref) => `copy-${ref}`).render.ttIf.then.ttAction,
		'copy-draw'
	);
});

test('copied schema buttons run the copied action, without changing data or the original', () => {
	const original = { render: { children: [{ ttAction: 'draw', ttActionInputs: { note: 'draw' } }] } };
	const copy = rewriteComposition(['schema'], original, (_kind, ref) => `copy-${ref}`);
	assert.equal(copy.render.children[0].ttAction, 'copy-draw');
	assert.equal(copy.render.children[0].ttActionInputs.note, 'draw');
	assert.equal(original.render.children[0].ttAction, 'draw');
});

test('copied collection rows and dialog completion bindings follow the copied actions', () => {
	const original = {
		render: {
			tag: 'tt-collection',
			props: {
				itemsPath: 'result.rows',
				itemTemplate: { ttTemplate: { tag: 'tt-dialog', props: { closeOnAction: 'save' }, children: [{ tag: 'button', ttAction: 'save' }] } }
			}
		}
	};
	const copy = rewriteComposition(['component'], original, (_kind, ref) => (ref === 'save' ? 'copy-save' : ref));
	assert.equal(copy.render.props.itemTemplate.ttTemplate.props.closeOnAction, 'copy-save');
	assert.equal(copy.render.props.itemTemplate.ttTemplate.children[0].ttAction, 'copy-save');
	assert.deepEqual(compositionReferences(['component'], copy), [{ kind: 'action', ref: 'copy-save' }]);
	assert.equal(original.render.props.itemTemplate.ttTemplate.children[0].ttAction, 'save');
});

test('private copies rebind only literal map sources and preserve independently bound marker actions', () => {
	const props = {
		favouritesSource: { action: 'source', inputs: { label: 'source', id: '{item.id}' } },
		routeSource: { action: '{item.action}' },
		pointsSource: { action: 'points-source', inputs: { label: 'points-source' }, itemsPath: 'points', refresh: 'interval', intervalMs: 30000 },
		points: [{ action: 'row-action' }]
	};
	const copiedId = (_kind: string, ref: string) => `copy-${ref}`;
	const expected = { ...props, favouritesSource: { ...props.favouritesSource, action: 'copy-source' },
		pointsSource: { ...props.pointsSource, action: 'copy-points-source' } };
	const component = { render: { tag: 'tt-mapbox', props } };
	const componentCopy = rewriteComposition(['component'], component, copiedId);
	assert.deepEqual(componentCopy.render.props, expected);
	assert.deepEqual(compositionReferences(['component'], componentCopy), [{ kind: 'action', ref: 'copy-source' }, { kind: 'action', ref: 'copy-points-source' }]);
	const webpage = { blocks: [{ type: 'element', tag: 'tt-mapbox', props: { ...props, 'data-tt-action': 'marker-action' } }] };
	const pageCopy = rewriteComposition(['webpage'], webpage, copiedId);
	assert.deepEqual(pageCopy.blocks[0].props, { ...expected, 'data-tt-action': 'copy-marker-action' });
	assert.deepEqual(rewriteComposition(['webpage'], pageCopy, copiedId).blocks[0].props, {
		...expected, favouritesSource: { ...props.favouritesSource, action: 'copy-copy-source' },
		pointsSource: { ...props.pointsSource, action: 'copy-copy-points-source' },
		'data-tt-action': 'copy-copy-marker-action'
	});
	assert.equal(webpage.blocks[0].props.favouritesSource.action, 'source');
});

// ── ids inside the steps of a copied Action ──
const listId = 'a1b2c3d4-0000-4000-8000-000000000001', copiedListId = 'b1b2c3d4-0000-4000-8000-0000000000aa';
const otherId = 'c1b2c3d4-0000-4000-8000-000000000003';
const longerId = `${listId}-old`;
const copiedIds = new Map([[listId, copiedListId], ['demo-list', 'e1b2c3d4-0000-4000-8000-0000000000cc']]);
const http = { op: 'http.request', method: 'POST', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.28.0' };
const httpCan = [{ capability: 'http.request', endpoints: ['POST /api/v1/things'] }];
const invokeCan = [{ capability: 'actions.invoke', actions: ['child'] }];
const x = (...ttExpr: unknown[]) => ({ ttExpr });
const saved = (crystal: Record<string, any>) => {
	const checked = sanitizeActionCrystal({ name: 'Program', ...crystal });
	assert.ok(checked.ok === true, checked.ok === false ? checked.error : '');
	return checked.crystal;
};

// Every place a step holds a value, given one id. The copy has to be what an
// author would have written with the new id, so each row is its own expectation.
const stepForms: Record<string, (id: string) => Record<string, any>> = {
	'request query': (id) => ({ runtime: 'browser', capabilities: httpCan, steps: [{ ...http, query: { schemaId: id, sort: 'save' } }] }),
	'request body': (id) => ({ runtime: 'browser', capabilities: httpCan, steps: [{ ...http, query: {}, body: { crystal: { schemaId: id, ids: [id, 'x'], name: 'save it' } } }] }),
	'request path and its endpoint': (id) => ({ runtime: 'browser', capabilities: [{ capability: 'http.request', endpoints: [`POST /api/v1/things/${id}`] }], steps: [{ ...http, path: `/api/v1/things/${id}`, query: {} }] }),
	'browser compute, condition and message': (id) => ({ runtime: 'browser', steps: [
		{ op: 'compute', value: x('filter', [{ schemaId: id }], x('eq', '$item.schemaId', id)), when: x('ne', '', id) },
		{ op: 'fail', message: { ttConcat: ['Open ', `/things/${id}.`] }, when: x('isEmpty', '$step.1') },
		{ op: 'return', value: x('get', '$step.1', 0) }
	] }),
	'an address in text': (id) => ({ steps: [{ op: 'return', value: `/things?thingtime=${id}&next=%2Fp%2F${id}#top` }] }),
	'two in one text': (id) => ({ steps: [{ op: 'return', value: x('split', `${id},${id}`, ',') }] }),
	'an object key and a path to it': (id) => ({ steps: [{ op: 'compute', value: { [id]: 1, save: 2 } }, { op: 'return', value: [`$step.1.${id}`, x('get', '$step.1', id)] }] }),
	'each': (id) => ({ capabilities: invokeCan, steps: [{ op: 'each', action: 'child', list: [{ id }], inputs: { schemaId: id, item: x('get', '$item', 'id') } }] }),
	'actions.invoke': (id) => ({ capabilities: invokeCan, steps: [{ op: 'actions.invoke', action: 'child', inputs: { nested: { schemaId: x('coalesce', '', id) } }, when: x('eq', id, id) }] }),
	'things.create': (id) => ({ capabilities: [{ capability: 'things.create' }], steps: [{ op: 'things.create', schema: 'list', values: { list: id, tags: [id] } }] }),
	'things.search': (id) => ({ capabilities: [{ capability: 'things.read' }], steps: [{ op: 'things.search', where: { list: id }, match: { link: x('concat', '/', id) } }] }),
	'things.get and things.update': (id) => ({ capabilities: [{ capability: 'things.read' }, { capability: 'things.update' }], steps: [{ op: 'things.get', id: x('coalesce', '', id), ownedFolderId: id }, { op: 'things.update', id: '$step.1.id', values: { list: id } }] }),
	'an argument default and its choices': (id) => ({ inputs: [{ name: 'list', type: 'enum', values: [id, 'save it'], default: id }, { name: 'config', type: 'json', default: { list: id } }], steps: [{ op: 'return', value: '$input.list' }] })
};
for (const [name, program] of Object.entries(stepForms)) test(`a copied Action uses the copied Things: ${name}`, () => {
	const original = saved(program(listId)), before = JSON.stringify(original);
	const copy = rewriteCopiedActionIds(original, copiedIds);
	assert.deepEqual(copy, saved(program(copiedListId)));
	assert.deepEqual(saved(copy), copy, 'The copy passes the same checks unchanged');
	assert.equal(JSON.stringify(original), before);
	for (const id of [otherId, longerId]) assert.deepEqual(rewriteCopiedActionIds(saved(program(id)), copiedIds), saved(program(id)), 'Any other id stays');
	const again = new Map([[copiedListId, otherId]]);
	assert.deepEqual(rewriteCopiedActionIds(copy, again), saved(program(otherId)), 'A copy of a copy follows its own Things');
});

// The second half gives a Thing the hand-chosen id "save".
test('a copied Action keeps words, function names, field names and labels', () => {
	const words = saved({
		name: 'save', description: listId, forkOf: listId,
		inputs: [{ name: 'save', type: 'string', label: listId, description: listId }],
		capabilities: [{ capability: 'things.read' }, { capability: 'things.create', schemas: ['save'] }],
		steps: [
			{ op: 'things.search', where: { [listId]: 1 }, sort: { field: 'save', dir: 'asc' } },
			{ op: 'things.ensure', schema: 'save', key: '$input.save', values: { [listId]: '$input.save', save: 1 }, matchFields: ['save'] },
			{ op: 'return', value: { save: 'Press save. Then save/continue, or save-all.', add: x('add', 1, 2), url: '/save/?view=saved' } }
		]
	});
	const wordIds = new Map([...copiedIds, ['add', 'copied-add'], ['save', 'copied-save']]);
	assert.deepEqual(rewriteCopiedActionIds(words, copiedIds), words);
	const { url, ...prose } = rewriteCopiedActionIds(words, wordIds).steps[2].value;
	assert.deepEqual(prose, { save: 'Press save. Then save/continue, or save-all.', add: x('add', 1, 2) });
	assert.equal(url, '/copied-save/?view=saved');
	const chosen = saved({ steps: [{ op: 'return', value: ['demo-list', '/things?thingtime=demo-list&view=1', 'my demo-list', 'demo-list.png'] }] });
	assert.deepEqual(rewriteCopiedActionIds(chosen, copiedIds).steps[0].value, [copiedIds.get('demo-list'), `/things?thingtime=${copiedIds.get('demo-list')}&view=1`, 'my demo-list', 'demo-list.png']);
});
