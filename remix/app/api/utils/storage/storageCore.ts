import { instructionPayloadBytes } from '../settings/instructionStorageEnvelope.ts';
// @ts-ignore Node 24's direct TypeScript test runner requires the extension.
import {
	COLLECTION_SCHEMA_VERSIONS,
	DEVICE_CONTROL_THINGTIME,
	MIGRATION_DIAGNOSTIC_THINGTIME, ERROR_LOG_THINGTIME, MONGODB_CONNECTION_SNAPSHOT_THINGTIME, STORAGE_PENDING_THINGTIME, STORAGE_RECOVERY_THINGTIME,
	USER_STORAGE_ACCOUNTING_VERSION
} from '../../../schemas/registry.ts';
// @ts-ignore Node 24's direct TypeScript test runner requires the extension.
import { attachmentObjectSizeBytesForAccounting } from '../attachments/attachmentCore.ts';
import { attachmentBlobBytesForAccounting } from '../attachments/attachmentBlobs.ts';
import { timelineNoteBytes, timelinePayloadBytes } from '../timeline/envelope.ts';
import { TIMELINE_EVENT_KIND } from '../../../timeline/contract.ts';

export class InvalidTimelineStorageEnvelopeError extends Error {
	constructor() { super('Timeline storage envelope is invalid'); this.name = 'InvalidTimelineStorageEnvelopeError'; }
}

export class InvalidAttachmentStorageEnvelopeError extends Error {
  constructor() {
    super('Attachment storage envelope is invalid');
    this.name = 'InvalidAttachmentStorageEnvelopeError';
  }
}

export const thingStorageJsonPayload = (doc: { crystal?: unknown; extended?: unknown; tags?: unknown }) => ({
  crystal: doc.crystal ?? null,
  extended: doc.extended ?? null,
  tags: doc.tags ?? []
});

// One versioned logical byte definition for every billable Thing. Ordinary
// Things measure the exact UTF-8 JSON stored in the customer-controlled payload
// fields. Protected attachment Things additionally add their verified root
// objectSizeBytes allocation; no historical Thing changes size, and arbitrary
// user crystals cannot opt into object billing. MongoDB/WiredTiger compression,
// indexes, and replication remain excluded shared physical costs.
export const thingStorageSizeBytes = (doc: {
  thingtime?: unknown;
  ownerId?: unknown;
  shareId?: unknown;
  attachmentBlob?: unknown;
  attachmentRedundantDeleteAfter?: unknown;
  attachmentBlobData?: unknown;
  crystal?: unknown;
  extended?: unknown;
  tags?: unknown;
  attachmentEnvelopeVersion?: unknown;
  attachmentState?: unknown;
  objectSizeBytes?: unknown;
  objectKey?: unknown;
  timelineEnvelopeVersion?: unknown;
  timelineNoteVersion?: unknown;
  secure?: unknown;
}): number => {
  const blobBytes = attachmentBlobBytesForAccounting(doc);
  if (blobBytes === null) throw new InvalidAttachmentStorageEnvelopeError();
  if (blobBytes !== undefined) return blobBytes;
  const payloadBytes = Buffer.byteLength(
    JSON.stringify(thingStorageJsonPayload(doc)),
    'utf8'
  );
  const objectBytes = attachmentObjectSizeBytesForAccounting(doc);
  if (objectBytes === null) throw new InvalidAttachmentStorageEnvelopeError();
  const historyBytes = timelinePayloadBytes(doc);
  if (historyBytes === null) throw new InvalidTimelineStorageEnvelopeError();
  const noteBytes = timelineNoteBytes(doc);
  if (noteBytes === null) throw new InvalidTimelineStorageEnvelopeError();
  const timelineV2 = Array.isArray(doc.thingtime) && doc.thingtime.includes(TIMELINE_EVENT_KIND) && (doc.timelineEnvelopeVersion === 2 || doc.timelineEnvelopeVersion === 3);
  const instructionBytes = instructionPayloadBytes(doc);
  if (instructionBytes === null) throw new TypeError('Private instruction storage envelope is invalid');
  const total = (timelineV2 ? 0 : payloadBytes) + (objectBytes ?? 0) + historyBytes + noteBytes + instructionBytes;
  if (!Number.isSafeInteger(total)) throw new RangeError('Thing storage size exceeds the exact counter range');
  return total;
};

// The one proof that a persisted row may participate in incremental ledger
// arithmetic. Writers and deletes recompute the payload instead of trusting a
// cached number; migration is the only path that can establish a missing or
// old baseline.
export const currentContentStorageSizeBytes = (doc: {
  schemaVersion?: unknown;
  thingtime?: unknown;
  ownerId?: unknown;
  shareId?: unknown;
  attachmentBlob?: unknown;
  attachmentRedundantDeleteAfter?: unknown;
  attachmentBlobData?: unknown;
  storageClass?: unknown;
  storageAccountingVersion?: unknown;
  sizeBytes?: unknown;
  crystal?: unknown;
  extended?: unknown;
  tags?: unknown;
  attachmentEnvelopeVersion?: unknown;
  attachmentState?: unknown;
  objectSizeBytes?: unknown;
  objectKey?: unknown;
  timelineEnvelopeVersion?: unknown;
  secure?: unknown;
}): number | null => {
  let canonical: number;
  try {
    canonical = thingStorageSizeBytes(doc);
  } catch {
    return null;
  }
  return doc.schemaVersion === COLLECTION_SCHEMA_VERSIONS.things &&
    Array.isArray(doc.thingtime) &&
    doc.storageClass === 'content' &&
    doc.storageAccountingVersion === USER_STORAGE_ACCOUNTING_VERSION &&
    Number.isSafeInteger(doc.sizeBytes) &&
    Number(doc.sizeBytes) >= 0 &&
    Number(doc.sizeBytes) === canonical
    ? canonical
    : null;
};

export { USER_STORAGE_ACCOUNTING_VERSION };

export const USER_STORAGE_STATUS = {
  initializing: 'initializing',
  ready: 'ready',
  needsReconcile: 'needs-reconcile'
} as const;

export type UserStorageLedgerStatus = (typeof USER_STORAGE_STATUS)[keyof typeof USER_STORAGE_STATUS];

export type UserStorageUsage = {
  usedBytes: number | null;
  allowanceBytes: number | null;
  remainingBytes: number | null;
  overageBytes: number | null;
  status: 'ready' | 'reconciling' | 'unavailable';
  accountingVersion: number | null;
  reconciledAt: Date | null;
};

export const CONTROL_PLANE_STORAGE_THINGTIMES = [
  'backup-job', 'backup-job-event',
  STORAGE_PENDING_THINGTIME, STORAGE_RECOVERY_THINGTIME,
  'post-discovery', 'app-allowlist-entry', 'acl-entry', 'session-resource-grant', 'account-config-entry',
	'lopu-recording-settings',
	'lopu-background-task',
	'lopu-recording-job',
	'lopu-recording-reminder',
  'account-link',
  // the Lopu model catalog: system-owned control docs seeded from code
  // (api/utils/ai/models.ts), never user content
  'ai-model',
  // Lopu credits + usage accounting (api/utils/lopu/accounting.ts): the
  // platform's own bill for a user, never user content
  'lopu-account',
  'lopu-credit',
  'lopu-usage',
  'app',
  'app-storage',
	// Protected server-plumbing state is platform overhead. These Things are
	// minted by dedicated home-plane state machines, never generic user CRUD.
	'friend',
	'notification',
	'notification-delivery',
	// Poll votes are bounded engagement plumbing: one tiny fixed-shape doc per
	// (user, poll), minted only by POST /api/v1/things/vote (no generic
	// sanitizer). Direct-inserted without a storage stamp, so they must stay
	// out of billable arithmetic like the other dedicated-endpoint kinds.
	'vote',
	// Up/down votes, subspace memberships and mod-log rows are the same class of
	// bounded engagement/plumbing docs (one tiny fixed-shape doc per relation,
	// minted only by their dedicated endpoints — api/utils/subspaces, things/updown).
	'updown',
	'subspace-member',
	'subspace-modlog',
	// a deleted subspace's slug hold (one tiny row per deletion, consumed when
	// the slug is re-founded) — plumbing, never billable content
	'subspace-tombstone',
	// a viewer's report of a post to the mods (one tiny row per (post,
	// reporter), settled by moderation) — plumbing, never billable content
	'subspace-report',
	// Messenger communities, conversations, messages, comments, and custom
	// emoji are user-owned content and intentionally remain billable. Their
	// attachment object bytes are metered separately by attachment Things.
	...DEVICE_CONTROL_THINGTIME,
  'service-quota',
  'subscription',
  'subscription-tier',
  'user',
	'waitlist',
	MIGRATION_DIAGNOSTIC_THINGTIME, ERROR_LOG_THINGTIME, MONGODB_CONNECTION_SNAPSHOT_THINGTIME
] as const;
const CONTROL_PLANE_THINGTIMES = new Set<string>(CONTROL_PLANE_STORAGE_THINGTIMES);

export type StorageSandboxState = 'real' | 'sandbox' | 'invalid';

// Root sandboxExpiresAt is server-owned. A real standing row has no field; a
// sandbox row has a valid Date. Explicit null/string/etc. is malformed legacy
// state and must enter reconciliation as invalid instead of silently escaping
// both the standing ledger and TTL cleanup.
export const storageSandboxState = (doc: { sandboxExpiresAt?: unknown }): StorageSandboxState => {
  if (!Object.prototype.hasOwnProperty.call(doc, 'sandboxExpiresAt')) return 'real';
	return doc.sandboxExpiresAt instanceof Date && Number.isFinite(doc.sandboxExpiresAt.getTime()) ? 'sandbox' : 'invalid';
};

// Shared Mongo expressions for the same three-way rule. Candidate scans retain
// malformed values so the valid facet can reject them; a valid source requires
// exact field absence.
export const nonSandboxStorageCandidateExpression = {
  $ne: [{ $type: '$sandboxExpiresAt' }, 'date']
};
export const realStorageSourceExpression = {
  $eq: [{ $type: '$sandboxExpiresAt' }, 'missing']
};

// The same source-stamp proof is required by reconciliation and release
// readiness. Keep malformed/legacy candidates outside this match rather than
// silently dropping them from the billable census.
export const currentStorageSourceMatch = {
  schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
  thingtime: { $type: 'array' },
  storageClass: 'content',
  storageAccountingVersion: USER_STORAGE_ACCOUNTING_VERSION,
  sizeBytes: { $type: 'number', $gte: 0, $lte: Number.MAX_SAFE_INTEGER },
  $expr: {
    $and: [
      realStorageSourceExpression,
      { $eq: ['$sizeBytes', { $convert: { input: '$sizeBytes', to: 'long', onError: null, onNull: null } }] }
    ]
  }
};

export const billableStorageCandidateExpression = {
  $and: [
    nonSandboxStorageCandidateExpression,
    { $ne: ['$storageClass', 'control'] },
    {
      $eq: [
        {
          $size: {
						$setIntersection: [{ $cond: [{ $isArray: '$thingtime' }, '$thingtime', []] }, [...CONTROL_PLANE_STORAGE_THINGTIMES]]
          }
        },
        0
      ]
    }
  ]
};

// Unknown user-created kinds default to billable, preventing a new schema from
// becoming a quota bypass merely because somebody forgot to add it here.
// Control-plane Things are platform overhead and stay writable when an account
// is full so users can authenticate, downgrade/delete content, and recover.
// Only server-owned root metadata may opt a record out. Crystal fields are
// always user-controlled and therefore must never influence this decision.
export const isBillableStorageThing = (doc: {
  ownerId?: unknown;
  thingtime?: unknown;
  storageClass?: unknown;
  sandboxExpiresAt?: unknown;
  crystal?: unknown;
}): boolean => {
  const ownerId = typeof doc.ownerId === 'string' ? doc.ownerId : '';
  if (!ownerId || ownerId.startsWith('sandbox:') || storageSandboxState(doc) === 'sandbox') return false;
  if (doc.storageClass === 'control') return false;
  const thingtime = Array.isArray(doc.thingtime) ? doc.thingtime.filter((entry): entry is string => typeof entry === 'string') : [];
  return !thingtime.some((entry) => CONTROL_PLANE_THINGTIMES.has(entry));
};

export const storageRemainingBytes = (usedBytes: number, allowanceBytes: number | null): number | null =>
  allowanceBytes === null ? null : Math.max(0, allowanceBytes - usedBytes);

export const storageOverageBytes = (usedBytes: number, allowanceBytes: number | null): number =>
  allowanceBytes === null ? 0 : Math.max(0, usedBytes - allowanceBytes);

export const normalizedStorageUsage = (input: {
  usedBytes: unknown;
  allowanceBytes: number | null;
  // Set false when a caller had to fall back from a malformed persisted
  // entitlement. A plausible fallback must never make a corrupt ledger look
  // authoritative or disagree with fail-closed admission.
  allowanceValid?: boolean;
  expectedAccountingVersion?: number;
  accountingVersion: unknown;
  ledgerStatus: unknown;
  reconciledAt?: unknown;
}): UserStorageUsage => {
  const validUsedBytes = Number.isSafeInteger(input.usedBytes) && Number(input.usedBytes) >= 0;
  const storedUsedBytes = validUsedBytes ? Number(input.usedBytes) : null;
  const validAllowance =
    input.allowanceValid !== false &&
		(input.allowanceBytes === null || (Number.isSafeInteger(input.allowanceBytes) && Number(input.allowanceBytes) >= 0));
  const expectedAccountingVersion = input.expectedAccountingVersion ?? USER_STORAGE_ACCOUNTING_VERSION;
	const structurallyCurrent = validUsedBytes && validAllowance && input.accountingVersion === expectedAccountingVersion;
	const ready = structurallyCurrent && input.ledgerStatus === USER_STORAGE_STATUS.ready;
  const reconciling =
		structurallyCurrent && (input.ledgerStatus === USER_STORAGE_STATUS.initializing || input.ledgerStatus === USER_STORAGE_STATUS.needsReconcile);
  const status = ready ? 'ready' : reconciling ? 'reconciling' : 'unavailable';
  const usedBytes = status === 'unavailable' ? null : storedUsedBytes!;
  return {
    usedBytes,
    allowanceBytes: input.allowanceBytes,
    remainingBytes: usedBytes === null ? null : storageRemainingBytes(usedBytes, input.allowanceBytes),
    overageBytes: usedBytes === null ? null : storageOverageBytes(usedBytes, input.allowanceBytes),
    status,
    accountingVersion: Number.isSafeInteger(input.accountingVersion) ? Number(input.accountingVersion) : null,
    reconciledAt: input.reconciledAt instanceof Date ? input.reconciledAt : null
  };
};

export class StorageMutationError extends Error {
  status: number;
  code: 'quota_exceeded' | 'accounting_unavailable' | 'storage_conflict' | 'storage_invariant';

  constructor(status: number, code: StorageMutationError['code'], message: string) {
    super(message);
    this.name = 'StorageMutationError';
    this.status = status;
    this.code = code;
  }
}
