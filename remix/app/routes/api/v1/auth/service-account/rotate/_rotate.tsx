import { json, readJsonBody } from '~/api/http';
import { getAuthToken } from '~/api/utils/auth/authCookie';
import { rotateServiceAccount } from '~/api/utils/auth/serviceAccounts';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const MAX_BODY_BYTES = 16 * 1024;

// POST /api/v1/auth/service-account/rotate
// Starts a new 90-day service credential after the account password checks
// out. The bearer, if sent, is retired only once that check succeeds, and a
// bearer alone cannot extend its own life.
export const action = async ({ request }: { request: Request }) => {
  if (request.method !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: { Allow: 'POST' } });
  }

  const limit = await enforceRateLimit(request, 'auth.serviceAccountRotate', null, { failClosed: true });
  if (!limit.allowed) {
    if (limit.unavailable) {
      return json(
        { ok: false, error: 'Service-account rotation is temporarily unavailable. Please try again shortly.' },
        { status: 503, headers: { 'Retry-After': '5' } }
      );
    }
    return json(
      { ok: false, error: 'Too many service-account rotation attempts — please wait before trying again' },
      rateLimitedResponseInit(limit)
    );
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  const result = await rotateServiceAccount({
    username: body?.username,
    password: body?.password,
    bearerToken: await getAuthToken(request)
  });

  if (result.ok === false) {
    return json({ ok: false, error: result.error }, { status: result.status });
  }

  return json({
    ok: true,
    accessToken: result.accessToken,
    tokenType: result.tokenType,
    expiresAt: result.expiresAt
  });
};
