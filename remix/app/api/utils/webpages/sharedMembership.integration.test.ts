import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { waitToRetry } from '../../../tests/waitToRetry';

// What a shared page includes, through the real API of a disposable local stack.
//   TT_SHARED_TEST_URL=http://127.0.0.1:<nitro> node --import tsx --test <this file>
const base = process.env.TT_SHARED_TEST_URL;

type Account = { id: string; name: string; cookie: string };
type Thing = { id: string; crystal: Record<string, any> };

const request = async (path: string, method = 'GET', body?: unknown, account?: Account): Promise<{ status: number; data: any; cookie: string }> => {
	for (;;) {
		const response = await fetch(new URL(path, base), {
			method, headers: { 'Content-Type': 'application/json', ...(account ? { Cookie: account.cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {})
		});
		const data = await response.json();
		if (response.status !== 429) return { status: response.status, data, cookie: response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') };
		await waitToRetry(response, 30);
	}
};

test('what a shared page includes', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
	assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
	const signUp = async (): Promise<Account> => {
		const name = `shared${randomUUID().replace(/-/g, '').slice(0, 14)}`;
		const { status, data, cookie } = await request('/api/v1/auth/register', 'POST', { username: name, email: `${name}@example.invalid`, password: `${randomUUID()}Aa1!` });
		assert.equal(status, 200, data.error);
		return { id: data.user.id, name, cookie };
	};
	// The author writes the page. The writer shares an Action, the maker a Component, the keeper a Thing.
	const author = await signUp(), visitor = await signUp(), writer = await signUp(), maker = await signUp(), keeper = await signUp();
	const created: [string, Account][] = [];
	t.after(async () => { for (const [id, account] of created.reverse()) await request('/api/v1/things', 'DELETE', { id }, account); });
	const key = `shared-${randomUUID().slice(0, 8)}`;
	const everyone = ['tt:all'], nobody = ['tt:user'];
	const only = (...accounts: Account[]) => ['tt:custom', ...accounts.map(({ name }) => `tt:user/${name}`)];
	const save = async (account: Account, kind: string, crystal: Record<string, unknown>, acl: string[]): Promise<Thing> => {
		const { data } = await request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl }, account);
		assert.ok(data.thing, `${kind}: ${data.error}`);
		created.push([data.thing.id, account]);
		return data.thing;
	};
	const schema = await save(author, 'schema', { name: key, fields: [{ name: 'title', type: 'string' }] }, everyone);
	const note = (account: Account, title: string, acl: string[]) => save(account, 'data', { schema: key, schemaId: schema.id, title }, acl);
	let made = 0;
	const action = (account: Account, steps: { op: string; action?: string; [field: string]: unknown }[], acl: string[], extra = {}) =>
		save(account, 'action', { name: 'Read', actionKey: `${key}-a${++made}`, version: 1, capabilities: [{ capability: 'things.read', schemas: [schema.id, key] }, ...steps.filter((step) => step.action).map((step) => ({ capability: 'actions.invoke', actions: [step.action] }))], steps, ...extra }, acl);
	const reads = (account: Account, id: string, acl: string[], extra = {}) => action(account, [{ op: 'things.get', id }, { op: 'return', value: '$step.1.crystal.title' }], acl, extra);
	const card = (account: Account, reference: string | undefined, acl: string[], extra = {}) =>
		save(account, 'component', { name: 'Card', componentKey: `${key}-c${++made}`, version: 1, render: { tag: 'button', ...(reference ? { ttAction: reference } : {}), children: ['Go'] }, ...extra }, acl);
	const go = (reference: string) => ({ id: `b${++made}`, type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': reference } });
	const page = (blocks: unknown[], acl: string[]) => save(author, 'webpage', { name: 'Page', blocks }, acl);
	const part = (component: Thing, args?: unknown) => ({ id: `p${++made}`, type: 'component', component: component.id, ...(args ? { args } : {}) });

	const ways = () => [{}, { delegated: true, requestId: randomUUID() }, { delegated: true, load: true }];
	const run = (root: string, reference: string, account?: Account, extra = {}) => request('/api/v1/actions/run', 'POST', { action: reference, inputs: {}, sharedRoot: root, ...extra }, account);
	const includes = async (root: Thing, reference: Thing, value: string, account?: Account) => {
		const { status, data } = await run(root.id, reference.id, account);
		assert.deepEqual([status, data.status, data.result], [200, 'ok', value], data.error);
	};
	const notIncluded = async (root: Thing, reference: string) => {
		for (const how of ways()) {
			const { status, data } = await run(root.id, reference, visitor, how);
			assert.deepEqual([status, data.error], [404, 'This action is not included in the shared app'], JSON.stringify(how));
		}
	};
	// The same words as for an id that does not exist.
	const missing = async (root: Thing, reference: Thing, account: Account | null = visitor) => {
		for (const how of account ? ways() : [{}]) {
			const { status, data } = await run(root.id, reference.id, account ?? undefined, how);
			assert.deepEqual([status, data.status, data.error], [200, 'error', 'Step 1 get failed: Thing not found'], JSON.stringify(how));
		}
	};
	const mine = await note(visitor, 'mine', nobody);

	await t.test('an Action that only its visitor can read', async () => {
		const own = await reads(visitor, mine.id, nobody);
		for (const reference of [own.id, own.crystal.actionKey]) {
			await notIncluded(await card(author, reference, everyone, { source: { action: reference } }), reference);
			await notIncluded(await page([go(reference)], everyone), reference);
		}
		const { data } = await request(`/api/v1/actions/runs?action=${own.id}&limit=20`, 'GET', undefined, visitor);
		assert.equal(data.runs.length, 0);
	});

	await t.test('a data Thing: a stored id and the same id as an input give one answer', async () => {
		const stored = await reads(author, mine.id, everyone), typed = await reads(author, '$input.id', everyone, { inputs: [{ name: 'id', type: 'string' }] });
		const home = await page([go(stored.id), go(typed.id)], everyone);
		await missing(home, stored);
		await missing(home, await reads(author, `none-${key}`, everyone).then(async (none) => { await request('/api/v1/things', 'PATCH', { id: home.id, crystal: { blocks: [go(stored.id), go(typed.id), go(none.id)] } }, author); return none; }));
		const answer = await run(home.id, typed.id, visitor, { inputs: { id: mine.id } });
		assert.equal(answer.data.error, 'Step 1 get failed: Thing not found');
	});

	await t.test('a schema that only its visitor can read', async () => {
		const label = `${key}-own`, own = await save(visitor, 'schema', { name: label, fields: [{ name: 'title', type: 'string' }] }, nobody);
		const { data } = await request('/api/v1/things', 'POST', { thingtime: ['action'], acl: everyone, crystal: { name: 'Search', actionKey: `${key}-s`, version: 1, capabilities: [{ capability: 'things.read', schemas: [own.id] }], steps: [{ op: 'things.search', schema: own.id }, { op: 'return', value: '$step.1' }] } }, author);
		if (!data.thing) return; // refused at save
		created.push([data.thing.id, author]);
		const home = await page([go(data.thing.id)], everyone);
		assert.equal((await request(`/api/v1/things?id=${own.id}&sharedRoot=${home.id}`, 'GET', undefined, visitor)).status, 404);
	});

	await t.test('a Component that only its visitor can read, and what it names', async () => {
		const own = await reads(visitor, mine.id, nobody), inner = await card(visitor, own.id, nobody, { source: { action: own.id } }), shown = await card(author, undefined, everyone);
		const home = await page([part(inner), go(own.id), part(shown)], everyone);
		await notIncluded(home, own.id);
		assert.equal((await request(`/api/v1/things?id=${inner.id}&sharedRoot=${home.id}`, 'GET', undefined, visitor)).status, 404);
		const { status, data } = await request(`/api/v1/webpages/resolve?id=${home.id}`, 'GET', undefined, visitor);
		assert.deepEqual([status, data.refs[inner.id], data.refs[shown.id]], [200, null, shown.id]);
		assert.deepEqual(data.components.map(({ id }: Thing) => id), [shown.id]);
	});

	await t.test('an argument from the page chooses the reference', async () => {
		const own = await reads(visitor, mine.id, nobody);
		const open = await card(visitor, '{go}', everyone, { args: [{ name: 'go', type: 'string' }] });
		await notIncluded(await page([part(open, { go: own.id })], everyone), own.id);
		await notIncluded(await page([part(open, { go: own.crystal.actionKey })], everyone), own.crystal.actionKey);
		await notIncluded(await card(author, '{go}', everyone, { args: [{ name: 'go', type: 'string' }], savedArgs: { go: own.id } }), own.id);
	});

	await t.test('a value on the page chooses the reference', async () => {
		const own = await reads(visitor, mine.id, nobody), args = [{ name: 'go', type: 'string' }], bound = { go: '{query.go}' };
		const open = await card(visitor, '{go}', everyone, { args });
		const chosen = { id: `b${++made}`, type: 'element', tag: 'button', text: 'Set', props: { 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'set', key: 'go', value: own.id, scope: 'page' } } };
		await notIncluded(await page([{ ...part(open), argBindings: bound }, chosen], everyone), own.id);
		await notIncluded(await page([chosen, go('{query.go}')], everyone), own.id);
		const feed = await action(author, [{ op: 'return', value: own.id }], everyone);
		await notIncluded(await card(author, '{result}', everyone, { source: { action: feed.id, inputs: { go: own.id } }, savedArgs: { go: own.id }, args }), own.id);
	});

	const said = await reads(visitor, mine.id, everyone), open = await card(visitor, undefined, everyone, { source: { action: said.id } });
	await t.test('a public Action that names its own author’s private Thing', async () => missing(await card(author, undefined, everyone, { source: { action: said.id } }), said));
	await t.test('a public Component whose Action names its author’s private Thing', async () => missing(await page([part(open)], everyone), said));
	await t.test('a public Component whose private Action names its author’s private Thing', async () => {
		const inner = await reads(visitor, mine.id, nobody);
		await missing(await page([part(await card(visitor, inner.id, everyone))], everyone), inner);
	});
	const kept = await note(writer, 'kept', only(visitor)), shared = await reads(writer, kept.id, everyone);
	await t.test('four people: page, Component, Action and visitor', async () => missing(await page([part(await card(maker, shared.id, everyone))], everyone), shared));
	await t.test('an author’s private Action that calls another person’s', async () => {
		const parent = await action(author, [{ op: 'actions.invoke', action: shared.id }, { op: 'return', value: '$step.1' }], nobody);
		const { data } = await run((await page([go(parent.id)], everyone)).id, parent.id, visitor);
		assert.equal(data.status, 'error');
		assert.match(data.error, /Thing not found/);
	});
	await t.test('opened by itself, a public Component shows what its author put there', async () => includes(open, said, 'mine', visitor));

	await t.test('a child Action, once and for each row', async () => {
		const own = await reads(visitor, mine.id, nobody);
		for (const step of [{ op: 'actions.invoke', action: own.id }, { op: 'each', list: [1], action: own.id }]) {
			const parent = await action(author, [step, { op: 'return', value: '$step.1' }], everyone);
			const { data } = await run((await page([go(parent.id)], everyone)).id, parent.id, visitor);
			assert.equal(data.status, 'error');
			assert.match(data.error, /not included in the shared app/);
		}
	});

	await t.test('a third person’s Thing that the page author cannot read', async () => {
		const text = await note(keeper, 'kept', only(writer, visitor)), read = await reads(writer, text.id, everyone);
		await missing(await page([go(read.id)], everyone), read);
	});

	await t.test('a third person’s Thing that a Component’s maker cannot read', async () => {
		const lent = await note(keeper, 'lent', only(author, visitor)), read = await reads(author, lent.id, nobody);
		const plain = await page([go(read.id)], everyone), drawn = await page([go(read.id), part(await card(maker, undefined, everyone))], everyone);
		await includes(plain, read, 'lent', visitor);
		await missing(plain, read, null);
		await missing(drawn, read);
	});

	await t.test('access that ends stops at the next run', async () => {
		const lent = await note(keeper, 'lent', only(author, visitor)), read = await reads(author, lent.id, nobody), home = await page([go(read.id)], everyone);
		await includes(home, read, 'lent', visitor);
		assert.equal((await request('/api/v1/things', 'PATCH', { id: lent.id, acl: only(visitor) }, keeper)).status, 200);
		await missing(home, read);
	});

	await t.test('a public page that names a private Thing still opens', async () => {
		const stored = await reads(author, mine.id, everyone), own = await card(visitor, undefined, nobody), shown = await card(author, stored.id, nobody);
		const home = await page([part(own), part(shown), go(stored.id)], everyone);
		for (const account of [visitor, author, undefined]) {
			const { status, data } = await request(`/api/v1/webpages/resolve?id=${home.id}`, 'GET', undefined, account);
			assert.deepEqual([status, data.refs[own.id], data.refs[shown.id]], [200, null, shown.id], account?.name);
			await missing(home, stored, account ?? null);
		}
	});

	await t.test('a private id and an unknown id get one answer', async () => {
		const own = await reads(visitor, mine.id, nobody), unknown = randomUUID();
		const home = await page([go(own.id), go(unknown)], everyone);
		const answers = async (id: string) => [
			...await Promise.all(ways().map((how) => run(home.id, id, visitor, how))),
			await request(`/api/v1/things?id=${id}&sharedRoot=${home.id}`, 'GET', undefined, visitor)
		].map(({ status, data }) => [status, data]);
		assert.deepEqual(await answers(own.id), await answers(unknown));
	});

	await t.test('a Component drawn in a post', async () => {
		const post = async (component: Thing) => {
			const { data } = await request('/api/v1/things', 'POST', { thingtime: ['post'], acl: everyone, crystal: { type: 'thingtime', thing: { kind: 'thing-collection', items: [{ id: component.id, mode: 'interactive' }] } } }, author);
			assert.ok(data.post, data.error);
			created.push([data.post.id, author]);
			return data.post as Thing;
		};
		const text = await note(author, 'posted', nobody), read = await reads(author, text.id, nobody), stored = await reads(author, mine.id, everyone);
		await includes(await card(author, read.id, everyone), read, 'posted', visitor);
		await missing(await card(author, stored.id, everyone), stored);
		const shown = await post(await card(author, read.id, everyone));
		assert.equal((await request(`/api/v1/things?id=${shown.id}`, 'GET', undefined, visitor)).status, 200);
	});

	// Ordinary pages, the same before and after.
	await t.test('an author shares their own private parts, for everyone, by link and with one person', async () => {
		const text = await note(author, 'written', nobody), read = await reads(author, text.id, nobody), parts = await card(author, read.id, nobody);
		const parent = await action(author, [{ op: 'actions.invoke', action: read.id }, { op: 'return', value: '$step.1' }], nobody);
		// Another person's public Component is on each page.
		const blocks = [part(parts), part(await card(maker, undefined, everyone)), go(parent.id)];
		for (const acl of [everyone, ['tt:hidden'], only(visitor)]) {
			const home = await page(blocks, acl);
			await includes(home, read, 'written', visitor);
			assert.equal((await run(home.id, parent.id, visitor)).data.status, 'ok');
			const { data } = await request(`/api/v1/webpages/resolve?id=${home.id}`, 'GET', undefined, visitor);
			assert.equal(data.components.length, 2);
			if (acl.length === 1) await includes(home, read, 'written');
		}
	});

	await t.test('a public Component brings its own private parts', async () => {
		const text = await note(maker, 'made', everyone), read = await reads(maker, text.id, nobody), open = await card(maker, read.id, everyone);
		await includes(await page([part(open)], everyone), read, 'made', visitor);
		await includes(open, read, 'made', visitor);
	});

	await t.test('every part of an installed app suite', async () => {
		for (const suite of ['pokeworld', 'starsalign']) {
			const { status, data } = await request('/api/v1/webpages/suites/install', 'POST', { key: suite, onlyMissing: false }, author);
			assert.equal(status, 200, data.error);
			const ids = (group: string) => Object.values(data[group] || {}).map(String);
			for (const id of [...['schemaIds', 'componentIds', 'actionIds', 'pageIds'].flatMap(ids), ...(data.dataIds || []), data.appId]) created.push([id, author]);
			for (const id of ids('pageIds')) {
				assert.equal((await request('/api/v1/things', 'PATCH', { id, acl: everyone }, author)).status, 200);
				const [own, shown] = await Promise.all([author, visitor].map((account) => request(`/api/v1/webpages/resolve?id=${id}`, 'GET', undefined, account)));
				assert.ok(Object.keys(own.data.refs).length);
				assert.deepEqual(shown.data.refs, own.data.refs);
			}
			// The parts are private, so a visitor reaches them only through a page.
			const reached = await Promise.all(ids('actionIds').map(async (id) => {
				for (const root of ids('pageIds')) if ((await request(`/api/v1/things?id=${id}&sharedRoot=${root}`, 'GET', undefined, visitor)).status === 200) return true;
				return false;
			}));
			assert.ok(reached.includes(true), suite);
		}
	});

	await t.test('people in one group read a Thing shared with the group', async () => {
		const team = only(author, visitor, maker), text = await note(keeper, 'for the team', team), read = await reads(author, text.id, nobody);
		await includes(await page([go(read.id), part(await card(maker, undefined, team))], team), read, 'for the team', visitor);
	});

	await t.test('steps that search or change, a browser Action and page activation', async () => {
		const search = await action(author, [{ op: 'things.search', schema: schema.id }, { op: 'return', value: '$step.1' }], everyone);
		const found = await run((await page([go(search.id)], everyone)).id, search.id, visitor);
		assert.equal(found.data.status, 'ok', found.data.error);
		assert.ok(!JSON.stringify(found.data).includes(mine.id));
		const update = await save(author, 'action', { name: 'Update', actionKey: `${key}-u`, version: 1, capabilities: [{ capability: 'things.update', schemas: [schema.id] }], steps: [{ op: 'things.update', id: mine.id, values: { title: 'changed' } }] }, everyone);
		assert.match((await run((await page([go(update.id)], everyone)).id, update.id, visitor)).data.error, /changes saved data/);
		const read = await reads(author, mine.id, everyone), home = await page([go(read.id)], everyone);
		const browser = await save(author, 'action', { name: 'Browser', actionKey: `${key}-b`, version: 1, runtime: 'browser', capabilities: [{ capability: 'http.request', endpoints: ['GET /api/v1/things'] }], steps: [{ op: 'http.request', method: 'GET', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.49.0', query: { id: mine.id } }, { op: 'return', value: '$step.1' }] }, everyone);
		assert.equal((await run((await page([go(browser.id)], everyone)).id, browser.id, visitor, { execution: 'browser', executionVersion: '1.51.0' })).status, 403);
		assert.equal((await run(home.id, read.id, visitor, { source: 'activation' })).status, 403);
		assert.equal((await request(`/api/v1/things?id=${mine.id}&sharedRoot=${home.id}`, 'GET', undefined, visitor)).status, 404);
	});

	await t.test('a visitor on their own page', async () => {
		const own = await reads(visitor, mine.id, nobody), home = await save(visitor, 'webpage', { name: 'Home', blocks: [] }, nobody);
		const { status, data } = await request('/api/v1/actions/run', 'POST', { action: own.id, inputs: {}, source: 'component', page: home.id }, visitor);
		assert.deepEqual([status, data.result], [200, 'mine']);
	});
});
