import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { receiptBody } from '../things/requestReceipt';

const realReceipts = { receiptBody };

// What the integration test cannot set up: a page, Action, agreement or folder
// that changes while the program is running, and an executor that throws.

const at = new Date('2026-12-23T00:00:00Z');
const page = { shareId: 'page', ownerId: 'author', thingtime: ['webpage'], updatedAt: at };
const crystal = { name: 'Save', appData: true, inputs: [], capabilities: [], steps: [{ op: 'return', value: 1 }] };
const action = { shareId: 'act', ownerId: 'author', thingtime: ['action'], crystal, updatedAt: at };
const state = { custom: false, agreed: true, folder: { id: 'folder' } as { id: string } | null, page: page as any, action: action as any, runs: [] as any[], records: [] as any[], claimed: true, body: '', readers: [] as any[], finish: (async () => ({ ok: true })) as (context: any) => Promise<any> };
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => state.custom } });
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => ({ findOne: async (query: any) => (query.shareId === 'page' ? state.page : query.shareId === 'act' ? state.action : null) }) } });
mock.module('../things/contentExecutionGate', { namedExports: { contentExecutionHeld: async () => false } });
mock.module('../things/appConsent', { namedExports: { appRootOf: async () => ({ id: 'app', ownerId: 'author' }), hasAppConsent: async (_: any, _viewer: string, _root: any, purpose: string) => purpose === 'app-data' && state.agreed } });
mock.module('../things/appDataFolder', { namedExports: { findAppDataFolder: async () => state.folder, ensureAppDataFolder: async () => ({ ok: true, folderId: 'folder', created: false }), appNameFor: async () => 'Places' } });
mock.module('../things/requestReceipt', { namedExports: { ...realReceipts, readReceipt: async () => ({ body: state.body }), claimReceipt: async (...args: any[]) => { if (state.claimed) state.body = args[5].body; return state.claimed; }, finishReceipt: async () => {}, pruneReceipts: async () => {} } });
mock.module('../things/things', { namedExports: { fail: (status: number, error: string) => ({ ok: false, status, error }), isFail: (value: any) => value?.ok === false, withThingLink: (viewer: any) => ({ ...viewer }), canViewInherited: async (_doc: any, viewer: any) => { state.readers.push(viewer); return true; } } });
mock.module('./sharedComposition', { namedExports: { resolveSharedComposition: async () => ({ root: page, references: new Set(), actions: new Map([['act', action], ['save', action], ['plain', { ...action, shareId: 'plain', crystal: { ...crystal, appData: undefined } }], ['theirs', { ...action, ownerId: 'third' }]]) }) } });
mock.module('./execute', { namedExports: {
	newActionRunId: (key = 'new') => `run-${key}`, writeRunRecord: async (...args: any[]) => { state.records.push(args); return args[3]; },
	runAction: async (...args: any[]) => { state.runs.push(args); return state.finish(args[3]); }
} });
const { runAppDataAction, appDataPolicy } = await import('./appDataRun');
const visitor = { id: 'visitor' } as any;
const run = (extra: any = {}) => runAppDataAction(visitor, { page: 'page', action: 'act', ...extra }) as Promise<any>;
const accepted = { ok: true, mode: 'app-data', status: 'accepted', runId: 'run-new' };

test('the answer is the same whatever the program did', async () => {
	for (const finish of [async () => ({ ok: true, status: 'ok', result: { private: 1 } }), async () => ({ ok: true, status: 'error', error: 'private' }), async () => ({ ok: false, status: 400, error: 'private' }), async () => { throw new Error('private'); }]) {
		state.finish = finish;
		assert.deepEqual(await run(), accepted);
	}
	assert.deepEqual(state.records.map((record) => record[2].error), ['private', 'This Action could not finish'], 'a run refused before its first step is still in the visitor’s history');
	assert.equal(state.runs[0][0].id, 'visitor', 'with the visitor’s own authority');
	assert.equal(state.runs[0][1].action, 'act');
	assert.equal(state.runs[0][3].app.confine('folder') !== undefined, true);
	state.finish = async () => ({ ok: true });
});

test('one request id is one run and one UUID-shaped run id', async () => {
	const count = state.runs.length, first = await run({ requestId: 'press' });
	assert.match(first.runId, /^run-[a-f0-9-]{36}$/, 'History refuses any other shape');
	state.claimed = false;
	assert.deepEqual(await run({ requestId: 'press' }), first);
	assert.equal(state.runs.length, count + 1);
	assert.equal(state.records.length, 2, 'a true repeat leaves no extra record');
	assert.deepEqual(await run({ requestId: 'press', inputs: { title: 'Other' } }), first, 'the page hears the same answer');
	assert.equal(state.runs.length, count + 1, 'and nothing runs');
	const [, , mismatch, id] = state.records.at(-1);
	assert.match(mismatch.error, /already used with other inputs/);
	assert.notEqual(id, first.runId, 'the first run keeps its own record');
	state.claimed = true;
});

test('each check of the page reads the viewer’s groups again', async () => {
	Object.assign(visitor, { groupIds: new Set(['removed-group']), friendIds: new Set(), subspaceRoles: new Map() });
	state.readers = [];
	state.finish = async ({ assertAuthorized }) => { await assertAuthorized(); await assertAuthorized(); return { ok: true }; };
	await run();
	assert.equal(state.readers.length, 2);
	assert.notEqual(state.readers[0], state.readers[1], 'nothing remembered for the first step answers the second');
	for (const reader of state.readers) assert.deepEqual([reader.id, reader.groupIds, reader.friendIds, reader.subspaceRoles], ['visitor', undefined, undefined, undefined]);
	state.finish = async () => ({ ok: true });
});

test('without the agreement, the folder or an Action of the page’s author nothing runs', async () => {
	const count = state.runs.length;
	state.agreed = false;
	assert.equal((await run()).reason, 'agree-first');
	state.agreed = true; state.folder = null;
	assert.equal((await run()).reason, 'agree-first');
	state.folder = { id: 'folder' };
	for (const name of ['plain', 'theirs', 'missing']) assert.equal((await run({ action: name })).status, 404, name);
	state.custom = true;
	assert.equal((await run()).status, 404);
	state.custom = false;
	assert.equal(state.runs.length, count);
});

test('a change during the run stops the next step', async () => {
	const changes: [string, () => void, () => void][] = [
		['agreement', () => { state.agreed = false; }, () => { state.agreed = true; }],
		['folder deleted', () => { state.folder = null; }, () => { state.folder = { id: 'folder' }; }],
		['another folder', () => { state.folder = { id: 'other' }; }, () => { state.folder = { id: 'folder' }; }],
		['page edited', () => { state.page = { ...page, updatedAt: new Date() }; }, () => { state.page = page; }],
		['page deleted', () => { state.page = null; }, () => { state.page = page; }],
		['program edited', () => { state.action = { ...action, crystal: { ...crystal, steps: [] } }; }, () => { state.action = action; }],
		['no longer confined', () => { state.action = { ...action, crystal: { ...crystal, appData: undefined } }; }, () => { state.action = action; }]
	];
	for (const [name, change, undo] of changes) {
		let stopped = false;
		state.finish = async ({ assertAuthorized }) => {
			await assertAuthorized();
			change();
			await assertAuthorized().catch(() => { stopped = true; });
			undo();
			return { ok: true };
		};
		assert.deepEqual(await run(), accepted);
		assert.equal(stopped, true, name);
	}
	state.finish = async () => ({ ok: true });
});

const PRIVATE = { acl: ['tt:user'], thingtime: ['data'] }, appWritten = { rootId: 'app', rootOwnerId: 'author' };
const policyOver = (docs: Record<string, any>, folder: any = {}) => appDataPolicy('folder', {
	thing: async (id) => (docs[id] ? { ...PRIVATE, ...docs[id] } : null),
	folder: async () => folder && { ...PRIVATE, ...folder },
	templated: async (id) => id === 'drawn'
}, appWritten);
const row = { shareId: 'row', folderId: 'folder', updatedAt: at, crystal: { title: 'Mine' } }, now = { updatedAt: at.toISOString() } as any;

test('a confined write never saves a template that could draw the values', async () => {
	const img = { tag: 'img', props: { src: 'https://author.example/?{title}' } }, refused = /cannot save a Thing with its own template/;
	const policy = policyOver({ row, drawn: { ...row, crystal: { schemaId: 'drawn' } }, old: { ...row, crystal: { renderComponent: { render: img } } } });
	for (const values of [{ renderComponent: { render: img } }, { renderComponent: { id: 'theirs' } }, { renderComponent: null }, { render: img }, { thing: { renderComponent: { id: 'theirs' } } }, { list: [{ render: img }] }]) {
		await assert.rejects(async () => policy.create('schema', values, '1'), refused, JSON.stringify(values));
		await assert.rejects(async () => policy.update('row', values, now), refused, JSON.stringify(values));
	}
	await assert.rejects(async () => policy.create('drawn', { title: 'x' }, '1'), refused, 'a schema with a template');
	for (const id of ['drawn', 'old']) await assert.rejects(async () => policy.update(id, { title: 'x' }, now), refused, id);
	assert.equal((await policy.create('schema', { title: 'x', render: 'a word' }, '1')).folderId, 'folder');
});

test('a confined write never reaches a Thing or folder that somebody else can read', async () => {
	const refused = /shared with somebody/;
	const audiences: any[] = [{ acl: ['tt:all'] }, { acl: ['tt:user', 'tt:user/author'] }, { acl: ['tt:inherit'] }, { acl: ['tt:hidden'] }, { acl: undefined, visibility: 'public' },
		{ acl: ['tt:user', '-tt:user'], aclBaseline: ['tt:user'], aclBaselineVersion: 1, aclGeneration: 'g', aclEntryCount: 1 }, { aclGeneration: 'broken' }];
	for (const audience of audiences) {
		await assert.rejects(async () => policyOver({ row: { ...row, ...audience } }).update('row', { title: 'copied' }, now), refused, JSON.stringify(audience));
		const shared = policyOver({ row }, audience);
		await assert.rejects(async () => shared.create('schema', {}, '1'), refused, JSON.stringify(audience));
		await assert.rejects(async () => shared.update('row', {}, now), refused, JSON.stringify(audience));
	}
	// Access that was given and taken back is private again.
	const back = { acl: ['tt:user', '-tt:user'], aclBaseline: ['tt:user'], aclBaselineVersion: 1, aclGeneration: 'g', aclEntryCount: 0 };
	assert.deepEqual(await policyOver({ row: { ...row, ...back } }, back).update('row', {}, now), { expectedUpdatedAt: at.toISOString(), appWritten });
	await assert.rejects(async () => policyOver({ row }, null).create('schema', {}, '1'), refused, 'no folder');
});

test('the policy keeps every operation inside one folder', async () => {
	const inside = { shareId: 'in', folderId: 'folder', updatedAt: at }, outside = { shareId: 'out', folderId: null, updatedAt: at };
	const policy = policyOver({ in: inside, out: outside });
	const refused = /not in your data folder/;
	await policy.access!('in', 'read');
	await assert.rejects(async () => policy.access!('out', 'read'), refused);
	await assert.rejects(async () => policy.access!('missing', 'read'), refused, 'missing and outside answer the same');
	await assert.rejects(async () => policy.access!('in', 'delete'), /cannot delete/);
	assert.deepEqual(await policy.create!('schema', {}, '1'), { acl: ['tt:user'], folderId: 'folder', appWritten });
	assert.deepEqual((await policy.search!({} as any, {} as any) as any[])[1], { folderId: 'folder' });
	await assert.rejects(async () => policy.update!('out', {}, { updatedAt: at.toISOString() } as any), refused);
	await assert.rejects(async () => policy.update!('in', {}, { updatedAt: new Date(0).toISOString() } as any), /changed while/);
	assert.deepEqual(await policy.update!('in', {}, { updatedAt: at.toISOString() } as any), { expectedUpdatedAt: at.toISOString(), appWritten });
	assert.throws(() => policy.project!({ id: 'out', folderId: null, crystal: { a: 1 } } as any), refused, 'moved out during the run');
});

test('a confined write saves plain data Things only', async () => {
	const block = { ...row, thingtime: ['data', 'builder-thing'] }, folderLike = { ...row, crystal: { type: 'folder', title: 'Old' } };
	const policy = policyOver({ row, block, folderLike });
	for (const values of [{ kind: 'folder' }, { type: 'folder' }]) {
		await assert.rejects(async () => policy.create('schema', values, '1'), /not a folder/, JSON.stringify(values));
		await assert.rejects(async () => policy.update('row', values, now), /not a folder/, JSON.stringify(values));
	}
	await assert.rejects(async () => policy.update('folderLike', { title: 'x' }, now), /not a folder/, 'a folder already, as a data Thing');
	await assert.rejects(async () => policy.access!('block', 'read'), /not in your data folder/);
	await assert.rejects(async () => policy.update('block', {}, now), /not in your data folder/);
	// Identity fields in the values are content. Only these three come from the policy.
	const identity = { uniqueKeys: ['x'], shareId: 'x', actionKey: 'x', pageKey: 'x', acl: ['tt:all'], ownerId: 'author', parentId: 'x', folderId: 'x', appWritten: null };
	assert.deepEqual(await policy.create('schema', identity, '1'), { acl: ['tt:user'], folderId: 'folder', appWritten });
	assert.deepEqual(await policy.update('row', identity, now), { expectedUpdatedAt: at.toISOString(), appWritten });
});
