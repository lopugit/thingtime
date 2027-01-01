import type { VerificationContext } from '~/passwords/verificationPolicy';
import { passwordVerification } from '../passwords/verification';
import { getAuthToken } from './authCookie';
import { createHash, randomUUID } from 'node:crypto';

import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { Binary } from 'mongodb';

import { relationshipUniqueKeys } from '../messenger/shared';
import { getHomeThingsCollection as getThingsCollection, getAuthOtpsCollection } from '../mongodb/collections';
import { COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';

import { signJwt, signPurposeToken, verifyPurposeToken } from './jwt';
import { getDeploymentDataEnvironment } from '../deployment/dataEnvironment';
import { providerNameForAaguid } from './passkeyAaguids';
import { resolvePublicOrigin } from './publicOrigin';
import { isThingtimeHost } from '~/utils/thingtimeHosts';
import { listSignInAliases, passkeyUserNameFor, signInAliasesAvailable, type PublicSignInAlias } from './signInAliases';
import { createSession } from './sessions';
import { emitLoginNotification } from '../notifications/notifications';
import { findUserById, toPublicUserWithStorage } from './users';
import type { PublicUser } from './users';
import {
	clearLoginChallengeCookie,
	clearRegistrationChallengeCookie,
	readLoginChallengeCookie,
	readRegistrationChallengeCookie,
	serializeLoginChallengeCookie,
	serializeRegistrationChallengeCookie
} from './webauthnChallenge';
import { PASSKEY_USER_VERIFICATION } from './webauthnPolicy';

// WebAuthn passkeys, everything-is-a-thing edition (FUNDAMENTALS §3):
//   • `passkey` things — one per registered credential, ownerId = the account
//     it signs into. Credential material (credentialId, COSE public key) lives
//     in the root `secure` BinData blob so the $** text index can never
//     tokenize it; the signature counter is the root number `secureCounter`
//     (numbers aren't text-indexed, and the hot per-login write stays a
//     targeted $set instead of a blob rewrite). Owner-facing metadata
//     (nickname, description, provider, dates, revocation) is crystal.
//     Credential-id uniqueness + the login-time lookup ride
//     uniqueKeys 'passkeyCredential:<id>' (BinData, like user email keys).
//   • `passkey-app-link` things — one per (passkey, app/origin) pair recording
//     where the passkey has been used; upserted per login via
//     crystal.linkKey, deduped through root uniqueKeys like every other
//     relationship family (bounded by distinct apps — never per-use growth).
// Both kinds are PROTECTED (registry.ts): a forged passkey doc would BE a
// working credential, so only this module writes them — always through the
// HOME things collection so a tt_mongo data-plane override can never capture
// or plant credentials.
//
// Ceremony parameters derive from the REQUEST origin: every *.thingtime.com
// deployment shares rpID 'thingtime.com', so a passkey registered on
// thingtime.com also works on previews/dev deployments (and vice versa) —
// matching the cross-deployment account-hints feature. The browser enforces
// that the page origin matches clientDataJSON, so a spoofed Host can't forge
// another origin's ceremony.

const RP_NAME = 'Thingtime';

const MAX_NICKNAME_CHARS = 64;
const MAX_DESCRIPTION_CHARS = 280;

export type PasskeyFail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): PasskeyFail => ({ ok: false, status, error });

export type PublicPasskeyAppLink = {
	appKey: string;
	appName: string | null;
	firstUsedAt: string | null;
	lastUsedAt: string | null;
	usageCount: number;
};

export type PublicPasskey = {
	id: string;
	nickname: string;
	description: string | null;
	providerName: string | null;
	aaguid: string | null;
	deviceType: 'singleDevice' | 'multiDevice' | null;
	backedUp: boolean;
	transports: string[];
	createdAt: string | null;
	lastUsedAt: string | null;
	lastUsedOrigin: string | null;
	revokedAt: string | null;
	linkedApps: PublicPasskeyAppLink[];
};

// ── request-derived ceremony parameters ────────────────────────────────────

// rpID is the scope a passkey binds to. All *.thingtime.com deployments share
// 'thingtime.com'; anything else (localhost, a custom domain) scopes to its
// exact hostname. Never an eTLD like vercel.app — those hosts fall through to
// their full hostname, which WebAuthn accepts. Derived from the BROWSER-facing
// origin (x-forwarded aware) — behind the Vite dev proxy request.url is the
// nitro port, which the browser's clientDataJSON would never match.
export const deriveWebAuthnParams = (request: Request): { rpID: string; origin: string } => {
	const url = resolvePublicOrigin(request);
	// A name a user owns never gets Thingtime's rpID: its server could otherwise
	// pass a visitor's real passkey on to Thingtime.
	const rpID = isThingtimeHost(url.hostname) ? 'thingtime.com' : url.hostname;
	return { rpID, origin: url.origin };
};

// ── environment-aware labels ───────────────────────────────────────────────

// Every *.thingtime.com environment shares rpID 'thingtime.com', but each
// environment keeps its own accounts and passkeys. Password managers therefore
// list production, development and preview passkeys together, so a passkey
// is saved under the account's chosen sign-in alias (`lopu-dev`) when one is
// set, and the account's display name carries the alias as well.
export type PasskeyLabel = { name: string; displayName: string };

export const passkeyLabel = (user: Pick<PublicUser, 'username' | 'displayName'>, aliases: PublicSignInAlias[]): PasskeyLabel => {
	const name = passkeyUserNameFor(user.username, aliases);
	const alias = aliases.find((entry) => entry.passkeyName)?.alias;
	const displayName = user.displayName || user.username;
	return { name, displayName: alias ? `${displayName} (${alias})` : displayName };
};

const passkeyLabelFor = async (user: PublicUser): Promise<PasskeyLabel> => {
	const aliases = signInAliasesAvailable(user) ? await listSignInAliases(user).catch(() => []) : [];
	return passkeyLabel(user, aliases);
};

// Names this environment in a refusal: the public host plus its account
// environment kind. Never a database name, URI or other deployment secret.
export const describePasskeyEnvironment = (request: Request, environment = getDeploymentDataEnvironment()): string => {
	const host = resolvePublicOrigin(request).host;
	const kind = environment?.kind === 'production' ? 'production' : environment?.kind === 'development' ? 'development' : environment?.id || null;
	return kind ? `${host} (${kind} accounts)` : host;
};

// One message for unknown, revoked and mismatched credentials so credential
// ids cannot be probed — but it names this environment, because the usual
// cause is choosing a passkey saved for a different Thingtime environment.
export const passkeyUnavailableMessage = (environment: string) =>
	`This passkey isn’t active on ${environment}. Password managers list passkeys from every Thingtime environment together, so choose the one saved for this environment, or sign in with your password and add one in Settings → Security. Sign-in aliases there can name each environment’s passkeys.`;

// ── secure blob + unique keys ──────────────────────────────────────────────

type PasskeySecure = {
	credentialId?: string; // base64url, as the browser reports it
	publicKey?: string; // base64url COSE key bytes
};

const packPasskeySecure = (payload: PasskeySecure) => new Binary(Buffer.from(JSON.stringify(payload), 'utf8'));
const unpackPasskeySecure = (value: any): PasskeySecure => {
	if (!value?.buffer) return {};
	try {
		return JSON.parse(
			Buffer.from(value.buffer, value.byteOffset || 0, value.length ?? value.byteLength).toString('utf8')
		) as PasskeySecure;
	} catch {
		return {};
	}
};

// BinData for the same reason user email/username keys are: uniqueKeys as
// plain strings would tokenize into the $** text index.
const passkeyCredentialKey = (credentialId: string) => new Binary(Buffer.from(`passkeyCredential:${credentialId}`, 'utf8'));

const passkeyLinkKey = (passkeyId: string, appKey: string) => `${passkeyId}:${appKey}`;

// ── projections ────────────────────────────────────────────────────────────

const iso = (value: any): string | null => {
	if (!value) return null;
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const toPublicPasskey = (doc: any, links: any[] = []): PublicPasskey => ({
	id: doc.shareId,
	nickname: doc.crystal?.nickname || doc.crystal?.providerName || 'Passkey',
	description: doc.crystal?.description ?? null,
	providerName: doc.crystal?.providerName ?? null,
	aaguid: doc.crystal?.aaguid ?? null,
	deviceType: doc.crystal?.deviceType === 'singleDevice' || doc.crystal?.deviceType === 'multiDevice' ? doc.crystal.deviceType : null,
	backedUp: doc.crystal?.backedUp === true,
	transports: Array.isArray(doc.crystal?.transports) ? doc.crystal.transports.filter((t: unknown) => typeof t === 'string') : [],
	createdAt: iso(doc.createdAt),
	lastUsedAt: doc.crystal?.lastUsedAt ?? null,
	lastUsedOrigin: doc.crystal?.lastUsedOrigin ?? null,
	revokedAt: doc.crystal?.revokedAt ?? null,
	linkedApps: links
		.map((link) => ({
			appKey: String(link.crystal?.appKey || ''),
			appName: link.crystal?.appName ?? null,
			firstUsedAt: link.crystal?.firstUsedAt ?? null,
			lastUsedAt: link.crystal?.lastUsedAt ?? null,
			usageCount: Number(link.crystal?.usageCount) || 0
		}))
		.filter((link) => link.appKey)
		.sort((a, b) => (b.lastUsedAt || '').localeCompare(a.lastUsedAt || ''))
});

const boundedTrimmed = (value: unknown, max: number): string | null => {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
};

// ── doc lookups ────────────────────────────────────────────────────────────

const findPasskeyDocsForUser = async (userId: string): Promise<any[]> => {
	const things = await getThingsCollection();
	return things
		.find({ thingtime: 'passkey', ownerId: String(userId) } as any)
		.sort({ createdAt: -1 })
		.toArray();
};

const findPasskeyByCredentialId = async (credentialId: string): Promise<any | null> => {
	const things = await getThingsCollection();
	return things.findOne({ thingtime: 'passkey', uniqueKeys: passkeyCredentialKey(credentialId) } as any);
};

const findOwnedPasskey = async (userId: string, passkeyId: string): Promise<any | null> => {
	if (typeof passkeyId !== 'string' || !passkeyId.trim()) return null;
	const things = await getThingsCollection();
	return things.findOne({ thingtime: 'passkey', shareId: passkeyId.trim(), ownerId: String(userId) } as any);
};

// ── list / manage ──────────────────────────────────────────────────────────

// One query per kind (FUNDAMENTALS §3): passkeys + all their app links, links
// grouped in memory onto their passkey.
export const listPasskeys = async (userId: string): Promise<PublicPasskey[]> => {
	const things = await getThingsCollection();
	const [docs, links] = await Promise.all([
		findPasskeyDocsForUser(userId),
		things.find({ thingtime: 'passkey-app-link', ownerId: String(userId) } as any).toArray()
	]);
	const linksByPasskey = new Map<string, any[]>();
	for (const link of links) {
		const key = String(link.targetId || '');
		if (!linksByPasskey.has(key)) linksByPasskey.set(key, []);
		linksByPasskey.get(key)!.push(link);
	}
	return docs.map((doc) => toPublicPasskey(doc, linksByPasskey.get(doc.shareId) || []));
};

export type PasskeyUpdateInput = { nickname?: unknown; description?: unknown };

export const updatePasskey = async (
	userId: string,
	passkeyId: string,
	input: PasskeyUpdateInput
): Promise<PasskeyFail | { ok: true; passkey: PublicPasskey }> => {
	const doc = await findOwnedPasskey(userId, passkeyId);
	if (!doc) return fail(404, 'Passkey not found');

	const sets: Record<string, unknown> = { updatedAt: new Date() };
	if (input.nickname !== undefined) {
		const nickname = boundedTrimmed(input.nickname, MAX_NICKNAME_CHARS);
		if (!nickname) return fail(400, 'Nickname cannot be empty');
		sets['crystal.nickname'] = nickname;
	}
	if (input.description !== undefined) {
		// empty string clears the description
		sets['crystal.description'] = boundedTrimmed(input.description, MAX_DESCRIPTION_CHARS);
	}

	const things = await getThingsCollection();
	await things.updateOne({ shareId: doc.shareId, thingtime: 'passkey', ownerId: String(userId) } as any, { $set: sets } as any);
	const updated = await findOwnedPasskey(userId, passkeyId);
	return { ok: true, passkey: toPublicPasskey(updated || doc) };
};

// Revocation is immediate and permanent for the credential: login-time lookup
// rejects revoked docs before any signature check. The record stays for the
// owner's audit trail until they delete it.
export const revokePasskey = async (userId: string, passkeyId: string): Promise<PasskeyFail | { ok: true; passkey: PublicPasskey }> => {
	const doc = await findOwnedPasskey(userId, passkeyId);
	if (!doc) return fail(404, 'Passkey not found');
	if (doc.crystal?.revokedAt) return fail(409, 'This passkey is already revoked');

	const things = await getThingsCollection();
	await things.updateOne(
		{ shareId: doc.shareId, thingtime: 'passkey', ownerId: String(userId) } as any,
		{ $set: { 'crystal.revokedAt': new Date().toISOString(), updatedAt: new Date() } } as any
	);
	const updated = await findOwnedPasskey(userId, passkeyId);
	return { ok: true, passkey: toPublicPasskey(updated || doc) };
};

// Deleting requires prior revocation (two deliberate steps between "working
// credential" and "gone"), and deletes the passkey's app links with it.
export const deletePasskey = async (userId: string, passkeyId: string): Promise<PasskeyFail | { ok: true }> => {
	const doc = await findOwnedPasskey(userId, passkeyId);
	if (!doc) return fail(404, 'Passkey not found');
	if (!doc.crystal?.revokedAt) return fail(409, 'Revoke this passkey before deleting it');

	const things = await getThingsCollection();
	await things.deleteOne({ shareId: doc.shareId, thingtime: 'passkey', ownerId: String(userId) } as any);
	await things.deleteMany({ thingtime: 'passkey-app-link', targetId: doc.shareId, ownerId: String(userId) } as any);
	return { ok: true };
};

// Atomic spent markers share the existing authOtps unique challenge index and
// TTL. Clearing a browser cookie alone does not prevent replaying a saved
// cookie/assertion, especially with synced passkeys whose counter stays zero.
const consumePasskeyChallenge = async (kind: 'reg' | 'auth' | 'vault', challenge: string): Promise<boolean> => {
	const collection = await getAuthOtpsCollection();
	try {
		await collection.insertOne({
			challenge: `webauthn:${kind}:${createHash('sha256').update(challenge).digest('hex')}`,
			purpose: `webauthn-${kind}-consumed`, expiresAt: new Date(Date.now() + 10 * 60 * 1000)
		});
		return true;
	} catch (error: any) {
		if (error?.code === 11000) return false;
		throw error;
	}
};

// ── registration ceremony ──────────────────────────────────────────────────

// A separate, single-use ceremony: a login assertion can never reveal a vault
// value. Bind the signed challenge to the current session, origin and one item.
export const startVaultPasskeyVerification = async (request: Request, userId: string, binding: string) => {
	const { rpID, origin } = deriveWebAuthnParams(request);
	const docs = await findPasskeyDocsForUser(userId);
	const allowCredentials = docs.filter((doc) => !doc.crystal?.revokedAt).flatMap((doc) => {
		const secure = unpackPasskeySecure(doc.secure);
		return secure.credentialId && secure.publicKey ? [{ id: secure.credentialId }] : [];
	});
	if (!allowCredentials.length) return fail(409, 'No active passkey for this account. Use your current password.');
	const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials });
	const ticket = await signPurposeToken('vault-reveal', { challenge: options.challenge, rpID, origin, userId, binding }, '2m');
	return { ok: true as const, options, ticket };
};

const vaultPasskeyDependencies = {
	find: findPasskeyByCredentialId,
	verify: verifyAuthenticationResponse,
	consume: consumePasskeyChallenge,
	update: async (doc: any, userId: string, counter: number) => (await getThingsCollection()).updateOne(
		{ shareId: doc.shareId, thingtime: 'passkey', ownerId: userId, 'crystal.revokedAt': null } as any,
		{ $max: { secureCounter: counter }, $set: { 'crystal.lastUsedAt': new Date().toISOString(), updatedAt: new Date() } } as any
	)
};
export const finishVaultPasskeyVerification = async (
	request: Request, userId: string, binding: string, ticket: string, response: AuthenticationResponseJSON,
	deps = vaultPasskeyDependencies
): Promise<boolean> => {
	const challenge = await verifyPurposeToken(ticket, 'vault-reveal');
	const { rpID, origin } = deriveWebAuthnParams(request);
	if (!challenge || challenge.userId !== userId || challenge.binding !== binding || challenge.origin !== origin || challenge.rpID !== rpID || typeof challenge.challenge !== 'string') return false;
	const credentialId = response?.id;
	if (typeof credentialId !== 'string' || credentialId.length > 2048) return false;
	const doc = await deps.find(credentialId);
	if (!doc || String(doc.ownerId) !== userId || doc.crystal?.revokedAt) return false;
	const secure = unpackPasskeySecure(doc.secure);
	if (!secure.publicKey || secure.credentialId !== credentialId) return false;
	const handle = response?.response?.userHandle;
	if (handle && Buffer.from(handle, 'base64url').toString('utf8') !== userId) return false;
	let verified: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
	try {
		verified = await deps.verify({ response, expectedChallenge: challenge.challenge, expectedOrigin: origin, expectedRPID: rpID,
			credential: { id: credentialId, publicKey: new Uint8Array(Buffer.from(secure.publicKey, 'base64url')), counter: doc.secureCounter || 0 }, requireUserVerification: true });
	} catch { return false; }
	if (!verified.verified || !await deps.consume('vault', challenge.challenge)) return false;
	const result = await deps.update(doc, userId, verified.authenticationInfo.newCounter);
	return result.matchedCount === 1;
};

export const startPasskeyRegistration = async (
	user: PublicUser,
	request: Request,
  verification?: {requestId:string;context:VerificationContext}
): Promise<PasskeyFail | { ok: true; options: Awaited<ReturnType<typeof generateRegistrationOptions>>; setCookies: string[] }> => {
	const existing = await findPasskeyDocsForUser(user.id);

	const { rpID, origin } = deriveWebAuthnParams(request);
	// Exclude every current credential (revoked included) so the platform sheet
	// refuses to double-register the same authenticator; deleting a passkey
	// frees its authenticator for re-registration.
	const excludeCredentials = existing
		.map((doc) => {
			const secure = unpackPasskeySecure(doc.secure);
			return secure.credentialId
				? {
						id: secure.credentialId,
						transports: (Array.isArray(doc.crystal?.transports) ? doc.crystal.transports : []) as any
					}
				: null;
		})
		.filter((entry): entry is { id: string; transports: any } => entry !== null);

	// residentKey 'required' → every Thingtime passkey is discoverable, which
	// is what makes usernameless login + the browser's conditional-UI autofill
	// (iCloud Keychain / 1Password popups) work everywhere.
	const label = await passkeyLabelFor(user);
	const options = await generateRegistrationOptions({
		rpName: RP_NAME,
		rpID,
		userID: new TextEncoder().encode(String(user.id)),
		userName: label.name,
		userDisplayName: label.displayName,
		attestationType: 'none',
		excludeCredentials,
		authenticatorSelection: { residentKey: 'required', userVerification: PASSKEY_USER_VERIFICATION }
	});

	return { ok: true, options, setCookies: await serializeRegistrationChallengeCookie({ challenge: options.challenge, userId: String(user.id), rpID, origin, ...(verification ? {passwordVerification:verification} : {}) }, request) };
};

export type FinishPasskeyRegistrationInput = {
	user: PublicUser;
	request: Request;
	response: RegistrationResponseJSON;
	nickname?: unknown;
	description?: unknown;
};

export const finishPasskeyRegistration = async ({
	user,
	request,
	response,
	nickname,
	description
}: FinishPasskeyRegistrationInput): Promise<PasskeyFail | { ok: true; passkey: PublicPasskey; setCookies: string[] }> => {
	const challenge = await readRegistrationChallengeCookie(request, response);
	if (!challenge || challenge.userId !== String(user.id)) {
		return fail(400, 'This passkey setup expired — start again');
	}

	const { rpID, origin } = deriveWebAuthnParams(request);
	if (challenge.rpID !== rpID || (challenge.origin && challenge.origin !== origin)) return fail(400, 'This passkey setup expired — start again');

	let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
	try {
		verification = await verifyRegistrationResponse({
			response,
			expectedChallenge: challenge.challenge,
			expectedOrigin: origin,
			expectedRPID: rpID,
			requireUserVerification: true
		});
	} catch {
		return fail(400, 'The passkey could not be verified — try again');
	}
	if (!verification.verified || !verification.registrationInfo) {
		return fail(400, 'The passkey could not be verified — try again');
	}

	if (challenge.passwordVerification) {
    const token = await getAuthToken(request);
    if (!token) return fail(401, 'Your session ended.');
    try {
      const who = await passwordVerification.identity(user.id, origin, token);
      await passwordVerification.require(request, who, challenge.passwordVerification.context, challenge.passwordVerification.requestId);
    } catch { return fail(403, 'Your password confirmation ended. Start passkey setup again.'); }
  }
	if (!await consumePasskeyChallenge('reg', challenge.challenge)) return fail(400, 'This passkey setup expired — start again');

	const info = verification.registrationInfo;
	const credential = info.credential;
	const providerName = providerNameForAaguid(info.aaguid);
	const now = new Date();

	const doc = passkeyCredentialDocument({
		ownerId: String(user.id),
		crystal: {
			nickname: boundedTrimmed(nickname, MAX_NICKNAME_CHARS) || providerName || 'Passkey',
			description: boundedTrimmed(description, MAX_DESCRIPTION_CHARS),
			providerName,
			aaguid: info.aaguid || null,
			deviceType: info.credentialDeviceType,
			backedUp: info.credentialBackedUp,
			transports: Array.isArray(credential.transports) ? credential.transports : [],
			lastUsedAt: null,
			lastUsedOrigin: null,
			revokedAt: null
		},
		secure: packPasskeySecure({
			credentialId: credential.id,
			publicKey: Buffer.from(credential.publicKey).toString('base64url')
		}),
		secureCounter: credential.counter,
		uniqueKeys: [passkeyCredentialKey(credential.id)],
		now
	});

	const things = await getThingsCollection();
	try {
		if (challenge.passwordVerification) {
      const token=await getAuthToken(request);
      if(!token)return fail(401,'Your session ended.');
      const who=await passwordVerification.identity(user.id,origin,token);
      await passwordVerification.commitAccountRegistration(request,who,challenge.passwordVerification.context,challenge.passwordVerification.requestId,session=>things.insertOne(doc as any,{session}));
    } else await things.insertOne(doc as any);
	} catch (err: any) {
		// Approval failures are closed, not raw credential-bearing errors.
    if(err?.status===401||err?.status===403||err?.status===409)return fail(err.status,'Your password confirmation ended. Start passkey setup again.');
		// the multikey unique index caught a duplicate credential id
		if (err?.code === 11000) return fail(409, 'This passkey is already registered');
		throw err;
	}

	return { ok: true, passkey: toPublicPasskey(doc), setCookies: [await clearRegistrationChallengeCookie(challenge)] };
};

// ── login ceremony ─────────────────────────────────────────────────────────

export const startPasskeyLogin = async (
	request: Request
): Promise<{ ok: true; options: Awaited<ReturnType<typeof generateAuthenticationOptions>>; setCookies: string[] }> => {
	const { rpID, origin } = deriveWebAuthnParams(request);
	// Empty allowCredentials: discoverable credentials only. The authenticator
	// lists whatever passkeys it holds for this rpID — no username needed, no
	// account enumeration surface.
	const options = await generateAuthenticationOptions({ rpID, userVerification: PASSKEY_USER_VERIFICATION, allowCredentials: [] });
	return { ok: true, options, setCookies: await serializeLoginChallengeCookie({ challenge: options.challenge, rpID, origin }, request) };
};

export type PasskeyLoginResult =
	| PasskeyFail
	| { ok: true; user: PublicUser; jwt: string; jti: string; passkeyId: string; setCookies: string[] };

export type FinishPasskeyLoginInput = {
	request: Request;
	response: AuthenticationResponseJSON;
	// Optional SSO/app context recorded onto the passkey's linked apps.
	appContext?: { clientId: string; appName: string | null } | null;
};

export const finishPasskeyLogin = async ({ request, response, appContext }: FinishPasskeyLoginInput): Promise<PasskeyLoginResult> => {
	const challenge = await readLoginChallengeCookie(request, response);
	if (!challenge) return fail(400, 'This login attempt expired — try again');

	const { rpID, origin } = deriveWebAuthnParams(request);
	if (challenge.rpID !== rpID || (challenge.origin && challenge.origin !== origin)) return fail(400, 'This login attempt expired — try again');

	const credentialId = typeof response?.id === 'string' ? response.id : '';
	if (!credentialId) return fail(400, 'Malformed passkey response');

	// Generic error for unknown/revoked so credential ids can't be probed.
	const unavailable = () => fail(401, passkeyUnavailableMessage(describePasskeyEnvironment(request)));
	const doc = await findPasskeyByCredentialId(credentialId);
	if (!doc) return unavailable();
	if (doc.crystal?.revokedAt) return unavailable();

	const secure = unpackPasskeySecure(doc.secure);
	if (!secure.publicKey || secure.credentialId !== credentialId) return unavailable();

	// Discoverable credentials report the userHandle they were minted with;
	// when present it must match the doc's owner (defense-in-depth against a
	// mixed-up credential row).
	const userHandle = response?.response?.userHandle;
	if (typeof userHandle === 'string' && userHandle) {
		const decoded = Buffer.from(userHandle, 'base64url').toString('utf8');
		if (decoded !== String(doc.ownerId)) return unavailable();
	}

	const user = await findUserById(String(doc.ownerId));
	if (!user) return unavailable();

	let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
	try {
		verification = await verifyAuthenticationResponse({
			response,
			expectedChallenge: challenge.challenge,
			expectedOrigin: origin,
			expectedRPID: rpID,
			credential: {
				id: credentialId,
				publicKey: new Uint8Array(Buffer.from(secure.publicKey, 'base64url')),
				counter: typeof doc.secureCounter === 'number' ? doc.secureCounter : 0,
				transports: Array.isArray(doc.crystal?.transports) ? doc.crystal.transports : undefined
			},
			requireUserVerification: true
		});
	} catch {
		return fail(401, 'The passkey could not be verified — try again');
	}
	if (!verification.verified) return fail(401, 'The passkey could not be verified — try again');
	if (!await consumePasskeyChallenge('auth', challenge.challenge)) return fail(400, 'This login attempt expired — try again');

	const nowIso = new Date().toISOString();
	const things = await getThingsCollection();
	await things.updateOne({ shareId: doc.shareId, thingtime: 'passkey' } as any, {
		$set: {
			secureCounter: verification.authenticationInfo.newCounter,
			'crystal.lastUsedAt': nowIso,
			'crystal.lastUsedOrigin': origin,
			updatedAt: new Date()
		}
	} as any);

	// Record where this passkey just authenticated (origin always; app when the
	// login rode an SSO/app flow). Best-effort — a link hiccup must not fail a
	// verified login.
	await recordPasskeyAppLinks(doc, origin, appContext ?? null).catch(() => {});

	// A passkey is possession + user verification on the authenticator, so it
	// deliberately bypasses email-OTP 2FA (industry standard: the passkey IS
	// the second factor). Session purpose stays 'browser' so every session
	// surface (roster, revocation, resolveSessionUser) treats it identically.
	const session = await createSession(String(user._id), { meta: { method: 'passkey', passkeyId: doc.shareId } });
	const jwt = await signJwt({ sub: String(user._id), jti: session.jti });
	await emitLoginNotification(String(user._id));

	return {
		ok: true,
		user: await toPublicUserWithStorage(user),
		jwt,
		jti: session.jti,
		passkeyId: doc.shareId,
		setCookies: [await clearLoginChallengeCookie(challenge)]
	};
};

// ── app links ──────────────────────────────────────────────────────────────

// Passkeys and their per-app usage links are authentication plumbing minted
// only by this module's dedicated ceremonies, never generic user CRUD. They
// carry the server-owned control stamp so they never count against an
// account's storage or hold back release readiness: an unstamped link row from
// one passkey login turned production storage accounting `migration-required`
// on 2026-12-06 and failed every pull request's release gate.
export const PASSKEY_STORAGE_CLASS = 'control' as const;

export const passkeyCredentialDocument = (input: {
	ownerId: string;
	crystal: Record<string, unknown>;
	secure: unknown;
	secureCounter: number;
	uniqueKeys: unknown[];
	now: Date;
}) => ({
	shareId: randomUUID(),
	schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
	thingtime: ['passkey'],
	crystal: input.crystal,
	extended: null,
	ownerId: input.ownerId,
	acl: ['tt:user'],
	targetId: null,
	tags: [],
	secure: input.secure,
	secureCounter: input.secureCounter,
	uniqueKeys: input.uniqueKeys,
	storageClass: PASSKEY_STORAGE_CLASS,
	createdAt: input.now,
	updatedAt: input.now
});

export const passkeyAppLinkDocument = (input: {
	passkeyDoc: { shareId: string; ownerId: unknown };
	linkKey: string;
	appKey: string;
	appName: string | null;
	uniqueKeys: unknown[] | null | undefined;
	now: Date;
}) => {
	const nowIso = input.now.toISOString();
	return {
		shareId: randomUUID(),
		schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
		thingtime: ['passkey-app-link'],
		crystal: {
			linkKey: input.linkKey,
			appKey: input.appKey,
			appName: input.appName,
			firstUsedAt: nowIso,
			lastUsedAt: nowIso,
			usageCount: 1
		},
		...(input.uniqueKeys ? { uniqueKeys: input.uniqueKeys } : {}),
		extended: null,
		ownerId: String(input.passkeyDoc.ownerId),
		acl: ['tt:user'],
		targetId: input.passkeyDoc.shareId,
		tags: [],
		storageClass: PASSKEY_STORAGE_CLASS,
		createdAt: input.now,
		updatedAt: input.now
	};
};

const upsertPasskeyAppLink = async (passkeyDoc: any, appKey: string, appName: string | null) => {
	const things = await getThingsCollection();
	const linkKey = passkeyLinkKey(passkeyDoc.shareId, appKey);
	const nowIso = new Date().toISOString();
	const now = new Date();

	// Dedupe AND lookup ride the server-only root uniqueKeys namespace (the
	// relationship convention in messenger/shared.ts) — never the
	// user-writable crystal path, which a free-form data thing could squat.
	// Stamped through the shared helper so this writer can't drift from the
	// family, and matched on the same value so the read is served by the
	// uniqueKeys index — this kind needs no crystal-path index of its own.
	const uniqueKeys = relationshipUniqueKeys('passkey-app-link', { linkKey });

	const updateExisting = () =>
		things.updateOne(
			// legacy rows (written before the retirement) carry no stamp, so the
			// crystal path stays in the filter as a fallback until the backfill
			// migration stamps them
			{
				thingtime: 'passkey-app-link',
				...(uniqueKeys ? { $or: [{ uniqueKeys: uniqueKeys[0] }, { 'crystal.linkKey': linkKey }] } : { 'crystal.linkKey': linkKey })
			} as any,
			{
				$set: { 'crystal.lastUsedAt': nowIso, ...(appName ? { 'crystal.appName': appName } : {}), updatedAt: now },
				$inc: { 'crystal.usageCount': 1 }
			} as any
		);

	const updated = await updateExisting();
	if (updated.matchedCount > 0) return;

	try {
		await things.insertOne(
			passkeyAppLinkDocument({ passkeyDoc, linkKey, appKey, appName, uniqueKeys, now }) as any
		);
	} catch (err: any) {
		// a concurrent login inserted the link first — fold this use into it
		if (err?.code === 11000) {
			await updateExisting();
			return;
		}
		throw err;
	}
};

const recordPasskeyAppLinks = async (
	passkeyDoc: any,
	origin: string,
	appContext: { clientId: string; appName: string | null } | null
) => {
	let originHost = origin;
	try {
		originHost = new URL(origin).host;
	} catch {
		// keep the raw origin as the display name
	}
	await upsertPasskeyAppLink(passkeyDoc, `origin:${origin}`, originHost);
	if (appContext && typeof appContext.clientId === 'string' && appContext.clientId.startsWith('ttapp_')) {
		await upsertPasskeyAppLink(passkeyDoc, `app:${appContext.clientId}`, appContext.appName);
	}
};
