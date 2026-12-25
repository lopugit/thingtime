import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { withBuilderThingKind } from '../schemas/builderThing';

const text = readFileSync(new URL('../components/Builder/DefinitionEditor/ThingDefinitionEditor.tsx', import.meta.url), 'utf8');
const source = ts.createSourceFile('ThingDefinitionEditor.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const expressions = new Map<string, string>();
function visit(node: ts.Node) {
	if (ts.isVariableDeclaration(node) && node.initializer) expressions.set(node.name.getText(source), node.initializer.getText(source));
	if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'onRestore') expressions.set('onRestore', node.initializer.getText(source));
	ts.forEachChild(node, visit);
}
visit(source);
const evaluate = (name: string, context: Record<string, unknown>) => {
	assert.ok(expressions.has(name));
	return runInNewContext(ts.transpileModule(`(${expressions.get(name)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
};

test('definition recovery retains its original server version, including unfinished JSON', () => {
	let draftBase: string | null = null, restoredSource = '';
	const restored = { current: false };
	evaluate('onRestore', {
		restored, setDraftBase: (value: string | null) => { draftBase = value; }, setSource: (value: string) => { restoredSource = value; }
	})({ snapshot: JSON.stringify({ source: '{"unfinished":', baseUpdatedAt: 'old-version' }) });
	assert.equal(draftBase, 'old-version');
	assert.equal(restoredSource, '{"unfinished":');
	assert.equal(evaluate('staleDraft', { restored, draftBase, thing: { updatedAt: 'new-version' } }), true);
	assert.equal(evaluate('staleDraft', { restored, draftBase, thing: { updatedAt: 'old-version' } }), false);
	assert.equal(evaluate('staleDraft', { restored, draftBase: null, thing: { updatedAt: 'new-version' } }), true, 'Legacy drafts cannot silently borrow a fresh write version');
});

test('a stale recovered definition never flushes or publishes over newer content', async () => {
	await evaluate('save', { pending: { current: false }, thing: {}, parsed: {}, parseError: '', staleDraft: true })();
});

test('a server conflict preserves both account and Timeline drafts', async () => {
	let submitted: any, sentWith: any = 'nothing', error = '', cleared = false, released = false;
	await evaluate('save', {
		waits: { hash: 'shown-hash' },
		pending: { current: false }, active: { current: true }, thing: { thingtime: ['component'], updatedAt: 'new-version' },
		parsed: { name: 'Recovered' }, parseError: '', staleDraft: false, draftBase: 'old-version', id: 'component-id', actor: 'owner-id',
		withBuilderThingKind, validateThingtimeCrystal: () => ({ ok: true }), setSaving: () => {}, setError: (value: string) => { error = value; },
		accountDraft: { flush: async () => {}, clear: async () => { cleared = true; } },
		draft: { flush: async () => 'event-id', release: async () => { released = true; } },
		apiRef: { current: { v1: { things: { update: async (input: any, options: any) => { submitted = input; sentWith = options; return { ok: false, error: 'Version conflict' }; } } } } }
	})();
	assert.equal(submitted.expectedUpdatedAt, 'old-version');
	assert.equal(sentWith, undefined, 'A save approves nothing');
	assert.deepEqual(submitted.thingtime, ['component', 'builder-thing'], 'The original content kind and Builder provenance accompany the guarded save');
	assert.equal(error, 'Version conflict');
	assert.equal(cleared, false);
	assert.equal(released, false);
});

test('after the save of an Action that waits, its review opens', async () => {
	for (const waits of [null, { hash: 'shown-hash' }]) {
		const done: string[] = [], thing = { id: 'action-id', author: { id: 'owner-id' }, thingtime: ['action'], updatedAt: 'version' };
		await evaluate('save', {
			waits, setReviewing: () => { done.push('review'); }, onSaved: () => { done.push('saved'); }, onClose: () => { done.push('closed'); },
			pending: { current: false }, active: { current: true }, thing, parsed: {}, parseError: '', staleDraft: false, draftBase: 'version', id: 'action-id', actor: 'owner-id',
			withBuilderThingKind, validateThingtimeCrystal: () => ({ ok: true }), setSaving: () => {}, setError: () => {},
			accountDraft: { flush: async () => {}, clear: async () => {} }, draft: { flush: async () => 'event-id', release: async () => {} },
			apiRef: { current: { v1: { things: { update: async () => ({ ok: true }), get: async () => ({ ok: true, thing }) } } } }
		})();
		assert.deepEqual(done, ['saved', waits ? 'review' : 'closed']);
	}
	assert.doesNotMatch(text, /Save and approve/);
});

test('starting from the latest definition cannot drop a recovered draft if its History backup fails', async () => {
	let cleared = false, error = '';
	await evaluate('selectSavedVersion', {
		pending: { current: false }, active: { current: true }, thing: { crystal: {}, updatedAt: 'latest', thingtime: ['component'] },
		source: 'Recovered text', sourceSnapshot: (source: string) => ({ source }), setSaving: () => {}, setError: (value: string) => { error = value; },
		draft: { record: async () => { throw new Error('Device storage is full'); } }, accountDraft: { clear: async () => { cleared = true; } }
	})();
	assert.equal(cleared, false);
	assert.equal(error, 'Device storage is full');
});
