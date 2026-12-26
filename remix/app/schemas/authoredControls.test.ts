import assert from 'node:assert/strict';
import test from 'node:test';
import { MARKER_LABEL_PLACE_REQUIREMENTS, usesMarkerLabelPlace, OVERLAY_PADDING_REQUIREMENTS, usesOverlayPadding, MARKER_OVERLAP_ORDER_REQUIREMENTS, usesMarkerOverlapOrder, AUTHORED_CONTROL_REQUIREMENTS, COMPONENT_ARGUMENT_BINDING_REQUIREMENTS, usesAuthoredControls, usesComponentArgumentBindings, usesMarkerOverlap } from './authoredControls';
import { sanitizeActionCrystal, sanitizeWebpageBlocks } from './registry';
import { validateRunInputs } from '../api/utils/actions/actionInputs';
import { capabilitySatisfies } from '../api/utils/capabilities/capabilityContract';

test('explicit argument bindings are detected independently and negotiate additive contracts', () => {
	assert.equal(usesComponentArgumentBindings({ args: { id: '{item.id}' } }), false);
	assert.equal(usesComponentArgumentBindings({ blocks: [{ type: 'component', argBindings: { id: '{item.id}' } }] }), true);
	assert.equal(usesComponentArgumentBindings({ blocks: [{ type: 'component', argBindings: {} }] }), false);
	const cycle: any = {}; cycle.children = [cycle];
	assert.equal(usesComponentArgumentBindings(cycle), false);
	for (const minimum of Object.values(COMPONENT_ARGUMENT_BINDING_REQUIREMENTS)) {
		assert.equal(capabilitySatisfies(minimum, minimum), true);
		assert.equal(capabilitySatisfies('1.0.0', minimum), false);
		assert.equal(capabilitySatisfies('2.0.0', minimum), false);
	}
});

test('typed Actions accept more than sixteen distinct inputs through save and execution validation', () => {
	const inputs = Array.from({ length: 40 }, (_, index) => ({ name: `field${index}`, type: 'json' }));
	const result = sanitizeActionCrystal({ name: 'Many fields', inputs, steps: [{ op: 'return', value: '$input.field39' }] });
	assert.equal(result.ok, true);
	if (!result.ok) return;
	assert.equal((result.crystal.inputs as unknown[]).length, 40);
	const validated = validateRunInputs(result.crystal.inputs as Record<string, unknown>[], { field39: { kind: 'rich-text', blocks: [] } });
	assert.equal(validated.ok, true);
	assert.equal(sanitizeActionCrystal({ name: 'Duplicate', inputs: [...inputs, inputs[0]], steps: [{ op: 'return', value: null }] }).ok, false);
});
test('both new intrinsic boundaries and editable child slots survive the stored page gate', () => {
	const result = sanitizeWebpageBlocks([{ id: 'menu', type: 'element', tag: 'tt-menu', props: { contextMenu: true }, children: [
		{ id: 'target', type: 'element', tag: 'div', props: { 'data-tt-menu-slot': 'target' }, children: [{ id: 'primary', type: 'element', tag: 'button', text: 'Primary' }] },
		{ id: 'content', type: 'element', tag: 'div', props: { 'data-tt-menu-slot': 'content' }, children: [{ id: 'editor', type: 'element', tag: 'tt-rich-text', props: { name: 'document', plainTextName: 'text', value: { kind: 'rich-text', blocks: [] } } }] }
	] }]);
	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.blocks[0].children?.[1].children?.[0].tag, 'tt-rich-text');
});
test('new authored contract discovery is cycle-safe and requirements reject old or breaking servers', () => {
	const cycle: any = { children: [] }; cycle.children.push(cycle);
	assert.equal(usesAuthoredControls(cycle), false);
	assert.equal(usesAuthoredControls({ render: { tag: 'tt-rich-text' } }), true);
	assert.equal(usesAuthoredControls({ inputs: Array.from({ length: 17 }, () => ({})) }), true);
	for (const minimum of Object.values(AUTHORED_CONTROL_REQUIREMENTS)) {
		assert.equal(capabilitySatisfies(minimum, minimum), true);
		assert.equal(capabilitySatisfies('1.0.0', minimum), false);
		assert.equal(capabilitySatisfies('2.0.0', minimum), false);
	}
});
test('valid large shared arrays do not become function argument limits during discovery', () => {
	const rows: unknown[] = Array(200_000).fill(0);
	assert.equal(usesAuthoredControls({ rows }), false);
	rows[0] = { tag: 'tt-rich-text' };
	assert.equal(usesAuthoredControls({ rows }), true);
});

test('React-parity Builder syntax is detected and negotiates the 1.23 runtime and 1.74 / 1.34 writers', async () => {
	const { BUILDER_PARITY_REQUIREMENTS, usesBuilderParity } = await import('./authoredControls');
	for (const crystal of [
		{ render: { ttTemplates: { card: { tag: 'div' } }, node: { ttUse: 'card' } } },
		{ render: { tag: 'div', children: [{ ttSlot: 'default' }] } },
		{ render: { ttExpr: ['add', 1, 2] } },
		{ render: { ttLet: { bind: { a: 1 }, node: '{a}' } } },
		{ render: { ttIf: { expr: ['gt', '{n}', 1], then: 'x' } } },
		{ render: { tag: 'tt-effect', props: { on: 'mount', run: { op: 'focus', target: 'q' } } } },
		{ render: { tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'media', target: 'clip', action: 'play' } } },
		{ render: { tag: 'select', ttActionInputs: { op: 'set', scope: 'page', key: 'sort', persist: 'local' } } },
		{ render: { tag: 'tt-style', props: { rules: [{ selector: '.a', declarations: { color: 'red' }, colorScheme: 'dark' }] } } },
		{ render: { tag: 'tt-style', props: { rules: [], keyframes: { fade: {} } } } },
		{ render: { tag: 'tt-dialog', props: { id: 'filters', trigger: false } } },
		{ blocks: [{ type: 'element', tag: 'button', props: { 'data-tt-action': '$ui', 'data-tt-action-inputs': '{"op":"dialog","target":"filters"}' } }] }
	])
		assert.equal(usesBuilderParity(crystal), true, JSON.stringify(crystal));
	for (const crystal of [
		{ render: { tag: 'div', children: ['{query.sort}'] } },
		{ render: { tag: 'tt-style', props: { rules: [{ selector: '.a', declarations: { color: 'red' }, maxWidth: 600 }] } } },
		{ render: { tag: 'button', ttActionInputs: { op: 'scroll', target: 'top' } } },
		{ render: { tag: 'tt-dialog', props: { title: 'x' } } }
	])
		assert.equal(usesBuilderParity(crystal), false, JSON.stringify(crystal));
	const cycle: any = {};
	cycle.children = [cycle];
	assert.equal(usesBuilderParity(cycle), false);
	assert.deepEqual(BUILDER_PARITY_REQUIREMENTS, { 'api.things': '1.74.0', 'api.things-update': '1.34.0', 'api.webpages-resolve': '1.23.0' });
	for (const minimum of Object.values(BUILDER_PARITY_REQUIREMENTS)) {
		assert.equal(capabilitySatisfies(minimum, minimum), true);
		assert.equal(capabilitySatisfies('1.22.0', minimum), false);
		assert.equal(capabilitySatisfies('2.0.0', minimum), false);
	}
});

test('focus, blur and scroll effects ask for the runtime that knows them', async () => {
	const { EFFECT_POINTER_REQUIREMENTS, usesEffectPointerTriggers } = await import('./authoredControls');
	assert.equal(usesEffectPointerTriggers({ render: { tag: 'tt-effect', props: { on: 'scroll', threshold: 0.5, run: { op: 'set', key: 'more' } } } }), true);
	assert.equal(usesEffectPointerTriggers({ render: { tag: 'tt-effect', props: { on: 'focus', run: { op: 'set', key: 'used' } } } }), true);
	assert.equal(usesEffectPointerTriggers({ render: { tag: 'tt-effect', props: { on: 'mount', run: { op: 'focus', target: 'q' } } } }), false);
	assert.equal(usesEffectPointerTriggers({ render: { tag: 'button', props: { on: 'scroll' } } }), false);
	assert.equal(EFFECT_POINTER_REQUIREMENTS['api.webpages-resolve'], '1.32.0');
	assert.equal(capabilitySatisfies('1.32.0', EFFECT_POINTER_REQUIREMENTS['api.webpages-resolve']), true);
	assert.equal(capabilitySatisfies('1.31.0', EFFECT_POINTER_REQUIREMENTS['api.webpages-resolve']), false);
});

test('map line and marker-order props negotiate as authored controls', () => {
	for (const key of ['markerOrderPath', 'routeColor', 'routeSegments']) assert.equal(usesAuthoredControls({ blocks: [{ tag: 'tt-mapbox', props: { [key]: 'x' } }] }), true, key);
	assert.equal(usesAuthoredControls({ blocks: [{ tag: 'tt-mapbox', props: { route: {} } }] }), false);
	const props = { markerOrderPath: 'item.zIndex', routeColor: 'var(--route)', routeSegments: [{ id: 'a', points: [[1, 2], [3, 4]], color: { ttArg: 'item.color' }, dashed: true }, { id: 'b', geometry: { ttArg: 'result.line' } }] };
	const saved = sanitizeWebpageBlocks([{ id: 'map', type: 'element', tag: 'tt-mapbox', props }]);
	assert.equal(saved.ok, true);
	if (saved.ok) assert.deepEqual(saved.blocks[0].props, props);
});

test('overlap groups, their part and ranges negotiate a server and runtime that know them', () => {
	assert.equal(usesMarkerOverlap({ blocks: [{ tag: 'tt-mapbox', props: { markerOverlap: 'group' } }] }), true);
	assert.equal(usesMarkerOverlap({ render: { tag: 'tt-mapbox', children: [{ tag: 'b', part: 'overlap' }] } }), true);
	assert.equal(usesMarkerOverlap({ render: { tag: 'p', children: [{ ttExpr: ['coalesce', { ttExpr: ['ranges', '{rows}'] }, 1] }] } }), true);
	assert.equal(usesMarkerOverlap({ blocks: [{ tag: 'tt-mapbox', props: { markerGroupPath: 'item.id' } }, { tag: 'p', text: 'ranges overlap' }] }), false);
});

test('grid order and hidden labels on a map are saved and need a runtime that knows them', () => {
	const label = { id: 'name', type: 'element', tag: 'span', props: { 'data-tt-map-overlap-label': 'true' }, text: '{point.label}' };
	const props = { markerOverlap: 'group', markerOverlapOrderPath: 'item.position', markerOverlapLabels: 'hide' };
	const saved = sanitizeWebpageBlocks([{ id: 'map', type: 'element', tag: 'tt-mapbox', props, children: [label] }]);
	assert.equal(saved.ok, true);
	if (saved.ok) { assert.deepEqual(saved.blocks[0].props, props); assert.deepEqual(saved.blocks[0].children?.[0].props, label.props); }
	for (const key of ['markerOverlapOrderPath', 'markerOverlapLabels']) assert.equal(usesMarkerOverlapOrder([{ tag: 'tt-mapbox', props: { [key]: 'x' } }]), true, key);
	assert.equal(usesMarkerOverlapOrder([{ tag: 'tt-mapbox', props: { markerOverlap: 'group', markerOrderPath: 'item.z' } }]), false);
	const minimum = MARKER_OVERLAP_ORDER_REQUIREMENTS['api.webpages-resolve'];
	assert.equal(capabilitySatisfies('1.40.0', minimum), false);
	assert.equal(capabilitySatisfies('1.41.0', minimum), true);
	assert.equal(capabilitySatisfies('1.50.0', minimum), true);
	assert.equal(capabilitySatisfies('2.0.0', minimum), false);
});

test('placed labels on a map are saved as written and need a runtime that places them', () => {
	const label = { id: 'name', type: 'element', tag: 'span', part: 'overlap', props: { 'data-tt-map-overlap-label': 'true' }, text: '{markerGroup.count}' };
	const props = { markerOverlap: 'group', markerOverlapLabels: 'place' };
	const saved = sanitizeWebpageBlocks([{ id: 'map', type: 'element', tag: 'tt-mapbox', props, children: [label] }]);
	assert.equal(saved.ok, true);
	if (saved.ok) { assert.deepEqual(saved.blocks[0].props, props); assert.deepEqual(saved.blocks[0].children?.[0].props, label.props); }
	assert.equal(usesMarkerLabelPlace([{ tag: 'tt-mapbox', props }]), true);
	for (const value of ['hide', 'show']) assert.equal(usesMarkerLabelPlace([{ tag: 'tt-mapbox', props: { ...props, markerOverlapLabels: value } }]), false, value);
	assert.equal(usesMarkerOverlapOrder([{ tag: 'tt-mapbox', props }]), true, 'and the runtime that knows the option');
	const minimum = MARKER_LABEL_PLACE_REQUIREMENTS['api.webpages-resolve'];
	for (const [actual, fits] of [['1.49.0', false], ['1.50.0', true], ['1.60.0', true], ['2.0.0', false]] as const) assert.equal(capabilitySatisfies(actual, minimum), fits, actual);
});

test('overlayPadding on a map is saved as written and needs a runtime that knows it', () => {
	const props = { fitPadding: { bottom: '65%' }, overlayPadding: { top: 0, right: 0, bottom: '{query.sheet}', left: 0 } };
	const saved = sanitizeWebpageBlocks([{ id: 'map', type: 'element', tag: 'tt-mapbox', props }]);
	assert.equal(saved.ok, true);
	if (saved.ok) assert.deepEqual(saved.blocks[0].props, props);
	assert.equal(usesOverlayPadding([{ tag: 'tt-mapbox', props }]), true);
	assert.equal(usesOverlayPadding([{ tag: 'tt-mapbox', props: { fitPadding: 24 } }]), false);
	const minimum = OVERLAY_PADDING_REQUIREMENTS['api.webpages-resolve'];
	for (const [actual, fits] of [['1.45.0', false], ['1.48.0', true], ['1.60.0', true], ['2.0.0', false]] as const) assert.equal(capabilitySatisfies(actual, minimum), fits, actual);
});
