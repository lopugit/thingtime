import { oauthGrantMatches } from './oauthConfig';

import { randomUUID } from 'node:crypto';
import { fromBin, toBin } from '../auth/users';
import { packConnectionTokens, unpackConnectionTokens, hasConnectionTokenEnvelope, connectionVaultConfigured } from './tokenVault';
import { getHomeThingsCollection, getThingsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import {
  chronoCursorClause,
  parseChronoCursor,
  primeExtSourcedPostIds,
  toPublicPosts,
  viewerOf,
  type PublicPost
} from '../things/things';
import {
  authedJson,
  connectionProviderById,
  oauthCredsFor,
  publicProviders,
  readConnectionGoogleUserInfo,
  resolveYoutubeChannelQuery,
  sanitizeChannelList,
  webLink,
  youtubeApiKey,
  FEED_FETCH_LIMIT,
  MAX_FEED_PAGES,
  MAX_VIRTUAL_CHANNELS,
  type ConnectionProvider,
  type ExternalFeedItem,
  type OAuthTokens,
  type ResolvedExternalAccount,
  type YoutubeChannelRef
} from './providers';
import { fail, sha48, type Fail } from './shared';
import { ACL_ALL, ACL_EXT_SOURCED, ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';

// Third-party app connections (FUNDAMENTALS.md §3). Three protected kinds:
//
//   • `external-account` — public sources share a deterministic identity;
//     authenticated identities are additionally scoped to their Thingtime owner.
//     Profile metadata lives in crystal; credentials are AES-GCM encrypted in
//     the root `secure` BinData blob, never crystal. HOME-pinned: a custom data-plane endpoint
//     can never capture identities or credentials.
//   • `external-account-link` — the many-to-many join: this Thingtime user ↔
//     that external account. ownerId = the linking user. HOME-pinned.
//   • `external-post` — one synced feed item, deterministic `ext-post-…`
//     shareId so re-syncs are idempotent upserts (CI-store pattern, including
//     the source-timestamp not-older guard). Lives on the DATA plane so
//     Thingtime comments/reactions attach to it by targetId exactly like any
//     native post, and /post/:id permalinks resolve. Its acl is CONSTANT and
//     bounded: `tt:all` for public-content providers, `tt:extsourced` for
//     personal-algorithm ones.
//   • `external-post-source` — the relational (post, account) membership doc
//     (§3: appended data is relational). It is BOTH the feed's index — the
//     read pages membership by account, newest first — and the live
//     authorization truth behind `tt:extsourced`. One post reached through a
//     second account adds a ROW, never an array element, so a viral post's
//     doc never grows and no reader learns who else sources it. Unlink
//     revokes instantly because links, not grants, are evaluated.
//
// The `ext-` shareId prefix is reserved in sanitizeShareId so clients can
// never squat a sync destination, and all three kinds are PROTECTED_THINGTIME
// so generic CRUD can't forge links (privilege escalation) or mutate synced
// content.

export const EXTERNAL_ACCOUNT_KIND = 'external-account';
export const EXTERNAL_LINK_KIND = 'external-account-link';
export const EXTERNAL_POST_KIND = 'external-post';
export const EXTERNAL_POST_SOURCE_KIND = 'external-post-source';

// don't hammer providers: a per-account fetch at most once per window; reads
// inside the window serve the already-synced posts
const SYNC_COOLDOWN_MS = 60_000;
const DEFAULT_FEED_PAGE = 20;
const MAX_FEED_PAGE = 50;

export const externalAccountShareId = (provider: string, providerAccountId: string, ownerId?: string): string =>
  `ext-account-${sha48(ownerId ? [provider, providerAccountId, ownerId] : [provider, providerAccountId])}`;

export const externalLinkShareId = (userId: string, accountShareId: string): string =>
  `ext-link-${sha48([userId, accountShareId])}`;

// namespace defaults to the provider id; providers surfacing the same
// underlying content share one namespace (both YouTube providers → 'youtube')
// so the same video stays ONE post no matter how it arrived
export const externalPostShareId = (namespace: string, externalId: string): string =>
  `ext-post-${sha48([namespace, externalId])}`;

// one membership row per (post, sourcing account) — deterministic so a re-sync
// upserts the same row instead of minting duplicates
export const externalPostSourceShareId = (postShareId: string, accountShareId: string): string =>
  `ext-source-${sha48([postShareId, accountShareId])}`;

// structural dedupe rides root uniqueKeys via crystal.sourceKey, exactly like
// the messenger relationship keys (see messenger/shared.ts)
export const externalPostSourceKey = (postShareId: string, accountShareId: string): string =>
  `${postShareId}:${accountShareId}`;

const postNamespaceOf = (provider: ConnectionProvider): string => provider.postNamespace || provider.id;

type SessionUser = { id: string; username: string };

const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

// --- projections ------------------------------------------------------------

export type PublicConnection = {
  id: string; // the link's shareId — the handle every management call takes
  provider: string;
  providerName: string;
  providerIcon: string;
  contentVisibility: 'public' | 'personal';
  auth: 'none' | 'oauth2' | 'credential';
  accountOnly: boolean;
  credentialStatus: 'connected' | 'reconnect' | 'public';
  scopes: string[];
  expiresAt: string | null;
  account: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
    profileUrl: string | null;
  };
  // youtube virtual-subscription connections carry their managed channel list
  channels?: YoutubeChannelRef[];
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  createdAt: string | null;
};

export const toPublicConnection = (linkDoc: any, accountDoc: any, provider: ConnectionProvider | null): PublicConnection => {
  const named = linkDoc?.thingtime?.includes(NAMED_CONNECTION_KIND);
  const grant = named ? linkDoc : accountDoc;
  return {
  id: String(linkDoc?.shareId || ''),
  provider: String(linkDoc?.crystal?.provider || ''),
  providerName: provider?.name || String(linkDoc?.crystal?.provider || ''),
  providerIcon: provider?.icon || '🔌',
  contentVisibility: provider?.contentVisibility === 'personal' ? 'personal' : 'public',
  auth: provider?.oauth ? 'oauth2' : provider?.auth === 'credential' ? 'credential' : 'none',
  accountOnly: provider?.accountOnly === true,
  credentialStatus: !provider || provider.auth === 'none' ? 'public' : accountDoc?.ownerId === linkDoc?.ownerId && hasConnectionTokenEnvelope(accountDoc) ? 'connected' : 'reconnect',
  scopes: Array.isArray(accountDoc?.crystal?.scopes) ? accountDoc.crystal.scopes.filter((scope: unknown) => typeof scope === 'string').slice(0, 100) : [],
  expiresAt: typeof accountDoc?.crystal?.expiresAt === 'string' ? accountDoc.crystal.expiresAt : null,
  account: {
    id: String(accountDoc?.shareId || linkDoc?.crystal?.accountId || ''),
    // A canonical account may carry metadata discovered by a different grant.
    // Named consumers can retrieve provider fields only via their own operation.
    handle: named ? '' : String(accountDoc?.crystal?.handle || ''),
    displayName: named ? '' : String(accountDoc?.crystal?.displayName || ''),
    // Scheme-checked on the way out, exactly like the synced-post author links
    // above (and toPublicPosts' safeExternalLink): an account's crystal carries
    // provider-supplied values — RSS takes `profileUrl` straight from a feed's
    // <link href>, and that feed is any URL a user named — so a bare typeof
    // check would let a hostile source park a `javascript:` target in a field
    // the UI is free to render as an <a href>/<img src> later.
    avatarUrl: named ? null : webLink(accountDoc?.crystal?.avatarUrl),
    profileUrl: named ? null : webLink(accountDoc?.crystal?.profileUrl)
  },
  ...(provider?.id === 'youtube' ? { channels: sanitizeChannelList(accountDoc?.crystal?.config?.channels) } : {}),
  lastSyncedAt: accountDoc?.crystal?.lastSyncedAt instanceof Date ? accountDoc.crystal.lastSyncedAt.toISOString() : null,
  lastSyncError: typeof accountDoc?.crystal?.lastSyncError === 'string' && accountDoc.crystal.lastSyncError ? accountDoc.crystal.lastSyncError : null,
  createdAt: linkDoc?.createdAt instanceof Date ? linkDoc.createdAt.toISOString() : null
  };
};

export const listProviders = (origin?: string) => publicProviders(origin);

// --- connect / list / unlink ------------------------------------------------

// Shared by the fields-based connect AND the OAuth callback: upsert the
// (possibly shared) external account — sealing fresh OAuth tokens into its
// secure blob when given — then the caller's link. Idempotent end to end.
export const upsertAccountAndLink = async (
  user: SessionUser,
  provider: ConnectionProvider,
  account: ResolvedExternalAccount,
  tokens?: OAuthTokens | null
): Promise<{ ok: true; connection: PublicConnection; alreadyLinked: boolean } | Fail> => {
  const home = await getHomeThingsCollection();
  const persist = () =>
    withHomeMongoTransaction(async (session) => {
      const privateAccount = provider.auth !== 'none';
      if (privateAccount && (!(tokens?.accessToken || (provider.id === 'chatgpt' && tokens?.idToken)) || !connectionVaultConfigured()))
        return fail(503, 'Secure account storage is unavailable.');
      const accountShareId = externalAccountShareId(provider.id, account.providerAccountId, privateAccount ? user.id : undefined);
      const newLinkId = externalLinkShareId(user.id, accountShareId);
      // Keep legacy connection IDs usable while moving only this owner's link to a private account.
      const legacyLink = privateAccount
        ? await home.findOne(
            {
              shareId: externalLinkShareId(user.id, externalAccountShareId(provider.id, account.providerAccountId)),
              thingtime: EXTERNAL_LINK_KIND,
              ownerId: user.id
            },
            { session }
          )
        : null;
      const linkId = legacyLink?.shareId || newLinkId;

      // server-side-mutable config (the virtual channel list) merges on reconnect
      // instead of being replaced, so re-connecting can never wipe managed state
      const existingAccount: any = provider.mergeConfig
        ? await home.findOne({ shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND }, { session, projection: { 'crystal.config': 1 } })
        : null;
      const config =
        provider.mergeConfig && existingAccount?.crystal?.config
          ? provider.mergeConfig(existingAccount.crystal.config, account.config)
          : account.config;
      // display fields derive from the MERGED state, not the fresh resolve
      let handle = account.handle;
      let avatarUrl = account.avatarUrl;
      if (provider.id === 'youtube') {
        const channels = sanitizeChannelList(config.channels);
        handle = `${channels.length} channel${channels.length === 1 ? '' : 's'}`;
        avatarUrl = channels[0]?.thumbnail || null;
      }

      const previous = tokens
        ? await home.findOne({ shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND, ownerId: user.id }, { session })
        : null;
      const previousTokens = previous ? await unpackConnectionTokens(previous) : null;
      const sameGrant = !provider.oauth || Boolean(tokens?.oauthBinding && tokens.oauthBinding === previousTokens?.oauthBinding);
      const savedTokens = tokens ? { ...tokens, refreshToken: tokens.refreshToken || (sameGrant ? previousTokens?.refreshToken : null) || null } : null;
      const now = new Date();
      // Account and link commit together, serialized against disconnect. Public
      // identities can be shared; authenticated identities are owner-private.
      await home.updateOne(
        { shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND },
        {
          $set: {
            'crystal.displayName': account.displayName,
            'crystal.handle': handle,
            'crystal.avatarUrl': avatarUrl,
            'crystal.profileUrl': account.profileUrl,
            'crystal.config': config,
            // a fresh sign-in clears any stale reconnect-needed state
            ...(savedTokens
              ? {
                  secure: await packConnectionTokens(user.id, accountShareId, savedTokens),
                  'crystal.scopes': savedTokens.scopes || [],
                  'crystal.expiresAt': savedTokens.expiresAt || null,
                  'crystal.lastSyncError': null
                }
              : {}),
            updatedAt: now
          },
          $setOnInsert: {
            schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
            shareId: accountShareId,
            thingtime: [EXTERNAL_ACCOUNT_KIND],
            'crystal.provider': provider.id,
            'crystal.providerAccountId': account.providerAccountId,
            ownerId: privateAccount ? user.id : 'system',
            acl: [],
            storageClass: 'control',
            targetId: null,
            tags: [],
            createdAt: now
          }
        },
        { upsert: true, session }
      );

      const linked = await home.updateOne(
        { shareId: linkId, thingtime: EXTERNAL_LINK_KIND },
        {
          // the linked ACCOUNT as the relational parent, so "who links this
          // account" is a root-field compare on the (thingtime, createdAt,
          // shareId) index's kind-bounded scan rather than a crystal reach —
          // see the connections note in createThingsDataIndexes for why the
          // (thingtime, parentId, …) prefix is deliberately NOT revived.
          // $set (not $setOnInsert) heals
          // links written by an earlier build; upsertedCount still reports
          // whether THIS call created the link.
          $set: { parentId: accountShareId, 'crystal.accountId': accountShareId },
          $setOnInsert: {
            schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
            shareId: linkId,
            thingtime: [EXTERNAL_LINK_KIND],
            'crystal.provider': provider.id,
            'crystal.userId': user.id,
            'crystal.username': user.username,
            ownerId: user.id,
            acl: [ACL_OWNER],
            storageClass: 'control',
            targetId: null,
            tags: [],
            createdAt: now,
            updatedAt: now
          }
        },
        { upsert: true, session }
      );
      const alreadyLinked = linked.upsertedCount === 0;

      const linkDoc = await home.findOne({ shareId: linkId, thingtime: EXTERNAL_LINK_KIND }, { session });
      const accountDoc = await home.findOne({ shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND }, { session });
      return { ok: true as const, connection: toPublicConnection(linkDoc, accountDoc, provider), alreadyLinked };
    });
  try {
    return await persist();
  } catch (error: any) {
    // A concurrent first insert can abort with duplicate-key instead of a
    // transient label. Retry the entire transaction, never the aborted session.
    if (error?.code !== 11000) throw error;
    return persist();
  }
};

export const connectProvider = async (
  user: SessionUser,
  input: { provider?: unknown; fields?: unknown; named?: unknown; origin?: string }
): Promise<{ ok: true; connection: PublicConnection; alreadyLinked: boolean } | Fail> => {
  const provider = connectionProviderById(input.provider);
  if (!provider) return fail(400, 'Unknown provider');
  // SSO providers never take fields — point at the OAuth flow whether or not
  // their credentials are configured yet
  if (provider.oauth) {
    return fail(400, `${provider.name} links through its own sign-in — use POST /api/v1/connections/oauth/begin`);
  }
  if (provider.auth !== 'none' && !connectionVaultConfigured()) return fail(503, 'Secure account storage is unavailable.');
  if (!await provider.configured()) return fail(400, `${provider.name} is not configured on this deployment yet`);

  const environment = input.named !== undefined ? getDeploymentDataEnvironment() : null;
  const prepared = input.named !== undefined && input.origin && environment ? await prepareNamedIntent(user, provider, input.named, input.origin) : null;
  if (prepared?.ok === false) return prepared;
  if (input.named !== undefined && !prepared) return fail(503, 'This connection origin is unavailable.');
  const rawFields = input.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? (input.fields as Record<string, unknown>) : {};
  const fields: Record<string, string> = {};
  for (const field of provider.fields) {
    const value = rawFields[field.key];
    if (typeof value === 'string' && value.trim()) fields[field.key] = value.trim().slice(0, 1500);
    else if (field.required) return fail(400, `${field.label} is required`);
  }

  if (!provider.resolveAccount) return fail(400, `${provider.name} cannot be connected with form fields`);
  const resolved = await provider.resolveAccount(fields, { userId: user.id });
  if (resolved.ok === false) return resolved;
  // credential providers exchange the typed secret for session tokens —
  // sealed into the secure blob exactly like an OAuth token response
  if (prepared?.ok && environment && input.origin) return saveNamedConnection(user, provider, resolved.account, resolved.account.tokens || null,
    prepared.intent, [], input.origin, environment.id);
  return upsertAccountAndLink(user, provider, resolved.account, resolved.account.tokens || null);
};

const linksWithAccounts = async (userId: string, linkId?: string | null, includeNamed = false) => {
  const home = await getHomeThingsCollection();
  const linkMatch: Record<string, any> = { thingtime: includeNamed ? { $in: [EXTERNAL_LINK_KIND, NAMED_CONNECTION_KIND] } : EXTERNAL_LINK_KIND, ownerId: userId };
  if (linkId) linkMatch.shareId = linkId;
  const links = await home.find(linkMatch).sort({ createdAt: 1 }).toArray();
  const accountIds = [...new Set(links.map((link: any) => String(link?.crystal?.accountId || '')).filter(Boolean))];
  const accounts = accountIds.length
    ? await home.find({ shareId: { $in: accountIds }, thingtime: EXTERNAL_ACCOUNT_KIND }).toArray()
    : [];
  const accountsById = new Map(accounts.map((doc: any) => [String(doc.shareId), doc]));
  return links.map((link: any) => ({ link, account: accountsById.get(String(link?.crystal?.accountId || '')) || null }));
};

export const listConnections = async (user: SessionUser, origin?: string, includeServiceOperations = false): Promise<{ ok: true; connections: PublicConnection[] }> => {
  const environment = origin ? getDeploymentDataEnvironment() : null;
  const pairs = await linksWithAccounts(user.id, null, !!environment);
  return {
    ok: true,
    connections: pairs.filter(({ link }) => !link.thingtime?.includes(NAMED_CONNECTION_KIND) ||
      (link.crystal?.origin === origin && link.crystal?.environment === environment?.id))
      .map(({ link, account }) => {
        const result = toPublicConnection(link, account, connectionProviderById(link?.crystal?.provider));
        // Original named clients index operation labels exhaustively. They
        // must never receive new enum members unless explicitly negotiated.
        if (result.named && !includeServiceOperations) result.named.allowedOperations = result.named.allowedOperations.filter(operation =>
          ['account.identity', 'google.profile', 'google.email'].includes(operation));
        return result;
      })
  };
};

export const unlinkConnection = async (
  user: SessionUser,
  input: { id?: unknown; origin?: string }
): Promise<{ ok: true; removed: boolean } | Fail> => {
  const linkId = typeof input.id === 'string' ? input.id.trim() : '';
  if (!linkId) return fail(400, 'id (the connection id) is required');
  const home = await getHomeThingsCollection();
  return withHomeMongoTransaction(async session => {
    const link: any = await home.findOne({ shareId: linkId, thingtime: EXTERNAL_LINK_KIND, ownerId: user.id }, { session });
    if (!link) return fail(404, 'Connection not found');
    await home.deleteOne({ shareId: linkId, thingtime: EXTERNAL_LINK_KIND, ownerId: user.id }, { session });
    const accountId = String(link.crystal?.accountId || '');
    if (accountId) {
      // Check the authoritative field as well as parentId for older links.
      const remaining = await home.countDocuments({ thingtime: EXTERNAL_LINK_KIND,
        $or: [{ parentId: accountId }, { 'crystal.accountId': accountId }]
      }, { session });
      if (!remaining) await home.deleteOne({ shareId: accountId, thingtime: EXTERNAL_ACCOUNT_KIND }, { session });
    }
    // Source rows are inert without the link. Keep them with the synced posts:
    // cross-plane cleanup after commit could erase a concurrent reconnect's
    // newly synchronized membership. No credential remains in these rows.
    return { ok: true as const, removed: true };
  });
};

// --- feed sync + read -------------------------------------------------------

const composePostText = (item: ExternalFeedItem): string => {
  const title = (item.title || '').trim();
  const body = (item.text || '').trim();
  if (title && body) return `${title}\n\n${body}`;
  return title || body || (item.url ? item.url : '');
};

// Idempotent upsert of one provider item as an external-post thing — the CI
// current-state pattern: $set refreshes content, $setOnInsert stamps identity.
// Each sync also upserts this account's relational external-post-source row,
// which is what the feed pages and what tt:extsourced authorizes against.
// Feed ordering rides createdAt; provider dates are attacker-influenced, so
// clamp them to a sane window — a pre-1970 (or far-future) stamp would mint
// cursors the pager rejects and loop pagination forever.
const PUBLISHED_AT_FLOOR = Date.parse('1990-01-01T00:00:00Z');
const clampPublishedAt = (value: Date | null, now: Date): Date => {
  const ms = value?.getTime();
  if (ms === undefined || !Number.isFinite(ms)) return now;
  if (ms < PUBLISHED_AT_FLOOR) return new Date(PUBLISHED_AT_FLOOR);
  if (ms > now.getTime() + 24 * 3600 * 1000) return now;
  return value as Date;
};

// Exported for the same reason pageFromSourceRows is: the membership rows it
// stamps carry the sort key the feed pages by, and that contract is worth
// pinning in a unit test rather than only in a live end-to-end run.
export const upsertExternalPosts = async (
  provider: ConnectionProvider,
  accountShareId: string,
  items: ExternalFeedItem[]
): Promise<number> => {
  if (!items.length) return 0;
  const things = await getThingsCollection();
  const now = new Date();
  const namespace = postNamespaceOf(provider);
  // one post, many sources: the SAME video/post reached through a second
  // account (another user's virtual channel list, a real subscription,
  // another subreddit multi …) stays ONE doc — comments and reactions unify
  // on it — and each source adds a relational external-post-source ROW, not
  // an array element (§3). The post's own acl is therefore CONSTANT: `tt:all`
  // for public content, `tt:extsourced` for personal, resolved live against
  // the reader's membership. $addToSet (not $setOnInsert) because a post can
  // legitimately arrive public-first and personal-later, or vice versa.
  const personal = provider.contentVisibility === 'personal';
  const audience = { acl: personal ? ACL_EXT_SOURCED : ACL_ALL };
  const operations = items.map((item) => {
    const shareId = externalPostShareId(namespace, item.externalId);
    const publishedAt = clampPublishedAt(item.publishedAt, now);
    return {
      updateOne: {
        // latest fetch wins by design (each sync fetches CURRENT provider
        // state), so no source-timestamp guard — a guard against wall-clock
        // time was vacuous and clock-skew could silently drop whole batches
        filter: { shareId, thingtime: EXTERNAL_POST_KIND },
        update: {
          $set: {
            'crystal.type': 'text',
            'crystal.text': composePostText(item),
            'crystal.images': item.images,
            'crystal.provider': provider.id,
            'crystal.externalId': item.externalId,
            'crystal.accountId': accountShareId,
            'crystal.publishedAt': publishedAt,
            'crystal.sourceUpdatedAt': now,
            extended: {
              external: {
                provider: provider.id,
                providerName: provider.name,
                providerIcon: provider.icon,
                externalId: item.externalId,
                // Every remote-supplied link is scheme-checked HERE, once, for
                // every provider present and future: these values are rendered
                // as real <a href>/<img src> targets, and a provider can be any
                // RSS feed or Mastodon/Lemmy instance the user named, so an
                // unchecked `javascript:` would be stored XSS. Doing it at the
                // single write point beats trusting ~20 per-provider mappers.
                url: webLink(item.url),
                title: item.title,
                author: {
                  ...item.author,
                  url: webLink(item.author?.url),
                  avatarUrl: webLink(item.author?.avatarUrl)
                },
                stats: item.stats,
                publishedAt: publishedAt.toISOString()
              }
            },
            updatedAt: now
          },
          $addToSet: audience,
          $setOnInsert: {
            schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
            shareId,
            thingtime: [EXTERNAL_POST_KIND],
            ownerId: 'system',
            storageClass: 'control',
            targetId: null,
            tags: [],
            // feed ordering rides createdAt like every other things surface
            createdAt: publishedAt
          }
        },
        upsert: true
      }
    };
  });
  // Membership rows are written whether or not the post bodies changed — the
  // post may already exist from ANOTHER account's sync, and this account's
  // claim on it is exactly what the feed read and tt:extsourced evaluate.
  const stampSources = async () => {
    // Read back each post's OWN createdAt and denormalize THAT, exactly like
    // the relational-external-post-sources migration does. Recomputing
    // clampPublishedAt(item.publishedAt, now) here instead would agree with the
    // post only while the item carries a usable date: for a dateless item (an
    // RSS entry with no pubDate/dc:date, an HN item with no `time` — both
    // resolve to `null`, and dateOrNull makes that a routine shape rather than
    // an error) the clamp falls through to `now`. The post's createdAt was
    // stamped $setOnInsert at the FIRST account's sync, so a second account
    // reaching the same post later would mint a row whose createdAt is its own
    // wall clock — a different sort position for the same post. That breaks the
    // invariant this field exists to hold: the feed pages membership rows and
    // de-dupes only WITHIN a fetched window (pageFromSourceRows), which is
    // sound because a post's rows share a createdAt and are therefore adjacent
    // in the (createdAt, shareId) order. Rows scattered across the timeline
    // instead put one post on two arbitrarily distant pages, and order it by
    // sync time rather than by the publish time every other surface shows.
    const postIds = [...new Set(items.map((item) => externalPostShareId(namespace, item.externalId)))];
    const postCreatedAt = new Map<string, Date>();
    const postDocs: any[] = await things
      .find({ shareId: { $in: postIds }, thingtime: EXTERNAL_POST_KIND }, { projection: { shareId: 1, createdAt: 1 } })
      .toArray();
    for (const doc of postDocs) {
      if (doc?.createdAt instanceof Date) postCreatedAt.set(String(doc.shareId), doc.createdAt);
    }
    const rows = items.map((item) => {
      const postShareId = externalPostShareId(namespace, item.externalId);
      const sourceKey = externalPostSourceKey(postShareId, accountShareId);
      return {
        updateOne: {
          filter: { shareId: externalPostSourceShareId(postShareId, accountShareId), thingtime: EXTERNAL_POST_SOURCE_KIND },
          update: {
            // parentId (the sourcing ACCOUNT) is what the feed pages and what
            // the tt:extsourced membership check filters on — as a root-field
            // residual over the existing (thingtime, createdAt, shareId) and
            // (targetId, thingtime, …) indexes rather than costing the
            // saturated Things index budget a new slot. It
            // lives in $set, not $setOnInsert, so rows written by an earlier
            // build converge on their next sync instead of needing a backfill.
            $set: { updatedAt: now, parentId: accountShareId },
            $setOnInsert: {
              schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
              thingtime: [EXTERNAL_POST_SOURCE_KIND],
              ownerId: 'system',
              // never directly readable — the post it points at carries the
              // audience, and this kind is PROTECTED from generic CRUD
              acl: [],
              storageClass: 'control',
              // canonical v2 child relation (§3): the parent's stable shareId
              targetId: postShareId,
              crystal: { accountId: accountShareId, provider: provider.id, sourceKey },
              // structural dedupe on the server-only root namespace
              uniqueKeys: [toBin(`sourceKey:${sourceKey}`)],
              extended: null,
              tags: [],
              // denormalized post publish time: the feed pages MEMBERSHIP by
              // this field, so it must sort identically to the post itself.
              // The clamp is only the fallback for a post that somehow is not
              // readable back (a concurrent delete) — the post's own stamp is
              // the authority, so every row for it agrees no matter which
              // account minted it or when.
              createdAt: postCreatedAt.get(postShareId) || clampPublishedAt(item.publishedAt, now)
            }
          },
          upsert: true
        }
      };
    });
    try {
      await things.bulkWrite(rows as any, { ordered: false });
    } catch (err: any) {
      // concurrent syncs of the same (post, account) race to the same
      // deterministic row — a pure duplicate-key batch already converged
      const writeErrors = Array.isArray(err?.writeErrors) ? err.writeErrors : null;
      const benign = writeErrors ? writeErrors.every((error: any) => error?.code === 11000) : err?.code === 11000;
      if (!benign) throw err;
    }
  };

  try {
    const result = await things.bulkWrite(operations as any, { ordered: false });
    await stampSources();
    return (result.upsertedCount || 0) + (result.modifiedCount || 0);
  } catch (err: any) {
    // Only a batch whose EVERY write error is a duplicate-key race (two
    // linked users syncing the same account at once) is benign; a mixed batch
    // hides real failures behind err.code (which mirrors the FIRST error).
    const writeErrors = Array.isArray(err?.writeErrors) ? err.writeErrors : null;
    const benign = writeErrors ? writeErrors.every((error: any) => error?.code === 11000) : err?.code === 11000;
    if (!benign) throw err;
    // the racing writer created the posts; this account still needs its own
    // membership rows and (for a visibility-widening re-sync) the audience
    const shareIds = items.map((item) => externalPostShareId(namespace, item.externalId));
    await things.updateMany({ shareId: { $in: shareIds }, thingtime: EXTERNAL_POST_KIND }, { $addToSet: audience });
    await stampSources();
    return 0;
  }
};

const markAccountSync = async (accountShareId: string, error: string | null) => {
  const home = await getHomeThingsCollection();
  await home.updateOne(
    { shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND },
    { $set: { 'crystal.lastSyncedAt': new Date(), 'crystal.lastSyncError': error, updatedAt: new Date() } }
  );
};

export type ConnectionsFeedResult = {
  ok: true;
  posts: PublicPost[];
  nextCursor: string | null;
  connections: PublicConnection[];
  synced: { connectionId: string; provider: string; fetched: number; skipped: boolean; error: string | null }[];
};

// A database lease serializes rotating refresh grants across processes. A CAS
// alone prevents stale writes but still sends the same single-use token twice.
const liveTokensFor = async (provider: ConnectionProvider, accountDoc: any, ownerId: string): Promise<OAuthTokens | null> => {
  if ((!provider.oauth && provider.auth !== 'credential') || accountDoc?.ownerId !== ownerId) return null;
  const tokens = await unpackConnectionTokens(accountDoc);
  if (!tokens || (!tokens.accessToken && !(provider.id === 'chatgpt' && tokens.idToken))) return null;
  // Background work uses the persisted origin; never guess a selected deployment.
  const client = provider.oauth ? await oauthCredsFor(provider, tokens.oauthOrigin) : null;
  if (provider.oauth && (!client || !oauthGrantMatches(tokens, client))) return null;
  const creds = client || { clientId: '', clientSecret: '' };
  const currentTokens = async (doc: any) => {
    if (doc?.ownerId !== ownerId) return null;
    const next = await unpackConnectionTokens(doc);
    return next && (!provider.oauth || (client && oauthGrantMatches(next, client))) ? next : null;
  };
  // Lazily migrate only this exact legacy grant. A concurrent reconnect or
  // disconnect wins; never resurrect or use a grant after losing the CAS.
  if (JSON.parse(fromBin(accountDoc.secure)).version === 1) {
    const secure = await packConnectionTokens(ownerId, String(accountDoc.shareId), tokens);
    const migrated = await (await getHomeThingsCollection()).updateOne({ shareId: accountDoc.shareId,
      thingtime: EXTERNAL_ACCOUNT_KIND, ownerId, secure: accountDoc.secure }, { $set: { secure } });
    if (!migrated.matchedCount) return null;
    accountDoc = { ...accountDoc, secure };
  }
  const expiresAt = tokens.expiresAt ? Date.parse(tokens.expiresAt) : NaN;
  const expiring = !Number.isFinite(expiresAt) || expiresAt - Date.now() < TOKEN_REFRESH_MARGIN_MS;
  const refreshFn = provider.oauth?.refreshTokens ?? provider.refreshTokens;
  if (!expiring || !refreshFn) return tokens;
  const home = await getHomeThingsCollection();
  const identity = { shareId: String(accountDoc.shareId), thingtime: EXTERNAL_ACCOUNT_KIND, ownerId };
  const lease = randomUUID();
  const claimed = await home.updateOne({ ...identity, secure: accountDoc.secure,
    $or: [{ credentialRefreshLease: null }, { 'credentialRefreshLease.expiresAt': { $lte: new Date() } }]
  }, { $set: { credentialRefreshLease: { id: lease, expiresAt: new Date(Date.now() + 60_000) } } });
  if (!claimed.matchedCount) {
    // Another request is refreshing. Still-live credentials can be used; an
    // expired grant fails closed and the caller may retry after refresh finishes.
    return currentTokens(await home.findOne(identity));
  }
  try {
    const response = await refreshFn(tokens, creds);
    if (!response) return currentTokens(await home.findOne(identity));
    const refreshed = { ...tokens, ...response, refreshToken: response.refreshToken || tokens.refreshToken,
      clientId: tokens.clientId, oauthBinding: tokens.oauthBinding, oauthOrigin: tokens.oauthOrigin, oauthEnvironment: tokens.oauthEnvironment };
    const result = await home.updateOne({ ...identity, secure: accountDoc.secure, 'credentialRefreshLease.id': lease }, {
      $set: { secure: await packConnectionTokens(ownerId, identity.shareId, refreshed), 'crystal.scopes': refreshed.scopes || [], 'crystal.expiresAt': refreshed.expiresAt || null, updatedAt: new Date() }
    });
    // A reconnect or disconnect wins over a refresh started with older credentials.
    return result.matchedCount ? refreshed : currentTokens(await home.findOne(identity));
  } finally {
    await home.updateOne({ ...identity, 'credentialRefreshLease.id': lease }, { $unset: { credentialRefreshLease: '' } });
  }
};

export const resolveConnectionCredential = async (user: SessionUser, connectionId: string) => {
  const [pair] = await linksWithAccounts(user.id, connectionId);
  if (!pair?.account) return fail(404, 'Connection not found');
  const provider = connectionProviderById(pair.link.crystal.provider);
  if (!provider || provider.auth === 'none') return fail(400, 'This connection has no saved authorization.');
  const tokens = await liveTokensFor(provider, pair.account, user.id);
  if (!tokens) return fail(401, 'Reconnect this account to authorize it.');
  if (tokens.expiresAt && Date.parse(tokens.expiresAt) <= Date.now()) return fail(401, 'This account authorization expired. Reconnect it.');
  // An unlink during refresh must not release credentials from a retired account.
  const home = await getHomeThingsCollection();
  if (!await home.findOne({ shareId: connectionId, ownerId: user.id, thingtime: EXTERNAL_LINK_KIND, parentId: pair.account.shareId })) return fail(404, 'Connection not found');
  return { ok: true as const, provider, tokens, account: toPublicConnection(pair.link, pair.account, provider).account };
};

export const resolveConnectionCredential = async (user: SessionUser, connectionId: string) => {
  const [pair] = await linksWithAccounts(user.id, connectionId);
  if (!pair?.account) return fail(404, 'Connection not found');
  const provider = connectionProviderById(pair.link.crystal.provider);
  if (!provider || provider.auth === 'none') return fail(400, 'This connection has no saved authorization.');
  const tokens = await liveTokensFor(provider, pair.account, user.id);
  if (!tokens) return fail(401, 'Reconnect this account to authorize it.');
  if (tokens.expiresAt && Date.parse(tokens.expiresAt) <= Date.now()) return fail(401, 'This account authorization expired. Reconnect it.');
  // An unlink during refresh must not release credentials from a retired account.
  const home = await getHomeThingsCollection();
  if (!await home.findOne({ shareId: connectionId, ownerId: user.id, thingtime: EXTERNAL_LINK_KIND, parentId: pair.account.shareId })) return fail(404, 'Connection not found');
  return { ok: true as const, provider, tokens, account: toPublicConnection(pair.link, pair.account, provider).account };
};

export const resolveConnectionCredential = async (user: SessionUser, connectionId: string) => {
  const [pair] = await linksWithAccounts(user.id, connectionId);
  if (!pair?.account) return fail(404, 'Connection not found');
  const provider = connectionProviderById(pair.link.crystal.provider);
  if (!provider || provider.auth === 'none') return fail(400, 'This connection has no saved authorization.');
  const tokens = await liveTokensFor(provider, pair.account, user.id);
  if (!tokens) return fail(401, 'Reconnect this account to authorize it.');
  if (tokens.expiresAt && Date.parse(tokens.expiresAt) <= Date.now()) return fail(401, 'This account authorization expired. Reconnect it.');
  // An unlink during refresh must not release credentials from a retired account.
  const home = await getHomeThingsCollection();
  if (!await home.findOne({ shareId: connectionId, ownerId: user.id, thingtime: EXTERNAL_LINK_KIND, parentId: pair.account.shareId })) return fail(404, 'Connection not found');
  return { ok: true as const, provider, tokens, account: toPublicConnection(pair.link, pair.account, provider).account };
};

export const resolveConnectionCredential = async (user: SessionUser, connectionId: string) => {
  const [pair] = await linksWithAccounts(user.id, connectionId);
  if (!pair?.account) return fail(404, 'Connection not found');
  const provider = connectionProviderById(pair.link.crystal.provider);
  if (!provider || provider.auth === 'none') return fail(400, 'This connection has no saved authorization.');
  const tokens = await liveTokensFor(provider, pair.account, user.id);
  if (!tokens) return fail(401, 'Reconnect this account to authorize it.');
  if (tokens.expiresAt && Date.parse(tokens.expiresAt) <= Date.now()) return fail(401, 'This account authorization expired. Reconnect it.');
  // An unlink during refresh must not release credentials from a retired account.
  const home = await getHomeThingsCollection();
  if (!await home.findOne({ shareId: connectionId, ownerId: user.id, thingtime: EXTERNAL_LINK_KIND, parentId: pair.account.shareId })) return fail(404, 'Connection not found');
  return { ok: true as const, provider, tokens, account: toPublicConnection(pair.link, pair.account, provider).account };
};

// Inspection never refreshes, rewrites credentials, syncs content or changes grants.
export async function diagnoseConnection(user: SessionUser, id: string, origin: string) {
  if (!id) return fail(400, 'Choose a connection.');
  const [pair] = await linksWithAccounts(user.id, id, true);
  if (!pair?.account || pair.account.ownerId !== user.id || pair.link.parentId !== pair.account.shareId)
    return fail(404, 'Connection not found.');
  const named = pair.link.thingtime?.includes(NAMED_CONNECTION_KIND);
  const grant = named ? pair.link : pair.account;
  const provider = connectionProviderById(pair.link.crystal?.provider);
  if (!provider?.diagnose || !provider.oauth) return fail(400, 'This provider does not support connection diagnostics.');
  const tokens = await unpackConnectionTokens(grant);
  const client = await oauthCredsFor(provider, origin);
  if (!tokens?.accessToken || !client || !oauthGrantMatches(tokens, client) || tokens.oauthOrigin !== origin ||
      (named && (grant.crystal?.origin !== origin || grant.crystal?.environment !== client.environment)))
    return fail(409, 'This authorization does not match the selected origin and environment.');
  if (tokens.expiresAt && Date.parse(tokens.expiresAt) <= Date.now()) return fail(401, 'This account authorization expired. Reconnect it.');
  const home = await getHomeThingsCollection();
  const stillCurrent = async () => Boolean(await home.findOne({ shareId: pair.link.shareId, ownerId: user.id,
    thingtime: named ? NAMED_CONNECTION_KIND : EXTERNAL_LINK_KIND, parentId: pair.account.shareId }) &&
    await home.findOne({ shareId: grant.shareId, ownerId: user.id, secure: grant.secure,
      thingtime: named ? NAMED_CONNECTION_KIND : EXTERNAL_ACCOUNT_KIND }));
  if (!await stillCurrent()) return fail(409, 'This connection changed or was removed.');
  // No named content operation is registered today. An identity-only grant
  // must not borrow broader provider consent or a sibling account's access.
  const result = await provider.diagnose(tokens, { allowContentProbe: !named && provider.accountOnly !== true });
  if (!await stillCurrent()) return fail(409, 'This connection changed or was removed.');
  return { ok: true as const, connectionId: id, provider: provider.id, observedAt: new Date().toISOString(), ...result };
}

export async function useNamedConnection(user: SessionUser, input: { id?: unknown; operation?: unknown; resourceId?: unknown; pageToken?: unknown }, origin: string, signal?: AbortSignal) {
  const id = typeof input.id === 'string' ? input.id : '';
  const operation = typeof input.operation === 'string' ? input.operation as NamedOperation : null;
  if (!id || !operation || !Object.prototype.hasOwnProperty.call(namedAccess, operation)) return fail(400, 'Choose a connection and a supported operation.');
  const service = googleServiceOperation(operation);
  const request = service ? googleServiceRequest(service, input) : null;
  if (request?.ok === false) return request;
  if (!service && (input.resourceId !== undefined || input.pageToken !== undefined)) return fail(400, 'This operation does not accept service inputs.');
  signal?.throwIfAborted();
  const [pair] = await linksWithAccounts(user.id, id, true);
  const environment = getDeploymentDataEnvironment();
  if (!pair?.account || pair.account.ownerId !== user.id || !pair.link.thingtime?.includes(NAMED_CONNECTION_KIND) ||
      pair.link.parentId !== pair.account.shareId || pair.link.crystal?.origin !== origin ||
      !environment || pair.link.crystal?.environment !== environment.id)
    return fail(404, 'Connection not found on this origin.');
  const provider = connectionProviderById(pair.link.crystal.provider);
  const scope = namedAccess[operation].scope;
  if (!provider || !namedOperationsFor(provider.id).includes(operation) || !pair.link.crystal.allowedOperations?.includes(operation))
    return fail(403, 'That operation is not allowed by this connection.');
  const tokens = await liveTokensFor(provider, pair.link, user.id, NAMED_CONNECTION_KIND);
  if (!tokens || (tokens.expiresAt && Date.parse(tokens.expiresAt) <= Date.now())) return fail(401, 'Reconnect this account to authorize it.');
  if (scope && !verifiedNamedScope(tokens.confirmedScopes || [], scope)) return fail(403, 'The provider has not granted this permission.');
  // Recheck the selected record after refresh. Never substitute a sibling or
  // an arbitrary endpoint, including when a saved Thing references the ID.
  const home = await getHomeThingsCollection();
  const stillAuthorized = () => home.findOne({ shareId: id, ownerId: user.id, thingtime: NAMED_CONNECTION_KIND, parentId: pair.account.shareId,
    'crystal.origin': origin, 'crystal.environment': environment.id, 'crystal.allowedOperations': operation,
    'crystal.grantRevision': pair.link.crystal.grantRevision,
    ...(scope ? { 'crystal.grantedScopes': { $in: [scope, `https://www.googleapis.com/auth/userinfo.${scope}`] } } : {}) });
  if (!await stillAuthorized()) return fail(403, 'This connection changed or was removed.');
  signal?.throwIfAborted();
  if (request?.ok) {
    const response = await authedJson(request.url, { token: tokens.accessToken, completeResponse: true, signal });
    if (response.ok === false) return response;
    signal?.throwIfAborted();
    if (!await stillAuthorized()) return fail(403, 'This connection changed or was removed.');
    return { ok: true as const, result: redactServiceResult(response.data, [tokens.accessToken, tokens.refreshToken, tokens.idToken]) };
  }
  if (operation === 'account.identity') return { ok: true as const, result: { provider: provider.id, accountId: pair.account.shareId } };
  const profile = await readConnectionGoogleUserInfo(tokens);
  if (profile.ok === false || profile.data?.sub !== pair.account.crystal.providerAccountId)
    return fail(502, 'Google could not verify the selected account.');
  if (!await stillAuthorized()) return fail(403, 'This connection changed or was removed.');
  const result = operation === 'google.email'
    ? { email: typeof profile.data.email === 'string' ? profile.data.email : null }
    : { name: typeof profile.data.name === 'string' ? profile.data.name : null, picture: webLink(profile.data.picture) };
  return { ok: true as const, result };
}

// Reduce a fetched page of membership ROWS to the distinct posts it yields
// plus the cursor that resumes exactly after the last row consumed. Pure, and
// separated from the query so the paging contract is unit-testable: it is the
// one place a viewer's feed history can be silently cut short.
//
// `rowLimit` is the caller's fetch limit (the 2× over-fetch plus one), and it
// is load-bearing, not decoration — see `moreRows`.
export const pageFromSourceRows = (
  rows: { targetId?: unknown; shareId?: unknown; createdAt?: unknown }[],
  limit: number,
  rowLimit: number
): { postIds: string[]; nextCursor: string | null } => {
  // de-dupe by post, preserving row order; the cursor rides the last ROW we
  // actually consumed so the next page resumes exactly after it
  const seen = new Set<string>();
  const consumed: typeof rows = [];
  const postIds: string[] = [];
  // set only by the deliberate stop below — NOT inferred from
  // `consumed.length < rows.length`, which a skipped orphan row also satisfies
  let stoppedEarly = false;
  for (const row of rows) {
    const postId = String(row?.targetId || '');
    if (!postId) continue;
    if (!seen.has(postId)) {
      if (postIds.length >= limit) {
        stoppedEarly = true;
        break;
      }
      seen.add(postId);
      postIds.push(postId);
    }
    consumed.push(row);
  }
  const lastRow = consumed[consumed.length - 1];
  const lastMs = lastRow ? new Date(lastRow.createdAt as any).getTime() : NaN;
  // More rows exist if EITHER the loop stopped early (a full page of distinct
  // posts with rows still behind it) OR the fetch itself came back full. Both
  // are needed: the over-fetch is only 2×, so a viewer whose connections
  // overlap heavily (the same posts sourced by three accounts) can consume
  // every fetched row without ever reaching `limit` distinct posts — reading
  // "consumed everything we fetched" as "reached the end" ends the feed at
  // that page and buries everything older than it.
  const moreRows = stoppedEarly || rows.length >= rowLimit;
  // never mint a cursor the parser would reject (dates are clamped at
  // upsert, but pre-clamp rows must not wedge pagination into a loop)
  const nextCursor = moreRows && lastRow && Number.isFinite(lastMs) && lastMs > 0 ? `${lastMs}_${String(lastRow.shareId)}` : null;
  return { postIds, nextCursor };
};

export const readConnectionsFeed = async (
  user: SessionUser,
  query: { connectionId?: string | null; cursor?: string | null; limit?: number; forceSync?: boolean; deepen?: boolean; deferSync?: boolean }
): Promise<ConnectionsFeedResult | Fail> => {
  const pairs = await linksWithAccounts(user.id, query.connectionId || null);
  if (query.connectionId && !pairs.length) return fail(404, 'Connection not found');

  const synced: ConnectionsFeedResult['synced'] = [];

  // sync pass — per account, cooldown-gated, bounded concurrency. Deepening
  // ("fetch older — I scrolled through what's here") raises the account's
  // stored page depth and bypasses the cooldown for this pass. deferSync
  // skips the pass entirely: the serverless-safe stale-while-revalidate read
  // (the client paints the stored page instantly, then re-requests without
  // defer so the provider fan-out never blocks first paint — background work
  // after the response is not reliable on serverless, so the revalidate is a
  // second REQUEST, not a dangling promise).
  const linkedPairs = pairs.filter(({ account }) => !!account);
  const syncTargets = query.deferSync ? [] : linkedPairs;
  const CONCURRENCY = 4;
  // One connection's sync must never take down the read. The provider helpers
  // already turn network trouble into a Fail, but everything else in a sync —
  // an upsert write error, a token refresh, a mapper meeting a shape its
  // provider has never sent before — can still throw, and inside Promise.all a
  // single throw rejects the whole batch and 500s a request that could have
  // served every OTHER connection's already-stored posts. `synced[]` carries a
  // per-connection `error` for exactly this: report the failure against the
  // connection that caused it and let the read pass run.
  const syncOne = async ({ link, account }: { link: any; account: any }) => {
    const connectionId = String(link.shareId);
    try {
      const provider = connectionProviderById(account?.crystal?.provider);
      if (!provider) {
        synced.push({ connectionId, provider: String(account?.crystal?.provider || ''), fetched: 0, skipped: true, error: 'Unknown provider' });
        return;
      }
      const storedDepth = Math.min(Math.max(1, Number(account?.crystal?.syncDepth) || 1), MAX_FEED_PAGES);
      // deepening only bypasses the cooldown while it can actually go
      // deeper — at the cap it degrades to a normal cooldown-gated read so
      // a scroll-happy client can't hammer providers
      const canDeepen = !!query.deepen && storedDepth < MAX_FEED_PAGES;
      const pages = canDeepen ? storedDepth + 1 : storedDepth;
      const lastSyncedAt = account?.crystal?.lastSyncedAt instanceof Date ? account.crystal.lastSyncedAt.getTime() : 0;
      if (!query.forceSync && !canDeepen && Date.now() - lastSyncedAt < SYNC_COOLDOWN_MS) {
        synced.push({ connectionId, provider: provider.id, fetched: 0, skipped: true, error: null });
        return;
      }
      const tokens = await liveTokensFor(provider, account, user.id);
      const fetched = await provider.fetchFeed(
        { providerAccountId: String(account?.crystal?.providerAccountId || ''), config: account?.crystal?.config || {} },
        { limit: FEED_FETCH_LIMIT, tokens, pages }
      );
      if (fetched.ok === false) {
        await markAccountSync(String(account.shareId), fetched.error);
        synced.push({ connectionId, provider: provider.id, fetched: 0, skipped: false, error: fetched.error });
        return;
      }
      const written = await upsertExternalPosts(provider, String(account.shareId), fetched.items);
      await markAccountSync(String(account.shareId), null);
      if (canDeepen) {
        const home = await getHomeThingsCollection();
        await home.updateOne(
          { shareId: String(account.shareId), thingtime: EXTERNAL_ACCOUNT_KIND },
          { $set: { 'crystal.syncDepth': pages } }
        );
      }
      synced.push({ connectionId, provider: provider.id, fetched: written, skipped: false, error: null });
    } catch (err: any) {
      // the message is the server's, never the caught error's — a thrown
      // driver/provider error can carry hosts, queries, or token material
      console.error(`[connections] sync failed for ${String(account?.crystal?.provider || 'unknown')}:`, err?.message || err);
      const message = 'That connection could not be synced just now — showing what was already saved';
      // Stamp the cooldown, exactly like the provider-Fail branch above. The
      // cooldown is what bounds outbound fan-out, and only a stamp advances it:
      // a connection that throws DETERMINISTICALLY (the upsert-error and
      // unfamiliar-shape cases this catch was added for) would otherwise never
      // move lastSyncedAt, so the gate above re-fetches from the provider on
      // EVERY ordinary feed read. Ordinary reads sit in the generous
      // connections.read bucket (120/min) rather than connections.provider
      // (20/min) precisely BECAUSE the cooldown is assumed to hold — so an
      // unstamped failure quietly buys a 6× sustained amplification against a
      // third party. Swallowing the throw must not also swallow the brake:
      // before this catch existed the request 500'd and the client stopped;
      // now it succeeds, so the client keeps polling. `sync=force` still
      // bypasses the cooldown for a deliberate retry, on the tight bucket.
      try {
        if (account?.shareId) await markAccountSync(String(account.shareId), message);
      } catch (stampErr: any) {
        // best-effort: markAccountSync is itself a home-DB write, and a DB
        // fault is one of the things that can land us in this catch
        console.error('[connections] could not record the sync failure:', stampErr?.message || stampErr);
      }
      synced.push({
        connectionId,
        provider: String(account?.crystal?.provider || ''),
        fetched: 0,
        skipped: false,
        error: message
      });
    }
  };
  for (let start = 0; start < syncTargets.length; start += CONCURRENCY) {
    await Promise.all(syncTargets.slice(start, start + CONCURRENCY).map(syncOne));
  }

  // read pass — membership (the link) IS the authorization: only linked
  // accounts' posts are queried, newest first
  const accountIds = linkedPairs.map(({ account }) => String(account.shareId));
  let posts: PublicPost[] = [];
  let nextCursor: string | null = null;
  if (accountIds.length) {
    const limit = Math.min(Math.max(1, query.limit || DEFAULT_FEED_PAGE), MAX_FEED_PAGE);
    // Membership is relational (§3): page the external-post-source ROWS for
    // the viewer's accounts, newest first, then fetch that page's posts. The
    // rows carry the post's publish time as their own createdAt, so this sorts
    // and cursors identically to paging the posts directly — and it rides the
    // existing `thingtime_1_createdAt_-1_shareId_1` index: `thingtime`
    // equality bounds the scan to this kind and (createdAt:-1, shareId:1) is
    // exactly the sort below, so the page order is index-provided rather than
    // a blocking sort. The `parentId` $in applies as a residual on the way
    // through — see the connections note in createThingsDataIndexes for why
    // that is deliberate, and what to measure before adding an index.
    const match: Record<string, any> = {
      thingtime: EXTERNAL_POST_SOURCE_KIND,
      parentId: { $in: accountIds }
    };
    // the shared chrono-cursor grammar from things.ts — one parser, one format
    const parsed = parseChronoCursor(query.cursor);
    const pageMatch = parsed ? { $and: [match, chronoCursorClause(parsed)] } : match;
    const things = await getThingsCollection();
    // one post reachable through TWO of the viewer's own accounts yields two
    // adjacent rows (same createdAt); over-fetch so de-duplication can't
    // shrink the page below the requested size, capped so a viewer with many
    // overlapping accounts still can't inflate the query
    const rowLimit = Math.min(limit * 2, MAX_FEED_PAGE * 2) + 1;
    const rows: any[] = await things
      .find(pageMatch)
      .sort({ createdAt: -1, shareId: 1 })
      .limit(rowLimit)
      .toArray();

    const paged = pageFromSourceRows(rows, limit, rowLimit);
    const postIds = paged.postIds;
    nextCursor = paged.nextCursor;

    const postsById = new Map<string, any>();
    if (postIds.length) {
      const docs: any[] = await things.find({ shareId: { $in: postIds }, thingtime: EXTERNAL_POST_KIND }).toArray();
      for (const doc of docs) postsById.set(String(doc.shareId), doc);
    }
    const page = postIds.map((id) => postsById.get(id)).filter(Boolean);

    // the membership rows we just read ARE the tt:extsourced answer for this
    // page — prime the viewer so acl evaluation costs no further queries
    const viewer = viewerOf({ id: user.id, username: user.username });
    primeExtSourcedPostIds(viewer, postIds);
    // toPublicPosts surfaces the third-party author from extended.external
    // (same path the /post/:id permalink uses)
    posts = await toPublicPosts(page as any, viewer);
  }

  return {
    ok: true,
    posts,
    nextCursor,
    connections: pairs.map(({ link, account }) => toPublicConnection(link, account, connectionProviderById(link?.crystal?.provider))),
    synced
  };
};

// --- virtual YouTube subscriptions (ytsubber-style) --------------------------
// The user's Thingtime-managed channel list: search (Data API when a key is
// configured), then add/remove channels on the per-user virtual account. The
// first add auto-creates the connection, so "Subscribe" works from a search
// result with nothing linked yet.

export const searchYoutubeChannels = async (query: unknown) => {
  const result = await resolveYoutubeChannelQuery(typeof query === 'string' ? query : '');
  if (result.ok === false) return result;
  return { ok: true as const, channels: result.channels, via: result.via, searchConfigured: !!youtubeApiKey() };
};

export const updateYoutubeChannels = async (
  user: SessionUser,
  input: { add?: unknown; remove?: unknown }
): Promise<{ ok: true; connection: PublicConnection; channels: YoutubeChannelRef[] } | Fail> => {
  const provider = connectionProviderById('youtube');
  if (!provider) return fail(500, 'The YouTube provider is unavailable');

  const removeId = typeof input.remove === 'string' ? input.remove.trim() : '';
  let addChannel: YoutubeChannelRef | null = null;
  if (input.add !== undefined && input.add !== null) {
    // a search result passes {id,title,thumbnail}; free text resolves here
    if (typeof input.add === 'object' && typeof (input.add as any).id === 'string') {
      const [sanitized] = sanitizeChannelList([input.add]);
      if (!sanitized) return fail(400, 'add must carry a valid YouTube channel id');
      addChannel = sanitized;
    } else if (typeof input.add === 'string' && input.add.trim()) {
      const resolved = await resolveYoutubeChannelQuery(input.add);
      if (resolved.ok === false) return resolved;
      if (!resolved.channels.length) return fail(404, 'No channel matched that input');
      addChannel = resolved.channels[0];
    } else {
      return fail(400, 'add must be a channel reference or a search string');
    }
  }
  if (!addChannel && !removeId) return fail(400, 'Nothing to change — pass add and/or remove');

  // the per-user virtual account; first add auto-creates the connection
  const accountShareId = externalAccountShareId(provider.id, `subs:${user.id}`);
  const home = await getHomeThingsCollection();
  let accountDoc: any = await home.findOne({ shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND });
  if (!accountDoc) {
    if (!addChannel) return fail(404, 'No YouTube channel list yet — add a channel first');
    const created = await upsertAccountAndLink(user, provider, {
      providerAccountId: `subs:${user.id}`,
      displayName: 'My YouTube channels',
      handle: '0 channels',
      avatarUrl: null,
      profileUrl: null,
      config: { channels: [] }
    });
    if (created.ok === false) return created;
    accountDoc = await home.findOne({ shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND });
  }

  let channels = sanitizeChannelList(accountDoc?.crystal?.config?.channels);
  if (removeId) channels = channels.filter((channel) => channel.id !== removeId);
  if (addChannel && !channels.some((channel) => channel.id === addChannel!.id)) {
    if (channels.length >= MAX_VIRTUAL_CHANNELS) {
      return fail(400, `You can follow at most ${MAX_VIRTUAL_CHANNELS} channels in one list`);
    }
    channels = sanitizeChannelList([...channels, addChannel]);
  }

  await home.updateOne(
    { shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND },
    {
      $set: {
        'crystal.config.channels': channels,
        'crystal.handle': `${channels.length} channel${channels.length === 1 ? '' : 's'}`,
        'crystal.avatarUrl': channels[0]?.thumbnail || null,
        // a changed list should sync fresh on the next read
        'crystal.lastSyncedAt': null,
        updatedAt: new Date()
      }
    }
  );

  const linkId = externalLinkShareId(user.id, accountShareId);
  const [linkDoc, refreshedAccount] = await Promise.all([
    home.findOne({ shareId: linkId, thingtime: EXTERNAL_LINK_KIND }),
    home.findOne({ shareId: accountShareId, thingtime: EXTERNAL_ACCOUNT_KIND })
  ]);
  if (!linkDoc) return fail(404, 'No YouTube connection found for this account');
  return { ok: true, connection: toPublicConnection(linkDoc, refreshedAccount, provider), channels };
};
