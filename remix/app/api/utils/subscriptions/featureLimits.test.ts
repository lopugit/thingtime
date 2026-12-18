import assert from 'node:assert/strict';
import test from 'node:test';
import { tierRateAllowance } from '../rateLimit/enforce';
import { validateThingtimeCrystal } from '../../../schemas/registry';
import { measureDefinition } from '../../../schemas/definitionMeasurements';
import { createAccountFeatureLimits } from './accountFeatureLimits';
import {
	DEFAULT_FEATURE_LIMITS, FEATURE_LIMIT_FIELDS, FEATURE_LIMIT_META, TIER_FEATURE_LIMITS, TIER_RATE_LIMITS, UNLIMITED,
	checkFeatureLimits, exceedsLimit, featureLimitsFromWire, featureLimitsToWire, isUnlimited, resolveFeatureLimits, tighterLimit, withinLimit
} from './featureLimits';
import { SUBSCRIPTION_TIER_CATALOG, resolveTierFeatureLimits } from './tierCatalog';

const everyLimit = (limits: Record<string, unknown>) => FEATURE_LIMIT_FIELDS.map((field) => [field, limits[field]]);
const subscription = (tier: string, effective: Record<string, unknown> = {}) => async (..._args: unknown[]) => ({ tier, effective }) as any;

test('every tier, free and paid, sets every feature limit to an explicit unlimited', () => {
	assert.equal(UNLIMITED, null);
	assert.ok(FEATURE_LIMIT_FIELDS.length > 60);
	assert.deepEqual(Object.keys(TIER_FEATURE_LIMITS).sort(), SUBSCRIPTION_TIER_CATALOG.map((tier) => tier.id).sort());
	for (const tier of SUBSCRIPTION_TIER_CATALOG) {
		assert.deepEqual(Object.keys(TIER_FEATURE_LIMITS[tier.id as keyof typeof TIER_FEATURE_LIMITS]).sort(), [...FEATURE_LIMIT_FIELDS].sort());
		for (const limits of [TIER_FEATURE_LIMITS[tier.id as keyof typeof TIER_FEATURE_LIMITS], tier.quotas, resolveTierFeatureLimits(tier.id, tier.quotas)])
			for (const [field, value] of everyLimit(limits as Record<string, unknown>)) assert.equal(value, null, `${tier.id}.${field}`);
	}
	for (const field of FEATURE_LIMIT_FIELDS) assert.ok(FEATURE_LIMIT_META[field].label && FEATURE_LIMIT_META[field].unit, field);
});

test('accounts, owners and signed-out visitors resolve through the same system to unlimited', async () => {
	for (const tier of SUBSCRIPTION_TIER_CATALOG) {
		// A ledger saved before feature limits existed holds only the old quotas.
		const limits = await createAccountFeatureLimits(subscription(tier.id, { userStorageBytes: 1 }))({ id: 'owner' });
		for (const [field, value] of everyLimit(limits)) assert.ok(isUnlimited(value as null), `${tier.id}.${field}`);
	}
	let lookups = 0;
	const resolve = createAccountFeatureLimits(async () => { lookups++; throw new Error('offline'); });
	assert.equal(await resolve(null), DEFAULT_FEATURE_LIMITS);
	assert.equal(await resolve({ id: 'system' }), DEFAULT_FEATURE_LIMITS);
	assert.equal(lookups, 0);
});

test('unlimited skips enforcement: nothing is measured, cut or compared', () => {
	const measured: string[] = [];
	const huge = Object.fromEntries(FEATURE_LIMIT_FIELDS.map((field) => [field, () => { measured.push(field); return Number.MAX_SAFE_INTEGER; }]));
	assert.equal(checkFeatureLimits(DEFAULT_FEATURE_LIMITS, huge), null);
	assert.deepEqual(measured, []);
	assert.equal(exceedsLimit(null, Infinity), false);
	const list = [1, 2, 3];
	assert.equal(withinLimit(list, null), list);
	assert.equal(tighterLimit(null, undefined), null);
});

test('a finite tier value is enforced, at its exact boundary and only for that field', () => {
	const limits = resolveFeatureLimits('free', { componentStoredNodes: 10, listItems: 0 });
	assert.equal(limits.listItems, 0, 'zero means none, not unlimited');
	assert.equal(limits.pageBlocks, null);
	assert.equal(checkFeatureLimits(limits, { componentStoredNodes: () => 10, pageBlocks: () => 1e9 }), null);
	const refusal = checkFeatureLimits(limits, { componentStoredNodes: () => 11 });
	assert.equal(refusal?.field, 'componentStoredNodes');
	assert.match(refusal!.error, /10 .*11/);
	assert.deepEqual(withinLimit([1, 2, 3], 2), [1, 2]);
	assert.equal(tighterLimit(null, 64, 32), 32);
});

test('a saved component far over the old cap passes the gate, and a finite tier would refuse it', () => {
	const crystal = { name: 'Synthetic catalogue', render: { tag: 'div', children: Array.from({ length: 6000 }, (_, index) => ({ tag: 'p', children: [`Row ${index}`] })) } };
	const saved = validateThingtimeCrystal(['component'], crystal);
	assert.equal(saved.ok, true, saved.ok === false ? saved.error : '');
	const size = measureDefinition(['component'], crystal);
	assert.ok(size.componentStoredNodes!() > 20_000);
	assert.equal(checkFeatureLimits(DEFAULT_FEATURE_LIMITS, size), null);
	assert.equal(checkFeatureLimits(resolveFeatureLimits('pro', { componentStoredNodes: 2000 }), size)?.field, 'componentStoredNodes');
});

test('a per-account override beats the tier in both directions', async () => {
	assert.equal((await createAccountFeatureLimits(subscription('free', { actionRunsPerMinute: 5 }))({ id: 'a' })).actionRunsPerMinute, 5);
	assert.equal((await createAccountFeatureLimits(subscription('free', { actionRunsPerMinute: null }))({ id: 'a' })).actionRunsPerMinute, null);
});

test('limits travel to the browser explicitly', () => {
	assert.equal(featureLimitsToWire(DEFAULT_FEATURE_LIMITS), 'unlimited');
	const finite = resolveFeatureLimits('free', { listItems: 12 });
	assert.deepEqual(featureLimitsFromWire(JSON.parse(JSON.stringify(featureLimitsToWire(finite)))), finite);
	for (const wire of ['unlimited', undefined, null, 7, [], {}]) assert.equal(featureLimitsFromWire(wire).listItems, null);
	assert.equal(resolveFeatureLimits('pro', { listItems: -1 }).listItems, 0, 'a corrupt saved value never grants anything');
});

test('request rates come from the tier for accounts and page visitors; other rules are untouched', async () => {
	const tier = (actionRunsPerMinute: number | null) => async () => ({ ...DEFAULT_FEATURE_LIMITS, actionRunsPerMinute });
	assert.equal(await tierRateAllowance('actions.run', 'user:a', tier(null)), null);
	assert.equal(await tierRateAllowance('actions.run', 'user:a', tier(3)), 3);
	assert.equal(await tierRateAllowance('actions.run', null, tier(3)), 3);
	assert.equal(await tierRateAllowance('things.write', null, tier(null)), undefined);
	assert.equal(await tierRateAllowance('actions.run', 'app:x', tier(null)), undefined);
	for (const rule of ['auth.login', 'auth.register', 'things.post', 'constructor']) {
		assert.equal(Object.prototype.hasOwnProperty.call(TIER_RATE_LIMITS, rule), false, rule);
		assert.equal(await tierRateAllowance(rule, 'user:a', tier(null)), undefined, rule);
	}
});
