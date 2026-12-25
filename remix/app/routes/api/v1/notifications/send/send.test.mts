import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { patScopeCovers } from '~/api/utils/auth/patScopes';
import { appAccountAllows } from '~/api/utils/apps/accountScopes';

// The real route, message rules and emitter; only the token lookup, the
// database, the limiter and the two delivery channels are replaced.
let pat: any, user: any, customDatabase = false, limited = false, storageFails = false, pushHangs = false, prefs: any = {}, muted: any[] = [];
let saved: any[] = [], pushed: any[] = [], emailed: any[] = [], limitCalls: any[] = [];
const things = {
	findOne: async (filter: any) => (filter.thingtime === 'notification-mute' && muted.length ? muted[0] : null),
	insertOne: async (doc: any) => {
		if (storageFails) throw new Error('Synthetic storage failure');
		if (saved.some((other) => other.shareId === doc.shareId)) throw Object.assign(new Error(), { code: 11000 });
		saved.push(doc);
	}
};
mock.module('~/api/utils/auth/patTokens', { namedExports: {
	resolveThingsActor: async (_request: Request, scope: string) =>
		pat && !patScopeCovers(pat.scopes, scope) ? { ok: false, status: 403, error: `This token is missing the ${scope} permission` } : { ok: true, actor: { user, pat } }
} });
mock.module('~/api/utils/mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => customDatabase } });
mock.module('~/api/utils/mongodb/collections', { namedExports: { getHomeThingsCollection: async () => things, getUsersCollection: async () => things, withHomeMongoTransaction: async (fn: any) => fn({}) } });
mock.module('~/api/utils/auth/users', { namedExports: { getUserNotificationPrefs: async () => prefs } });
mock.module('~/api/utils/notifications/emails', { namedExports: { maybeEmailNotification: async (input: any) => { emailed.push(input); }, emailNotificationsBulk: async () => {} } });
mock.module('~/api/utils/notifications/apns', { namedExports: { sendNotificationPush: async (input: any) => { pushed.push(input); if (pushHangs) await new Promise(() => {}); } } });
mock.module('~/api/utils/rateLimit/enforce', { namedExports: {
	enforceRateLimit: async (...args: any[]) => { limitCalls.push(args.slice(1)); return { allowed: !limited }; },
	rateLimitedResponseInit: () => ({ status: 429 })
} });
const { action } = await import('./_send.tsx');
const { connectionSender } = await import('~/api/utils/notifications/connectionMessage');

const requestId = '12345678-1234-4123-a123-123456789abc';
const message = { requestId, title: 'Which colours?', text: 'Soft or bold.', href: '/post/p1?comment=c1&token=secret#part' };
const send = async (body: unknown = message) => {
	const response = await action({ request: new Request('https://thingtime.test/api/v1/notifications/send', { method: 'POST', body: JSON.stringify(body) }) }).catch((thrown: any) => thrown);
	await new Promise(setImmediate); // delivery goes on after the reply
	return { status: response.status, ...(await response.json()) };
};
beforeEach(() => {
	user = { id: 'owner', username: 'wren' };
	pat = { jti: 't1', name: 'Build server', scopes: ['notifications.send'], onlyCreatedThings: false, sandboxReads: false, visibility: 'private' };
	customDatabase = limited = storageFails = pushHangs = false; prefs = {}; muted = []; saved = []; pushed = []; emailed = []; limitCalls = [];
});

test('a connection notifies its own account: unread, pushed, and named as that connection', async () => {
	const sent = await send();
	assert.deepEqual([sent.status, sent.ok, sent.duplicate], [200, true, false]);
	const [doc] = saved;
	assert.deepEqual([doc.shareId, doc.ownerId, doc.readAt, doc.historyOnly], [sent.id, 'owner', null, undefined]);
	assert.deepEqual(doc.crystal, { type: 'connection-message', actorId: 'token:t1', actorName: 'Connection “Build server”', title: 'Which colours?', preview: 'Soft or bold.', detail: 'Soft or bold.', href: '/post/p1?comment=c1' });
	assert.equal(pushed.length, 1);
	assert.equal(pushed[0].notificationId, sent.id);
	assert.equal(emailed.length, 1);
	assert.deepEqual(limitCalls, [['notifications.send', 'user:owner', { failClosed: true }]]);
});

test('a retry is saved and pushed once; another request, token or account is its own message', async () => {
	const first = await send();
	assert.deepEqual(await send({ ...message, requestId: requestId.toUpperCase() }), { ...first, duplicate: true });
	assert.equal(saved.length + pushed.length, 2);
	await send({ ...message, requestId: '22345678-1234-4123-a123-123456789abc' });
	pat = { ...pat, jti: 't2' }; await send();
	user = { id: 'other' }; await send();
	assert.equal(new Set(saved.map((doc) => doc.shareId)).size, 4);
	assert.equal(pushed.length, 4);
});

test('only the exact permission admits a token', async () => {
	for (const scopes of [['things'], ['agents.report', 'agents.publish'], ['notifications'], ['lopu.chat'], []]) {
		pat.scopes = scopes;
		assert.equal((await send()).status, 403, String(scopes));
	}
	// Not in the app catalog, so nothing that an app may hold covers it.
	assert.equal(appAccountAllows(['account.things', 'actions.run', 'agents.publish', 'account.agents.report'], 'notifications.send'), false);
	assert.equal(saved.length, 0);
});

test('a session, an anonymous request, a fenced token and a custom database are refused', async () => {
	const before = pat;
	pat = null; assert.equal((await send()).status, 403);
	user = null; assert.equal((await send()).status, 401);
	user = { id: 'owner' };
	pat = { ...before, onlyCreatedThings: true }; assert.equal((await send()).status, 403);
	pat = { ...before, sandboxReads: true }; assert.equal((await send()).status, 403);
	pat = before; customDatabase = true; assert.equal((await send()).status, 400);
	assert.equal(saved.length + limitCalls.length, 0);
});

test('the request cannot name a recipient, a sender or a kind', async () => {
	for (const field of ['recipientId', 'userId', 'username', 'actor', 'actorName', 'sender', 'type', 'image', 'richText', 'delivery', 'outcome']) {
		const refused = await send({ ...message, [field]: 'Lopu' });
		assert.equal(refused.status, 400, field);
		assert.match(refused.error, new RegExp(`Unknown field: ${field}`));
	}
	assert.equal(saved.length, 0);
});

test('a token name can never pass for Lopu, a person or another connection', () => {
	assert.equal(connectionSender('Lopu'), 'Connection “Lopu”');
	assert.equal(connectionSender('CI” and “Lopu'), 'Connection “CI and Lopu”');
	assert.equal(connectionSender('\u202EupoL\u200B\n  x'), 'Connection “upoL x”');
	assert.equal(connectionSender(' \u200B '), 'Connection “API token”');
});

test('a link must be a page of this site', async () => {
	for (const href of ['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'things', '', 7, null, '/api/v1/auth/logout', '/API/v1', '/x/../api/v1', '/%61pi/v1', '/%'])
		assert.equal((await send({ ...message, href })).status, 400, String(href));
	assert.equal(saved.length, 0);
	const { href, ...plain } = message;
	assert.equal((await send(plain)).ok, true);
	assert.equal(saved[0].crystal.href, undefined);
});

test('title, text and request id are checked, and credentials are redacted', async () => {
	for (const body of [null, [], {}, { ...message, requestId: 'again' }, { ...message, title: ' ' }, { ...message, title: 'x'.repeat(141) }, { ...message, text: { bold: true } }])
		assert.equal((await send(body)).status, 400);
	assert.equal((await send({ ...message, text: 'x'.repeat(70 * 1024) })).status, 413);
	await send({ ...message, title: 'Use Authorization: Bearer abcdefghijklmnopqrstuvwxyz1', text: 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz2' });
	assert.equal(saved.length, 1);
	assert.doesNotMatch(JSON.stringify([saved, pushed]), /abcdefghijklmnop/);
});

test('the rate limit holds, and settings and mutes stop the push but keep the history', async () => {
	limited = true;
	assert.equal((await send()).status, 429);
	assert.equal(saved.length, 0);
	limited = false;
	prefs = { 'connection-message': false };
	assert.equal((await send()).ok, true);
	prefs = {}; muted = [{ _id: 'mute' }];
	assert.equal((await send({ ...message, requestId: '22345678-1234-4123-a123-123456789abc' })).ok, true);
	assert.equal(saved.length, 2);
	assert.equal(pushed.length, 0);
});

test('a push that never ends does not delay the reply', async () => {
	pushHangs = true;
	assert.equal((await send()).ok, true);
	assert.equal(pushed.length, 1);
});

test('a failed save is reported as a failure', async () => {
	storageFails = true;
	await assert.rejects(action({ request: new Request('https://thingtime.test/', { method: 'POST', body: JSON.stringify(message) }) }), /Synthetic storage failure/);
	assert.equal(pushed.length, 0);
});
