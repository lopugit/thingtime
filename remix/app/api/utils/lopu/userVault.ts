import { randomUUID } from 'node:crypto';
import { encryptUserVaultValue, decryptUserVaultValue } from '../auth/vaultKeys';
import type { VaultEnvelope } from '../auth/vaultEnvelope';
import { decryptOwnerValue, ownerVaultConfigured, type EncryptedVaultValue } from '../auth/vaultCipher';

import { normalizeUserVaultGroup, normalizeUserVaultSecret, normalizeUserVaultProvider, type PublicVaultGroup, type PublicVaultEntry } from './userVaultModel';

import { getThingsCollection, withMongoTransaction } from '../mongodb/collections';
import { projectUserVaultMetadata, USER_VAULT_SNAPSHOT_LIMIT } from './userVaultMetadata';
import { userVaultSnapshotVersion, type VaultSnapshotDocument } from './userVaultVersion';
import { createThing, deletePost, isFail, updateThing } from '../things/things';
import { ACL_OWNER } from '~/schemas/registry';
import {
	vaultText,
	LOPU_PROVIDER_TEMPLATES,
	LOPU_USER_VAULT_SCHEMA_VERSION,
	LOPU_USER_VAULT_SYSTEM_TYPE,
	normalizeLopuProviderEndpoint,
	safeVaultId,
	type LopuProviderKind
} from './userVaultCore';

const VAULT_AAD_PREFIX = 'thingtime-user-vault:v1:';

type EncryptedValue = EncryptedVaultValue | VaultEnvelope;

type StoredVaultCrystal = {
	systemType: typeof LOPU_USER_VAULT_SYSTEM_TYPE;
	schemaVersion: number;
	recordKind: 'group' | 'secret' | 'provider';
	name: string;
	groupId?: string | null;
	key?: string;
	provider?: LopuProviderKind;
	endpoint?: string;
	// the connection's own provider-native model (optional — a row without one
	// runs on its kind's first catalog model, design note §1.3 / §6.2)
	model?: string;
	encryptedValue?: EncryptedValue;
	createdAt: string;
	updatedAt: string;
};

export type { PublicVaultGroup, PublicVaultEntry } from './userVaultModel';

type StoredVaultDoc = { updatedAt?: Date; shareId: string; ownerId: string; crystal: StoredVaultCrystal };

export const userVaultConfigured = ownerVaultConfigured;
const encryptValue = (ownerId: string, id: string, value: string) =>
  encryptUserVaultValue(ownerId, id, 'secret', value);
const decryptValue = async (doc: StoredVaultDoc): Promise<string> => {
  const encrypted = doc.crystal.encryptedValue;
  if (!encrypted) throw new Error('Stored provider credential is unavailable.');
  if ('version' in encrypted) return decryptUserVaultValue(doc.ownerId, doc.shareId, 'secret', encrypted);
  const value = decryptOwnerValue(VAULT_AAD_PREFIX, doc.ownerId, doc.shareId, encrypted);
  if (!doc.updatedAt) throw new Error('Stored credential requires a new save before use.');
  const encryptedValue = await encryptValue(doc.ownerId, doc.shareId, value);
  const updated = await updateThing({ id: doc.ownerId }, doc.shareId, { crystal: { encryptedValue } },
    { expectedUpdatedAt: new Date(doc.updatedAt).toISOString() });
  if (isFail(updated)) throw new Error('Saved credential changed. Retry the request.');
  return value;
};

const publicEntry = (doc: StoredVaultDoc): PublicVaultEntry => ({
	id: doc.shareId,
	kind: doc.crystal.recordKind === 'provider' ? 'provider' : 'secret',
	name: doc.crystal.name,
	groupId: doc.crystal.groupId || null,
	...(doc.crystal.key ? { key: doc.crystal.key } : {}),
	...(doc.crystal.provider ? { provider: doc.crystal.provider } : {}),
	...(doc.crystal.endpoint ? { endpoint: doc.crystal.endpoint } : {}),
	...(doc.crystal.model ? { model: doc.crystal.model } : {}),
	hasValue: true,
	createdAt: doc.crystal.createdAt,
	updatedAt: doc.crystal.updatedAt
});

const ownVaultDoc = async (ownerId: string, id: unknown): Promise<StoredVaultDoc | null> => {
	const shareId = safeVaultId(id);
	if (!shareId) return null;
	return (await (
		await getThingsCollection()
	).findOne({ shareId, ownerId, thingtime: 'data', 'crystal.systemType': LOPU_USER_VAULT_SYSTEM_TYPE } as any)) as StoredVaultDoc | null;
};

const assertGroup = async (ownerId: string, groupId: unknown): Promise<string | null> => {
	if (groupId === undefined || groupId === null || groupId === '') return null;
	const group = await ownVaultDoc(ownerId, groupId);
	if (!group || group.crystal.recordKind !== 'group') throw new Error('Vault environment was not found.');
	return group.shareId;
};

export const revealUserVaultValue = async (ownerId: string, id: string): Promise<string | null> => {
	const doc = await ownVaultDoc(ownerId, id);
	return doc && ['secret', 'provider'].includes(doc.crystal.recordKind) && doc.crystal.encryptedValue ? decryptValue(doc) : null;
};

/** Optional device metadata read; it neither decrypts nor publishes entries. */
export const listUserVaultMetadata = async (ownerId: string) => {
 const things = await getThingsCollection();
 return withMongoTransaction(async session => {
  const cursor = things.find({ ownerId, thingtime: 'data', 'crystal.systemType': LOPU_USER_VAULT_SYSTEM_TYPE } as any, { session, maxTimeMS: 10_000 })
   .limit(USER_VAULT_SNAPSHOT_LIMIT + 1).batchSize(10);
  try { return await projectUserVaultMetadata(ownerId, cursor as any); }
  finally { await cursor.close(); }
 });
};

/** Version and selected plaintext come from exactly the same stored document.
 * Only the existing freshly verified reveal route may call this function. */
export const revealUserVaultValueVersion = async (ownerId: string, id: string) => {
 const doc = await ownVaultDoc(ownerId, id);
 if (!doc || !['secret', 'provider'].includes(doc.crystal.recordKind) || !doc.crystal.encryptedValue) return null;
 const version = userVaultSnapshotVersion(doc as unknown as VaultSnapshotDocument);
 return { version, value: decryptValue(doc) };
};

export const listUserVault = async (ownerId: string) => {
	const docs = (await (
		await getThingsCollection()
	)
		.find(
			{ ownerId, thingtime: 'data', 'crystal.systemType': LOPU_USER_VAULT_SYSTEM_TYPE } as any,
			{
				projection: {
					shareId: 1,
					ownerId: 1,
					'crystal.recordKind': 1,
					'crystal.name': 1,
					'crystal.groupId': 1,
					'crystal.key': 1,
					'crystal.provider': 1,
					'crystal.endpoint': 1,
					'crystal.model': 1,
					'crystal.createdAt': 1,
					'crystal.updatedAt': 1
				}
			}
		)
		.sort({ 'crystal.name': 1 })
		.toArray()) as unknown as StoredVaultDoc[];
	return {
		vaultConfigured: userVaultConfigured(),
		providerTemplates: LOPU_PROVIDER_TEMPLATES,
		groups: docs
			.filter((doc) => doc.crystal.recordKind === 'group')
			.map((doc): PublicVaultGroup => ({ id: doc.shareId, name: doc.crystal.name, createdAt: doc.crystal.createdAt, updatedAt: doc.crystal.updatedAt })),
		entries: docs.filter((doc) => doc.crystal.recordKind !== 'group').map(publicEntry)
	};
};

const createVaultThing = async (ownerId: string, shareId: string, crystal: StoredVaultCrystal) => {
	const result = await createThing(ownerId, { shareId, thingtime: ['data'], crystal, acl: [ACL_OWNER] }, { id: ownerId });
	if (isFail(result)) throw new Error(result.error);
	return result;
};

export const createUserVaultGroup = async (ownerId: string, input: { name?: unknown }): Promise<PublicVaultGroup> => {
	const name = vaultText(input.name);
	if (!name) throw new Error('Environment name is required.');
	const now = new Date().toISOString();
	const shareId = randomUUID();
	await createVaultThing(ownerId, shareId, {
		systemType: LOPU_USER_VAULT_SYSTEM_TYPE,
		schemaVersion: LOPU_USER_VAULT_SCHEMA_VERSION,
		recordKind: 'group',
		name,
		createdAt: now,
		updatedAt: now
	});
	return { id: shareId, name, createdAt: now, updatedAt: now };
};

const validSecretValue = (value: unknown): string | null => {
	if (typeof value !== 'string' || !value) return null;
	return value;
};

export const saveUserVaultSecret = async (
	ownerId: string,
	input: { id?: unknown; name?: unknown; key?: unknown; value?: unknown; groupId?: unknown }
): Promise<PublicVaultEntry> => {
	const name = vaultText(input.name);
	const key = vaultText(input.key);
	const value = validSecretValue(input.value);
	if (!name || !key || !value) throw new Error('Secret name, key, and a non-empty value are required.');
	const groupId = await assertGroup(ownerId, input.groupId);
	const existing = input.id ? await ownVaultDoc(ownerId, input.id) : null;
	if (input.id && (!existing || existing.crystal.recordKind !== 'secret')) throw new Error('Vault secret was not found.');
	const shareId = existing?.shareId || randomUUID();
	const now = new Date().toISOString();
	const patch: StoredVaultCrystal = {
		systemType: LOPU_USER_VAULT_SYSTEM_TYPE,
		schemaVersion: LOPU_USER_VAULT_SCHEMA_VERSION,
		recordKind: 'secret',
		name,
		key,
		groupId,
		encryptedValue: await encryptValue(ownerId, shareId, value),
		createdAt: existing?.crystal.createdAt || now,
		updatedAt: now
	};
	if (existing) {
		const result = await updateThing({ id: ownerId }, shareId, { crystal: patch }, { replaceCrystal: true });
		if (isFail(result)) throw new Error(result.error);
	} else {
		await createVaultThing(ownerId, shareId, patch);
	}
	return publicEntry({ shareId, ownerId, crystal: patch });
};

export const saveUserVaultProvider = async (
	ownerId: string,
	input: { id?: unknown; name?: unknown; provider?: unknown; endpoint?: unknown; model?: unknown; token?: unknown; groupId?: unknown }
): Promise<PublicVaultEntry> => {
	const name = vaultText(input.name);
	const provider = normalizeLopuProviderKind(input.provider);
	const endpoint = normalizeLopuProviderEndpoint(input.endpoint);
	const token = validSecretValue(input.token);
	// Only an omitted or intentionally blank field means "keep the saved token".
	// A rejected supplied value must not silently become a metadata-only update.
	if (input.token !== undefined && input.token !== '' && token === null) {
		throw new Error('Provider token is invalid. No changes were saved.');
	}
	if (!name || !provider || !endpoint) throw new Error('Provider name, type, and HTTPS endpoint are required.');
	// the model is optional (a template kind falls back to its first catalog
	// model), but when given it must be a sane provider-native id
	const modelGiven = typeof input.model === 'string' && input.model.trim() !== '';
	const model = modelGiven ? safeVaultModelId(input.model) : null;
	if (modelGiven && !model) throw new Error('Model id must contain letters, digits, . _ : / @ or -.');
	const groupId = await assertGroup(ownerId, input.groupId);
	const existing = input.id ? await ownVaultDoc(ownerId, input.id) : null;
	if (input.id && (!existing || existing.crystal.recordKind !== 'provider')) throw new Error('AI provider was not found.');
	if (!existing && !token) throw new Error('A provider token is required when creating a connection.');
 if (provider === 'anthropic-api-key') {
  // Mode changes require a fresh credential; never silently reuse an OAuth token.
  if (!token && existing?.crystal.provider !== provider) throw new Error('Supply a Console API key when changing the connection type.');
 }
	const shareId = existing?.shareId || randomUUID();
	const now = new Date().toISOString();
	const encryptedValue = token ? await encryptValue(ownerId, shareId, token) : existing?.crystal.encryptedValue;
	if (!encryptedValue) throw new Error('Provider token is required.');
	const patch: StoredVaultCrystal = {
		systemType: LOPU_USER_VAULT_SYSTEM_TYPE,
		schemaVersion: LOPU_USER_VAULT_SCHEMA_VERSION,
		recordKind: 'provider',
		name,
		provider,
		endpoint,
		...(model ? { model } : {}),
		groupId,
		encryptedValue,
		createdAt: existing?.crystal.createdAt || now,
		updatedAt: now
	};
	if (existing) {
		const result = await updateThing({ id: ownerId }, shareId, { crystal: patch }, { replaceCrystal: true });
		if (isFail(result)) throw new Error(result.error);
	} else {
		await createVaultThing(ownerId, shareId, patch);
	}
	return publicEntry({ shareId, ownerId, crystal: patch });
};

// A metadata-only move never decrypts, replaces or returns the credential.
export const createVaultEnvironmentMover = (deps = { ownVaultDoc, assertGroup, updateThing }) => async (
 ownerId: string, input: { id?: unknown; groupId?: unknown }
): Promise<PublicVaultEntry> => {
 const doc = await deps.ownVaultDoc(ownerId, input.id);
 if (!doc || !['secret', 'provider'].includes(doc.crystal.recordKind)) throw new Error('Vault entry was not found.');
 if (input.groupId === undefined) throw new Error('Choose an environment or Ungrouped.');
 const groupId = await deps.assertGroup(ownerId, input.groupId);
 const updatedAt = new Date().toISOString();
 const result = await deps.updateThing({ id: ownerId }, doc.shareId, { crystal: { groupId, updatedAt } });
 if (isFail(result)) throw new Error(result.error);
 return publicEntry({ ...doc, crystal: { ...doc.crystal, groupId, updatedAt } });
};
export const moveUserVaultEntry = createVaultEnvironmentMover();

export const deleteUserVaultRecord = async (ownerId: string, id: unknown) => {
	const doc = await ownVaultDoc(ownerId, id);
	if (!doc) throw new Error('Vault record was not found.');
	if (doc.crystal.recordKind === 'group') {
		const child = await (
			await getThingsCollection()
		).findOne({ ownerId, thingtime: 'data', 'crystal.systemType': LOPU_USER_VAULT_SYSTEM_TYPE, 'crystal.groupId': doc.shareId } as any, { projection: { shareId: 1 } });
		if (child) throw new Error('Move or delete the entries in this environment first.');
	}
	const result = await deletePost({ id: ownerId }, doc.shareId);
	if (isFail(result)) throw new Error(result.error);
};

export const getUserVaultProvider = async (ownerId: string, id: unknown) => {
	const doc = await ownVaultDoc(ownerId, id);
	if (!doc || doc.crystal.recordKind !== 'provider' || !doc.crystal.provider || !doc.crystal.endpoint) {
		throw new Error('Selected AI provider was not found.');
	}
	return {
		id: doc.shareId,
		name: doc.crystal.name,
		provider: doc.crystal.provider,
		endpoint: doc.crystal.endpoint,
		model: doc.crystal.model || null,
		token: await decryptValue(doc)
	};
};

export type ResolvedUserVaultProvider = Awaited<ReturnType<typeof getUserVaultProvider>>;

// ── read-only helpers (never load encrypted fields) ──

const VAULT_PROVIDER_LIST_PROJECTION = {
	shareId: 1,
	ownerId: 1,
	'crystal.recordKind': 1,
	'crystal.name': 1,
	'crystal.groupId': 1,
	'crystal.provider': 1,
	'crystal.endpoint': 1,
	'crystal.model': 1,
	'crystal.createdAt': 1,
	'crystal.updatedAt': 1
} as const;

// The viewer's AI provider connections as redacted metadata (the shape
// GET /api/v1/lopu/vault lists) — what the model catalog projects into
// `vaultProviders` for the chat picker.
export const listUserVaultProviders = async (ownerId: string): Promise<PublicVaultEntry[]> => {
	const docs = (await (
		await getThingsCollection()
	)
		.find({ ownerId, thingtime: 'data', 'crystal.systemType': LOPU_USER_VAULT_SYSTEM_TYPE, 'crystal.recordKind': 'provider' } as any, { projection: VAULT_PROVIDER_LIST_PROJECTION })
		.sort({ 'crystal.name': 1 })
		.toArray()) as unknown as StoredVaultDoc[];
	return docs.map(publicEntry);
};

// True when `id` names one of the viewer's own provider connections — the
// existence check a Lopu chat's stored providerId setting runs through.
export const hasUserVaultProvider = async (ownerId: string, id: unknown): Promise<boolean> => {
	const shareId = safeVaultId(id);
	if (!shareId) return false;
	const doc = await (
		await getThingsCollection()
	).findOne({ shareId, ownerId, thingtime: 'data', 'crystal.systemType': LOPU_USER_VAULT_SYSTEM_TYPE, 'crystal.recordKind': 'provider' } as any, {
		projection: { shareId: 1 }
	});
	return !!doc;
};
