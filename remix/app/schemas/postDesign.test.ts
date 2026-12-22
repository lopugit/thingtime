import assert from 'node:assert/strict';
import test from 'node:test';
import { validateThingtimeCrystal } from './registry';
import { POST_DESIGN_REQUIREMENTS } from '../components/Feed/postDesign';
import { createApiCapabilitiesManifest } from '../docs/apiDocs';
import { capabilitySatisfies } from '../api/utils/capabilities/capabilityContract';

// crystal.renderArgs (any Thing) and crystal.thingFrame (posts and rich
// comments) — the author's choice of how a post is drawn (Feed/postDesign.ts).

const validate = (kinds: string[], input: Record<string, unknown>): any => validateThingtimeCrystal(kinds, { type: 'text', text: 'hello', ...input });
const crystalOf = (result: any) => {
	assert.equal(result.ok, true, JSON.stringify(result));
	return result.crystal as Record<string, unknown>;
};
const refused = (result: any, label: string) => {
	assert.equal(result.ok, false, label);
	assert.equal(result.status, 400, label);
};

for (const kinds of [['post'], ['post', 'comment'], ['comment'], ['data']]) {
	test(`${kinds.join('+')} keeps renderArgs, clears it and leaves it absent when omitted`, () => {
		const renderArgs = { accent: 'teal', size: 1.5, on: false, none: null, list: [1, { label: 'a' }] };
		assert.deepEqual(crystalOf(validate(kinds, { renderArgs })).renderArgs, renderArgs);
		for (const empty of [null, {}]) assert.equal('renderArgs' in crystalOf(validate(kinds, { renderArgs: empty })), false);
		assert.equal('renderArgs' in crystalOf(validate(kinds, {})), false);
	});
}

test("clearing a post's or comment's design leaves no key", () => {
	for (const kinds of [['post'], ['post', 'comment'], ['comment']]) {
		const stored = crystalOf(validate(kinds, { renderComponent: { id: 'design' }, renderArgs: { a: 1 }, ...(kinds.includes('post') ? { thingFrame: 'bare' } : {}) }));
		const cleared = crystalOf(validate(kinds, { ...stored, renderComponent: null, renderArgs: null, ...(kinds.includes('post') ? { thingFrame: null } : {}) }));
		for (const key of ['renderComponent', 'renderArgs', 'thingFrame']) assert.equal(key in cleared, false, `${kinds.join('+')} ${key}`);
	}
});

test('a null renderComponent on any other kind stays stored as an unavailable renderer', () => {
	const stored = crystalOf(validate(['data'], { renderComponent: { id: 'design' }, renderArgs: { a: 1 } }));
	const nulled = crystalOf(validate(['data'], { ...stored, renderComponent: null, renderArgs: null }));
	assert.equal(nulled.renderComponent, null);
	assert.equal('renderArgs' in nulled, false);
});

test('renderArgs refuses bad names and values that are not JSON', () => {
	const cycle: Record<string, unknown> = {};
	cycle.self = cycle;
	const bad: unknown[] = ['text', 1, true, [], { $where: 1 }, { 'a.b': 1 }, { 'a b': 1 }, { '': 1 }, { '1st': 1 }, JSON.parse('{"__proto__":1}'),
		{ a: undefined }, { a: () => 1 }, { a: NaN }, { a: Infinity }, { a: [undefined] }, { a: { $gt: 1 } }, { a: cycle }];
	bad.forEach((renderArgs, index) => refused(validate(['post'], { renderArgs }), `case ${index}`));
});

test('renderArgs has no size or count cap', () => {
	const renderArgs: Record<string, unknown> = { long: 'x'.repeat(200_000) };
	for (let index = 0; index < 2_000; index += 1) renderArgs[`arg_${index}`] = index;
	assert.deepEqual(crystalOf(validate(['post'], { renderArgs })).renderArgs, renderArgs);
});

test('a post keeps thingFrame bare, stores nothing for the card and refuses the rest', () => {
	for (const kinds of [['post'], ['post', 'comment']]) {
		assert.equal(crystalOf(validate(kinds, { thingFrame: 'bare' })).thingFrame, 'bare');
		for (const thingFrame of [undefined, null, '', 'card']) assert.equal('thingFrame' in crystalOf(validate(kinds, { thingFrame })), false);
		for (const thingFrame of ['none', 1, true, {}]) refused(validate(kinds, { thingFrame }), String(thingFrame));
	}
});

test('this server satisfies the design requirements and older ones do not', () => {
	const { features } = createApiCapabilitiesManifest();
	for (const [feature, minimum] of Object.entries(POST_DESIGN_REQUIREMENTS)) {
		assert.equal(capabilitySatisfies(features[feature], minimum), true, feature);
		assert.equal(capabilitySatisfies(feature === 'api.things' ? '1.80.0' : '1.40.0', minimum), false, feature);
	}
});
