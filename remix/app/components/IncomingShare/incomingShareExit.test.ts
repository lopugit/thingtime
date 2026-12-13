import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import { INCOMING_SHARE_CLOSE_ID, INCOMING_SHARE_CLOSE_OPERATION, incomingShareBlocks, migrateIncomingShareBlocks } from './incomingShareBlocks';
import { incomingShareCloseLabel, incomingShareExit, incomingShareHost } from './incomingShareExit';

const bridge = { version: '1.0.0', request: async () => ({}) };
const find = (blocks: WebpageBlock[], id: string): WebpageBlock | undefined => {
 for (const block of blocks) {
  if (block.id === id) return block;
  const child = block.children && find(block.children, id);
  if (child) return child;
 }
};
const count = (blocks: WebpageBlock[], id: string): number =>
 blocks.reduce((total, block) => total + (block.id === id ? 1 : 0) + (block.children ? count(block.children, id) : 0), 0);

test('every host that shows the shell-less composer gets a way out', () => {
 // Main iOS app reopening a saved share: native bridge plus the share bridge.
 assert.equal(incomingShareExit(incomingShareHost({ thingtimeShare: bridge, thingtimeNativeBridge: { isNativeWebView: true } })), 'home');
 // Mac app share window: Electron preload exposes the desktop API too.
 assert.equal(incomingShareExit(incomingShareHost({ thingtimeShare: bridge, thingtimeDesktop: {} })), 'close-window');
 // Browsers, PWAs and the Electron main window have no share bridge.
 assert.equal(incomingShareExit(incomingShareHost({})), 'home');
 assert.equal(incomingShareExit(incomingShareHost({ thingtimeDesktop: {} })), 'home');
 assert.equal(incomingShareExit(incomingShareHost(undefined)), 'home');
 // The iOS Share extension keeps its native Cancel and no in-page exit.
 assert.equal(incomingShareExit(incomingShareHost({ thingtimeShare: bridge })), 'none');
});

test('the exit reads Close while composing and Done once shared', () => {
 assert.equal(incomingShareCloseLabel(false), 'Close');
 assert.equal(incomingShareCloseLabel(true), 'Done');
});

test('the default share heading has one editable transient Close control', () => {
 assert.equal(count(incomingShareBlocks, INCOMING_SHARE_CLOSE_ID), 1);
 const close = find(incomingShareBlocks, INCOMING_SHARE_CLOSE_ID)!;
 assert.equal(close.tag, 'button');
 assert.equal(close.text, '{share.closeLabel}');
 assert.equal(close.props?.type, 'button');
 assert.equal(close.props?.['data-tt-action'], '$transient');
 assert.deepEqual(close.props?.['data-tt-action-inputs'], { operation: INCOMING_SHARE_CLOSE_OPERATION });
 assert.deepEqual(find(incomingShareBlocks, 'incoming-share-close-when')?.condition, { arg: 'share.closeAvailable', equals: true });
 assert.equal(migrateIncomingShareBlocks(incomingShareBlocks), incomingShareBlocks);
});

test('saved layouts without the exit regain it without losing authored blocks', () => {
 const legacy: WebpageBlock[] = [{ id: 'incoming-share-intro', type: 'element', tag: 'header', css: { color: 'red' }, children: [
  { id: 'incoming-share-pixels', type: 'element', tag: 'div' },
  { id: 'incoming-share-title', type: 'element', tag: 'h1', text: 'My title' }
 ] }];
 const migrated = migrateIncomingShareBlocks(legacy);
 assert.equal(count(migrated, INCOMING_SHARE_CLOSE_ID), 1);
 assert.deepEqual(migrated[0].children!.map(block => block.id), ['incoming-share-close-when', 'incoming-share-pixels', 'incoming-share-title']);
 assert.deepEqual(migrated[0].css, { color: 'red' });
 assert.equal(migrated[0].children![2], legacy[0].children![1]);
 assert.equal(migrateIncomingShareBlocks(migrated), migrated);

 const detached: WebpageBlock[] = [{ id: 'custom', type: 'element', tag: 'p', text: 'Only this' }];
 const repaired = migrateIncomingShareBlocks(detached);
 assert.deepEqual(repaired.map(block => block.id), ['incoming-share-close-when', 'custom']);

 // A moved and restyled exit is the author's choice and stays where it is.
 const moved: WebpageBlock[] = [{ id: 'footer', type: 'element', tag: 'footer', children: [{ ...find(incomingShareBlocks, INCOMING_SHARE_CLOSE_ID)!, css: { color: 'blue' } }] }];
 assert.equal(migrateIncomingShareBlocks(moved), moved);
});
