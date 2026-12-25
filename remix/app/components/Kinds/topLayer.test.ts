import assert from 'node:assert/strict';
import test from 'node:test';

import { openDialog } from './domEffects';
import { holdTopLayer, pageDialogOpen, topLayerHeld } from './topLayer';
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
