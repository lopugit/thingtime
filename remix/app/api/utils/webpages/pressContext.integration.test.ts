import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { buildActionRunBody } from '../../../components/Actions/actionRunRequest';
import { effectInput, effectSpec } from '../../../components/Actions/effectTriggers';
import { localQueryParams, reduceLocalUi } from '../../../components/Actions/localUiAction';
import { resolveTemplate } from '../../../components/ComponentsLibrary/componentTemplate';
import { storedComponentScope } from '../actions/sharedCompositionCore';
import { EXPECTED_ACTOR_HEADER } from '../auth/expectedActor';
import { markerValueForms, valueForms } from './referencePositions.fixture';

// Opt-in real API test of press context and approved references. Set
// TT_SHARED_TEST_URL to a dev stack on its own disposable MongoDB replica set, and
// TT_SHARED_TEST_MONGO to that database.
// It registers three accounts and removes the Things it creates.
const base = process.env.TT_SHARED_TEST_URL, mongoUrl = process.env.TT_SHARED_TEST_MONGO;
type Json = Record<string, any>;
const NEEDS_REVIEW = 409;

const root = (...children: unknown[]): Json => ({ tag: 'div', children });
const go = (ttAction: string): Json => ({ tag: 'button', ttAction, children: ['Go'] });
const step = (ttActionInputs: Json): Json => ({ tag: 'button', ttAction: '$ui', ttActionInputs, children: ['Choose'] });

/** A stored $ui step and what the page's scope holds after it, worked out by the client's own reducers. */
const uiForms: Record<string, (value: string) => { render: Json; after: Json }> = {
	'a $ui set step': (value) => {
		const input = { op: 'set', key: 'chosen', value };
		return { render: root(step(input), go('{chosen}')), after: reduceLocalUi({}, {}, input) };
	},
	'an effect on mount': (value) => {
		const props = { on: 'mount', run: { op: 'set', key: 'chosen', value } };
		return { render: root({ tag: 'tt-effect', props }, go('{chosen}')), after: reduceLocalUi({}, {}, effectInput(effectSpec(props)!.steps)) };
	},
	'a $ui query step': (value) => {
		const params = { chosen: value };
		return { render: root(step({ op: 'query', params }), go('{query.chosen}')), after: { query: Object.fromEntries(localQueryParams(params)!) } };
	}
};

/** The Action that the "Go" control names once it is drawn. */
const drawnAction = (crystal: Json, scope: Json = {}): string => {
	const found: string[] = [];
	const visit = (node: any): void => {
		if (Array.isArray(node)) return node.forEach(visit);
		if (!node || typeof node !== 'object') return;
		const action = node.props?.['data-tt-action'];
		if (typeof action === 'string' && action !== '$ui') found.push(action);
		visit(node.children);
	};
	visit(resolveTemplate(crystal.render, { ...storedComponentScope(crystal), ...scope }));
	assert.equal(found.length, 1, JSON.stringify(found));
	return found[0];
};

test('a press uses the approved references of its page', { skip: !(base && mongoUrl) }, async (t) => {
	for (const url of [base!, mongoUrl!]) assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
	process.env.MONGODB_CONNECTION_STRING = mongoUrl;
	const client = await MongoClient.connect(mongoUrl!);
	t.after(() => client.close());
	const { approvalHash, approveContent } = await import('../things/contentApproval');
	const { getThingsCollection, withMongoTransaction } = await import('../mongodb/collections');
	const things = (await getThingsCollection()) as any;
	/** The page owner approves the stored content. */
	const approve = async (id: string) => { const doc = await things.findOne({ shareId: id }); assert.equal(await withMongoTransaction((session) => approveContent(things, doc, approvalHash(doc), owner.id, session)), true); };
	type Account = { cookie: string; id: string };
	const request = async (path: string, method = 'GET', body?: unknown, account?: Account) => {
		for (let attempt = 0; ; attempt += 1) {
			const response = await fetch(new URL(path, base), {
				method, headers: { 'Content-Type': 'application/json', ...(account ? { Cookie: account.cookie, [EXPECTED_ACTOR_HEADER]: account.id } : {}) },
				...(body === undefined ? {} : { body: JSON.stringify(body) })
			});
			const data = await response.json();
			if (response.status !== 429 || attempt >= 5) return { status: response.status, data };
			await new Promise((resolve) => setTimeout(resolve, 1000 * Math.min(60, Math.max(1, Number(response.headers.get('Retry-After')) || 60))));
		}
	};
	const session = async (): Promise<Account> => {
		const username = `press${randomUUID().replace(/-/g, '').slice(0, 14)}`;
		const response = await fetch(new URL('/api/v1/auth/register', base), { method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` }) });
		assert.ok([200, 201].includes(response.status), `Test session creation failed (${response.status})`);
		return { cookie: response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; '), id: (await response.json()).user.id };
	};
	const owner = await session(), editor = await session(), visitor = await session();
	const created: { id: string; account: Account }[] = [], groups: string[] = [];
	const create = async (kind: string, crystal: Json, acl = ['tt:user'], account = owner): Promise<Json> => {
		const { status, data } = await request('/api/v1/things', 'POST', { thingtime: [kind], crystal, acl }, account);
		assert.equal(status, 200, JSON.stringify(data));
		created.push({ id: data.thing.id, account });
		return data.thing;
	};
	const save = async (id: string, crystal: Json, account: Account) => {
		const { status, data } = await request('/api/v1/things', 'PATCH', { id, crystal }, account);
		assert.equal(status, 200, data.error);
	};
	const key = `press-${randomUUID().slice(0, 8)}`;
	const action = (name: string, value: unknown = name, acl?: string[]) => create('action', { name, actionKey: `${key}-${name}`, version: 1, capabilities: [], steps: [{ op: 'return', value }] }, acl);
	const component = (name: string, crystal: Json, acl?: string[], account = owner) => create('component', { name, componentKey: `${key}-${name}`, version: 1, ...crystal }, acl, account);
	const page = (blocks: Json[], acl?: string[]) => create('webpage', { name: 'Press context', blocks }, acl);
	const block = (id: string, args?: Json): Json => ({ id: 'card', type: 'component', component: id, ...(args ? { args } : {}) });
	const group = async (member: Account) => {
		const { status, data } = await request('/api/v1/groups', 'POST', { name: 'Press context', memberIds: [member.id] }, owner);
		assert.equal(status, 201, data.error);
		groups.push(data.group.id);
		return data.group.id as string;
	};
	/** The request useTtActionClicks sends for the page owner. */
	const press = async (reference: string, pageId: string) => {
		const { drawn } = (await request(`/api/v1/webpages/resolve?id=${pageId}`, 'GET', undefined, owner)).data;
		return request('/api/v1/actions/run', 'POST', buildActionRunBody({ action: reference, inputs: {}, source: 'component', page: pageId, drawn, execution: 'browser' }), owner);
	};
	const visit = (reference: string, sharedRoot: string) => request('/api/v1/actions/run', 'POST', { action: reference, inputs: {}, sharedRoot }, visitor);
	const runs = async (id: string): Promise<number> => (await request(`/api/v1/actions/runs?action=${id}&limit=50`, 'GET', undefined, owner)).data.runs.length;
	const runsFor = async (reference: string, pageId: string, result: unknown) => {
		const { status, data } = await press(reference, pageId);
		assert.equal(status, 200, data.error);
		assert.deepEqual(data.result, result);
	};
	const asksForReview = async (reference: string, pageId: string, target: Json) => {
		const before = await runs(target.id);
		const { status } = await press(reference, pageId);
		assert.deepEqual({ status, runs: await runs(target.id) - before }, { status: NEEDS_REVIEW, runs: 0 });
	};

	try {
		const editable = ['tt:custom', `tt:group/${await group(editor)}/write`, `tt:group/${await group(visitor)}`];
		const open = await action('open', 'open', ['tt:all']), own = await action('own');

		for (const [name, form] of Object.entries(uiForms)) {
			await t.test(`Component on the page, ${name}: a changed reference waits for the page owner`, async () => {
				const stored = form(open.id), changed = form(own.id);
				const card = await component(`ui-${created.length}`, { render: stored.render }, editable);
				const home = await page([block(card.id)]);
				await runsFor(drawnAction(stored, stored.after), home.id, 'open');
				await save(card.id, { render: changed.render }, editor);
				assert.equal(drawnAction(changed, changed.after), own.id);
				await asksForReview(own.id, home.id, own);
			});
		}
		await t.test('Page blocks, a $ui query step: a changed reference waits for the page owner', async () => {
			const blocks = (value: string): Json[] => [
				{ id: 'choose', type: 'element', tag: 'button', text: 'Choose', props: { 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'query', params: { chosen: value } } } },
				{ id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': '{query.chosen}' } }
			];
			const home = await page(blocks(open.id), editable);
			await runsFor(open.id, home.id, 'open');
			await save(home.id, { blocks: blocks(own.id) }, editor);
			await asksForReview(own.id, home.id, own);
		});

		for (const [name, crystal] of Object.entries({ control: { render: root(go(own.id)) }, 'control, Action key': { render: root(go(own.crystal.actionKey)) }, source: { render: root('Text'), source: { action: own.id } } }))
			await t.test(`Another author's Component, ${name}: a later reference waits for the page owner`, async () => {
				const card = await component(`theirs-${created.length}`, { render: root('Text') }, ['tt:all'], editor);
				const home = await page([block(card.id)]);
				await save(card.id, crystal, editor);
				await asksForReview((crystal as Json).source?.action ?? drawnAction(crystal), home.id, own);
			});

		// What a collection's rows hold comes from the Action it reads.
		const first = await action('first', { rows: [{ id: 'one', chosen: open.id }] }, ['tt:all']), second = await action('second', { rows: [{ id: 'one', chosen: own.id }] }, ['tt:all']);
		const collection = (source: string): Json => ({ render: root({ tag: 'tt-collection', props: { source: { action: source }, itemsPath: 'rows', itemTemplate: { ttTemplate: go('{item.chosen}') } } }) });
		const collectionBlocks = (source: string): Json[] => [{ id: 'rows', type: 'collection', props: { source: { action: source }, itemsPath: 'rows' }, children: [{ id: 'go', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': '{item.chosen}' } }] }];
		const card = await component('rows', collection(first.id), editable);
		const cardHome = await page([block(card.id)]), rowsHome = await page(collectionBlocks(first.id), editable);
		await t.test('Component, collection rows: a changed source is saved', () => save(card.id, collection(second.id), editor));
		await t.test('Page, collection rows: a changed source is saved', () => save(rowsHome.id, { blocks: collectionBlocks(second.id) }, editor));
		for (const [name, home] of Object.entries({ Component: cardHome, Page: rowsHome })) await t.test(`${name}, collection rows: a control from a changed source waits for the page owner`, async () => {
			const row = (await press(second.id, home.id)).data.result?.rows?.[0];
			if (row) assert.equal(row.chosen, own.id);
			await asksForReview(own.id, home.id, own);
		});

		await t.test('the owner uses a control whose Action is chosen by a value on their own page', async () => {
			for (const [name, crystal] of Object.entries({ argument: valueForms(own.id)['saved argument'], marker: markerValueForms(own.id)['point data'] })) {
				assert.ok(crystal, name);
				const mine = await component(`mine-${name}`, crystal);
				await runsFor(own.id, (await page([block(mine.id)])).id, 'own');
			}
			const mine = await component('mine-rows', collection(second.id));
			await runsFor(own.id, (await page([block(mine.id)])).id, 'own');
			const ui = uiForms['a $ui query step'](own.id);
			await runsFor(own.id, (await page([block((await component('mine-query', { render: ui.render })).id)])).id, 'own');
		});
		await t.test('the owner uses a value they chose themselves once they approved an edit by a shared editor', async () => {
			const crystal = valueForms(own.id)['saved argument'];
			const mine = await component('edited', crystal, editable);
			const home = await page([block(mine.id)]);
			await save(mine.id, { description: 'Changed text' }, editor);
			await asksForReview(own.id, home.id, own);
			await approve(mine.id);
			await runsFor(own.id, home.id, 'own');
		});
		await t.test("the owner gives another author's Component that they approved an Action through its argument", async () => {
			const theirs = await component('argument', { render: root(go('{chosen}')), args: [{ name: 'chosen', type: 'string' }] }, ['tt:all'], editor);
			const home = await page([block(theirs.id, { chosen: own.id })]);
			await asksForReview(own.id, home.id, own);
			await approve(theirs.id);
			await runsFor(own.id, home.id, 'own');
		});
		for (const [who, account] of Object.entries({ visitor, editor })) await t.test(`another author's page never uses an Action that only its ${who} can read`, async () => {
			const { data } = await request('/api/v1/things', 'POST', { thingtime: ['action'], acl: ['tt:user'], crystal: { name: 'theirs', actionKey: `${key}-${who}`, version: 1, capabilities: [], steps: [{ op: 'return', value: 'theirs' }] } }, account);
			created.push({ id: data.thing.id, account });
			for (const reference of [data.thing.id, `${key}-${who}`]) {
				const card = await component(`names-${who}-${created.length}`, { render: root(go(reference)), source: { action: reference } }, editable);
				const home = await page([block(card.id), { id: 'go', type: 'element', tag: 'button', text: 'Go', source: { action: reference }, props: { 'data-tt-action': reference } }], editable);
				for (const sharedRoot of [card.id, home.id]) for (const how of [{}, { delegated: true, requestId: randomUUID() }, { delegated: true, load: true }]) {
					const { status } = await request('/api/v1/actions/run', 'POST', { action: reference, inputs: {}, sharedRoot, ...how }, account);
					assert.equal(status, 404, JSON.stringify(how));
				}
			}
			assert.equal((await request(`/api/v1/actions/runs?action=${data.thing.id}&limit=50`, 'GET', undefined, account)).data.runs.length, 0);
		});
		await t.test('a visitor uses a literal shared reference, and nothing outside the shared page', async () => {
			const literal = await component('literal', { render: root(go(own.id)) }, editable);
			const { status, data } = await visit(own.id, literal.id);
			assert.equal(status, 200, data.error);
			assert.equal(data.result, 'own');
			const empty = await component('empty', { render: root('Text') }, editable);
			const refused = await visit(own.id, empty.id);
			assert.equal(refused.status, 404);
			assert.match(refused.data.error, /not included in the shared app/);
		});
	} finally {
		for (const id of groups) await request('/api/v1/groups', 'DELETE', { id }, owner);
		for (const { id, account } of created.reverse()) await request('/api/v1/things', 'DELETE', { id }, account);
	}
});
