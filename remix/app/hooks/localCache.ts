// Synchronous, SSR-safe localStorage JSON cache — the flash-free tier for
// optimistic rendering (mirrors index.html's theme-vars snapshot). Read it in a
// useState lazy initializer to paint last-known state on the very first render,
// then refetch in the background and reconcile. Use this for anything that
// gates first paint; use the async localforage 'thingtime' blob
// (ThingtimeProvider) only for large state that does NOT gate first paint.
//
// Convention: keys are namespaced `tt-<domain>` (matching tt-theme-vars).

export const readLocalCache = <T,>(key: string): T | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

// The browser gives the whole origin about 5 million characters, shared by every
// draft, setting, page state and cache. A cache entry over this size is left
// out (or written in a smaller form), so one screen cannot use it all up.
export const MAX_LOCAL_CACHE_CHARS = 200 * 1024;

// The CI dashboard's whole response, several million characters on a busy
// repository. It now lives in IndexedDB (ciDashboardCache.ts). The other two
// held one copy for every account of this browser; their replacements carry the
// viewer id.
const RETIRED_CACHE_PREFIXES = ['tt-admin-ci-control-v1:', 'tt-connections-feed:', 'tt-thread-cache'];

// Every namespace that may be deleted to make room when storage is full. Each
// is only a copy of something the app reads from the API again when its screen
// opens, and holds nothing else. Leave out anything that also keeps a choice
// (tt-things-*, tt-components-*, tt-schemas-* and tt-search-* remember the
// view, sort or query), text that may not have reached the server
// (tt-lopu-messages-*), drafts, settings, account hints and page state.
// `tt-thing-v2-` is spelled out because `tt-thing-` also covers view settings.
const REBUILDABLE_CACHE_PREFIXES = [
  ...RETIRED_CACHE_PREFIXES,
  'tt-actions-',
  'tt-component-family-',
  'tt-connections-posts:',
  'tt-explore-',
  'tt-messenger-msgs:',
  'tt-notif-history-',
  'tt-notification-mutes:',
  'tt-page-source:',
  'tt-saved-',
  'tt-schema-things-',
  'tt-shell-profile-of:',
  'tt-subspace-v2-',
  'tt-subspaces-',
  'tt-thing-v2-',
  'tt-threads:',
  'tt-user-badges:'
];

const isRebuildableCache = (key: string): boolean => REBUILDABLE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));

// Chrome and Safari throw QuotaExceededError (code 22), Firefox
// NS_ERROR_DOM_QUOTA_REACHED (code 1014).
const isQuotaError = (error: unknown): boolean => {
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014;
};

type WritableStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'key' | 'length' | 'removeItem'>>;

const warnedKeys = new Set<string>();

/** `store.setItem` for anything a person typed or chose. When the store is full
 * it deletes rebuildable caches, largest first, until the value fits. If it
 * still does not fit, it logs one warning per key and page load (sizes, never a
 * value) and throws the store's own error, as `setItem` does. */
export const setItemMakingRoom = (store: WritableStorage, key: string, raw: string): void => {
  let failure: unknown;
  const attempt = (): boolean => {
    try {
      store.setItem(key, raw);
      return true;
    } catch (error) {
      if (!isQuotaError(error)) throw error;
      failure = error;
      return false;
    }
  };
  if (attempt()) return;
  const entries: { key: string; size: number }[] = [];
  for (let index = 0; index < (store.length ?? 0); index++) {
    const name = store.key?.(index);
    if (name) entries.push({ key: name, size: name.length + (store.getItem(name)?.length ?? 0) });
  }
  let stored = entries.reduce((sum, entry) => sum + entry.size, 0);
  const evictable = entries.filter((entry) => entry.key !== key && isRebuildableCache(entry.key)).sort((a, b) => b.size - a.size);
  for (const entry of evictable) {
    store.removeItem?.(entry.key);
    stored -= entry.size;
    if (attempt()) return;
  }
  if (!warnedKeys.has(key)) {
    warnedKeys.add(key);
    console.warn(`[tt][localCache] Browser storage is full: "${key}" (${raw.length} characters) was not saved; ${stored} characters are in use.`);
  }
  throw failure;
};

/** Delete caches this version no longer reads. Runs once at app start. */
export const removeRetiredLocalCaches = (): void => RETIRED_CACHE_PREFIXES.forEach((prefix) => clearLocalCachePrefix(prefix));

/** Delete every copy of API data. Logout calls this, so a new entry in
 * REBUILDABLE_CACHE_PREFIXES is covered without a second list. */
export const clearRebuildableCaches = (): void => REBUILDABLE_CACHE_PREFIXES.forEach((prefix) => clearLocalCachePrefix(prefix));

/** `smaller` lists reduced forms to store instead when `value` is over
 * MAX_LOCAL_CACHE_CHARS. If none fits, a rebuildable cache is left out and any
 * other key keeps its smallest form. */
export const writeLocalCache = (key: string, value: unknown, ...smaller: unknown[]): void => {
  if (typeof window === 'undefined') return;
  try {
    let raw = JSON.stringify(value);
    for (const next of smaller) {
      if (raw.length <= MAX_LOCAL_CACHE_CHARS) break;
      raw = JSON.stringify(next);
    }
    if (raw?.length > MAX_LOCAL_CACHE_CHARS && isRebuildableCache(key)) window.localStorage.removeItem(key);
    else setItemMakingRoom(window.localStorage, key, raw);
  } catch {
    // storage full or disabled, or an unserializable value — we just lose the seed
  }
};

export const clearLocalCache = (key: string): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
};

// A per-entity cache namespace (one key per thing / component family /
// schema) is unbounded by construction: every entity the viewer opens adds a
// key that nothing ever removes. Left alone it eventually fills the origin's
// localStorage, and every other tt-* optimistic cache then competes for room:
// writeLocalCache deletes rebuildable caches to fit a write and shows no error
// on screen, so the whole flash-free tier degrades quietly.
//
// So every such namespace is bounded and stamped: entries are written through
// writeStampedCache (which records `at`), and the writer prunes to the `max`
// most recently written keys, dropping the oldest first. `keep` is the key
// being written now — it is never a prune candidate, so the entry the viewer
// is looking at survives even when it is the oldest by stamp.
export type StampedCache<T> = { at: number; data: T };

export const writeStampedCache = (key: string, data: unknown): void => writeLocalCache(key, { at: Date.now(), data });

// Reads a stamped entry, tolerating an unstamped legacy value written before
// a namespace adopted the envelope (returns it as the data).
export const readStampedCache = <T,>(key: string): T | null => {
  const raw = readLocalCache<StampedCache<T> | T>(key);
  if (!raw) return null;
  const stamped = raw as Partial<StampedCache<T>>;
  return typeof stamped.at === 'number' && 'data' in stamped ? (stamped.data as T) : (raw as T);
};

export const pruneCacheNamespace = (prefix: string, keep: string, max: number): void => {
  if (typeof window === 'undefined') return;
  try {
    const entries: { key: string; at: number }[] = [];
    for (let index = 0; index < window.localStorage.length; index++) {
      const key = window.localStorage.key(index);
      if (!key || !key.startsWith(prefix) || key === keep) continue;
      // an unstamped legacy entry sorts oldest, so it is evicted first
      const at = Number(readLocalCache<{ at?: unknown }>(key)?.at);
      entries.push({ key, at: Number.isFinite(at) ? at : 0 });
    }
    entries.sort((a, b) => a.at - b.at);
    // `keep` occupies one of the `max` slots, so the survivors are max - 1
    for (const entry of entries.slice(0, Math.max(0, entries.length - (max - 1)))) clearLocalCache(entry.key);
  } catch {
    // storage disabled — nothing to prune
  }
};

// Remove every cached entry under a key prefix — for caches that hold
// session-tier data (e.g. tt-activity-* owner-tier day counts) and must not
// outlive the session that authorized them. Collect first, then remove:
// deleting while iterating localStorage.key(i) skips entries. `keep` names keys
// under the prefix that hold a choice, not data.
export const clearLocalCachePrefix = (prefix: string, keep: readonly string[] = []): void => {
  if (typeof window === 'undefined') return;
  try {
    const doomed: string[] = [];
    for (let index = 0; index < window.localStorage.length; index++) {
      const key = window.localStorage.key(index);
      if (key && key.startsWith(prefix) && !keep.includes(key)) doomed.push(key);
    }
    for (const key of doomed) window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
};
