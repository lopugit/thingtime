import assert from 'node:assert/strict';
import test from 'node:test';
import {
	changedKeys,
	clearSignedInPageState,
	persistedStateKey,
	persistModeOf,
	readPersistedPageState,
	writePersistedPageState,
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
