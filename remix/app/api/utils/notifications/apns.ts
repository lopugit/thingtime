import type { PushDeliveryReport } from './pushDeliveryCore';
import { connect } from 'node:http2';
import { createHash, createPrivateKey, sign } from 'node:crypto';

import { clampPreview } from './notifications';
import { isPersonNotification } from '~/schemas/notificationMutes';
import { dontShowAgainPath, notificationDestination } from '~/utils/notificationDestination';
import { MAX_ID_CHARS } from './listQuery';
import type { EmitNotificationInput } from './notifications';
import { listPushDevicesForUser, removePushDeviceById, type PushDevice } from './pushDevices';

export type { PushDeliveryReport } from './pushDeliveryCore';

type ApnsConfig = { keyId: string; teamId: string; privateKey: string };
export type PushEnvelope = EmitNotificationInput & {
  notificationId: string;
  /** Retries only: limit delivery to these registrations (still only live ones). */
  deviceIds?: readonly string[];
};

const ACTIONS: Record<string, string> = {
  'chat-message': 'sent you a message',
  'chat-request': 'sent you a message request',
  'friend-request': 'sent you a friend request',
  'friend-accepted': 'accepted your friend request',
  'new-follower': 'followed you',
  'post-from-followed': 'shared a new post',
  'post-from-friend': 'shared a post with friends',
  comment: 'commented on your post',
  reply: 'replied to your comment',
  reaction: 'reacted to your post',
  share: 'shared your post',
  mention: 'mentioned you',
  question: 'has a question for you',
  'connection-message': 'sent you a message',
  groups: 'sent a group update'
};

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

const apnsConfig = (): ApnsConfig | null => {
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APNS_TEAM_ID?.trim();
  const raw = process.env.APNS_PRIVATE_KEY?.trim();
  if (!keyId || !teamId || !raw) return null;
  const decoded = raw.includes('BEGIN PRIVATE KEY') ? raw.replace(/\\n/g, '\n') : Buffer.from(raw, 'base64').toString('utf8');
  if (!decoded.includes('BEGIN PRIVATE KEY')) return null;
  return { keyId, teamId, privateKey: decoded };
};

let cachedProviderToken: { value: string; issuedAt: number; signature: string } | null = null;

const providerToken = (config: ApnsConfig): string => {
  const now = Math.floor(Date.now() / 1000);
  const signatureKey = createHash('sha256')
    .update(`${config.teamId}:${config.keyId}:`)
    .update(config.privateKey)
    .digest('hex');
  if (cachedProviderToken && cachedProviderToken.signature === signatureKey && now - cachedProviderToken.issuedAt < 45 * 60) {
    return cachedProviderToken.value;
  }
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: config.keyId }));
  const claims = base64url(JSON.stringify({ iss: config.teamId, iat: now }));
  const signingInput = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(signingInput), {
    key: createPrivateKey(config.privateKey),
    dsaEncoding: 'ieee-p1363'
  });
  const value = `${signingInput}.${base64url(signature)}`;
  cachedProviderToken = { value, issuedAt: now, signature: signatureKey };
  return value;
};

export const notificationURL = (notification: Pick<EmitNotificationInput, 'actor'> & Partial<Pick<EmitNotificationInput, 'type' | 'href' | 'postId' | 'targetId' | 'preview'>>): string =>
  notificationDestination({ ...notification, actorUsername: notification.actor.username });

// The banner's "Don't show again" action. The app registers this category and
// opens `dontShowAgainUrl`; the page there asks before it turns anything off.
// A build that does not know the category shows the banner without the action.
export const APNS_NOTIFICATION_CATEGORY = 'thingtime.notification';

// Clamp at this channel's own boundary, exactly as emails.ts does for the mail
// template. `emitNotification` hands every channel the RAW input, and a preview
// is raw post/comment text (things.ts) bounded only by MAX_TEXT_CHARS = 5000 —
// well past the 4 KB APNs payload ceiling. Unclamped, a long comment made APNs
// reject the whole push with 413/PayloadTooLarge, and since only
// 410/BadDeviceToken/Unregistered is actioned below it failed silently: the
// bell and the email still arrived, the iPhone and Watch got nothing.
export const buildApnsPayload = (notification: PushEnvelope) => {
  const actor = notification.actor.displayName || notification.actor.username || 'Someone';
  const action = ACTIONS[notification.type] || 'sent you a Thingtime notification';
  const preview = clampPreview(notification.preview);
  const title = clampPreview(notification.title);
  // Only a system note speaks through its title alone; everything else names its sender.
  const fromSender = isPersonNotification(notification.type);
  // The history page finds the row by this id; an id it cannot look up gets no action.
  const canTurnOff = notification.notificationId.length <= MAX_ID_CHARS;
  return {
    aps: {
      alert: {
        title: !fromSender && (title || notification.type === 'recording-reminder') ? title || 'A little reminder from Lopu' : `${actor} ${action}`,
        ...(fromSender && title ? { subtitle: title } : {}),
        ...(preview ? { body: preview } : {})
      },
      ...(notification.delivery === 'quiet' ? {} : { sound: 'default' }),
      'interruption-level': notification.delivery === 'urgent' ? 'time-sensitive' : notification.delivery === 'quiet' ? 'passive' : 'active',
      'thread-id': notification.postId || notification.targetId || notification.type,
      ...(canTurnOff ? { category: APNS_NOTIFICATION_CATEGORY } : {})
    },
    notificationId: notification.notificationId,
    type: notification.type,
    url: notificationURL(notification),
    ...(canTurnOff ? { dontShowAgainUrl: dontShowAgainPath(notification.notificationId) } : {}),
    ...(notification.postId ? { postId: notification.postId } : {}),
    ...(notification.targetId ? { targetId: notification.targetId } : {})
  };
};

// APNs collapse identifiers are limited to 64 bytes; reminder/test Thing IDs
// can exceed that. A stable digest preserves coalescing without truncation collisions.
export const apnsCollapseId = (notificationId: string): string =>
  createHash('sha256').update(notificationId).digest('hex');

const sendDevice = async (
  authToken: string,
  device: PushDevice,
  payload: Record<string, unknown>,
  collapseId: string,
  pushType: 'alert' | 'liveactivity' | 'background' = 'alert'
): Promise<{ status: number; reason: string | null }> => {
  const authority = device.environment === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  const client = connect(authority);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      client.on('error', fail);
      client.once('close', () => fail(new Error('APNs connection closed')));
      timeout = setTimeout(() => { fail(new Error('APNs request timed out')); client.destroy(); }, 10_000);
      const request = client.request({
        ':method': 'POST',
        ':path': `/3/device/${device.token}`,
        authorization: `bearer ${authToken}`,
        'apns-topic': device.topic,
        'apns-push-type': pushType,
        'apns-priority': pushType === 'alert' ? '10' : '5',
        'apns-collapse-id': apnsCollapseId(collapseId)
      });
      let status = 0;
      let body = '';
      request.setEncoding('utf8');
      request.on('response', (headers) => { status = Number(headers[':status'] || 0); });
      request.on('data', (chunk) => { if (body.length < 2048) body += chunk; });
      request.on('error', fail);
      request.once('close', () => fail(new Error('APNs stream closed')));
      request.on('end', () => {
        if (settled) return;
        settled = true;
        let reason: string | null = null;
        try { reason = body ? JSON.parse(body).reason || null : null; } catch {}
        resolve({ status, reason });
      });
      request.end(JSON.stringify(payload));
    });
  } finally {
    clearTimeout(timeout);
    client.destroy();
  }
};

export const pushConfigured = (): boolean => {
  try { const config = apnsConfig(); if (!config) return false; const key = createPrivateKey(config.privateKey); return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1'; }
  catch { return false; }
};

const pushDependencies = {
  token: () => { const config = apnsConfig(); return config ? providerToken(config) : null; },
  devices: listPushDevicesForUser,
  send: sendDevice,
  remove: removePushDeviceById
};

const APNS_REASONS = new Set(['BadCollapseId', 'BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic', 'InvalidProviderToken', 'ExpiredProviderToken', 'MissingProviderToken', 'TopicDisallowed', 'BadTopic', 'MissingTopic', 'TooManyProviderTokenUpdates', 'TooManyRequests', 'PayloadTooLarge', 'Forbidden', 'BadCertificate', 'BadCertificateEnvironment', 'InternalServerError', 'ServiceUnavailable', 'Shutdown']);

// Apple asks callers to retry these later; every other refusal is final for
// that registration. A transport failure is retried too: Apple's answer was
// lost, and the shared collapse id keeps a repeat from showing twice.
export const RETRYABLE_APNS_REASONS = new Set(['TooManyRequests', 'InternalServerError', 'ServiceUnavailable', 'Shutdown', 'TransportError']);

// Counts and bounded reason codes only: never expose tokens, signing material,
// provider responses, or another account's registrations to the settings UI.
// `retryDeviceIds` (registration ids, never tokens) stays server-side: the
// delivery outbox uses it and callers only ever see the report.
export const createDetailedPushSender = (deps = pushDependencies) => async (notification: PushEnvelope): Promise<{ report: PushDeliveryReport; retryDeviceIds: string[] }> => {
  const report: PushDeliveryReport = { status: 'failed', attempted: 0, accepted: 0, rejected: 0, ios: 0, watchos: 0, reasons: [] };
  const retryDeviceIds: string[] = [];
  let authToken: string | null;
  try { authToken = deps.token(); } catch { return { report: { ...report, status: 'unconfigured' }, retryDeviceIds }; }
  if (!authToken) return { report: { ...report, status: 'unconfigured' }, retryDeviceIds };
  const only = notification.deviceIds ? new Set(notification.deviceIds) : null;
  const devices = (await deps.devices(notification.recipientId)).filter((device) => !only || only.has(device.id));
  if (!devices.length) return { report: { ...report, status: 'no-devices' }, retryDeviceIds };
  const payload = buildApnsPayload(notification);
  for (let offset = 0; offset < devices.length; offset += 4) {
    await Promise.all(devices.slice(offset, offset + 4).map(async device => {
      report.attempted++;
      try {
        const response = await deps.send(authToken!, device, payload, notification.notificationId);
        if (response.status === 200) { report.accepted++; report[device.platform]++; return; }
        report.rejected++;
        const reason = response.reason && APNS_REASONS.has(response.reason) ? response.reason : 'ProviderRejected';
        report.reasons.push(reason);
        if (RETRYABLE_APNS_REASONS.has(reason)) retryDeviceIds.push(device.id);
        if (response.status === 410 || ['BadDeviceToken', 'Unregistered'].includes(reason)) await deps.remove(device.id).catch(() => {});
      } catch { report.rejected++; report.reasons.push('TransportError'); retryDeviceIds.push(device.id); }
    }));
  }
  report.status = report.accepted === report.attempted ? 'accepted' : report.accepted ? 'partial' : 'failed';
  report.reasons = [...new Set(report.reasons)];
  return { report, retryDeviceIds };
};

export const createPushSender = (deps = pushDependencies) => {
  const send = createDetailedPushSender(deps);
  return async (notification: PushEnvelope): Promise<PushDeliveryReport> => (await send(notification)).report;
};

export const sendDetailedNotificationPush = createDetailedPushSender();

/**
 * Every notification push. Registrations Apple asked to retry (or whose
 * answer was lost) go to the durable delivery outbox, which the due-work
 * engine retries with backoff; the caller still gets this attempt's report.
 */
export const sendNotificationPush = async (notification: PushEnvelope): Promise<PushDeliveryReport> => {
  const { report, retryDeviceIds } = await sendDetailedNotificationPush(notification);
  if (retryDeviceIds.length) {
    const { schedulePushRetry } = await import('./pushRetry');
    await schedulePushRetry(notification, retryDeviceIds).catch(() => undefined);
  }
  return report;
};

/** Reuse signing and bounded HTTP/2 transport; activity tokens are not alert devices. */
export const sendLiveActivityPush = async (
  device: PushDevice,
  payload: Record<string, unknown>,
  activityId: string
): Promise<{ status: number; reason: string | null }> => {
  const config = apnsConfig();
  if (!config) return { status: 503, reason: 'Unconfigured' };
  return sendDevice(providerToken(config), device, payload, activityId, 'liveactivity');
};

/** One pre-authorized registration only. Never calls user fan-out. */
export const createCanonicalDeviceAlertSender = (deps = {
  token: () => { const config = apnsConfig(); return config ? providerToken(config) : null; },
  send: sendDevice,
  remove: removePushDeviceById
}) => async (device: PushDevice, notification: {notificationId: string; title: string; message: string; sound: string | null}) => {
  if (notification.sound !== null && !/^(default|tt-[a-f0-9]{64}\.caf)$/.test(notification.sound)) throw new Error('Invalid prepared alert sound');
  const token = deps.token();
  if (!token) return {status: 'unconfigured' as const};
  const payload = {aps: {alert: {title: clampPreview(notification.title) || 'Thingtime', body: clampPreview(notification.message) || ''}, ...(notification.sound ? {sound: notification.sound} : {}), 'thread-id': notification.notificationId}, notificationId: notification.notificationId, type: 'device-alert', url: '/things'};
  const result = await deps.send(token, device, payload, notification.notificationId);
  if (result.status === 410 || ['BadDeviceToken', 'Unregistered'].includes(result.reason || '')) await deps.remove(device.id).catch(() => {});
  return {status: result.status === 200 ? 'provider-accepted' as const : 'rejected' as const, reason: result.reason && APNS_REASONS.has(result.reason) ? result.reason : null};
};
export const sendCanonicalDeviceAlert = createCanonicalDeviceAlertSender();

/** Wakes one paired phone without showing anything. Apple may delay or drop it. */
export const createDeviceWakeSender = (deps = {
  token: () => { const config = apnsConfig(); return config ? providerToken(config) : null; },
  send: sendDevice,
  remove: removePushDeviceById
}) => async (device: PushDevice, type: 'location-request'): Promise<'sent' | 'unreachable' | 'refused'> => {
  const token = deps.token();
  if (!token) return 'unreachable';
  const result = await deps.send(token, device, {aps: {'content-available': 1}, type}, `${type}:${device.id}`, 'background');
  if (result.status === 200) return 'sent';
  if (result.status !== 410 && !['BadDeviceToken', 'Unregistered'].includes(result.reason || '')) return 'refused';
  await deps.remove(device.id).catch(() => {});
  return 'unreachable';
};
export const sendDeviceWake = createDeviceWakeSender();
