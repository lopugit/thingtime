import assert from 'node:assert/strict';
import test from 'node:test';
import { passwordTransferBlocks } from './passwordEntryBlocks';
import { passwordAttachmentBlocks, passwordSourceBlocks } from './passwordPanelBlocks';
import { passwordWorkspaceBlocks } from './PasswordWorkspaceControls';
import { settingsDocumentBlocks } from '../Settings/settingsDocument';
import type { WebpageBlock } from '../Builder/webpageBlocks';
const flatten = (blocks: WebpageBlock[]): WebpageBlock[] => blocks.flatMap(block => [block, ...flatten(block.children || [])]);
test('password surfaces contain independently editable intrinsic blocks and survive canonical persistence', () => {
  for (const blocks of [passwordTransferBlocks, passwordAttachmentBlocks, passwordSourceBlocks, ...Object.values(passwordWorkspaceBlocks)]) {
    const saved = settingsDocumentBlocks(blocks);
    assert.deepEqual(settingsDocumentBlocks(saved), saved);
    const nodes = flatten(saved);
    assert.ok(nodes.length > 1);
    assert.ok(nodes.every(block => !block.html && !block.source));
    assert.ok(nodes.every(block => ['element', 'condition', 'collection'].includes(block.type)));
    for (const block of nodes) if (block.props?.['data-tt-private-control'] !== undefined) {
      for (const key of ['value', 'defaultValue', 'default-value']) assert.equal(block.props?.[key], undefined);
    }
  }
});
