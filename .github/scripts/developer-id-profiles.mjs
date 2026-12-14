#!/usr/bin/env node
// Installs manually managed Developer ID provisioning profiles for nested
// helpers whose restricted entitlements (for example Password AutoFill) need
// an embedded profile. CI has no Xcode account, so automatic signing cannot
// provision them, and xcodebuild refuses Xcode-managed profiles under manual
// signing. This helper finds, or creates once, one profile per bundle ID for
// the exact Developer ID certificate imported into the release keychain.
//
// Usage: node developer-id-profiles.mjs <bundle-id>=<ENV_NAME> [...]
// Env: APPLE_API_KEY (.p8 path), APPLE_API_KEY_ID, APPLE_API_ISSUER,
// APPLE_TEAM_ID, CSC_KEYCHAIN, THINGTIME_ELECTRON_SIGNING_IDENTITY, GITHUB_ENV.
// Prints only profile names, IDs and expiry dates; never key material.

import { createPrivateKey, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://api.appstoreconnect.apple.com';
const CERTIFICATE_TYPES = 'DEVELOPER_ID_APPLICATION,DEVELOPER_ID_APPLICATION_G2';
const MIN_REMAINING_MS = 7 * 24 * 60 * 60 * 1000;

export const normalizeSerial = value => String(value || '').replace(/^serial=/iu, '').trim().toUpperCase().replace(/^0+/u, '');

// The certificate ID keeps names unique per certificate, so a renewed
// Developer ID certificate gets fresh profiles instead of colliding.
export const profileName = (bundleId, certificateId) => `Thingtime Developer ID ${bundleId} ${certificateId}`;

export function parseTargets(args) {
  if (!args.length) throw new Error('Pass at least one <bundle-id>=<ENV_NAME> target.');
  return args.map(arg => {
    const match = /^([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)=([A-Z][A-Z0-9_]*)$/u.exec(arg);
    if (!match) throw new Error(`Invalid profile target: ${arg}`);
    return { bundleId: match[1], envName: match[2] };
  });
}

// Reuse only an active profile with enough remaining life; anything else
// under the same name is ours and stale, so it is replaced.
export function chooseProfile(profiles, name, now = Date.now()) {
  const named = profiles.filter(profile => profile.attributes?.name === name);
  const usable = named.find(profile => profile.attributes.profileState === 'ACTIVE'
    && new Date(profile.attributes.expirationDate).getTime() - now > MIN_REMAINING_MS);
  return { usable, stale: usable ? [] : named };
}

function token({ keyPath, keyId, issuer }) {
  const encode = value => Buffer.from(value).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = encode(JSON.stringify({ iss: issuer, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' }));
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key: createPrivateKey(readFileSync(keyPath)), dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${encode(signature)}`;
}

async function api(auth, method, route, body) {
  // Apple's API occasionally stalls. Only idempotent reads/deletes retry; a
  // failed create is safe to rerun because lookup by name comes first.
  const attempts = method === 'POST' ? 1 : 3;
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetch(`${API}${route}`, {
        method,
        headers: { authorization: `Bearer ${token(auth)}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      if (attempt < attempts) continue;
      throw new Error(`App Store Connect ${method} ${route.split('?')[0]} failed: ${error.message}`);
    }
    const text = await response.text();
    if (response.ok) return text ? JSON.parse(text) : {};
    if ((response.status === 429 || response.status >= 500) && attempt < attempts) continue;
    let detail = '';
    try { detail = JSON.parse(text).errors?.map(error => `${error.code}: ${error.detail || error.title}`).join('; ') || ''; } catch {}
    throw new Error(`App Store Connect ${method} ${route.split('?')[0]} failed with HTTP ${response.status}${detail ? ` (${detail})` : ''}.`);
  }
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`${path.basename(command)} failed.`);
  return result.stdout;
}

function keychainCertificateSerial(identity, keychain) {
  const pem = run('/usr/bin/security', ['find-certificate', '-c', identity, '-p', ...(keychain ? [keychain] : [])]);
  const result = spawnSync('/usr/bin/openssl', ['x509', '-noout', '-serial'], { input: pem, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('Could not read the Developer ID certificate serial.');
  return normalizeSerial(result.stdout);
}

function installProfile(content, uuid, bundleId, team) {
  const bytes = Buffer.from(content, 'base64');
  const directories = [
    path.join(homedir(), 'Library/MobileDevice/Provisioning Profiles'),
    path.join(homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles'),
  ];
  for (const directory of directories) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, `${uuid}.provisionprofile`), bytes);
  }
  const decoded = spawnSync('/usr/bin/security', ['cms', '-D', '-i', path.join(directories[0], `${uuid}.provisionprofile`)], { encoding: 'utf8' });
  const appId = spawnSync('/usr/bin/plutil', ['-extract', 'Entitlements.com\\.apple\\.application-identifier', 'raw', '-o', '-', '-'], { input: decoded.stdout, encoding: 'utf8' });
  if (decoded.status !== 0 || appId.stdout.trim() !== `${team}.${bundleId}`) throw new Error(`Installed profile for ${bundleId} does not match ${team}.${bundleId}.`);
}

async function main() {
  const targets = parseTargets(process.argv.slice(2));
  const required = ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER', 'APPLE_TEAM_ID', 'THINGTIME_ELECTRON_SIGNING_IDENTITY'];
  for (const name of required) if (!process.env[name]) throw new Error(`${name} is required.`);
  const auth = { keyPath: process.env.APPLE_API_KEY, keyId: process.env.APPLE_API_KEY_ID, issuer: process.env.APPLE_API_ISSUER };
  const team = process.env.APPLE_TEAM_ID;
  const identity = process.env.THINGTIME_ELECTRON_SIGNING_IDENTITY;
  if (!identity.startsWith('Developer ID Application:')) throw new Error('A Developer ID Application identity is required.');

  const serial = keychainCertificateSerial(identity, process.env.CSC_KEYCHAIN);
  const certificates = await api(auth, 'GET', `/v1/certificates?filter[certificateType]=${CERTIFICATE_TYPES}&limit=200&fields[certificates]=serialNumber`);
  const certificate = certificates.data?.find(item => normalizeSerial(item.attributes?.serialNumber) === serial);
  if (!certificate) throw new Error('The imported Developer ID certificate is not registered with this App Store Connect team.');

  for (const { bundleId, envName } of targets) {
    const bundles = await api(auth, 'GET', `/v1/bundleIds?filter[identifier]=${encodeURIComponent(bundleId)}&limit=200&fields[bundleIds]=identifier`);
    const bundle = bundles.data?.find(item => item.attributes?.identifier === bundleId);
    if (!bundle) throw new Error(`Bundle ID ${bundleId} is not registered with this team.`);
    const name = profileName(bundleId, certificate.id);
    const existing = await api(auth, 'GET', `/v1/profiles?filter[name]=${encodeURIComponent(name)}&filter[profileType]=MAC_APP_DIRECT&limit=200&fields[profiles]=name,profileState,expirationDate,uuid,profileContent`);
    let { usable, stale } = chooseProfile(existing.data || [], name);
    for (const profile of stale) {
      await api(auth, 'DELETE', `/v1/profiles/${profile.id}`);
      console.log(`Removed stale profile ${profile.id} (${profile.attributes.profileState}).`);
    }
    if (!usable) {
      usable = (await api(auth, 'POST', '/v1/profiles', {
        data: {
          type: 'profiles',
          attributes: { name, profileType: 'MAC_APP_DIRECT' },
          relationships: {
            bundleId: { data: { type: 'bundleIds', id: bundle.id } },
            certificates: { data: [{ type: 'certificates', id: certificate.id }] },
          },
        },
      })).data;
      console.log(`Created Developer ID profile "${name}" (${usable.id}).`);
    } else {
      console.log(`Reusing Developer ID profile "${name}" (${usable.id}).`);
    }
    installProfile(usable.attributes.profileContent, usable.attributes.uuid, bundleId, team);
    console.log(`Installed ${bundleId} profile, expires ${usable.attributes.expirationDate}.`);
    if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `${envName}=${name}\n`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
