import assert from 'node:assert/strict';
import test from 'node:test';
import { createUserBadgesStore, thingIdFromInput, USER_BADGES_BATCH, USER_BADGES_FRESH_MS, type PersistedUserBadges, type UserBadgesResponse } from './userBadgesCore';

const definition = (id: string) => ({ id, name: `Name ${id}`, description: null, thing: { label: id }, component: { render: { tag: 'span', children: ['{label}'] } } });
const answer = (users: Record<string, string[]>): UserBadgesResponse => ({
	ok: true,
	users: Object.fromEntries(Object.entries(users).map(([userId, badges]) => [userId, badges.map((badgeId) => ({ id: `${userId}-${badgeId}`, badgeId }))])),
	badges: Object.fromEntries(Object.values(users).flat().map((id) => [id, definition(id)]))
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

// A store whose frame, clock and server the test drives.
const setup = (held: Record<string, string[]> = {}, persistence?: { read: () => PersistedUserBadges | null; write: (value: PersistedUserBadges) => void }) => {
	const calls: string[][] = [];
	const state = { time: 1_000_000, fail: false, flushes: [] as (() => void)[], gate: null as Promise<void> | null };
	const store = createUserBadgesStore({
		load: async (userIds) => {
			calls.push(userIds);
			const response = answer(Object.fromEntries(userIds.map((userId) => [userId, held[userId] ?? []])));
			await state.gate;
			if (state.fail) throw new Error('offline');
			return response;
		},
		persistence,
		schedule: (flush) => void state.flushes.push(flush),
		now: () => state.time
	});
	const frame = async () => {
		state.flushes.splice(0).forEach((flush) => flush());
		await settle();
	};
	return { store, calls, state, held, frame };
};

const ids = (badges: ReturnType<ReturnType<typeof createUserBadgesStore>['get']>) => badges?.map((item) => item.badge.id);

test('names asked for in one frame share one request, and later asks for the same people send none', async () => {
	const { store, calls, frame } = setup({ a: ['one'], b: ['one', 'two'] });
	store.request('a');
	store.request('b');
	store.request('a');
	assert.equal(store.get('a'), undefined, 'nothing is known before the answer');
	await frame();
	assert.deepEqual(calls, [['a', 'b']]);
	assert.deepEqual(ids(store.get('a')), ['one']);
	assert.deepEqual(ids(store.get('b')), ['one', 'two']);
	store.request('a');
	await frame();
	assert.equal(calls.length, 1);
});

test('a request already on its way is shared', async () => {
	const { store, calls, state, frame } = setup({ a: ['one'] });
	let release = () => {};
	state.gate = new Promise((resolve) => (release = resolve));
	store.request('a');
	await frame();
	store.request('a');
	await frame();
	assert.equal(calls.length, 1);
	release();
	await settle();
	assert.deepEqual(ids(store.get('a')), ['one']);
});

test('a long list of people is split into batches without dropping anyone', async () => {
	const { store, calls, frame } = setup();
	const people = Array.from({ length: USER_BADGES_BATCH * 2 + 1 }, (_, index) => `u${index}`);
	people.forEach(store.request);
	await frame();
	assert.deepEqual(calls.map((batch) => batch.length), [USER_BADGES_BATCH, USER_BADGES_BATCH, 1]);
	assert.deepEqual(calls.flat(), people);
	for (const person of people) assert.deepEqual(store.get(person), []);
});

test('having no badges is remembered too, until it goes stale', async () => {
	const { store, calls, state, frame } = setup();
	store.request('a');
	await frame();
	assert.deepEqual(store.get('a'), []);
	store.request('a');
	await frame();
	assert.equal(calls.length, 1);
	state.time += USER_BADGES_FRESH_MS;
	store.request('a');
	await frame();
	assert.equal(calls.length, 2);
});

test('a failed refresh keeps the last badges and does not loop', async () => {
	const { store, calls, state, frame } = setup({ a: ['one'] });
	store.request('a');
	await frame();
	state.time += USER_BADGES_FRESH_MS;
	state.fail = true;
	store.request('a');
	await frame();
	assert.deepEqual(ids(store.get('a')), ['one']);
	assert.equal(store.failed('a'), true);
	store.request('a');
	await frame();
	assert.equal(calls.length, 2, 'no retry straight after a failure');
	state.fail = false;
	state.time += USER_BADGES_FRESH_MS;
	store.request('a');
	await frame();
	assert.equal(calls.length, 3);
	assert.equal(store.failed('a'), false);
});

test('an unchanged answer keeps the same list, so no name redraws', async () => {
	const { store, state, frame } = setup({ a: ['one'] });
	store.request('a');
	await frame();
	const first = store.get('a');
	state.time += USER_BADGES_FRESH_MS;
	store.request('a');
	await frame();
	assert.equal(store.get('a'), first);
});

test('a change reads again at once, and the older answer still on its way is ignored', async () => {
	const { store, state, held, frame } = setup({ a: ['old'] });
	let release = () => {};
	state.gate = new Promise((resolve) => (release = resolve));
	store.request('a');
	await frame();
	held.a = ['new'];
	state.gate = null;
	store.invalidate('a');
	await frame();
	assert.deepEqual(ids(store.get('a')), ['new']);
	release();
	await settle();
	assert.deepEqual(ids(store.get('a')), ['new']);
});

test('invalidating someone nobody asked about sends nothing', async () => {
	const { store, calls, frame } = setup();
	store.invalidate('stranger');
	await frame();
	assert.equal(calls.length, 0);
});

test('hiding a badge paints at once and an older read cannot undo it', async () => {
	const { store, state, frame } = setup({ a: ['one'] });
	store.request('a');
	await frame();
	state.time += USER_BADGES_FRESH_MS;
	let release = () => {};
	state.gate = new Promise((resolve) => (release = resolve));
	store.request('a');
	await frame();
	store.setHidden('a', 'a-one', true);
	release();
	await settle();
	assert.equal(store.get('a')?.[0].hidden, true);
});

test('each viewer has a separate store and saved copy; a saved copy paints before any request', async () => {
	const disk = new Map<string, PersistedUserBadges>();
	const persistence = (viewer: string) => ({ read: () => disk.get(viewer) ?? null, write: (value: PersistedUserBadges) => void disk.set(viewer, JSON.parse(JSON.stringify(value))) });
	const first = setup({ a: ['private'], b: ['private'], c: [] }, persistence('viewer-1'));
	['a', 'b', 'c'].forEach(first.store.request);
	await first.frame();
	assert.deepEqual(Object.keys(disk.get('viewer-1')!.badges), ['private'], 'a shared badge is stored once');

	assert.equal(setup({}, persistence('viewer-2')).store.get('a'), undefined);

	const reload = setup({}, persistence('viewer-1'));
	assert.deepEqual(ids(reload.store.get('a')), ['private']);
	assert.equal(reload.store.get('c'), undefined, 'a person with no badges is not written to disk');
	reload.store.request('a');
	await reload.frame();
	assert.equal(reload.calls.length, 0, 'a fresh saved copy is not read again');
});

test('a Thing ID is read from an ID or a link to the Thing', () => {
	const id = '3f0c9a52-7d1e-4a7b-9c55-0a1b2c3d4e5f';
	for (const input of [id, `  ${id}\n`, `https://thingtime.com/thing/${id}`, `/thing/${id}?view=data#top`, `https://thingtime.com/post/${id}/`, `localhost:9999/p/${id}`]) assert.equal(thingIdFromInput(input), id, input);
	for (const input of ['https://thingtime.com/thing/ada/gold-badge', '/p/ada/gold-badge?view=data']) assert.equal(thingIdFromInput(input), 'ada/gold-badge', input);
	for (const input of ['', '  ', 'two words', 'ada/gold-badge', 'https://thingtime.com/profile/someone', 'https://thingtime.com/thing/', '/thing/%E0%A4%A']) assert.equal(thingIdFromInput(input), null, input);
});
