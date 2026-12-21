import type { Binary } from 'mongodb';
import { getSessionsCollection } from '../mongodb/collections';
import { COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';

const THIRTY_DAYS_MS = 1000 * 60 * 60 * 24 * 30;

export type SessionDoc = {
  jti: string;
  userId: string;
  schemaVersion: number;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  type: 'tt.session';
  // 'deployment-link' — minted by /api/v1/deployment-links/token for another
  // Thingtime deployment to sync with; full-credential like 'service', and
  // revocable the same way
  // 'device-pairing'/'watch-pairing'/'device' — native device handshakes and the long-lived
  // credential it upgrades into, revocable the same way
  // 'file-sync-transfer' — no credential of its own; binds the exact issuing
  // browser and paired device sessions to one existing upload reservation.
  // A file-sync-photo-run can mint only exact original reservations for its current private Photos backup.
  purpose?: 'browser' | 'service' | 'app' | 'app-sandbox' | 'pat' | 'deployment-link' | 'device-pairing' | 'watch-pairing' | 'device' | 'file-sync-transfer' | 'file-sync-photo-run' | 'oauth-code' | 'chatgpt-oauth-code' | 'chatgpt-oauth-relay' | 'chatgpt-mcp' | 'chatgpt-mcp-refresh' | 'chatgpt-mcp-connection' | 'chatgpt-mcp-mutation' | 'chatgpt-mcp-mutation-chunk';
  secureVaultKey?: Binary;
  meta?: Record<string, any>;
};

export type CreateSessionOptions = {
  // A signed one-time authorization request can supply its preallocated ID so
  // repeated consent submissions collide on the existing unique jti index.
  jti?: string;
  expiresAt?: Date | null;
  purpose?: SessionDoc['purpose'];
  meta?: Record<string, any>;
	session?: any;
};

// Create a server-side session. The `jti` goes into the JWT so the token can be
// revoked by flipping/deleting this record (FUNDAMENTALS.md §5).
export const createSession = async (userId: string, options: CreateSessionOptions = {}): Promise<SessionDoc> => {
  const now = new Date();
  const session: SessionDoc = {
    jti: options.jti ?? crypto.randomUUID(),
    userId,
    schemaVersion: COLLECTION_SCHEMA_VERSIONS.sessions,
    createdAt: now,
		expiresAt: options.expiresAt === undefined ? new Date(now.getTime() + THIRTY_DAYS_MS) : options.expiresAt,
    revokedAt: null,
    type: 'tt.session',
    purpose: options.purpose ?? 'browser',
    meta: options.meta ?? {}
  };
	await (await getSessionsCollection()).insertOne(session, options.session ? { session: options.session } : undefined);
  return session;
};

// Returns the session only if it exists, isn't revoked, and hasn't expired.
export const getLiveSession = async (jti: string) => {
  const session = await (await getSessionsCollection()).findOne({ jti });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.expiresAt && new Date(session.expiresAt).getTime() < Date.now()) return null;
  return session;
};

// Revoking is the authoritative kill switch — getLiveSession checks revokedAt
// before expiry, so a revoked session is dead the moment this lands. Some
// purposes still carry expiresAt: null (personal access tokens, older service
// accounts minted before the 90-day bound, the ChatGPT MCP bridge). The
// sessions TTL index skips null, so a revoked one would otherwise sit in Mongo
// forever. Stamp a reap date only when there isn't one; a real expiry is left
// untouched. patTokens.ts does the same on its own revoke path.
export const REVOKED_SESSION_REAP_MS = 1000 * 60 * 60 * 24 * 30;

// The $set BODY, not an update document, and module-private so it can only be
// reached through the wrapped form below. $ifNull evaluates only inside an
// aggregation pipeline: handed to a plain updateOne/updateMany the driver
// stores the literal { $ifNull: [...] } sub-document into expiresAt — no error,
// no type complaint, but the field is no longer a Date, so the TTL index skips
// it and the row is stranded exactly as before the fix. Keeping this unexported
// makes that silent regression unreachable from outside this module rather than
// merely discouraged; callers get revokedSessionPipeline() and cannot get this.
const revokedSessionSet = (revokedAt: Date) => ({
  revokedAt,
  expiresAt: { $ifNull: ['$expiresAt', new Date(revokedAt.getTime() + REVOKED_SESSION_REAP_MS)] }
});

// The pipeline form — safe to hand straight to updateOne/updateMany/
// findOneAndUpdate, and to spread when a caller needs extra stages after it.
export const revokedSessionPipeline = (revokedAt: Date) => [{ $set: revokedSessionSet(revokedAt) }, { $unset: 'secureVaultKey' }];

export const revokeSession = async (jti: string) => {
  await (await getSessionsCollection()).updateOne({ jti }, revokedSessionPipeline(new Date()));
};
