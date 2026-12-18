import { withVaultRequest } from '~/api/utils/auth/vaultRequest';
import { redirect as httpRedirect, json, readJsonBody, requireJsonContentType } from '~/api/http';

import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { completeOAuth, requestOrigin, oauthSessionBinding, receiveOAuthBrowserReturn, collectOAuthBrowserReturn } from '~/api/utils/connections/oauth';
import { browserReturnLinks } from '~/connections/browserReturn';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const privateHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

const redirect = (url: string) => httpRedirect(url, { headers: privateHeaders });

// GET /api/v1/connections/oauth/callback — the provider returns here after
// its sign-in. The code is exchanged server-side, the token response is
// sealed into the external account's secure blob, and the browser lands back
// on /connections with a success or error flag (never any token material).
export const loader = async ({ request }: { request: Request }) => withVaultRequest(request, async () => {
  const url = new URL(request.url);
  const origin = requestOrigin(request);
  const params = {
    code: url.searchParams.get('code'),
    state: url.searchParams.get('state') ?? '',
    error: url.searchParams.get('error')
  };
  const target = await receiveOAuthBrowserReturn(params, origin);
  if (target) {
    const link = target === 'invalid' ? '' : '<p><a href="' + browserReturnLinks[target] + '">Return to Thingtime</a></p>';
    const message = target === 'invalid' ? 'Start sign-in again in Thingtime.' : 'Return to the Thingtime app to finish sign-in. You can close this tab.';
    return new Response(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>Return to Thingtime</title><main><h1>Return to Thingtime</h1><p>' + message + '</p>' + link + '</main></html>',
      {
        status: target === 'invalid' ? 400 : 200,
        headers: {
          ...privateHeaders,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          'X-Content-Type-Options': 'nosniff'
        }
      }
    );
  }

  const user = await getCurrentUser(request);
  if (!user || user.accountKind === 'service') {
    return redirect('/login');
  }

  // Every other endpoint in this family carries a bucket; this one leaves our
  // infrastructure hardest. One hit runs a token exchange AND a profile read
  // against the provider, on the deployment's shared client credentials — and
  // one-use state stops replay and this rate limit also bounds fresh attempts
  // that could otherwise generate outbound requests to a third party's token endpoint,
  // attributable to this deployment's client id. `connections.provider` is the
  // bucket the config already defines for exactly this ("calls that leave our
  // infrastructure for a provider API"); a real link needs ONE callback, so
  // 20/min is invisible to the actual flow. Redirect (not JSON) on refusal:
  // this route is a browser landing, and /connections turns oauthError into a
  // Lopu toast — same shape as the failure path below.
  const limit = await enforceRateLimit(request, 'connections.provider', `user:${user.id}`, { failClosed: true });
  if (!limit.allowed) {
    return redirect('/connections?oauthError=rateLimited');
  }

  const result = await completeOAuth({ ...user, sessionBinding: (await oauthSessionBinding(request)) || undefined }, params, origin);
  // A CODE, never the message. Everything this redirect carries is text the
  // page renders inside Thingtime's own toast, and this route is a GET a
  // stranger can send a signed-in victim to — so prose here is prose they
  // chose. `result.provider` is safe for the opposite reason: it is a provider
  // id off our static catalogue, not anything off the request.
  if (result.ok === false) {
    return redirect(`/connections?oauthError=${result.oauthCode || 'failed'}`);
  }
  return redirect(`/connections?connected=${encodeURIComponent(result.provider)}`);
});

// The return receipt is private and must never appear in a URL.
export const action = async ({ request }: { request: Request }) => withVaultRequest(request, async () => {
  const user = await getCurrentUser(request);
  if (!user || user.accountKind === 'service') return json({ ok: false, error: 'Unauthorized' }, { status: 401, headers: privateHeaders });
  const unsupported = requireJsonContentType(request);
  if (unsupported) return unsupported;
  const limit = await enforceRateLimit(request, 'connections.write', 'user:' + user.id, { failClosed: true });
  if (!limit.allowed) return json({ ok: false, error: 'Too many sign-in requests.' }, rateLimitedResponseInit(limit));
  const body = await readJsonBody(request, 512);
  if (body?.expectedOwnerId !== user.id) return json({ ok: false, error: 'Your Thingtime account changed.' }, { status: 409, headers: privateHeaders });
  const result = await collectOAuthBrowserReturn(
    { ...user, sessionBinding: (await oauthSessionBinding(request)) || undefined },
    body.returnId,
    requestOrigin(request),
    async () => (await enforceRateLimit(request, 'connections.provider', 'user:' + user.id, { failClosed: true })).allowed
  );
  return json({ ok: true, ...result }, { headers: privateHeaders });
});
