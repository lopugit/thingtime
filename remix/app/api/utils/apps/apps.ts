import { withBoundNativeCollectionsRead } from '../things/persistenceContext';
import { nativeAppsByClientIds } from './nativeNamespacePersistence';
import { randomUUID } from 'node:crypto';
import { WIDGET_CLIENT_ID, widgetClientSeed } from './widgetClient';

import { listLinkedAppClientIds, userCanManageApp } from '../accounts/accountLinks';
// Embed apps are auth-plane ("Login with Thingtime" clientId → allowlist
// lookups): app things stay on the home deployment DB even while a data-plane
// endpoint override is active, so an override can never answer origin checks.
import { getHomeThingsCollection as getThingsCollection, getSessionsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { getSubscription } from '../subscriptions/subscriptions';
import { DEFAULT_SUBSCRIPTION_TIER, subscriptionTierById, type SubscriptionTierId } from '../subscriptions/tierCatalog';
import { getLiveSubscriptionTier, tierAssignmentSnapshot } from '../subscriptions/tierCatalogStore';
import { remainingStorageBytes, storageUsage, storedByteAllowance, storedByteCount } from './appStorageCore';
import { deleteAppLifecycleInSession } from './appLifecycleCore';
import {
  ACL_OWNER,
  APP_STORAGE_ACCOUNTING_VERSION,
  COLLECTION_SCHEMA_VERSIONS,
  DEFAULT_APP_STORAGE_ALLOWANCE_BYTES,
  DEFAULT_APP_USER_STORAGE_ALLOWANCE_BYTES,
  MAX_APPS_PER_USER,
  MAX_APP_NAME_CHARS
} from '~/schemas/registry';
import { normalizeDesktopRedirectUri, type DesktopRedirect } from './desktopOAuthRedirect';

// Embed apps for "Login with Thingtime" (FUNDAMENTALS.md: everything is a
// thing) — a registered app is a `things` doc with thingtime ['app'] and a
// crystal containing its identity/origins plus server-owned storage allowance
// + usage fields, owned by the developer user. Apps are created ONLY here (the
// schema has no generic-route sanitizer), the server mints the clientId, and a
// partial unique index keeps clientId one-of-a-kind.
// Origin normalization + wildcard matching live in appOriginsCore.ts.
import { normalizeAppOrigin, normalizeAppOriginEntry } from './appOriginsCore';

export { normalizeAppOrigin };

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

export type PublicApp = {
  clientId: string;
  name: string;
  origins: string[];
  nativeRedirectUris: string[];
  storageAllowanceBytes: number | null;
	storageUsedBytes: number | null;
  storageRemainingBytes: number | null;
  userStorageAllowanceBytes: number;
  storageAccountingReady: boolean;
  subscriptionTier: SubscriptionTierId;
  subscriptionMetered: boolean;
  subscriptionCustom: boolean;
  createdAt: Date;
  updatedAt: Date;
  // Set while an admin has suspended the app: every token is refused at the
  // resolveAppToken choke point and the consent screen won't render.
  revokedAt: Date | null;
};

export type AppStoragePolicy = {
  storageAllowanceBytes: number | null;
  storageUsedBytes: number;
  userStorageAllowanceBytes: number;
  subscriptionTier: SubscriptionTierId;
  subscriptionCustom: boolean;
  ready: boolean;
};

// The shape shown to ANONYMOUS callers (the authorize popup before login):
// just enough to render a consent screen, nothing about the owner or the
// full origin allowlist.
export type EmbedApp = {
  clientId: string;
  name: string;
};

export const sanitizeAppName = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > MAX_APP_NAME_CHARS) return null;
  return name;
};

export const sanitizeAppOrigins = (value: unknown): string[] | Fail => {
  if (!Array.isArray(value) || !value.length) {
    return fail(400, 'origins must be a non-empty list of web origins');
  }

  const origins: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const normalized = normalizeAppOriginEntry(entry);
    if (!normalized) {
      return fail(
        400,
        'Origins must be bare https origins like https://example.com (http is allowed for localhost only). ' +
          'One * wildcard is allowed in the leftmost host label for preview deploys, e.g. ' +
          'https://myapp-*-myteam.vercel.app — anchor both sides of the * on shared hosts.'
      );
    }
    if (!seen.has(normalized)) { seen.add(normalized); origins.push(normalized); }
  }
  return origins;
};

export const sanitizeNativeRedirectUris = (value: unknown): string[] | Fail => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return fail(400, 'nativeRedirectUris must be a list of exact native callback URIs');
  const redirects: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const redirect = normalizeDesktopRedirectUri(entry);
    if (!redirect?.native)
      return fail(400, 'Native callbacks must use an exact reverse-domain scheme such as com.example.app://oauth/callback');
    if (!seen.has(redirect.uri)) { seen.add(redirect.uri); redirects.push(redirect.uri); }
  }
  return redirects;
};

export const appStoragePolicyOf = (doc: any): AppStoragePolicy => {
  const crystal = doc?.crystal;
  const hasAllowance = !!crystal && Object.prototype.hasOwnProperty.call(crystal, 'storageAllowanceBytes');
  const allowanceValid =
    hasAllowance &&
    (crystal.storageAllowanceBytes === null || (Number.isSafeInteger(crystal.storageAllowanceBytes) && Number(crystal.storageAllowanceBytes) >= 0));
  const subscriptionTier: SubscriptionTierId =
    typeof crystal?.subscriptionTier === 'string' && crystal.subscriptionTier.trim() ? crystal.subscriptionTier.trim() : DEFAULT_SUBSCRIPTION_TIER;
  const ready =
    allowanceValid &&
    Number.isSafeInteger(crystal?.storageUsedBytes) &&
    Number(crystal.storageUsedBytes) >= 0 &&
    Number.isSafeInteger(crystal?.userStorageAllowanceBytes) &&
    Number(crystal.userStorageAllowanceBytes) >= 0 &&
		crystal?.storageAccountingVersion === APP_STORAGE_ACCOUNTING_VERSION &&
		// Read projections are deliberately stricter than the temporary
		// admission compatibility path: a missing/old/malformed status must never
		// be presented to people as an exact, ready counter.
		crystal?.storageLedgerStatus === 'ready';
  return {
    storageAllowanceBytes: storedByteAllowance(crystal?.storageAllowanceBytes, DEFAULT_APP_STORAGE_ALLOWANCE_BYTES),
    storageUsedBytes: storedByteCount(crystal?.storageUsedBytes, 0),
    userStorageAllowanceBytes: storedByteCount(crystal?.userStorageAllowanceBytes, DEFAULT_APP_USER_STORAGE_ALLOWANCE_BYTES),
    subscriptionTier,
    subscriptionCustom: !!crystal && Object.prototype.hasOwnProperty.call(crystal, 'storageAllowanceOverrideBytes'),
    ready
  };
};

const toPublicApp = async (doc: any, collection?: any, session?: any): Promise<PublicApp> => {
  const allowlist = await readAppAllowlist(collection || await getThingsCollection(), doc, session);
  const policy = appStoragePolicyOf(doc);
  const appUsage = storageUsage(policy.storageUsedBytes, policy.storageAllowanceBytes, DEFAULT_APP_STORAGE_ALLOWANCE_BYTES);
  return {
    clientId: doc.crystal?.clientId,
    name: doc.crystal?.name,
    origins: allowlist.origins,
    nativeRedirectUris: allowlist.nativeRedirectUris,
    storageAllowanceBytes: appUsage.allowanceBytes,
		storageUsedBytes: policy.ready ? appUsage.usedBytes : null,
		storageRemainingBytes: policy.ready ? remainingStorageBytes(appUsage) : null,
    userStorageAllowanceBytes: policy.userStorageAllowanceBytes,
    storageAccountingReady: policy.ready,
    subscriptionTier: policy.subscriptionTier,
    subscriptionMetered:
      typeof doc.crystal?.subscriptionTierMetered === 'boolean'
        ? doc.crystal.subscriptionTierMetered
        : subscriptionTierById(policy.subscriptionTier).metered,
    subscriptionCustom: policy.subscriptionCustom,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    revokedAt: doc.crystal?.revokedAt instanceof Date ? doc.crystal.revokedAt : null
  };
};

// Admin suspension state. Lives in crystal (like every app field) and is
// checked at the resolveAppToken choke point, so setting it kills every live
// token without needing the session sweep to have landed first.
export const appIsRevoked = (appDoc: any): boolean => !!appDoc?.crystal?.revokedAt;

export const findAppByClientId = async (clientId: string) => {
  const native = withBoundNativeCollectionsRead(async collections => typeof clientId === 'string' && clientId.trim() ? nativeAppsByClientIds(collections, [clientId.trim()])[0] ?? null : null);
  if (native) return native;
  if (typeof clientId !== 'string' || !clientId.trim()) return null;
  const things = await getThingsCollection();
  if (clientId.trim() === WIDGET_CLIENT_ID) {
    // Canonical, protected system app record on every deployment. Insert-only:
    // a later administrator suspension or callback removal stays effective.
    await things.updateOne(
      { thingtime: 'app', 'crystal.clientId': WIDGET_CLIENT_ID },
      { $setOnInsert: widgetClientSeed(COLLECTION_SCHEMA_VERSIONS.things) },
      { upsert: true }
    );
  }
  return things.findOne({ thingtime: 'app', 'crystal.clientId': clientId.trim() });
};

// Batch counterpart for grant listings: one indexed query instead of one
// findAppByClientId round-trip per connected app.
export const findAppsByClientIds = async (clientIds: string[]) => {
  const native = withBoundNativeCollectionsRead(async collections => nativeAppsByClientIds(collections, clientIds.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim())));
  if (native) return native;
  const ids = clientIds.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim());
  if (!ids.length) return [];
  const things = await getThingsCollection();
  return things.find({ thingtime: 'app', 'crystal.clientId': { $in: ids } }).toArray();
};

export const appAllowsOrigin = async (appDoc: any, origin: string): Promise<boolean> =>
  relationalAppAllowsOrigin(await getThingsCollection(), appDoc, origin);

export const appAllowsNativeRedirectUri = async (appDoc: any, value: string): Promise<boolean> =>
  relationalAppAllowsNative(await getThingsCollection(), appDoc, value);

export const appAllowsDesktopRedirect = async (appDoc: any, redirect: DesktopRedirect): Promise<boolean> =>
  redirect.native ? appAllowsNativeRedirectUri(appDoc, redirect.uri) : appAllowsOrigin(appDoc, redirect.origin);

export const appAllowsTokenAudience = async (appDoc: any, audience: string): Promise<boolean> =>
  await appAllowsOrigin(appDoc, audience) || await appAllowsNativeRedirectUri(appDoc, audience);

export const createApp = async (ownerId: string, input: { name?: unknown; origins?: unknown; nativeRedirectUris?: unknown }): Promise<{ ok: true; app: PublicApp } | Fail> => {
  const name = sanitizeAppName(input.name);
  if (!name) return fail(400, `App name is required (max ${MAX_APP_NAME_CHARS} chars)`);

  const origins = sanitizeAppOrigins(input.origins);
  if (!Array.isArray(origins)) return origins;
  const nativeRedirectUris = sanitizeNativeRedirectUris(input.nativeRedirectUris);
  if (!Array.isArray(nativeRedirectUris)) return nativeRedirectUris;

  const things = await getThingsCollection();

  // Soft product cap (like the app-data key cap): racing registrations can
  // momentarily exceed it, which is harmless — listApps returns everything,
  // so nothing becomes invisible or undeletable. The cap is the owner's
  // subscription tier (null = unlimited, e.g. payg).
  const maxApps = (await getSubscription('user', ownerId)).effective.maxApps;
  if (maxApps !== null) {
    const count = await things.countDocuments({ thingtime: 'app', ownerId });
    if (count >= maxApps) {
      return fail(400, `You can register at most ${maxApps} apps on your current tier`);
    }
  }

  const now = new Date();
  const liveDefault = await getLiveSubscriptionTier(DEFAULT_SUBSCRIPTION_TIER);
  const defaultSnapshot = tierAssignmentSnapshot(liveDefault ?? subscriptionTierById(DEFAULT_SUBSCRIPTION_TIER));
  const doc = {
    shareId: randomUUID(),
    schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
    thingtime: ['app'],
    crystal: {
      clientId: `ttapp_${randomUUID()}`,
      name,
      origins,
      nativeRedirectUris,
      subscriptionTier: defaultSnapshot.tierId,
      subscriptionTierVersionId: defaultSnapshot.versionId,
      subscriptionTierVersion: defaultSnapshot.version,
      subscriptionTierName: defaultSnapshot.title,
      subscriptionTierMetered: defaultSnapshot.metered,
      subscriptionTierQuotas: defaultSnapshot.quotas,
      storageAllowanceBytes: defaultSnapshot.quotas.appStorageBytes,
      storageUsedBytes: 0,
      userStorageAllowanceBytes: DEFAULT_APP_USER_STORAGE_ALLOWANCE_BYTES,
			storageAccountingVersion: APP_STORAGE_ACCOUNTING_VERSION,
			storageLedgerStatus: 'ready',
			storageReconciledAt: now,
			storageUpdatedAt: now
    },
    ownerId,
    acl: [ACL_OWNER],
    targetId: null,
    tags: [],
    createdAt: now,
    updatedAt: now
  };

  await withHomeMongoTransaction(async session => {
    await replaceAppAllowlist(things, doc, origins, nativeRedirectUris, session);
    await things.insertOne(doc as any, { session });
  });
  return { ok: true, app: await toPublicApp(doc) };
};

// No .limit(): if racing registrations ever exceed the soft cap, the overflow
// apps must still show up here so the owner can see and delete them. The list
// is the union of apps the user registered and apps assigned to them via
// 'app' account-links (many-to-many co-management).
export const listApps = async (ownerId: string): Promise<PublicApp[]> => {
  const things = await getThingsCollection();
  const linked = await listLinkedAppClientIds(ownerId);
  const docs = await things
    .find({
      thingtime: 'app',
      $or: [{ ownerId }, ...(linked.length ? [{ 'crystal.clientId': { $in: linked } }] : [])]
    })
    .sort({ createdAt: 1 })
    .toArray();
  return Promise.all(docs.map(doc => toPublicApp(doc, things)));
};

export const updateApp = async (
  ownerId: string,
  clientId: unknown,
  input: { name?: unknown; origins?: unknown; nativeRedirectUris?: unknown }
): Promise<{ ok: true; app: PublicApp } | Fail> => {
  if (typeof clientId !== 'string' || !clientId.trim()) return fail(400, 'clientId is required');

  const set: Record<string, unknown> = { updatedAt: new Date() };

  if (input.name !== undefined) {
    const name = sanitizeAppName(input.name);
    if (!name) return fail(400, `App name is required (max ${MAX_APP_NAME_CHARS} chars)`);
    set['crystal.name'] = name;
  }

  if (input.origins !== undefined) {
    const origins = sanitizeAppOrigins(input.origins);
    if (!Array.isArray(origins)) return origins;
    set['crystal.origins'] = origins;
  }
  if (input.nativeRedirectUris !== undefined) {
    const nativeRedirectUris = sanitizeNativeRedirectUris(input.nativeRedirectUris);
    if (!Array.isArray(nativeRedirectUris)) return nativeRedirectUris;
    set['crystal.nativeRedirectUris'] = nativeRedirectUris;
  }

  // Membership, legacy migration, child replacement and root update share
  // the home transaction. Name-only edits preserve the complete allowlist.
  const things = await getThingsCollection();
  const requestedOrigins = set['crystal.origins'];
  const requestedNative = set['crystal.nativeRedirectUris'];
  delete set['crystal.origins']; delete set['crystal.nativeRedirectUris'];
  return withHomeMongoTransaction(async session => {
    const app = await things.findOne({ thingtime: 'app', 'crystal.clientId': clientId.trim() }, { session });
    if (!app || !(await userCanManageApp(ownerId, app, session))) return fail(404, 'App not found');
    const prior = await readAppAllowlist(things, app, session);
    const origins = sanitizeAppOrigins(requestedOrigins ?? prior.origins);
    if (!Array.isArray(origins)) return origins;
    const native = sanitizeNativeRedirectUris(requestedNative ?? prior.nativeRedirectUris);
    if (!Array.isArray(native)) return native;
    const next = { ...app, crystal: { ...app.crystal }, updatedAt: set.updatedAt };
    await replaceAppAllowlist(things, next, origins, native, session);
    const updated = await things.findOneAndUpdate({ _id: app._id, thingtime: 'app' }, {
      $set: { ...set, 'crystal.allowlistVersion': 1, 'crystal.allowlistGeneration': next.crystal.allowlistGeneration, 'crystal.allowlistCounts': next.crystal.allowlistCounts },
      $unset: { 'crystal.origins': '', 'crystal.nativeRedirectUris': '' }
    }, { session, returnDocument: 'after' });
    if (!updated) throw Error('App changed while its allowlist was being updated');
    return { ok: true as const, app: await toPublicApp(updated, things, session) };
  });
};

// Deleting an app revokes every app-scoped session minted for it in the same
// Mongo transaction, so neither half can commit by itself. End users'
// namespace Things and app-storage counters are KEPT — that data belongs to
// the users, not the app developer. Missing is success so DELETE retries are
// idempotent and also finish the session sweep for a historical partial delete.
export const deleteApp = async (ownerId: string, clientId: unknown): Promise<{ ok: true } | Fail> => {
  if (typeof clientId !== 'string' || !clientId.trim()) return fail(400, 'clientId is required');
  const id = clientId.trim();
  const things = await getThingsCollection();
	const sessions = await getSessionsCollection();
	const revokedAt = new Date();
	const result = await withHomeMongoTransaction((session) =>
		deleteAppLifecycleInSession({
			things,
			sessions,
			ownerId,
			clientId: id,
			revokedAt,
			session,
			canManage: userCanManageApp,
      cleanupApp: (appDoc, activeSession) => deleteAppAllowlist(things, appDoc, activeSession)
		})
	);

	if (!result.ok) return fail(404, 'App not found');
  return { ok: true };
};

export const toEmbedApp = (appDoc: any): EmbedApp => ({
  clientId: appDoc.crystal?.clientId,
  name: appDoc.crystal?.name
});

// Admin-plane suspend/restore (callers gate with requireAdmin). Revoking also
// sweeps the app's live sessions (same sweep as deleteApp) so holders lose
// access even before the choke-point check lands; restoring never resurrects
// swept sessions — users re-authorize, which is the point of a suspension.
export const setAppRevoked = async (clientId: unknown, revoked: boolean, adminId: string): Promise<{ ok: true; app: PublicApp } | Fail> => {
  if (typeof clientId !== 'string' || !clientId.trim()) return fail(400, 'clientId is required');
  const id = clientId.trim();

  const things = await getThingsCollection();
  const updated = await things.findOneAndUpdate(
    { thingtime: 'app', 'crystal.clientId': id },
    revoked
      ? { $set: { 'crystal.revokedAt': new Date(), 'crystal.revokedBy': adminId, updatedAt: new Date() } }
      : { $unset: { 'crystal.revokedAt': '', 'crystal.revokedBy': '' }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!updated) return fail(404, 'App not found');

  if (revoked) {
    await (await getSessionsCollection()).updateMany({ purpose: 'app', 'meta.clientId': id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  }

  return { ok: true, app: await toPublicApp(updated) };
};
