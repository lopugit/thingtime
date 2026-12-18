import { json, readJsonBody } from '~/api/http';

import { AGENT_REQUEST_POLL_MS, parseAgentRequestCreate } from '~/api/utils/agents/tokenRequestCore';
import { createAgentTokenRequest, findAgentRequestTarget } from '~/api/utils/agents/tokenRequests';
import { getLayerUrl } from '~/api/utils/http/getLayer';
import { resolvePublicOrigin } from '~/api/utils/auth/publicOrigin';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

// A fixed control message (who to ask, the agent's name and reason, an optional
// retry secret and the rules it hopes for) — never user content.
const MAX_BODY_BYTES = 64 * 1024;

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' };

// POST /api/v1/user-request-token — an agent asks an account owner for an
// access token. Anonymous by design: the agent has no credential yet. Through
// the -get layer this is simply
//   GET /api/v1/user-request-token-get?payload={"user":"<username>","name":"My agent"}
// The owner is notified on every device and approves or denies in a popup.
// The reply carries the poll secret and a ready-to-open status link.
export const action = async ({ request }: { request: Request }) => {
  if (request.method.toUpperCase() !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: { Allow: 'POST' } });
  }
  const ipLimit = await enforceRateLimit(request, 'agent-requests.create', null, { failClosed: true });
  if (!ipLimit.allowed) return json({ ok: false, error: 'Too many requests from here — try again later 🌸' }, rateLimitedResponseInit(ipLimit));

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  const parsed = parseAgentRequestCreate(body);
  if (parsed.ok === false) return json({ ok: false, error: parsed.error }, { status: parsed.status, headers: NO_STORE });

  const target = await findAgentRequestTarget(parsed.input.username);
  if (!target) return json({ ok: false, error: 'No account with that username accepts agent requests' }, { status: 404, headers: NO_STORE });

  const targetLimit = await enforceRateLimit(request, 'agent-requests.create-target', `user:${target.id}`, { failClosed: true });
  if (!targetLimit.allowed) {
    return json({ ok: false, error: 'This account has too many open agent requests right now — try again later 🌸' }, rateLimitedResponseInit(targetLimit));
  }

  const result = await createAgentTokenRequest(target, parsed.input, request.headers.get('user-agent'));
  if (result.ok === false) return json({ ok: false, error: result.error }, { status: result.status, headers: NO_STORE });

  const origin = resolvePublicOrigin(request).origin;
  return json(
    {
      ok: true,
      requestId: result.doc.requestId,
      status: 'pending',
      user: target.username,
      secret: result.secret,
      expiresAt: new Date(result.doc.expiresAt).toISOString(),
      pollAfterMs: AGENT_REQUEST_POLL_MS,
      statusUrl: getLayerUrl(origin, '/api/v1/user-request-token-status', { secret: result.secret }),
      message: `${target.username} was notified on their devices. Open statusUrl every few seconds until status is approved (the token is in the reply) or denied. Keep secret private — it collects the token.`
    },
    { status: result.created ? 201 : 200, headers: NO_STORE }
  );
};
