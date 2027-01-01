import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node 24 executes TypeScript directly and requires the extension.
import { isProtectedThingtime, PROTECTED_THINGTIME, projectBuiltinSchemaCrystal, thingtimeSchemas, validateThingtimeCrystal } from './registry.ts';

// The congruence alarm for builtin-schema seeding (seed-builtin-schemas in
// api/utils/migrations/migrations.ts): every builtin schema must
// project onto the schema-thing grammar AND clear validateThingtimeCrystal
// (['schema']) — the exact write gate user-published schemas pass. If the
// registry or the grammar evolves apart, this fails HERE instead of seeding an
// invalid thing (or silently dropping a builtin from the seed).

const crystalSchemas = thingtimeSchemas;

const fieldNames = (crystal: Record<string, unknown>): string[] => (crystal.fields as Array<{ name: string }>).map((field) => field.name);

// Pinned projections. A diff here is a REVIEW PROMPT, not necessarily a bug:
// a new registry field should appear (except a reserved name) and the pin updated in the same change.
const EXPECTED_PROJECTED_FIELDS: Record<string, string[]> = {
  file: ['name', 'trashed', 'content', 'symbolicLink'],
  'password-manager-entry': ['title', 'passwordType', 'icon', 'fields', 'tags', 'favorite', 'archived'],
  'password-vault': ['name', 'description', 'icon', 'color'],
  'password-grant': ['subjectType', 'subjectId', 'principalType', 'role'],
  'password-verification-device': [], // Private device proofs never enter the public crystal projection.
  'backup-job': [], // Coordinator authority is never public schema data.
  'backup-job-event': [],
  'sync-source-index': [], // Private discovery metadata is written only by the approved sync-run endpoint.
  'sync-source-observation': [],
  'device-diagnostic': [],
  draft: [], // Private snapshots never enter the public schema projection.
  "timeline-snapshot-part": [],
  "timeline-branch": ["name"],
  "timeline-branch-head": [],
  "timeline-link": [],
  "timeline-note": ["name"],
  "timeline-version-name": ["name"], // Constant label; the name text lives only in the secure record.
  "timeline-event": ["name"],
  "lopu-background-task": [],
  "lopu-recording-settings": [],
  "lopu-recording-job": [],
  "lopu-recording-reminder": [],
  "lopu-reminder": [],
  "notification-delivery": [], // Pending push retries are server-owned delivery state.
  "thing": ["shareId", "schemaVersion", "thingtime", "crystal", "geo", "extended", "ownerId", "sourceDeviceId", "acl", "aclRevision", "tokenAcl", "tokenAclGeneration", "tokenAclRevision", "tokenAclEntryCount", "runAclGeneration", "runAclRevision", "runAclEntryCount", "tokenGrantFence", "aclBaseline", "aclBaselineVersion", "aclWriteFenceAfter", "aclGeneration", "aclEntryCount", "aclLegacyRevision", "targetId", "tags", "sizeBytes", "storageClass", "storageAccountingVersion", "attachmentEnvelopeVersion", "attachmentState", "objectSizeBytes", "objectKey", "objectVersionId", "attachmentRequestFingerprint", "attachmentFileSyncOrigin", "attachmentPurpose", "passwordFileEnvelope", "passwordFileParent", "attachmentProfileSlot", "moderation", "subspaceMod", "subspacePrivate", "attachmentFinalizationLeaseId", "attachmentPartsIssuedAt", "attachmentObjectlessDelete", "attachmentMpuEmptyVerifiedAt", "uploadId", "attachmentExpiresAt", "expiresAt", "avatarAttachmentId", "bannerAttachmentId", "iconAttachmentId", "subspaceMediaDeleting", "emojiAttachmentId", "createdAt", "updatedAt"],
  "post": ["type", "text", "richText", "images", "listing", "thing", "title", "subspaceId", "flairId"],
  "attachment": ["name", "filenamePreview", "title", "description", "size", "contentType", "mediaKind", "detectedContentType"],
  "comment": ["text"],
  "reaction": ["emoji"],
  "share": [],
  "builder-thing": [],
  "data": [],
  "scheduled-task-run": ["title", "chatId", "scheduledAt", "status", "notificationStatus"],
  "schema": ["name", "description", "fields", "forkOf", "render"],
  "component": ["name", "description", "library", "category", "source", "componentKey", "familyKey", "version", "forkOf", "previewBg", "args", "savedArgs", "render"],
  "webpage": ["name", "description", "pageKey", "siteRoute", "version", "forkOf", "previewBg", "viewport", "activationAction", "blocks"],
  "action": ["name", "description", "runtime", "appData", "actionKey", "category", "version", "forkOf", "inputs", "steps", "capabilities", "limits"],
  "action-run": ["status", "startedAt", "durationMs", "opsUsed", "depthUsed", "childActionsUsed", "error", "mode", "runBy", "inputs", "result", "trace"],
  "post-discovery": ["authorId", "linkKeyDigest", "anonymousId", "ipAddress"],
  "save": [],
  "vote": ["optionIndex", "voteKey"],
  "updown": ["direction", "updownKey"],
  "subspace": ["slug", "name", "description", "access", "nsfw", "rules", "flairs", "userFlairs", "removalReasons", "userFlairSelfAssign", "allowCustomUserFlair", "branding"],
  "subspace-embed": ["region", "thingId", "order"],
  "subspace-member": ["memberKey", "role", "approved", "banned", "banReason", "banUntil", "left", "pending", "approvalRequested", "userFlair"],
  "subspace-modlog": ["action", "postId", "userId", "reason", "detail"],
  "subspace-tombstone": ["slug", "subspaceId", "previousOwnerId", "deletedAt"],
  "subspace-report": ["postId", "commentId", "reason", "note", "status", "resolution", "resolvedById", "resolvedAt", "reportKey"],
  "file-sync": ["configurationVersion", "name", "deviceId", "localRootId", "remoteFolderId", "sourceKind", "mode", "paused", "propagateDeletes", "network", "chargingOnly", "excludedPaths", "resourceLimits", "uploadPolicy", "photoAutomation", "ignoreRules"],
  "folder": ["name", "icon", "description", "builderApp", "iconUrl", "metadata"],
  "settings-config": ["name", "surface", "schemaVersion", "settings"],
  "app": ["clientId", "name", "origins", "nativeRedirectUris", "subscriptionTier", "subscriptionTierVersionId", "subscriptionTierVersion", "storageAllowanceBytes", "storageAllowanceOverrideBytes", "storageUsedBytes", "userStorageAllowanceBytes", "storageAccountingVersion"],
  "app-data": ["appId", "key", "value"],
  "subscription-tier": ["quotaKind", "tierId", "version", "status", "title", "tagline", "emoji", "bannerImageUrl", "sortOrder", "metered", "currency", "prices", "discountOverrides", "discounts", "discountFormulaVersion", "inclusions", "quotas", "sourceVersionId", "createdBy", "updatedBy", "publishedAt", "archivedAt"],
  "subscription": ["quotaKind", "subjectType", "subjectId", "tier", "tierVersionId", "tierVersion", "tierQuotas", "overrides", "note", "updatedBy", "storageUsedBytes", "storageAccountingVersion", "storageLedgerStatus", "storageReconciledAt"],
  "account-link": ["linkKind", "userId", "targetId", "role", "createdBy"],
  "user-badge": ["userId", "badgeId", "hidden", "userBadgeKey"],
  "app-storage": ["quotaKind", "appId", "usedBytes", "storageAllowanceBytes"],
  "service-quota": ["quotaKind", "quotaVersion", "key", "policy", "dayKey", "dailyUsed", "reservations", "permitIds", "releasedIds", "rollingPermits"],
  "migration-diagnostic": ["diagnosticVersion", "migrationId", "mode", "status", "outcome", "summary", "capturedAt"],
  "mongodb-connection-snapshot": ["source"],
  "file-upload-staging": [],
  "error-log": ["source", "message", "provider", "status", "code", "requestId", "route", "method", "providerType", "providerRequestId", "retryAfter", "attempt"],
  "ai-model": ["modelId", "label", "provider", "efforts", "providerEfforts", "providerEffortsCheckedAt", "providerEffortsVersion", "speeds", "family", "enabled", "sortOrder", "contextWindow", "notes"],
  "account-invite": ["status", "amountMicros"],
  "lopu-account": ["balanceMicros", "lifetimeCostMicros", "lifetimeInputTokens", "lifetimeOutputTokens", "turns", "monthKey", "monthCostMicros", "monthTurns", "starterGranted", "starterMicros", "lowBalanceNotifiedAt", "inflight", "inflightSince", "appliedIds"],
  "lopu-usage": ["chatId", "requestId", "surface", "provider", "providerLabel", "model", "billing", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "costMicros", "priced", "estimated", "debitedMicros", "toolCalls", "hops", "durationMs"],
  "lopu-credit": ["entry", "amountMicros", "balanceAfterMicros", "reason", "actorId", "usageId", "requestId", "requestStatus", "note", "resolvedAt", "resolvedBy", "grantedMicros"],
  "ci-repository": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-automation": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-feature": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-feature-stack": ["title", "repository", "autoDecideBranches", "revision", "status", "archived", "createdBy", "updatedBy", "lastDispatchId", "lastRunAt"],
  "ci-feature-stack-entry": ["repository", "revision", "entryType", "position", "prNumber", "branch"],
  "ci-branch": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-pull-request": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-workflow-run": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-deployment": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-preview": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-preview-policy": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-stack-chat-message": ["repository", "runId", "actorId", "question", "answer", "status", "attempts", "lease", "completedLease", "leaseUntil", "runAttempt"],
  "ci-dispatch": ["provider", "repository", "externalId", "entityKey", "title", "status", "url", "sourceUpdatedAt"],
  "ci-event": ["provider", "repository", "deliveryId", "eventType", "action", "actor", "statusFrom", "statusTo", "occurredAt", "data"],
  "friend": ["status", "friendKey"],
  "notification": ["type", "actorId", "actorName", "actorUsername", "postId", "preview", "title", "delivery", "richText", "image", "detail", "href", "outcome"],
  "push-device": ["platform", "environment", "topic"],
  "passkey": ["nickname", "description", "providerName", "aaguid", "deviceType", "backedUp", "transports", "lastUsedAt", "lastUsedOrigin", "revokedAt"],
  "passkey-app-link": ["linkKey", "appKey", "appName", "firstUsedAt", "lastUsedAt", "usageCount"],
  "sign-in-alias": ["alias", "passkeyName", "passkeyNameAt", "lastUsedAt"],
  "user-domain": ["label"],
  "url-name": ["name", "setAt"],
  "notification-mute": ["surface", "type", "subType", "actorId", "label", "switchedPush"],
  "community": ["name", "description"],
  "community-member": ["memberKey", "role"],
  "community-invite": ["inviteCode", "uses", "maxUses", "expiresAt", "revoked"],
  "chat-section": ["name", "order"],
  "chat": ["name", "topic", "chatType", "communityId", "sectionId", "channelVisibility", "dmKey"],
  "chat-member": ["memberKey", "role", "nickname", "state", "requestOrigin", "lastReadMessageId", "lastReadAt", "muted"],
  "chat-message": ["text", "threadRootId", "replyToId", "editedAt", "deletedAt", "systemType", "systemMeta"],
  "ai-connection": ["sourceType", "provider", "sourceId", "deviceId", "connectorId", "label", "connectors", "capabilities", "status", "readOnly", "lastSyncAt"],
  "device": ["deviceKey", "name", "platform", "model", "osVersion", "appVersion", "capabilities", "pairedAt"],
  "device-state": ["deviceStateKey", "revision", "stateHash", "snapshotHash", "state", "observedAt"],
  "device-connector": ["deviceConnectorKey", "revision", "connectorHash", "connector"],
  "device-command": ["deviceCommandKey", "requestId", "kind", "input", "requiresApproval", "approvalState", "status", "controlBytes", "inputTextHash", "inputRedactedAt", "expiresAt"],
  "device-sync-control": ["requestId", "digest", "deviceCommandKey", "pairingHash", "status", "deadlineAt", "leaseHash"],
  "device-command-event": ["deviceEventKey", "deviceControlEventScopeKey", "liveControlEventScopeKey", "retainedBytes", "liveEventSequenceKey", "liveEventHash", "liveActivityHash", "eventType", "resourceId", "revision", "payload", "expiresAt"],
  "device-ai-live-state": ["deviceAiLiveStateKey", "connectorId", "sessionId", "lastSequence", "lastObservedAt"],
  "device-approval": ["deviceApprovalKey", "commandId", "requestId", "kind", "prompt", "status"],
  "device-screen-session": ["deviceScreenKey", "requestId", "status", "viewOnly", "startedAt", "endedAt"],
  "custom-emoji": ["name", "emojiKey", "image", "animated"],
  "follow": ["followKey"],
  "user": ["username", "ttid", "displayName", "bio", "avatarUrl", "bannerUrl"],
  "theme": ["name", "theme"],
  "feed-algorithm": ["name", "emoji", "parentId", "description", "listed", "weights", "filter", "eventCount", "lastTrainedAt", "shared"],
  "waitlist": [],
  "session": ["jti", "userId", "type", "purpose", "expiresAt", "revokedAt", "meta", "schemaVersion", "createdAt"],
  "email-verification": ["token", "userId", "email", "expiresAt", "consumedAt", "schemaVersion", "createdAt"],
  "password-reset": ["token", "userId", "email", "expiresAt", "consumedAt", "schemaVersion", "createdAt"],
  "auth-otp": ["challenge", "userId", "purpose", "codeHash", "attempts", "expiresAt", "consumedAt", "schemaVersion", "createdAt"],
  "email-message": ["provider", "stream", "templateKey", "status", "from", "replyTo", "to", "subject", "html", "text", "sensitive", "metadata", "tags", "providerMessageId", "suppressedRecipients", "schemaVersion", "createdAt", "updatedAt"],
  // Mail payloads live in the encrypted envelope, never the public crystal.
  "mail-account": [],
  "mail-folder": [],
  "mail-message": [],
  "mail-inbox": [],
  "mail-draft": [],
  "mail-operation": [],
  "rate-limit": ["key", "expiresAt", "requests", "count", "schemaVersion"],
  "deployment-peer": ["origin", "signingPublicKey", "firstSeenAt", "lastSeenAt", "expiresAt", "syncCursor", "schemaVersion"],
  "admin-integration-secret": ["id", "label", "cipherText", "iv", "tag", "createdAt", "updatedAt", "schemaVersion"],
  "admin-integration-endpoint": ["id", "origin", "secretId", "allowedPathPrefixes", "allowRead", "writeMode", "schemaVersion"],
  "admin-integration-claim": ["endpointId", "resourceKey", "createdAt", "expiresAt", "schemaVersion"],
  "admin-integration-audit": ["id", "endpointId", "operation", "path", "status", "outcome", "createdAt", "expiresAt", "schemaVersion"],
  "lopu-credential": ["id", "name", "credentialType", "cipherText", "iv", "tag", "priority", "enabled", "createdAt", "updatedAt", "schemaVersion"],
};

test('all builtin schema kinds matches the pinned projection table', () => {
  assert.deepEqual(crystalSchemas.map((schema) => schema.id).sort(), Object.keys(EXPECTED_PROJECTED_FIELDS).sort());
});

test('registered server-owned Things are protected from generic Thing CRUD', () => {
	assert.ok(PROTECTED_THINGTIME.includes('timeline-event'));
	assert.ok(PROTECTED_THINGTIME.includes('timeline-link'));
	assert.ok(PROTECTED_THINGTIME.includes('timeline-note'));
	assert.ok(PROTECTED_THINGTIME.includes('timeline-version-name'));
	assert.ok(PROTECTED_THINGTIME.includes('timeline-snapshot-part'));
	assert.ok(PROTECTED_THINGTIME.includes('attachment'));
	assert.ok(PROTECTED_THINGTIME.includes('app'));
	assert.ok(PROTECTED_THINGTIME.includes('migration-diagnostic'));
	assert.ok(PROTECTED_THINGTIME.includes('mongodb-connection-snapshot'));
	assert.ok(PROTECTED_THINGTIME.includes('moderationFlag'));
	assert.ok(PROTECTED_THINGTIME.includes('ci-pull-request'));
	assert.ok(PROTECTED_THINGTIME.includes('ci-preview-policy'));
	assert.ok(PROTECTED_THINGTIME.includes('ci-event'));
	assert.ok(PROTECTED_THINGTIME.includes('device'));
	assert.ok(PROTECTED_THINGTIME.includes('device-command'));
	assert.ok(PROTECTED_THINGTIME.includes('device-ai-live-state'));
	assert.ok(PROTECTED_THINGTIME.includes('push-device'));
	assert.equal(isProtectedThingtime(['app']), true);
	assert.equal(isProtectedThingtime(['attachment']), true);
	assert.equal(isProtectedThingtime(['migration-diagnostic']), true);
	assert.equal(isProtectedThingtime(['moderationFlag']), true);
	assert.equal(isProtectedThingtime(['ci-workflow-run']), true);
	assert.equal(isProtectedThingtime(['data', 'app']), true);
	assert.equal(isProtectedThingtime(['user']), true);
});

test('managed attachment, moderation, user, and emoji fields are closed server-owned root fields', () => {
	const root = thingtimeSchemas.find((schema) => schema.id === 'thing')!;
	const fields = new Map(root.fields.map((field) => [field.name, field]));
	for (const name of ['aclWriteFenceAfter', 'passwordFileEnvelope', 'passwordFileParent', 'attachmentPurpose', 'attachmentProfileSlot', 'moderation', 'avatarAttachmentId', 'bannerAttachmentId', 'iconAttachmentId', 'subspaceMediaDeleting', 'emojiAttachmentId']) {
		assert.equal(fields.get(name)?.system, true, name);
		assert.equal(fields.get(name)?.required, false, name);
	}
	// 'recording' is the owner-private standalone purpose: it never binds to a
	// target, so it stays out of BindableAttachmentPurpose and is denied by
	// canViewHomeAttachmentTarget's non-post fallthrough.
	assert.deepEqual(fields.get('attachmentPurpose')?.values, ['post', 'comment', 'message', 'profile', 'emoji', 'recording', 'file', 'subspace-icon', 'subspace-banner', 'password']);
	assert.deepEqual(fields.get('attachmentProfileSlot')?.values, ['avatar', 'banner']);
});

test('attachment filenames remain exact while types normalize and generic CRUD stays protected', () => {
	const validated = validateThingtimeCrystal(['attachment'], {
		name: '  clip.MP4 ',
		size: 123,
		contentType: 'VIDEO/MP4',
		mediaKind: 'file'
	});
	assert.equal(validated.ok, true);
	if (validated.ok !== true) return;
	assert.deepEqual(validated.crystal, {
		name: '  clip.MP4 ',
		size: 123,
		contentType: 'video/mp4',
		mediaKind: 'video'
	});
	assert.equal(isProtectedThingtime(validated.thingtime), true);
});

test('post attachment preflight allows attachment-only posts without weakening ordinary post validation', () => {
  const emptyText = { type: 'text', text: '', images: [], listing: null, thing: null };
  assert.equal(validateThingtimeCrystal(['post'], emptyText).ok, false);
  assert.equal(
    validateThingtimeCrystal(['post'], emptyText, {
      postAttachments: { hasAny: true, hasVisual: false }
    }).ok,
    true
  );

  const emptyImage = { type: 'image', text: '', images: [], listing: null, thing: null };
  assert.equal(
    validateThingtimeCrystal(['post'], emptyImage, {
      postAttachments: { hasAny: true, hasVisual: false }
    }).ok,
    false
  );
  assert.equal(
    validateThingtimeCrystal(['post'], emptyImage, {
      postAttachments: { hasAny: true, hasVisual: true }
    }).ok,
    true
  );
});

test('server attachment preflight enables attachment-only rich comments', () => {
  const emptyComment = { type: 'text', text: '', images: [], listing: null, thing: null };
  assert.equal(
    validateThingtimeCrystal(['post', 'comment'], emptyComment, {
      postAttachments: { hasAny: true, hasVisual: true }
    }).ok,
		true
  );
});

test('post image URLs require parsed credential-free absolute http(s) URLs', () => {
	const validateImage = (url: string) =>
		validateThingtimeCrystal(['post'], {
			type: 'image',
			text: '',
			images: [url],
			listing: null,
			thing: null
		});
	assert.equal(validateImage('https://images.example/photo.jpg').ok, true);
	assert.equal(validateImage('http://localhost:9999/photo.jpg').ok, true);
	for (const unsafe of [
		'https://user:secret@images.example/photo.jpg',
		'https://images.example/a b.jpg',
		'https://images.example/a\u202Eb.jpg',
		'https:\\images.example\\photo.jpg',
		'https://',
		'//images.example/photo.jpg',
		'data:image/png;base64,AAAA',
		['java', 'script:alert(1)'].join('')
	]) {
		const result = validateImage(unsafe);
		assert.equal(result.ok, false, unsafe);
		if (!result.ok) assert.equal(result.error, 'Images must be http(s) URLs');
	}
});

for (const schema of crystalSchemas) {
  test(`builtin '${schema.id}' projects and validates through the schema-thing write gate`, () => {
    const projected = projectBuiltinSchemaCrystal(schema);
    const validated = validateThingtimeCrystal(['schema'], projected);
    assert.equal(validated.ok, true, `expected ok, got: ${JSON.stringify(validated)}`);
    if (validated.ok !== true) return;

    assert.deepEqual(validated.thingtime, ['schema', 'builder-thing']);
    assert.equal(validated.crystal.name, schema.title);
    assert.deepEqual(fieldNames(validated.crystal), EXPECTED_PROJECTED_FIELDS[schema.id]);
    // Every concrete top-level field survives; open objects must not disappear
    // just because the registry does not enumerate their keys.
    assert.deepEqual(fieldNames(validated.crystal), schema.fields
      .filter(field => !['*', 'schema', 'schemaid'].includes(field.name.toLowerCase()))
      .map(field => field.name));

    // Normalization is a fixed point: re-validating the stored crystal must
    // reproduce it exactly, or the migration's drift comparison (stored vs
    // freshly validated projection) would refresh forever.
    const revalidated = validateThingtimeCrystal(['schema'], validated.crystal);
    assert.equal(revalidated.ok, true);
    if (revalidated.ok === true) assert.deepEqual(revalidated.crystal, validated.crystal);
  });
}

test('opaque native objects remain copyable bounded JSON, including the root crystal', () => {
  for (const schema of crystalSchemas) {
    const fields = projectBuiltinSchemaCrystal(schema).fields as Array<Record<string, unknown>>;
    for (const source of schema.fields.filter(field => field.type === 'object' && !field.children?.length)) {
      assert.equal(fields.find(field => field.name === source.name)?.type, 'json', `${schema.id}.${source.name}`);
    }
  }
});

test('MongoDB snapshot schema projects its opaque source without granting generic data writes', () => {
  const schema = crystalSchemas.find((entry) => entry.id === 'mongodb-connection-snapshot')!;
  const projected = projectBuiltinSchemaCrystal(schema);
  const validated = validateThingtimeCrystal(['schema'], projected);
  assert.equal(validated.ok, true);
  if (!validated.ok) return;
  const source = (validated.crystal.fields as Array<Record<string, unknown>>).find((field) => field.name === 'source')!;
  assert.equal(source.type, 'json');
  assert.equal(source.required, true);
  assert.equal(isProtectedThingtime([schema.id]), true);
  assert.equal(validateThingtimeCrystal([schema.id], schema.example).ok, false, 'the dedicated runtime writer owns snapshot data');
});

test('schema extensions retain arbitrary field counts within the supported depth', () => {
  const fields = Array.from({ length: 161 }, (_, index) => ({ name: `field${index}`, type: 'string' }));
  const crystal = { name: 'Bounded', fields: [{ name: 'nested', type: 'object', children: fields }] };
  assert.equal(validateThingtimeCrystal(['schema'], crystal).ok, true);
  fields.push({ name: 'tooMany', type: 'string' });
  assert.equal(validateThingtimeCrystal(['schema'], crystal).ok, true);
});

test("post.listing carries sanitizePostCrystal's real shape, not an opaque object", () => {
  const projected = projectBuiltinSchemaCrystal(crystalSchemas.find((schema) => schema.id === 'post')!);
  const validated = validateThingtimeCrystal(['schema'], projected);
  assert.equal(validated.ok, true);
  if (validated.ok !== true) return;

  const listing = (validated.crystal.fields as Array<Record<string, any>>).find((field) => field.name === 'listing')!;
  assert.equal(listing.type, 'object');
  assert.deepEqual(
    listing.children.map((child: { name: string }) => child.name),
    ['title', 'price', 'currency', 'category', 'condition', 'location', 'sold']
  );
  const byName = Object.fromEntries(listing.children.map((child: { name: string }) => [child.name, child]));
  assert.equal(byName.title.required, true);
  assert.equal(byName.title.maxLength, 120);
  assert.equal(byName.price.required, true);
  assert.equal(byName.price.min, 0);
  assert.equal(byName.price.max, 1_000_000_000);
  assert.deepEqual(byName.condition.values, ['new', 'used']);
});

test('id fields project as string (ids are strings on the wire)', () => {
  const projected = projectBuiltinSchemaCrystal(crystalSchemas.find((schema) => schema.id === 'app')!);
  const clientId = (projected.fields as Array<Record<string, any>>).find((field) => field.name === 'clientId')!;
  assert.equal(clientId.type, 'string');
});

test('non-default max units never project (reaction max counts emoji, not chars)', () => {
  const projected = projectBuiltinSchemaCrystal(crystalSchemas.find((schema) => schema.id === 'reaction')!);
  const emoji = (projected.fields as Array<Record<string, any>>).find((field) => field.name === 'emoji')!;
  // a maxLength of 12 UTF-16 chars would reject legal 7-emoji tokens (14+ units)
  assert.equal(emoji.maxLength, undefined);
});

// The grammar changes that make marker builtins seedable are user-facing too —
// pin both sides so the intent can't silently regress.
test('zero-field marker schemas are valid at the top level, but childless objects still fail', () => {
  const marker = validateThingtimeCrystal(['schema'], { name: 'Marker', description: '', fields: [] });
  assert.equal(marker.ok, true);

  const childless = validateThingtimeCrystal(['schema'], {
    name: 'Broken',
    fields: [{ name: 'shape', type: 'object', children: [] }]
  });
  assert.equal(childless.ok, false);
});


test('password icon projection remains optional and retains its typed source choices', () => {
  const projected = projectBuiltinSchemaCrystal(crystalSchemas.find(schema => schema.id === 'password-manager-entry')!);
  const validated = validateThingtimeCrystal(['schema'], projected);
  assert.equal(validated.ok, true);
  if (!validated.ok) return;
  const icon = (validated.crystal.fields as Array<Record<string, any>>).find(field => field.name === 'icon')!;
  assert.equal(icon.type, 'object');
  assert.notEqual(icon.required, true, 'existing entries do not need an icon');
  assert.deepEqual(icon.children.map((field: { name: string }) => field.name), ['kind', 'url', 'fileId']);
  const fields = Object.fromEntries(icon.children.map((field: { name: string }) => [field.name, field]));
  assert.equal(fields.kind.required, true);
  assert.deepEqual(fields.kind.values, ['url', 'attachment']);
  for (const name of ['url', 'fileId']) {
    assert.equal(fields[name].type, 'string');
    assert.notEqual(fields[name].required, true, 'each source keeps its alternative field optional');
  }
});

test('password verification device is a protected zero-field marker with no public proof projection', () => {
  const schema = crystalSchemas.find(schema => schema.id === 'password-verification-device')!;
  assert.ok(PROTECTED_THINGTIME.includes('password-verification-device'));
  assert.equal(isProtectedThingtime([schema.id]), true);
  assert.equal(isProtectedThingtime(['data', schema.id]), true);
  assert.equal(schema.collection, null);
  const projected = projectBuiltinSchemaCrystal(schema);
  assert.deepEqual(projected, { name: schema.title, description: schema.summary, fields: [] });
  assert.equal(validateThingtimeCrystal(['schema'], projected).ok, true);
});

test('source index schemas expose no private metadata or generic write authority', () => {
  for (const kind of ['sync-source-index', 'sync-source-observation']) {
    const schema = crystalSchemas.find(schema => schema.id === kind)!;
    assert.equal(isProtectedThingtime([kind]), true);
    assert.equal(isProtectedThingtime(['builder-thing', kind]), true);
    assert.equal(schema.collection, null);
    assert.equal(schema.createdVia, '/api/v1/files/sync-transfer-admissions');
    const projected = projectBuiltinSchemaCrystal(schema);
    assert.deepEqual(projected, { name: schema.title, description: schema.summary, fields: [] });
    assert.equal(Object.prototype.hasOwnProperty.call(projected, 'uniqueKeys'), false);
    assert.equal(validateThingtimeCrystal(['schema'], projected).ok, true);
    for (const thingtime of [[kind], ['builder-thing', kind], ['data', kind]]) {
      assert.equal(validateThingtimeCrystal(thingtime, {}).ok, false, `${thingtime}: no generic creation sanitizer`);
      assert.equal(validateThingtimeCrystal(thingtime, {
        uniqueKeys: ['forged'], sourceVersion: 'forged', publication: { fileId: 'forged' }
      }).ok, false, `${thingtime}: private metadata cannot enter generic writes`);
    }
  }
});
