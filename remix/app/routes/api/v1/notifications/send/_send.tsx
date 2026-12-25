import { json, readJsonBody } from '~/api/http';
import { resolveThingsActor } from '~/api/utils/auth/patTokens';
import { isCustomMongoEndpointActive } from '~/api/utils/mongodb/endpoint';
import { sendConnectionMessage } from '~/api/utils/notifications/connectionMessage';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const refuse = (status: number, error: string) => json({ ok: false, error }, { status });

export const action = async ({ request }: { request: Request }) => {
  if (isCustomMongoEndpointActive()) return refuse(400, 'Notifications belong to your home account; custom database selection is not supported');
  const resolved = await resolveThingsActor(request, 'notifications.send');
  if (resolved.ok === false) return refuse(resolved.status, resolved.error);
  const { user, pat } = resolved.actor;
  if (!user) return refuse(401, 'Unauthorized');
  // Only a connection can be named as the sender, so a signed-in session has no use for this.
  if (!pat) return refuse(403, 'Send this with a personal access token that has the notifications.send permission');
  // A token limited to what it created has no reach into the rest of the account.
  if (pat.onlyCreatedThings || pat.sandboxReads) return refuse(403, 'A token limited to the Things it created cannot send notifications');
  const limit = await enforceRateLimit(request, 'notifications.send', `user:${user.id}`, { failClosed: true });
  if (!limit.allowed) return json({ ok: false, error: 'Your connections sent too many notifications this hour. Retry later' }, rateLimitedResponseInit(limit));
  const result = await sendConnectionMessage(user.id, pat, await readJsonBody(request, 64 * 1024));
  return result.ok === false ? refuse(result.status, result.error) : json(result);
};
