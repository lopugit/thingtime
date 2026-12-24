import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

// A static import is safe here even though the window stub is installed below:
// localCache only defines functions at module scope and reads window.localStorage
// inside each call, so nothing captures storage at load time. It also has to be
// static — `node --import tsx --test` transforms these files to CJS, which
// rejects top-level await.
import {
  clearLocalCache,
  MAX_LOCAL_CACHE_CHARS,
  pruneCacheNamespace,
  readLocalCache,
  readStampedCache,
  removeRetiredLocalCaches,
  writeLocalCache,
  writeStampedCache
} from './localCache';
import { persistedStateKey, writePersistedItemStates, writePersistedPageState } from '../components/Builder/persistedPageState';

// A minimal localStorage stand-in with the one property the prune loop
// depends on: key(i) walks insertion order, and removing while iterating
// would skip entries (which is why the helpers collect first, then delete).
class MemoryStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

(globalThis as any).window = { localStorage: new MemoryStorage() };

const storage = () => (globalThis as any).window.localStorage as MemoryStorage;
const keysUnder = (prefix: string): string[] => {
  const out: string[] = [];
  for (let index = 0; index < storage().length; index++) {
    const key = storage().key(index);
    if (key && key.startsWith(prefix)) out.push(key);
  }
  return out;
};

// write a stamped entry with an explicit `at`, so eviction order is exact
const writeAt = (key: string, at: number, data: unknown) => writeLocalCache(key, { at, data });

beforeEach(() => {
  (globalThis as any).window = { localStorage: new MemoryStorage() };
});

test('writeStampedCache round-trips through readStampedCache', () => {
  writeStampedCache('tt-thing-u1-a', { kind: 'thing', id: 'a' });
  assert.deepEqual(readStampedCache('tt-thing-u1-a'), { kind: 'thing', id: 'a' });
  assert.equal(typeof readLocalCache<{ at: number }>('tt-thing-u1-a')?.at, 'number');
});

test('readStampedCache tolerates an unstamped legacy value', () => {
  // the shape tt-component-family-/tt-schema-things- wrote before the envelope
  writeLocalCache('tt-component-family-u1:card', [{ id: 'component-card' }]);
  assert.deepEqual(readStampedCache('tt-component-family-u1:card'), [{ id: 'component-card' }]);
  assert.equal(readStampedCache('tt-component-family-u1:missing'), null);
});

test('pruneCacheNamespace keeps the max most recent entries, oldest evicted first', () => {
  for (let index = 0; index < 6; index++) writeAt(`tt-thing-u1-${index}`, 1000 + index, { id: index });
  // writing #6 with a cap of 3 leaves #6 plus the two newest survivors
  pruneCacheNamespace('tt-thing-', 'tt-thing-u1-6', 3);
  writeAt('tt-thing-u1-6', 1006, { id: 6 });
  assert.deepEqual(keysUnder('tt-thing-').sort(), ['tt-thing-u1-4', 'tt-thing-u1-5', 'tt-thing-u1-6']);
});

test('pruneCacheNamespace never evicts the key being written, even when it is oldest', () => {
  writeAt('tt-thing-u1-old', 1, { id: 'old' });
  for (let index = 0; index < 5; index++) writeAt(`tt-thing-u1-${index}`, 1000 + index, { id: index });
  pruneCacheNamespace('tt-thing-', 'tt-thing-u1-old', 2);
  const survivors = keysUnder('tt-thing-').sort();
  assert.ok(survivors.includes('tt-thing-u1-old'), 'the entry being written survives');
  assert.deepEqual(survivors, ['tt-thing-u1-4', 'tt-thing-u1-old']);
});

test('pruneCacheNamespace evicts unstamped legacy entries before stamped ones', () => {
  writeLocalCache('tt-schema-things-u1:legacy', [{ id: 'x' }]);
  writeAt('tt-schema-things-u1:post', 2000, [{ id: 'p' }]);
  pruneCacheNamespace('tt-schema-things-', 'tt-schema-things-u1:new', 2);
  assert.deepEqual(keysUnder('tt-schema-things-'), ['tt-schema-things-u1:post']);
});

test('pruneCacheNamespace touches only its own prefix', () => {
  writeAt('tt-thing-u1-a', 1, { id: 'a' });
  writeAt('tt-thing-u1-b', 2, { id: 'b' });
  writeAt('tt-things-u1', 3, { folders: [] });
  writeAt('tt-theme-vars', 4, {});
  pruneCacheNamespace('tt-thing-', 'tt-thing-u1-c', 1);
  // 'tt-things-u1' does NOT start with 'tt-thing-' (the trailing dash is the
  // guard) — the /things page cache and every other tt-* line are untouched
  assert.deepEqual(keysUnder('tt-').sort(), ['tt-theme-vars', 'tt-things-u1']);
});

test('a bounded namespace stays bounded across a long browsing session', () => {
  const MAX = 12;
  for (let visit = 0; visit < 200; visit++) {
    const key = `tt-component-family-u1:family-${visit}`;
    pruneCacheNamespace('tt-component-family-', key, MAX);
    writeAt(key, 1000 + visit, [{ id: `component-${visit}` }]);
  }
  assert.equal(keysUnder('tt-component-family-').length, MAX);
});

test('clearLocalCache and readLocalCache stay unchanged', () => {
  writeLocalCache('tt-thing-u1-a', { id: 'a' });
  clearLocalCache('tt-thing-u1-a');
  assert.equal(readLocalCache('tt-thing-u1-a'), null);
});

// ── A full store ────────────────────────────────────────────────────────────

const CI = 'tt-admin-ci-control-v1:admin';
const DRAFT = 'tt-account-draft:https://thingtime.test:u1:post';
const quotaErrors = {
  chromeAndSafari: { name: 'QuotaExceededError', code: 22 },
  firefox: { name: 'NS_ERROR_DOM_QUOTA_REACHED', code: 1014 }
};

class FullStorage extends MemoryStorage {
  constructor(private quota: number, private error: object = quotaErrors.chromeAndSafari) {
    super();
  }
  used(): number {
    let used = 0;
    for (let index = 0; index < this.length; index++) used += this.key(index)!.length + this.getItem(this.key(index)!)!.length;
    return used;
  }
  setItem(key: string, value: string): void {
    const current = this.getItem(key);
    const next = this.used() - (current === null ? 0 : key.length + current.length) + key.length + value.length;
    if (next > this.quota) throw Object.assign(new Error('full'), this.error);
    super.setItem(key, value);
  }
  // fill what is left, so the next write of any size fails
  fill(key: string): void {
    super.setItem(key, 'x'.repeat(this.quota - this.used() - key.length));
  }
}

const install = (store: FullStorage) => ((globalThis as any).window = { localStorage: store });
const warnings = (run: () => void): string[] => {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => void seen.push(args.join(' '));
  try {
    run();
  } finally {
    console.warn = original;
  }
  return seen;
};
const savePageState = (value: string) =>
  writePersistedPageState('u1', 'page', null, new Map([['filter', { storage: 'local', scope: 'page' }]]), { filter: value });

for (const [browser, error] of Object.entries(quotaErrors)) {
  test(`page state saves in a store that the CI cache filled, and the draft stays (${browser})`, () => {
    const store = new FullStorage(50_000, error);
    install(store);
    store.setItem(DRAFT, '{"text":"unsent"}');
    store.setItem('tt-user-badges:small', '{}');
    store.fill(CI);
    const seen = warnings(() => {
      savePageState('open');
      writePersistedItemStates(
        { viewerId: 'u1', pageId: 'page', suiteKey: null, instance: 'list', suiteInstance: 'list' },
        new Map([['row', new Map([['folded', { mode: { storage: 'local', scope: 'page' }, value: true }]])]]),
        null
      );
    });
    assert.equal(store.getItem(persistedStateKey('page', 'u1', 'page')), '{"filter":"open"}');
    assert.match(store.getItem(`${persistedStateKey('page', 'u1', 'page')}:items:list`)!, /"folded":true/);
    assert.equal(store.getItem(CI), null);
    assert.equal(store.getItem(DRAFT), '{"text":"unsent"}');
    assert.equal(store.getItem('tt-user-badges:small'), '{}', 'only as much as needed is removed, largest first');
    assert.deepEqual(seen, []);
  });
}

test('when nothing may be removed, one warning names the key and sizes, never the value', () => {
  const store = new FullStorage(20_000);
  install(store);
  const kept = {
    [DRAFT]: '{"text":"unsent"}',
    'tt-account-hints': '[]',
    'tt-thing-data-view': '"tree"',
    'tt-thing-nested-indent': 'true',
    'tt-things-v2-u1-home': '{"view":"list"}',
    'tt-lopu-messages-v2-u1-chat': '{"messages":[]}',
    'tt-shell-insets': '{}',
    'tt-suite-state:u1:suite': '{"a":"b"}'
  };
  for (const [key, value] of Object.entries(kept)) store.setItem(key, value);
  store.fill('tt-settings-preview:u1');
  const before = store.used();
  const seen = warnings(() => {
    savePageState('secret-value');
    savePageState('secret-value-2');
    writeLocalCache('tt-feed-scope', 'x');
  });
  assert.equal(seen.length, 2, 'one warning for each key');
  assert.ok(seen[0].includes(persistedStateKey('page', 'u1', 'page')) && seen[0].includes(`${before} characters`));
  assert.ok(!seen.join().includes('secret-value'));
  for (const [key, value] of Object.entries(kept)) assert.equal(store.getItem(key), value, key);
  assert.equal(store.used(), before);
});

test('a write error other than a full store removes nothing', () => {
  const store = new FullStorage(1_000, { name: 'SecurityError', code: 18 });
  install(store);
  store.fill(CI);
  assert.deepEqual(warnings(() => savePageState('open')), []);
  assert.ok(store.getItem(CI));
});

test('the start-up step removes the old CI cache and nothing else', () => {
  const others = [DRAFT, 'tt-admin-ci-feature-stack-v1:admin', 'tt-admin-ci-collapsed-sections-v1:admin', 'tt-page-state:u1:page', 'tt-thing-v2-a', 'other'];
  for (const key of [CI, `${CI}-2`, ...others]) storage().setItem(key, 'x');
  removeRetiredLocalCaches();
  assert.deepEqual(keysUnder(''), others);
});

test('an oversized cache is left out or reduced, and other data is always written', () => {
  const big = 'x'.repeat(MAX_LOCAL_CACHE_CHARS);
  writeLocalCache('tt-actions-u1', ['old']);
  writeLocalCache('tt-actions-u1', [big]);
  assert.equal(storage().getItem('tt-actions-u1'), null);
  writeLocalCache('tt-things-v2-u1', { view: 'list', folders: big }, { view: 'list', folderMeta: big }, { view: 'list' });
  assert.deepEqual(readLocalCache('tt-things-v2-u1'), { view: 'list' });
  writeLocalCache('tt-settings-preview:u1', big);
  assert.equal(readLocalCache('tt-settings-preview:u1'), big);
});
