import assert from 'node:assert/strict';
import test from 'node:test';

import { mayBeTransferFile, pastedContentFromClipboardItems, pastedTextCrystal, shouldTryTransferImport } from './thingAddContent';

const file = (name: string, type = '', webkitRelativePath = '') => ({ name, type, webkitRelativePath });

test('only JSON and ZIP files are candidate transfers', () => {
  assert.equal(mayBeTransferFile(file('things.json')), true);
  assert.equal(mayBeTransferFile(file('export.ZIP')), true);
  assert.equal(mayBeTransferFile(file('blob', 'application/zip')), true);
  assert.equal(mayBeTransferFile(file('photo.jpg', 'image/jpeg')), false);
  assert.equal(mayBeTransferFile(file('report.pdf', 'application/pdf')), false);
});

test('a selection tries import only when every file could be a transfer and none came from a folder', () => {
  assert.equal(shouldTryTransferImport([file('a.json'), file('b.zip')]), true);
  assert.equal(shouldTryTransferImport([file('a.json'), file('photo.png', 'image/png')]), false);
  assert.equal(shouldTryTransferImport([file('a.json', '', 'Folder/a.json')]), false);
  assert.equal(shouldTryTransferImport([]), false);
});

test('clipboard items become named files and joined text', async () => {
  const item = (types: string[], data: Record<string, string>) => ({ types, getType: async (type: string) => new Blob([data[type]], { type }) });
  const content = await pastedContentFromClipboardItems([
    item(['image/png', 'text/plain'], { 'image/png': 'png-bytes', 'text/plain': 'ignored caption' }),
    item(['text/plain'], { 'text/plain': 'hello' }),
    item(['text/plain'], { 'text/plain': 'world' })
  ], new Date('2026-12-19T03:28:00Z'));
  assert.equal(content.files.length, 1);
  assert.equal(content.files[0].name, 'Pasted 2026-12-19-03-28-00.png');
  assert.equal(content.files[0].type, 'image/png');
  assert.equal(await content.files[0].text(), 'png-bytes');
  assert.equal(content.text, 'hello\nworld');
});

test('pasted text keeps every character and names the Thing from its first line', () => {
  const long = 'x'.repeat(200);
  const crystal = pastedTextCrystal(`  First line\n${long}`);
  assert.equal(crystal.name, 'First line');
  assert.equal(crystal.text, `  First line\n${long}`);
  assert.equal(pastedTextCrystal(long).name.length, 80);
  assert.equal(pastedTextCrystal('   ').name, 'Pasted text');
  assert.equal(crystal.renderComponent.render.tag, 'article');
});
