import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

import { pilotBuild } from './pilotBuild';
import { mongoConnectionPolicy } from './mongoConnectionPolicy';

import { capabilitySatisfies, THINGTIME_CAPABILITY_MANIFEST_PATH } from '../capabilities/capabilityContract';

export const ENVIRONMENT_GATEWAY_VERSION = '1.0.0';
export const GATEWAY_OWNERSHIP_TTL_MS = 5_000;
export type GatewaySettings = { environment: string; origin: string; deploymentId: string; secret: string };
export type GatewayDescriptor = Omit<GatewaySettings, 'secret'>;
export const VERCEL_PROTECTION_BYPASS_HEADER = 'x-vercel-protection-bypass';
/** Platform protection is separate from signed gateway authentication. Deliver
 * its server-only secret solely to the configured, validated gateway origin. */

export const gatewayProtectionHeaders = (settings: GatewaySettings): Record<string, string> => {
  if (gatewayOrigin(settings.origin) !== settings.origin) throw new GatewayUnavailable();
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  return secret ? { [VERCEL_PROTECTION_BYPASS_HEADER]: secret } : {};
};
type GatewayManifest = {
  schemaVersion: number; origin: string; gateway?: GatewayDescriptor | null;
  features: Record<string, { version: string }>;
  operations: { feature: string; path: string; methods: string[] }[];
};

export class GatewayUnavailable extends Error {
  constructor() { super('The environment API gateway is unavailable or incompatible.'); }
}

export const gatewayOrigin = (value: string | undefined, env: Record<string, string | undefined> = process.env) => {
  if (!value) throw new GatewayUnavailable();
  let url: URL;
  try { url = new URL(value); } catch { throw new GatewayUnavailable(); }
  const testLoopback = env.NODE_ENV === 'test' && env.THINGTIME_GATEWAY_TEST_LOOPBACK === '1' &&
    url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !testLoopback) || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new GatewayUnavailable();
  return url.origin;
};

export type MongoConnectionMode = 'proxy' | 'dedicated';
/** Deployment configuration only; request headers cannot select database access. */
export const getMongoConnectionMode = (env: Record<string, string | undefined> = process.env): MongoConnectionMode => {
  const mode = env.THINGTIME_MONGODB_CONNECTION_MODE;
  if (mode === undefined) return mongoConnectionPolicy;
  // Keep the positive comparison: TypeScript only narrows `string` to the
  // literal union through `===`, so `mode !== 'proxy' && …` would leave the
  // return type as plain `string`.
  if (mode !== 'proxy' && mode !== 'dedicated') throw new GatewayUnavailable();
  return mode;
};

/** Vercel builds default to the gateway. Local/desktop standalone runtimes retain
 * their direct connection; partial deployment configuration always fails closed. */
export const getGatewaySettings = (env: Record<string, string | undefined> = process.env): GatewaySettings | null => {
  if (pilotBuild()) throw new GatewayUnavailable(); // A parallel frontend never opens a MongoDB pool.
  const keys = ['THINGTIME_GATEWAY_ENVIRONMENT', 'THINGTIME_GATEWAY_ORIGIN', 'THINGTIME_GATEWAY_SECRET',
    'THINGTIME_GATEWAY_DEPLOYMENT_ID', 'THINGTIME_GATEWAY_SOURCE_ORIGINS'];
  getMongoConnectionMode(env);
  if (!keys.some(key => env[key] !== undefined)) {
    if (env.VERCEL || env.VERCEL_ENV || env.THINGTIME_MONGODB_CONNECTION_MODE === 'proxy') throw new GatewayUnavailable();
    return null;
  }
  const environment = env.THINGTIME_GATEWAY_ENVIRONMENT || '';
  const deploymentId = env.THINGTIME_GATEWAY_DEPLOYMENT_ID || env.VERCEL_DEPLOYMENT_ID || env.VERCEL_URL || '';
  const secret = env.THINGTIME_GATEWAY_SECRET || '';
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(environment) || !/^[\w.-]{1,255}$/.test(deploymentId) || secret.length < 32 ||
    env.THINGTIME_DESKTOP === '1' || (env.THINGTIME_AGENT_TEST_MODE === '1' && env.NODE_ENV !== 'test')) throw new GatewayUnavailable();
  return { environment, origin: gatewayOrigin(env.THINGTIME_GATEWAY_ORIGIN, env), deploymentId, secret };
};

export const gatewayDescriptor = (env: Record<string, string | undefined> = process.env): GatewayDescriptor | null => {
  const settings = getGatewaySettings(env);
  if (!settings || getMongoConnectionMode(env) === 'dedicated') return null;
  const { secret: _secret, ...descriptor } = settings;
  return descriptor;
};

export const readGatewayManifest = async (response: Response) => {
  if (!response.ok || !response.body) throw new GatewayUnavailable();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2_000_000) { await reader.cancel(); throw new GatewayUnavailable(); }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as GatewayManifest;
  } finally { reader.releaseLock(); }
};

export const createGatewayAuthority = (options: {
  settings?: () => GatewaySettings | null; fetch?: typeof fetch; now?: () => number; demoted?: () => void;
} = {}) => {
  const settings = options.settings || getGatewaySettings;
  const now = options.now || Date.now;
  let cache: { key: string; expires: number; value: GatewayManifest; etag: string | null } | null = null;
  let pending: { key: string; promise: Promise<{ value: GatewayManifest; etag: string | null }> } | null = null;
  let wasOwner = false;
  let ownedKey: string | null = null;
  const current = async (fresh = false) => {
    const selected = settings();
    if (!selected) return null;
    const key = createHash('sha256').update(JSON.stringify(selected)).digest('hex');
    let active: typeof pending = null;
    // `retired`: this deployment has been the owner and another one took over. One
    // that has never been the owner may just have been released.
    const answer = (manifest: GatewayManifest) => {
      const owner = manifest.gateway!.deploymentId === selected.deploymentId;
      if (owner) ownedKey = key;
      return { settings: selected, manifest, owner, retired: !owner && ownedKey === key };
    };
    try {
      if (!fresh && cache?.key === key && cache.expires > now()) return answer(cache.value);
      if (!pending || pending.key !== key) {
        // Retain a verified body only for conditional revalidation. An expired
        // value never grants authority without a fresh response from the alias.
        const previous = cache?.key === key ? cache : null;
        const promise = (async () => {
          const response = await (options.fetch || globalThis.fetch)(new URL(THINGTIME_CAPABILITY_MANIFEST_PATH, selected.origin), {
            redirect: 'error', cache: 'no-store', credentials: 'omit',
            headers: { Accept: 'application/json', ...gatewayProtectionHeaders(selected), ...(previous?.etag ? { 'If-None-Match': previous.etag } : {}) },
            signal: AbortSignal.timeout(5_000)

          });
          if (response.url && response.url !== new URL(THINGTIME_CAPABILITY_MANIFEST_PATH, selected.origin).href) throw new GatewayUnavailable();
          const manifest = response.status === 304 && previous?.etag ? previous.value : await readGatewayManifest(response);
          if (manifest.schemaVersion !== 1 || manifest.origin !== selected.origin ||
            manifest.gateway?.origin !== selected.origin || manifest.gateway.environment !== selected.environment ||
            typeof manifest.gateway.deploymentId !== 'string' || !manifest.gateway.deploymentId ||
            !capabilitySatisfies(manifest.features?.['api.environment-gateway']?.version, ENVIRONMENT_GATEWAY_VERSION) ||
            !Array.isArray(manifest.operations)) throw new GatewayUnavailable();
          return { value: manifest, etag: response.status === 304 ? previous!.etag : response.headers.get('ETag') };
        })();
        pending = { key, promise };
      }
      active = pending;
      const result = await active.promise;
      const manifest = result.value;
      // Never authorize an old selection after an asynchronous config change.
      if (JSON.stringify(settings()) !== JSON.stringify(selected)) throw new GatewayUnavailable();
      if (pending === active) {
        cache = { key, expires: now() + GATEWAY_OWNERSHIP_TTL_MS, value: manifest, etag: result.etag };
        pending = null;
      }
      const authority = answer(manifest);
      if (wasOwner && !authority.owner) options.demoted?.();
      wasOwner = authority.owner;
      return authority;
    } catch {
      // A late failure for an old selection cannot evict or demote a newly
      // verified selection, or disturb its in-flight discovery.
      if (pending === active || (!pending && cache?.key === key)) {
        cache = null;
        if (pending?.key === key) pending = null;
        if (wasOwner) options.demoted?.();
        wasOwner = false;
      }
      throw new GatewayUnavailable();
    }
  };
  return { current, requireDatabase: async () => { const authority = await current(); if (authority && !authority.owner && getMongoConnectionMode() !== 'dedicated') throw new GatewayUnavailable(); } };
};

/** Only admitted database work participates in pool draining. Each scope expires
 * with its lease; a detached job must acquire its own lease while its parent is
 * still active rather than retaining an expired AsyncLocalStorage boolean. */
export const createGatewayWorkLifecycle = (requireDatabase: () => Promise<void>) => {
  let activeWork = 0;
  let generation = 0;
  let drainBarrier: Promise<void> = Promise.resolve();
  let pendingDrain: { started: boolean; previous: Promise<void>; finish: () => void } | null = null;
  const drains = new Set<() => Promise<void>>();
  const admittedWork = new AsyncLocalStorage<{ active: boolean }>();
  const finishDrain = () => {
    const pending = pendingDrain;
    if (!pending || pending.started || activeWork !== 0) return;
    pending.started = true;
    void pending.previous.then(() => Promise.allSettled([...drains].map(drain => Promise.resolve().then(drain)))).then(() => {
      if (pendingDrain === pending) pendingDrain = null;
      pending.finish();
    });
  };
  const demote = () => {
    // Close admission synchronously, including callers awaiting authority.
    generation++;
    if (!pendingDrain) {
      const previous = drainBarrier;
      let finish!: () => void;
      drainBarrier = new Promise<void>(resolve => { finish = resolve; });
      pendingDrain = { started: false, previous, finish };
    }
    finishDrain();
  };
  const isAdmitted = () => admittedWork.getStore()?.active === true;
  const admit = async () => {
    if (!isAdmitted()) {
      const observedGeneration = generation;
      await drainBarrier;
      await requireDatabase();
      if (generation !== observedGeneration || pendingDrain) throw new GatewayUnavailable();
    }
    const scope = { active: true };
    activeWork++;
    return {
      run: <T>(work: () => T): T => admittedWork.run(scope, work),
      end: () => {
        if (!scope.active) return;
        scope.active = false;
        activeWork--;
        finishDrain();
      }
    };
  };
  const withWork = async <T>(work: () => Promise<T>): Promise<T> => {
    const lease = await admit();
    try { return await lease.run(work); } finally { lease.end(); }
  };
  return { demote, admit, withWork, isAdmitted,
    registerDrain: (drain: () => Promise<void>) => { drains.add(drain); return () => drains.delete(drain); } };
};

const gatewayWork = createGatewayWorkLifecycle(() => gatewayAuthority.requireDatabase());
export const gatewayAuthority = createGatewayAuthority({ demoted: gatewayWork.demote });
export const registerGatewayDrain = gatewayWork.registerDrain;
export const admitGatewayWork = gatewayWork.admit;
/** Detached waitUntil jobs must acquire a lease through their final save. */
export const withGatewayWork = gatewayWork.withWork;
export const runAdmittedGatewayWork = gatewayWork.withWork;
export const requireGatewayDatabaseAccess = async () => {
  // Already admitted requests and their leased jobs may finish after promotion.
  if (gatewayWork.isAdmitted()) return;
  // This is an authorization check, not an operation lifetime. Standalone
  // DB work must wrap connect + use in withGatewayWork, as Workflow steps do.
  // The short lease also waits for rollback pool close/cache eviction.
  await gatewayWork.withWork(async () => {});
};
