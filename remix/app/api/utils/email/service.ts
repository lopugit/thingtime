import { COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';

import {
  getEmailMessagesCollection,
  getEmailSuppressionListCollection,
  getEmailUnsubscribesCollection
} from '../mongodb/collections';

import { getEmailConfig, getFromAddressForStream } from './config';
import { sendWithSes } from './ses';
import type { EmailConfig, EmailStream } from './config';
import type { EmailDeliveryResult, EmailSendInput, EmailSendResult, EmailStatus } from './types';
import { announceDueWork } from '../automation/dueWorkSignals';
import { earliest, later } from '../automation/dueWorkCore';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const normalizeRecipients = (to: string | string[]) =>
  Array.from(new Set((Array.isArray(to) ? to : [to]).map(normalizeEmail).filter(Boolean)));

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

const getSuppressedRecipients = async (recipients: string[], stream: EmailStream) => {
  const suppressionDocs = await (await getEmailSuppressionListCollection())
    .find({
      email: { $in: recipients },
      active: { $ne: false }
    })
    .project({ email: 1 })
    .toArray();

  const suppressed = new Set(
    suppressionDocs
      .map((doc) => (typeof doc.email === 'string' ? normalizeEmail(doc.email) : ''))
      .filter(Boolean)
  );

  if (stream === 'newsletter') {
    const unsubscribeDocs = await (await getEmailUnsubscribesCollection())
      .find({ email: { $in: recipients } })
      .project({ email: 1 })
      .toArray();
    unsubscribeDocs.forEach((doc) => {
      if (typeof doc.email === 'string') suppressed.add(normalizeEmail(doc.email));
    });
  }

  return recipients.filter((recipient) => suppressed.has(recipient));
};

const sendWithConsole = async (
  input: EmailSendInput & { to: string[]; from: string; replyTo?: string }
): Promise<EmailDeliveryResult> => {
  console.log(
    [
      `[email][console] ${input.stream || 'transactional'} message to ${input.to.join(', ')}`,
      `from: ${input.from}`,
      input.replyTo ? `reply-to: ${input.replyTo}` : undefined,
      `subject: ${input.subject}`,
      input.text
    ]
      .filter(Boolean)
      .join('\n')
  );

  return {
    delivered: false,
    provider: 'console'
  };
};

const deliverEmail = async (
  input: EmailSendInput & { to: string[]; from: string; replyTo?: string },
  config: EmailConfig
) => {
  if (config.provider === 'ses') {
    return sendWithSes(input, config);
  }

  return sendWithConsole(input);
};

const updateMessageStatus = async (
  emailMessageId: any,
  status: EmailStatus,
  fields: Record<string, any> = {}
) => {
  await (await getEmailMessagesCollection()).updateOne(
    { _id: emailMessageId },
    {
      $set: {
        status,
        updatedAt: new Date(),
        ...fields
      }
    }
  );
};

export const sendEmail = async (input: EmailSendInput): Promise<EmailSendResult> => {
  const config = getEmailConfig();
  const stream = input.stream || 'transactional';
  const to = normalizeRecipients(input.to);
  if (!to.length) throw new Error('[email] at least one recipient is required');

  const from = input.from || getFromAddressForStream(stream, config);
  const replyTo = input.replyTo || config.replyTo;
  const now = new Date();

  // Secret-bearing mail (OTP codes, reset links) is delivered in full but the
  // outbox stores only a placeholder — a DB read must never be able to replay
  // the code/link that authOtps/passwordResets deliberately hash or single-use.
  const REDACTED = '[redacted: single-use secret]';
  const storedHtml = input.sensitive ? REDACTED : input.html;
  const storedText = input.sensitive ? REDACTED : input.text;

  const inserted = await (await getEmailMessagesCollection()).insertOne({
    provider: config.provider,
    stream,
    templateKey: input.templateKey || null,
    status: 'queued',
    from,
    replyTo: replyTo || null,
    to,
    subject: input.subject,
    html: storedHtml,
    text: storedText,
    sensitive: !!input.sensitive,
    metadata: input.metadata || {},
    tags: input.tags || {},
    schemaVersion: COLLECTION_SCHEMA_VERSIONS.email_messages,
    createdAt: now,
    updatedAt: now
  });

  const emailMessageId = String(inserted.insertedId);
  const suppressedRecipients = await getSuppressedRecipients(to, stream);

  // Only skip the recipients that opted out; deliver to the rest. Skipping the
  // whole message because one address on a multi-recipient send is suppressed
  // would silently drop mail for people who never unsubscribed.
  const deliverTo = to.filter((recipient) => !suppressedRecipients.includes(recipient));
  if (!deliverTo.length) {
    await updateMessageStatus(inserted.insertedId, 'skipped', {
      skippedAt: new Date(),
      skippedReason: 'suppressed_recipient',
      suppressedRecipients
    });
    return {
      delivered: false,
      via: config.provider,
      status: 'skipped',
      emailMessageId,
      error: `Suppressed recipient: ${suppressedRecipients.join(', ')}`
    };
  }

  try {
    const delivery = await deliverEmail({ ...input, stream, to: deliverTo, from, replyTo }, config);
    const status: EmailStatus = delivery.delivered ? 'sent' : 'logged';
    await updateMessageStatus(inserted.insertedId, status, {
      sentAt: delivery.delivered ? new Date() : null,
      loggedAt: delivery.delivered ? null : new Date(),
      providerMessageId: delivery.providerMessageId || null,
      // record who was dropped so the outbox reflects the true recipient set
      ...(suppressedRecipients.length ? { suppressedRecipients } : {})
    });

    return {
      delivered: delivery.delivered,
      via: delivery.provider,
      status,
      emailMessageId,
      providerMessageId: delivery.providerMessageId
    };
  } catch (err) {
    const message = errorMessage(err);
    // A definite provider refusal (throttling, 5xx) of mail whose body is
    // stored goes to the outbox; anything ambiguous, sensitive or fail-closed
    // stays failed so a delivered message is never sent twice.
    const retryAt = !input.sensitive && !config.failClosed && isRetryableEmailError(err) ? nextEmailAttemptAt(1, Date.now()) : null;
    await updateMessageStatus(inserted.insertedId, retryAt ? 'retrying' : 'failed', {
      failedAt: new Date(),
      error: message,
      ...(retryAt ? { attempts: 1, nextAttemptAt: retryAt } : {})
    });
    if (retryAt) announceDueWork('email-outbox', retryAt);

    if (config.failClosed) throw err;

    console.error(`[email] failed to send ${emailMessageId}: ${message}`);
    return {
      delivered: false,
      via: config.provider,
      status: 'failed',
      emailMessageId,
      // The provider's own words stay in the outbox and the log above.
      error: 'Email delivery failed'
    };
  }
};

// ---------------------------------------------------------------------------
// Email outbox (due-work kind `email-outbox`). `email_messages` rows already
// are the outbox: each send inserts `queued` before talking to the provider.
//
// - `retrying`: the provider definitely refused (throttling or a server error)
//   and the stored body is resent at `nextAttemptAt`, waiting 1, 5, 30 and 120
//   minutes between tries, then `failed`.
// - `sending`: an outbox resend holds the row until `leaseUntil`.
// - A row still `queued` (or `sending` past its lease) long after its send
//   began was interrupted before the provider answered. It may have been
//   delivered, so it is marked `failed` with `interrupted: true` and never
//   resent automatically.
//
// Every query uses the existing (stream, status, createdAt) index.
// ---------------------------------------------------------------------------
export const EMAIL_RETRY_DELAYS_MS: readonly number[] = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
export const EMAIL_INTERRUPTED_AFTER_MS = 15 * 60_000;
const EMAIL_STREAMS: readonly EmailStream[] = ['transactional', 'newsletter', 'notification'];
const EMAIL_LEASE_MS = 2 * 60_000;

/** When try `attempts + 1` is due, or null once the tries are used up. */
export const nextEmailAttemptAt = (attempts: number, now: number): Date | null => {
  const delay = EMAIL_RETRY_DELAYS_MS[attempts - 1];
  return delay === undefined ? null : new Date(now + delay);
};

const RETRYABLE_EMAIL_ERRORS = new Set([
  'Throttling', 'ThrottlingException', 'TooManyRequestsException', 'LimitExceededException',
  'ServiceUnavailable', 'ServiceUnavailableException', 'InternalFailure', 'InternalServerError', 'InternalServiceErrorException'
]);

/**
 * Only answers the provider actually gave: an AWS service error carries the
 * HTTP status it responded with. A timeout or dropped connection has none and
 * may have been accepted, so it is not retried.
 */
export const isRetryableEmailError = (error: unknown): boolean => {
  const value = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } } | null;
  const status = value?.$metadata?.httpStatusCode;
  if (typeof status !== 'number') return false;
  return status === 429 || status >= 500 || (typeof value?.name === 'string' && RETRYABLE_EMAIL_ERRORS.has(value.name));
};

/** Earliest outbox work: a retry, a held lease, or a send that may be stuck. */
export const nextEmailOutboxDueAt = async (): Promise<Date | null> => {
  const messages = await getEmailMessagesCollection();
  const perStream = await Promise.all(
    EMAIL_STREAMS.map(async (stream) => {
      const [pending, oldestQueued] = await Promise.all([
        messages
          .find({ stream, status: { $in: ['retrying', 'sending'] } }, { projection: { _id: 0, status: 1, nextAttemptAt: 1, leaseUntil: 1 }, maxTimeMS: 5_000 })
          .limit(100)
          .toArray(),
        messages.find({ stream, status: 'queued' }, { projection: { _id: 0, createdAt: 1 }, maxTimeMS: 5_000 }).sort({ createdAt: 1 }).limit(1).toArray()
      ]);
      return [
        ...pending.map((row: any) => (row.status === 'retrying' && row.nextAttemptAt instanceof Date ? later(row.nextAttemptAt, row.leaseUntil) : row.leaseUntil instanceof Date ? row.leaseUntil : new Date())),
        ...oldestQueued.map((row: any) => (row.createdAt instanceof Date ? new Date(row.createdAt.getTime() + EMAIL_INTERRUPTED_AFTER_MS) : null))
      ];
    })
  );
  return earliest(perStream.flat());
};

/** Resend due retries and close interrupted sends, until the deadline. Counts only. */
export const drainEmailOutbox = async (input: { deadlineAt: number }) => {
  const messages = await getEmailMessagesCollection();
  const config = getEmailConfig();
  const counts = { delivered: 0, retrying: 0, failed: 0, interrupted: 0, processed: 0 };
  // Interrupted sends first: one bounded update per stream, no provider call.
  const stale = new Date(Date.now() - EMAIL_INTERRUPTED_AFTER_MS);
  for (const stream of EMAIL_STREAMS) {
    if (Date.now() >= input.deadlineAt) break;
    for (const filter of [
      { stream, status: 'queued', createdAt: { $lte: stale } },
      { stream, status: 'sending', leaseUntil: { $lte: new Date() } }
    ]) {
      const rows = await messages.find(filter, { projection: { _id: 1 }, maxTimeMS: 5_000 }).limit(200).toArray();
      if (!rows.length) continue;
      const result = await messages.updateMany(
        { _id: { $in: rows.map((row) => row._id) }, status: filter.status },
        {
          $set: { status: 'failed', interrupted: true, failedAt: new Date(), updatedAt: new Date(), error: 'Interrupted before the provider answered; not resent because it may have been delivered.' },
          $unset: { leaseUntil: '', nextAttemptAt: '' }
        }
      );
      counts.interrupted += result.modifiedCount;
      counts.processed += result.modifiedCount;
    }
  }
  for (let n = 0; n < 100 && Date.now() < input.deadlineAt; n++) {
    let row: any = null;
    for (const stream of EMAIL_STREAMS) {
      const now = new Date();
      row = await messages.findOneAndUpdate(
        { stream, status: 'retrying', nextAttemptAt: { $lte: now } },
        { $set: { status: 'sending', leaseUntil: new Date(now.getTime() + EMAIL_LEASE_MS), updatedAt: now } },
        { returnDocument: 'after' }
      );
      if (row) break;
    }
    if (!row) break;
    counts.processed++;
    const attempts = (Number.isSafeInteger(row.attempts) ? row.attempts : 1) + 1;
    try {
      if (row.sensitive) throw Object.assign(new Error('Sensitive mail is never resent from storage.'), { permanent: true });
      const to: string[] = Array.isArray(row.to) ? row.to : [];
      const suppressed = await getSuppressedRecipients(to, row.stream);
      const deliverTo = to.filter((recipient) => !suppressed.includes(recipient));
      if (!deliverTo.length) {
        await updateMessageStatus(row._id, 'skipped', { skippedAt: new Date(), skippedReason: 'suppressed_recipient', suppressedRecipients: suppressed, attempts, leaseUntil: null });
        continue;
      }
      const delivery = await deliverEmail(
        { to: deliverTo, from: row.from, replyTo: row.replyTo || undefined, subject: row.subject, html: row.html, text: row.text, stream: row.stream, templateKey: row.templateKey || undefined, tags: row.tags || {}, metadata: row.metadata || {} },
        config
      );
      await updateMessageStatus(row._id, delivery.delivered ? 'sent' : 'logged', {
        sentAt: delivery.delivered ? new Date() : null,
        loggedAt: delivery.delivered ? null : new Date(),
        providerMessageId: delivery.providerMessageId || null,
        attempts,
        leaseUntil: null,
        nextAttemptAt: null
      });
      counts.delivered++;
    } catch (error) {
      const retryAt = !(error as { permanent?: boolean }).permanent && isRetryableEmailError(error) ? nextEmailAttemptAt(attempts, Date.now()) : null;
      await updateMessageStatus(row._id, retryAt ? 'retrying' : 'failed', {
        failedAt: new Date(),
        error: errorMessage(error),
        attempts,
        leaseUntil: null,
        nextAttemptAt: retryAt
      }).catch(() => undefined);
      if (retryAt) counts.retrying++;
      else counts.failed++;
    }
  }
  return counts;
};
