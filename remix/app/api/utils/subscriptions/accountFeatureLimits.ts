import { getSubscription } from './subscriptions';
import { DEFAULT_FEATURE_LIMITS, featureLimitsFromWire, resolveFeatureLimits, type FeatureLimits, type FeatureLimitsWire } from './featureLimits';

// Server-side resolution of an account's feature limits, for the person acting
// and for the owner of a page somebody else is viewing. Owners, creators and
// admins resolve exactly like everyone else; there is no bypass. The session
// projection already carries them (toPublicUser). Never accepts a client value.
//
// Page loads and Action runs are hot, and a limit may lag a plan change by a
// few seconds, so owner lookups are remembered briefly.
const REMEMBER_MS = 30_000;
const REMEMBERED_ACCOUNTS = 2_000;

export const createAccountFeatureLimits = (subscription: typeof getSubscription, now: () => number = Date.now) => {
	const remembered = new Map<string, { at: number; limits: Promise<FeatureLimits> }>();
	return async (account: { id?: string | null; featureLimits?: FeatureLimitsWire | null } | null | undefined): Promise<FeatureLimits> => {
		if (account?.featureLimits) return featureLimitsFromWire(account.featureLimits);
		const id = account?.id;
		// A signed-out visitor or seeded system content has no subscription.
		if (!id || id === 'system') return DEFAULT_FEATURE_LIMITS;
		const known = remembered.get(id);
		if (known && now() - known.at < REMEMBER_MS) return known.limits;
		const limits = subscription('user', id).then(
			(info) => resolveFeatureLimits(info.tier, info.effective),
			(error) => {
				remembered.delete(id);
				console.error('[feature-limits] subscription unavailable, using the default tier:', error?.message || error);
				return DEFAULT_FEATURE_LIMITS;
			}
		);
		remembered.delete(id);
		remembered.set(id, { at: now(), limits });
		if (remembered.size > REMEMBERED_ACCOUNTS) remembered.delete(remembered.keys().next().value as string);
		return limits;
	};
};

export const accountFeatureLimits = createAccountFeatureLimits((...args) => getSubscription(...args));
