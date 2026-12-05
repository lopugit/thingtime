import { json, JSON_BODY_WITHOUT_APPLICATION_LIMIT, readJsonBody } from '~/api/http';

import { AGENT_TOKEN_PRESETS, parseAgentRequestDecision } from '~/api/utils/agents/tokenRequestCore';
import { decideAgentRequest, listAgentRequests } from '~/api/utils/agents/tokenRequests';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { PAT_SCOPE_CATALOG, PAT_VISIBILITY_CATALOG } from '~/api/utils/auth/patTokens';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' };

// The owner's side of agent token requests. Like token management it needs a
// FULL session: getCurrentUser rejects personal access tokens, so no token can
// approve a request (or mint itself a sibling).

// GET /api/v1/tokens/requests[?request=<id>] — open and recently decided
// requests (newest first), plus the rule presets and catalogs the popup renders.
export const loader = async ({ request }: { request: Request }) => {
  const user = await getCurrentUser(request);
  if (!user) return json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const limit = await enforceRateLimit(request, 'agent-requests.read', `user:${user.id}`);
  if (!limit.allowed) return json({ ok: false, error: 'You’re checking very fast — take a breather 🌸' }, rateLimitedResponseInit(limit));
  const requestId = new URL(request.url).searchParams.get('request');
  const requests = await listAgentRequests(user.id, requestId && /^[A-Za-z0-9-]+$/.test(requestId) ? requestId : null);
  return json({ ok: true, requests, presets: AGENT_TOKEN_PRESETS, scopes: PAT_SCOPE_CATALOG, visibilities: PAT_VISIBILITY_CATALOG }, { headers: NO_STORE });
};

// POST /api/v1/tokens/requests — decide one request:
//   { requestId, decision: 'deny' }
//   { requestId, decision: 'approve', tokenId, things? }          hand over an existing token
//   { requestId, decision: 'approve', token: { preset?, scopes?, visibility?,
//     expiresInMs?, maxUses?, onlyCreatedThings?, sandboxReads?, name? }, things? }
// The selected things list is user content and carries no application cap.
export const action = async ({ request }: { request: Request }) => {
  if (request.method.toUpperCase() !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: { Allow: 'GET, POST' } });
  }
  const user = await getCurrentUser(request);
  if (!user) return json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const limit = await enforceRateLimit(request, 'agent-requests.decide', `user:${user.id}`, { failClosed: true });
  if (!limit.allowed) return json({ ok: false, error: 'You’re answering very fast — take a breather 🌸' }, rateLimitedResponseInit(limit));
  const body = await readJsonBody(request, JSON_BODY_WITHOUT_APPLICATION_LIMIT);
  const parsed = parseAgentRequestDecision(body);
  if (parsed.ok === false) return json({ ok: false, error: parsed.error }, { status: parsed.status });
  const result = await decideAgentRequest(user, parsed.decision);
  if (result.ok === false) return json({ ok: false, error: result.error }, { status: result.status });
  return json(result, { headers: NO_STORE });
};
