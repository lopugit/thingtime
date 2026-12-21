import { randomUUID } from 'node:crypto';

import { createEmailVerification } from './emailVerifications';
import { sendVerificationEmail } from './email';
import { characterIdentity } from './characterCore';
import { serviceAccountAuthenticationAllowed } from './getCurrentUser';
import { signJwt, verifyJwt } from './jwt';
import { verifyPassword } from './passwords';
import { createUserAccount } from './registerUser';
import { createSession, getLiveSession, revokeSession } from './sessions';
import { serviceAccountExpiresAt, serviceAccountExpiresIn } from './serviceAccountLifetime';
import type { CreateUserAccountResult } from './registerUser';
import type { PublicUser } from './users';
import { findUserByUsername } from './users';

export const DEFAULT_SERVICE_STORAGE_ALLOWANCE_BYTES = 5 * 1024 * 1024 * 1024;
export const SERVICE_EMAIL_VERIFICATION_GRACE_MS = 1000 * 60 * 60 * 24 * 7;

export type ProvisionServiceAccountInput = {
  username?: string;
  serviceName?: string;
  email: string;
  displayName?: string | null;
  password?: string;
  meta?: Record<string, any>;
  origin?: string;
};

export type ProvisionServiceAccountResult =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      user: PublicUser;
      accessToken: string;
      tokenType: 'Bearer';
      expiresAt: string;
      verificationRequiredBy: string;
      verificationLink: string;
      storageAllowanceBytes: number;
      sessionJti: string;
    };

const slugifyUsername = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

const generatedServicePassword = () => `${randomUUID()}-${randomUUID()}`;

const issueServiceCredential = async (userId: string, serviceName: string) => {
  const expiresAt = serviceAccountExpiresAt();
  const session = await createSession(userId, {
    expiresAt,
    purpose: 'service',
    meta: {
      serviceName,
      tokenExpiry: '90d'
    }
  });
  const accessToken = await signJwt({
    sub: userId,
    jti: session.jti,
    expiresIn: serviceAccountExpiresIn(expiresAt)
  });
  return { accessToken, expiresAt: expiresAt.toISOString(), sessionJti: session.jti };
};

export const provisionServiceAccount = async (input: ProvisionServiceAccountInput): Promise<ProvisionServiceAccountResult> => {
  const username = slugifyUsername(input.username || input.serviceName || '');
  if (!username) return { ok: false, status: 400, error: 'username or serviceName is required' };

  const serviceName = (input.serviceName || input.displayName || username).trim();
  const now = new Date();
  const verificationRequiredBy = new Date(now.getTime() + SERVICE_EMAIL_VERIFICATION_GRACE_MS);
  const meta = {
    ...(input.meta ?? {}),
    accountKind: 'service',
    serviceName,
    provisionedVia: 'api',
    tokenExpiry: '90d',
    emailVerificationGraceDays: 7
  };

  const created: CreateUserAccountResult = await createUserAccount({
    username,
    password: input.password || generatedServicePassword(),
    email: input.email,
    displayName: input.displayName ?? serviceName,
    emailVerified: false,
    accountKind: 'service',
    emailVerificationRequiredBy: verificationRequiredBy,
    storageAllowanceBytes: DEFAULT_SERVICE_STORAGE_ALLOWANCE_BYTES,
    meta
  });

  if (created.ok === false) return created;

  const credential = await issueServiceCredential(String(created.user._id), serviceName);
  const origin = input.origin || process.env.APP_URL || 'http://localhost:9999';
  const verification = await createEmailVerification({
    userId: String(created.user._id),
    email: created.user.email,
    expiresInMs: SERVICE_EMAIL_VERIFICATION_GRACE_MS
  });
  const verificationLink = `${origin}/api/v1/auth/verify-email?token=${verification.token}`;
  // Fire-and-forget so a send failure can't fail provisioning of an
  // already-created service account (the caller gets the link + token back).
  void sendVerificationEmail({ to: created.user.email, link: verificationLink }).catch(() => {});

  return {
    ok: true,
    user: created.publicUser,
    accessToken: credential.accessToken,
    tokenType: 'Bearer',
    expiresAt: credential.expiresAt,
    verificationRequiredBy: verificationRequiredBy.toISOString(),
    verificationLink,
    storageAllowanceBytes: DEFAULT_SERVICE_STORAGE_ALLOWANCE_BYTES,
    sessionJti: credential.sessionJti
  };
};

export type RotateServiceAccountInput = {
  username?: string;
  password?: string;
  /** Optional bearer to retire after the password check succeeds. */
  bearerToken?: string | null;
};

export type RotateServiceAccountResult =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      accessToken: string;
      tokenType: 'Bearer';
      expiresAt: string;
      sessionJti: string;
    };

const invalidCredentials = (): RotateServiceAccountResult => ({
  ok: false,
  status: 401,
  error: 'Invalid username or password'
});

// Password-confirmed rotation. A bearer alone cannot mint a longer life: the
// account password is not inside the token, so a leak dies when `expiresAt`
// passes. Tokens minted before the lifetime bound (expiresAt null) can move
// onto it the same way, when the caller still has the password they set.
export const rotateServiceAccount = async (input: RotateServiceAccountInput): Promise<RotateServiceAccountResult> => {
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!username || !password) return { ok: false, status: 400, error: 'username and password are required' };

  const user = await findUserByUsername(username.toLowerCase());
  if (!user || user.accountKind !== 'service' || characterIdentity(user)) return invalidCredentials();

  if (typeof user.passwordHash !== 'string' || !user.passwordHash) return invalidCredentials();
  let match = false;
  try {
    match = await verifyPassword(password, user.passwordHash);
  } catch {
    return invalidCredentials();
  }
  if (!match) return invalidCredentials();

  if (!serviceAccountAuthenticationAllowed(user)) {
    return { ok: false, status: 403, error: 'Verify the service account email before rotating its token' };
  }

  const serviceName = typeof user.meta?.serviceName === 'string' && user.meta.serviceName.trim() ? user.meta.serviceName.trim() : user.username;
  const credential = await issueServiceCredential(String(user._id), serviceName);

  const bearer = typeof input.bearerToken === 'string' ? input.bearerToken.trim() : '';
  if (bearer) {
    const claims = await verifyJwt(bearer);
    if (claims && claims.sub === String(user._id)) {
      const session = await getLiveSession(claims.jti);
      if (session && session.purpose === 'service' && String(session.userId) === String(user._id) && session.jti !== credential.sessionJti) {
        await revokeSession(session.jti);
      }
    }
  }

  return {
    ok: true,
    accessToken: credential.accessToken,
    tokenType: 'Bearer',
    expiresAt: credential.expiresAt,
    sessionJti: credential.sessionJti
  };
};
