import assert from 'node:assert/strict';
import test from 'node:test';
import {
	beginPageState,
	changedKeys,
	clearSignedInPageState,
	keepPageState,
	notePageState,
	persistedStateKey,
	persistModeOf,
	readPersistedItemStates,
	readPersistedPageState,
	writePersistedItemStates,
	writePersistedPageState,
	type CompleteList,
	type ItemStateHome,
	type PersistMode,
	type PersistStores
} from './persistedPageState';

class MemoryStore {
	data = new Map<string, string>();
	get length() {
		return this.data.size;
	}
	key(index: number) {
		return [...this.data.keys()][index] ?? null;
	}
	getItem(key: string) {
		return this.data.has(key) ? (this.data.get(key) as string) : null;
	}
	setItem(key: string, value: string) {
		this.data.set(key, String(value));
	}
	removeItem(key: string) {
		this.data.delete(key);
	}
}

const stores = () => {
	const local = new MemoryStore();
	const session = new MemoryStore();
	return { local, session, stores: { local, session } as PersistStores };
};

test('persist modes and the keys an operation changes', () => {
	assert.deepEqual(persistModeOf({ persist: 'local' }), { storage: 'local', scope: 'page' });
	assert.deepEqual(persistModeOf({ persist: 'session', persistScope: 'suite' }), { storage: 'session', scope: 'suite' });
	assert.equal(persistModeOf({ persist: false }), false);
	assert.equal(persistModeOf({ persist: 'cookie' }), null);
	assert.equal(persistModeOf({}), null);
	assert.deepEqual(changedKeys({ op: 'set', key: 'sort' }), ['sort']);
	assert.deepEqual(changedKeys({ op: 'patch', values: { a: '1', b: '2' } }), ['a', 'b']);
	assert.deepEqual(changedKeys({ op: 'reset', keys: ['a', 3, 'b'] }), ['a', 'b']);
	assert.deepEqual(changedKeys({ op: 'query', params: { page: '2' } }), ['page']);
});

test('values round-trip per viewer, page and suite; empty values are forgotten', () => {
	const { local, session, stores: s } = stores();
	const modes = new Map<string, PersistMode | false>([
		['sort', { storage: 'local', scope: 'page' }],
		['body', { storage: 'session', scope: 'suite' }]
	]);
	writePersistedPageState(null, 'page-1', 'suite-a', modes, { sort: 'price', body: 'van', other: 'not persisted' }, s);
	assert.equal(local.getItem(persistedStateKey('page', null, 'page-1')), JSON.stringify({ sort: 'price' }));
	assert.equal(session.getItem(persistedStateKey('suite', null, 'suite-a')), JSON.stringify({ body: 'van' }));
	assert.ok(persistedStateKey('page', null, 'page-1').includes(':anon:'));

	const read = readPersistedPageState(null, 'page-1', 'suite-a', s);
	assert.deepEqual(read.values, { sort: 'price', body: 'van' });
	assert.deepEqual(read.modes.get('body'), { storage: 'session', scope: 'suite' });

	// Another page of the same suite sees the suite value only.
	assert.deepEqual(readPersistedPageState(null, 'page-2', 'suite-a', s).values, { body: 'van' });
	// Another viewer sees nothing.
	assert.deepEqual(readPersistedPageState('user-2', 'page-1', 'suite-a', s).values, {});

	// Clearing a value removes it; forgetting a key removes it.
	writePersistedPageState(null, 'page-1', 'suite-a', new Map([['sort', { storage: 'local', scope: 'page' }]]), { sort: '' }, s);
	assert.equal(local.getItem(persistedStateKey('page', null, 'page-1')), null);
	writePersistedPageState(null, 'page-1', 'suite-a', new Map([['body', false]]), { body: 'van' }, s);
	assert.equal(session.getItem(persistedStateKey('suite', null, 'suite-a')), null);
});

test('moving a key to another store removes the old copy; session and page slots win', () => {
	const { local, session, stores: s } = stores();
	writePersistedPageState('u1', 'p', 's', new Map([['tab', { storage: 'local', scope: 'suite' }]]), { tab: 'a' }, s);
	session.setItem(persistedStateKey('page', 'u1', 'p'), JSON.stringify({ tab: 'b' }));
	assert.equal(readPersistedPageState('u1', 'p', 's', s).values.tab, 'b');
	writePersistedPageState('u1', 'p', 's', new Map([['tab', { storage: 'session', scope: 'page' }]]), { tab: 'c' }, s);
	assert.equal(local.getItem(persistedStateKey('suite', 'u1', 's')), null);
	assert.equal(session.getItem(persistedStateKey('page', 'u1', 'p')), JSON.stringify({ tab: 'c' }));
});

test('malformed, non-string and reserved stored values are ignored; storage failures never throw', () => {
	const { local, stores: s } = stores();
	local.setItem(persistedStateKey('page', null, 'p'), '{"ok":"yes","n":3,"__proto__":"no","constructor":"no","bad key":"no"}');
	assert.deepEqual(readPersistedPageState(null, 'p', null, s).values, { ok: 'yes' });
	local.setItem(persistedStateKey('page', null, 'q'), '{not json');
	assert.deepEqual(readPersistedPageState(null, 'q', null, s).values, {});
	const throwing = {
		getItem() {
			throw new Error('denied');
		},
		setItem() {
			throw new Error('full');
		},
		removeItem() {
			throw new Error('denied');
		}
	};
	assert.doesNotThrow(() => readPersistedPageState(null, 'p', null, { local: throwing, session: null }));
	assert.doesNotThrow(() => writePersistedPageState(null, 'p', null, new Map([['a', { storage: 'local', scope: 'page' }]]), { a: '1' }, { local: throwing, session: null }));
});

test('sign-out removes signed-in copies and keeps signed-out visitor preferences', () => {
	const { local, session } = stores();
	const previous = (globalThis as { window?: unknown }).window;
	(globalThis as { window?: unknown }).window = { localStorage: local, sessionStorage: session };
	try {
		local.setItem(persistedStateKey('page', 'u1', 'p'), '{"a":"1"}');
		local.setItem(persistedStateKey('page', null, 'p'), '{"a":"2"}');
		session.setItem(persistedStateKey('suite', 'u1', 's'), '{"b":"1"}');
		local.setItem('tt-theme', 'dark');
		clearSignedInPageState();
		assert.equal(local.getItem(persistedStateKey('page', 'u1', 'p')), null);
		assert.equal(session.getItem(persistedStateKey('suite', 'u1', 's')), null);
		assert.equal(local.getItem(persistedStateKey('page', null, 'p')), '{"a":"2"}');
		assert.equal(local.getItem('tt-theme'), 'dark');
	} finally {
		(globalThis as { window?: unknown }).window = previous;
	}
});

/** One open tab: it reads the store when it opens, as webpageRuntime does, and
 * then keeps its own copy of the page state. */
const openTab = (s: PersistStores, address: Record<string, string> = {}) => {
	const stored = readPersistedPageState('u1', 'p', 's', s);
	let query: Record<string, string> = { ...stored.values, ...address };
	const kept = beginPageState(stored, query);
	const draw = () => keepPageState(kept, 'u1', 'p', 's', query, s);
	draw();
	return {
		set: (key: string, value: string, persist: Record<string, unknown> = {}) => {
			notePageState(kept, { op: 'set', key, ...persist });
			query = { ...query, [key]: value };
			draw();
		}
	};
};

for (const [name, persist] of Object.entries({
	page: { persist: 'local' },
	suite: { persist: 'local', persistScope: 'suite' },
	session: { persist: 'session' }
}))
	test(`two tabs of one page: each stores only the keys it changed (${name})`, () => {
		const { stores: s } = stores();
		const values = () => readPersistedPageState('u1', 'p', 's', s).values;
		openTab(s).set('town', 'no', persist);
		const a = openTab(s);
		const b = openTab(s);
		a.set('town', 'yes');
		b.set('clock', '1');
		assert.deepEqual(values(), { town: 'yes' }, 'a key without persist changes nothing stored');
		b.set('sort', 'price', persist);
		assert.deepEqual(values(), { town: 'yes', sort: 'price' }, 'another remembered key leaves town alone');
		b.set('sort', '');
		assert.deepEqual(values(), { town: 'yes' }, 'an emptied value removes only its key');
		a.set('sort', 'name', persist);
		b.set('town', 'no', { persist: false });
		assert.deepEqual(values(), { sort: 'name' }, 'persist: false removes only its key');
		a.set('town', 'back', persist);
		b.set('town', 'b only');
		assert.deepEqual(values(), { sort: 'name', town: 'back' }, 'a forgotten key is forgotten once');
	});

test('a tab writes nothing on opening, and a step with persist writes even an unchanged value', () => {
	const { local, stores: s } = stores();
	openTab(s).set('town', 'no', { persist: 'local' });
	const b = openTab(s);
	openTab(s).set('town', 'yes');
	b.set('town', 'no', { persist: 'local' });
	assert.equal(readPersistedPageState('u1', 'p', 's', s).values.town, 'no');
	let writes = 0;
	const write = local.setItem.bind(local);
	local.setItem = (key, value) => { writes++; write(key, value); };
	openTab(s).set('clock', '1');
	assert.equal(writes, 0);
	b.set('town', 'no', { persist: 'session' });
	assert.equal(local.length, 0, 'a move to the other store takes the old copy away');
});

test('an address value is stored once; stored keys the page could not show stay', () => {
	const { stores: s } = stores();
	const town = () => readPersistedPageState('u1', 'p', 's', s).values.town;
	openTab(s).set('town', 'no', { persist: 'local' });
	const linked = openTab(s, { town: 'maybe' });
	assert.equal(town(), 'maybe');
	openTab(s).set('town', 'yes');
	linked.set('clock', '1');
	assert.equal(town(), 'yes');
	// Too many keys for the page's limit: it shows the address alone.
	const kept = beginPageState(readPersistedPageState('u1', 'p', 's', s), { other: '1' });
	keepPageState(kept, 'u1', 'p', 's', { other: '1' }, s);
	assert.equal(town(), 'yes');
});

const LOCAL: PersistMode = { storage: 'local', scope: 'page' };
const home = (over: Partial<ItemStateHome> = {}): ItemStateHome => ({ viewerId: 'u1', pageId: 'p1', suiteKey: 'suite-a', instance: 'block:list', suiteInstance: 'component:list', ...over });
const change = (item: string, key: string, value: unknown, mode: PersistMode | false = LOCAL) => new Map([[item, new Map([[key, { mode, value }]])]]);
/** A load of the whole list that was asked for after everything written so far. */
const whole = (items: string[], over: Partial<CompleteList> = {}): CompleteList => ({ began: Date.now() + 1_000, from: 'source-1', has: (item) => items.includes(item), ...over });
const NONE = new Map();

test('item state round-trips with its types, per viewer, page and place; the page record is untouched', () => {
	const { local, session, stores: s } = stores();
	writePersistedPageState('u1', 'p1', 'suite-a', new Map([['sort', LOCAL]]), { sort: 'price' }, s);
	writePersistedItemStates(home(), change('stop-1', 'folded', true), null, undefined, s);
	writePersistedItemStates(home(), change('stop-1', 'tab', 2, { storage: 'session', scope: 'page' }), null, undefined, s);
	writePersistedItemStates(home(), change('stop-2', 'folded', false, { storage: 'local', scope: 'suite' }), null, undefined, s);
	const read = readPersistedItemStates(home(), undefined, s);
	assert.deepEqual(read.states, { 'stop-1': { folded: true, tab: 2 }, 'stop-2': { folded: false } });
	assert.deepEqual(read.modes.get('stop-1')!.get('tab'), { storage: 'session', scope: 'page' });
	assert.equal(session.length, 1);
	assert.deepEqual(readPersistedPageState('u1', 'p1', 'suite-a', s).values, { sort: 'price' });

	// Another account, a signed-out visitor, another page and another list on
	// the page with the same item keys see none of it.
	for (const other of [{ viewerId: 'u2' }, { viewerId: null }, { pageId: 'p2', suiteKey: null }, { instance: 'block:other', suiteInstance: 'component:other' }])
		assert.deepEqual(readPersistedItemStates(home(other), undefined, s).states, {}, JSON.stringify(other));
	// Suite scope follows the Component to the suite's other pages.
	assert.deepEqual(readPersistedItemStates(home({ pageId: 'p2', instance: 'block:elsewhere' }), undefined, s).states, { 'stop-2': { folded: false } });
	assert.ok([...local.data.keys()].every((key) => key.startsWith('tt-page-state:u1:') || key.startsWith('tt-suite-state:u1:')), 'signing out clears every record');
});

test('a value cleared to "" or forgotten leaves storage, and the last one takes the record with it', () => {
	const { local, stores: s } = stores();
	writePersistedItemStates(home(), new Map([['a', new Map([['folded', { mode: LOCAL, value: true }], ['note', { mode: LOCAL, value: 'x' }]])]]), null, undefined, s);
	writePersistedItemStates(home(), change('a', 'note', ''), null, undefined, s);
	assert.deepEqual(readPersistedItemStates(home(), undefined, s).states, { a: { folded: true } });
	writePersistedItemStates(home(), change('a', 'folded', true, false), null, undefined, s);
	assert.equal(local.length, 0);
	// Asking for the other store moves the value.
	writePersistedItemStates(home(), change('a', 'folded', true), null, undefined, s);
	writePersistedItemStates(home(), change('a', 'folded', true, { storage: 'session', scope: 'page' }), null, undefined, s);
	assert.equal(local.length, 0);
	assert.deepEqual(readPersistedItemStates(home(), undefined, s).states, { a: { folded: true } });
});

test('only a later load of the whole list from the same source drops an item, and only one it had before', () => {
	const { stores: s } = stores();
	const items = () => Object.keys(readPersistedItemStates(home(), undefined, s).states).sort();
	for (const item of ['a', 'b', 'elsewhere']) writePersistedItemStates(home(), change(item, 'folded', true), null, undefined, s);
	writePersistedItemStates(home(), NONE, whole(['a', 'b', 'c']), undefined, s);
	assert.deepEqual(items(), ['a', 'b', 'elsewhere'], 'an item no whole list has had stays');
	writePersistedItemStates(home(), NONE, whole(['a', 'c'], { from: 'source-2' }), undefined, s);
	assert.deepEqual(items(), ['a', 'b', 'elsewhere'], 'another source says nothing about b');
	writePersistedItemStates(home(), NONE, whole(['a', 'b']), undefined, s);
	writePersistedItemStates(home(), NONE, whole(['a'], { began: Date.now() - 1_000 }), undefined, s);
	assert.deepEqual(items(), ['a', 'b', 'elsewhere'], 'a load asked for before b was written says nothing about it');
	writePersistedItemStates(home(), NONE, whole(['a']), undefined, s);
	assert.deepEqual(items(), ['a', 'elsewhere'], 'b left the list');
});

test('a list that keeps replacing its items does not grow the record', () => {
	const { stores: s } = stores();
	for (let day = 0; day < 200; day++) writePersistedItemStates(home(), change(`day-${day}`, 'folded', true), whole([`day-${day}`]), undefined, s);
	assert.deepEqual(Object.keys(readPersistedItemStates(home(), undefined, s).states), ['day-199']);
});

test('another tab’s items survive a write', () => {
	const { stores: s } = stores();
	readPersistedItemStates(home(), undefined, s);
	writePersistedItemStates(home(), change('from-tab-2', 'folded', true), null, undefined, s);
	writePersistedItemStates(home(), change('from-tab-1', 'folded', true), null, undefined, s);
	assert.deepEqual(Object.keys(readPersistedItemStates(home(), undefined, s).states).sort(), ['from-tab-1', 'from-tab-2']);
});

test('reserved names, hostile shapes and broken stores are ignored', () => {
	const { local, stores: s } = stores();
	const key = `${persistedStateKey('page', 'u1', 'p1')}:items:block:list`;
	local.setItem(key, '{"items":{"__proto__":{"values":{"polluted":true}},"constructor":{"values":{"polluted":true}},"ok":{"values":{"folded":true},"at":"x"},"bad":{"values":{"__proto__":true}},"deep":{"values":{"a":{"b":1}}},"empty":null},"from":7}');
	const { states } = readPersistedItemStates(home(), undefined, s);
	assert.deepEqual(Object.keys(states), ['ok']);
	assert.equal(({} as any).polluted, undefined);
	assert.equal((states as any).toString, Object.prototype.toString);
	// Names every object inherits are ordinary item keys.
	writePersistedItemStates(home(), change('toString', 'folded', true), null, undefined, s);
	assert.deepEqual(readPersistedItemStates(home(), undefined, s).states.toString, { folded: true });
	for (const raw of ['{broken', '[]', '"text"', '{"items":[1]}']) {
		local.setItem(key, raw);
		assert.deepEqual(readPersistedItemStates(home(), undefined, s).states, {}, raw);
	}
	const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
	writePersistedItemStates(home(), change('a', 'folded', true), null, undefined, { local: full, session: null });
	assert.deepEqual(readPersistedItemStates(home(), undefined, { local: null, session: null }).states, {});
});

test('signing out removes the signed-in viewers’ item state only', () => {
	const { local, session, stores: s } = stores();
	writePersistedItemStates(home(), change('a', 'folded', true), null, undefined, s);
	writePersistedItemStates(home({ viewerId: null }), change('a', 'folded', true), null, undefined, s);
	const before = (globalThis as any).window;
	(globalThis as any).window = { localStorage: local, sessionStorage: session };
	try {
		clearSignedInPageState();
	} finally {
		(globalThis as any).window = before;
	}
	assert.deepEqual(readPersistedItemStates(home(), undefined, s).states, {});
	assert.deepEqual(readPersistedItemStates(home({ viewerId: null }), undefined, s).states, { a: { folded: true } });
});
