import assert from 'node:assert/strict';
import test from 'node:test';

import { openDialog } from './domEffects';
import { focusPage, holdTopLayer, pageDialogOpen, topLayerHeld } from './topLayer';
import { runLocalEffect } from '../Actions/localUiEffects';

test('while one dialog holds the top layer, page content opens and scrolls nothing', async (t) => {
	const calls: string[] = [], listeners = new Set<(event: any) => void>();
	const open = { dialog: [{ close: () => calls.push('close') }], popover: [{ hidePopover: () => calls.push('hide') }] };
	const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
	Object.defineProperty(globalThis, 'document', { configurable: true, value: {
		addEventListener: (name: string, listener: any, capture: boolean) => { assert.deepEqual([name, capture], ['beforetoggle', true]); listeners.add(listener); },
		removeEventListener: (_name: string, listener: any) => listeners.delete(listener),
		querySelectorAll: (selector: string) => selector === 'dialog:modal' ? open.dialog : open.popover,
		getElementById: () => ({ scrollIntoView: () => calls.push('scroll') })
	} });
	t.after(() => before ? Object.defineProperty(globalThis, 'document', before) : delete (globalThis as any).document);
	const page = { open: false, showModal: () => calls.push('page dialog'), close() {}, dispatchEvent: () => true } as any;
	const frame = () => new Promise((resolve) => setTimeout(resolve, 40));

	assert.equal(pageDialogOpen(), true);
	const release = holdTopLayer({ showModal: () => calls.push('held') });
	assert.deepEqual(calls.splice(0), ['held', 'close', 'hide'], 'what was open closes after the dialog is there');
	assert.equal(topLayerHeld(), true);
	openDialog(page);
	runLocalEffect({ op: 'scroll', target: 'part' });
	await frame();
	assert.deepEqual(calls, []);
	let refused = 0;
	for (const newState of ['open', 'closed']) for (const listener of listeners) listener({ newState, preventDefault: () => (refused += 1) });
	assert.equal(refused, 1);

	const second = holdTopLayer({ showModal() {} });
	calls.length = 0;
	release();
	release();
	assert.equal(topLayerHeld(), true, 'another one still holds it');
	second();
	assert.deepEqual([topLayerHeld(), listeners.size], [false, 0]);
	openDialog(page);
	runLocalEffect({ op: 'scroll', target: 'part' });
	await frame();
	assert.deepEqual(calls, ['page dialog', 'scroll']);
	open.dialog.length = 0;
	assert.equal(pageDialogOpen(), false);
});

test('after a dialog the focus goes to what is still there, else to the first heading, else to the page', (t) => {
	const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
	t.after(() => before ? Object.defineProperty(globalThis, 'document', before) : delete (globalThis as any).document);
	const doc: any = { activeElement: null, addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [] };
	const element = (name: string, { there = true, takes = true, tabindex = false } = {}): any => {
		const has = new Set(tabindex ? ['tabindex'] : []);
		return { name, isConnected: there, hasAttribute: (key: string) => has.has(key), setAttribute: (key: string) => has.add(key), removeAttribute: (key: string) => has.delete(key), addEventListener() {},
			focus() { if (takes && has.has('tabindex')) doc.activeElement = this; } };
	};
	const heading = element('heading'), hidden = element('hidden', { takes: false }), page = Object.assign(element('page'), { headings: [hidden, heading], querySelectorAll() { return this.headings; } });
	Object.assign(doc, { body: element('body'), querySelector: () => page });
	Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
	const after = (first: any[]) => { doc.activeElement = doc.body; focusPage(first); return doc.activeElement.name; };
	const control = element('control', { tabindex: true });
	assert.equal(after([element('gone', { there: false, tabindex: true }), control]), 'control');
	assert.equal(after([doc.body, null]), 'heading');
	assert.equal(hidden.hasAttribute('tabindex'), false);
	page.headings = [];
	assert.equal(after([]), 'page');
	const release = holdTopLayer({ showModal() {} });
	assert.equal(after([control]), 'body', 'not while another dialog holds the top layer');
	release();
});
