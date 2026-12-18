'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

test('unprovisioned share binaries reject identity claims that prevent macOS launch', async () => {
  const { verifyUnprovisionedShareEntitlements } = await import('../scripts/verify-share-extension.mjs');
  const entitlements = {
    'com.apple.security.application-groups': ['TESTTEAM01.com.thingtime.desktop.share'],
    'com.apple.security.app-sandbox': true,
    'com.apple.security.files.user-selected.read-only': true
  };
  assert.doesNotThrow(() => verifyUnprovisionedShareEntitlements(entitlements));
  for (const key of ['com.apple.application-identifier', 'com.apple.developer.team-identifier']) {
    assert.throws(() => verifyUnprovisionedShareEntitlements({ ...entitlements, [key]: 'TESTTEAM01' }),
      /restricted identity entitlements/);
  }
});

test('Mach-O file types are read without otool, for thin and universal binaries', async () => {
  const { machOFileTypes } = await import('../scripts/verify-share-extension.mjs');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'thingtime-macho-'));
  try {
    const header = (type) => {
      const bytes = Buffer.alloc(32);
      bytes.writeUInt32LE(0xfeedfacf, 0);
      bytes.writeUInt32LE(0x0100000c, 4);
      bytes.writeUInt32LE(type, 12);
      return bytes;
    };
    const write = (name, bytes) => { const file = path.join(directory, name); fs.writeFileSync(file, bytes); return file; };
    assert.deepEqual(machOFileTypes(write('thin-executable', header(2))), [2]);
    assert.deepEqual(machOFileTypes(write('thin-dylib', header(6))), [6]);
    const fat = Buffer.alloc(8 + 2 * 20);
    fat.writeUInt32BE(0xcafebabe, 0);
    fat.writeUInt32BE(2, 4);
    fat.writeUInt32BE(64, 8 + 8);
    fat.writeUInt32BE(128, 8 + 20 + 8);
    const universal = Buffer.concat([fat, Buffer.alloc(64 - fat.length), header(2), Buffer.alloc(32), header(6)]);
    assert.deepEqual(machOFileTypes(write('universal', universal)), [2, 6]);
    assert.throws(() => machOFileTypes(write('text', 'not a binary')), /not a Mach-O file/);
    if (process.platform === 'darwin') {
      // Real binaries: a thin Node and a universal system tool.
      assert.ok(machOFileTypes(process.execPath).every((type) => type === 2));
      assert.ok(machOFileTypes('/usr/bin/ditto').length > 1);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
