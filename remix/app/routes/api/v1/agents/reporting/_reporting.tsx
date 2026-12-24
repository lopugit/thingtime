import { json, readJsonBody, tierBodyBudget } from '~/api/http';
import { agentReporting } from '~/api/utils/agents/reporting';
import { inspectThingsActor } from '~/api/utils/auth/patTokens';
import { accountFeatureLimits } from '~/api/utils/subscriptions/accountFeatureLimits';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

export async function action({ request }: { request: Request }) {
  const limit = await enforceRateLimit(request, 'actions.run', null, { failClosed: true });
  if (!limit.allowed) return json({ ok: false, error: 'Too many reporting requests' }, rateLimitedResponseInit(limit));
  // A post's rich text has no fixed ceiling for an authorized account. Anyone
  // else keeps the small budget, and agentReporting refuses them itself. Inspecting spends no token use.
  const admitted = await inspectThingsActor(request, 'agents.report');
  const user = admitted.ok ? admitted.actor.user : null;
  const budget = user ? tierBodyBudget(await accountFeatureLimits(user)) : 96 * 1024;
  const result = await agentReporting(request, await readJsonBody(request, budget));
  return json(result, { status: result.ok === false ? result.status : 200,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' } });
}
