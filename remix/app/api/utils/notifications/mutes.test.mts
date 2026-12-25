import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

// One small in-memory collection stands in for Mongo, so the service, the route
// and the notification emitter all run against the same rows.
let rows: any[] = [];
let prefs: Record<string, Record<string, any>> = {};
let viewer: { id: string } | null = { id: 'wren' };
let pushes: any[] = [];

const keyOf = (value: any) => (value?.toString ? value.toString('hex') : String(value));
const valuesAt = (row: any, path: string): any[] => {
	const value = path.split('.').reduce((at, part) => at?.[part], row);
	return Array.isArray(value) ? value : [value ?? null];
};
const same = (a: any, b: any) => keyOf(a) === keyOf(b);
const matches = (row: any, filter: any): boolean =>
	Object.entries(filter).every(([path, want]: [string, any]) => {
		if (path === '$or') return want.some((part: any) => matches(row, part));
		if (path === '$and') return want.every((part: any) => matches(row, part));
		if (path === '$nor') return !want.some((part: any) => matches(row, part));
		const have = valuesAt(row, path);
		if (want instanceof Date) return have.some((value) => +value === +want);
		if (want && typeof want === 'object' && !want._bsontype)
			return Object.entries(want).every(([op, value]: [string, any]) => {
				if (op === '$in') return have.some((entry) => value.some((candidate: any) => same(entry, candidate)));
				if (op === '$nin') return !have.some((entry) => value.includes(entry));
				if (op === '$ne') return !have.some((entry) => entry === value);
				if (op === '$exists') return (have[0] !== null) === value;
				if (op === '$lt') return have[0] !== null && have[0] < value;
				if (op === '$gt') return have[0] !== null && have[0] > value;
				throw new Error(`The fake collection has no ${op}`);
			});
		return have.some((value) => same(value, want ?? null));
	});
const things = {
	async insertOne(doc: any) {
		if (rows.some((row) => row.uniqueKeys?.some((key: any) => doc.uniqueKeys?.some((other: any) => same(key, other))))) throw Object.assign(new Error('duplicate'), { code: 11000 });
		rows.push({ ...doc, crystal: { ...doc.crystal } });
	},
	findOne: async (filter: any) => rows.find((row) => matches(row, filter)) || null,
	countDocuments: async (filter: any) => rows.filter((row) => matches(row, filter)).length,
	async updateOne(filter: any, update: any) {
		const row = rows.find((candidate) => matches(candidate, filter));
		for (const [path, value] of Object.entries(update.$set)) if (row) path.startsWith('crystal.') ? (row.crystal[path.slice(8)] = value) : (row[path] = value);
	},
	async deleteMany(filter: any) {
		const before = rows.length;
		rows = rows.filter((row) => !matches(row, filter));
		return { deletedCount: before - rows.length };
	},
	find(filter: any) {
		let found = rows.filter((row) => matches(row, filter));
		const cursor: any = {
			sort: () => ((found = found.sort((a, b) => +b.createdAt - +a.createdAt || (a.shareId < b.shareId ? -1 : 1))), cursor),
			limit: (count: number) => ((found = found.slice(0, count)), cursor),
			project: () => cursor,
			toArray: async () => found
		};
		return cursor;
	}
};
const users = { find: () => ({ project: () => ({ toArray: async () => [] }), toArray: async () => [] }) };
const at = (path: string) => new URL(path, import.meta.url).href;
mock.module(at('../mongodb/collections.ts'), {
	namedExports: { getHomeThingsCollection: async () => things, getUsersCollection: async () => users, withHomeMongoTransaction: async (fn: any) => fn({}) }
});
mock.module(at('../auth/users.ts'), {
	namedExports: {
		getUserNotificationPrefs: async (id: string) => prefs[id] || {},
		setUserNotificationPrefs: async (id: string, patch: any) => void (prefs[id] = { ...prefs[id], ...patch })
	}
});
mock.module(at('../auth/getCurrentUser.ts'), { namedExports: { getCurrentUser: async () => viewer } });
mock.module(at('../rateLimit/enforce.ts'), { namedExports: { enforceRateLimit: async () => ({ allowed: true }), rateLimitedResponseInit: () => ({ status: 429 }) } });
mock.module(at('./emails.ts'), { namedExports: { emailNotificationsBulk: async () => {}, maybeEmailNotification: async () => {} } });
mock.module(at('./apns.ts'), { namedExports: { sendNotificationPush: async (input: any) => void pushes.push(input) } });

const { addNotificationMutes, listNotificationMutes, removeNotificationMutes, removeWholeTypeMutes } = await import('./mutes');
const { emitNotification, emitSystemNotificationOnce, listNotifications } = await import('./notifications');
const { action, loader } = await import('../../../routes/api/v1/notifications/mutes/_mutes');

const actor = (id: string) => ({ id, username: id, displayName: id, avatarUrl: null });
const comment = (from: string, post: string, recipientId = 'wren') =>
	emitNotification({ recipientId, type: 'comment', actor: actor(from), targetId: `${from}-${post}-${rows.length}`, postId: post, preview: 'A made-up comment' } as any);
const bell = async (id = 'wren', query: any = {}) => (await listNotifications(id, query)) as any;
const call = async (method: string, body?: any, query = '') => {
	const request = new Request(`https://example.test/api/v1/notifications/mutes${query}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
	const response = (await (method === 'GET' ? loader({ request }) : action({ request }))) as Response;
	return { status: response.status, body: await response.json() };
};

beforeEach(() => {
	rows = [];
	prefs = {};
	pushes = [];
	viewer = { id: 'wren' };
});

test('one person of one type: no bell row, badge or push, and the history keeps it', async () => {
	await comment('ada', 'post-1');
	assert.equal(pushes.length, 1);
	const added = await addNotificationMutes('wren', [{ type: 'comment', actorId: 'ada' }]);
	assert.ok(added.ok && added.mutes[0].actorId === 'ada');
	await comment('ada', 'post-2');
	await comment('bo', 'post-1');
	assert.deepEqual(pushes.map((push) => push.actor.id), ['ada', 'bo']);
	const shown = await bell();
	assert.deepEqual(shown.notifications.map((item: any) => item.actorId), ['bo']);
	assert.equal(shown.unreadCount, 1);
	assert.equal((await bell('wren', { history: '1' })).notifications.length, 3, 'nothing is lost');
	// Turning it back on shows them again.
	assert.ok(added.ok);
	await removeNotificationMutes('wren', { ids: added.mutes.map((mute) => mute.id) });
	assert.equal((await bell()).notifications.length, 3);
});

test('one post stays quiet for everyone, and another account is not affected', async () => {
	await addNotificationMutes('wren', [{ type: 'comment', subType: 'post-1' }]);
	await comment('ada', 'post-1');
	await comment('ada', 'post-2');
	await comment('ada', 'post-1', 'cleo');
	assert.deepEqual(pushes.map((push) => [push.recipientId, push.postId]), [['wren', 'post-2'], ['cleo', 'post-1']]);
	assert.deepEqual((await bell()).notifications.map((item: any) => item.postId), ['post-2']);
	assert.equal((await bell('cleo')).notifications.length, 1);
});

test('a whole type and its push switch agree in both directions', async () => {
	const added = await addNotificationMutes('wren', [{ type: 'comment' }]);
	assert.equal(prefs.wren.comment, false);
	assert.ok(added.ok);
	await removeNotificationMutes('wren', { ids: [added.mutes[0].id] });
	assert.equal(prefs.wren.comment, true);

	// A switch that was already off stays off when the mute goes.
	prefs.wren.reply = false;
	await addNotificationMutes('wren', [{ type: 'reply' }]);
	await removeNotificationMutes('wren', { all: true });
	assert.equal(prefs.wren.reply, false);

	// Turning the switch on in Settings ends the whole-type mute only.
	await comment('ada', 'post-1');
	await addNotificationMutes('wren', [{ type: 'comment' }, { type: 'comment', actorId: 'ada' }]);
	await removeWholeTypeMutes('wren', ['comment']);
	const left = await listNotificationMutes('wren');
	assert.ok(left.ok && left.mutes.length === 1 && left.mutes[0].actorId === 'ada');
});

test('a system note turned off by title is saved without a push', async () => {
	const note = (title: string, id: string) => emitSystemNotificationOnce({ recipientId: 'wren', type: 'lopu-reminder', title }, id, async () => true);
	await addNotificationMutes('wren', [{ type: 'lopu-reminder', subType: 'water the plants' }]);
	assert.equal(await note('Water the plants 🌱', 'one'), true);
	assert.equal(await note('Call the bank', 'two'), true);
	assert.deepEqual(pushes.map((push) => push.title), ['Call the bank']);
	assert.deepEqual((await bell()).notifications.map((item: any) => item.title), ['Call the bank']);
	assert.equal((await bell('wren', { history: '1' })).notifications.length, 2);
	// The push switch itself also only stops delivery.
	prefs.wren = { 'lopu-reminder': false };
	assert.equal(await note('Call the bank', 'three'), true);
	assert.equal(pushes.length, 1);
	assert.ok(rows.some((row) => row.shareId === 'three'));
});

test('the API refuses strangers, malformed mutes and unknown people', async () => {
	viewer = null;
	for (const method of ['GET', 'POST', 'DELETE']) assert.equal((await call(method, method === 'GET' ? undefined : { all: true })).status, 401);
	viewer = { id: 'wren' };
	assert.equal((await call('PATCH', {})).status, 405);
	for (const body of [{}, { mutes: [] }, { mutes: [{ type: 'NOPE!' }] }, { mutes: [{ type: 'system-message' }] }, { mutes: [{ type: 'login-success', actorId: 'ada' }] }]) assert.equal((await call('POST', body)).status, 400);
	assert.equal((await call('POST', { mutes: [{ type: 'comment', actorId: 'a-stranger' }] })).status, 404, 'a mute never looks up an unrelated account');
	assert.equal((await call('DELETE', {})).status, 400);
	assert.equal((await call('GET', undefined, '?cursor=broken')).status, 400);
	assert.equal(rows.length, 0);
});

test('adding twice keeps one row, and another account can neither see nor remove it', async () => {
	const first = await call('POST', { mutes: [{ type: 'toast:info', subType: 'file sync', label: 'File sync has started' }] });
	const again = await call('POST', { mutes: [{ type: 'toast:info', subType: 'file sync' }] });
	assert.equal(first.status, 200);
	assert.equal(again.body.mutes[0].id, first.body.mutes[0].id);
	assert.equal(again.body.mutes[0].label, 'File sync has started');
	assert.equal(rows.length, 1);
	assert.deepEqual(rows[0].acl, ['tt:user']);
	viewer = { id: 'cleo' };
	assert.deepEqual((await call('GET')).body.mutes, []);
	assert.equal((await call('DELETE', { ids: [first.body.mutes[0].id] })).body.removed, 0);
	assert.equal((await call('DELETE', { all: true })).body.removed, 0);
	viewer = { id: 'wren' };
	assert.equal((await call('DELETE', { ids: [first.body.mutes[0].id] })).body.removed, 1);
});

test('a long sub type is one row per account, and two accounts do not collide', async () => {
	const long = { type: 'toast:info', subType: 'a'.repeat(200) };
	for (const owner of ['wren', 'cleo', 'wren']) assert.ok((await addNotificationMutes(owner, [long])).ok);
	assert.deepEqual(rows.map((row) => row.ownerId).sort(), ['cleo', 'wren']);
	assert.ok(rows.every((row) => row.uniqueKeys[0].length() < 160));
	assert.ok((await addNotificationMutes('wren', [{ ...long, subType: `${'a'.repeat(199)}b` }])).ok);
	assert.equal(rows.length, 3, 'the last letter still counts');
});

test('the list pages without a cap', async () => {
	await call('POST', { mutes: Array.from({ length: 130 }, (_, index) => ({ type: 'toast:info', subType: `kind ${index}` })) });
	const seen = new Set<string>();
	let cursor: string | null = '';
	let pages = 0;
	do {
		const page: any = await call('GET', undefined, `?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
		page.body.mutes.forEach((mute: any) => seen.add(mute.id));
		cursor = page.body.nextCursor;
		pages++;
	} while (cursor && pages < 9);
	assert.equal(pages, 3);
	assert.equal(seen.size, 130);
});
