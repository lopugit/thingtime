import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { MongoClient } from 'mongodb';

// How often a visit to a shared page reads the database, through the real API of
// a disposable local stack. The second variable is that stack's own database,
// whose query profile is counted.
//   TT_SHARED_TEST_URL=http://127.0.0.1:<nitro> TT_SHARED_TEST_MONGO=mongodb://127.0.0.1:<mongod>/thingtime \
//     node --import tsx --test <this file>
const base = process.env.TT_SHARED_TEST_URL, mongo = process.env.TT_SHARED_TEST_MONGO;

type Account = { id: string; cookie: string };
type Thing = { id: string };

test('database reads of a shared page', { skip: !(base && mongo) && 'Set TT_SHARED_TEST_URL and TT_SHARED_TEST_MONGO to a disposable stack' }, async (t) => {
	for (const url of [base!, mongo!]) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost)$/);
	const request = async (path: string, method = 'GET', body?: unknown, account?: Account): Promise<{ status: number; data: any; cookie: string }> => {
		for (;;) {
			const response = await fetch(new URL(path, base), {
				method, headers: { 'Content-Type': 'application/json', ...(account ? { Cookie: account.cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {})
			});
			const data = await response.json();
			if (response.status !== 429) return { status: response.status, data, cookie: response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') };
			await new Promise((resolve) => setTimeout(resolve, 1000 * (Number(response.headers.get('retry-after')) || 30)));
		}
	};
	const signUp = async (): Promise<Account> => {
		const name = `reads${randomUUID().replace(/-/g, '').slice(0, 14)}`;
		const { status, data, cookie } = await request('/api/v1/auth/register', 'POST', { username: name, email: `${name}@example.invalid`, password: `${randomUUID()}Aa1!` });
		assert.equal(status, 200, data.error);
		return { id: data.user.id, cookie };
	};
	const author = await signUp(), visitor = await signUp(), other = await signUp();
	const client = await new MongoClient(mongo!, { appName: 'shared-page-reads-test', directConnection: true }).connect(), db = client.db();
	const created: [string, Account][] = [];
	t.after(async () => {
		await db.command({ profile: 0 });
		await client.close();
		for (const [id, account] of created.reverse()) await request('/api/v1/things', 'DELETE', { id }, account);
	});
	await db.command({ profile: 0 });
	await db.collection('system.profile').drop().catch(() => undefined);
	await db.createCollection('system.profile', { capped: true, size: 64 * 1024 * 1024 });
	await db.command({ profile: 2 });
	const made = () => db.collection('system.profile').countDocuments({ appName: { $ne: 'shared-page-reads-test' }, $or: [{ op: { $in: ['query', 'getmore'] } }, { op: 'command', $or: ['aggregate', 'count', 'distinct'].map((name) => ({ [`command.${name}`]: { $exists: true } })) }] });
	/** The lowest of a few visits, so other work of the server is not counted. */
	const reads = async (visit: () => Promise<unknown>) => {
		let lowest = Infinity;
		for (let visits = 0; visits < 4; visits += 1) {
			const before = await made();
			await visit();
			lowest = Math.min(lowest, await made() - before);
		}
		return lowest;
	};

	const { status, data: grouped } = await request('/api/v1/groups', 'POST', { name: 'Readers', memberIds: [author.id, visitor.id] }, other);
	assert.equal(status, 201, grouped.error);
	const key = `reads-${randomUUID().slice(0, 8)}`, everyone = ['tt:all'], nobody = ['tt:user'], group = ['tt:custom', `tt:group/${grouped.group.id}`];
	const save = async (account: Account, kind: string, crystal: Record<string, unknown>, acl: string[]): Promise<Thing> => {
		const { data } = await request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl }, account);
		assert.ok(data.thing, `${kind}: ${data.error}`);
		created.push([data.thing.id, account]);
		return data.thing;
	};
	const many = async (count: number, one: (index: number) => Promise<Thing>) => { const all: Thing[] = []; for (let index = 0; index < count; index += 1) all.push(await one(index)); return all; };
	let named = 0;
	const card = (account: Account, acl: string[]) => save(account, 'component', { name: 'Card', componentKey: `${key}-c${++named}`, version: 1, render: { tag: 'p', children: ['Card'] } }, acl);
	const schema = await save(author, 'schema', { name: key, fields: [{ name: 'title', type: 'string' }] }, everyone);
	const action = (things: Thing[]) => save(author, 'action', {
		name: 'Read', actionKey: `${key}-a${++named}`, version: 1, capabilities: things.length ? [{ capability: 'things.read', schemas: [schema.id] }] : [],
		steps: [...things.map(({ id }) => ({ op: 'things.get', id })), { op: 'return', value: things.length ? '$step.1.crystal.title' : 'done' }]
	}, nobody);
	const visits = async (parts: Thing[], run: Thing) => {
		const page = await save(author, 'webpage', { name: 'Page', blocks: [
			...parts.map(({ id }, index) => ({ id: `p${index}`, type: 'component', component: id })),
			{ id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': run.id } }
		] }, everyone);
		return {
			resolve: await reads(async () => {
				const { status, data } = await request(`/api/v1/webpages/resolve?id=${page.id}`, 'GET', undefined, visitor);
				assert.deepEqual([status, data.components?.length], [200, parts.length], data.error);
			}),
			run: await reads(async () => {
				const { status, data } = await request('/api/v1/actions/run', 'POST', { action: run.id, inputs: {}, sharedRoot: page.id }, visitor);
				assert.deepEqual([status, data.status], [200, 'ok'], data.error);
			})
		};
	};

	const own = await many(50, () => card(author, nobody)), open = await many(10, () => card(other, everyone));
	const notes = await many(3, (index) => save(other, 'data', { schema: key, schemaId: schema.id, title: `Note ${index}` }, group)), lent = await many(3, () => card(other, group));
	const plain = await action([]), reading = await action(notes);
	// A part of another person that is named by its id needs one more read for each
	// level of the page: its author may have used that text as a name.
	// The last page also reads, on each visit, what its author may read now.
	for (const [name, parts, run, most] of [
		['50 own Components', own, plain, { resolve: 23, run: 19 }],
		['and 10 public Components of another person', [...own, ...open], plain, { resolve: 23, run: 21 }],
		['and 3 data Things shared with a group', [...own, ...open], reading, { resolve: 23, run: 40 }],
		['and 3 Components shared with a group', [...own, ...open, ...lent], reading, { resolve: 58, run: 46 }]
	] as const) {
		await t.test(name, async (t) => {
			const counted = await visits([...parts], run);
			t.diagnostic(`reads: page ${counted.resolve}, Action run ${counted.run}`);
			assert.ok(counted.resolve <= most.resolve, `the page read the database ${counted.resolve} times, more than ${most.resolve}`);
			assert.ok(counted.run <= most.run, `the run read the database ${counted.run} times, more than ${most.run}`);
		});
	}
});
