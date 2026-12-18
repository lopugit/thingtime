import { json, readJsonBody } from '~/api/http';

import { agentTokenRequestStatus } from '~/api/utils/agents/tokenRequests';
import { resolvePublicOrigin } from '~/api/utils/auth/publicOrigin';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const MAX_BODY_BYTES = 16 * 1024;
const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0', 'Referrer-Policy': 'no-referrer' };

// The agent's poll for one request. The secret returned by
// /api/v1/user-request-token is the only authorization: it is never stored
// (only its SHA-256), and the reply carries the token once the owner approves.
// GET ?secret=… (and so the -get layer's payload {"secret":"…"}) or POST {secret}.
const respond = async (request: Request, secret: unknown) => {
  const limit = await enforceRateLimit(request, 'agent-requests.status', null, { failClosed: true });
  if (!limit.allowed) return json({ ok: false, error: 'Polling very fast — slow down a little 🌸' }, rateLimitedResponseInit(limit));
  const result = await agentTokenRequestStatus(secret, resolvePublicOrigin(request).origin);
  if (result.ok === false) return json({ ok: false, error: result.error }, { status: result.status, headers: NO_STORE });
  return json(result, { headers: NO_STORE });
};

export const loader = async ({ request }: { request: Request }) => respond(request, new URL(request.url).searchParams.get('secret'));

export const action = async ({ request }: { request: Request }) => {
  if (request.method.toUpperCase() !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: { Allow: 'GET, POST' } });
  }
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  return respond(request, body?.secret);
};
