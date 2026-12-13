// Shared vault and sharing contract for api.passwords 1.11. Server and client
// import the same role rules so the UI never offers an action the API refuses.
import { validPasswordId } from './model';

export const PASSWORD_VAULTS_VERSION = '1.12.0';
export const PASSWORD_VAULT_KIND = 'password-vault';
export const PASSWORD_GRANT_KIND = 'password-grant';

/** Vault roles, strongest first. `owner` is implicit for the vault creator and never granted. */
export const PASSWORD_VAULT_ROLES = ['owner', 'manager', 'editor', 'viewer'] as const;
export const PASSWORD_GRANTABLE_VAULT_ROLES = ['manager', 'editor', 'viewer'] as const;
/** Individually shared items only distinguish read and write access. */
export const PASSWORD_ENTRY_GRANT_ROLES = ['editor', 'viewer'] as const;
export type PasswordVaultRole = typeof PASSWORD_VAULT_ROLES[number];
export type PasswordGrantRole = typeof PASSWORD_GRANTABLE_VAULT_ROLES[number];
export type PasswordAccessRole = PasswordVaultRole;

export const PASSWORD_ROLE_LABELS: Record<PasswordVaultRole, string> = { owner: 'Owner', manager: 'Manager', editor: 'Can edit', viewer: 'Can view' };
export const PASSWORD_ROLE_DESCRIPTIONS: Record<PasswordVaultRole, string> = {
  owner: 'Created the vault. Can delete it and manage everything.',
  manager: 'Can manage people, vault details and every item.',
  editor: 'Can add, edit, move and delete items.',
  viewer: 'Can view, copy and autofill items.'
};
const RANK: Record<PasswordVaultRole, number> = { owner: 4, manager: 3, editor: 2, viewer: 1 };
export const passwordRoleRank = (role: PasswordVaultRole | null | undefined) => (role ? RANK[role] ?? 0 : 0);
export const strongestPasswordRole = (...roles: (PasswordVaultRole | null | undefined)[]): PasswordVaultRole | null =>
  roles.reduce<PasswordVaultRole | null>((best, role) => (passwordRoleRank(role) > passwordRoleRank(best) ? role! : best), null);
export const canEditPasswordItems = (role: PasswordVaultRole | null | undefined) => passwordRoleRank(role) >= RANK.editor;
export const canManagePasswordAccess = (role: PasswordVaultRole | null | undefined) => passwordRoleRank(role) >= RANK.manager;
export const isPasswordVaultRole = (value: unknown): value is PasswordVaultRole => typeof value === 'string' && (PASSWORD_VAULT_ROLES as readonly string[]).includes(value);

/** `personal` = the caller's own unshared-vault items (the pre-1.11 default),
 * `shared` = items individually shared with the caller, `all` = everything readable,
 * or an exact vault id. */
export type PasswordScope = 'personal' | 'shared' | 'all' | string;
export const validPasswordScope = (value: unknown): value is PasswordScope =>
  value === 'personal' || value === 'shared' || value === 'all' || validPasswordId(value);

export const PASSWORD_VAULT_COLORS = ['blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'purple', 'slate'] as const;
export type PasswordVaultColor = typeof PASSWORD_VAULT_COLORS[number];
export type PasswordVaultDetails = { name: string; description: string; icon: string; color: PasswordVaultColor };
export const DEFAULT_PASSWORD_VAULT_ICON = '🔐';

export type PasswordPerson = { id: string; username?: string; name?: string; avatar?: string };
export type PasswordVault = PasswordVaultDetails & {
  id: string;
  ownerId: string;
  owner: PasswordPerson | null;
  /** The caller's effective role in this vault. */
  role: PasswordVaultRole;
  /** People and groups with explicit access, excluding the implicit owner. */
  grantCount: number;
  itemCount: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
export type PasswordGrantSubject = { type: 'vault' | 'entry'; id: string };
export type PasswordPrincipal = { type: 'user' | 'group'; id: string };
export type PasswordGrant = {
  id: string;
  subject: PasswordGrantSubject;
  principal: PasswordPrincipal & { name: string; username?: string; avatar?: string; memberCount?: number };
  role: PasswordGrantRole;
  /** A person who has not accepted yet. Pending grants open nothing. */
  pending?: boolean;
  createdAt: string;
};
/** An invitation addressed to the caller (api.passwords 1.12). */
export type PasswordInvite = {
  /** The pending grant's id: accept with invite-accept, decline with grant-revoke. */
  id: string;
  subject: PasswordGrantSubject;
  /** The vault name or item title. */
  name: string;
  icon?: string;
  color?: string;
  role: PasswordGrantRole;
  from: PasswordPerson;
  createdAt: string;
};

/** Vault names, descriptions and icons are private plaintext metadata, like entry titles. */
export function validatePasswordVaultDetails(value: unknown): PasswordVaultDetails {
  const input = value as Partial<PasswordVaultDetails> | null;
  if (!input || typeof input !== 'object' || typeof input.name !== 'string' || !input.name.trim()) throw new Error('Give the vault a name.');
  if (input.description !== undefined && typeof input.description !== 'string') throw new Error('Invalid vault description.');
  if (input.icon !== undefined && (typeof input.icon !== 'string' || [...input.icon.trim()].length > 8)) throw new Error('Choose an emoji for the vault icon.');
  if (input.color !== undefined && !(PASSWORD_VAULT_COLORS as readonly string[]).includes(input.color as string)) throw new Error('Choose a vault colour.');
  return {
    name: input.name.trim(),
    description: (input.description ?? '').trim(),
    icon: input.icon?.trim() || DEFAULT_PASSWORD_VAULT_ICON,
    color: (input.color as PasswordVaultColor) ?? 'blue'
  };
}
export function validatePasswordGrantSubject(value: unknown): PasswordGrantSubject {
  const input = value as PasswordGrantSubject | null;
  if (!input || (input.type !== 'vault' && input.type !== 'entry') || !validPasswordId(input.id)) throw new Error('Choose a vault or saved item to share.');
  return { type: input.type, id: input.id };
}
const validAccountId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
export function validatePasswordPrincipal(value: unknown): PasswordPrincipal {
  const input = value as PasswordPrincipal | null;
  if (!input || (input.type !== 'user' && input.type !== 'group') || !validAccountId(input.id)) throw new Error('Choose a person or group.');
  return { type: input.type, id: input.id };
}
export function validatePasswordGrantRole(subject: PasswordGrantSubject, value: unknown): PasswordGrantRole {
  const allowed: readonly string[] = subject.type === 'vault' ? PASSWORD_GRANTABLE_VAULT_ROLES : PASSWORD_ENTRY_GRANT_ROLES;
  if (typeof value !== 'string' || !allowed.includes(value)) throw new Error(subject.type === 'vault' ? 'Choose Manager, Can edit or Can view.' : 'Choose Can edit or Can view.');
  return value as PasswordGrantRole;
}
