// Typed browser calls for api.passwords 1.12 vaults, sharing and invitations. Every call uses
// the same first-party session, expectedOwnerId and capability negotiation as
// the rest of the password manager; nothing is cached outside component memory.
import { passwordRequest } from './client';
import type { PasswordMetadata } from './model';
import type { PasswordGrant, PasswordGrantRole, PasswordGrantSubject, PasswordInvite, PasswordPrincipal, PasswordScope, PasswordVault, PasswordVaultDetails, PasswordVaultRole } from './vaults';

export const listPasswordEntries = (ownerId: string, scope: PasswordScope, signal?: AbortSignal, cursor?: string, query?: string) =>
  passwordRequest(ownerId, undefined, signal, cursor, query, true, scope) as Promise<{ entries: PasswordMetadata[]; nextCursor: string | null; configured: boolean }>;

/** Every vault the caller owns or can reach through a user or group grant, plus pending invitations. */
export const listPasswordVaults = (ownerId: string, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'vault-list' }, signal) as Promise<{ vaults: PasswordVault[]; sharedCount: number; invites: PasswordInvite[] }>;

/** Accepts an invitation addressed to the caller (decline with revokePasswordGrant on the same id). */
export const acceptPasswordInvite = (ownerId: string, grantId: string, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'invite-accept', grantId }, signal) as Promise<{ accepted: boolean }>;

/** Create with revision 0 and a fresh id, or update details (manager or owner) at the current revision. */
export const savePasswordVault = (ownerId: string, input: { id: string; revision: number; writeId: string; vault: PasswordVaultDetails }, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'vault-save', ...input }, signal) as Promise<{ vault: PasswordVault }>;

/** Owner only. Deletes the vault, every item in it and every grant. Re-issuing resumes an interrupted cleanup. */
export const deletePasswordVault = (ownerId: string, input: { id: string; revision: number }, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'vault-delete', ...input }, signal) as Promise<{ deleted: number }>;

/** Anyone with access can see who else has access; only managers (or the item owner) may change it. */
export const listPasswordGrants = (ownerId: string, subject: PasswordGrantSubject, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'grant-list', subject }, signal) as Promise<{ grants: PasswordGrant[]; role: PasswordVaultRole; canManage: boolean; owner: { id: string; username?: string; name?: string; avatar?: string } | null }>;

/** Adds or changes one person's or group's role. Idempotent for the same subject and principal. */
export const savePasswordGrant = (ownerId: string, input: { subject: PasswordGrantSubject; principal: PasswordPrincipal; role: PasswordGrantRole }, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'grant-save', ...input }, signal) as Promise<{ grant: PasswordGrant }>;

/** Managers can remove anyone except the owner; anyone can remove their own user grant (leave). */
export const revokePasswordGrant = (ownerId: string, grantId: string, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'grant-revoke', grantId }, signal) as Promise<{ revoked: boolean }>;

/** Moves an item to another vault (or `null` for the caller's Personal items), re-encrypting it server-side. */
export const movePasswordEntry = (ownerId: string, input: { id: string; revision: number; vaultId: string | null }, signal?: AbortSignal) =>
  passwordRequest(ownerId, { operation: 'move', ...input }, signal) as Promise<{ record: PasswordMetadata }>;
