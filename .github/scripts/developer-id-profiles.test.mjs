import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseProfile, normalizeSerial, parseTargets, profileName } from './developer-id-profiles.mjs';

test('serials compare across openssl and App Store Connect formats', () => {
  assert.equal(normalizeSerial('serial=004D2E49F7295704FB\n'), '4D2E49F7295704FB');
  assert.equal(normalizeSerial('4d2e49f7295704fb'), '4D2E49F7295704FB');
});

test('profile names are stable per bundle and certificate', () => {
  assert.equal(profileName('com.example.app', 'CERTID0001'), 'Thingtime Developer ID com.example.app CERTID0001');
  assert.notEqual(profileName('com.example.app', 'A'), profileName('com.example.app', 'B'));
});

test('targets map bundle IDs to environment names and reject anything else', () => {
  assert.deepEqual(parseTargets(['com.example.app=EXAMPLE_PROFILE']), [
    { bundleId: 'com.example.app', envName: 'EXAMPLE_PROFILE' },
  ]);
  for (const bad of [[], ['com.example.app'], ['app=HOST'], ['com.example.app=host'], ['com.example.app=HOST;rm']]) {
    assert.throws(() => parseTargets(bad));
  }
});

test('only an active profile with time left is reused; other same-name profiles are replaced', () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  const profile = (id, profileState, expirationDate, name = 'P') => ({ id, attributes: { name, profileState, expirationDate } });
  const active = profile('a', 'ACTIVE', '2027-02-01T00:00:00Z');
  assert.deepEqual(chooseProfile([active, profile('x', 'ACTIVE', '2027-02-01T00:00:00Z', 'Other')], 'P', now), { usable: active, stale: [] });
  const invalid = profile('i', 'INVALID', '2027-02-01T00:00:00Z');
  const expiring = profile('e', 'ACTIVE', '2026-12-16T00:00:00Z');
  assert.deepEqual(chooseProfile([invalid, expiring], 'P', now), { usable: undefined, stale: [invalid, expiring] });
  assert.deepEqual(chooseProfile([], 'P', now), { usable: undefined, stale: [] });
});
