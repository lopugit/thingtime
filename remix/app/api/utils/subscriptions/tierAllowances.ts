import { getSubscription } from './subscriptions';
import { resolveTierAllowances, type TierAllowances } from './tierCatalog';

// Server-side resolution of an account's item-count allowances. The session
// projection already carries them (toPublicUser); scoped actors without one
// fall back to the protected home-plane subscription, including pinned
// revisions and per-account admin overrides. Never accepts a client value.
// The pure check lives in tierCatalog.ts (checkTierAllowances).
export const accountTierAllowances = async (user: { id: string; tierAllowances?: TierAllowances | null }): Promise<TierAllowances> => {
	if (user.tierAllowances) return user.tierAllowances;
	const subscription = await getSubscription('user', user.id);
	return resolveTierAllowances(subscription.tier, subscription.effective);
};
