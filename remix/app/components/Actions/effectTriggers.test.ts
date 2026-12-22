import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { chordMatches, effectBurstStopped, effectInput, effectSpec, effectSteps, focusStayedInside, MIN_INTERVAL_MS, parseChord, scrollCrossed, scrollRatio, stepsScroll, typingTarget } from './effectTriggers';
import { isGestureOnly, isLocalEffect } from './localUiEffects';
import { resolveTemplate } from '../ComponentsLibrary/componentTemplate';
import { HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { ComponentLocalControl, NativeControlsEnabled } from '../Builder/NativeComponentControls';

const press = (key: string, modifiers: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
	key,
	ctrlKey: false,
	metaKey: false,
	altKey: false,
	shiftKey: false,
	...modifiers
});

test('tt-effect runs only $ui steps; automatic triggers skip gesture-only steps', () => {
	const steps = [
		{ op: 'set', scope: 'page', key: 'sort', value: 'price' },
		{ action: 'delete-everything' },
		{ op: 'batch', steps: [] },
		{ op: 'copy', value: 'x' },
		{ op: 'download', text: 'x' },
		{ op: 'toast', title: 'Hi' },
		{ op: 'search', value: 'van' },
		{ op: 'back' },
		{ op: 'query', params: { view: 'map' } },
		{ op: 'query', scope: 'page', params: { view: 'map' } },
		{ op: 'scroll', target: 'results' },
		'bad'
	];
	assert.deepEqual(
		effectSteps(steps, 'mount').map((step) => step.op),
		['set', 'query', 'scroll'],
		'no Action, nested batch, clipboard, download, toast or navigation runs by itself'
	);
	assert.equal(effectSteps(steps, 'key').length, 9, 'a key press is the visitor’s own gesture');
	for (const on of ['focus', 'blur', 'scroll'] as const) {
		assert.deepEqual(effectSteps(steps, on).map((step) => step.op), ['set', 'query', 'scroll'], `${on} is automatic`);
	}
	assert.equal(effectSpec({ on: 'mount', run: { op: 'copy', value: 'x' } }), null, 'nothing left to run');
	assert.equal(effectSpec({ on: 'key', run: { op: 'focus', target: 'q' } }), null, 'a key effect needs keys');
	assert.ok(isGestureOnly({ op: 'query', params: {} }));
	assert.ok(!isGestureOnly({ op: 'query', scope: 'page', params: {} }));
	for (const op of ['blur', 'media', 'dialog', 'download', 'focus', 'scroll']) assert.ok(isLocalEffect({ op }), op);
});

test('tt-effect options are normalised and bounded', () => {
	const spec = effectSpec({ on: 'interval', intervalMs: 1, times: '3', run: [{ op: 'toggle', key: 'tick' }] })!;
	assert.equal(spec.intervalMs, MIN_INTERVAL_MS);
	assert.equal(spec.times, 3);
	assert.deepEqual(effectInput(spec.steps), { op: 'toggle', key: 'tick' });
	assert.deepEqual(effectInput([{ op: 'a' }, { op: 'b' }]), { op: 'batch', steps: [{ op: 'a' }, { op: 'b' }] });
	const change = effectSpec({ on: 'change', deps: ['{query.a}', 2], debounceMs: -5, run: { op: 'scroll', target: 'top' } })!;
	assert.equal(change.debounceMs, 0);
	assert.equal(change.deps, '["{query.a}",2]');
	assert.equal(effectSpec({ on: 'nope', run: { op: 'scroll', target: 'top' } })!.on, 'mount');
	const visible = effectSpec({ on: 'visible', rootMargin: '400px 0px', threshold: 3, once: true, run: { op: 'set', key: 'more', value: true } })!;
	assert.equal(visible.rootMargin, '400px 0px');
	assert.equal(visible.threshold, 1);
	assert.equal(effectSpec({ on: 'visible', rootMargin: 'calc(1px)', run: { op: 'set', key: 'x' } })!.rootMargin, undefined);
	assert.equal(effectSpec({ on: 'key', keys: 'Escape', target: 'self', run: { op: 'blur' } })!.scope, 'self');
	const scrolled = effectSpec({ on: 'scroll', threshold: 2, target: 'self', once: true, run: { op: 'set', key: 'end', value: true } })!;
	assert.equal(scrolled.on, 'scroll');
	assert.equal(scrolled.threshold, 1);
	assert.equal(scrolled.scope, 'self');
	assert.equal(scrolled.once, true);
	assert.equal(scrollRatio(50, 200), 0.25);
	assert.equal(scrollRatio(10, 0), 0);
	assert.deepEqual(scrollCrossed(false, 0.9, 0.8), { next: true, fire: true });
	assert.deepEqual(scrollCrossed(true, 0.95, 0.8), { next: true, fire: false });
	assert.deepEqual(scrollCrossed(true, 0.2, 0), { next: true, fire: true });
	assert.ok(stepsScroll([{ op: 'set', key: 'x' }, { op: 'scroll', target: 'top' }]));
	assert.ok(stepsScroll([{ op: 'slide', carousel: 'hero' }]));
	assert.ok(!stepsScroll([{ op: 'set', key: 'x' }, { op: 'focus', target: 'q', preventScroll: true }]));
	assert.equal(focusStayedInside({ contains: (node) => node === inside }, inside), true);
	assert.equal(focusStayedInside({ contains: () => false }, outside), false);
	assert.equal(focusStayedInside(null, outside), false);
	const recent = [Date.now()];
	assert.equal(effectBurstStopped(recent, Date.now(), 2), false);
	assert.equal(effectBurstStopped(recent, Date.now(), 2), true);
});

const inside = { nodeType: 1 } as unknown as Node;
const outside = { nodeType: 1 } as unknown as Node;

test('key chords match like keyboard shortcuts', () => {
	const modK = parseChord('mod+k')!;
	assert.ok(chordMatches(modK, press('k', { metaKey: true }), true));
	assert.ok(chordMatches(modK, press('K', { ctrlKey: true }), false));
	assert.ok(!chordMatches(modK, press('k', { ctrlKey: true }), true), 'mod is ⌘ on Apple devices');
	assert.ok(!chordMatches(modK, press('k', { metaKey: true, shiftKey: true }), true), 'unnamed modifiers must not be held');
	assert.ok(chordMatches(parseChord('Esc')!, press('Escape'), false));
	assert.ok(chordMatches(parseChord('?')!, press('?', { shiftKey: true }), false), 'shift that types the key is ignored');
	assert.ok(chordMatches(parseChord('shift+ArrowUp')!, press('ArrowUp', { shiftKey: true }), false));
	assert.ok(!chordMatches(parseChord('ArrowUp')!, press('ArrowUp', { shiftKey: true }), false));
	assert.ok(chordMatches(parseChord('space')!, press(' '), false));
	assert.ok(chordMatches(parseChord('+')!, press('+'), false));
	assert.equal(parseChord('hyper+k'), null);
	assert.equal(parseChord(''), null);
	assert.ok(typingTarget({ tagName: 'INPUT', type: 'text' }));
	assert.ok(typingTarget({ tagName: 'textarea' }));
	assert.ok(typingTarget({ tagName: 'DIV', isContentEditable: true }));
	assert.ok(!typingTarget({ tagName: 'INPUT', type: 'checkbox' }));
	assert.ok(!typingTarget({ tagName: 'BUTTON' }));
});

test('tt-effect resolves its bound steps and renders its children unchanged', () => {
	const template = {
		tag: 'div',
		children: [
			{ tag: 'tt-effect', props: { on: 'change', deps: '{query.sort}', run: { op: 'scroll', target: '{target}' } }, children: [{ tag: 'p', children: ['Results'] }] },
			{ tag: 'tt-effect', props: { on: 'visible', once: true, run: { op: 'set', scope: 'page', key: 'max', value: 'all' } } },
			{ tag: 'tt-effect', props: { on: 'focus', once: true, run: { op: 'set', scope: 'page', key: 'used', value: true } }, children: [{ tag: 'input', props: { id: 'note' } }] }
		]
	};
	const resolved = resolveTemplate(template, { target: 'results', query: { sort: 'price' } }) as { children: { props: Record<string, unknown> }[] };
	assert.deepEqual(resolved.children[0].props, { on: 'change', deps: 'price', run: { op: 'scroll', target: 'results' } });
	const markup = renderToStaticMarkup(
		React.createElement(
			NativeControlsEnabled.Provider,
			{ value: true },
			React.createElement(ComponentLocalControl.Provider, { value: () => {} }, React.createElement(HtmlThingRenderer, { node: resolved as never }))
		)
	);
	assert.ok(markup.includes('<p>Results</p>'));
	assert.ok(markup.includes('data-tt-effect="visible"'), 'the visibility marker is observable');
	assert.ok(markup.includes('data-tt-effect="focus"'), 'focus watches the children');
	assert.ok(markup.includes('id="note"'));
	assert.ok(markup.includes('aria-hidden="true"'));
});
