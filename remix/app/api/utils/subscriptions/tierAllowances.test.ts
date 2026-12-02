import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  OPTIONAL_TIER_QUOTA_FIELDS,
  QUOTA_OVERRIDE_BOUNDS,
  QUOTA_OVERRIDE_FIELDS,
  SUBSCRIPTION_TIER_CATALOG,
  TIER_ALLOWANCE_CODE,
  TIER_ALLOWANCE_FIELDS,
  TIER_ALLOWANCE_META,
  checkTierAllowances,
  resolveTierAllowances,
  resolveQuotas,
  sanitizeQuotaOverrides,
  sanitizeTierQuotas,
  tierAllowanceLabel,
  tierAllowanceSummary,
  withResolvedOptionalQuotas,
  type TierQuotas
} from './tierCatalog.ts';

const legacyQuotas: TierQuotas = { appStorageBytes: 1, userStorageBytes: 2, maxApps: 3, maxPats: 4 };

test('every built-in tier sets every item-count allowance to Unlimited', () => {
  for (const tier of SUBSCRIPTION_TIER_CATALOG)
    for (const field of TIER_ALLOWANCE_FIELDS) assert.equal(tier.quotas[field], null, `${tier.id}.${field}`);
  assert.deepEqual(resolveTierAllowances('free', SUBSCRIPTION_TIER_CATALOG[0].quotas), Object.fromEntries(TIER_ALLOWANCE_FIELDS.map((field) => [field, null])));
  assert.deepEqual(tierAllowanceSummary('pro', SUBSCRIPTION_TIER_CATALOG[2].quotas), ['Lopu files, Things and pages per message, and reminder links: Unlimited']);
});

test('revisions and assignments that predate the allowances inherit the built-in tier value', () => {
  assert.deepEqual(resolveTierAllowances('plus', legacyQuotas), Object.fromEntries(TIER_ALLOWANCE_FIELDS.map((field) => [field, null])));
  assert.deepEqual(resolveTierAllowances('custom-tier', legacyQuotas), Object.fromEntries(TIER_ALLOWANCE_FIELDS.map((field) => [field, null])));
  const filled = withResolvedOptionalQuotas('free', legacyQuotas);
  for (const field of OPTIONAL_TIER_QUOTA_FIELDS) assert.ok(field in filled, field);
  assert.equal(filled.speedTestsPerHour, 4, 'existing optional entitlements keep their built-in default');
});

test('admins can set numbers per tier revision or per account; explicit values win and malformed ones never grant', () => {
  const tier = sanitizeTierQuotas({ ...legacyQuotas, lopuFilesPerMessage: 25, reminderRelatedThings: null });
  assert.equal(tier.ok, true);
  if (tier.ok) {
    const allowances = resolveTierAllowances('free', tier.quotas);
    assert.equal(allowances.lopuFilesPerMessage, 25);
    assert.equal(allowances.reminderRelatedThings, null);
    assert.equal(allowances.lopuThingsPerMessage, null, 'omitted fields inherit Unlimited');
  }
  const overrides = sanitizeQuotaOverrides({ lopuPagesPerMessage: '5', lopuRecalledFiles: -3, lopuThingsPerMessage: 9e12 });
  assert.equal(overrides.ok, true);
  if (overrides.ok) {
    assert.deepEqual(overrides.overrides, { lopuPagesPerMessage: 5, lopuRecalledFiles: 0, lopuThingsPerMessage: QUOTA_OVERRIDE_BOUNDS.lopuThingsPerMessage.max });
    const effective = resolveQuotas(withResolvedOptionalQuotas('free', legacyQuotas), overrides.overrides);
    assert.equal(resolveTierAllowances('free', effective).lopuPagesPerMessage, 5);
  }
  assert.equal(resolveTierAllowances('free', { ...legacyQuotas, lopuFilesPerMessage: 1.5 }).lopuFilesPerMessage, 0);
  assert.equal(resolveTierAllowances('free', { ...legacyQuotas, lopuFilesPerMessage: -1 }).lopuFilesPerMessage, 0);
  for (const field of TIER_ALLOWANCE_FIELDS) assert.ok((QUOTA_OVERRIDE_FIELDS as readonly string[]).includes(field));
});

test('the shared check refuses only counts above a numeric allowance, with one message', () => {
  const unlimited = resolveTierAllowances('free', legacyQuotas);
  assert.equal(checkTierAllowances(unlimited, { lopuFilesPerMessage: 100_000, lopuPagesPerMessage: 5000 }), null);
  const limited = { ...unlimited, lopuThingsPerMessage: 2 };
  assert.equal(checkTierAllowances(limited, { lopuThingsPerMessage: 2 }), null);
  const refused = checkTierAllowances(limited, { lopuFilesPerMessage: 3, lopuThingsPerMessage: 3 });
  assert.equal(refused?.field, 'lopuThingsPerMessage');
  assert.match(refused?.error ?? '', /allows 2 Things.*this has 3/);
  assert.equal(TIER_ALLOWANCE_CODE, 'TIER_ALLOWANCE');
  assert.equal(tierAllowanceLabel('lopuFilesPerMessage', null), 'Unlimited');
  assert.equal(tierAllowanceLabel('lopuFilesPerMessage', 1200), '1,200 files');
  for (const field of TIER_ALLOWANCE_FIELDS) assert.ok(TIER_ALLOWANCE_META[field].label && TIER_ALLOWANCE_META[field].description);
  assert.equal(tierAllowanceSummary('free', limited).length, TIER_ALLOWANCE_FIELDS.length, 'a limited plan lists each allowance');
});

test('metered tiers keep every allowance Unlimited', () => {
  const payg = SUBSCRIPTION_TIER_CATALOG.find((tier) => tier.metered)!;
  for (const field of TIER_ALLOWANCE_FIELDS) assert.equal(payg.quotas[field], null);
});
