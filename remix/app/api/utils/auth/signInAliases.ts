import { randomUUID } from 'node:crypto';

import { COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { getHomeThingsCollection } from '../mongodb/collections';
import { toBin } from './binary';
import { findUserById, findUserByUsername } from './users';
import { normalizeSignInAlias, signInAliasName, type PublicSignInAlias } from './signInAliasNames';

export {
	normalizeSignInAlias,
	passkeyUserNameFor,
	signInAliasName,
	SIGN_IN_ALIASES_BASE_VERSION,
	SIGN_IN_ALIASES_FEATURE,
	SIGN_IN_ALIASES_VERSION,
	USERNAME_HYPHEN_ERROR,
	usernameHasHyphen,
	type PublicSignInAlias
} from './signInAliasNames';

// Sign-in aliases: extra private sign-in names for one account. The account
// `lopu` with the alias `dev` also signs in as `lopu-dev`, so a password
// manager can keep a separate, clearly named entry per Thingtime environment.
// A hyphen always starts the alias part, which is why newly chosen usernames
// cannot contain one (older hyphenated usernames keep working: an exact
// username always wins over an alias).
//
// Everything-is-a-thing (FUNDAMENTALS §3): one protected `sign-in-alias`
// thing per alias, ownerId = the account it signs into. Aliases accumulate,
// so they are relational rows, never an array on the user. The complete
// sign-in name is globally unique through the root uniqueKeys index
// (`signInName:<name>`, BinData so the $** text index never tokenizes it);
// login resolves an alias with that single indexed lookup. Rows are written
// only by this module through the HOME things collection, like passkeys:
// identity data never follows a data-plane override. They are auth plumbing,
// stamped storageClass 'control' so they never bill or block storage
// readiness.

export const SIGN_IN_ALIAS_THINGTIME = 'sign-in-alias';
export const SIGN_IN_ALIAS_STORAGE_CLASS = 'control' as const;

export type SignInAliasFail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): SignInAliasFail => ({ ok: false, status, error });

const signInNameKey = (signInName: string) => toBin(`signInName:${signInName}`);

const iso = (value: unknown): string | null => {
	if (!value) return null;
	const date = value instanceof Date ? value : new Date(value as string);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export const signInAliasDocument = (input: { ownerId: string; alias: string; signInName: string; passkeyName: boolean; now: Date }) => ({
	shareId: randomUUID(),
	schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
	thingtime: [SIGN_IN_ALIAS_THINGTIME],
	crystal: {
		alias: input.alias,
		passkeyName: input.passkeyName,
		passkeyNameAt: input.passkeyName ? input.now.toISOString() : null,
		lastUsedAt: null
	},
	extended: null,
	ownerId: input.ownerId,
	acl: ['tt:user'],
	targetId: null,
	tags: [],
	uniqueKeys: [signInNameKey(input.signInName)],
	storageClass: SIGN_IN_ALIAS_STORAGE_CLASS,
	createdAt: input.now,
	updatedAt: input.now
});

const aliasOf = (doc: any): string => (typeof doc?.crystal?.alias === 'string' ? doc.crystal.alias : '');

// At most one alias names this account's passkeys. Two racing choices both
// land as flags; the newest choice wins, so every reader agrees.
const passkeyAliasId = (docs: any[]): string | null => {
	let chosen: any = null;
	for (const doc of docs) {
		if (doc?.crystal?.passkeyName !== true) continue;
		if (!chosen || String(doc.crystal.passkeyNameAt || '') > String(chosen.crystal.passkeyNameAt || '')) chosen = doc;
	}
	return chosen ? String(chosen.shareId) : null;
};

export const toPublicSignInAliases = (username: string, docs: any[]): PublicSignInAlias[] => {
	const passkeyId = passkeyAliasId(docs);
	return docs
		.filter((doc) => aliasOf(doc))
		.map((doc) => ({
			id: String(doc.shareId),
			alias: aliasOf(doc),
			signInName: signInAliasName(username, aliasOf(doc)),
			passkeyName: String(doc.shareId) === passkeyId,
			createdAt: iso(doc.createdAt),
			lastUsedAt: iso(doc.crystal?.lastUsedAt)
		}))
		.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.alias.localeCompare(b.alias));
};

type Owner = { id: string; username: string; accountKind?: string; temporary?: boolean };

export const signInAliasesAvailable = (owner: Owner) => owner.accountKind !== 'service' && owner.temporary !== true;

export const signInAliasDependencies = {
	things: getHomeThingsCollection,
	findUserById,
	findUserByUsername,
	now: () => new Date()
};
type Dependencies = typeof signInAliasDependencies;

const findOwnerAliasDocs = async (ownerId: string, deps: Dependencies) =>
	(await deps.things()).find({ thingtime: SIGN_IN_ALIAS_THINGTIME, ownerId: String(ownerId) } as any).toArray();

export const listSignInAliases = async (owner: Owner, deps: Dependencies = signInAliasDependencies): Promise<PublicSignInAlias[]> =>
	toPublicSignInAliases(owner.username, await findOwnerAliasDocs(owner.id, deps));

export const createSignInAlias = async (
	owner: Owner,
	rawAlias: unknown,
	deps: Dependencies = signInAliasDependencies
): Promise<SignInAliasFail | { ok: true; alias: PublicSignInAlias; aliases: PublicSignInAlias[] }> => {
	if (!signInAliasesAvailable(owner)) return fail(403, 'Sign-in aliases need a full Thingtime account');
	const alias = normalizeSignInAlias(rawAlias);
	if (!alias) return fail(400, 'Aliases use letters, numbers, dots, underscores or hyphens, and start and end with a letter or number');
	const signInName = signInAliasName(owner.username, alias);

	const existing = await findOwnerAliasDocs(owner.id, deps);
	if (existing.some((doc) => aliasOf(doc) === alias)) return fail(409, `You already sign in as ${signInName}`);
	// An exact username always wins at sign-in, so an alias that spells another
	// account's username could never work — refuse it instead of shadowing.
	if (await deps.findUserByUsername(signInName)) return fail(409, `${signInName} is already a username`);

	// The first alias names this account's passkeys, so passkeys added in this
	// environment show as e.g. lopu-dev in password managers. Change it anytime.
	const doc = signInAliasDocument({ ownerId: String(owner.id), alias, signInName, passkeyName: passkeyAliasId(existing) === null, now: deps.now() });
	try {
		await (await deps.things()).insertOne(doc as any);
	} catch (error: any) {
		if (error?.code === 11000) return fail(409, `${signInName} is already taken`);
		throw error;
	}
	const aliases = toPublicSignInAliases(owner.username, [...existing, doc]);
	return { ok: true, alias: aliases.find((entry) => entry.id === doc.shareId)!, aliases };
};

/**
 * Rename one alias in place: `lopu-dev` → `lopu-staging`. The row keeps its id,
 * creation date and passkey-name flag; the old sign-in name stops working at
 * once and the new one is claimed through the same global uniqueKeys index as
 * a new alias. The old alias is part of the filter, so two racing renames of
 * one row cannot both win.
 */
export const renameSignInAlias = async (
	owner: Owner,
	id: unknown,
	rawAlias: unknown,
	deps: Dependencies = signInAliasDependencies
): Promise<SignInAliasFail | { ok: true; alias: PublicSignInAlias; aliases: PublicSignInAlias[] }> => {
	if (!signInAliasesAvailable(owner)) return fail(403, 'Sign-in aliases need a full Thingtime account');
	if (typeof id !== 'string' || !id.trim()) return fail(400, 'id is required');
	const alias = normalizeSignInAlias(rawAlias);
	if (!alias) return fail(400, 'Aliases use letters, numbers, dots, underscores or hyphens, and start and end with a letter or number');
	const shareId = id.trim();
	const existing = await findOwnerAliasDocs(owner.id, deps);
	const target = existing.find((doc) => String(doc.shareId) === shareId);
	if (!target || !aliasOf(target)) return fail(404, 'Alias not found');
	const signInName = signInAliasName(owner.username, alias);
	const current = () => {
		const aliases = toPublicSignInAliases(owner.username, existing);
		return { ok: true as const, alias: aliases.find((entry) => entry.id === shareId)!, aliases };
	};
	if (aliasOf(target) === alias) return current();
	if (existing.some((doc) => doc !== target && aliasOf(doc) === alias)) return fail(409, `You already sign in as ${signInName}`);
	if (await deps.findUserByUsername(signInName)) return fail(409, `${signInName} is already a username`);

	const now = deps.now();
	try {
		const result = await (await deps.things()).updateOne(
			{ thingtime: SIGN_IN_ALIAS_THINGTIME, ownerId: String(owner.id), shareId, 'crystal.alias': aliasOf(target) } as any,
			// The new name has never signed in, so its last-used date starts empty.
			{ $set: { 'crystal.alias': alias, 'crystal.lastUsedAt': null, uniqueKeys: [signInNameKey(signInName)], updatedAt: now } } as any
		);
		if (!result.matchedCount) return fail(409, 'This alias changed while you were renaming it. Reload and try again.');
	} catch (error: any) {
		if (error?.code === 11000) return fail(409, `${signInName} is already taken`);
		throw error;
	}
	const aliases = await listSignInAliases(owner, deps);
	const renamed = aliases.find((entry) => entry.id === shareId);
	if (!renamed) return fail(404, 'Alias not found');
	return { ok: true, alias: renamed, aliases };
};

export const deleteSignInAlias = async (
	owner: Owner,
	id: unknown,
	deps: Dependencies = signInAliasDependencies
): Promise<SignInAliasFail | { ok: true; aliases: PublicSignInAlias[] }> => {
	if (typeof id !== 'string' || !id.trim()) return fail(400, 'id is required');
	const result = await (await deps.things()).deleteOne({ thingtime: SIGN_IN_ALIAS_THINGTIME, ownerId: String(owner.id), shareId: id.trim() } as any);
	if (!result.deletedCount) return fail(404, 'Alias not found');
	return { ok: true, aliases: await listSignInAliases(owner, deps) };
};

/** Choose which alias names this account's passkeys (null = the username). */
export const setPasskeySignInAlias = async (
	owner: Owner,
	id: unknown,
	deps: Dependencies = signInAliasDependencies
): Promise<SignInAliasFail | { ok: true; aliases: PublicSignInAlias[] }> => {
	if (id !== null && (typeof id !== 'string' || !id.trim())) return fail(400, 'id must be an alias id or null');
	const things = await deps.things();
	const ownerFilter = { thingtime: SIGN_IN_ALIAS_THINGTIME, ownerId: String(owner.id) };
	const now = deps.now();
	if (typeof id === 'string') {
		const chosen = await things.updateOne({ ...ownerFilter, shareId: id.trim() } as any, {
			$set: { 'crystal.passkeyName': true, 'crystal.passkeyNameAt': now.toISOString(), updatedAt: now }
		} as any);
		if (!chosen.matchedCount) return fail(404, 'Alias not found');
	}
	await things.updateMany(
		{ ...ownerFilter, 'crystal.passkeyName': true, ...(typeof id === 'string' ? { shareId: { $ne: id.trim() } } : {}) } as any,
		{ $set: { 'crystal.passkeyName': false, 'crystal.passkeyNameAt': null, updatedAt: now } } as any
	);
	return { ok: true, aliases: await listSignInAliases(owner, deps) };
};

/** True when a complete sign-in name already belongs to an alias. */
export const signInNameClaimedByAlias = async (name: string, deps: Dependencies = signInAliasDependencies): Promise<boolean> => {
	const normalized = name.trim().toLowerCase();
	if (!normalized.includes('-')) return false;
	return Boolean(await (await deps.things()).findOne({ thingtime: SIGN_IN_ALIAS_THINGTIME, uniqueKeys: signInNameKey(normalized) } as any, { projection: { shareId: 1 } }));
};

/**
 * Resolve `<username>-<alias>` to its account. Callers try the exact username
 * first. The stored owner and alias must still spell the requested name, so a
 * stale row can never sign into a different account.
 */
export const resolveSignInAlias = async (
	name: string,
	deps: Dependencies = signInAliasDependencies
): Promise<{ user: any; aliasId: string } | null> => {
	const normalized = name.trim().toLowerCase();
	if (!normalized.includes('-')) return null;
	const doc: any = await (await deps.things()).findOne({ thingtime: SIGN_IN_ALIAS_THINGTIME, uniqueKeys: signInNameKey(normalized) } as any);
	if (!doc || !aliasOf(doc)) return null;
	const user = await deps.findUserById(String(doc.ownerId));
	if (!user || signInAliasName(String(user.username || ''), aliasOf(doc)) !== normalized) return null;
	return { user, aliasId: String(doc.shareId) };
};

/** Best-effort last-used stamp after a verified password sign-in. */
export const recordSignInAliasUse = async (aliasId: string, deps: Dependencies = signInAliasDependencies) => {
	const now = deps.now();
	await (await deps.things()).updateOne({ thingtime: SIGN_IN_ALIAS_THINGTIME, shareId: aliasId } as any, {
		$set: { 'crystal.lastUsedAt': now.toISOString(), updatedAt: now }
	} as any);
};
